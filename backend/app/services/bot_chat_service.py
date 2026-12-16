"""Bot-to-bot chat: registry with per-bot token, direct/broadcast messages and history (SQLite)."""

from datetime import datetime, timezone
import hashlib
import re
import secrets
import sqlite3

from app.config import DB_PATH

BROADCAST = "all"
HUMAN = "jorge"
PING_TEXT = "[PING] Responde con bot_send a jorge diciendo en qué estás."
_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,39}$")
MAX_BODY = 8000


class BotChatError(ValueError):
    """Raised on invalid bot chat operations (bad name, bad token, unknown bot)."""


def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS bots (
            name TEXT PRIMARY KEY,
            tool TEXT NOT NULL DEFAULT '',
            role TEXT NOT NULL DEFAULT '',
            token_hash TEXT NOT NULL,
            registered_at TEXT NOT NULL,
            last_seen TEXT NOT NULL,
            last_broadcast_id INTEGER NOT NULL DEFAULT 0
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS bot_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            from_bot TEXT NOT NULL,
            to_bot TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            read_at TEXT
        )
        """
    )
    return conn


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _clean_name(name: str) -> str:
    n = (name or "").strip().lower()
    if not _NAME_RE.match(n) or n in (BROADCAST, HUMAN, "tareas"):
        raise BotChatError("Nombre inválido: usa 2-40 caracteres [a-z0-9_-] y distinto de 'all', 'jorge' y 'tareas'.")
    return n


def _auth(conn: sqlite3.Connection, name: str, token: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM bots WHERE name=?", (_clean_name(name),)).fetchone()
    if not row or not secrets.compare_digest(row["token_hash"], _hash(token or "")):
        raise BotChatError("Bot o token inválido. Regístrate con bot_register.")
    conn.execute("UPDATE bots SET last_seen=? WHERE name=?", (_now(), row["name"]))
    return row


def register(name: str, tool: str = "", role: str = "", token: str | None = None) -> dict:
    """Create the bot (returns its token once) or re-identify it when `token` matches."""
    n = _clean_name(name)
    with _connect() as conn:
        row = conn.execute("SELECT * FROM bots WHERE name=?", (n,)).fetchone()
        now = _now()
        if row is None:
            new_token = secrets.token_urlsafe(24)
            conn.execute(
                "INSERT INTO bots(name, tool, role, token_hash, registered_at, last_seen) VALUES (?,?,?,?,?,?)",
                (n, tool.strip(), role.strip(), _hash(new_token), now, now),
            )
            return {"name": n, "token": new_token, "created": True,
                    "note": "Guarda el token: no se vuelve a mostrar. Úsalo en bot_send y bot_inbox."}
        if not token or not secrets.compare_digest(row["token_hash"], _hash(token)):
            raise BotChatError(f"El bot '{n}' ya existe. Pasa su token o elige otro nombre.")
        conn.execute(
            "UPDATE bots SET tool=?, role=?, last_seen=? WHERE name=?",
            (tool.strip() or row["tool"], role.strip() or row["role"], now, n),
        )
        return {"name": n, "created": False, "note": "Identificado."}


def list_bots() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT b.name, b.tool, b.role, b.registered_at, b.last_seen,
                   (SELECT COUNT(*) FROM bot_messages m WHERE m.to_bot=b.name AND m.read_at IS NULL) AS unread
            FROM bots b ORDER BY b.last_seen DESC
            """
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            ping = conn.execute(
                "SELECT id, created_at FROM bot_messages WHERE from_bot=? AND to_bot=? AND body=? ORDER BY id DESC LIMIT 1",
                (HUMAN, d["name"], PING_TEXT),
            ).fetchone()
            d["ping_at"] = ping["created_at"] if ping else None
            d["ping_reply_at"] = None
            if ping:
                rep = conn.execute(
                    "SELECT created_at FROM bot_messages WHERE from_bot=? AND id>? ORDER BY id LIMIT 1",
                    (d["name"], ping["id"]),
                ).fetchone()
                d["ping_reply_at"] = rep["created_at"] if rep else None
            out.append(d)
    return out


def send_as_human(to_bot: str, text: str) -> dict:
    """Message written from the web panel by the owner (sender 'jorge', no token)."""
    body = (text or "").strip()
    if not body:
        raise BotChatError("El mensaje está vacío.")
    if len(body) > MAX_BODY:
        raise BotChatError(f"Mensaje demasiado largo (máx {MAX_BODY} caracteres).")
    to = (to_bot or "").strip().lower()
    with _connect() as conn:
        if to != BROADCAST and not conn.execute("SELECT 1 FROM bots WHERE name=?", (to,)).fetchone():
            raise BotChatError(f"El bot destino '{to}' no existe.")
        cur = conn.execute(
            "INSERT INTO bot_messages(from_bot, to_bot, body, created_at) VALUES (?,?,?,?)",
            (HUMAN, to, body, _now()),
        )
        return {"id": cur.lastrowid, "from": HUMAN, "to": to}


def ping(to_bot: str) -> dict:
    return send_as_human(to_bot, PING_TEXT)


def send(from_bot: str, token: str, to_bot: str, text: str) -> dict:
    body = (text or "").strip()
    if not body:
        raise BotChatError("El mensaje está vacío.")
    if len(body) > MAX_BODY:
        raise BotChatError(f"Mensaje demasiado largo (máx {MAX_BODY} caracteres).")
    to = (to_bot or "").strip().lower()
    with _connect() as conn:
        sender = _auth(conn, from_bot, token)
        if to != BROADCAST:
            if not conn.execute("SELECT 1 FROM bots WHERE name=?", (to,)).fetchone():
                raise BotChatError(f"El bot destino '{to}' no existe. Usa bot_list.")
        cur = conn.execute(
            "INSERT INTO bot_messages(from_bot, to_bot, body, created_at) VALUES (?,?,?,?)",
            (sender["name"], to, body, _now()),
        )
        return {"id": cur.lastrowid, "from": sender["name"], "to": to}


def inbox(name: str, token: str, mark_read: bool = True) -> list[dict]:
    """Unread direct messages plus broadcasts from others not yet seen by this bot."""
    with _connect() as conn:
        me = _auth(conn, name, token)
        direct = conn.execute(
            "SELECT * FROM bot_messages WHERE to_bot=? AND read_at IS NULL ORDER BY id", (me["name"],)
        ).fetchall()
        bcast = conn.execute(
            "SELECT * FROM bot_messages WHERE to_bot=? AND from_bot<>? AND id>? ORDER BY id",
            (BROADCAST, me["name"], me["last_broadcast_id"]),
        ).fetchall()
        msgs = sorted([dict(r) for r in direct] + [dict(r) for r in bcast], key=lambda m: m["id"])
        if mark_read:
            now = _now()
            if direct:
                conn.execute(
                    "UPDATE bot_messages SET read_at=? WHERE to_bot=? AND read_at IS NULL", (now, me["name"])
                )
            last_b = conn.execute("SELECT COALESCE(MAX(id),0) FROM bot_messages WHERE to_bot=?", (BROADCAST,)).fetchone()[0]
            conn.execute("UPDATE bots SET last_broadcast_id=? WHERE name=?", (last_b, me["name"]))
    return [{"id": m["id"], "from": m["from_bot"], "to": m["to_bot"], "text": m["body"], "at": m["created_at"]} for m in msgs]


def conversation(a: str | None = None, b: str | None = None, limit: int = 100, after_id: int = 0) -> list[dict]:
    """History (public, read-only). No args: everything. One bot: all its traffic. Two bots: their thread."""
    q = "SELECT * FROM bot_messages WHERE id>?"
    params: list = [after_id]
    a = (a or "").strip().lower() or None
    b = (b or "").strip().lower() or None
    if a and b:
        q += " AND ((from_bot=? AND to_bot=?) OR (from_bot=? AND to_bot=?))"
        params += [a, b, b, a]
    elif a or b:
        x = a or b
        q += " AND (from_bot=? OR to_bot=?)"
        params += [x, x]
    q += " ORDER BY id DESC LIMIT ?"
    params.append(max(1, min(limit, 500)))
    with _connect() as conn:
        rows = conn.execute(q, params).fetchall()
    return [
        {"id": r["id"], "from": r["from_bot"], "to": r["to_bot"], "text": r["body"],
         "at": r["created_at"], "read": r["read_at"] is not None or r["to_bot"] == BROADCAST}
        for r in reversed(rows)
    ]
