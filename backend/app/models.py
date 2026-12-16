"""Pydantic models for DevOps Hub API and MCP."""

from typing import Literal
from pydantic import BaseModel, Field


class RelatedItem(BaseModel):
    relation_type: str
    id: int
    work_item_type: str
    state: str
    title: str
    url: str


class WorkItemSummary(BaseModel):
    id: int
    project: str
    work_item_type: str
    state: str
    title: str
    assigned_to: str | None = None
    priority: int | None = None
    tags: str | None = None
    iteration_path: str | None = None
    area_path: str | None = None
    changed_date: str | None = None
    url: str
    related_items: list[RelatedItem] = Field(default_factory=list)


class WorkItemDetail(WorkItemSummary):
    description: str | None = None
    acceptance_criteria: str | None = None
    repro_steps: str | None = None


class WorkItemsResponse(BaseModel):
    projects_queried: list[str]
    items: list[WorkItemSummary]
    errors: list[str] = Field(default_factory=list)
    from_cache: bool = False
    last_updated_at: str | None = None


class UpdateStateRequest(BaseModel):
    state: Literal["New", "In Progress", "Ready", "QA"]


class RepoInfo(BaseModel):
    path: str
    name: str
    current_branch: str
    dirty_count: int


PRMode = Literal["feature", "qa", "prod", "sync-main", "sync-release"]


class DiscoverPRRequest(BaseModel):
    mode: PRMode
    version: str | None = None
    repos: list[str] = Field(default_factory=list)
    refresh: bool = False
    cache_only: bool = False


class ActivePRInfo(BaseModel):
    id: int
    title: str
    status: str
    url: str


class PRCandidate(BaseModel):
    repo_path: str
    repo_name: str
    source_branch: str
    target_branch: str
    commits_ahead: int | None = None
    dirty_count: int = 0
    needs_push: bool = False
    is_temporary_branch: bool = False
    status_note: str
    eligible: bool
    active_pr: ActivePRInfo | None = None
    commits: list[str] = Field(default_factory=list)
    detected_work_items: list[int] = Field(default_factory=list)


class DiscoverPRResponse(BaseModel):
    mode: PRMode
    candidates: list[PRCandidate]
    from_cache: bool = False
    last_updated_at: str | None = None


class PRCreateItem(BaseModel):
    repo_path: str
    repo_name: str
    source_branch: str
    target_branch: str
    title: str
    description: str = ""
    work_item_ids: list[int] = Field(default_factory=list)
    needs_push: bool = False


class CreatePRsRequest(BaseModel):
    items: list[PRCreateItem]


class CreatedPRResult(BaseModel):
    repo_name: str
    source_branch: str
    target_branch: str
    success: bool
    pull_request_id: int | None = None
    url: str | None = None
    status: str | None = None
    error: str | None = None


class ResolveRelationsItem(BaseModel):
    id: int
    project: str


class ResolveRelationsRequest(BaseModel):
    items: list[ResolveRelationsItem]


TeamsChatRole = Literal["dev", "qa", "custom"]


class TeamsTargetInfo(BaseModel):
    target: str
    label: str = ""
    role: TeamsChatRole = "custom"
    configured: bool
    is_default: bool = False
    env_var: str = ""


class TeamsSendRequest(BaseModel):
    target: str
    message: str
    raw: bool = False


class TeamsSendResponse(BaseModel):
    success: bool
    target: str
    status_code: int | None = None
    error: str | None = None


class PRReviewerInfo(BaseModel):
    display_name: str
    vote: int
    is_required: bool = False


class PRReviewItem(BaseModel):
    id: int
    repo_name: str
    source_branch: str
    target_branch: str
    title: str
    created_by: str
    created_by_id: str | None = None
    creation_date: str | None = None
    is_draft: bool = False
    merge_status: str | None = None
    my_vote: int = 0
    reviewers: list[PRReviewerInfo] = Field(default_factory=list)
    url: str


class PRReviewsResponse(BaseModel):
    items: list[PRReviewItem]
    my_display_name: str | None = None
    from_cache: bool = False
    last_updated_at: str | None = None


PRVoteValue = Literal["approve", "approve-with-suggestions", "reset", "wait-for-author", "reject"]


class PRVoteRequest(BaseModel):
    vote: PRVoteValue = "approve"


class PRVoteResponse(BaseModel):
    success: bool
    pr_id: int
    vote: PRVoteValue
    my_vote_code: int | None = None
    error: str | None = None


class ReviewNotificationSettings(BaseModel):
    enabled: bool = True
    notify_mode: Literal["all", "selected"] = "selected"
    watched_creators: list[str] = Field(default_factory=list)
    browser_notifications: bool = True
    sound_enabled: bool = False
    auto_approve_enabled: bool = False
    updated_at: str | None = None


class AuthProfile(BaseModel):
    authenticated: bool = False
    display_name: str = ""
    unique_name: str = ""
    id: str = ""
    organization: str = ""
    pat_configured: bool = False
    pat_masked: str = ""
    teams_webhooks_configured: list[str] = Field(default_factory=list)
    error: str | None = None


class AccountInfo(BaseModel):
    id: str
    label: str
    organization: str
    pat_masked: str = ""
    pat_configured: bool = False
    display_name: str = ""
    unique_name: str = ""
    is_env: bool = False
    is_active: bool = False


class AccountCreateRequest(BaseModel):
    label: str = ""
    pat: str
    organization: str | None = None
    activate: bool = True


class TeamsWebhookConfig(BaseModel):
    target: str
    label: str = ""
    role: TeamsChatRole = "custom"
    configured: bool
    is_default: bool = False
    source: str = "sqlite"
    masked_url: str = ""
    env_var: str = ""


class TeamsWebhookSaveRequest(BaseModel):
    target: str
    url: str
    label: str = ""
    role: TeamsChatRole = "custom"
    is_default: bool = False


class AwsAccountInfo(BaseModel):
    id: str
    label: str
    environment: str = "DEV"
    region: str = "us-east-1"
    auth_type: Literal["keys", "profile", "env"] = "keys"
    profile_name: str = ""
    access_key_masked: str = ""
    account_id: str = ""
    arn: str = ""
    is_active: bool = False


class AwsAccountCreateRequest(BaseModel):
    label: str
    environment: str = "DEV"
    region: str = "us-east-1"
    auth_type: Literal["keys", "profile"] = "keys"
    profile_name: str = ""
    access_key_id: str = ""
    secret_access_key: str = ""
    session_token: str = ""
    activate: bool = True


class AwsStatusResponse(BaseModel):
    connected: bool = False
    label: str = ""
    environment: str = ""
    region: str = "us-east-1"
    account_id: str = ""
    arn: str = ""
    user_id: str = ""
    error: str | None = None


class AwsEcsServiceInfo(BaseModel):
    cluster: str
    service_name: str
    status: str
    desired_count: int = 0
    running_count: int = 0
    pending_count: int = 0
    task_definition: str = ""
    images: list[str] = Field(default_factory=list)
    rollout_state: str | None = None
    created_at: str | None = None


class AwsLambdaInfo(BaseModel):
    function_name: str
    runtime: str = ""
    state: str = ""
    last_modified: str = ""
    memory_size: int = 0
    timeout: int = 0
    log_group: str = ""
    description: str = ""


class AwsCodePipelineStage(BaseModel):
    name: str
    status: str


class AwsCodePipelineInfo(BaseModel):
    name: str
    version: int = 1
    updated: str | None = None
    stages: list[AwsCodePipelineStage] = Field(default_factory=list)


class AwsCloudFrontInfo(BaseModel):
    id: str
    domain_name: str
    aliases: list[str] = Field(default_factory=list)
    status: str = ""
    enabled: bool = True
    origins: list[str] = Field(default_factory=list)
    last_modified: str | None = None


class AwsLogGroupInfo(BaseModel):
    name: str
    stored_bytes: int = 0
    retention_days: int | None = None


class AwsLogEventInfo(BaseModel):
    timestamp: str
    log_stream: str
    message: str


class AwsSsoStartRequest(BaseModel):
    start_url: str
    sso_region: str = "us-east-1"


class AwsSsoStartResponse(BaseModel):
    session_id: str
    user_code: str
    verification_uri: str
    verification_uri_complete: str
    expires_in: int = 600
    interval: int = 5


class AwsSsoRoleOption(BaseModel):
    account_id: str
    account_name: str
    email_address: str = ""
    role_name: str


class AwsSsoPollResponse(BaseModel):
    authorized: bool = False
    pending: bool = True
    accounts: list[AwsSsoRoleOption] = Field(default_factory=list)
    error: str | None = None


class AwsSsoSelectRequest(BaseModel):
    session_id: str
    account_id: str
    account_name: str = ""
    role_name: str
    region: str = "us-east-1"
    environment: str = "DEV"
    label: str = ""
    activate: bool = True


class AwsRegionUpdateRequest(BaseModel):
    region: str


class OnboardingTourSettings(BaseModel):
    seen: bool = False
    status: Literal["pending", "completed", "skipped"] = "pending"
    updated_at: str | None = None


class OnboardingTourUpdateRequest(BaseModel):
    seen: bool = True
    status: Literal["pending", "completed", "skipped"] = "completed"


class NotificationsInbox(BaseModel):
    unread_pr_alerts: list[dict] = Field(default_factory=list)
    failed_pipeline_alerts: list[dict] = Field(default_factory=list)
    completion_notices: list[dict] = Field(default_factory=list)
    updated_at: str | None = None


class PipelineRunInfo(BaseModel):
    id: int
    project: str = ""
    pipeline_name: str
    build_number: str | None = None
    status: str
    result: str | None = None
    source_branch: str
    requested_by: str | None = None
    queue_time: str | None = None
    finish_time: str | None = None
    url: str


class PipelineRunsResponse(BaseModel):
    project: str
    items: list[PipelineRunInfo]
    from_cache: bool = False
    last_updated_at: str | None = None


class PipelineTimelineStep(BaseModel):
    id: str
    parent_id: str | None = None
    type: str
    name: str
    state: str | None = None
    result: str | None = None
    start_time: str | None = None
    finish_time: str | None = None
    order: int = 0
    error_count: int = 0
    warning_count: int = 0
    issues: list[str] = Field(default_factory=list)
    log_id: int | None = None


class PipelineRunDetailResponse(BaseModel):
    project: str
    run: PipelineRunInfo
    definition_id: int | None = None
    definition_path: str | None = None
    reason: str | None = None
    repository_name: str | None = None
    source_version: str | None = None
    commit_message: str | None = None
    start_time: str | None = None
    queue_name: str | None = None
    steps: list[PipelineTimelineStep] = Field(default_factory=list)
    recent_runs: list[PipelineRunInfo] = Field(default_factory=list)


class PipelineNotificationSettings(BaseModel):
    enabled: bool = True
    notify_mode: Literal["all", "selected"] = "selected"
    watched_projects: list[str] = Field(default_factory=lambda: ["DevOps"])
    watched_pipelines: list[str] = Field(default_factory=list)
    browser_notifications: bool = True
    sound_enabled: bool = False
    updated_at: str | None = None


class RefreshSettings(BaseModel):
    refresh_interval_seconds: int = Field(default=30, ge=10, le=600)
    updated_at: str | None = None


class AuthProfile(BaseModel):
    authenticated: bool = False
    display_name: str = ""
    unique_name: str = ""
    id: str = ""
    organization: str = ""
    pat_configured: bool = False
    pat_masked: str = ""
    teams_webhooks_configured: list[str] = Field(default_factory=list)
    error: str | None = None


class AccountInfo(BaseModel):
    id: str
    label: str
    organization: str
    pat_masked: str = ""
    pat_configured: bool = False
    display_name: str = ""
    unique_name: str = ""
    is_env: bool = False
    is_active: bool = False


class AccountCreateRequest(BaseModel):
    label: str = ""
    pat: str
    organization: str | None = None
    activate: bool = True


class TeamsWebhookConfig(BaseModel):
    target: str
    label: str = ""
    role: TeamsChatRole = "custom"
    configured: bool
    is_default: bool = False
    source: str = "sqlite"
    masked_url: str = ""
    env_var: str = ""


class TeamsWebhookSaveRequest(BaseModel):
    target: str
    url: str
    label: str = ""
    role: TeamsChatRole = "custom"
    is_default: bool = False


class AwsAccountInfo(BaseModel):
    id: str
    label: str
    environment: str = "DEV"
    region: str = "us-east-1"
    auth_type: Literal["keys", "profile", "env"] = "keys"
    profile_name: str = ""
    access_key_masked: str = ""
    account_id: str = ""
    arn: str = ""
    is_active: bool = False


class AwsAccountCreateRequest(BaseModel):
    label: str
    environment: str = "DEV"
    region: str = "us-east-1"
    auth_type: Literal["keys", "profile"] = "keys"
    profile_name: str = ""
    access_key_id: str = ""
    secret_access_key: str = ""
    session_token: str = ""
    activate: bool = True


class AwsStatusResponse(BaseModel):
    connected: bool = False
    label: str = ""
    environment: str = ""
    region: str = "us-east-1"
    account_id: str = ""
    arn: str = ""
    user_id: str = ""
    error: str | None = None


class AwsEcsServiceInfo(BaseModel):
    cluster: str
    service_name: str
    status: str
    desired_count: int = 0
    running_count: int = 0
    pending_count: int = 0
    task_definition: str = ""
    images: list[str] = Field(default_factory=list)
    rollout_state: str | None = None
    created_at: str | None = None


class AwsLambdaInfo(BaseModel):
    function_name: str
    runtime: str = ""
    state: str = ""
    last_modified: str = ""
    memory_size: int = 0
    timeout: int = 0
    log_group: str = ""
    description: str = ""


class AwsCodePipelineStage(BaseModel):
    name: str
    status: str


class AwsCodePipelineInfo(BaseModel):
    name: str
    version: int = 1
    updated: str | None = None
    stages: list[AwsCodePipelineStage] = Field(default_factory=list)


class AwsCloudFrontInfo(BaseModel):
    id: str
    domain_name: str
    aliases: list[str] = Field(default_factory=list)
    status: str = ""
    enabled: bool = True
    origins: list[str] = Field(default_factory=list)
    last_modified: str | None = None


class AwsLogGroupInfo(BaseModel):
    name: str
    stored_bytes: int = 0
    retention_days: int | None = None


class AwsLogEventInfo(BaseModel):
    timestamp: str
    log_stream: str
    message: str


class AwsSsoStartRequest(BaseModel):
    start_url: str
    sso_region: str = "us-east-1"


class AwsSsoStartResponse(BaseModel):
    session_id: str
    user_code: str
    verification_uri: str
    verification_uri_complete: str
    expires_in: int = 600
    interval: int = 5


class AwsSsoRoleOption(BaseModel):
    account_id: str
    account_name: str
    email_address: str = ""
    role_name: str


class AwsSsoPollResponse(BaseModel):
    authorized: bool = False
    pending: bool = True
    accounts: list[AwsSsoRoleOption] = Field(default_factory=list)
    error: str | None = None


class AwsSsoSelectRequest(BaseModel):
    session_id: str
    account_id: str
    account_name: str = ""
    role_name: str
    region: str = "us-east-1"
    environment: str = "DEV"
    label: str = ""
    activate: bool = True


class AwsRegionUpdateRequest(BaseModel):
    region: str


class OnboardingTourSettings(BaseModel):
    seen: bool = False
    status: Literal["pending", "completed", "skipped"] = "pending"
    updated_at: str | None = None


class OnboardingTourUpdateRequest(BaseModel):
    seen: bool = True
    status: Literal["pending", "completed", "skipped"] = "completed"


class NotificationsInbox(BaseModel):
    unread_pr_alerts: list[dict] = Field(default_factory=list)
    failed_pipeline_alerts: list[dict] = Field(default_factory=list)
    completion_notices: list[dict] = Field(default_factory=list)
    updated_at: str | None = None
