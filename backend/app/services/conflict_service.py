"""Resolve Pull Request merge conflicts from the hub using a temporary git worktree.

Flow:
- Temporary source branch (feature/*, fix/*, bugfix/*, hotfix/*): merge target into the source
  branch inside a worktree, resolve and push directly to the source branch. The PR updates itself.
- Permanent source branch (develop, main, master, release/*): never push to it. Create a helper
  branch `fix/resolve-pr-<id>-<target>` from the source, merge target into it, resolve, push and
  open a new PR helper -> source. Once it is merged, the original PR stops having conflicts.
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import re
import shutil
import subprocess
import threading
import uuid

from app.models import PRCreateItem
from app.services import pr_service
from app.services.az_cli import AzCliError, run_az

WORKTREE_ROOT = Path("/tmp/devops-hub-conflicts")
MAX_TEXT_BYTES = 1_000_000

_SESSIONS: dict[str, dict] = {}
_LOCK = threading.Lock()


class ConflictError(RuntimeError):
    """Raised when a conflict-resolution step cannot be completed."""


def _git(cwd: Path, args: list[str], timeout: int = 60, check: bool = False) -> subprocess.CompletedProcess[str]:
    res = subprocess.run(
        ["git", "-c", "safe.directory=*", "-C", str(cwd), *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        env=pr_service._get_git_env(),
    )
    if check and res.returncode != 0:
        raise ConflictError(f"git {' '.join(args)}: {(res.stderr or res.stdout).strip()}")
    return res


def _git_bytes(cwd: Path, args: list[str]) -> bytes | None:
    res = subprocess.run(
        ["git", "-c", "safe.directory=*", "-C", str(cwd), *args],
        capture_output=True,
        timeout=30,
        env=pr_service._get_git_env(),
    )
    return res.stdout if res.returncode == 0 else None


def _find_repo_dir(repo_name: str) -> Path:
    for repo_dir in pr_service._discover_repo_dirs():
        if pr_service._repo_name_from_dir(repo_dir) == repo_name:
            return repo_dir
    raise ConflictError(f"No se encontró el repositorio local '{repo_name}' en el workspace.")


def _sanitize(branch: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "-", branch).strip("-").lower()


def _unmerged_paths(wt: Path) -> list[str]:
    res = _git(wt, ["diff", "--name-only", "--diff-filter=U", "-z"])
    return [p for p in res.stdout.split("\0") if p]


def _decode(data: bytes | None) -> tuple[str | None, bool]:
    """Return (text, is_binary)."""
    if data is None:
        return None, False
    if b"\0" in data[:8000] or len(data) > MAX_TEXT_BYTES:
        return None, True
    try:
        return data.decode("utf-8"), False
    except UnicodeDecodeError:
        return data.decode("latin-1"), False


def _summary(session: dict) -> dict:
    wt: Path = session["worktree"]
    pending = _unmerged_paths(wt) if wt.exists() and session["status"] == "open" else []
    return {
        "session_id": session["id"],
        "pr_id": session["pr_id"],
        "repo_name": session["repo_name"],
        "source_branch": session["source_branch"],
        "target_branch": session["target_branch"],
        "strategy": session["strategy"],
        "work_branch": session["work_branch"],
        "status": session["status"],
        "files": [
            {"path": p, "resolved": p not in pending, "binary": session["binary"].get(p, False)}
            for p in session["files"]
        ],
        "pending_count": len(pending),
        "created_at": session["created_at"],
    }


def _cleanup(session: dict) -> None:
    wt: Path = session["worktree"]
    repo_dir: Path = session["repo_dir"]
    if wt.exists():
        _git(wt, ["merge", "--abort"])
        _git(repo_dir, ["worktree", "remove", "--force", str(wt)])
    if wt.exists():
        shutil.rmtree(wt, ignore_errors=True)
    _git(repo_dir, ["worktree", "prune"])


def _get(session_id: str) -> dict:
    session = _SESSIONS.get(session_id)
    if not session:
        raise ConflictError("La sesión de resolución no existe o ya terminó.")
    return session


def prepare(pr_id: int) -> dict:
    """Create a worktree, merge target into source and list conflicting files."""
    try:
        pr = run_az(["repos", "pr", "show", "--id", str(pr_id)], timeout=30)
    except AzCliError as exc:
        raise ConflictError(f"No se pudo consultar el PR #{pr_id}: {exc}") from exc

    if str(pr.get("status")) != "active":
        raise ConflictError(f"El PR #{pr_id} no está activo (estado: {pr.get('status')}).")

    repo_name = (pr.get("repository") or {}).get("name", "")
    source = str(pr.get("sourceRefName", "")).removeprefix("refs/heads/")
    target = str(pr.get("targetRefName", "")).removeprefix("refs/heads/")
    repo_dir = _find_repo_dir(repo_name)

    with _LOCK:
        for s in list(_SESSIONS.values()):
            if s["pr_id"] == pr_id and s["status"] == "open":
                return _summary(s)

    is_temp = pr_service._is_temporary_branch(source)
    strategy = "direct" if is_temp else "helper-branch"
    work_branch = source if is_temp else f"fix/resolve-pr-{pr_id}-{_sanitize(target)}"

    _git(repo_dir, ["worktree", "prune"])
    _git(repo_dir, ["fetch", "origin", source, target, "--quiet"], timeout=120, check=True)

    session_id = uuid.uuid4().hex[:12]
    wt = WORKTREE_ROOT / session_id
    WORKTREE_ROOT.mkdir(parents=True, exist_ok=True)
    _git(repo_dir, ["worktree", "add", "--detach", str(wt), f"origin/{source}"], check=True)

    merge = _git(
        wt,
        ["merge", "--no-ff", "--no-commit", "--no-edit", f"origin/{target}"],
        timeout=120,
    )
    files = _unmerged_paths(wt)
    if merge.returncode != 0 and not files:
        session = {"worktree": wt, "repo_dir": repo_dir}
        _cleanup(session)
        raise ConflictError(f"El merge falló sin conflictos detectables: {(merge.stderr or merge.stdout).strip()}")

    binary: dict[str, bool] = {}
    for p in files:
        texts = [_decode(_git_bytes(wt, ["show", f":{n}:{p}"])) for n in (1, 2, 3)]
        binary[p] = any(is_bin for _, is_bin in texts)

    session = {
        "id": session_id,
        "pr_id": pr_id,
        "pr_title": pr.get("title", ""),
        "repo_name": repo_name,
        "repo_dir": repo_dir,
        "worktree": wt,
        "source_branch": source,
        "target_branch": target,
        "strategy": strategy,
        "work_branch": work_branch,
        "status": "open",
        "files": files,
        "binary": binary,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    with _LOCK:
        _SESSIONS[session_id] = session
    return _summary(session)


def get_session(session_id: str) -> dict:
    return _summary(_get(session_id))


def get_file(session_id: str, path: str) -> dict:
    session = _get(session_id)
    if path not in session["files"]:
        raise ConflictError("El archivo no forma parte de los conflictos de esta sesión.")
    wt: Path = session["worktree"]
    raw = {n: _git_bytes(wt, ["show", f":{n}:{path}"]) for n in (1, 2, 3)}
    base, _ = _decode(raw[1])
    ours, _ = _decode(raw[2])
    theirs, _ = _decode(raw[3])
    file_path = wt / path
    merged: str | None = None
    if file_path.is_file():
        merged, _ = _decode(file_path.read_bytes())
    pending = path in _unmerged_paths(wt)
    return {
        "path": path,
        "binary": session["binary"].get(path, False),
        "resolved": not pending,
        "base": base,
        "ours": ours,
        "theirs": theirs,
        "merged": merged,
        "ours_exists": raw[2] is not None,
        "theirs_exists": raw[3] is not None,
    }


def resolve_file(session_id: str, path: str, strategy: str, content: str | None = None) -> dict:
    """Resolve one file: 'ours' (source), 'theirs' (target), 'manual' (content), 'delete'."""
    session = _get(session_id)
    if session["status"] != "open":
        raise ConflictError("La sesión ya no está abierta.")
    if path not in session["files"]:
        raise ConflictError("El archivo no forma parte de los conflictos de esta sesión.")
    wt: Path = session["worktree"]
    target_file = (wt / path).resolve()
    if not str(target_file).startswith(str(wt.resolve())):
        raise ConflictError("Ruta inválida.")

    if strategy in ("ours", "theirs"):
        stage = "2" if strategy == "ours" else "3"
        if _git_bytes(wt, ["show", f":{stage}:{path}"]) is None:
            _git(wt, ["rm", "--quiet", "--", path], check=True)
        else:
            _git(wt, ["checkout", f"--{strategy}", "--", path], check=True)
            _git(wt, ["add", "--", path], check=True)
    elif strategy == "manual":
        if content is None:
            raise ConflictError("Debes enviar el contenido resuelto.")
        if re.search(r"^(<{7}|>{7})( |$)", content, re.MULTILINE):
            raise ConflictError("El contenido todavía tiene marcadores de conflicto (<<<<<<< / >>>>>>>).")
        target_file.parent.mkdir(parents=True, exist_ok=True)
        target_file.write_text(content, encoding="utf-8")
        _git(wt, ["add", "--", path], check=True)
    elif strategy == "delete":
        _git(wt, ["rm", "--quiet", "--force", "--", path], check=True)
    else:
        raise ConflictError(f"Estrategia desconocida: {strategy}")
    return _summary(session)


def complete(session_id: str, title: str | None = None) -> dict:
    """Commit the merge, push and (for permanent branches) open the helper PR."""
    session = _get(session_id)
    if session["status"] != "open":
        raise ConflictError("La sesión ya no está abierta.")
    wt: Path = session["worktree"]
    pending = _unmerged_paths(wt)
    if pending:
        raise ConflictError(f"Aún hay {len(pending)} archivo(s) sin resolver.")

    source = session["source_branch"]
    target = session["target_branch"]
    work_branch = session["work_branch"]
    msg = f"Merge branch '{target}' into {work_branch} (resolve conflicts PR #{session['pr_id']})"
    commit = _git(wt, ["commit", "--no-edit", "-m", msg])
    if commit.returncode != 0 and "nothing to commit" not in (commit.stdout + commit.stderr):
        raise ConflictError(f"No se pudo hacer commit: {(commit.stderr or commit.stdout).strip()}")

    push_args = ["push", "origin", f"HEAD:refs/heads/{work_branch}"]
    if session["strategy"] == "helper-branch":
        # The helper branch belongs to this flow; overwrite leftovers from a previous attempt.
        push_args.insert(1, "--force")
    push = _git(wt, push_args, timeout=120)
    if push.returncode != 0:
        raise ConflictError(
            "Falló el push (posiblemente alguien actualizó la rama; cancela y vuelve a preparar): "
            + (push.stderr or push.stdout).strip()
        )

    result: dict = {
        "success": True,
        "strategy": session["strategy"],
        "pushed_branch": work_branch,
        "original_pr_id": session["pr_id"],
        "original_pr_url": pr_service._pr_url(session["repo_name"], session["pr_id"]),
        "helper_pr": None,
    }

    if session["strategy"] == "helper-branch":
        item = PRCreateItem(
            repo_path=str(session["repo_dir"].relative_to(pr_service.WORKSPACE_DIR)),
            repo_name=session["repo_name"],
            source_branch=work_branch,
            target_branch=source,
            title=title or f"fix(conflicts): integrar {target} en {source} para PR #{session['pr_id']}",
            description=(
                f"Resuelve los conflictos del PR #{session['pr_id']} ({source} -> {target}).\n\n"
                f"Esta rama parte de `{source}` e incorpora `{target}` con los conflictos resueltos. "
                f"Al completarse, el PR #{session['pr_id']} queda sin conflictos."
            ),
            work_item_ids=[],
            needs_push=False,
        )
        helper = pr_service._create_single_pr(item)
        result["helper_pr"] = helper.model_dump()
        if not helper.success:
            result["success"] = False

    session["status"] = "completed"
    _cleanup(session)
    with _LOCK:
        _SESSIONS.pop(session_id, None)
    return result


def abort(session_id: str) -> dict:
    session = _get(session_id)
    _cleanup(session)
    with _LOCK:
        _SESSIONS.pop(session_id, None)
    return {"aborted": True, "session_id": session_id}
