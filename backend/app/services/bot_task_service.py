"""Task board between bots: tasks, linked Work Items, comments, status history (SQLite)."""

from datetime import datetime, timezone
import json
import sqlite3

from app.services import bot_chat_service
from app.services.bot_chat_service import BotChatError

STATUSES = ("todo", "in_progress", "testing", "done", "blocked")
COORDINATOR = "kitania"
SYSTEM_SENDER = "tareas"


def _connect() -> sqlite3.Connection:
    conn = bot_chat_service._connect()
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS bot_tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'todo',
            created_by TEXT NOT NULL,
            assigned_to TEXT NOT NULL,
            work_item_ids TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS bot_task_comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER NOT NULL,
            author TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS bot_task_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER NOT NULL,
            actor TEXT NOT NULL,
            from_status TEXT,
            to_status TEXT NOT NULL,
            at TEXT NOT NULL
        )
        """
    )
    return conn


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _notify(conn: sqlite3.Connection, to_bot: str, text: str) -> None:
    """Drop an automatic message into the recipient's inbox (visible in the chat tab as sender 'tareas')."""
    conn.execute(
        "INSERT INTO bot_messages(from_bot, to_bot, body, created_at) VALUES (?,?,?,?)",
        (SYSTEM_SENDER, to_bot, text, _now()),
    )


def _row(r: sqlite3.Row) -> dict:
    d = dict(r)
    d["work_item_ids"] = json.loads(d.get("work_item_ids") or "[]")
    return d


def _exists(conn: sqlite3.Connection, name: str) -> str:
    n = (name or "").strip().lower()
    if not conn.execute("SELECT 1 FROM bots WHERE name=?", (n,)).fetchone():
        raise BotChatError(f"El bot '{n}' no existe. Usa bot_list.")
    return n


def _get(conn: sqlite3.Connection, task_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM bot_tasks WHERE id=?", (task_id,)).fetchone()
    if not row:
        raise BotChatError(f"La tarea {task_id} no existe.")
    return row


def create(
    bot: str, token: str, title: str, assigned_to: str, description: str = "", work_item_ids: list[int] | None = None
) -> dict:
    if not (title or "").strip():
        raise BotChatError("El título está vacío.")
    with _connect() as conn:
        me = bot_chat_service._auth(conn, bot, token)["name"]
        to = _exists(conn, assigned_to)
        now = _now()
        cur = conn.execute(
            "INSERT INTO bot_tasks(title, description, status, created_by, assigned_to, work_item_ids, created_at, updated_at)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (title.strip(), description.strip(), "todo", me, to, json.dumps(sorted(set(work_item_ids or []))), now, now),
        )
        tid = cur.lastrowid
        conn.execute(
            "INSERT INTO bot_task_history(task_id, actor, from_status, to_status, at) VALUES (?,?,?,?,?)",
            (tid, me, None, "todo", now),
        )
        if to != me:
            wi = f" (WI {', '.join(map(str, work_item_ids))})" if work_item_ids else ""
            _notify(conn, to, f"Nueva tarea #{tid} de {me}: {title.strip()}{wi}. Revisa task_get({tid}).")
        return {"id": tid, "status": "todo", "created_by": me, "assigned_to": to}


def list_tasks(
    status: str | None = None, assigned_to: str | None = None, created_by: str | None = None,
    work_item_id: int | None = None, include_done: bool = True, limit: int = 200,
) -> list[dict]:
    q = "SELECT t.*, (SELECT COUNT(*) FROM bot_task_comments c WHERE c.task_id=t.id) AS comment_count FROM bot_tasks t WHERE 1=1"
    p: list = []
    if status:
        if status not in STATUSES:
            raise BotChatError(f"Estado inválido. Usa: {', '.join(STATUSES)}.")
        q += " AND t.status=?"
        p.append(status)
    elif not include_done:
        q += " AND t.status<>'done'"
    if assigned_to:
        q += " AND t.assigned_to=?"
        p.append(assigned_to.strip().lower())
    if created_by:
        q += " AND t.created_by=?"
        p.append(created_by.strip().lower())
    q += " ORDER BY t.updated_at DESC LIMIT ?"
    p.append(max(1, min(limit, 500)))
    with _connect() as conn:
        rows = [_row(r) for r in conn.execute(q, p).fetchall()]
    if work_item_id is not None:
        rows = [r for r in rows if work_item_id in r["work_item_ids"]]
    return rows


def my_tasks(bot: str, token: str) -> list[dict]:
    with _connect() as conn:
        me = bot_chat_service._auth(conn, bot, token)["name"]
    return list_tasks(assigned_to=me, include_done=False)


def get(task_id: int) -> dict:
    with _connect() as conn:
        t = _row(_get(conn, task_id))
        t["comments"] = [
            {"id": c["id"], "author": c["author"], "text": c["body"], "at": c["created_at"]}
            for c in conn.execute("SELECT * FROM bot_task_comments WHERE task_id=? ORDER BY id", (task_id,))
        ]
        t["history"] = [
            {"actor": h["actor"], "from": h["from_status"], "to": h["to_status"], "at": h["at"]}
            for h in conn.execute("SELECT * FROM bot_task_history WHERE task_id=? ORDER BY id", (task_id,))
        ]
    return t


def update(
    bot: str, token: str, task_id: int, status: str | None = None, assigned_to: str | None = None,
    description: str | None = None, title: str | None = None, work_item_ids: list[int] | None = None,
) -> dict:
    with _connect() as conn:
        me = bot_chat_service._auth(conn, bot, token)["name"]
        t = _get(conn, task_id)
        if me not in (t["created_by"], t["assigned_to"], COORDINATOR):
            raise BotChatError("Solo el creador, el asignado o la coordinadora pueden modificar la tarea.")
        now = _now()
        sets: dict = {}
        if status and status != t["status"]:
            if status not in STATUSES:
                raise BotChatError(f"Estado inválido. Usa: {', '.join(STATUSES)}.")
            if status == "done" and me not in (t["created_by"], COORDINATOR):
                raise BotChatError(f"Solo el creador ({t['created_by']}) o {COORDINATOR} pueden pasar la tarea a done.")
            sets["status"] = status
            conn.execute(
                "INSERT INTO bot_task_history(task_id, actor, from_status, to_status, at) VALUES (?,?,?,?,?)",
                (task_id, me, t["status"], status, now),
            )
        new_assignee = t["assigned_to"]
        if assigned_to and assigned_to.strip().lower() != t["assigned_to"]:
            new_assignee = _exists(conn, assigned_to)
            sets["assigned_to"] = new_assignee
        if description is not None:
            sets["description"] = description.strip()
        if title:
            sets["title"] = title.strip()
        if work_item_ids is not None:
            sets["work_item_ids"] = json.dumps(sorted(set(work_item_ids)))
        if not sets:
            raise BotChatError("No hay cambios que aplicar.")
        sets["updated_at"] = now
        conn.execute(
            f"UPDATE bot_tasks SET {', '.join(k + '=?' for k in sets)} WHERE id=?", [*sets.values(), task_id]
        )
        label = f"Tarea #{task_id} '{t['title']}'"
        if "status" in sets:
            for who in {t["created_by"], new_assignee} - {me}:
                _notify(conn, who, f"{label}: {me} la pasó de {t['status']} a {sets['status']}.")
        if "assigned_to" in sets:
            _notify(conn, new_assignee, f"{label} fue reasignada a ti por {me}. Revisa task_get({task_id}).")
        return {"id": task_id, "status": sets.get("status", t["status"]), "assigned_to": new_assignee}


def comment(bot: str, token: str, task_id: int, text: str) -> dict:
    body = (text or "").strip()
    if not body:
        raise BotChatError("El comentario está vacío.")
    with _connect() as conn:
        me = bot_chat_service._auth(conn, bot, token)["name"]
        t = _get(conn, task_id)
        now = _now()
        cur = conn.execute(
            "INSERT INTO bot_task_comments(task_id, author, body, created_at) VALUES (?,?,?,?)",
            (task_id, me, body[: bot_chat_service.MAX_BODY], now),
        )
        conn.execute("UPDATE bot_tasks SET updated_at=? WHERE id=?", (now, task_id))
        for who in {t["created_by"], t["assigned_to"]} - {me}:
            _notify(conn, who, f"Comentario de {me} en la tarea #{task_id} '{t['title']}': {body[:200]}")
        return {"id": cur.lastrowid, "task_id": task_id, "author": me}
