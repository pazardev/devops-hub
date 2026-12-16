import type {
  AccountInfo,
  AllowedState,
  AuthProfile,
  AwsAccountInfo,
  AwsCloudFrontInfo,
  AwsCodePipelineInfo,
  AwsEcsServiceInfo,
  AwsLambdaInfo,
  AwsLogEventInfo,
  AwsLogGroupInfo,
  AwsSsoPollResponse,
  AwsSsoStartResponse,
  AwsStatusResponse,
  ConflictCompleteResult,
  ConflictFileDetail,
  ConflictSession,
  ConflictStrategy,
  DeleteBranchResponse,
  RepoBranchesResponse,
  CreatedPRResult,
  NotificationsInbox,
  OnboardingTourSettings,
  PRCandidate,
  PRCreateItem,
  PRMode,
  PRReviewsResponse,
  PRVoteResponse,
  PRVoteValue,
  PipelineLogResponse,
  PipelineNotificationSettings,
  PipelineRunDetailResponse,
  PipelineRunsResponse,
  RefreshSettings,
  RelatedItem,
  RepoInfo,
  ReviewNotificationSettings,
  TeamsSendResponse,
  TeamsTargetInfo,
  TeamsWebhookConfig,
  WorkItemDetail,
  WorkItemSummary,
  WorkItemsResponse,
} from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `Error HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getHealth(): Promise<{ status: string; version: string }> {
    return request("/api/health");
  },

  getProjects(allProjects = false): Promise<{ default_projects: string[]; projects: string[] }> {
    return request(`/api/projects?all_projects=${allProjects}`);
  },

  getWorkItems(params: {
    projects?: string[];
    allProjects?: boolean;
    onlyMine?: boolean;
    includeBlockedRelations?: boolean;
    refresh?: boolean;
  }): Promise<WorkItemsResponse> {
    const qs = new URLSearchParams();
    if (params.allProjects) {
      qs.set("all_projects", "true");
    } else if (params.projects && params.projects.length > 0) {
      for (const p of params.projects) qs.append("projects", p);
    }
    if (params.onlyMine === false) {
      qs.set("only_mine", "false");
    }
    if (params.includeBlockedRelations === false) {
      qs.set("include_blocked_relations", "false");
    }
    if (params.refresh) {
      qs.set("refresh", "true");
    }
    return request(`/api/work-items?${qs.toString()}`);
  },

  getWorkItemDetail(id: number): Promise<WorkItemDetail> {
    return request(`/api/work-items/${id}`);
  },

  updateWorkItemState(id: number, state: AllowedState): Promise<WorkItemSummary> {
    return request(`/api/work-items/${id}/state`, {
      method: "PATCH",
      body: JSON.stringify({ state }),
    });
  },

  getRepos(): Promise<RepoInfo[]> {
    return request("/api/repos");
  },

  getRepoBranches(repoPath: string, fetch = true): Promise<RepoBranchesResponse> {
    return request(
      `/api/repos/branches?repo_path=${encodeURIComponent(repoPath)}&fetch=${fetch}`
    );
  },

  deleteRepoBranch(body: {
    repo_path: string;
    branch: string;
    scope: "local" | "remote" | "both";
    force?: boolean;
  }): Promise<DeleteBranchResponse> {
    return request("/api/repos/branches/delete", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  discoverPRs(body: {
    mode: PRMode;
    version?: string;
    repos?: string[];
    refresh?: boolean;
    cache_only?: boolean;
  }): Promise<{
    mode: PRMode;
    candidates: PRCandidate[];
    from_cache?: boolean;
    last_updated_at?: string | null;
  }> {
    return request("/api/prs/discover", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  prepareConflicts(prId: number): Promise<ConflictSession> {
    return request(`/api/prs/${prId}/conflicts/prepare`, { method: "POST" });
  },

  getConflictSession(sessionId: string): Promise<ConflictSession> {
    return request(`/api/conflicts/${sessionId}`);
  },

  getConflictFile(sessionId: string, path: string): Promise<ConflictFileDetail> {
    return request(`/api/conflicts/${sessionId}/file?path=${encodeURIComponent(path)}`);
  },

  resolveConflictFile(
    sessionId: string,
    body: { path: string; strategy: ConflictStrategy; content?: string }
  ): Promise<ConflictSession> {
    return request(`/api/conflicts/${sessionId}/resolve`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  completeConflicts(sessionId: string, title?: string): Promise<ConflictCompleteResult> {
    return request(`/api/conflicts/${sessionId}/complete`, {
      method: "POST",
      body: JSON.stringify({ title: title || null }),
    });
  },

  abortConflicts(sessionId: string): Promise<{ aborted: boolean }> {
    return request(`/api/conflicts/${sessionId}`, { method: "DELETE" });
  },

  createPRs(items: PRCreateItem[]): Promise<CreatedPRResult[]> {
    return request("/api/prs/create", {
      method: "POST",
      body: JSON.stringify({ items }),
    });
  },

  resolveRelations(items: { id: number; project: string }[]): Promise<Record<number, RelatedItem[]>> {
    return request("/api/work-items/resolve-relations", {
      method: "POST",
      body: JSON.stringify({ items }),
    });
  },

  getTeamsTargets(): Promise<TeamsTargetInfo[]> {
    return request("/api/teams/targets");
  },

  getActivePRs(top = 20): Promise<
    {
      id: number;
      repo_name: string;
      source_branch: string;
      target_branch: string;
      title: string;
      created_by: string;
      creation_date?: string | null;
      url: string;
    }[]
  > {
    return request(`/api/prs/active?top=${top}`);
  },

  sendTeamsMessage(body: { target: string; message: string; raw?: boolean }): Promise<TeamsSendResponse> {
    return request("/api/teams/send", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  getReviewPRs(params: {
    includeMine?: boolean;
    refresh?: boolean;
    cacheOnly?: boolean;
  }): Promise<PRReviewsResponse> {
    const qs = new URLSearchParams();
    if (params.includeMine) qs.set("include_mine", "true");
    if (params.refresh) qs.set("refresh", "true");
    if (params.cacheOnly) qs.set("cache_only", "true");
    return request(`/api/prs/reviews?${qs.toString()}`);
  },

  getMyPRs(params: { refresh?: boolean; cacheOnly?: boolean } = {}): Promise<PRReviewsResponse> {
    const qs = new URLSearchParams();
    if (params.refresh) qs.set("refresh", "true");
    if (params.cacheOnly) qs.set("cache_only", "true");
    return request(`/api/prs/mine?${qs.toString()}`);
  },

  votePR(prId: number, vote: PRVoteValue): Promise<PRVoteResponse> {
    return request(`/api/prs/${prId}/vote`, {
      method: "POST",
      body: JSON.stringify({ vote }),
    });
  },

  getReviewNotificationSettings(): Promise<ReviewNotificationSettings> {
    return request("/api/settings/review-notifications");
  },

  saveReviewNotificationSettings(
    settings: Omit<ReviewNotificationSettings, "updated_at">
  ): Promise<ReviewNotificationSettings> {
    return request("/api/settings/review-notifications", {
      method: "PUT",
      body: JSON.stringify(settings),
    });
  },

  getTeamMembers(refresh = false): Promise<{
    members: string[];
    from_cache: boolean;
    last_updated_at?: string | null;
  }> {
    return request(`/api/team/members?refresh=${refresh}`);
  },

  getPipelineRuns(refresh = false, top = 25, projects?: string[]): Promise<PipelineRunsResponse> {
    const params = new URLSearchParams({ top: String(top), refresh: String(refresh) });
    if (projects && projects.length > 0) {
      for (const p of projects) params.append("projects", p);
    }
    return request(`/api/pipelines/runs?${params.toString()}`);
  },

  getPipelineRunDetail(runId: number, project = "DevOps"): Promise<PipelineRunDetailResponse> {
    return request(`/api/pipelines/runs/${runId}?project=${encodeURIComponent(project)}`);
  },

  getPipelineRunLog(
    runId: number,
    logId: number,
    tail = 500,
    project = "DevOps"
  ): Promise<PipelineLogResponse> {
    return request(
      `/api/pipelines/runs/${runId}/logs/${logId}?tail=${tail}&project=${encodeURIComponent(project)}`
    );
  },

  getPipelineDefinitions(refresh = false, projects?: string[]): Promise<{
    pipelines: string[];
    from_cache: boolean;
    last_updated_at?: string | null;
  }> {
    const params = new URLSearchParams({ refresh: String(refresh) });
    if (projects && projects.length > 0) {
      for (const p of projects) params.append("projects", p);
    }
    return request(`/api/pipelines/definitions?${params.toString()}`);
  },

  getPipelineNotificationSettings(): Promise<PipelineNotificationSettings> {
    return request("/api/settings/pipeline-notifications");
  },

  savePipelineNotificationSettings(
    settings: Omit<PipelineNotificationSettings, "updated_at">
  ): Promise<PipelineNotificationSettings> {
    return request("/api/settings/pipeline-notifications", {
      method: "PUT",
      body: JSON.stringify(settings),
    });
  },

  getRefreshSettings(): Promise<RefreshSettings> {
    return request("/api/settings/refresh");
  },

  saveRefreshSettings(refresh_interval_seconds: number): Promise<RefreshSettings> {
    return request("/api/settings/refresh", {
      method: "PUT",
      body: JSON.stringify({ refresh_interval_seconds }),
    });
  },

  getAuthProfile(refresh = false): Promise<AuthProfile> {
    return request(`/api/auth/profile?refresh=${refresh}`);
  },

  getAccounts(): Promise<AccountInfo[]> {
    return request("/api/accounts");
  },

  addAccount(body: {
    label?: string;
    pat: string;
    organization?: string;
    activate?: boolean;
  }): Promise<AccountInfo> {
    return request("/api/accounts", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  activateAccount(accountId: string): Promise<AuthProfile> {
    return request(`/api/accounts/${encodeURIComponent(accountId)}/activate`, {
      method: "POST",
    });
  },

  deleteAccount(accountId: string): Promise<{ deleted: boolean; id: string }> {
    return request(`/api/accounts/${encodeURIComponent(accountId)}`, {
      method: "DELETE",
    });
  },

  getTeamsWebhooks(): Promise<TeamsWebhookConfig[]> {
    return request("/api/settings/teams-webhooks");
  },

  saveTeamsWebhook(
    target: string,
    url: string,
    options?: { label?: string; role?: "dev" | "qa" | "custom"; is_default?: boolean }
  ): Promise<TeamsWebhookConfig> {
    return request("/api/settings/teams-webhooks", {
      method: "PUT",
      body: JSON.stringify({
        target,
        url,
        label: options?.label ?? "",
        role: options?.role ?? "custom",
        is_default: options?.is_default ?? false,
      }),
    });
  },

  deleteTeamsWebhook(target: string): Promise<{ deleted: boolean; target: string }> {
    return request(`/api/settings/teams-webhooks/${encodeURIComponent(target)}`, {
      method: "DELETE",
    });
  },

  getAwsAccounts(): Promise<AwsAccountInfo[]> {
    return request("/api/aws/accounts");
  },

  addAwsAccount(body: {
    label: string;
    environment: string;
    region: string;
    auth_type: "keys" | "profile";
    profile_name?: string;
    access_key_id?: string;
    secret_access_key?: string;
    session_token?: string;
    activate?: boolean;
  }): Promise<AwsAccountInfo> {
    return request("/api/aws/accounts", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  activateAwsAccount(accountId: string): Promise<AwsStatusResponse> {
    return request(`/api/aws/accounts/${encodeURIComponent(accountId)}/activate`, {
      method: "POST",
    });
  },

  deleteAwsAccount(accountId: string): Promise<{ deleted: boolean; id: string }> {
    return request(`/api/aws/accounts/${encodeURIComponent(accountId)}`, {
      method: "DELETE",
    });
  },

  updateAwsAccountRegion(accountId: string, region: string): Promise<AwsStatusResponse> {
    return request(`/api/aws/accounts/${encodeURIComponent(accountId)}/region`, {
      method: "PATCH",
      body: JSON.stringify({ region }),
    });
  },

  startAwsSso(startUrl: string, ssoRegion: string): Promise<AwsSsoStartResponse> {
    return request("/api/aws/sso/start", {
      method: "POST",
      body: JSON.stringify({ start_url: startUrl, sso_region: ssoRegion }),
    });
  },

  pollAwsSso(sessionId: string): Promise<AwsSsoPollResponse> {
    return request(`/api/aws/sso/poll?session_id=${encodeURIComponent(sessionId)}`);
  },

  selectAwsSsoRole(body: {
    session_id: string;
    account_id: string;
    account_name?: string;
    role_name: string;
    region: string;
    environment: string;
    label?: string;
    activate?: boolean;
  }): Promise<AwsAccountInfo> {
    return request("/api/aws/sso/select", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  getAwsStatus(): Promise<AwsStatusResponse> {
    return request("/api/aws/status");
  },

  getAwsEcs(filter = ""): Promise<AwsEcsServiceInfo[]> {
    return request(`/api/aws/ecs?filter=${encodeURIComponent(filter)}`);
  },

  getAwsLambdas(filter = ""): Promise<AwsLambdaInfo[]> {
    return request(`/api/aws/lambdas?filter=${encodeURIComponent(filter)}`);
  },

  getAwsPipelines(filter = ""): Promise<AwsCodePipelineInfo[]> {
    return request(`/api/aws/pipelines?filter=${encodeURIComponent(filter)}`);
  },

  getAwsCloudfront(): Promise<AwsCloudFrontInfo[]> {
    return request("/api/aws/cloudfront");
  },

  getAwsLogGroups(prefix = "", limit = 100): Promise<AwsLogGroupInfo[]> {
    return request(`/api/aws/logs/groups?prefix=${encodeURIComponent(prefix)}&limit=${limit}`);
  },

  getAwsLogEvents(params: {
    logGroup: string;
    filterPattern?: string;
    minutes?: number;
    limit?: number;
  }): Promise<AwsLogEventInfo[]> {
    const qs = new URLSearchParams({
      log_group: params.logGroup,
      filter_pattern: params.filterPattern || "",
      minutes: String(params.minutes || 60),
      limit: String(params.limit || 100),
    });
    return request(`/api/aws/logs/events?${qs.toString()}`);
  },

  getOnboardingSettings(): Promise<OnboardingTourSettings> {
    return request("/api/settings/onboarding");
  },

  saveOnboardingSettings(body: {
    seen: boolean;
    status: "pending" | "completed" | "skipped";
  }): Promise<OnboardingTourSettings> {
    return request("/api/settings/onboarding", {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },

  getNotificationsInbox(): Promise<NotificationsInbox> {
    return request("/api/settings/notifications-inbox");
  },

  saveNotificationsInbox(body: {
    unread_pr_alerts: unknown[];
    failed_pipeline_alerts: unknown[];
    completion_notices: unknown[];
  }): Promise<NotificationsInbox> {
    return request("/api/settings/notifications-inbox", {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },

  getBackups(): Promise<
    Array<{ name: string; size_bytes: number; created_at: string; records: number }>
  > {
    return request("/api/backups");
  },

  getBackupsInfo(): Promise<{
    db_path: string;
    backup_dir: string;
    exists: boolean;
    size_bytes: number;
    updated_at: string | null;
    records: number;
    backups_count: number;
  }> {
    return request("/api/backups/info");
  },

  createBackup(): Promise<{
    created: boolean;
    name?: string;
    reason?: string;
    records?: number;
    size_bytes?: number;
  }> {
    return request("/api/backups", { method: "POST" });
  },

  restoreBackup(name: string): Promise<{
    restored: boolean;
    from: string;
    records: number;
    size_bytes: number;
    pre_backup?: string | null;
  }> {
    return request("/api/backups/restore", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  },

  deleteBackup(name: string): Promise<{ deleted: boolean; name: string }> {
    return request(`/api/backups/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
  },

  async uploadDbFile(file: File): Promise<{
    replaced: boolean;
    filename: string;
    size_bytes: number;
    records: number;
    pre_backup?: string | null;
  }> {
    const res = await fetch(`/api/backups/upload-db?filename=${encodeURIComponent(file.name)}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || `Error HTTP ${res.status}`);
    }
    return res.json();
  },
};
