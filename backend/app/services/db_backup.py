"""Safety net for the hub's SQLite data (bots, chats, tasks, reports).

The live DB sits in a Docker volume. Snapshots are written to a host-mounted folder so the data survives a
lost/pruned volume: on startup, if the DB has no bot data and a snapshot exists, the latest snapshot is restored.
"""

from datetime import datetime, timezone
import os
from pathlib import Path
import shutil
import sqlite3
import threading
import time

from app.config import DB_PATH

BACKUP_DIR = Path(os.getenv("DEVOPS_HUB_BACKUP_DIR", "/app/backups"))
KEEP = int(os.getenv("DEVOPS_HUB_BACKUP_KEEP", "30"))
INTERVAL_SEC = int(os.getenv("DEVOPS_HUB_BACKUP_INTERVAL_SEC", str(3 * 3600)))
MIN_GAP_SEC = 15 * 60
PREFIX = "devops_hub-"
# Tables whose rows are worth protecting (everything else is a rebuildable cache).
PRECIOUS = ("bots", "bot_messages", "bot_tasks", "bot_reports")

_lock = threading.Lock()


def _snapshots() -> list[Path]:
    if not BACKUP_DIR.exists():
        return []
    return sorted(BACKUP_DIR.glob(f"{PREFIX}*.db"))


def _count(db: Path) -> int:
    """Total rows in the precious tables (0 if the DB or tables do not exist)."""
    if not db.exists():
        return 0
    try:
        conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=10)
        total = 0
        for t in PRECIOUS:
            try:
                total += conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
            except sqlite3.OperationalError:
                continue
        conn.close()
        return total
    except sqlite3.Error:
        return 0


def _validate_sqlite(path: Path) -> None:
    """Verify the file has a valid SQLite 3 header and passes integrity_check."""
    if not path.is_file() or path.stat().st_size < 100:
        raise ValueError("El archivo no es una base de datos SQLite válida (muy pequeño o inexistente).")
    with path.open("rb") as fh:
        header = fh.read(16)
    if header != b"SQLite format 3\x00":
        raise ValueError("El archivo no tiene una cabecera SQLite 3 válida.")
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=10)
        try:
            row = conn.execute("PRAGMA integrity_check;").fetchone()
            if not row or row[0] != "ok":
                raise ValueError(f"La base de datos falló integrity_check: {row[0] if row else 'desconocido'}")
        finally:
            conn.close()
    except sqlite3.Error as exc:
        raise ValueError(f"Error abriendo la base de datos SQLite: {exc}") from exc


def get_db_info() -> dict:
    """Return metadata about the active SQLite DB file and backups folder."""
    exists = DB_PATH.exists()
    st = DB_PATH.stat() if exists else None
    snaps = _snapshots()
    return {
        "db_path": str(DB_PATH),
        "backup_dir": str(BACKUP_DIR),
        "exists": exists,
        "size_bytes": st.st_size if st else 0,
        "updated_at": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat() if st else None,
        "records": _count(DB_PATH),
        "backups_count": len(snaps),
    }


def list_backups() -> list[dict]:
    out = []
    for p in reversed(_snapshots()):
        st = p.stat()
        out.append(
            {
                "name": p.name,
                "size_bytes": st.st_size,
                "created_at": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat(),
                "records": _count(p),
            }
        )
    return out


def _create_snapshot_unlocked() -> dict:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{PREFIX}{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}.db"
    tmp = BACKUP_DIR / (name + ".tmp")
    target = BACKUP_DIR / name
    # Avoid overwriting if two backups happen within the same second
    if target.exists():
        name = f"{PREFIX}{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-%f')}.db"
        tmp = BACKUP_DIR / (name + ".tmp")
        target = BACKUP_DIR / name
    conn = sqlite3.connect(str(DB_PATH), timeout=30)
    try:
        conn.execute("VACUUM INTO ?", (str(tmp),))
    finally:
        conn.close()
    os.replace(tmp, target)
    for old in _snapshots()[:-KEEP]:
        old.unlink(missing_ok=True)
    return {"created": True, "name": name, "records": _count(target), "size_bytes": target.stat().st_size}


def backup_now(force: bool = False) -> dict:
    """Consistent snapshot via VACUUM INTO. Skips if there is no data or the last snapshot is very recent."""
    with _lock:
        if not DB_PATH.exists():
            return {"created": False, "reason": "El archivo de base de datos aún no existe."}
        if not force and _count(DB_PATH) == 0:
            return {"created": False, "reason": "La base no tiene datos de bots todavía."}
        snaps = _snapshots()
        if snaps and not force and time.time() - snaps[-1].stat().st_mtime < MIN_GAP_SEC:
            return {"created": False, "reason": "Ya hay un respaldo reciente.", "latest": snaps[-1].name}
        return _create_snapshot_unlocked()


def restore_backup(name: str) -> dict:
    """Restore a specific snapshot from BACKUP_DIR into the active DB_PATH."""
    clean_name = Path(name).name
    if not clean_name or clean_name != name or not clean_name.endswith(".db"):
        raise ValueError("Nombre de respaldo inválido.")
    snap = (BACKUP_DIR / clean_name).resolve()
    if BACKUP_DIR.resolve() not in snap.parents or not snap.is_file():
        raise FileNotFoundError(f"No se encontró el respaldo {clean_name}.")

    _validate_sqlite(snap)

    with _lock:
        pre_backup = None
        if DB_PATH.exists() and DB_PATH.stat().st_size > 0:
            try:
                pre_backup = _create_snapshot_unlocked().get("name")
            except Exception:
                pre_backup = None
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        for suffix in ("", "-wal", "-shm"):
            Path(str(DB_PATH) + suffix).unlink(missing_ok=True)
        shutil.copy2(snap, DB_PATH)
        return {
            "restored": True,
            "from": snap.name,
            "records": _count(DB_PATH),
            "size_bytes": DB_PATH.stat().st_size,
            "pre_backup": pre_backup,
        }


def delete_backup(name: str) -> dict:
    """Delete a specific backup snapshot from BACKUP_DIR."""
    clean_name = Path(name).name
    if not clean_name or clean_name != name or not clean_name.endswith(".db"):
        raise ValueError("Nombre de respaldo inválido.")
    snap = (BACKUP_DIR / clean_name).resolve()
    if BACKUP_DIR.resolve() not in snap.parents or not snap.is_file():
        raise FileNotFoundError(f"No se encontró el respaldo {clean_name}.")
    with _lock:
        snap.unlink()
    return {"deleted": True, "name": clean_name}


def replace_db_bytes(data: bytes, filename: str = "devops_hub.db") -> dict:
    """Validate uploaded SQLite bytes and replace the active DB_PATH."""
    if not data or len(data) < 100:
        raise ValueError("El archivo subido está vacío o es demasiado pequeño.")
    if not data.startswith(b"SQLite format 3\x00"):
        raise ValueError("El archivo subido no es una base de datos SQLite 3 válida.")

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = DB_PATH.parent / f".upload-{int(time.time() * 1000)}.db.tmp"
    try:
        tmp.write_bytes(data)
        _validate_sqlite(tmp)
        with _lock:
            pre_backup = None
            if DB_PATH.exists() and DB_PATH.stat().st_size > 0:
                try:
                    pre_backup = _create_snapshot_unlocked().get("name")
                except Exception:
                    pre_backup = None
            for suffix in ("", "-wal", "-shm"):
                Path(str(DB_PATH) + suffix).unlink(missing_ok=True)
            os.replace(tmp, DB_PATH)
            return {
                "replaced": True,
                "filename": Path(filename).name or "devops_hub.db",
                "size_bytes": DB_PATH.stat().st_size,
                "records": _count(DB_PATH),
                "pre_backup": pre_backup,
            }
    finally:
        tmp.unlink(missing_ok=True)


def restore_if_empty() -> dict:
    """If the live DB holds no bot data but a snapshot does, restore the most recent useful snapshot."""
    with _lock:
        if _count(DB_PATH) > 0:
            return {"restored": False, "reason": "La base ya tiene datos."}
        for snap in reversed(_snapshots()):
            if _count(snap) > 0:
                DB_PATH.parent.mkdir(parents=True, exist_ok=True)
                for suffix in ("", "-wal", "-shm"):
                    Path(str(DB_PATH) + suffix).unlink(missing_ok=True)
                shutil.copy2(snap, DB_PATH)
                return {"restored": True, "from": snap.name, "records": _count(DB_PATH)}
        return {"restored": False, "reason": "No hay respaldos con datos."}


def _loop() -> None:
    while True:
        time.sleep(INTERVAL_SEC)
        try:
            backup_now()
        except Exception:  # noqa: BLE001 - a failed snapshot must never take the hub down
            pass


def start() -> dict:
    """Run at startup: restore if empty, take a first snapshot, then snapshot periodically."""
    info: dict = {}
    try:
        info["restore"] = restore_if_empty()
        info["backup"] = backup_now()
    except Exception as exc:  # noqa: BLE001
        info["error"] = str(exc)
    threading.Thread(target=_loop, name="db-backup", daemon=True).start()
    return info
