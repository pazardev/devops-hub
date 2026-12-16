export interface RelatedItem {
  relation_type: string;
  id: number;
  work_item_type: string;
  state: string;
  title: string;
  url: string;
}

export interface WorkItemSummary {
  id: number;
  project: string;
  work_item_type: string;
  state: string;
  title: string;
  assigned_to?: string | null;
  priority?: number | null;
  tags?: string | null;
  iteration_path?: string | null;
  area_path?: string | null;
  changed_date?: string | null;
  url: string;
  related_items: RelatedItem[];
}

export interface WorkItemDetail extends WorkItemSummary {
  description?: string | null;
  acceptance_criteria?: string | null;
  repro_steps?: string | null;
}

export interface WorkItemsResponse {
  projects_queried: string[];
  items: WorkItemSummary[];
  errors: string[];
  from_cache?: boolean;
  last_updated_at?: string | null;
}

export type AllowedState = "New" | "In Progress" | "Ready" | "QA";

export interface RepoInfo {
  path: string;
  name: string;
  current_branch: string;
  dirty_count: number;
}

export type PRMode = "feature" | "qa" | "prod" | "sync-main" | "sync-release";

export interface ActivePRInfo {
  id: number;
  title: string;
  status: string;
  url: string;
}

export interface PRCandidate {
  repo_path: string;
  repo_name: string;
  source_branch: string;
  target_branch: string;
  commits_ahead: number | null;
  dirty_count: number;
  needs_push: boolean;
  is_temporary_branch: boolean;
  status_note: string;
  eligible: boolean;
  active_pr: ActivePRInfo | null;
  commits?: string[];
  detected_work_items?: number[];
}

export interface PRCreateItem {
  repo_path: string;
  repo_name: string;
  source_branch: string;
  target_branch: string;
  title: string;
  description: string;
  work_item_ids: number[];
  needs_push: boolean;
}

export interface CreatedPRResult {
  repo_name: string;
  source_branch: string;
  target_branch: string;
  success: boolean;
  pull_request_id?: number | null;
  url?: string | null;
  status?: string | null;
  error?: string | null;
}

export type TeamsChatRole = "dev" | "qa" | "custom";

export interface TeamsTargetInfo {
  target: string;
  label?: string;
  role?: TeamsChatRole;
  is_default?: boolean;
  env_var: string;
  configured: boolean;
}

export interface TeamsSendResponse {
  success: boolean;
  target: string;
  status_code?: number | null;
  error?: string | null;
}

export interface PRReviewerInfo {
  display_name: string;
  vote: number;
  is_required: boolean;
}

export interface PRReviewItem {
  id: number;
  repo_name: string;
  source_branch: string;
  target_branch: string;
  title: string;
  created_by: string;
  created_by_id?: string | null;
  creation_date?: string | null;
  is_draft: boolean;
  merge_status?: string | null;
  my_vote: number;
  reviewers: PRReviewerInfo[];
  url: string;
}

export interface PRReviewsResponse {
  items: PRReviewItem[];
  my_display_name?: string | null;
  from_cache: boolean;
  last_updated_at?: string | null;
}

export type PRVoteValue =
  | "approve"
  | "approve-with-suggestions"
  | "reset"
  | "wait-for-author"
  | "reject";

export interface PRVoteResponse {
  success: boolean;
  pr_id: number;
  vote: PRVoteValue;
  my_vote_code?: number | null;
  error?: string | null;
}

export interface ReviewNotificationSettings {
  enabled: boolean;
  notify_mode: "all" | "selected";
  watched_creators: string[];
  browser_notifications: boolean;
  sound_enabled: boolean;
  auto_approve_enabled?: boolean;
  updated_at?: string | null;
}

export interface PipelineRunInfo {
  id: number;
  project?: string;
  pipeline_name: string;
  build_number?: string | null;
  status: string;
  result?: string | null;
  source_branch: string;
  requested_by?: string | null;
  queue_time?: string | null;
  finish_time?: string | null;
  url: string;
}

export interface PipelineRunsResponse {
  project: string;
  items: PipelineRunInfo[];
  from_cache: boolean;
  last_updated_at?: string | null;
}

export interface PipelineTimelineStep {
  id: string;
  parent_id?: string | null;
  type: string;
  name: string;
  state?: string | null;
  result?: string | null;
  start_time?: string | null;
  finish_time?: string | null;
  order: number;
  error_count: number;
  warning_count: number;
  issues: string[];
  log_id?: number | null;
}

export interface PipelineRunDetailResponse {
  project: string;
  run: PipelineRunInfo;
  definition_id?: number | null;
  definition_path?: string | null;
  reason?: string | null;
  repository_name?: string | null;
  source_version?: string | null;
  commit_message?: string | null;
  start_time?: string | null;
  queue_name?: string | null;
  steps: PipelineTimelineStep[];
  recent_runs: PipelineRunInfo[];
}

export interface PipelineLogResponse {
  run_id: number;
  log_id: number;
  lines: string[];
  total_lines: number;
  truncated: boolean;
}

export interface PipelineNotificationSettings {
  enabled: boolean;
  notify_mode: "all" | "selected";
  watched_projects?: string[];
  watched_pipelines: string[];
  browser_notifications: boolean;
  sound_enabled: boolean;
  updated_at?: string | null;
}

export interface RefreshSettings {
  refresh_interval_seconds: number;
  updated_at?: string | null;
}

export interface AuthProfile {
  authenticated: boolean;
  display_name: string;
  unique_name: string;
  id: string;
  organization: string;
  pat_configured: boolean;
  pat_masked: string;
  teams_webhooks_configured: string[];
  error?: string | null;
}

export interface AccountInfo {
  id: string;
  label: string;
  organization: string;
  pat_masked: string;
  pat_configured: boolean;
  display_name: string;
  unique_name: string;
  is_env: boolean;
  is_active: boolean;
}

export interface TeamsWebhookConfig {
  target: string;
  label?: string;
  role?: TeamsChatRole;
  is_default?: boolean;
  env_var: string;
  configured: boolean;
  source: "sqlite" | "env" | "none" | string;
  masked_url: string;
}

export interface AwsAccountInfo {
  id: string;
  label: string;
  environment: string;
  region: string;
  auth_type: "keys" | "profile" | "env";
  profile_name: string;
  access_key_masked: string;
  account_id: string;
  arn: string;
  is_active: boolean;
}

export interface AwsStatusResponse {
  connected: boolean;
  label: string;
  environment: string;
  region: string;
  account_id: string;
  arn: string;
  user_id: string;
  error?: string | null;
}

export interface AwsEcsServiceInfo {
  cluster: string;
  service_name: string;
  status: string;
  desired_count: number;
  running_count: number;
  pending_count: number;
  task_definition: string;
  images: string[];
  rollout_state?: string | null;
  created_at?: string | null;
}

export interface AwsLambdaInfo {
  function_name: string;
  runtime: string;
  state: string;
  last_modified: string;
  memory_size: number;
  timeout: number;
  log_group: string;
  description: string;
}

export interface AwsCodePipelineInfo {
  name: string;
  version: number;
  updated?: string | null;
  stages: { name: string; status: string }[];
}

export interface AwsCloudFrontInfo {
  id: string;
  domain_name: string;
  aliases: string[];
  status: string;
  enabled: boolean;
  origins: string[];
  last_modified?: string | null;
}

export interface AwsLogGroupInfo {
  name: string;
  stored_bytes: number;
  retention_days?: number | null;
}

export interface AwsLogEventInfo {
  timestamp: string;
  log_stream: string;
  message: string;
}

export interface AwsSsoStartResponse {
  session_id: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
}

export interface AwsSsoRoleOption {
  account_id: string;
  account_name: string;
  email_address: string;
  role_name: string;
}

export interface AwsSsoPollResponse {
  authorized: boolean;
  pending: boolean;
  accounts: AwsSsoRoleOption[];
  error?: string | null;
}

export interface OnboardingTourSettings {
  seen: boolean;
  status: "pending" | "completed" | "skipped";
  updated_at?: string | null;
}

export interface NotificationsInbox {
  unread_pr_alerts: PRReviewItem[];
  failed_pipeline_alerts: PipelineRunInfo[];
  completion_notices: {
    id: string;
    kind: "work-items" | "pull-requests" | "reviews" | "pipelines" | "aws";
    title: string;
    summary: string;
    ok: boolean;
    targetTab: "dashboard" | "work-items" | "pull-requests" | "reviews" | "pipelines" | "teams" | "aws" | "mcp" | "settings" | "help";
    timestamp: string;
  }[];
  updated_at?: string | null;
}

export interface ConflictFileInfo {
  path: string;
  resolved: boolean;
  binary: boolean;
}

export interface ConflictSession {
  session_id: string;
  pr_id: number;
  repo_name: string;
  source_branch: string;
  target_branch: string;
  strategy: "direct" | "helper-branch";
  work_branch: string;
  status: "open" | "completed";
  files: ConflictFileInfo[];
  pending_count: number;
  created_at: string;
}

export interface ConflictFileDetail {
  path: string;
  binary: boolean;
  resolved: boolean;
  base: string | null;
  ours: string | null;
  theirs: string | null;
  merged: string | null;
  ours_exists: boolean;
  theirs_exists: boolean;
}

export type ConflictStrategy = "ours" | "theirs" | "manual" | "delete";

export interface ConflictCompleteResult {
  success: boolean;
  strategy: "direct" | "helper-branch";
  pushed_branch: string;
  original_pr_id: number;
  original_pr_url: string;
  helper_pr: CreatedPRResult | null;
}

export interface RepoBranchInfo {
  name: string;
  has_local: boolean;
  has_remote: boolean;
  is_current: boolean;
  is_protected: boolean;
  is_merged: boolean;
  author_name: string;
  author_email: string;
  last_commit_date: string;
  last_commit_subject: string;
}

export interface RepoBranchesResponse {
  repo_path: string;
  repo_name: string;
  current_branch: string;
  dirty_count: number;
  base_branch: string;
  branches_url: string;
  branches: RepoBranchInfo[];
}

export interface DeleteBranchResponse {
  deleted_local: boolean;
  deleted_remote: boolean;
  switched_to: string | null;
  branch: string;
}
