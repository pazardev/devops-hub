"""Configuration for DevOps Hub."""

from pathlib import Path
import os

APP_VERSION: str = "1.1.0"
ORG_URL: str = os.getenv("AZDO_ORG_URL", "https://dev.azure.com/your-org")
PR_PROJECT: str = os.getenv("AZDO_PR_PROJECT", "")
DEFAULT_PROJECTS: list[str] = [
    p.strip()
    for p in os.getenv("AZDO_DEFAULT_PROJECTS", "").split(",")
    if p.strip()
]
TARGET_STATES: tuple[str, ...] = (
    "New",
    "In Progress",
    "Ready",
    "QA",
    "Dependency",
    "Blocked",
    "Open",
)
STATE_ORDER: list[str] = [
    "In Progress",
    "New",
    "Open",
    "Ready",
    "QA",
    "Dependency",
    "Blocked",
]
ALLOWED_TRANSITIONS: tuple[str, ...] = ("New", "In Progress", "Ready", "QA")

WORKSPACE_DIR: Path = Path(
    os.getenv("DEVOPS_HUB_WORKSPACE") or os.getenv("CELERIS_WORKSPACE") or "/workspace"
).resolve()
STATIC_DIR: Path = Path(os.getenv("STATIC_DIR", "/app/static")).resolve()
DB_PATH: Path = Path(os.getenv("DEVOPS_HUB_DB_PATH", "/app/data/devops_hub.db")).resolve()
