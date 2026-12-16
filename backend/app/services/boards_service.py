"""Azure Boards service for listing and updating Work Items across DevOps Hub projects."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Iterator
from urllib.parse import quote

from app.config import DEFAULT_PROJECTS, ORG_URL, TARGET_STATES
from app.models import (
    RelatedItem,
    ResolveRelationsItem,
    WorkItemDetail,
    WorkItemSummary,
    WorkItemsResponse,
)
from app.services.az_cli import AzCliError, run_az
from app.services import cache_db


def _work_item_url(project: str, item_id: int) -> str:
    return f"{ORG_URL}/{quote(project)}/_workitems/edit/{item_id}"


def list_all_projects() -> list[str]:
    """Return all project names in the Azure DevOps organization."""
    data = run_az(["devops", "project", "list"])
    if not isinstance(data, dict):
        return list(DEFAULT_PROJECTS)
    names = [p["name"] for p in data.get("value", []) if p.get("name")]
    return sorted(names) if names else list(DEFAULT_PROJECTS)


def _fetch_project_members(project: str) -> set[str]:
    names: set[str] = set()
    try:
        teams = run_az(["devops", "team", "list", "--project", project])
    except AzCliError:
        return names
    if not isinstance(teams, list):
        return names

    for team in teams:
        tid = team.get("id") or team.get("name")
        if not tid:
            continue
        try:
            members = run_az(
                ["devops", "team", "list-member", "--project", project, "--team", str(tid)]
            )
            if isinstance(members, list):
                for m in members:
                    ident = m.get("identity") or {}
                    dn = ident.get("displayName")
                    if dn:
                        names.add(str(dn).strip())
        except AzCliError:
            continue
    return names


def list_all_team_members() -> list[str]:
    """List all unique member displayNames across all Azure DevOps project teams."""
    projects = list_all_projects()
    all_names: set[str] = set()
    with ThreadPoolExecutor(max_workers=5) as pool:
        for res in pool.map(_fetch_project_members, projects):
            all_names.update(res)
    return sorted(all_names, key=str.casefold)


def _extract_related_ids(relations: list[dict] | None) -> list[tuple[str, int]]:
    if not relations:
        return []
    related: list[tuple[str, int]] = []
    for rel in relations:
        url = rel.get("url", "")
        rel_type = rel.get("attributes", {}).get("name") or rel.get("rel", "Related")
        if "/_apis/wit/workItems/" in url:
            try:
                wid = int(url.rstrip("/").split("/")[-1])
                related.append((rel_type, wid))
            except ValueError:
                continue
    return related


def _show_work_item_raw(item_id: int, expand_relations: bool = False) -> dict:
    args = ["boards", "work-item", "show", "--id", str(item_id)]
    if expand_relations:
        args.extend(["--expand", "relations"])
    res = run_az(args)
    return res if isinstance(res, dict) else {}


def _resolve_relations(relations: list[dict] | None, fallback_project: str) -> list[RelatedItem]:
    resolved: list[RelatedItem] = []
    for rel_name, rid in _extract_related_ids(relations):
        try:
            r_det = _show_work_item_raw(rid, expand_relations=False)
            rf = r_det.get("fields", {})
            rproj = rf.get("System.TeamProject", fallback_project)
            resolved.append(
                RelatedItem(
                    relation_type=rel_name,
                    id=rid,
                    work_item_type=rf.get("System.WorkItemType", "?"),
                    state=rf.get("System.State", "?"),
                    title=rf.get("System.Title", "").strip(),
                    url=_work_item_url(rproj, rid),
                )
            )
        except AzCliError:
            continue
    return resolved


def _extract_assigned_name(raw_assigned: object) -> str | None:
    if isinstance(raw_assigned, dict):
        return raw_assigned.get("displayName") or raw_assigned.get("uniqueName") or None
    if isinstance(raw_assigned, str) and raw_assigned.strip():
        return raw_assigned.strip()
    return None


def list_work_items(
    projects: list[str] | None = None,
    all_projects: bool = False,
    include_blocked_relations: bool = True,
    only_mine: bool = True,
    refresh: bool = False,
) -> WorkItemsResponse:
    """Query work items across the requested projects, using SQLite cache unless refresh=True."""
    proj_key = ",".join(sorted(projects)) if projects else "DEFAULT"
    cache_key = f"all={all_projects}|mine={only_mine}|rel={include_blocked_relations}|proj={proj_key}"

    if not refresh:
        cached = cache_db.get_cached_work_items(cache_key)
        if cached is not None:
            return cached

    if all_projects:
        target_projects = list_all_projects()
    elif projects:
        target_projects = projects
    else:
        target_projects = list(DEFAULT_PROJECTS)

    states_sql = ", ".join(f"'{s}'" for s in TARGET_STATES)
    assigned_clause = "AND [System.AssignedTo] = @me " if only_mine else ""

    items: list[WorkItemSummary] = []
    errors: list[str] = []

    for project in target_projects:
        safe_project = project.replace("'", "''")
        wiql = (
            "SELECT [System.Id], [System.WorkItemType], [System.State], [System.Title], "
            "[System.AssignedTo], [System.Tags], [System.IterationPath], [System.AreaPath], "
            "[Microsoft.VSTS.Common.Priority], [System.ChangedDate] "
            "FROM WorkItems "
            f"WHERE [System.TeamProject] = '{safe_project}' {assigned_clause}AND [System.State] IN ({states_sql}) "
            "ORDER BY [System.ChangedDate] DESC"
        )
        try:
            raw_items = run_az(["boards", "query", "--project", project, "--wiql", wiql])
        except AzCliError as exc:
            errors.append(f"{project}: {exc}")
            continue

        if not isinstance(raw_items, list):
            continue

        for raw in raw_items:
            fields = raw.get("fields", {})
            item_id = int(raw["id"])
            state = fields.get("System.State", "Unknown")
            wtype = fields.get("System.WorkItemType", "Unknown")
            related: list[RelatedItem] = []

            if include_blocked_relations and state in ("Blocked", "Dependency"):
                try:
                    det = _show_work_item_raw(item_id, expand_relations=True)
                    related = _resolve_relations(det.get("relations"), project)
                except AzCliError:
                    related = []

            raw_prio = fields.get("Microsoft.VSTS.Common.Priority")
            priority = int(raw_prio) if isinstance(raw_prio, (int, float)) else None

            items.append(
                WorkItemSummary(
                    id=item_id,
                    project=project,
                    work_item_type=wtype,
                    state=state,
                    title=fields.get("System.Title", "").strip(),
                    assigned_to=_extract_assigned_name(fields.get("System.AssignedTo")),
                    priority=priority,
                    tags=fields.get("System.Tags"),
                    iteration_path=fields.get("System.IterationPath"),
                    area_path=fields.get("System.AreaPath"),
                    changed_date=fields.get("System.ChangedDate"),
                    url=_work_item_url(project, item_id),
                    related_items=related,
                )
            )

    res = WorkItemsResponse(projects_queried=target_projects, items=items, errors=errors)
    if not errors or items:
        res.last_updated_at = cache_db.save_cached_work_items(cache_key, res)
    return res


def _fetch_item_relations(item_id: int, project: str) -> list[RelatedItem]:
    try:
        det = _show_work_item_raw(item_id, expand_relations=True)
        return _resolve_relations(det.get("relations"), project)
    except AzCliError:
        return []


def resolve_items_relations(items: list[ResolveRelationsItem]) -> dict[int, list[RelatedItem]]:
    """Resolve related items in parallel for the requested Work Items and update SQLite cache."""
    if not items:
        return {}
    results: dict[int, list[RelatedItem]] = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        future_map = {
            pool.submit(_fetch_item_relations, it.id, it.project): it.id for it in items
        }
        for fut in as_completed(future_map):
            wid = future_map[fut]
            results[wid] = fut.result()

    cache_db.update_cached_items_relations(
        {wid: [r.model_dump() for r in rels] for wid, rels in results.items()}
    )
    return results


def iter_work_items_stream(
    projects: list[str] | None = None,
    all_projects: bool = False,
    include_blocked_relations: bool = True,
    only_mine: bool = True,
) -> Iterator[dict]:
    """Yield incremental progress events while syncing work items from Azure Boards."""
    proj_key = ",".join(sorted(projects)) if projects else "DEFAULT"
    cache_key = f"all={all_projects}|mine={only_mine}|rel={include_blocked_relations}|proj={proj_key}"

    if all_projects:
        yield {"event": "progress", "message": "Obteniendo lista de proyectos...", "percent": 5}
        target_projects = list_all_projects()
    elif projects:
        target_projects = projects
    else:
        target_projects = list(DEFAULT_PROJECTS)

    yield {
        "event": "init",
        "projects_queried": target_projects,
        "message": f"Consultando {len(target_projects)} proyecto(s)...",
        "percent": 10,
    }

    states_sql = ", ".join(f"'{s}'" for s in TARGET_STATES)
    assigned_clause = "AND [System.AssignedTo] = @me " if only_mine else ""

    all_items: list[WorkItemSummary] = []
    errors: list[str] = []
    total_proj = max(len(target_projects), 1)

    for idx, project in enumerate(target_projects, start=1):
        pct = 10 + int((idx - 1) / total_proj * 50)
        yield {
            "event": "progress",
            "message": f"Consultando proyecto {project} ({idx}/{total_proj})...",
            "percent": pct,
        }
        safe_project = project.replace("'", "''")
        wiql = (
            "SELECT [System.Id], [System.WorkItemType], [System.State], [System.Title], "
            "[System.AssignedTo], [System.Tags], [System.IterationPath], [System.AreaPath], "
            "[Microsoft.VSTS.Common.Priority], [System.ChangedDate] "
            "FROM WorkItems "
            f"WHERE [System.TeamProject] = '{safe_project}' {assigned_clause}AND [System.State] IN ({states_sql}) "
            "ORDER BY [System.ChangedDate] DESC"
        )
        try:
            raw_items = run_az(["boards", "query", "--project", project, "--wiql", wiql])
        except AzCliError as exc:
            err_msg = f"{project}: {exc}"
            errors.append(err_msg)
            yield {"event": "error_item", "error": err_msg}
            continue

        if not isinstance(raw_items, list):
            continue

        chunk: list[WorkItemSummary] = []
        for raw in raw_items:
            fields = raw.get("fields", {})
            item_id = int(raw["id"])
            raw_prio = fields.get("Microsoft.VSTS.Common.Priority")
            priority = int(raw_prio) if isinstance(raw_prio, (int, float)) else None

            summary = WorkItemSummary(
                id=item_id,
                project=project,
                work_item_type=fields.get("System.WorkItemType", "Unknown"),
                state=fields.get("System.State", "Unknown"),
                title=fields.get("System.Title", "").strip(),
                assigned_to=_extract_assigned_name(fields.get("System.AssignedTo")),
                priority=priority,
                tags=fields.get("System.Tags"),
                iteration_path=fields.get("System.IterationPath"),
                area_path=fields.get("System.AreaPath"),
                changed_date=fields.get("System.ChangedDate"),
                url=_work_item_url(project, item_id),
                related_items=[],
            )
            chunk.append(summary)
            all_items.append(summary)

        if chunk:
            yield {
                "event": "items_chunk",
                "project": project,
                "items": [c.model_dump() for c in chunk],
                "total_so_far": len(all_items),
            }
        yield {
            "event": "project_done",
            "project": project,
            "count": len(chunk),
            "total_so_far": len(all_items),
        }

    blocked_items = [it for it in all_items if it.state in ("Blocked", "Dependency")]
    if include_blocked_relations and blocked_items:
        total_blocked = len(blocked_items)
        yield {
            "event": "progress",
            "message": f"Resolviendo relaciones de {total_blocked} ítem(s) bloqueado(s)...",
            "percent": 65,
        }
        with ThreadPoolExecutor(max_workers=6) as pool:
            future_map = {
                pool.submit(_fetch_item_relations, it.id, it.project): it for it in blocked_items
            }
            done_count = 0
            for fut in as_completed(future_map):
                it = future_map[fut]
                done_count += 1
                rels = fut.result()
                it.related_items = rels
                pct = 65 + int(done_count / total_blocked * 30)
                if rels:
                    yield {
                        "event": "item_relations",
                        "item_id": it.id,
                        "related_items": [r.model_dump() for r in rels],
                        "message": f"Relaciones resueltas ({done_count}/{total_blocked})...",
                        "percent": pct,
                    }
                else:
                    yield {
                        "event": "progress",
                        "message": f"Relaciones verificadas ({done_count}/{total_blocked})...",
                        "percent": pct,
                    }

    res = WorkItemsResponse(projects_queried=target_projects, items=all_items, errors=errors)
    last_updated_at = None
    if not errors or all_items:
        last_updated_at = cache_db.save_cached_work_items(cache_key, res)

    yield {
        "event": "done",
        "total_items": len(all_items),
        "last_updated_at": last_updated_at,
        "percent": 100,
        "message": f"Sincronización completa ({len(all_items)} ítems)",
    }


def get_work_item_detail(item_id: int) -> WorkItemDetail:
    """Fetch full details and relations for a single Work Item."""
    raw = _show_work_item_raw(item_id, expand_relations=True)
    fields = raw.get("fields", {})
    project = fields.get("System.TeamProject", DEFAULT_PROJECTS[0])
    assigned_raw = fields.get("System.AssignedTo")
    assigned_name = (
        assigned_raw.get("displayName") if isinstance(assigned_raw, dict) else str(assigned_raw or "")
    ) or None

    return WorkItemDetail(
        id=int(raw["id"]),
        project=project,
        work_item_type=fields.get("System.WorkItemType", "Unknown"),
        state=fields.get("System.State", "Unknown"),
        title=fields.get("System.Title", "").strip(),
        changed_date=fields.get("System.ChangedDate"),
        url=_work_item_url(project, int(raw["id"])),
        related_items=_resolve_relations(raw.get("relations"), project),
        description=fields.get("System.Description"),
        acceptance_criteria=fields.get("Microsoft.VSTS.Common.AcceptanceCriteria"),
        repro_steps=fields.get("Microsoft.VSTS.TCM.ReproSteps"),
        assigned_to=assigned_name,
        tags=fields.get("System.Tags"),
    )


def update_work_item_state(item_id: int, state: str) -> WorkItemSummary:
    """Transition a Work Item to a new state."""
    raw = run_az(["boards", "work-item", "update", "--id", str(item_id), "--state", state])
    fields = raw.get("fields", {}) if isinstance(raw, dict) else {}
    project = fields.get("System.TeamProject", DEFAULT_PROJECTS[0])
    new_state = fields.get("System.State", state)
    cache_db.update_cached_item_state(item_id, new_state)
    return WorkItemSummary(
        id=int(raw.get("id", item_id)) if isinstance(raw, dict) else item_id,
        project=project,
        work_item_type=fields.get("System.WorkItemType", "Unknown"),
        state=new_state,
        title=fields.get("System.Title", "").strip(),
        changed_date=fields.get("System.ChangedDate"),
        url=_work_item_url(project, item_id),
    )
