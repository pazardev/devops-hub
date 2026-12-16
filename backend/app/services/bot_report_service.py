"""Novedades: reports posted by bots (errors found in logs, findings). Deduplicated, with status and history."""

from datetime import datetime, timezone
import hashlib
import json
import re
import sqlite3

from app.services import bot_chat_service
from app.services.bot_chat_service import BotChatError

SEVERITIES = ("critical", "error", "warning", "info")
STATUSES = ("new", "seen", "resolved", "ignored")
OPEN_STATUSES = ("new", "seen")
HUMAN = bot_chat_service.HUMAN
MAX_BODY = 20000


def _connect() -> sqlite3.Connection:
    conn = bot_chat_service._connect()
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS bot_reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            fingerprint TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL DEFAULT '',
            severity TEXT NOT NULL DEFAULT 'error',
            environment TEXT NOT NULL DEFAULT '',
            source TEXT NOT NULL DEFAULT '',
            reporter TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'new',
            count INTEGER NOT NULL DEFAULT 1,
            work_item_ids TEXT NOT NULL DEFAULT '[]',
            first_seen TEXT NOT NULL,
            last_seen TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS bot_report_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            report_id INTEGER NOT NULL,
            actor TEXT NOT NULL,
            kind TEXT NOT NULL,
            text TEXT NOT NULL DEFAULT '',
            at TEXT NOT NULL
        )
        """
    )
    return conn


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _fingerprint(environment: str, source: str, title: str) -> str:
    norm = re.sub(r"\d+", "#", f"{environment}|{source}|{title}".lower())
    return hashlib.sha1(norm.encode()).hexdigest()[:16]


def _row(r: sqlite3.Row) -> dict:
    d = dict(r)
    d["work_item_ids"] = json.loads(d.get("work_item_ids") or "[]")
    d.pop("fingerprint", None)
    return d


def _event(conn: sqlite3.Connection, report_id: int, actor: str, kind: str, text: str = "") -> None:
    conn.execute(
        "INSERT INTO bot_report_events(report_id, actor, kind, text, at) VALUES (?,?,?,?,?)",
        (report_id, actor, kind, text, _now()),
    )


def post(
    bot: str, token: str, title: str, body: str = "", severity: str = "error", environment: str = "",
    source: str = "", occurrences: int = 1, work_item_ids: list[int] | None = None,
) -> dict:
    """Create a report, or add occurrences to the open one with the same environment+source+title."""
    title = (title or "").strip()
    if not title:
        raise BotChatError("El título está vacío.")
    sev = (severity or "error").strip().lower()
    if sev not in SEVERITIES:
        raise BotChatError(f"Severidad inválida. Usa: {', '.join(SEVERITIES)}.")
    env = (environment or "").strip().upper()
    src = (source or "").strip()
    occ = max(1, int(occurrences or 1))
    text = (body or "").strip()[:MAX_BODY]
    fp = _fingerprint(env, src, title)
    with _connect() as conn:
        me = bot_chat_service._auth(conn, bot, token)["name"]
        now = _now()
        row = conn.execute(
            "SELECT * FROM bot_reports WHERE fingerprint=? ORDER BY id DESC LIMIT 1", (fp,)
        ).fetchone()
        if row and row["status"] in OPEN_STATUSES:
            wis = sorted(set(json.loads(row["work_item_ids"])) | set(work_item_ids or []))
            sets = {"count": row["count"] + occ, "last_seen": now, "updated_at": now, "work_item_ids": json.dumps(wis)}
            if text:
                sets["body"] = text
            if SEVERITIES.index(sev) < SEVERITIES.index(row["severity"]):
                sets["severity"] = sev
            conn.execute(
                f"UPDATE bot_reports SET {', '.join(k + '=?' for k in sets)} WHERE id=?", [*sets.values(), row["id"]]
            )
            _event(conn, row["id"], me, "occurrence", f"+{occ} ocurrencia(s)" + (f": {text[:300]}" if text else ""))
            return {"id": row["id"], "created": False, "count": row["count"] + occ, "status": row["status"]}
        cur = conn.execute(
            "INSERT INTO bot_reports(fingerprint, title, body, severity, environment, source, reporter, status, count,"
            " work_item_ids, first_seen, last_seen, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (fp, title, text, sev, env, src, me, "new", occ, json.dumps(sorted(set(work_item_ids or []))), now, now, now),
        )
        rid = cur.lastrowid
        _event(conn, rid, me, "created", "Reapareció tras estar resuelta" if row else "Reporte creado")
        return {"id": rid, "created": True, "count": occ, "status": "new"}


def list_reports(
    status: str | None = None, severity: str | None = None, environment: str | None = None,
    source: str | None = None, reporter: str | None = None, open_only: bool = False, limit: int = 200,
) -> list[dict]:
    q = "SELECT * FROM bot_reports WHERE 1=1"
    p: list = []
    if status:
        if status not in STATUSES:
            raise BotChatError(f"Estado inválido. Usa: {', '.join(STATUSES)}.")
        q += " AND status=?"
        p.append(status)
    elif open_only:
        q += " AND status IN ('new','seen')"
    if severity:
        q += " AND severity=?"
        p.append(severity.lower())
    if environment:
        q += " AND environment=?"
        p.append(environment.upper())
    if source:
        q += " AND source LIKE ?"
        p.append(f"%{source}%")
    if reporter:
        q += " AND reporter=?"
        p.append(reporter.lower())
    q += " ORDER BY last_seen DESC LIMIT ?"
    p.append(max(1, min(limit, 500)))
    with _connect() as conn:
        return [_row(r) for r in conn.execute(q, p).fetchall()]


def get(report_id: int) -> dict:
    with _connect() as conn:
        r = conn.execute("SELECT * FROM bot_reports WHERE id=?", (report_id,)).fetchone()
        if not r:
            raise BotChatError(f"El reporte {report_id} no existe.")
        d = _row(r)
        d["events"] = [
            dict(e) for e in conn.execute("SELECT actor, kind, text, at FROM bot_report_events WHERE report_id=? ORDER BY id", (report_id,))
        ]
    return d


def _apply(conn: sqlite3.Connection, report_id: int, actor: str, status: str | None, comment: str | None,
           work_item_ids: list[int] | None) -> dict:
    r = conn.execute("SELECT * FROM bot_reports WHERE id=?", (report_id,)).fetchone()
    if not r:
        raise BotChatError(f"El reporte {report_id} no existe.")
    now = _now()
    sets: dict = {}
    if status and status != r["status"]:
        if status not in STATUSES:
            raise BotChatError(f"Estado inválido. Usa: {', '.join(STATUSES)}.")
        sets["status"] = status
        _event(conn, report_id, actor, "status", f"{r['status']} → {status}")
    if comment and comment.strip():
        _event(conn, report_id, actor, "comment", comment.strip()[:2000])
        sets.setdefault("updated_at", now)
    if work_item_ids is not None:
        sets["work_item_ids"] = json.dumps(sorted(set(work_item_ids)))
    if not sets:
        raise BotChatError("No hay cambios que aplicar.")
    sets["updated_at"] = now
    conn.execute(f"UPDATE bot_reports SET {', '.join(k + '=?' for k in sets)} WHERE id=?", [*sets.values(), report_id])
    return {"id": report_id, "status": sets.get("status", r["status"])}


def update(bot: str, token: str, report_id: int, status: str | None = None, comment: str | None = None,
           work_item_ids: list[int] | None = None) -> dict:
    with _connect() as conn:
        me = bot_chat_service._auth(conn, bot, token)["name"]
        return _apply(conn, report_id, me, status, comment, work_item_ids)


def update_as_human(report_id: int, status: str | None = None, comment: str | None = None) -> dict:
    with _connect() as conn:
        return _apply(conn, report_id, HUMAN, status, comment, None)
