"""Git and Azure Repos Pull Request service for DevOps Hub multi-repo workflows."""

import base64
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from typing import Iterator
from urllib.parse import quote
import urllib.error
import urllib.request

from app.config import ORG_URL, PR_PROJECT, WORKSPACE_DIR
from app.models import (
    ActivePRInfo,
    AuthProfile,
    CreatedPRResult,
    PRCandidate,
    PRCreateItem,
    PRMode,
    PRReviewerInfo,
    PRReviewItem,
    PRVoteResponse,
    PRVoteValue,
    PipelineRunDetailResponse,
    PipelineRunInfo,
    PipelineTimelineStep,
    RepoInfo,
)
from app.services.az_cli import AzCliError, run_az

SEMVER_RELEASE_RE = re.compile(r"^release/v?([0-9]+(?:\.[0-9]+)*)$")
WORK_ITEM_ID_RE = re.compile(r"(?:#|hu|fix/|feature/|bugfix/|hotfix/|[-_\s/])(\d{4,6})(?=\b|[-_/\s])", re.IGNORECASE)
TEMP_BRANCH_PREFIXES = ("feature/", "fix/", "bugfix/", "hotfix/")
PERMANENT_BRANCHES = ("develop", "main", "master")


GIT_HOME_DIR = Path("/tmp/devops-hub-git-home")


def _get_git_env() -> dict[str, str]:
    """Prepare a root-owned SSH/Git HOME copy so mounted host ~/.ssh keys pass OpenSSH ownership checks."""
    env = os.environ.copy()
    host_ssh = Path("/root/.ssh")
    target_ssh = GIT_HOME_DIR / ".ssh"
    marker = GIT_HOME_DIR / ".ready_v2"

    if host_ssh.is_dir() and not marker.exists():
        GIT_HOME_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copytree(host_ssh, target_ssh, dirs_exist_ok=True)
        os.chown(target_ssh, 0, 0)
        os.chmod(target_ssh, 0o700)
        for p in target_ssh.iterdir():
            if p.is_file():
                if p.name == "config":
                    txt = p.read_text(encoding="utf-8").replace("~/.ssh/", f"{target_ssh}/")
                    p.write_text(txt, encoding="utf-8")
                os.chown(p, 0, 0)
                os.chmod(p, 0o600)

        host_gitconfig = Path("/root/.gitconfig")
        if host_gitconfig.is_file():
            shutil.copy2(host_gitconfig, GIT_HOME_DIR / ".gitconfig")
        marker.touch()

    if target_ssh.is_dir():
        cfg = target_ssh / "config"
        kh = target_ssh / "known_hosts"
        ssh_parts = ["ssh"]
        if cfg.is_file():
            ssh_parts.extend(["-F", str(cfg)])
        if kh.is_file():
            ssh_parts.extend(["-o", f"UserKnownHostsFile={kh}"])
        ssh_parts.extend(["-o", "StrictHostKeyChecking=accept-new"])
        env["HOME"] = str(GIT_HOME_DIR)
        env["GIT_SSH_COMMAND"] = " ".join(ssh_parts)
    return env


def _run_git(repo_dir: Path, args: list[str], timeout: int = 30) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "-c", f"safe.directory={repo_dir}", "-C", str(repo_dir), *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        env=_get_git_env(),
    )


def _is_temporary_branch(branch: str) -> bool:
    if branch in PERMANENT_BRANCHES or branch.startswith("release/"):
        return False
    return branch.startswith(TEMP_BRANCH_PREFIXES)


def _repo_name_from_dir(repo_dir: Path) -> str:
    res = _run_git(repo_dir, ["remote", "get-url", "origin"])
    if res.returncode == 0 and res.stdout.strip():
        url = res.stdout.strip().rstrip("/")
        name = url.split("/")[-1]
        return name[:-4] if name.endswith(".git") else name
    return repo_dir.name


def _pr_url(repo_name: str, pr_id: int) -> str:
    return f"{ORG_URL}/{quote(PR_PROJECT)}/_git/{quote(repo_name)}/pullrequest/{pr_id}"


def _discover_repo_dirs(selected: list[str] | None = None) -> list[Path]:
    if selected:
        dirs: list[Path] = []
        for item in selected:
            p = (WORKSPACE_DIR / item).resolve()
            if p.is_dir() and (p / ".git").exists():
                dirs.append(p)
        return dirs

    candidates: list[Path] = []
    for pattern in ("front/*", "backend/*", "database/*", "devops-hub-*"):
        for p in sorted(WORKSPACE_DIR.glob(pattern)):
            if p.is_dir() and (p / ".git").exists() and p not in candidates:
                candidates.append(p)
    return candidates


def list_repositories() -> list[RepoInfo]:
    """List all Git repositories in the DevOps Hub workspace."""
    repos: list[RepoInfo] = []
    for repo_dir in _discover_repo_dirs():
        branch_res = _run_git(repo_dir, ["branch", "--show-current"])
        status_res = _run_git(repo_dir, ["status", "--porcelain"])
        dirty = len([line for line in status_res.stdout.splitlines() if line.strip()])
        repos.append(
            RepoInfo(
                path=str(repo_dir.relative_to(WORKSPACE_DIR)),
                name=_repo_name_from_dir(repo_dir),
                current_branch=branch_res.stdout.strip() or "(detached)",
                dirty_count=dirty,
            )
        )
    return repos


def _remote_branch_exists(repo_dir: Path, branch: str) -> bool:
    res = _run_git(repo_dir, ["ls-remote", "--heads", "origin", branch])
    return res.returncode == 0 and bool(res.stdout.strip())


def _get_latest_release_branch(repo_dir: Path) -> str | None:
    res = _run_git(repo_dir, ["ls-remote", "--heads", "origin", "release/*"])
    if res.returncode != 0 or not res.stdout.strip():
        return None

    branches: list[str] = []
    for line in res.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[1].startswith("refs/heads/"):
            branches.append(parts[1].removeprefix("refs/heads/"))

    semver_matches: list[tuple[tuple[int, ...], str]] = []
    for b in branches:
        m = SEMVER_RELEASE_RE.match(b)
        if m:
            ver_tuple = tuple(int(x) for x in m.group(1).split("."))
            semver_matches.append((ver_tuple, b))

    if semver_matches:
        semver_matches.sort(key=lambda item: item[0])
        return semver_matches[-1][1]

    return sorted(branches)[-1] if branches else None


def _get_active_pr(repo_name: str, source_branch: str, target_branch: str) -> ActivePRInfo | None:
    try:
        prs = run_az(
            [
                "repos",
                "pr",
                "list",
                "--project",
                PR_PROJECT,
                "--repository",
                repo_name,
                "--source-branch",
                source_branch,
                "--target-branch",
                target_branch,
                "--status",
                "active",
            ]
        )
    except AzCliError:
        return None

    if isinstance(prs, list) and prs:
        pr = prs[0]
        pr_id = int(pr["pullRequestId"])
        return ActivePRInfo(
            id=pr_id,
            title=pr.get("title", ""),
            status=pr.get("status", "active"),
            url=_pr_url(repo_name, pr_id),
        )
    return None


def _count_ahead(repo_dir: Path, base_ref: str, head_ref: str) -> int | None:
    res = _run_git(repo_dir, ["rev-list", "--count", f"{base_ref}..{head_ref}"])
    if res.returncode == 0 and res.stdout.strip().isdigit():
        return int(res.stdout.strip())
    return None


def _get_commits_and_work_items(
    repo_dir: Path, base_ref: str, head_ref: str, source_branch: str
) -> tuple[list[str], list[int]]:
    res = _run_git(repo_dir, ["log", "--no-merges", "--pretty=format:%s", "-n", "15", f"{base_ref}..{head_ref}"])
    commits = [line.strip() for line in res.stdout.splitlines() if line.strip()] if res.returncode == 0 else []

    found_ids: list[int] = []
    seen: set[int] = set()
    for text in [source_branch, *commits]:
        for m in WORK_ITEM_ID_RE.finditer(text):
            wid = int(m.group(1))
            if wid not in seen:
                seen.add(wid)
                found_ids.append(wid)
    return commits, found_ids


def _discover_single_repo(
    repo_dir: Path,
    mode: PRMode,
    version: str | None = None,
    check_active_prs: bool = True,
) -> PRCandidate | None:
    """Inspect a single local repository and return a PRCandidate (or None if skipped in feature mode)."""
    repo_path = str(repo_dir.relative_to(WORKSPACE_DIR))
    repo_name = _repo_name_from_dir(repo_dir)
    status_res = _run_git(repo_dir, ["status", "--porcelain"])
    dirty_count = len([line for line in status_res.stdout.splitlines() if line.strip()])

    if mode == "feature":
        source_branch = _run_git(repo_dir, ["branch", "--show-current"]).stdout.strip()
        target_branch = "develop"
        if (
            not source_branch
            or source_branch in PERMANENT_BRANCHES
            or source_branch.startswith("release/")
        ):
            if dirty_count == 0:
                return None

        _run_git(repo_dir, ["fetch", "origin", target_branch, "--quiet"])
        ahead = _count_ahead(repo_dir, f"origin/{target_branch}", "HEAD")
        commits, detected_wis = (
            _get_commits_and_work_items(repo_dir, f"origin/{target_branch}", "HEAD", source_branch)
            if ahead and ahead > 0
            else ([], [])
        )
        remote_exists = _remote_branch_exists(repo_dir, source_branch) if source_branch else False
        needs_push = bool(source_branch) and not remote_exists

        note = "OK"
        eligible = True
        if dirty_count > 0:
            note = f"WARN: {dirty_count} cambios sin commit"
        elif needs_push:
            note = "Requiere git push"
        if ahead == 0:
            note = "SKIP: sin commits nuevos"
            eligible = False

        active_pr = (
            _get_active_pr(repo_name, source_branch, target_branch)
            if (check_active_prs and source_branch and remote_exists)
            else None
        )
        if active_pr:
            note = f"PR #{active_pr.id} ya activo"

        return PRCandidate(
            repo_path=repo_path,
            repo_name=repo_name,
            source_branch=source_branch or "(detached)",
            target_branch=target_branch,
            commits_ahead=ahead,
            dirty_count=dirty_count,
            needs_push=needs_push,
            is_temporary_branch=_is_temporary_branch(source_branch),
            status_note=note,
            eligible=eligible and active_pr is None,
            active_pr=active_pr,
            commits=commits,
            detected_work_items=detected_wis,
        )

    source_branch = ""
    target_branch = ""
    error_note: str | None = None

    if mode == "qa":
        source_branch = "develop"
        if version:
            ver = version.removeprefix("release/")
            target_branch = f"release/{ver}"
            if not _remote_branch_exists(repo_dir, target_branch):
                error_note = "ERROR: rama no existe en origin"
        else:
            latest = _get_latest_release_branch(repo_dir)
            if not latest:
                target_branch = "(sin release/*)"
                error_note = "SKIP: no hay ramas release/*"
            else:
                target_branch = latest

    elif mode == "prod":
        target_branch = "main"
        if version:
            ver = version.removeprefix("release/")
            source_branch = f"release/{ver}"
            if not _remote_branch_exists(repo_dir, source_branch):
                error_note = "ERROR: rama no existe en origin"
        else:
            latest = _get_latest_release_branch(repo_dir)
            if not latest:
                source_branch = "(sin release/*)"
                error_note = "SKIP: no hay ramas release/*"
            else:
                source_branch = latest

        if not error_note and not _remote_branch_exists(repo_dir, target_branch):
            error_note = "ERROR: rama main no existe en origin"

    elif mode == "sync-main":
        source_branch = "main"
        target_branch = "develop"
        if not _remote_branch_exists(repo_dir, source_branch):
            error_note = "ERROR: rama main no existe en origin"

    elif mode == "sync-release":
        target_branch = "develop"
        if version:
            ver = version.removeprefix("release/")
            source_branch = f"release/{ver}"
            if not _remote_branch_exists(repo_dir, source_branch):
                error_note = "ERROR: rama no existe en origin"
        else:
            latest = _get_latest_release_branch(repo_dir)
            if not latest:
                source_branch = "(sin release/*)"
                error_note = "SKIP: no hay ramas release/*"
            else:
                source_branch = latest

    if error_note:
        return PRCandidate(
            repo_path=repo_path,
            repo_name=repo_name,
            source_branch=source_branch,
            target_branch=target_branch,
            commits_ahead=None,
            dirty_count=dirty_count,
            needs_push=False,
            is_temporary_branch=False,
            status_note=error_note,
            eligible=False,
        )

    _run_git(repo_dir, ["fetch", "origin", source_branch, target_branch, "--quiet"])
    ahead = _count_ahead(repo_dir, f"origin/{target_branch}", f"origin/{source_branch}")
    commits, detected_wis = (
        _get_commits_and_work_items(
            repo_dir, f"origin/{target_branch}", f"origin/{source_branch}", source_branch
        )
        if ahead and ahead > 0
        else ([], [])
    )

    note = "OK (backport hotfix)" if mode in ("sync-main", "sync-release") else "OK"
    eligible = True
    if ahead == 0:
        note = (
            "SKIP: develop ya está sincronizado"
            if mode in ("sync-main", "sync-release")
            else "SKIP: sin commits nuevos"
        )
        eligible = False

    active_pr = (
        _get_active_pr(repo_name, source_branch, target_branch)
        if (check_active_prs and eligible)
        else None
    )
    if active_pr:
        note = f"PR #{active_pr.id} ya activo"
        eligible = False

    return PRCandidate(
        repo_path=repo_path,
        repo_name=repo_name,
        source_branch=source_branch,
        target_branch=target_branch,
        commits_ahead=ahead,
        dirty_count=dirty_count,
        needs_push=False,
        is_temporary_branch=_is_temporary_branch(source_branch),
        status_note=note,
        eligible=eligible,
        active_pr=active_pr,
        commits=commits,
        detected_work_items=detected_wis,
    )


def discover_prs(
    mode: PRMode,
    version: str | None = None,
    repos: list[str] | None = None,
    check_active_prs: bool = True,
) -> list[PRCandidate]:
    """Inspect local repositories and return PR candidates without mutating anything."""
    candidates: list[PRCandidate] = []
    for repo_dir in _discover_repo_dirs(repos or None):
        cand = _discover_single_repo(repo_dir, mode, version, check_active_prs)
        if cand is not None:
            candidates.append(cand)
    return candidates


def iter_discover_prs_stream(
    mode: PRMode,
    version: str | None = None,
    repos: list[str] | None = None,
    check_active_prs: bool = True,
) -> Iterator[dict]:
    """Yield incremental progress events while scanning repos and querying Azure DevOps."""
    repo_dirs = _discover_repo_dirs(repos or None)
    total = max(len(repo_dirs), 1)
    yield {
        "event": "init",
        "total_repos": len(repo_dirs),
        "message": f"Escaneando {len(repo_dirs)} repositorio(s)...",
        "percent": 5,
    }

    candidates: list[PRCandidate] = []
    for idx, repo_dir in enumerate(repo_dirs, start=1):
        repo_name = _repo_name_from_dir(repo_dir)
        pct = 5 + int((idx - 1) / total * 90)
        yield {
            "event": "progress",
            "repo": repo_name,
            "message": f"Analizando {repo_name} ({idx}/{len(repo_dirs)})...",
            "percent": pct,
        }
        cand = _discover_single_repo(repo_dir, mode, version, check_active_prs)
        if cand is not None:
            candidates.append(cand)
            yield {
                "event": "candidate",
                "candidate": cand.model_dump(),
                "repo": repo_name,
                "status_note": cand.status_note,
                "eligible": cand.eligible,
                "percent": 5 + int(idx / total * 90),
            }

    yield {
        "event": "collected",
        "candidates": [c.model_dump() for c in candidates],
    }


def list_active_prs(top: int = 20) -> list[dict]:
    """List active Pull Requests in Azure DevOps tu proyecto project."""
    try:
        prs = run_az(
            [
                "repos",
                "pr",
                "list",
                "--project",
                PR_PROJECT,
                "--status",
                "active",
                "--top",
                str(top),
            ]
        )
    except AzCliError:
        return []

    if not isinstance(prs, list):
        return []

    out: list[dict] = []
    for pr in prs:
        pr_id = pr.get("pullRequestId")
        repo_name = (pr.get("repository") or {}).get("name", "")
        source = str(pr.get("sourceRefName", "")).removeprefix("refs/heads/")
        target = str(pr.get("targetRefName", "")).removeprefix("refs/heads/")
        created_by = (pr.get("createdBy") or {}).get("displayName", "")
        if pr_id and repo_name:
            out.append(
                {
                    "id": int(pr_id),
                    "repo_name": repo_name,
                    "source_branch": source,
                    "target_branch": target,
                    "title": pr.get("title", ""),
                    "created_by": created_by,
                    "creation_date": pr.get("creationDate"),
                    "url": _pr_url(repo_name, int(pr_id)),
                }
            )
    return out


_MY_IDENTITY_CACHE: dict[str, str] | None = None

VOTE_CODE_MAP: dict[str, int] = {
    "approve": 10,
    "approve-with-suggestions": 5,
    "reset": 0,
    "wait-for-author": -5,
    "reject": -10,
}


def _mask_pat(pat: str) -> str:
    if not pat:
        return ""
    if len(pat) <= 8:
        return "*" * len(pat)
    return f"{pat[:4]}...{pat[-4:]}"


def _fetch_connection_data(pat: str, org_url: str = ORG_URL) -> dict | None:
    """Query Azure DevOps connectionData REST API using PAT."""
    if not pat:
        return None
    url = f"{org_url.rstrip('/')}/_apis/connectionData?api-version=7.1-preview"
    token = base64.b64encode(f":{pat}".encode("utf-8")).decode("ascii")
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Basic {token}",
            "Accept": "application/json",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


_AUTH_PROFILE_CACHE: AuthProfile | None = None


def clear_identity_cache() -> None:
    """Clear cached authenticated profile and identity (e.g. on account switch)."""
    global _AUTH_PROFILE_CACHE, _MY_IDENTITY_CACHE
    _AUTH_PROFILE_CACHE = None
    _MY_IDENTITY_CACHE = None


def get_auth_profile(refresh: bool = False) -> AuthProfile:
    """Return profile info for the user authenticated via active PAT (or az CLI)."""
    global _AUTH_PROFILE_CACHE, _MY_IDENTITY_CACHE
    if _AUTH_PROFILE_CACHE is not None and not refresh:
        return _AUTH_PROFILE_CACHE

    from app.services import accounts_service, teams_service

    pat, org_url = accounts_service.get_active_credentials()
    teams_configured = [t.target for t in teams_service.list_targets() if t.configured]
    org_name = org_url.rstrip("/").split("/")[-1]
    error_msg: str | None = None

    if pat:
        try:
            data = _fetch_connection_data(pat, org_url)
            user = (data or {}).get("authenticatedUser") or {}
            props = user.get("properties") or {}
            account_prop = props.get("Account") or {}
            unique_name = str(account_prop.get("$value") or "").strip()
            display_name = str(
                user.get("customDisplayName")
                or user.get("providerDisplayName")
                or unique_name
            ).strip()
            uid = str(user.get("id") or "").strip()
            if uid or display_name or unique_name:
                _MY_IDENTITY_CACHE = {
                    "id": uid,
                    "uniqueName": unique_name.lower(),
                    "displayName": display_name,
                }
                profile = AuthProfile(
                    authenticated=True,
                    display_name=display_name or unique_name,
                    unique_name=unique_name,
                    id=uid,
                    organization=org_name,
                    pat_configured=True,
                    pat_masked=_mask_pat(pat),
                    teams_webhooks_configured=teams_configured,
                )
                _AUTH_PROFILE_CACHE = profile
                return profile
        except urllib.error.HTTPError as exc:
            error_msg = f"Token rechazado o sin permisos ({exc.code})"
        except Exception as exc:
            error_msg = str(exc)
    else:
        profile = AuthProfile(
            authenticated=False,
            organization=org_name,
            pat_configured=False,
            pat_masked="",
            teams_webhooks_configured=teams_configured,
            error="No hay un token PAT configurado.",
        )
        _AUTH_PROFILE_CACHE = profile
        return profile

    # Fallback to WIQL @me identity if connectionData was unavailable
    if refresh:
        _MY_IDENTITY_CACHE = None
    ident = _get_my_identity()
    if ident.get("id") or ident.get("displayName") or ident.get("uniqueName"):
        profile = AuthProfile(
            authenticated=True,
            display_name=ident.get("displayName") or ident.get("uniqueName", ""),
            unique_name=ident.get("uniqueName", ""),
            id=ident.get("id", ""),
            organization=org_name,
            pat_configured=bool(pat),
            pat_masked=_mask_pat(pat),
            teams_webhooks_configured=teams_configured,
            error=error_msg,
        )
        _AUTH_PROFILE_CACHE = profile
        return profile

    profile = AuthProfile(
        authenticated=False,
        organization=org_name,
        pat_configured=bool(pat),
        pat_masked=_mask_pat(pat),
        teams_webhooks_configured=teams_configured,
        error=error_msg,
    )
    _AUTH_PROFILE_CACHE = profile
    return profile


def _get_my_identity() -> dict[str, str]:
    """Resolve current Azure DevOps user identity (id, uniqueName, displayName) using @me."""
    global _MY_IDENTITY_CACHE
    if _MY_IDENTITY_CACHE is not None:
        return _MY_IDENTITY_CACHE

    from app.services import accounts_service

    pat, org_url = accounts_service.get_active_credentials()
    if pat:
        try:
            data = _fetch_connection_data(pat, org_url)
            user = (data or {}).get("authenticatedUser") or {}
            props = user.get("properties") or {}
            unique_name = str((props.get("Account") or {}).get("$value") or "").strip().lower()
            display_name = str(
                user.get("customDisplayName") or user.get("providerDisplayName") or unique_name
            ).strip()
            uid = str(user.get("id") or "").strip()
            if uid or unique_name or display_name:
                _MY_IDENTITY_CACHE = {
                    "id": uid,
                    "uniqueName": unique_name,
                    "displayName": display_name,
                }
                return _MY_IDENTITY_CACHE
        except Exception:
            pass

    try:
        items = run_az(
            [
                "boards",
                "query",
                "--project",
                PR_PROJECT,
                "--wiql",
                "SELECT [System.Id], [System.AssignedTo] FROM WorkItems WHERE [System.AssignedTo] = @me",
            ]
        )
        if isinstance(items, list) and items:
            assigned = (items[0].get("fields") or {}).get("System.AssignedTo")
            if isinstance(assigned, dict) and (
                assigned.get("id") or assigned.get("uniqueName") or assigned.get("displayName")
            ):
                _MY_IDENTITY_CACHE = {
                    "id": str(assigned.get("id", "")),
                    "uniqueName": str(assigned.get("uniqueName", "")).lower(),
                    "displayName": str(assigned.get("displayName", "")),
                }
                return _MY_IDENTITY_CACHE
    except AzCliError:
        pass

    return {"id": "", "uniqueName": "", "displayName": ""}


def _parse_review_items(
    raw_prs: list[dict], my_ident: dict[str, str], include_mine: bool = False
) -> list[PRReviewItem]:
    my_id = my_ident.get("id", "")
    my_unique = my_ident.get("uniqueName", "").lower()
    my_display = my_ident.get("displayName", "").lower()

    items: list[PRReviewItem] = []
    for pr in raw_prs:
        pr_id = pr.get("pullRequestId")
        repo_name = (pr.get("repository") or {}).get("name", "")
        if not pr_id or not repo_name:
            continue

        cb = pr.get("createdBy") or {}
        cb_id = str(cb.get("id", ""))
        cb_unique = str(cb.get("uniqueName", "")).lower()
        cb_display = str(cb.get("displayName", ""))

        is_mine = (
            (bool(my_id) and cb_id == my_id)
            or (bool(my_unique) and cb_unique == my_unique)
            or (bool(my_display) and cb_display.lower() == my_display)
        )
        if not include_mine and is_mine:
            continue

        reviewers: list[PRReviewerInfo] = []
        my_vote = 0
        for rev in pr.get("reviewers") or []:
            r_id = str(rev.get("id", ""))
            r_unique = str(rev.get("uniqueName", "")).lower()
            r_display = str(rev.get("displayName", ""))
            vote = int(rev.get("vote", 0) or 0)
            if (
                (bool(my_id) and r_id == my_id)
                or (bool(my_unique) and r_unique == my_unique)
                or (bool(my_display) and r_display.lower() == my_display)
            ):
                my_vote = vote
            reviewers.append(
                PRReviewerInfo(
                    display_name=r_display,
                    vote=vote,
                    is_required=bool(rev.get("isRequired", False)),
                )
            )

        items.append(
            PRReviewItem(
                id=int(pr_id),
                repo_name=repo_name,
                source_branch=str(pr.get("sourceRefName", "")).removeprefix("refs/heads/"),
                target_branch=str(pr.get("targetRefName", "")).removeprefix("refs/heads/"),
                title=pr.get("title", ""),
                created_by=cb_display,
                created_by_id=cb_id or None,
                creation_date=pr.get("creationDate"),
                is_draft=bool(pr.get("isDraft", False)),
                merge_status=pr.get("mergeStatus"),
                my_vote=my_vote,
                reviewers=reviewers,
                url=_pr_url(repo_name, int(pr_id)),
            )
        )
    return items


def list_review_prs(include_mine: bool = False, top: int = 100) -> tuple[list[PRReviewItem], str | None]:
    """List active PRs in tu proyecto not created by @me (unless include_mine=True)."""
    my_ident = _get_my_identity()
    raw_prs = run_az(
        [
            "repos",
            "pr",
            "list",
            "--project",
            PR_PROJECT,
            "--status",
            "active",
            "--top",
            str(top),
        ],
        timeout=60,
    )
    if not isinstance(raw_prs, list):
        return [], my_ident.get("displayName") or None
    return _parse_review_items(raw_prs, my_ident, include_mine=include_mine), (
        my_ident.get("displayName") or None
    )


def list_my_prs(top: int = 200) -> tuple[list[PRReviewItem], str | None]:
    """List active (not closed) PRs created by the current user."""
    my_ident = _get_my_identity()
    raw_prs = run_az(
        ["repos", "pr", "list", "--project", PR_PROJECT, "--status", "active", "--top", str(top)],
        timeout=60,
    )
    if not isinstance(raw_prs, list):
        return [], my_ident.get("displayName") or None
    my_id = my_ident.get("id", "")
    my_unique = my_ident.get("uniqueName", "").lower()
    my_display = my_ident.get("displayName", "").lower()
    mine = []
    for pr in raw_prs:
        cb = pr.get("createdBy") or {}
        if (
            (bool(my_id) and str(cb.get("id", "")) == my_id)
            or (bool(my_unique) and str(cb.get("uniqueName", "")).lower() == my_unique)
            or (bool(my_display) and str(cb.get("displayName", "")).lower() == my_display)
        ):
            mine.append(pr)
    return _parse_review_items(mine, my_ident, include_mine=True), (my_ident.get("displayName") or None)


def iter_my_prs_stream(top: int = 200) -> Iterator[dict]:
    """Yield progress events while loading my open PRs."""
    yield {"event": "init", "message": "Iniciando consulta de mis Pull Requests...", "percent": 10}
    yield {"event": "progress", "message": "Identificando usuario actual (@me)...", "percent": 30}
    yield {"event": "progress", "message": f"Consultando PRs activos en {PR_PROJECT}...", "percent": 60}
    items, my_name = list_my_prs(top=top)
    yield {
        "event": "collected",
        "items": [it.model_dump() for it in items],
        "my_display_name": my_name,
    }


def iter_review_prs_stream(include_mine: bool = False, top: int = 100) -> Iterator[dict]:
    """Yield incremental progress events while loading PRs pending review."""
    yield {
        "event": "init",
        "message": "Iniciando consulta de Pull Requests para revisión...",
        "percent": 10,
    }
    yield {
        "event": "progress",
        "message": "Identificando usuario actual (@me) en Azure DevOps...",
        "percent": 25,
    }
    my_ident = _get_my_identity()
    my_name = my_ident.get("displayName") or "Usuario actual"

    yield {
        "event": "progress",
        "message": f"Consultando PRs activos en {PR_PROJECT} (excluyendo creados por {my_name})...",
        "percent": 55,
    }
    raw_prs = run_az(
        [
            "repos",
            "pr",
            "list",
            "--project",
            PR_PROJECT,
            "--status",
            "active",
            "--top",
            str(top),
        ],
        timeout=60,
    )
    items = (
        _parse_review_items(raw_prs, my_ident, include_mine=include_mine)
        if isinstance(raw_prs, list)
        else []
    )
    yield {
        "event": "collected",
        "items": [it.model_dump() for it in items],
        "my_display_name": my_ident.get("displayName") or None,
        "total_active_scanned": len(raw_prs) if isinstance(raw_prs, list) else 0,
    }


def vote_pr(pr_id: int, vote: PRVoteValue = "approve") -> PRVoteResponse:
    """Cast a vote (approve, approve-with-suggestions, reset, wait-for-author, reject) on a PR."""
    try:
        run_az(["repos", "pr", "set-vote", "--id", str(pr_id), "--vote", vote], timeout=30)
        return PRVoteResponse(
            success=True,
            pr_id=pr_id,
            vote=vote,
            my_vote_code=VOTE_CODE_MAP.get(vote, 0),
        )
    except AzCliError as exc:
        return PRVoteResponse(
            success=False,
            pr_id=pr_id,
            vote=vote,
            error=str(exc),
        )


def create_prs(items: list[PRCreateItem]) -> list[CreatedPRResult]:
    """Create confirmed Pull Requests in Azure DevOps following DevOps Hub branch rules."""
    return [_create_single_pr(item) for item in items]


def iter_create_prs_stream(items: list[PRCreateItem]) -> Iterator[dict]:
    """Yield progress events while creating each confirmed Pull Request sequentially."""
    total = max(len(items), 1)
    yield {
        "event": "init",
        "total": len(items),
        "message": f"Creando {len(items)} Pull Request(s)...",
        "percent": 2,
    }
    results: list[CreatedPRResult] = []
    for idx, item in enumerate(items, start=1):
        yield {
            "event": "progress",
            "repo": item.repo_name,
            "repo_path": item.repo_path,
            "source_branch": item.source_branch,
            "target_branch": item.target_branch,
            "step": "push" if item.needs_push else "create",
            "message": (
                f"{'Empujando rama y creando' if item.needs_push else 'Creando'} PR en "
                f"{item.repo_name} ({idx}/{len(items)})..."
            ),
            "percent": 2 + int((idx - 1) / total * 96),
        }
        res = _create_single_pr(item)
        results.append(res)
        yield {
            "event": "result",
            "repo_path": item.repo_path,
            "result": res.model_dump(),
            "message": (
                f"PR #{res.pull_request_id} creado en {item.repo_name}"
                if res.success
                else f"Falló {item.repo_name}"
            ),
            "percent": 2 + int(idx / total * 96),
        }
    yield {"event": "collected", "results": [r.model_dump() for r in results]}


def _create_single_pr(item: PRCreateItem) -> CreatedPRResult:
    """Push (if needed), create the PR and apply auto-complete for a single repository."""
    repo_dir = (WORKSPACE_DIR / item.repo_path).resolve()
    if item.needs_push:
        push_res = _run_git(repo_dir, ["push", "-u", "origin", item.source_branch], timeout=60)
        if push_res.returncode != 0:
            return CreatedPRResult(
                repo_name=item.repo_name,
                source_branch=item.source_branch,
                target_branch=item.target_branch,
                success=False,
                error=f"Error en git push: {push_res.stderr.strip()}",
            )

    is_temp = _is_temporary_branch(item.source_branch)
    delete_source = "true" if is_temp else "false"
    create_args = [
        "repos",
        "pr",
        "create",
        "--project",
        PR_PROJECT,
        "--repository",
        item.repo_name,
        "--source-branch",
        item.source_branch,
        "--target-branch",
        item.target_branch,
        "--title",
        item.title,
        "--description",
        item.description or f"PR {item.source_branch} -> {item.target_branch}",
    ]
    if item.work_item_ids:
        create_args.append("--work-items")
        create_args.extend(str(wid) for wid in item.work_item_ids)

    try:
        created = run_az(create_args, timeout=60)
        pr_id = int(created["pullRequestId"])
        final_status = created.get("status")

        # Apply auto-complete; on permanent branches fallback to direct completion if auto-complete fails
        try:
            updated = run_az(
                [
                    "repos",
                    "pr",
                    "update",
                    "--id",
                    str(pr_id),
                    "--auto-complete",
                    "true",
                    "--delete-source-branch",
                    delete_source,
                ],
                timeout=30,
            )
            if isinstance(updated, dict) and updated.get("status"):
                final_status = updated.get("status")
        except AzCliError:
            if not is_temp:
                try:
                    completed = run_az(
                        [
                            "repos",
                            "pr",
                            "update",
                            "--id",
                            str(pr_id),
                            "--status",
                            "completed",
                            "--delete-source-branch",
                            "false",
                        ],
                        timeout=30,
                    )
                    if isinstance(completed, dict) and completed.get("status"):
                        final_status = completed.get("status")
                except AzCliError:
                    pass

        return CreatedPRResult(
            repo_name=item.repo_name,
            source_branch=item.source_branch,
            target_branch=item.target_branch,
            success=True,
            pull_request_id=pr_id,
            url=_pr_url(item.repo_name, pr_id),
            status=final_status,
        )
    except AzCliError as exc:
        return CreatedPRResult(
            repo_name=item.repo_name,
            source_branch=item.source_branch,
            target_branch=item.target_branch,
            success=False,
            error=str(exc),
        )


def list_pipeline_runs(top: int = 20, project: str = "DevOps") -> list[PipelineRunInfo]:
    """List recent and currently active (inProgress / notStarted) Azure Pipelines runs."""
    def _fetch(extra_args: list[str]) -> list[dict]:
        res = run_az(["pipelines", "runs", "list", "--project", project, *extra_args], timeout=45)
        return res if isinstance(res, list) else []

    with ThreadPoolExecutor(max_workers=3) as pool:
        fut_in_progress = pool.submit(_fetch, ["--status", "inProgress"])
        fut_not_started = pool.submit(_fetch, ["--status", "notStarted"])
        fut_recent = pool.submit(_fetch, ["--query-order", "QueueTimeDesc", "--top", str(top)])

        recent_raw = fut_recent.result()
        try:
            in_progress_raw = fut_in_progress.result()
        except AzCliError:
            in_progress_raw = []
        try:
            not_started_raw = fut_not_started.result()
        except AzCliError:
            not_started_raw = []

    merged: dict[int, dict] = {}
    for r in [*in_progress_raw, *not_started_raw, *recent_raw]:
        if not isinstance(r, dict):
            continue
        rid = r.get("id")
        if not rid:
            continue
        rid_int = int(rid)
        if rid_int not in merged:
            merged[rid_int] = r

    active_statuses = {"inProgress", "notStarted", "cancelling"}
    ordered_raw = sorted(
        merged.values(),
        key=lambda r: (
            0 if r.get("status") in active_statuses else 1,
            -(int(r.get("id") or 0)),
        ),
    )

    runs: list[PipelineRunInfo] = []
    for r in ordered_raw:
        rid = int(r["id"])
        defn = r.get("definition") or {}
        req_for = r.get("requestedFor") or {}
        links = r.get("_links") or {}
        web_href = (links.get("web") or {}).get("href")
        url = web_href or f"{ORG_URL}/{quote(project)}/_build/results?buildId={rid}"
        runs.append(
            PipelineRunInfo(
                id=rid,
                project=project,
                pipeline_name=defn.get("name", "Pipeline"),
                build_number=r.get("buildNumber"),
                status=r.get("status", "unknown"),
                result=r.get("result"),
                source_branch=str(r.get("sourceBranch", "")).removeprefix("refs/heads/"),
                requested_by=req_for.get("displayName"),
                queue_time=r.get("queueTime"),
                finish_time=r.get("finishTime"),
                url=url,
            )
        )
    return runs


def list_pipeline_definitions(project: str = "DevOps") -> list[str]:
    """List all pipeline definition names in the DevOps project."""
    raw = run_az(["pipelines", "list", "--project", project], timeout=45)
    if not isinstance(raw, list):
        return []
    names = {str(p.get("name", "")).strip() for p in raw if p.get("name")}
    return sorted(names, key=str.casefold)


def list_pipeline_runs_multi(projects: list[str], top: int = 20) -> list[PipelineRunInfo]:
    """Fetch and merge pipeline runs across multiple Azure DevOps projects in parallel."""
    clean = [p.strip() for p in projects if p and p.strip()]
    if not clean:
        clean = ["DevOps"]
    if len(clean) == 1:
        return list_pipeline_runs(top=top, project=clean[0])

    all_runs: list[PipelineRunInfo] = []
    errors: list[Exception] = []
    with ThreadPoolExecutor(max_workers=min(len(clean), 5)) as pool:
        futs = {pool.submit(list_pipeline_runs, top, proj): proj for proj in clean}
        for fut, proj in futs.items():
            try:
                all_runs.extend(fut.result())
            except Exception as exc:  # noqa: BLE001
                errors.append(exc)

    if not all_runs and errors:
        raise errors[0]

    active_statuses = {"inProgress", "notStarted", "cancelling"}
    all_runs.sort(
        key=lambda r: (
            0 if r.status in active_statuses else 1,
            "" if r.queue_time is None else r.queue_time,
        ),
    )
    # Keep active first, then newest queue_time/id descending
    active = [r for r in all_runs if r.status in active_statuses]
    inactive = [r for r in all_runs if r.status not in active_statuses]
    active.sort(key=lambda r: (r.queue_time or "", r.id), reverse=True)
    inactive.sort(key=lambda r: (r.queue_time or "", r.id), reverse=True)
    return [*active, *inactive]


def list_pipeline_definitions_multi(projects: list[str]) -> list[str]:
    """Fetch and merge unique pipeline definition names across multiple projects."""
    clean = [p.strip() for p in projects if p and p.strip()]
    if not clean:
        clean = ["DevOps"]
    if len(clean) == 1:
        return list_pipeline_definitions(project=clean[0])

    names: set[str] = set()
    errors: list[Exception] = []
    with ThreadPoolExecutor(max_workers=min(len(clean), 5)) as pool:
        futs = {pool.submit(list_pipeline_definitions, proj): proj for proj in clean}
        for fut in futs:
            try:
                names.update(fut.result())
            except Exception as exc:  # noqa: BLE001
                errors.append(exc)

    if not names and errors:
        raise errors[0]
    return sorted(names, key=str.casefold)


def _az_rest_request(path: str, timeout: int = 20) -> tuple[str, int]:
    """Perform an authenticated GET against Azure DevOps REST API using active PAT."""
    from app.services.accounts_service import get_active_credentials

    pat, org_url = get_active_credentials()
    if not pat:
        raise AzCliError("No hay un token PAT configurado.")
    token = pat
    base = (org_url or ORG_URL).rstrip("/")
    url = f"{base}/{path.lstrip('/')}"
    auth = base64.b64encode(f":{token}".encode()).decode()
    req = urllib.request.Request(url, headers={"Authorization": f"Basic {auth}"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read().decode("utf-8", errors="replace"), resp.status
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace") if exc.fp else ""
        raise AzCliError(f"Azure DevOps HTTP {exc.code}: {body[:300] or exc.reason}") from exc
    except Exception as exc:
        raise AzCliError(f"Error consultando Azure DevOps REST API: {exc}") from exc


def _parse_build_run(r: dict, project: str) -> PipelineRunInfo:
    rid = int(r["id"])
    defn = r.get("definition") or {}
    req_for = r.get("requestedFor") or {}
    links = r.get("_links") or {}
    web_href = (links.get("web") or {}).get("href")
    url = web_href or f"{ORG_URL}/{quote(project)}/_build/results?buildId={rid}"
    return PipelineRunInfo(
        id=rid,
        pipeline_name=defn.get("name", "Pipeline"),
        build_number=r.get("buildNumber"),
        status=r.get("status", "unknown"),
        result=r.get("result"),
        source_branch=str(r.get("sourceBranch", "")).removeprefix("refs/heads/"),
        requested_by=req_for.get("displayName"),
        queue_time=r.get("queueTime"),
        finish_time=r.get("finishTime"),
        url=url,
    )


def get_pipeline_run_detail(run_id: int, project: str = "DevOps") -> PipelineRunDetailResponse:
    """Fetch detailed build info, timeline steps, and recent runs of the same pipeline."""
    proj_enc = quote(project)

    def _get_json(path: str) -> dict:
        body, _ = _az_rest_request(path)
        return json.loads(body)

    with ThreadPoolExecutor(max_workers=2) as pool:
        fut_build = pool.submit(_get_json, f"{proj_enc}/_apis/build/builds/{run_id}?api-version=7.1")
        fut_timeline = pool.submit(
            lambda: _get_json(f"{proj_enc}/_apis/build/builds/{run_id}/timeline?api-version=7.1")
        )
        build_raw = fut_build.result()
        try:
            timeline_raw = fut_timeline.result()
        except AzCliError:
            timeline_raw = {}

    run_info = _parse_build_run(build_raw, project)
    defn = build_raw.get("definition") or {}
    def_id = defn.get("id")
    repo = build_raw.get("repository") or {}
    queue = build_raw.get("queue") or {}
    trigger_info = build_raw.get("triggerInfo") or {}
    commit_msg = (
        trigger_info.get("ci.message")
        or trigger_info.get("pr.title")
        or trigger_info.get("ci.sourceSha")
    )

    steps: list[PipelineTimelineStep] = []
    for rec in timeline_raw.get("records") or []:
        if not isinstance(rec, dict) or not rec.get("id"):
            continue
        issues_list: list[str] = []
        for iss in rec.get("issues") or []:
            if isinstance(iss, dict) and iss.get("message"):
                itype = str(iss.get("type", "")).upper()
                prefix = f"[{itype}] " if itype else ""
                issues_list.append(f"{prefix}{iss['message']}")
        log_obj = rec.get("log") or {}
        steps.append(
            PipelineTimelineStep(
                id=str(rec["id"]),
                parent_id=str(rec["parentId"]) if rec.get("parentId") else None,
                type=str(rec.get("type") or "Task"),
                name=str(rec.get("name") or "Step"),
                state=rec.get("state"),
                result=rec.get("result"),
                start_time=rec.get("startTime"),
                finish_time=rec.get("finishTime"),
                order=int(rec.get("order") or 0),
                error_count=int(rec.get("errorCount") or 0),
                warning_count=int(rec.get("warningCount") or 0),
                issues=issues_list,
                log_id=int(log_obj["id"]) if log_obj.get("id") is not None else None,
            )
        )
    steps.sort(key=lambda s: s.order)

    recent_runs: list[PipelineRunInfo] = []
    if def_id is not None:
        try:
            recent_raw = _get_json(
                f"{proj_enc}/_apis/build/builds?definitions={def_id}&$top=10&api-version=7.1"
            )
            for item in recent_raw.get("value") or []:
                if isinstance(item, dict) and item.get("id"):
                    recent_runs.append(_parse_build_run(item, project))
        except AzCliError:
            pass

    return PipelineRunDetailResponse(
        project=project,
        run=run_info,
        definition_id=int(def_id) if def_id is not None else None,
        definition_path=defn.get("path"),
        reason=build_raw.get("reason"),
        repository_name=repo.get("name"),
        source_version=build_raw.get("sourceVersion"),
        commit_message=commit_msg,
        start_time=build_raw.get("startTime"),
        queue_name=queue.get("name"),
        steps=steps,
        recent_runs=recent_runs,
    )


def get_pipeline_run_log(
    run_id: int,
    log_id: int,
    project: str = "DevOps",
    tail: int = 500,
) -> dict:
    """Fetch log text for a specific timeline step of a pipeline run."""
    proj_enc = quote(project)
    body, _ = _az_rest_request(
        f"{proj_enc}/_apis/build/builds/{run_id}/logs/{log_id}?api-version=7.1"
    )
    all_lines = body.splitlines()
    total = len(all_lines)
    truncated = False
    if tail > 0 and total > tail:
        lines = all_lines[-tail:]
        truncated = True
    else:
        lines = all_lines
    return {
        "run_id": run_id,
        "log_id": log_id,
        "lines": lines,
        "total_lines": total,
        "truncated": truncated,
    }


def _resolve_workspace_repo(repo_path: str) -> Path:
    repo_dir = (WORKSPACE_DIR / repo_path).resolve()
    try:
        repo_dir.relative_to(WORKSPACE_DIR.resolve())
    except ValueError as exc:
        raise ValueError("Ruta de repositorio fuera del workspace.") from exc
    if not (repo_dir.is_dir() and (repo_dir / ".git").exists()):
        raise ValueError(f"Repositorio no encontrado: {repo_path}")
    return repo_dir


def list_repo_branches(repo_path: str, fetch: bool = True) -> dict:
    """List local and remote branches for a repo with last commit author, date, and merge status."""
    repo_dir = _resolve_workspace_repo(repo_path)
    repo_name = _repo_name_from_dir(repo_dir)
    if fetch:
        _run_git(repo_dir, ["fetch", "origin", "--prune", "--quiet"], timeout=45)

    current_branch = _run_git(repo_dir, ["branch", "--show-current"]).stdout.strip()
    dirty_res = _run_git(repo_dir, ["status", "--porcelain"])
    dirty_count = len([l for l in dirty_res.stdout.splitlines() if l.strip()])

    base_ref = "origin/develop"
    if _run_git(repo_dir, ["rev-parse", "--verify", "--quiet", base_ref]).returncode != 0:
        base_ref = "origin/main"

    merged_refs: set[str] = set()
    if _run_git(repo_dir, ["rev-parse", "--verify", "--quiet", base_ref]).returncode == 0:
        merged_res = _run_git(
            repo_dir,
            ["for-each-ref", f"--merged={base_ref}", "--format=%(refname)", "refs/heads", "refs/remotes/origin"],
        )
        if merged_res.returncode == 0:
            merged_refs = {line.strip() for line in merged_res.stdout.splitlines() if line.strip()}

    fmt = "%(refname)\t%(authorname)\t%(authoremail)\t%(committerdate:iso8601)\t%(subject)"
    refs_res = _run_git(
        repo_dir,
        ["for-each-ref", "--sort=-committerdate", f"--format={fmt}", "refs/heads", "refs/remotes/origin"],
    )

    by_name: dict[str, dict] = {}
    for line in refs_res.stdout.splitlines():
        parts = line.split("\t", 4)
        if len(parts) < 5:
            continue
        ref, author_name, author_email, commit_date, subject = parts
        if ref == "refs/remotes/origin/HEAD":
            continue
        is_local = ref.startswith("refs/heads/")
        is_remote = ref.startswith("refs/remotes/origin/")
        name = ref.removeprefix("refs/heads/").removeprefix("refs/remotes/origin/")
        if not name:
            continue

        entry = by_name.get(name)
        if entry is None:
            is_protected = name in PERMANENT_BRANCHES or name.startswith("release/")
            entry = {
                "name": name,
                "has_local": is_local,
                "has_remote": is_remote,
                "is_current": name == current_branch,
                "is_protected": is_protected,
                "is_merged": ref in merged_refs,
                "author_name": author_name.strip(),
                "author_email": author_email.strip("<> "),
                "last_commit_date": commit_date.strip(),
                "last_commit_subject": subject.strip(),
            }
            by_name[name] = entry
        else:
            entry["has_local"] = entry["has_local"] or is_local
            entry["has_remote"] = entry["has_remote"] or is_remote
            entry["is_merged"] = entry["is_merged"] or (ref in merged_refs)

    branches = list(by_name.values())
    branches.sort(
        key=lambda b: (
            0 if b["is_current"] else 1,
            1 if b["is_protected"] else 0,
            b["last_commit_date"],
        ),
        reverse=False,
    )
    # Sort non-current, non-protected by newest commit first
    current_list = [b for b in branches if b["is_current"]]
    temp_list = sorted(
        [b for b in branches if not b["is_current"] and not b["is_protected"]],
        key=lambda b: b["last_commit_date"],
        reverse=True,
    )
    perm_list = sorted(
        [b for b in branches if not b["is_current"] and b["is_protected"]],
        key=lambda b: b["name"],
    )

    return {
        "repo_path": repo_path,
        "repo_name": repo_name,
        "current_branch": current_branch or "(detached)",
        "dirty_count": dirty_count,
        "base_branch": base_ref.removeprefix("origin/"),
        "branches_url": f"{ORG_URL}/{quote(PR_PROJECT)}/_git/{quote(repo_name)}/branches",
        "branches": [*current_list, *temp_list, *perm_list],
    }


def delete_repo_branch(
    repo_path: str,
    branch: str,
    scope: str = "both",
    force: bool = False,
) -> dict:
    """Delete a non-protected local and/or remote branch in a repository."""
    clean_branch = branch.strip()
    if not clean_branch:
        raise ValueError("El nombre de la rama es obligatorio.")
    if clean_branch in PERMANENT_BRANCHES or clean_branch.startswith("release/"):
        raise ValueError(f"La rama '{clean_branch}' está protegida y no puede eliminarse desde aquí.")

    repo_dir = _resolve_workspace_repo(repo_path)
    current_branch = _run_git(repo_dir, ["branch", "--show-current"]).stdout.strip()
    dirty_res = _run_git(repo_dir, ["status", "--porcelain"])
    dirty_count = len([l for l in dirty_res.stdout.splitlines() if l.strip()])

    deleted_local = False
    deleted_remote = False
    switched_to: str | None = None

    if scope in ("local", "both"):
        has_local = _run_git(repo_dir, ["rev-parse", "--verify", "--quiet", f"refs/heads/{clean_branch}"]).returncode == 0
        if has_local:
            if clean_branch == current_branch:
                if dirty_count > 0:
                    raise ValueError(
                        f"Tienes {dirty_count} cambio(s) sin commit en '{clean_branch}'. Haz commit o stash antes de eliminarla."
                    )
                fallback = "develop"
                if _run_git(repo_dir, ["rev-parse", "--verify", "--quiet", "refs/heads/develop"]).returncode != 0:
                    if _run_git(repo_dir, ["rev-parse", "--verify", "--quiet", "origin/develop"]).returncode == 0:
                        _run_git(repo_dir, ["checkout", "-B", "develop", "origin/develop"])
                    else:
                        fallback = "main"
                co = _run_git(repo_dir, ["checkout", fallback])
                if co.returncode != 0:
                    raise ValueError(f"No se pudo cambiar a '{fallback}': {(co.stderr or co.stdout).strip()}")
                switched_to = fallback

            flag = "-D" if force else "-d"
            del_res = _run_git(repo_dir, ["branch", flag, clean_branch])
            if del_res.returncode != 0:
                err = (del_res.stderr or del_res.stdout).strip()
                if not force and "not fully merged" in err:
                    raise ValueError(
                        f"La rama '{clean_branch}' tiene commits sin fusionar. Activa 'Forzar eliminación' si deseas borrarla igual."
                    )
                raise ValueError(f"Error eliminando rama local: {err}")
            deleted_local = True

    if scope in ("remote", "both"):
        if _remote_branch_exists(repo_dir, clean_branch):
            push_res = _run_git(repo_dir, ["push", "origin", "--delete", clean_branch], timeout=45)
            if push_res.returncode != 0:
                raise ValueError(
                    f"Error eliminando rama remota: {(push_res.stderr or push_res.stdout).strip()}"
                )
            deleted_remote = True

    return {
        "deleted_local": deleted_local,
        "deleted_remote": deleted_remote,
        "switched_to": switched_to,
        "branch": clean_branch,
    }
