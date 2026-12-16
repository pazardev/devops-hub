"""FastAPI application for DevOps Hub (REST API + React SPA + MCP HTTP)."""

from contextlib import asynccontextmanager
import json
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Request
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from app.config import APP_VERSION, DEFAULT_PROJECTS, STATIC_DIR
from app.mcp_server import mcp
from app.models import (
    AccountCreateRequest,
    AccountInfo,
    AuthProfile,
    AwsAccountCreateRequest,
    AwsAccountInfo,
    AwsCloudFrontInfo,
    AwsCodePipelineInfo,
    AwsEcsServiceInfo,
    AwsLambdaInfo,
    AwsLogEventInfo,
    AwsLogGroupInfo,
    AwsRegionUpdateRequest,
    AwsSsoPollResponse,
    AwsSsoSelectRequest,
    AwsSsoStartRequest,
    AwsSsoStartResponse,
    AwsStatusResponse,
    CreatedPRResult,
    CreatePRsRequest,
    DiscoverPRRequest,
    DiscoverPRResponse,
    NotificationsInbox,
    OnboardingTourSettings,
    OnboardingTourUpdateRequest,
    PRMode,
    PRReviewsResponse,
    PRVoteRequest,
    PRVoteResponse,
    PipelineNotificationSettings,
    PipelineRunDetailResponse,
    PipelineRunsResponse,
    RefreshSettings,
    RelatedItem,
    RepoInfo,
    ResolveRelationsRequest,
    ReviewNotificationSettings,
    TeamsSendRequest,
    TeamsSendResponse,
    TeamsTargetInfo,
    TeamsWebhookConfig,
    TeamsWebhookSaveRequest,
    UpdateStateRequest,
    WorkItemDetail,
    WorkItemSummary,
    WorkItemsResponse,
)
from app.services import accounts_service, aws_service, conflict_service, boards_service, bot_chat_service, bot_report_service, bot_task_service, cache_db, db_backup, pr_service, teams_service
from app.services.aws_service import AwsServiceError
from app.services.az_cli import AzCliError

mcp_http_app = mcp.streamable_http_app()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db_backup.start()
    async with mcp.session_manager.run():
        yield
    try:
        db_backup.backup_now(force=True)
    except Exception:  # noqa: BLE001 - never block shutdown
        pass


app = FastAPI(
    title="DevOps Hub",
    version=APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "version": APP_VERSION}


@app.get("/api/auth/profile", response_model=AuthProfile)
def get_auth_profile(refresh: bool = Query(default=False)) -> AuthProfile:
    return pr_service.get_auth_profile(refresh=refresh)


@app.get("/api/accounts", response_model=list[AccountInfo])
def get_accounts() -> list[AccountInfo]:
    return accounts_service.list_accounts()


@app.post("/api/accounts", response_model=AccountInfo)
def add_account(body: AccountCreateRequest) -> AccountInfo:
    try:
        acc = accounts_service.add_account(body)
        if body.activate:
            pr_service.clear_identity_cache()
            cache_db.invalidate_cache_prefix("pr_reviews:")
        return acc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/accounts/{account_id}/activate", response_model=AuthProfile)
def activate_account(account_id: str) -> AuthProfile:
    try:
        accounts_service.activate_account(account_id)
        pr_service.clear_identity_cache()
        cache_db.invalidate_cache_prefix("pr_reviews:")
        return pr_service.get_auth_profile(refresh=True)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/accounts/{account_id}")
def delete_account(account_id: str) -> dict:
    try:
        accounts_service.delete_account(account_id)
        pr_service.clear_identity_cache()
        cache_db.invalidate_cache_prefix("pr_reviews:")
        return {"deleted": True, "id": account_id}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/settings/teams-webhooks", response_model=list[TeamsWebhookConfig])
def get_teams_webhooks() -> list[TeamsWebhookConfig]:
    return teams_service.list_webhook_configs()


@app.put("/api/settings/teams-webhooks", response_model=TeamsWebhookConfig)
def save_teams_webhook(body: TeamsWebhookSaveRequest) -> TeamsWebhookConfig:
    try:
        cfg = teams_service.save_webhook(
            body.target,
            body.url,
            label=body.label,
            role=body.role,
            is_default=body.is_default,
        )
        pr_service.clear_identity_cache()
        return cfg
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/settings/teams-webhooks/{target}")
def delete_teams_webhook(target: str) -> dict:
    teams_service.delete_webhook(target)
    pr_service.clear_identity_cache()
    return {"deleted": True, "target": target}


ONBOARDING_SETTING_KEY = "onboarding_tour"


@app.get("/api/settings/onboarding", response_model=OnboardingTourSettings)
def get_onboarding_settings() -> OnboardingTourSettings:
    saved = cache_db.get_setting(ONBOARDING_SETTING_KEY)
    if saved is not None:
        data, updated_at = saved
        return OnboardingTourSettings(**data, updated_at=updated_at)
    return OnboardingTourSettings()


@app.put("/api/settings/onboarding", response_model=OnboardingTourSettings)
def update_onboarding_settings(body: OnboardingTourUpdateRequest) -> OnboardingTourSettings:
    payload = {"seen": body.seen, "status": body.status}
    updated_at = cache_db.save_setting(ONBOARDING_SETTING_KEY, payload)
    return OnboardingTourSettings(**payload, updated_at=updated_at)


INBOX_SETTING_KEY = "notifications_inbox"


@app.get("/api/settings/notifications-inbox", response_model=NotificationsInbox)
def get_notifications_inbox() -> NotificationsInbox:
    saved = cache_db.get_setting(INBOX_SETTING_KEY)
    if saved is not None:
        data, updated_at = saved
        return NotificationsInbox(**data, updated_at=updated_at)
    return NotificationsInbox()


@app.put("/api/settings/notifications-inbox", response_model=NotificationsInbox)
def save_notifications_inbox(body: NotificationsInbox) -> NotificationsInbox:
    payload = {
        "unread_pr_alerts": body.unread_pr_alerts,
        "failed_pipeline_alerts": body.failed_pipeline_alerts,
        "completion_notices": body.completion_notices,
    }
    updated_at = cache_db.save_setting(INBOX_SETTING_KEY, payload)
    return NotificationsInbox(**payload, updated_at=updated_at)


@app.get("/api/backups")
def get_backups() -> list[dict]:
    return db_backup.list_backups()


@app.get("/api/backups/info")
def get_backups_info() -> dict:
    return db_backup.get_db_info()


@app.post("/api/backups")
def create_backup() -> dict:
    return db_backup.backup_now(force=True)


class RestoreBackupRequest(BaseModel):
    name: str


@app.post("/api/backups/restore")
def restore_backup(body: RestoreBackupRequest) -> dict:
    try:
        return db_backup.restore_backup(body.name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/backups/{name}")
def delete_backup(name: str) -> dict:
    try:
        return db_backup.delete_backup(name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/backups/upload-db")
async def upload_db_file(request: Request, filename: str = Query(default="devops_hub.db")) -> dict:
    data = await request.body()
    try:
        return db_backup.replace_db_bytes(data, filename=filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/backups/download")
def download_backup_or_db(name: str | None = Query(default=None)):
    if name:
        clean_name = Path(name).name
        if not clean_name or clean_name != name or not clean_name.endswith(".db"):
            raise HTTPException(status_code=400, detail="Nombre de respaldo inválido.")
        target = (db_backup.BACKUP_DIR / clean_name).resolve()
        if db_backup.BACKUP_DIR.resolve() not in target.parents or not target.is_file():
            raise HTTPException(status_code=404, detail=f"No se encontró el respaldo {clean_name}.")
        return FileResponse(path=str(target), filename=clean_name, media_type="application/octet-stream")
    if not db_backup.DB_PATH.is_file():
        raise HTTPException(status_code=404, detail="El archivo de base de datos no existe.")
    return FileResponse(
        path=str(db_backup.DB_PATH),
        filename=db_backup.DB_PATH.name,
        media_type="application/octet-stream",
    )


@app.get("/api/bots")
def get_bots() -> list[dict]:
    return bot_chat_service.list_bots()


@app.get("/api/bots/messages")
def get_bot_messages(
    a: str | None = Query(default=None),
    b: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
    after_id: int = Query(default=0, ge=0),
) -> list[dict]:
    return bot_chat_service.conversation(a, b, limit, after_id)


@app.post("/api/bots/messages")
def post_bot_message(body: dict) -> dict:
    try:
        return bot_chat_service.send_as_human(str(body.get("to", "")), str(body.get("text", "")))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/bots/{name}/ping")
def ping_bot(name: str) -> dict:
    try:
        return bot_chat_service.ping(name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/bots/reports")
def get_bot_reports(
    status: str | None = Query(default=None),
    severity: str | None = Query(default=None),
    environment: str | None = Query(default=None),
    source: str | None = Query(default=None),
    limit: int = Query(default=300, ge=1, le=500),
) -> list[dict]:
    try:
        return bot_report_service.list_reports(status, severity, environment, source, None, False, limit)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/bots/reports/{report_id}")
def get_bot_report(report_id: int) -> dict:
    try:
        return bot_report_service.get(report_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.patch("/api/bots/reports/{report_id}")
def patch_bot_report(report_id: int, body: dict) -> dict:
    try:
        return bot_report_service.update_as_human(report_id, body.get("status"), body.get("comment"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/bots/tasks")
def get_bot_tasks(
    status: str | None = Query(default=None),
    assigned_to: str | None = Query(default=None),
) -> list[dict]:
    try:
        return bot_task_service.list_tasks(status=status, assigned_to=assigned_to)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/bots/tasks/{task_id}")
def get_bot_task(task_id: int) -> dict:
    try:
        return bot_task_service.get(task_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/projects")
def get_projects(all_projects: bool = Query(default=False)) -> dict:
    try:
        projects = boards_service.list_all_projects() if all_projects else list(DEFAULT_PROJECTS)
        return {"default_projects": DEFAULT_PROJECTS, "projects": projects}
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/team/members")
def get_team_members(refresh: bool = Query(default=False)) -> dict:
    cache_key = "team_members:ALL"
    if not refresh:
        cached = cache_db.get_cached_json(cache_key)
        if cached is not None:
            members, updated_at = cached
            return {"members": members, "from_cache": True, "last_updated_at": updated_at}
    try:
        members = boards_service.list_all_team_members()
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    updated_at = cache_db.save_cached_json(cache_key, members)
    return {"members": members, "from_cache": False, "last_updated_at": updated_at}


@app.get("/api/work-items", response_model=WorkItemsResponse)
def get_work_items(
    projects: list[str] | None = Query(default=None),
    all_projects: bool = Query(default=False),
    include_blocked_relations: bool = Query(default=True),
    only_mine: bool = Query(default=True),
    refresh: bool = Query(default=False),
) -> WorkItemsResponse:
    try:
        return boards_service.list_work_items(
            projects=projects,
            all_projects=all_projects,
            include_blocked_relations=include_blocked_relations,
            only_mine=only_mine,
            refresh=refresh,
        )
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/work-items/stream")
def stream_work_items(
    projects: list[str] | None = Query(default=None),
    all_projects: bool = Query(default=False),
    include_blocked_relations: bool = Query(default=True),
    only_mine: bool = Query(default=True),
) -> StreamingResponse:
    def event_generator():
        for payload in boards_service.iter_work_items_stream(
            projects=projects,
            all_projects=all_projects,
            include_blocked_relations=include_blocked_relations,
            only_mine=only_mine,
        ):
            event_name = payload.get("event", "message")
            yield f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/work-items/{item_id}", response_model=WorkItemDetail)
def get_work_item_detail(item_id: int) -> WorkItemDetail:
    try:
        return boards_service.get_work_item_detail(item_id)
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.patch("/api/work-items/{item_id}/state", response_model=WorkItemSummary)
def patch_work_item_state(item_id: int, body: UpdateStateRequest) -> WorkItemSummary:
    try:
        return boards_service.update_work_item_state(item_id, body.state)
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


class DeleteBranchRequest(BaseModel):
    repo_path: str
    branch: str
    scope: Literal["local", "remote", "both"] = "both"
    force: bool = False


@app.get("/api/repos", response_model=list[RepoInfo])
def get_repositories() -> list[RepoInfo]:
    return pr_service.list_repositories()


@app.get("/api/repos/branches")
def get_repository_branches(
    repo_path: str = Query(...),
    fetch: bool = Query(default=True),
) -> dict:
    try:
        return pr_service.list_repo_branches(repo_path=repo_path, fetch=fetch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/repos/branches/delete")
def delete_repository_branch(body: DeleteBranchRequest) -> dict:
    try:
        res = pr_service.delete_repo_branch(
            repo_path=body.repo_path,
            branch=body.branch,
            scope=body.scope,
            force=body.force,
        )
        cache_db.invalidate_cache_prefix("pr_discover:")
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/prs/discover", response_model=DiscoverPRResponse)
def discover_pull_requests(body: DiscoverPRRequest) -> DiscoverPRResponse:
    repos_key = ",".join(sorted(body.repos)) if body.repos else "ALL"
    ver_key = (body.version or "").strip()
    cache_key = f"pr_discover:{body.mode}:{ver_key}:{repos_key}"

    if not body.refresh:
        cached = cache_db.get_cached_json(cache_key)
        if cached is not None:
            payload, updated_at = cached
            return DiscoverPRResponse(
                mode=body.mode,
                candidates=payload,
                from_cache=True,
                last_updated_at=updated_at,
            )
        if body.cache_only:
            return DiscoverPRResponse(
                mode=body.mode,
                candidates=[],
                from_cache=False,
                last_updated_at=None,
            )

    candidates = pr_service.discover_prs(
        mode=body.mode,
        version=body.version,
        repos=body.repos or None,
    )
    updated_at = cache_db.save_cached_json(
        cache_key, [c.model_dump() for c in candidates]
    )
    return DiscoverPRResponse(
        mode=body.mode,
        candidates=candidates,
        from_cache=False,
        last_updated_at=updated_at,
    )


@app.get("/api/prs/discover/stream")
def stream_discover_pull_requests(
    mode: PRMode = Query(...),
    version: str | None = Query(default=None),
    repos: list[str] | None = Query(default=None),
) -> StreamingResponse:
    repos_key = ",".join(sorted(repos)) if repos else "ALL"
    ver_key = (version or "").strip()
    cache_key = f"pr_discover:{mode}:{ver_key}:{repos_key}"

    def event_generator():
        for payload in pr_service.iter_discover_prs_stream(
            mode=mode,
            version=version,
            repos=repos or None,
        ):
            ev = payload.get("event", "message")
            if ev == "collected":
                cands = payload.get("candidates", [])
                updated_at = cache_db.save_cached_json(cache_key, cands)
                done_payload = {
                    "event": "done",
                    "total": len(cands),
                    "last_updated_at": updated_at,
                    "percent": 100,
                    "message": f"Escaneo completo ({len(cands)} repositorio(s))",
                }
                yield f"event: done\ndata: {json.dumps(done_payload, ensure_ascii=False)}\n\n"
            else:
                yield f"event: {ev}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/prs/active")
def get_active_prs(top: int = Query(default=20, ge=1, le=50)) -> list[dict]:
    return pr_service.list_active_prs(top=top)


MY_PRS_CACHE_KEY = "pr_mine"


@app.get("/api/prs/mine", response_model=PRReviewsResponse)
def get_my_prs(
    refresh: bool = Query(default=False),
    cache_only: bool = Query(default=False),
) -> PRReviewsResponse:
    if not refresh:
        cached = cache_db.get_cached_json(MY_PRS_CACHE_KEY)
        if cached is not None:
            payload, updated_at = cached
            return PRReviewsResponse(
                items=payload.get("items", []),
                my_display_name=payload.get("my_display_name"),
                from_cache=True,
                last_updated_at=updated_at,
            )
        if cache_only:
            return PRReviewsResponse(items=[], my_display_name=None, from_cache=False, last_updated_at=None)
    try:
        items, my_name = pr_service.list_my_prs()
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    payload = {"items": [it.model_dump() for it in items], "my_display_name": my_name}
    updated_at = cache_db.save_cached_json(MY_PRS_CACHE_KEY, payload)
    return PRReviewsResponse(items=items, my_display_name=my_name, from_cache=False, last_updated_at=updated_at)


@app.get("/api/prs/mine/stream")
def stream_my_prs() -> StreamingResponse:
    def event_generator():
        try:
            for payload in pr_service.iter_my_prs_stream():
                ev = payload.get("event", "message")
                if ev == "collected":
                    items = payload.get("items", [])
                    my_name = payload.get("my_display_name")
                    updated_at = cache_db.save_cached_json(
                        MY_PRS_CACHE_KEY, {"items": items, "my_display_name": my_name}
                    )
                    items_msg = {
                        "event": "items",
                        "items": items,
                        "my_display_name": my_name,
                        "percent": 90,
                        "message": f"Encontrados {len(items)} PR(s) abiertos tuyos",
                    }
                    yield f"event: items\ndata: {json.dumps(items_msg, ensure_ascii=False)}\n\n"
                    done_msg = {
                        "event": "done",
                        "total": len(items),
                        "last_updated_at": updated_at,
                        "percent": 100,
                        "message": f"Sincronización completa ({len(items)} PRs abiertos)",
                    }
                    yield f"event: done\ndata: {json.dumps(done_msg, ensure_ascii=False)}\n\n"
                else:
                    yield f"event: {ev}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
        except AzCliError as exc:
            err_payload = {"event": "error_item", "error": str(exc)}
            yield f"event: error_item\ndata: {json.dumps(err_payload, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/prs/reviews", response_model=PRReviewsResponse)
def get_review_prs(
    include_mine: bool = Query(default=False),
    refresh: bool = Query(default=False),
    cache_only: bool = Query(default=False),
) -> PRReviewsResponse:
    cache_key = f"pr_reviews:mine={include_mine}"
    if not refresh:
        cached = cache_db.get_cached_json(cache_key)
        if cached is not None:
            payload, updated_at = cached
            return PRReviewsResponse(
                items=payload.get("items", []),
                my_display_name=payload.get("my_display_name"),
                from_cache=True,
                last_updated_at=updated_at,
            )
        if cache_only:
            return PRReviewsResponse(
                items=[],
                my_display_name=None,
                from_cache=False,
                last_updated_at=None,
            )

    try:
        items, my_name = pr_service.list_review_prs(include_mine=include_mine)
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    payload = {"items": [it.model_dump() for it in items], "my_display_name": my_name}
    updated_at = cache_db.save_cached_json(cache_key, payload)
    return PRReviewsResponse(
        items=items,
        my_display_name=my_name,
        from_cache=False,
        last_updated_at=updated_at,
    )


@app.get("/api/prs/reviews/stream")
def stream_review_prs(include_mine: bool = Query(default=False)) -> StreamingResponse:
    cache_key = f"pr_reviews:mine={include_mine}"

    def event_generator():
        try:
            for payload in pr_service.iter_review_prs_stream(include_mine=include_mine):
                ev = payload.get("event", "message")
                if ev == "collected":
                    items = payload.get("items", [])
                    my_name = payload.get("my_display_name")
                    total_scanned = payload.get("total_active_scanned", len(items))
                    updated_at = cache_db.save_cached_json(
                        cache_key, {"items": items, "my_display_name": my_name}
                    )
                    items_msg = {
                        "event": "items",
                        "items": items,
                        "my_display_name": my_name,
                        "total_active_scanned": total_scanned,
                        "percent": 90,
                        "message": f"Encontrados {len(items)} PR(s) para revisar (de {total_scanned} activos)",
                    }
                    yield f"event: items\ndata: {json.dumps(items_msg, ensure_ascii=False)}\n\n"
                    done_msg = {
                        "event": "done",
                        "total": len(items),
                        "total_active_scanned": total_scanned,
                        "last_updated_at": updated_at,
                        "percent": 100,
                        "message": f"Sincronización completa ({len(items)} PRs pendientes de revisión)",
                    }
                    yield f"event: done\ndata: {json.dumps(done_msg, ensure_ascii=False)}\n\n"
                else:
                    yield f"event: {ev}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
        except AzCliError as exc:
            err_payload = {"event": "error_item", "error": str(exc)}
            yield f"event: error_item\ndata: {json.dumps(err_payload, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/prs/{pr_id}/vote", response_model=PRVoteResponse)
def vote_pull_request(pr_id: int, body: PRVoteRequest) -> PRVoteResponse:
    res = pr_service.vote_pr(pr_id=pr_id, vote=body.vote)
    if res.success and res.my_vote_code is not None:
        cache_db.update_cached_pr_vote(pr_id, res.my_vote_code)
    return res


REVIEW_NOTIF_SETTING_KEY = "review_notifications"


@app.get("/api/settings/review-notifications", response_model=ReviewNotificationSettings)
def get_review_notification_settings() -> ReviewNotificationSettings:
    saved = cache_db.get_setting(REVIEW_NOTIF_SETTING_KEY)
    if not saved:
        return ReviewNotificationSettings()
    data, updated_at = saved
    return ReviewNotificationSettings(**data, updated_at=updated_at)


@app.put("/api/settings/review-notifications", response_model=ReviewNotificationSettings)
def update_review_notification_settings(
    body: ReviewNotificationSettings,
) -> ReviewNotificationSettings:
    payload = body.model_dump(exclude={"updated_at"})
    updated_at = cache_db.save_setting(REVIEW_NOTIF_SETTING_KEY, payload)
    return ReviewNotificationSettings(**payload, updated_at=updated_at)


def _resolve_pipeline_projects(
    project: str | None,
    projects: list[str] | None,
) -> list[str]:
    if projects:
        clean = [p.strip() for p in projects if p and p.strip()]
        if clean:
            return clean
    if project and project.strip():
        return [project.strip()]
    saved = cache_db.get_setting(PIPELINE_NOTIF_SETTING_KEY)
    if saved:
        data, _ = saved
        cfg_projects = [str(p).strip() for p in (data.get("watched_projects") or []) if str(p).strip()]
        if cfg_projects:
            return cfg_projects
    return ["DevOps"]


@app.get("/api/pipelines/runs", response_model=PipelineRunsResponse)
def get_pipeline_runs(
    top: int = Query(default=20, ge=1, le=50),
    project: str | None = Query(default=None),
    projects: list[str] | None = Query(default=None),
    refresh: bool = Query(default=False),
) -> PipelineRunsResponse:
    target_projects = _resolve_pipeline_projects(project, projects)
    proj_label = ", ".join(target_projects)
    cache_key = f"pipeline_runs:{'|'.join(sorted(target_projects))}:{top}"
    if not refresh:
        cached = cache_db.get_cached_json(cache_key)
        if cached is not None:
            items, updated_at = cached
            return PipelineRunsResponse(
                project=proj_label,
                items=items,
                from_cache=True,
                last_updated_at=updated_at,
            )
    try:
        items = pr_service.list_pipeline_runs_multi(projects=target_projects, top=top)
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    updated_at = cache_db.save_cached_json(cache_key, [it.model_dump() for it in items])
    return PipelineRunsResponse(
        project=proj_label,
        items=items,
        from_cache=False,
        last_updated_at=updated_at,
    )


@app.get("/api/pipelines/definitions")
def get_pipeline_definitions(
    project: str | None = Query(default=None),
    projects: list[str] | None = Query(default=None),
    refresh: bool = Query(default=False),
) -> dict:
    target_projects = _resolve_pipeline_projects(project, projects)
    cache_key = f"pipeline_defs:{'|'.join(sorted(target_projects))}"
    if not refresh:
        cached = cache_db.get_cached_json(cache_key)
        if cached is not None:
            names, updated_at = cached
            return {"pipelines": names, "from_cache": True, "last_updated_at": updated_at}
    try:
        names = pr_service.list_pipeline_definitions_multi(projects=target_projects)
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    updated_at = cache_db.save_cached_json(cache_key, names)
    return {"pipelines": names, "from_cache": False, "last_updated_at": updated_at}


@app.get("/api/pipelines/runs/{run_id}", response_model=PipelineRunDetailResponse)
def get_pipeline_run_detail(
    run_id: int,
    project: str = Query(default="DevOps"),
) -> PipelineRunDetailResponse:
    try:
        return pr_service.get_pipeline_run_detail(run_id=run_id, project=project)
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/pipelines/runs/{run_id}/logs/{log_id}")
def get_pipeline_run_log(
    run_id: int,
    log_id: int,
    project: str = Query(default="DevOps"),
    tail: int = Query(default=500, ge=50, le=5000),
) -> dict:
    try:
        return pr_service.get_pipeline_run_log(
            run_id=run_id, log_id=log_id, project=project, tail=tail
        )
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


PIPELINE_NOTIF_SETTING_KEY = "pipeline_notifications"


@app.get("/api/settings/pipeline-notifications", response_model=PipelineNotificationSettings)
def get_pipeline_notification_settings() -> PipelineNotificationSettings:
    saved = cache_db.get_setting(PIPELINE_NOTIF_SETTING_KEY)
    if not saved:
        return PipelineNotificationSettings()
    data, updated_at = saved
    return PipelineNotificationSettings(**data, updated_at=updated_at)


@app.put("/api/settings/pipeline-notifications", response_model=PipelineNotificationSettings)
def update_pipeline_notification_settings(
    body: PipelineNotificationSettings,
) -> PipelineNotificationSettings:
    payload = body.model_dump(exclude={"updated_at"})
    updated_at = cache_db.save_setting(PIPELINE_NOTIF_SETTING_KEY, payload)
    return PipelineNotificationSettings(**payload, updated_at=updated_at)


REFRESH_SETTING_KEY = "refresh_settings"


@app.get("/api/settings/refresh", response_model=RefreshSettings)
def get_refresh_settings() -> RefreshSettings:
    saved = cache_db.get_setting(REFRESH_SETTING_KEY)
    if not saved:
        return RefreshSettings()
    data, updated_at = saved
    return RefreshSettings(**data, updated_at=updated_at)


@app.put("/api/settings/refresh", response_model=RefreshSettings)
def update_refresh_settings(body: RefreshSettings) -> RefreshSettings:
    payload = body.model_dump(exclude={"updated_at"})
    updated_at = cache_db.save_setting(REFRESH_SETTING_KEY, payload)
    return RefreshSettings(**payload, updated_at=updated_at)


@app.post("/api/prs/create", response_model=list[CreatedPRResult])
def create_pull_requests(body: CreatePRsRequest) -> list[CreatedPRResult]:
    if not body.items:
        raise HTTPException(status_code=400, detail="Debes seleccionar al menos un repositorio.")
    results = pr_service.create_prs(body.items)
    cache_db.invalidate_cache_prefix("pr_discover:")
    return results


@app.post("/api/prs/create/stream")
def stream_create_pull_requests(body: CreatePRsRequest) -> StreamingResponse:
    if not body.items:
        raise HTTPException(status_code=400, detail="Debes seleccionar al menos un repositorio.")

    def event_generator():
        try:
            for payload in pr_service.iter_create_prs_stream(body.items):
                ev = payload.get("event", "message")
                if ev == "collected":
                    results = payload.get("results", [])
                    ok = sum(1 for r in results if r.get("success"))
                    done_payload = {
                        "event": "done",
                        "results": results,
                        "percent": 100,
                        "message": f"{ok} de {len(results)} PR(s) creados",
                    }
                    yield f"event: done\ndata: {json.dumps(done_payload, ensure_ascii=False)}\n\n"
                else:
                    yield f"event: {ev}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
        finally:
            cache_db.invalidate_cache_prefix("pr_discover:")

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


class ConflictResolveBody(BaseModel):
    path: str
    strategy: Literal["ours", "theirs", "manual", "delete"]
    content: str | None = None


class ConflictCompleteBody(BaseModel):
    title: str | None = None


def _conflict_call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except conflict_service.ConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.post("/api/prs/{pr_id}/conflicts/prepare")
def prepare_pr_conflicts(pr_id: int) -> dict:
    return _conflict_call(conflict_service.prepare, pr_id)


@app.get("/api/conflicts/{session_id}")
def get_conflict_session(session_id: str) -> dict:
    return _conflict_call(conflict_service.get_session, session_id)


@app.get("/api/conflicts/{session_id}/file")
def get_conflict_file(session_id: str, path: str = Query(...)) -> dict:
    return _conflict_call(conflict_service.get_file, session_id, path)


@app.post("/api/conflicts/{session_id}/resolve")
def resolve_conflict_file(session_id: str, body: ConflictResolveBody) -> dict:
    return _conflict_call(conflict_service.resolve_file, session_id, body.path, body.strategy, body.content)


@app.post("/api/conflicts/{session_id}/complete")
def complete_conflict_session(session_id: str, body: ConflictCompleteBody) -> dict:
    result = _conflict_call(conflict_service.complete, session_id, body.title)
    cache_db.invalidate_cache_prefix("pr_discover:")
    return result


@app.delete("/api/conflicts/{session_id}")
def abort_conflict_session(session_id: str) -> dict:
    return _conflict_call(conflict_service.abort, session_id)


@app.post("/api/work-items/resolve-relations", response_model=dict[int, list[RelatedItem]])
def resolve_work_items_relations(body: ResolveRelationsRequest) -> dict[int, list[RelatedItem]]:
    try:
        return boards_service.resolve_items_relations(body.items)
    except AzCliError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/teams/targets", response_model=list[TeamsTargetInfo])
def get_teams_targets() -> list[TeamsTargetInfo]:
    return teams_service.list_targets()


@app.post("/api/teams/send", response_model=TeamsSendResponse)
def post_teams_message(body: TeamsSendRequest) -> TeamsSendResponse:
    return teams_service.send_message(target=body.target, message=body.message, raw=body.raw)


# ==========================================
# AWS Integration (Accounts, Deployments & CloudWatch Logs)
# ==========================================
@app.get("/api/aws/accounts", response_model=list[AwsAccountInfo])
def get_aws_accounts() -> list[AwsAccountInfo]:
    return aws_service.list_accounts()


@app.post("/api/aws/accounts", response_model=AwsAccountInfo)
def add_aws_account(body: AwsAccountCreateRequest) -> AwsAccountInfo:
    try:
        return aws_service.add_account(body)
    except AwsServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/aws/accounts/{account_id}/activate", response_model=AwsStatusResponse)
def activate_aws_account(account_id: str) -> AwsStatusResponse:
    try:
        return aws_service.activate_account(account_id)
    except AwsServiceError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/aws/accounts/{account_id}")
def delete_aws_account(account_id: str) -> dict:
    try:
        aws_service.delete_account(account_id)
        return {"deleted": True, "id": account_id}
    except AwsServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.patch("/api/aws/accounts/{account_id}/region", response_model=AwsStatusResponse)
def update_aws_account_region(account_id: str, body: AwsRegionUpdateRequest) -> AwsStatusResponse:
    try:
        return aws_service.update_account_region(account_id, body.region)
    except AwsServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/aws/sso/start", response_model=AwsSsoStartResponse)
def start_aws_sso(body: AwsSsoStartRequest) -> AwsSsoStartResponse:
    try:
        return aws_service.start_sso_device_auth(body.start_url, body.sso_region)
    except AwsServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/aws/sso/poll", response_model=AwsSsoPollResponse)
def poll_aws_sso(session_id: str = Query(...)) -> AwsSsoPollResponse:
    return aws_service.poll_sso_token_and_accounts(session_id)


@app.post("/api/aws/sso/select", response_model=AwsAccountInfo)
def select_aws_sso_role(body: AwsSsoSelectRequest) -> AwsAccountInfo:
    try:
        return aws_service.activate_sso_role(body)
    except AwsServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/aws/status", response_model=AwsStatusResponse)
def get_aws_status() -> AwsStatusResponse:
    return aws_service.get_status()


@app.get("/api/aws/ecs", response_model=list[AwsEcsServiceInfo])
def get_aws_ecs(filter: str = Query(default="")) -> list[AwsEcsServiceInfo]:
    try:
        return aws_service.list_ecs_deployments(name_filter=filter)
    except AwsServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/aws/lambdas", response_model=list[AwsLambdaInfo])
def get_aws_lambdas(filter: str = Query(default="")) -> list[AwsLambdaInfo]:
    try:
        return aws_service.list_lambdas(name_filter=filter)
    except AwsServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/aws/pipelines", response_model=list[AwsCodePipelineInfo])
def get_aws_pipelines(filter: str = Query(default="")) -> list[AwsCodePipelineInfo]:
    try:
        return aws_service.list_codepipelines(name_filter=filter)
    except AwsServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/aws/cloudfront", response_model=list[AwsCloudFrontInfo])
def get_aws_cloudfront() -> list[AwsCloudFrontInfo]:
    try:
        return aws_service.list_cloudfront_distributions()
    except AwsServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/aws/logs/groups", response_model=list[AwsLogGroupInfo])
def get_aws_log_groups(
    prefix: str = Query(default=""),
    limit: int = Query(default=100, ge=1, le=500),
) -> list[AwsLogGroupInfo]:
    try:
        return aws_service.list_log_groups(prefix=prefix, limit=limit)
    except AwsServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/aws/logs/events", response_model=list[AwsLogEventInfo])
def get_aws_log_events(
    log_group: str = Query(...),
    filter_pattern: str = Query(default=""),
    minutes: int = Query(default=60, ge=1, le=10080),
    limit: int = Query(default=100, ge=1, le=500),
) -> list[AwsLogEventInfo]:
    try:
        return aws_service.query_logs(
            log_group=log_group,
            filter_pattern=filter_pattern,
            minutes=minutes,
            limit=limit,
        )
    except AwsServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# Register MCP Streamable HTTP route (/mcp) BEFORE the SPA catch-all route
app.router.routes.extend(mcp_http_app.routes)


# Serve React SPA build if present
if STATIC_DIR.is_dir():
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        target = (STATIC_DIR / full_path).resolve()
        if full_path and target.is_file() and STATIC_DIR in target.parents:
            return FileResponse(target)
        return FileResponse(STATIC_DIR / "index.html")
