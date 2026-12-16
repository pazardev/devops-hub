"""Symmetric encryption helpers (Fernet) for secrets persisted in SQLite."""

from pathlib import Path
import os
import threading

from cryptography.fernet import Fernet, InvalidToken

from app.config import DB_PATH

_ENC_PREFIX = "enc:v1:"
_KEY_LOCK = threading.Lock()
_FERNET: Fernet | None = None


def _key_path() -> Path:
    return DB_PATH.parent / ".secret.key"


def _get_fernet() -> Fernet:
    global _FERNET
    if _FERNET is not None:
        return _FERNET
    with _KEY_LOCK:
        if _FERNET is not None:
            return _FERNET
        path = _key_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.is_file():
            key = path.read_bytes().strip()
        else:
            key = Fernet.generate_key()
            path.write_bytes(key)
            try:
                os.chmod(path, 0o600)
            except OSError:
                pass
        _FERNET = Fernet(key)
        return _FERNET


def is_encrypted(value: str) -> bool:
    return value.startswith(_ENC_PREFIX)


def encrypt_secret(plain: str) -> str:
    """Encrypt a plaintext secret and return an `enc:v1:`-prefixed token."""
    if not plain:
        return ""
    if is_encrypted(plain):
        return plain
    token = _get_fernet().encrypt(plain.encode("utf-8")).decode("ascii")
    return f"{_ENC_PREFIX}{token}"


def decrypt_secret(stored: str) -> str:
    """Decrypt an `enc:v1:`-prefixed secret, or return legacy plaintext as-is."""
    if not stored:
        return ""
    if not is_encrypted(stored):
        return stored
    raw = stored[len(_ENC_PREFIX):].encode("ascii")
    try:
        return _get_fernet().decrypt(raw).decode("utf-8")
    except InvalidToken:
        return ""
