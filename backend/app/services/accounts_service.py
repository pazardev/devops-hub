"""Multi-account management for Azure DevOps PATs encrypted and persisted in SQLite."""

import base64
import json
import urllib.error
import urllib.request
import uuid

from app.config import ORG_URL
from app.models import AccountCreateRequest, AccountInfo
from app.services import cache_db, crypto_utils

ACCOUNTS_SETTING_KEY = "azure_accounts"


def mask_pat(pat: str) -> str:
    if not pat:
        return ""
    if len(pat) <= 8:
        return "*" * len(pat)
    return f"{pat[:4]}...{pat[-4:]}"


def fetch_connection_data(pat: str, org_url: str) -> dict:
    """Query Azure DevOps connectionData REST API using PAT."""
    url = f"{org_url.rstrip('/')}/_apis/connectionData?api-version=7.1-preview"
    token = base64.b64encode(f":{pat}".encode("utf-8")).decode("ascii")
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Basic {token}",
            "Accept": "application/json",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _load_raw() -> dict:
    saved = cache_db.get_setting(ACCOUNTS_SETTING_KEY)
    if saved and isinstance(saved[0], dict):
        data = saved[0]
        accounts = list(data.get("accounts") or [])
        active_id = str(data.get("active_account_id") or "")

        # Migrate any legacy plaintext PATs to encrypted storage
        migrated = False
        for acc in accounts:
            raw_pat = str(acc.get("pat") or "")
            if raw_pat and not crypto_utils.is_encrypted(raw_pat):
                acc["pat"] = crypto_utils.encrypt_secret(raw_pat)
                migrated = True

        valid_ids = {str(a.get("id", "")) for a in accounts}
        if active_id == "env" or (active_id and active_id not in valid_ids):
            active_id = str(accounts[0].get("id", "")) if accounts else ""
            migrated = True

        result = {"active_account_id": active_id, "accounts": accounts}
        if migrated:
            _save_raw(result)
        return result
    return {"active_account_id": "", "accounts": []}


def _save_raw(data: dict) -> str:
    return cache_db.save_setting(ACCOUNTS_SETTING_KEY, data)


def get_active_credentials() -> tuple[str, str]:
    """Return (pat, org_url) for the active encrypted SQLite account, or ('', ORG_URL)."""
    data = _load_raw()
    active_id = data["active_account_id"]
    if active_id:
        for acc in data["accounts"]:
            if acc.get("id") == active_id and acc.get("pat"):
                pat = crypto_utils.decrypt_secret(str(acc["pat"]))
                if pat:
                    return pat, str(acc.get("organization") or ORG_URL)
    return "", ORG_URL


def list_accounts() -> list[AccountInfo]:
    """List all Azure DevOps accounts persisted in SQLite (with masked PATs)."""
    data = _load_raw()
    active_id = data["active_account_id"]

    result: list[AccountInfo] = []
    for acc in data["accounts"]:
        plain_pat = crypto_utils.decrypt_secret(str(acc.get("pat") or ""))
        result.append(
            AccountInfo(
                id=str(acc.get("id", "")),
                label=str(acc.get("label", "Cuenta")),
                organization=str(acc.get("organization") or ORG_URL),
                pat_masked=mask_pat(plain_pat),
                pat_configured=bool(plain_pat),
                display_name=str(acc.get("display_name", "")),
                unique_name=str(acc.get("unique_name", "")),
                is_env=False,
                is_active=(acc.get("id") == active_id),
            )
        )
    return result


def add_account(req: AccountCreateRequest) -> AccountInfo:
    """Validate PAT against Azure DevOps, encrypt it and save the account in SQLite."""
    pat = req.pat.strip()
    if not pat:
        raise ValueError("El token PAT es obligatorio.")
    org_url = (req.organization or ORG_URL).strip().rstrip("/")

    try:
        conn = fetch_connection_data(pat, org_url)
    except urllib.error.HTTPError as exc:
        raise ValueError(f"Token rechazado por Azure DevOps (HTTP {exc.code}).") from exc
    except Exception as exc:
        raise ValueError(f"No se pudo validar el token en {org_url}: {exc}") from exc

    user = conn.get("authenticatedUser") or {}
    props = user.get("properties") or {}
    unique_name = str((props.get("Account") or {}).get("$value") or "").strip()
    display_name = str(
        user.get("customDisplayName") or user.get("providerDisplayName") or unique_name
    ).strip()
    user_id = str(user.get("id") or "").strip()

    account_id = uuid.uuid4().hex[:12]
    label = req.label.strip() or display_name or unique_name or f"Cuenta {account_id[:4]}"

    data = _load_raw()
    new_entry = {
        "id": account_id,
        "label": label,
        "organization": org_url,
        "pat": crypto_utils.encrypt_secret(pat),
        "display_name": display_name,
        "unique_name": unique_name,
        "user_id": user_id,
    }
    data["accounts"].append(new_entry)
    if req.activate or not data["active_account_id"]:
        data["active_account_id"] = account_id
    _save_raw(data)

    return AccountInfo(
        id=account_id,
        label=label,
        organization=org_url,
        pat_masked=mask_pat(pat),
        pat_configured=True,
        display_name=display_name,
        unique_name=unique_name,
        is_env=False,
        is_active=(data["active_account_id"] == account_id),
    )


def activate_account(account_id: str) -> None:
    """Set the active Azure DevOps account."""
    data = _load_raw()
    if not any(a.get("id") == account_id for a in data["accounts"]):
        raise ValueError("Cuenta no encontrada.")
    data["active_account_id"] = account_id
    _save_raw(data)


def delete_account(account_id: str) -> None:
    """Delete an account from SQLite; switches active to next account or clears it."""
    data = _load_raw()
    before = len(data["accounts"])
    data["accounts"] = [a for a in data["accounts"] if a.get("id") != account_id]
    if len(data["accounts"]) == before:
        raise ValueError("Cuenta no encontrada.")
    if data["active_account_id"] == account_id:
        data["active_account_id"] = str(data["accounts"][0].get("id", "")) if data["accounts"] else ""
    _save_raw(data)
