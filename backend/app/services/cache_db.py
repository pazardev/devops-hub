"""Local SQLite cache for DevOps Hub Work Items."""

from datetime import datetime, timezone
import json
import sqlite3

from app.config import DB_PATH
from app.models import WorkItemsResponse


def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=15)
    conn.execute("PRAGMA journal_mode=WAL;")
    return conn


def init_db() -> None:
    """Create cache tables if they do not exist."""
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS work_items_cache (
                cache_key TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS generic_cache (
                cache_key TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS app_settings (
                setting_key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


def get_setting(setting_key: str) -> tuple[dict, str] | None:
    """Return (setting_dict, updated_at) from SQLite app_settings, or None."""
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT value_json, updated_at FROM app_settings WHERE setting_key = ?",
            (setting_key,),
        ).fetchone()
    if not row:
        return None
    return json.loads(row[0]), row[1]


def save_setting(setting_key: str, value: dict) -> str:
    """Persist a settings dict in SQLite app_settings and return UTC timestamp."""
    init_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO app_settings (setting_key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(setting_key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at
            """,
            (setting_key, json.dumps(value, ensure_ascii=False), now_iso),
        )
        conn.commit()
    return now_iso


def get_cached_json(cache_key: str) -> tuple[object, str] | None:
    """Return (parsed_json, updated_at) from generic_cache, or None if not found."""
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT payload_json, updated_at FROM generic_cache WHERE cache_key = ?",
            (cache_key,),
        ).fetchone()
    if not row:
        return None
    return json.loads(row[0]), row[1]


def save_cached_json(cache_key: str, payload: object) -> str:
    """Persist any JSON-serializable payload in generic_cache and return UTC timestamp."""
    init_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO generic_cache (cache_key, payload_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = excluded.updated_at
            """,
            (cache_key, json.dumps(payload, ensure_ascii=False), now_iso),
        )
        conn.commit()
    return now_iso


def invalidate_cache_prefix(prefix: str) -> None:
    """Delete generic_cache entries matching a key prefix."""
    init_db()
    with _connect() as conn:
        conn.execute("DELETE FROM generic_cache WHERE cache_key LIKE ?", (f"{prefix}%",))
        conn.commit()


def update_cached_pr_vote(pr_id: int, vote_code: int) -> None:
    """Update my_vote for a PR across cached pr_reviews snapshots."""
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            "SELECT cache_key, payload_json FROM generic_cache WHERE cache_key LIKE 'pr_reviews:%'"
        ).fetchall()
        for cache_key, payload_json in rows:
            data = json.loads(payload_json)
            changed = False
            for item in data.get("items", []):
                if item.get("id") == pr_id:
                    item["my_vote"] = vote_code
                    changed = True
            if changed:
                conn.execute(
                    "UPDATE generic_cache SET payload_json = ? WHERE cache_key = ?",
                    (json.dumps(data, ensure_ascii=False), cache_key),
                )
        conn.commit()


def get_cached_work_items(cache_key: str) -> WorkItemsResponse | None:
    """Return cached WorkItemsResponse for the given key, or None if not cached."""
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT payload_json, updated_at FROM work_items_cache WHERE cache_key = ?",
            (cache_key,),
        ).fetchone()
    if not row:
        return None
    data = json.loads(row[0])
    data["from_cache"] = True
    data["last_updated_at"] = row[1]
    return WorkItemsResponse(**data)


def save_cached_work_items(cache_key: str, response: WorkItemsResponse) -> str:
    """Persist a WorkItemsResponse snapshot in SQLite and return the UTC timestamp."""
    init_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    payload = response.model_dump(exclude={"from_cache", "last_updated_at"})
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO work_items_cache (cache_key, payload_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = excluded.updated_at
            """,
            (cache_key, json.dumps(payload, ensure_ascii=False), now_iso),
        )
        conn.commit()
    return now_iso


def update_cached_item_state(item_id: int, new_state: str) -> None:
    """Update a Work Item's state across all cached snapshots so local cache stays fresh."""
    init_db()
    with _connect() as conn:
        rows = conn.execute("SELECT cache_key, payload_json FROM work_items_cache").fetchall()
        for cache_key, payload_json in rows:
            data = json.loads(payload_json)
            changed = False
            for item in data.get("items", []):
                if item.get("id") == item_id:
                    item["state"] = new_state
                    changed = True
            if changed:
                conn.execute(
                    "UPDATE work_items_cache SET payload_json = ? WHERE cache_key = ?",
                    (json.dumps(data, ensure_ascii=False), cache_key),
                )
        conn.commit()


def update_cached_items_relations(relations_by_id: dict[int, list[dict]]) -> None:
    """Persist resolved related_items into existing SQLite cache snapshots."""
    if not relations_by_id:
        return
    init_db()
    with _connect() as conn:
        rows = conn.execute("SELECT cache_key, payload_json FROM work_items_cache").fetchall()
        for cache_key, payload_json in rows:
            data = json.loads(payload_json)
            changed = False
            for item in data.get("items", []):
                iid = item.get("id")
                if iid in relations_by_id:
                    item["related_items"] = relations_by_id[iid]
                    changed = True
            if changed:
                conn.execute(
                    "UPDATE work_items_cache SET payload_json = ? WHERE cache_key = ?",
                    (json.dumps(data, ensure_ascii=False), cache_key),
                )
        conn.commit()
