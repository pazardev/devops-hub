"""Microsoft Teams Power Automate webhook service (encrypted in SQLite)."""

import html
import json
import re
import urllib.error
import urllib.request

from app.models import TeamsChatRole, TeamsSendResponse, TeamsTargetInfo, TeamsWebhookConfig
from app.services import cache_db, crypto_utils

TEAMS_WEBHOOKS_SETTING_KEY = "teams_webhooks"
_ROLE_ORDER: dict[str, int] = {"dev": 0, "qa": 1, "custom": 2}


def _infer_role(target: str) -> TeamsChatRole:
    up = target.upper()
    if "QA" in up:
        return "qa"
    if "DEV" in up:
        return "dev"
    return "custom"


def _infer_label(target: str) -> str:
    if target == "DEV":
        return "DEV"
    if target == "DEV_QA":
        return "DEV + QA"
    return target.replace("_", " ").title()


def _mask_url(url: str) -> str:
    if not url:
        return ""
    if len(url) <= 28:
        return url[:8] + "..."
    return f"{url[:22]}...{url[-10:]}"


def _load_chats() -> list[dict]:
    saved = cache_db.get_setting(TEAMS_WEBHOOKS_SETTING_KEY)
    if not saved or not isinstance(saved[0], dict):
        return []

    raw = saved[0]
    migrated = False
    chats: list[dict] = []

    if isinstance(raw.get("chats"), list):
        for item in raw["chats"]:
            if not isinstance(item, dict):
                continue
            target = re.sub(r"[^A-Z0-9_]", "_", str(item.get("target") or "").strip().upper())
            if not target:
                continue
            raw_url = str(item.get("url") or "").strip()
            if raw_url and not crypto_utils.is_encrypted(raw_url):
                raw_url = crypto_utils.encrypt_secret(raw_url)
                migrated = True
            role = str(item.get("role") or _infer_role(target)).lower()
            if role not in ("dev", "qa", "custom"):
                role = "custom"
            chats.append(
                {
                    "target": target,
                    "label": str(item.get("label") or _infer_label(target)).strip(),
                    "role": role,
                    "url": raw_url,
                    "is_default": bool(item.get("is_default", False)),
                }
            )
    elif isinstance(raw.get("webhooks"), dict):
        # Migrate legacy {"webhooks": {KEY: url}} format
        for k, v in raw["webhooks"].items():
            target = re.sub(r"[^A-Z0-9_]", "_", str(k).strip().upper())
            url = str(v or "").strip()
            if not target or not url:
                continue
            role = _infer_role(target)
            chats.append(
                {
                    "target": target,
                    "label": _infer_label(target),
                    "role": role,
                    "url": crypto_utils.encrypt_secret(url),
                    "is_default": role in ("dev", "qa"),
                }
            )
        migrated = True

    if migrated:
        _save_chats(chats)
    return chats


def _save_chats(chats: list[dict]) -> None:
    cache_db.save_setting(TEAMS_WEBHOOKS_SETTING_KEY, {"chats": chats})


def get_webhook_url(target: str) -> tuple[str, str]:
    """Return (decrypted_url, source) from SQLite."""
    clean = target.strip().upper()
    for c in _load_chats():
        if c["target"] == clean and c.get("url"):
            plain = crypto_utils.decrypt_secret(str(c["url"]))
            if plain:
                return plain, "sqlite"
    return "", "none"


def list_targets() -> list[TeamsTargetInfo]:
    """List all configured Teams chats in SQLite."""
    chats = sorted(
        _load_chats(),
        key=lambda c: (_ROLE_ORDER.get(c["role"], 9), c["label"].lower(), c["target"]),
    )
    out: list[TeamsTargetInfo] = []
    for c in chats:
        plain = crypto_utils.decrypt_secret(str(c.get("url") or ""))
        out.append(
            TeamsTargetInfo(
                target=c["target"],
                label=c["label"],
                role=c["role"],  # type: ignore[arg-type]
                configured=bool(plain),
                is_default=bool(c.get("is_default", False)),
                env_var="",
            )
        )
    return out


def list_webhook_configs() -> list[TeamsWebhookConfig]:
    """List all Teams chats with masked URLs for Settings UI."""
    chats = sorted(
        _load_chats(),
        key=lambda c: (_ROLE_ORDER.get(c["role"], 9), c["label"].lower(), c["target"]),
    )
    items: list[TeamsWebhookConfig] = []
    for c in chats:
        plain = crypto_utils.decrypt_secret(str(c.get("url") or ""))
        items.append(
            TeamsWebhookConfig(
                target=c["target"],
                label=c["label"],
                role=c["role"],  # type: ignore[arg-type]
                configured=bool(plain),
                is_default=bool(c.get("is_default", False)),
                source="sqlite" if plain else "none",
                masked_url=_mask_url(plain),
                env_var="",
            )
        )
    return items


def save_webhook(
    target: str,
    url: str,
    label: str = "",
    role: TeamsChatRole = "custom",
    is_default: bool = False,
) -> TeamsWebhookConfig:
    clean_target = re.sub(r"[^A-Z0-9_]", "_", target.strip().upper())
    clean_url = url.strip()
    if not clean_target:
        raise ValueError("El identificador del canal/chat es obligatorio.")

    chats = _load_chats()
    existing = next((c for c in chats if c["target"] == clean_target), None)

    if clean_url:
        if not clean_url.startswith(("https://", "http://")):
            raise ValueError("La URL del webhook debe iniciar con https:// o http://")
        enc_url = crypto_utils.encrypt_secret(clean_url)
        plain_url = clean_url
    elif existing and existing.get("url"):
        enc_url = str(existing["url"])
        plain_url = crypto_utils.decrypt_secret(enc_url)
    else:
        raise ValueError("La URL del webhook es obligatoria.")

    clean_label = label.strip() or (existing["label"] if existing else _infer_label(clean_target))
    clean_role: TeamsChatRole = role if role in ("dev", "qa", "custom") else "custom"

    # Auto-set default if this is the first chat for dev/qa
    if clean_role in ("dev", "qa") and not any(
        c["role"] == clean_role and c.get("is_default") and c["target"] != clean_target
        for c in chats
    ):
        is_default = True

    if is_default and clean_role in ("dev", "qa"):
        for c in chats:
            if c["role"] == clean_role:
                c["is_default"] = False

    entry = {
        "target": clean_target,
        "label": clean_label,
        "role": clean_role,
        "url": enc_url,
        "is_default": bool(is_default) if clean_role in ("dev", "qa") else False,
    }
    if existing:
        existing.update(entry)
    else:
        chats.append(entry)

    _save_chats(chats)
    return TeamsWebhookConfig(
        target=clean_target,
        label=clean_label,
        role=clean_role,
        configured=bool(plain_url),
        is_default=entry["is_default"],
        source="sqlite",
        masked_url=_mask_url(plain_url),
        env_var="",
    )


def delete_webhook(target: str) -> None:
    clean_target = target.strip().upper()
    chats = _load_chats()
    remaining = [c for c in chats if c["target"] != clean_target]
    if len(remaining) != len(chats):
        # Ensure another chat of the same role becomes default if needed
        for role in ("dev", "qa"):
            same_role = [c for c in remaining if c["role"] == role]
            if same_role and not any(c.get("is_default") for c in same_role):
                same_role[0]["is_default"] = True
        _save_chats(remaining)


def _format_inline(text: str) -> str:
    escaped = html.escape(text)
    escaped = re.sub(
        r"\[([^\]]+)\]\((https?://[^\s)]+)\)",
        r'<a href="\2">\1</a>',
        escaped,
    )
    escaped = re.sub(
        r'(?<!href=")(https?://[^\s<>"]+)',
        r'<a href="\1">\1</a>',
        escaped,
    )
    return escaped


def markdown_to_teams_html(text: str) -> str:
    """Convert plain text or lightweight Markdown (links, tables) to Teams HTML."""
    if text.lstrip().startswith("<"):
        return text

    lines = text.splitlines()
    out: list[str] = []
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i]
        if (
            "|" in line
            and i + 1 < n
            and re.match(r"^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$", lines[i + 1])
        ):
            def split_row(r: str) -> list[str]:
                r = r.strip().strip("|")
                return [c.strip() for c in r.split("|")]

            headers = split_row(line)
            i += 2
            rows: list[list[str]] = []
            while i < n and "|" in lines[i] and lines[i].strip():
                rows.append(split_row(lines[i]))
                i += 1

            parts = [
                '<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;">',
                "<thead><tr>" + "".join(f"<th>{_format_inline(h)}</th>" for h in headers) + "</tr></thead>",
                "<tbody>",
            ]
            for row in rows:
                parts.append("<tr>" + "".join(f"<td>{_format_inline(c)}</td>" for c in row) + "</tr>")
            parts.append("</tbody></table>")
            out.append("".join(parts))
            continue

        if not line.strip():
            out.append("<br>")
            i += 1
            continue

        out.append(f"<p>{_format_inline(line)}</p>")
        i += 1

    return "".join(out)


def send_message(target: str, message: str, raw: bool = False) -> TeamsSendResponse:
    """Send a message to the configured Microsoft Teams webhook."""
    clean_target = target.strip().upper()
    webhook_url, _ = get_webhook_url(clean_target)

    if not webhook_url:
        return TeamsSendResponse(
            success=False,
            target=clean_target,
            error=f"No está configurado el webhook para {clean_target}. Agrégalo en Configuraciones → Webhooks de Teams.",
        )

    if not message.strip():
        return TeamsSendResponse(
            success=False,
            target=clean_target,
            error="El mensaje está vacío.",
        )

    body_content = message if raw else markdown_to_teams_html(message)
    payload = json.dumps(
        {
            "text": body_content,
            "body": body_content,
            "contentType": "html",
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        webhook_url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            status = getattr(resp, "status", 200)
            return TeamsSendResponse(success=True, target=clean_target, status_code=status)
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace") if exc.fp else ""
        return TeamsSendResponse(
            success=False,
            target=clean_target,
            status_code=exc.code,
            error=f"HTTP {exc.code}: {err_body[:300] or exc.reason}",
        )
    except Exception as exc:
        return TeamsSendResponse(
            success=False,
            target=clean_target,
            error=str(exc),
        )
