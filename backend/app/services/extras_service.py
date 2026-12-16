"""Extra Azure DevOps operations exposed through MCP (comments, assignment, creation, PR threads)."""

import json
import os
import tempfile
from typing import Any
from urllib.parse import quote

from app.config import DEFAULT_PROJECTS, ORG_URL, PR_PROJECT
from app.services import boards_service
from app.services.az_cli import AzCliError, run_az

_COMMENTS_API = "7.1-preview.4"


def _rest(method: str, path: str, body: dict | None = None) -> dict:
    """Authenticated call to the Azure DevOps REST API using the active PAT."""
    import base64
    import urllib.error
    import urllib.request

    from app.services.accounts_service import get_active_credentials

    pat, org_url = get_active_credentials()
    if not pat:
        raise AzCliError("No hay un token PAT configurado.")
    token = pat
    if path.startswith("https://"):
        url = path
    else:
        url = f"{(org_url or ORG_URL).rstrip('/')}/{path.lstrip('/')}"
    auth = base64.b64encode(f":{token}".encode()).decode()
    headers = {"Authorization": f"Basic {auth}", "Content-Type": "application/json"}
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:300] if exc.fp else exc.reason
        raise AzCliError(f"Azure DevOps HTTP {exc.code}: {detail}") from exc


def _invoke(
    area: str,
    resource: str,
    route: dict[str, Any],
    *,
    method: str = "get",
    body: dict | None = None,
    api_version: str | None = None,
    query: dict[str, Any] | None = None,
) -> Any:
    args = [
        "devops",
        "invoke",
        "--area",
        area,
        "--resource",
        resource,
        "--route-parameters",
        *[f"{k}={v}" for k, v in route.items()],
        "--http-method",
        method,
    ]
    if api_version:
        args.extend(["--api-version", api_version])
    if query:
        args.extend(["--query-parameters", *[f"{k}={v}" for k, v in query.items()]])
    tmp_path = None
    try:
        if body is not None:
            fd, tmp_path = tempfile.mkstemp(suffix=".json")
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(body, fh)
            args.extend(["--in-file", tmp_path])
        return run_az(args)
    finally:
        if tmp_path:
            os.unlink(tmp_path)


def _project_of(work_item_id: int) -> str:
    raw = boards_service._show_work_item_raw(work_item_id)
    return raw.get("fields", {}).get("System.TeamProject", DEFAULT_PROJECTS[0])


# ---------------------------------------------------------------- Work Items
def list_work_item_comments(work_item_id: int) -> list[dict]:
    project = _project_of(work_item_id)
    res = _rest(
        "GET",
        f"{quote(project)}/_apis/wit/workItems/{work_item_id}/comments?api-version={_COMMENTS_API}",
    )
    return [
        {
            "id": c.get("id"),
            "author": (c.get("createdBy") or {}).get("displayName"),
            "created_date": c.get("createdDate"),
            "text": c.get("text"),
        }
        for c in (res.get("comments", []) if isinstance(res, dict) else [])
    ]


def add_work_item_comment(work_item_id: int, text: str) -> dict:
    project = _project_of(work_item_id)
    res = _rest(
        "POST",
        f"{quote(project)}/_apis/wit/workItems/{work_item_id}/comments?api-version={_COMMENTS_API}",
        {"text": text},
    )
    return {"id": res.get("id"), "work_item_id": work_item_id, "text": res.get("text")}


def update_work_item_fields(
    work_item_id: int,
    assigned_to: str | None = None,
    title: str | None = None,
    state: str | None = None,
    fields: dict[str, str] | None = None,
) -> dict:
    args = ["boards", "work-item", "update", "--id", str(work_item_id)]
    if assigned_to is not None:
        args.extend(["--assigned-to", assigned_to])
    if title:
        args.extend(["--title", title])
    if state:
        args.extend(["--state", state])
    if fields:
        args.extend(["--fields", *[f"{k}={v}" for k, v in fields.items()]])
    if len(args) == 6:
        raise ValueError("Indica al menos un campo a modificar.")
    raw = run_az(args)
    f = raw.get("fields", {}) if isinstance(raw, dict) else {}
    assigned = f.get("System.AssignedTo")
    return {
        "id": work_item_id,
        "state": f.get("System.State"),
        "title": f.get("System.Title"),
        "assigned_to": assigned.get("displayName") if isinstance(assigned, dict) else assigned,
    }


def create_work_item(
    work_item_type: str,
    title: str,
    project: str = "",
    description: str | None = None,
    assigned_to: str | None = None,
    fields: dict[str, str] | None = None,
) -> dict:
    args = ["boards", "work-item", "create", "--type", work_item_type, "--title", title, "--project", project]
    if description:
        args.extend(["--description", description])
    if assigned_to:
        args.extend(["--assigned-to", assigned_to])
    if fields:
        args.extend(["--fields", *[f"{k}={v}" for k, v in fields.items()]])
    raw = run_az(args)
    wid = int(raw["id"])
    return {"id": wid, "url": boards_service._work_item_url(project, wid), "title": title, "type": work_item_type}


def link_work_items(source_id: int, target_id: int, relation: str = "Related") -> dict:
    """Add a relation (Related, Parent, Child, Predecessor, Successor...) from source to target."""
    run_az(
        [
            "boards",
            "work-item",
            "relation",
            "add",
            "--id",
            str(source_id),
            "--relation-type",
            relation,
            "--target-id",
            str(target_id),
        ]
    )
    return {"source_id": source_id, "target_id": target_id, "relation": relation}


# --------------------------------------------------------------- Pull Requests
def get_pull_request(pr_id: int, include_threads: bool = True) -> dict:
    pr = run_az(["repos", "pr", "show", "--id", str(pr_id)])
    repo = (pr.get("repository") or {}).get("name", "")
    out: dict[str, Any] = {
        "id": pr_id,
        "repo_name": repo,
        "title": pr.get("title"),
        "description": pr.get("description"),
        "status": pr.get("status"),
        "merge_status": pr.get("mergeStatus"),
        "is_draft": pr.get("isDraft"),
        "source_branch": str(pr.get("sourceRefName", "")).removeprefix("refs/heads/"),
        "target_branch": str(pr.get("targetRefName", "")).removeprefix("refs/heads/"),
        "created_by": (pr.get("createdBy") or {}).get("displayName"),
        "creation_date": pr.get("creationDate"),
        "reviewers": [
            {"name": r.get("displayName"), "vote": r.get("vote"), "required": r.get("isRequired")}
            for r in pr.get("reviewers", [])
        ],
        "url": f"{ORG_URL}/{PR_PROJECT}/_git/{repo}/pullrequest/{pr_id}",
    }
    try:
        out["work_items"] = run_az(["repos", "pr", "work-item", "list", "--id", str(pr_id)])
        out["work_items"] = [
            {"id": w.get("id"), "url": w.get("url")} for w in out["work_items"] if isinstance(w, dict)
        ]
    except AzCliError:
        out["work_items"] = []
    if include_threads:
        out["threads"] = list_pr_threads(pr_id, repo)
    return out


def list_pr_threads(pr_id: int, repo_name: str | None = None) -> list[dict]:
    if not repo_name:
        pr = run_az(["repos", "pr", "show", "--id", str(pr_id)])
        repo_name = (pr.get("repository") or {}).get("name", "")
    res = _invoke(
        "git",
        "pullRequestThreads",
        {"project": PR_PROJECT, "repositoryId": repo_name, "pullRequestId": pr_id},
        api_version="7.1",
    )
    threads = []
    for t in res.get("value", []) if isinstance(res, dict) else []:
        comments = [
            {
                "id": c.get("id"),
                "author": (c.get("author") or {}).get("displayName"),
                "text": c.get("content"),
                "date": c.get("publishedDate"),
            }
            for c in t.get("comments", [])
            if c.get("commentType") != "system"
        ]
        if not comments:
            continue
        ctx = t.get("threadContext") or {}
        threads.append(
            {
                "thread_id": t.get("id"),
                "status": t.get("status"),
                "file": ctx.get("filePath"),
                "line": ((ctx.get("rightFileStart") or {}).get("line")),
                "comments": comments,
            }
        )
    return threads


def add_pr_comment(
    pr_id: int,
    text: str,
    thread_id: int | None = None,
    file_path: str | None = None,
    line: int | None = None,
) -> dict:
    pr = run_az(["repos", "pr", "show", "--id", str(pr_id)])
    repo = (pr.get("repository") or {}).get("name", "")
    route = {"project": PR_PROJECT, "repositoryId": repo, "pullRequestId": pr_id}
    if thread_id is not None:
        route["threadId"] = thread_id
        res = _invoke(
            "git",
            "pullRequestThreadComments",
            route,
            method="post",
            body={"content": text, "parentCommentId": 1, "commentType": "text"},
            api_version="7.1",
        )
        return {"pr_id": pr_id, "thread_id": thread_id, "comment_id": res.get("id")}
    body: dict[str, Any] = {
        "comments": [{"parentCommentId": 0, "content": text, "commentType": "text"}],
        "status": "active",
    }
    if file_path:
        pos = {"line": line or 1, "offset": 1}
        body["threadContext"] = {
            "filePath": file_path if file_path.startswith("/") else f"/{file_path}",
            "rightFileStart": pos,
            "rightFileEnd": pos,
        }
    res = _invoke("git", "pullRequestThreads", route, method="post", body=body, api_version="7.1")
    return {"pr_id": pr_id, "thread_id": res.get("id")}


def get_pr_changed_files(pr_id: int) -> list[dict]:
    pr = run_az(["repos", "pr", "show", "--id", str(pr_id)])
    repo = (pr.get("repository") or {}).get("name", "")
    base = {"project": PR_PROJECT, "repositoryId": repo, "pullRequestId": pr_id}
    iters = _invoke("git", "pullRequestIterations", base, api_version="7.1")
    values = iters.get("value", []) if isinstance(iters, dict) else []
    if not values:
        return []
    last = max(int(i["id"]) for i in values)
    res = _invoke(
        "git",
        "pullRequestIterationChanges",
        {**base, "iterationId": last},
        api_version="7.1",
        query={"$top": 500},
    )
    return [
        {"path": (c.get("item") or {}).get("path"), "change": c.get("changeType")}
        for c in (res.get("changeEntries", []) if isinstance(res, dict) else [])
    ]


def link_pr_to_work_items(pr_id: int, work_item_ids: list[int]) -> dict:
    run_az(["repos", "pr", "work-item", "add", "--id", str(pr_id), "--work-items", *map(str, work_item_ids)])
    return {"pr_id": pr_id, "work_item_ids": work_item_ids}


# ---------------------------------------------------- Editar PR y revisores
def _repo_of(pr_id: int) -> str:
    pr = run_az(["repos", "pr", "show", "--id", str(pr_id)])
    return (pr.get("repository") or {}).get("name", "")


def resolve_identity(query: str) -> dict:
    """Resolve a person (name or email) to an Azure DevOps identity. Fails if ambiguous or not found."""
    q = (query or "").strip()
    if not q:
        raise AzCliError("Indica el nombre o correo del revisor.")
    org = ORG_URL.rstrip("/").rsplit("/", 1)[-1]
    res = _rest(
        "GET",
        f"https://vssps.dev.azure.com/{org}/_apis/identities?searchFilter=General&filterValue={quote(q)}&api-version=7.1",
    )
    found = []
    for i in res.get("value", []):
        if not i.get("id"):
            continue
        props = i.get("properties") or {}
        found.append(
            {
                "id": i.get("id"),
                "name": i.get("providerDisplayName") or i.get("customDisplayName"),
                "mail": (props.get("Mail") or {}).get("$value") or (props.get("Account") or {}).get("$value"),
                "is_group": bool(i.get("isContainer")),
            }
        )
    people = [f for f in found if not f["is_group"]] or found
    exact = [f for f in people if q.lower() in ((f["name"] or "").lower(), (f["mail"] or "").lower())]
    pick = exact if len(exact) == 1 else people
    if len(pick) == 1:
        return pick[0]
    if not pick:
        raise AzCliError(f"No encontré a '{q}' en Azure DevOps.")
    names = "; ".join(f"{p['name']} <{p['mail']}>" for p in pick[:6])
    raise AzCliError(f"'{q}' es ambiguo. Usa el nombre completo o el correo. Coincidencias: {names}")


def update_pull_request(
    pr_id: int,
    title: str | None = None,
    description: str | None = None,
    is_draft: bool | None = None,
    status: str | None = None,
) -> dict:
    """Edit title/description, publish or revert to draft, abandon or reactivate. Does NOT complete (merge)."""
    body: dict[str, Any] = {}
    if title is not None:
        body["title"] = title
    if description is not None:
        body["description"] = description
    if is_draft is not None:
        body["isDraft"] = is_draft
    if status is not None:
        if status not in ("active", "abandoned"):
            raise ValueError("status solo admite 'active' o 'abandoned'. Completar un PR no está permitido por el MCP.")
        body["status"] = status
    if not body:
        raise ValueError("Indica al menos un campo a modificar.")
    repo = _repo_of(pr_id)
    path = f"{quote(PR_PROJECT)}/_apis/git/repositories/{quote(repo)}/pullRequests/{pr_id}?api-version=7.1"
    res = _rest("PATCH", path, body)
    return {
        "id": pr_id,
        "repo_name": repo,
        "title": res.get("title"),
        "status": res.get("status"),
        "is_draft": res.get("isDraft"),
        "url": f"{ORG_URL}/{PR_PROJECT}/_git/{repo}/pullrequest/{pr_id}",
    }


def _reviewer_path(repo: str, pr_id: int, identity_id: str) -> str:
    return (
        f"{quote(PR_PROJECT)}/_apis/git/repositories/{quote(repo)}/pullRequests/{pr_id}"
        f"/reviewers/{identity_id}?api-version=7.1"
    )


def add_pr_reviewers(pr_id: int, reviewers: list[str], required: bool = False) -> dict:
    repo = _repo_of(pr_id)
    done, errors = [], []
    for who in reviewers:
        try:
            ident = resolve_identity(who)
            _rest("PUT", _reviewer_path(repo, pr_id, ident["id"]), {"vote": 0, "isRequired": required})
            done.append({"name": ident["name"], "mail": ident["mail"], "required": required})
        except AzCliError as exc:
            errors.append({"reviewer": who, "error": str(exc)})
    return {"pr_id": pr_id, "added": done, "errors": errors}


def remove_pr_reviewers(pr_id: int, reviewers: list[str]) -> dict:
    repo = _repo_of(pr_id)
    done, errors = [], []
    for who in reviewers:
        try:
            ident = resolve_identity(who)
            _rest("DELETE", _reviewer_path(repo, pr_id, ident["id"]))
            done.append({"name": ident["name"], "mail": ident["mail"]})
        except AzCliError as exc:
            errors.append({"reviewer": who, "error": str(exc)})
    return {"pr_id": pr_id, "removed": done, "errors": errors}
