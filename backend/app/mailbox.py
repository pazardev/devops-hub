"""Buzón compartido entre Bots (Radar, Pedro, Kitania). JSON + bloqueo de archivo (fcntl)."""

import fcntl
import json
import os
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from app.config import DB_PATH

# shortcut: archivo JSON completo se reescribe en cada operación; migrar a SQLite si pasa de ~miles de mensajes.
MAILBOX_PATH = Path(os.getenv("DEVOPS_HUB_MAILBOX_PATH", str(DB_PATH.parent / "buzon.json")))
_TZ = ZoneInfo("America/Bogota")


@contextmanager
def _locked():
    MAILBOX_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(str(MAILBOX_PATH) + ".lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)


def _load() -> list[dict]:
    try:
        return json.loads(MAILBOX_PATH.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []


def _save(msgs: list[dict]) -> None:
    tmp = MAILBOX_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(msgs, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, MAILBOX_PATH)


USUARIOS = ["Radar", "Viviana", "Kitania", "Pedro"]
_CANON = {u.lower(): u for u in USUARIOS}


def _name(value: str, campo: str) -> str:
    u = _CANON.get(str(value).strip().lower())
    if not u:
        raise ValueError(f"'{campo}': nombre desconocido {value!r}. Válidos: {', '.join(USUARIOS)}")
    return u


def send(de: str, para: str | list[str], texto: str) -> dict:
    if not str(texto).strip():
        raise ValueError("'texto' es obligatorio")
    remitente = _name(de, "de")
    if isinstance(para, str) and para.strip().lower() == "todos":
        dest = [u for u in USUARIOS if u != remitente]
    else:
        items = [para] if isinstance(para, str) else list(para)
        if not items:
            raise ValueError("'para' no puede estar vacío")
        dest = list(dict.fromkeys(_name(x, "para") for x in items))
    with _locked():
        msgs = _load()
        msg = {
            "id": max((m["id"] for m in msgs), default=0) + 1,
            "de": remitente,
            "para": dest,
            "texto": texto,
            "creado_en": datetime.now(_TZ).isoformat(timespec="seconds"),
            "leido_por": [],
        }
        msgs.append(msg)
        _save(msgs)
    return {"id": msg["id"], "para": dest}


def read(quien: str, solo_no_leidos: bool = True, marcar_leidos: bool = True) -> list[dict]:
    yo = _name(quien, "quien")
    with _locked():
        msgs = _load()
        mios = [m for m in msgs if yo in m["para"] and not (solo_no_leidos and yo in m["leido_por"])]
        out = [dict(m, leido_por=list(m["leido_por"])) for m in mios]
        if marcar_leidos and mios:
            for m in mios:
                if yo not in m["leido_por"]:
                    m["leido_por"].append(yo)
            _save(msgs)
    return out
