"""Shared helper for executing Azure CLI (`az`) commands."""

import json
import os
import subprocess
from typing import Any

from app.config import ORG_URL


class AzCliError(RuntimeError):
    """Raised when an Azure CLI command fails."""


def run_az(args: list[str], *, include_org: bool = True, timeout: int = 45) -> Any:
    """Execute an `az` CLI command and parse its JSON output."""
    from app.services.accounts_service import get_active_credentials

    pat, org_url = get_active_credentials()
    cmd = ["az", *args]
    if include_org:
        cmd.extend(["--org", org_url or ORG_URL])
    cmd.extend(["-o", "json"])

    env = os.environ.copy()
    if pat:
        env["AZURE_DEVOPS_EXT_PAT"] = pat
    else:
        env.pop("AZURE_DEVOPS_EXT_PAT", None)

    res = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env)
    if res.returncode != 0:
        err = res.stderr.strip() or res.stdout.strip() or f"Exit code {res.returncode}"
        raise AzCliError(err)

    stdout = res.stdout.strip()
    if not stdout:
        return []
    return json.loads(stdout)
