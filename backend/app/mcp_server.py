"""MCP Server for DevOps Hub (Azure Boards Work Items + Multi-Repo PRs)."""

from mcp.server.fastmcp import FastMCP

from app.models import PRCreateItem, PRMode, PRVoteValue
from app.services import aws_monitor_service, bot_chat_service, bot_report_service, bot_task_service, aws_service, boards_service, cache_db, extras_service, pr_service, teams_service

mcp = FastMCP(
    "devops-hub",
    instructions=(
        "Herramienta operativa para consultar Work Items (HUs y Bugs) de Azure Boards en todos los proyectos "
        "de DevOps Hub, gestionar Pull Requests multi-repositorio (vista previa, creación, revisión, comentarios), "
        "consultar pipelines y recursos AWS, y enviar comunicados a Teams. Las herramientas que modifican datos "
        "exigen confirm=True tras mostrar la acción al usuario."
    ),
)


@mcp.tool()
def list_azure_projects() -> list[str]:
    """List all Azure DevOps projects in the configured Azure DevOps organization."""
    return boards_service.list_all_projects()


@mcp.tool()
def list_my_work_items(
    projects: list[str] | None = None,
    all_projects: bool = False,
    include_blocked_relations: bool = True,
    only_mine: bool = True,
    refresh: bool = False,
) -> dict:
    """List Work Items (User Stories, Bugs, etc.) across DevOps Hub projects (uses local SQLite cache unless refresh=True)."""
    res = boards_service.list_work_items(
        projects=projects,
        all_projects=all_projects,
        include_blocked_relations=include_blocked_relations,
        only_mine=only_mine,
        refresh=refresh,
    )
    return res.model_dump()


@mcp.tool()
def get_work_item_details(work_item_id: int) -> dict:
    """Get full description, acceptance criteria, repro steps, and relations for a Work Item."""
    return boards_service.get_work_item_detail(work_item_id).model_dump()


@mcp.tool()
def update_work_item_state(work_item_id: int, state: str) -> dict:
    """Update a Work Item state. Allowed values: New, In Progress, Ready, QA."""
    if state not in ("New", "In Progress", "Ready", "QA"):
        raise ValueError("Estado inválido. Usa uno de: New, In Progress, Ready, QA.")
    return boards_service.update_work_item_state(work_item_id, state).model_dump()


@mcp.tool()
def list_local_repositories() -> list[dict]:
    """List all local Git repositories in the DevOps Hub workspace with their current branch and dirty count."""
    return [r.model_dump() for r in pr_service.list_repositories()]


@mcp.tool()
def discover_pull_requests(
    mode: PRMode,
    version: str | None = None,
    repos: list[str] | None = None,
) -> list[dict]:
    """
    Dry-run discovery of Pull Requests to create across DevOps Hub repositories.
    Modes:
    - feature: current branch -> develop
    - qa: develop -> release/<version> (or latest SemVer release/*)
    - prod: release/<version> (or latest SemVer release/*) -> main
    - sync-main: main -> develop
    - sync-release: release/<version> (or latest SemVer release/*) -> develop
    """
    candidates = pr_service.discover_prs(mode=mode, version=version, repos=repos)
    return [c.model_dump() for c in candidates]


@mcp.tool()
def create_pull_requests(
    items: list[dict],
    confirm: bool = False,
) -> list[dict]:
    """
    Create Pull Requests in Azure DevOps.
    IMPORTANT: Set confirm=True only after showing the preview from discover_pull_requests to the user.
    Each item requires: repo_path, repo_name, source_branch, target_branch, title,
    and optionally: description, work_item_ids, needs_push.
    """
    if not confirm:
        raise ValueError(
            "Confirmación requerida: muestra primero la vista previa de discover_pull_requests al usuario "
            "y vuelve a llamar con confirm=True."
        )
    parsed = [PRCreateItem(**item) for item in items]
    return [r.model_dump() for r in pr_service.create_prs(parsed)]


@mcp.tool()
def list_prs_to_review(
    include_mine: bool = False,
    refresh: bool = False,
) -> dict:
    """
    List active Pull Requests in tu proyecto not created by @me (unless include_mine=True),
    including current vote status. Uses local SQLite cache unless refresh=True.
    """
    cache_key = f"pr_reviews:mine={include_mine}"
    if not refresh:
        cached = cache_db.get_cached_json(cache_key)
        if cached is not None:
            payload, updated_at = cached
            return {
                "items": payload.get("items", []),
                "my_display_name": payload.get("my_display_name"),
                "from_cache": True,
                "last_updated_at": updated_at,
            }

    items, my_name = pr_service.list_review_prs(include_mine=include_mine)
    payload = {"items": [it.model_dump() for it in items], "my_display_name": my_name}
    updated_at = cache_db.save_cached_json(cache_key, payload)
    return {
        **payload,
        "from_cache": False,
        "last_updated_at": updated_at,
    }


@mcp.tool()
def list_my_pull_requests() -> dict:
    """List my own open PRs (created by @me, status active) with reviewers' votes and merge status."""
    items, my_name = pr_service.list_my_prs()
    return {"items": [it.model_dump() for it in items], "my_display_name": my_name}


@mcp.tool()
def vote_pull_request(
    pr_id: int,
    vote: PRVoteValue = "approve",
    confirm: bool = False,
) -> dict:
    """
    Vote/approve a Pull Request in Azure DevOps.
    Allowed votes: approve, approve-with-suggestions, reset, wait-for-author, reject.
    IMPORTANT: Set confirm=True only after user confirmation.
    """
    if not confirm:
        raise ValueError(
            "Confirmación requerida: indica al usuario el PR a aprobar/votar y vuelve a llamar con confirm=True."
        )
    res = pr_service.vote_pr(pr_id=pr_id, vote=vote)
    if res.success and res.my_vote_code is not None:
        cache_db.update_cached_pr_vote(pr_id, res.my_vote_code)
    return res.model_dump()


@mcp.tool()
def list_pipeline_runs(
    top: int = 15,
    project: str = "DevOps",
    refresh: bool = False,
) -> dict:
    """List recent Azure Pipelines runs (default project: DevOps) to verify deployments."""
    cache_key = f"pipeline_runs:{project}:{top}"
    if not refresh:
        cached = cache_db.get_cached_json(cache_key)
        if cached is not None:
            items, updated_at = cached
            return {
                "project": project,
                "items": items,
                "from_cache": True,
                "last_updated_at": updated_at,
            }
    items = pr_service.list_pipeline_runs(top=top, project=project)
    updated_at = cache_db.save_cached_json(cache_key, [it.model_dump() for it in items])
    return {
        "project": project,
        "items": [it.model_dump() for it in items],
        "from_cache": False,
        "last_updated_at": updated_at,
    }


@mcp.tool()
def list_teams_targets() -> list[dict]:
    """List configured Microsoft Teams webhook targets (e.g. DEV, DEV_QA)."""
    return [t.model_dump() for t in teams_service.list_targets()]


@mcp.tool()
def send_teams_message(
    target: str,
    message: str,
    confirm: bool = False,
) -> dict:
    """
    Send a message to Microsoft Teams via Power Automate webhook.
    IMPORTANT: Set confirm=True only after showing the exact message and target to the user.
    Keep a professional tone without emojis. For DEV_QA, include only Work Item links.
    """
    if not confirm:
        raise ValueError(
            "Confirmación requerida: muestra primero el texto exacto y destino al usuario y vuelve a llamar con confirm=True."
        )
    return teams_service.send_message(target=target, message=message).model_dump()


@mcp.tool()
def aws_list_accounts() -> dict:
    """List configured AWS accounts/environments (DEV/QA/PROD) and return the active STS identity."""
    return {
        "accounts": [a.model_dump() for a in aws_service.list_accounts()],
        "status": aws_service.get_status().model_dump(),
    }


@mcp.tool()
def aws_switch_account(account_id: str) -> dict:
    """Switch the active AWS account/environment by its ID (e.g. 'env' or custom ID)."""
    return aws_service.activate_account(account_id).model_dump()


@mcp.tool()
def aws_check_deployments(
    service_filter: str = "",
    account_id: str | None = None,
) -> dict:
    """
    Check AWS deployment health across ECS/Fargate services, Lambda functions, CodePipelines, and CloudFront.
    Optionally filter by service/function name substring and specify an AWS account_id.
    """
    out: dict = {
        "status": aws_service.get_status(account_id).model_dump(),
        "ecs_services": [],
        "lambdas": [],
        "codepipelines": [],
        "cloudfront": [],
        "errors": [],
    }
    try:
        out["ecs_services"] = [s.model_dump() for s in aws_service.list_ecs_deployments(service_filter, account_id)]
    except Exception as exc:
        out["errors"].append(f"ECS: {exc}")
    try:
        out["lambdas"] = [f.model_dump() for f in aws_service.list_lambdas(service_filter, account_id)]
    except Exception as exc:
        out["errors"].append(f"Lambda: {exc}")
    try:
        out["codepipelines"] = [p.model_dump() for p in aws_service.list_codepipelines(service_filter, account_id)]
    except Exception as exc:
        out["errors"].append(f"CodePipeline: {exc}")
    try:
        out["cloudfront"] = [c.model_dump() for c in aws_service.list_cloudfront_distributions(account_id)]
    except Exception as exc:
        out["errors"].append(f"CloudFront: {exc}")
    return out


@mcp.tool()
def aws_list_log_groups(prefix: str = "", limit: int = 50, account_id: str | None = None) -> list[dict]:
    """List AWS CloudWatch Log Groups matching an optional prefix."""
    return [g.model_dump() for g in aws_service.list_log_groups(prefix=prefix, limit=limit, account_id=account_id)]


@mcp.tool()
def aws_search_logs(
    log_group: str,
    filter_pattern: str = "",
    minutes: int = 60,
    limit: int = 80,
    account_id: str | None = None,
) -> list[dict]:
    """
    Query AWS CloudWatch Logs for a log group over the last N minutes.
    Supports CloudWatch filter patterns like 'ERROR', 'Exception', or '"500"'.
    """
    return [
        e.model_dump()
        for e in aws_service.query_logs(
            log_group=log_group,
            filter_pattern=filter_pattern,
            minutes=minutes,
            limit=limit,
            account_id=account_id,
        )
    ]


def _need_confirm(what: str) -> None:
    raise ValueError(f"Confirmación requerida: muestra al usuario {what} y vuelve a llamar con confirm=True.")


# ------------------------------------------------------------------ Lectura
@mcp.tool()
def get_auth_profile(refresh: bool = False) -> dict:
    """Show the Azure DevOps identity/credentials currently used by the hub."""
    return pr_service.get_auth_profile(refresh=refresh).model_dump()


@mcp.tool()
def list_team_members(refresh: bool = False) -> dict:
    """List all unique team member display names (useful for assigning Work Items)."""
    if not refresh:
        cached = cache_db.get_cached_json("team_members:ALL")
        if cached is not None:
            return {"members": cached[0], "from_cache": True, "last_updated_at": cached[1]}
    members = boards_service.list_all_team_members()
    updated_at = cache_db.save_cached_json("team_members:ALL", members)
    return {"members": members, "from_cache": False, "last_updated_at": updated_at}


@mcp.tool()
def list_work_item_comments(work_item_id: int) -> list[dict]:
    """List the discussion comments of a Work Item."""
    return extras_service.list_work_item_comments(work_item_id)


@mcp.tool()
def list_active_pull_requests(top: int = 20) -> list[dict]:
    """List active Pull Requests of the tu proyecto project (all authors)."""
    return pr_service.list_active_prs(top=top)


@mcp.tool()
def get_pull_request(pr_id: int, include_threads: bool = True) -> dict:
    """Get PR details: branches, status, reviewers/votes, linked Work Items and comment threads."""
    return extras_service.get_pull_request(pr_id, include_threads)


@mcp.tool()
def get_pull_request_changed_files(pr_id: int) -> list[dict]:
    """List files changed in the latest iteration of a Pull Request."""
    return extras_service.get_pr_changed_files(pr_id)


@mcp.tool()
def list_pipeline_definitions(project: str = "DevOps") -> list[str]:
    """List pipeline definition names in an Azure DevOps project."""
    return pr_service.list_pipeline_definitions(project)


@mcp.tool()
def get_pipeline_run_detail(run_id: int, project: str = "DevOps") -> dict:
    """Get a pipeline run with its timeline steps (use log ids from it with get_pipeline_run_log)."""
    return pr_service.get_pipeline_run_detail(run_id, project).model_dump()


@mcp.tool()
def get_pipeline_run_log(run_id: int, log_id: int, project: str = "DevOps", tail: int = 200) -> dict:
    """Get the last `tail` lines of one log of a pipeline run (diagnose failed builds)."""
    return pr_service.get_pipeline_run_log(run_id, log_id, project, tail)


# ---------------------------------------------------------------- Escritura
@mcp.tool()
def add_work_item_comment(work_item_id: int, text: str, confirm: bool = False) -> dict:
    """Add a comment to a Work Item. confirm=True only after the user approves the exact text."""
    if not confirm:
        _need_confirm("el texto exacto del comentario y el Work Item")
    return extras_service.add_work_item_comment(work_item_id, text)


@mcp.tool()
def update_work_item_fields(
    work_item_id: int,
    assigned_to: str | None = None,
    title: str | None = None,
    state: str | None = None,
    fields: dict[str, str] | None = None,
    confirm: bool = False,
) -> dict:
    """
    Reassign or edit a Work Item (assigned_to, title, state, or raw fields like {"System.Tags": "a; b"}).
    Use update_work_item_state for the normal New/In Progress/Ready/QA flow. confirm=True after user approval.
    """
    if not confirm:
        _need_confirm("los cambios exactos sobre el Work Item")
    return extras_service.update_work_item_fields(work_item_id, assigned_to, title, state, fields)


@mcp.tool()
def create_work_item(
    work_item_type: str,
    title: str,
    project: str = "",
    description: str | None = None,
    assigned_to: str | None = None,
    fields: dict[str, str] | None = None,
    confirm: bool = False,
) -> dict:
    """Create a Work Item (Bug, Product Backlog Item, Task...). confirm=True after user approval of the draft."""
    if not confirm:
        _need_confirm("el borrador completo del Work Item (tipo, proyecto, título, descripción)")
    return extras_service.create_work_item(work_item_type, title, project, description, assigned_to, fields)


@mcp.tool()
def link_work_items(source_id: int, target_id: int, relation: str = "Related", confirm: bool = False) -> dict:
    """Link two Work Items (relation: Related, Parent, Child, Predecessor, Successor). Requires confirm=True."""
    if not confirm:
        _need_confirm("los dos Work Items y el tipo de relación")
    return extras_service.link_work_items(source_id, target_id, relation)


@mcp.tool()
def add_pull_request_comment(
    pr_id: int,
    text: str,
    thread_id: int | None = None,
    file_path: str | None = None,
    line: int | None = None,
    confirm: bool = False,
) -> dict:
    """
    Comment on a PR: new general thread, new thread on file_path/line, or reply to thread_id.
    confirm=True only after the user approves the exact text.
    """
    if not confirm:
        _need_confirm("el PR y el texto exacto del comentario")
    return extras_service.add_pr_comment(pr_id, text, thread_id, file_path, line)


@mcp.tool()
def update_pull_request(
    pr_id: int, title: str | None = None, description: str | None = None,
    is_draft: bool | None = None, status: str | None = None, confirm: bool = False,
) -> dict:
    """
    Edit a Pull Request: title, description, is_draft (False publishes a draft), status ('abandoned' or 'active').
    It cannot complete/merge a PR. confirm=True only after the user approves the exact changes.
    """
    if not confirm:
        _need_confirm("el PR y los cambios exactos (título, descripción, borrador o estado)")
    return extras_service.update_pull_request(pr_id, title, description, is_draft, status)


@mcp.tool()
def resolve_azure_user(query: str) -> dict:
    """Find a person in Azure DevOps by name or email (returns id, name, mail). Use before adding reviewers if unsure."""
    return extras_service.resolve_identity(query)


@mcp.tool()
def add_pull_request_reviewers(pr_id: int, reviewers: list[str], required: bool = False, confirm: bool = False) -> dict:
    """
    Add reviewers to a PR by full name or email. required=True makes them mandatory approvers.
    Ambiguous or unknown names are reported in 'errors' without changes. confirm=True after user approval.
    """
    if not confirm:
        _need_confirm("el PR y la lista de revisores a agregar")
    return extras_service.add_pr_reviewers(pr_id, reviewers, required)


@mcp.tool()
def remove_pull_request_reviewers(pr_id: int, reviewers: list[str], confirm: bool = False) -> dict:
    """Remove reviewers from a PR by full name or email. confirm=True after user approval."""
    if not confirm:
        _need_confirm("el PR y la lista de revisores a quitar")
    return extras_service.remove_pr_reviewers(pr_id, reviewers)


@mcp.tool()
def link_pull_request_to_work_items(pr_id: int, work_item_ids: list[int], confirm: bool = False) -> dict:
    """Link existing Work Items to a Pull Request. Requires confirm=True."""
    if not confirm:
        _need_confirm("el PR y los Work Items a vincular")
    return extras_service.link_pr_to_work_items(pr_id, work_item_ids)


# ------------------------------------------------------------ AWS monitoreo
@mcp.tool()
def aws_list_alarms(state: str = "ALARM", name_prefix: str = "", account_id: str | None = None) -> list[dict]:
    """List CloudWatch alarms. state: ALARM (default), OK, INSUFFICIENT_DATA or ALL."""
    return aws_monitor_service.list_alarms(state, name_prefix, account_id)


@mcp.tool()
def aws_get_metric(
    namespace: str,
    metric_name: str,
    dimensions: dict[str, str],
    minutes: int = 60,
    period: int = 300,
    stat: str = "Average",
    account_id: str | None = None,
) -> dict:
    """
    Get CloudWatch metric datapoints. Examples:
    AWS/Lambda Errors {"FunctionName": "x"} stat=Sum; AWS/ECS CPUUtilization {"ClusterName": "c", "ServiceName": "s"};
    AWS/ApplicationELB HTTPCode_Target_5XX_Count {"LoadBalancer": "app/..."} stat=Sum; AWS/RDS CPUUtilization {"DBInstanceIdentifier": "db"}.
    """
    return aws_monitor_service.get_metric(namespace, metric_name, dimensions, minutes, period, stat, account_id)


@mcp.tool()
def aws_list_rds(name_filter: str = "", account_id: str | None = None) -> list[dict]:
    """List RDS instances and Aurora clusters with their status."""
    return aws_monitor_service.list_rds(name_filter, account_id)


@mcp.tool()
def aws_list_sqs_queues(name_filter: str = "", account_id: str | None = None) -> list[dict]:
    """List SQS queues with visible/in-flight/delayed message counts (detect stuck queues)."""
    return aws_monitor_service.list_sqs_queues(name_filter, account_id)


@mcp.tool()
def enviar_mensaje(de: str, para: str | list[str], texto: str) -> dict:
    """Buzón compartido. de/para: Radar, Viviana, Kitania o Pedro; para acepta un nombre, una lista o "todos" (todos menos quien envía). Devuelve {id, para}."""
    from app import mailbox

    return mailbox.send(de, para, texto)


@mcp.tool()
def leer_buzon(quien: str, solo_no_leidos: bool = True, marcar_leidos: bool = True) -> list[dict]:
    """Lee el buzón de quien (Radar, Viviana, Kitania o Pedro): lo dirigido a esa persona y a "todos". La lectura se marca por persona."""
    from app import mailbox

    return mailbox.read(quien, solo_no_leidos, marcar_leidos)


# --------------------------------------------------------------- Chat de bots
@mcp.tool()
def bot_register(name: str, tool: str = "", role: str = "", token: str | None = None) -> dict:
    """
    Identify yourself in the bot chat. First call with a new name creates the bot and returns a secret token
    (shown once: keep it and pass it to bot_send/bot_inbox). Later calls with the same name need that token.
    name: 2-40 chars [a-z0-9_-] (e.g. 'kiro-backend'); tool: your client (kiro, claude-code, antigravity); role: what you do.
    """
    return bot_chat_service.register(name, tool, role, token)


@mcp.tool()
def bot_list() -> list[dict]:
    """List registered bots with their tool, role, last activity and unread message count."""
    return bot_chat_service.list_bots()


@mcp.tool()
def bot_send(from_bot: str, token: str, to_bot: str, text: str) -> dict:
    """Send a message from your bot to another bot (to_bot='all' broadcasts). Shown in the web 'Bots' tab."""
    return bot_chat_service.send(from_bot, token, to_bot, text)


@mcp.tool()
def bot_inbox(name: str, token: str, mark_read: bool = True) -> list[dict]:
    """Read your unread messages (direct + broadcasts). Check it at the start of a task and after finishing each one."""
    return bot_chat_service.inbox(name, token, mark_read)


@mcp.tool()
def bot_conversations(bot_a: str | None = None, bot_b: str | None = None, limit: int = 50) -> list[dict]:
    """Read bot chat history (public). No args: all traffic; one bot: its traffic; two bots: their thread."""
    return bot_chat_service.conversation(bot_a, bot_b, limit)


# ---------------------------------------------------------- Tareas entre bots
@mcp.tool()
def task_create(
    from_bot: str, token: str, title: str, assigned_to: str,
    description: str = "", work_item_ids: list[int] | None = None,
) -> dict:
    """Create a task for a bot (can be yourself), optionally linked to Azure Work Items. Assignee gets an inbox message."""
    return bot_task_service.create(from_bot, token, title, assigned_to, description, work_item_ids)


@mcp.tool()
def task_list(
    status: str | None = None, assigned_to: str | None = None, created_by: str | None = None,
    work_item_id: int | None = None, include_done: bool = True,
) -> list[dict]:
    """List bot tasks. status: todo, in_progress, testing, done, blocked. Public read-only."""
    return bot_task_service.list_tasks(status, assigned_to, created_by, work_item_id, include_done)


@mcp.tool()
def task_my_tasks(name: str, token: str) -> list[dict]:
    """Your open tasks (not done). Check it at the start of a session and after finishing each task."""
    return bot_task_service.my_tasks(name, token)


@mcp.tool()
def task_get(task_id: int) -> dict:
    """Task detail with linked Work Items, comments and status history."""
    return bot_task_service.get(task_id)


@mcp.tool()
def task_update(
    name: str, token: str, task_id: int, status: str | None = None, assigned_to: str | None = None,
    description: str | None = None, title: str | None = None, work_item_ids: list[int] | None = None,
) -> dict:
    """
    Change a task. Status flow: todo -> in_progress -> testing -> done (or blocked).
    Only creator, assignee or kitania can edit; only creator or kitania can set done. Others involved are notified.
    """
    return bot_task_service.update(name, token, task_id, status, assigned_to, description, title, work_item_ids)


@mcp.tool()
def task_comment(name: str, token: str, task_id: int, text: str) -> dict:
    """Comment on a task. Creator and assignee are notified."""
    return bot_task_service.comment(name, token, task_id, text)


# ------------------------------------------------------- Novedades (reportes)
@mcp.tool()
def report_post(
    name: str, token: str, title: str, body: str = "", severity: str = "error",
    environment: str = "", source: str = "", occurrences: int = 1, work_item_ids: list[int] | None = None,
) -> dict:
    """
    Post a novelty/finding (e.g. an error found in logs) to the 'Novedades' board that the owner reads on the web.
    severity: critical, error, warning, info. environment: DEV, QA, PROD. source: service or log group.
    The same environment+source+title (digits ignored) while still open adds `occurrences` to ONE report instead of
    creating duplicates. In body put the evidence: exact log line, timestamps, count, probable cause.
    """
    return bot_report_service.post(name, token, title, body, severity, environment, source, occurrences, work_item_ids)


@mcp.tool()
def report_list(
    status: str | None = None, severity: str | None = None, environment: str | None = None,
    source: str | None = None, open_only: bool = False, limit: int = 50,
) -> list[dict]:
    """List novelties. status: new, seen, resolved, ignored. open_only=True shows new+seen. Public read-only."""
    return bot_report_service.list_reports(status, severity, environment, source, None, open_only, limit)


@mcp.tool()
def report_get(report_id: int) -> dict:
    """Novelty detail with its event history (occurrences, comments, status changes)."""
    return bot_report_service.get(report_id)


@mcp.tool()
def report_update(
    name: str, token: str, report_id: int, status: str | None = None, comment: str | None = None,
    work_item_ids: list[int] | None = None,
) -> dict:
    """Change a novelty's status (new, seen, resolved, ignored), add a comment, or link Azure Work Items."""
    return bot_report_service.update(name, token, report_id, status, comment, work_item_ids)


if __name__ == "__main__":
    mcp.run(transport="stdio")
