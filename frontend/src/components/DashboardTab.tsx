import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ExternalLink,
  GitPullRequest,
  KanbanSquare,
  Loader2,
  RefreshCw,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import {
  enqueuePipelinesSync,
  enqueueReviewsSync,
  enqueueWorkItemsSync,
  useSyncQueueStore,
} from "../store/useSyncQueueStore";
import type { AppTab } from "../store/useUIStore";
import type {
  AuthProfile,
  PRReviewItem,
  PipelineNotificationSettings,
  PipelineRunInfo,
  ReviewNotificationSettings,
  WorkItemSummary,
} from "../types";

interface Props {
  profile: AuthProfile | null;
  unreadPRAlertsCount: number;
  failedPipelineAlertsCount: number;
  onNavigate: (tab: AppTab) => void;
}

export function DashboardTab({
  profile,
  unreadPRAlertsCount,
  failedPipelineAlertsCount,
  onNavigate,
}: Props) {
  const [loadingWi, setLoadingWi] = useState(true);
  const [loadingRev, setLoadingRev] = useState(true);
  const [loadingPipe, setLoadingPipe] = useState(true);

  const [workItems, setWorkItems] = useState<WorkItemSummary[]>([]);
  const [reviews, setReviews] = useState<PRReviewItem[]>([]);
  const [pipelines, setPipelines] = useState<PipelineRunInfo[]>([]);
  const [notifSettings, setNotifSettings] = useState<ReviewNotificationSettings | null>(null);
  const [pipeSettings, setPipeSettings] = useState<PipelineNotificationSettings | null>(null);

  const jobs = useSyncQueueStore((s) => s.jobs);
  const trackedJobs = jobs.filter(
    (j) =>
      (j.kind === "work-items" || j.kind === "reviews" || j.kind === "pipelines") &&
      (j.status === "running" || j.status === "queued")
  );
  const refreshing = trackedJobs.length > 0;
  const syncProgress = refreshing
    ? {
        message: trackedJobs[0].message,
        percent: Math.round(
          trackedJobs.reduce((acc, j) => acc + j.percent, 0) / trackedJobs.length
        ),
        steps: trackedJobs.map((j) => ({
          label: `${j.title} (${j.percent}%)`,
          done: false,
        })),
      }
    : null;

  const loadCachedSummary = () => {
    setLoadingWi(true);
    setLoadingRev(true);
    setLoadingPipe(true);

    api.getReviewNotificationSettings().then(setNotifSettings).catch(() => {});
    api.getPipelineNotificationSettings().then(setPipeSettings).catch(() => {});

    // Load each source independently so fast SQLite caches render immediately
    api
      .getWorkItems({
        allProjects: true,
        onlyMine: false,
        includeBlockedRelations: false,
        refresh: false,
      })
      .then((res) => {
        if (res?.items) setWorkItems(res.items);
      })
      .catch(() => {})
      .finally(() => setLoadingWi(false));

    api
      .getReviewPRs({ includeMine: false, cacheOnly: true, refresh: false })
      .then((res) => {
        if (res?.items) setReviews(res.items);
      })
      .catch(() => {})
      .finally(() => setLoadingRev(false));

    api
      .getPipelineRuns(false, 25)
      .then((res) => {
        if (res?.items) setPipelines(res.items);
      })
      .catch(() => {})
      .finally(() => setLoadingPipe(false));
  };

  const syncAllWithProgress = () => {
    enqueueWorkItemsSync();
    enqueueReviewsSync();
    enqueuePipelinesSync();
  };

  useEffect(() => {
    loadCachedSummary();
  }, []);

  useEffect(() => {
    const completedJobs = jobs.filter((j) => j.status === "completed");
    if (completedJobs.length > 0) {
      loadCachedSummary();
    }
  }, [jobs.filter((j) => j.status === "completed").length]);

  const myName = (profile?.display_name || "").toLowerCase();
  const myEmail = (profile?.unique_name || "").toLowerCase();
  const myWorkItems = workItems.filter((w) => {
    const a = (w.assigned_to || "").toLowerCase();
    return Boolean(a && ((myName && a.includes(myName)) || (myEmail && a.includes(myEmail))));
  });
  const activeWorkItems = myWorkItems.length > 0 ? myWorkItems : workItems;
  const inProgressCount = activeWorkItems.filter((w) => w.state === "In Progress").length;
  const blockedCount = activeWorkItems.filter((w) => w.state === "Blocked").length;

  const scopedReviews =
    notifSettings?.notify_mode === "selected" && notifSettings.watched_creators.length > 0
      ? reviews.filter((r) => notifSettings.watched_creators.includes(r.created_by))
      : reviews;
  const scopedPipelines =
    pipeSettings?.notify_mode === "selected" && pipeSettings.watched_pipelines.length > 0
      ? pipelines.filter((p) => pipeSettings.watched_pipelines.includes(p.pipeline_name))
      : pipelines;

  const pendingReviewCount = scopedReviews.filter((r) => r.my_vote === 0).length;
  const failedRunsCount = scopedPipelines.filter(
    (p) => p.result === "failed" || p.result === "partiallySucceeded"
  ).length;
  const totalAlerts = unreadPRAlertsCount + failedPipelineAlertsCount;

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-slate-100">
              {profile?.display_name ? `Hola, ${profile.display_name.split(" ")[0]}` : "Resumen DevOps"}
            </h2>
            {profile?.authenticated && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                {profile.organization || "Azure DevOps"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Vista ejecutiva basada en caché local SQLite y monitoreo en tiempo real.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onNavigate("pull-requests")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-indigo-500"
          >
            <GitPullRequest className="h-3.5 w-3.5" />
            Crear Pull Requests
          </button>
          <button
            onClick={syncAllWithProgress}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Sincronizando..." : "Sincronizar todo"}
          </button>
        </div>
      </div>

      {/* Live Sync Progress Card */}
      {syncProgress && (
        <div className="space-y-2.5 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between text-xs text-indigo-200">
            <span className="flex items-center gap-2 font-medium">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {syncProgress.message}
            </span>
            <span className="font-mono">{syncProgress.percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all duration-300"
              style={{ width: `${syncProgress.percent}%` }}
            />
          </div>
          <div className="flex flex-wrap gap-2 pt-0.5">
            {syncProgress.steps.map((st) => (
              <span
                key={st.label}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${
                  st.done
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-slate-700 bg-slate-900/60 text-slate-400"
                }`}
              >
                {st.done ? (
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin text-indigo-400" />
                )}
                {st.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          onClick={() => onNavigate("work-items")}
          className="group rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-left transition hover:border-indigo-500/60"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">
              {myWorkItems.length > 0 ? "Mis Work Items" : "Work Items (caché)"}
            </span>
            <KanbanSquare className="h-4 w-4 text-indigo-400" />
          </div>
          {loadingWi ? (
            <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              Cargando caché...
            </div>
          ) : (
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-100">{activeWorkItems.length}</span>
              <span className="text-xs text-slate-400">
                {inProgressCount} en progreso · {blockedCount} bloqueados
              </span>
            </div>
          )}
          <div className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 transition group-hover:translate-x-0.5">
            Ir a Work Items <ArrowRight className="h-3 w-3" />
          </div>
        </button>

        <button
          onClick={() => onNavigate("reviews")}
          className="group rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-left transition hover:border-indigo-500/60"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">PRs por Revisar</span>
            <ThumbsUp className="h-4 w-4 text-emerald-400" />
          </div>
          {loadingRev ? (
            <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
              Cargando caché...
            </div>
          ) : (
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-100">{pendingReviewCount}</span>
              <span className="text-xs text-slate-400">de {scopedReviews.length} abiertos</span>
            </div>
          )}
          <div className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 transition group-hover:translate-x-0.5">
            Ir a Revisiones <ArrowRight className="h-3 w-3" />
          </div>
        </button>

        <button
          onClick={() => onNavigate("pipelines")}
          className="group rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-left transition hover:border-indigo-500/60"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Pipelines (DevOps)</span>
            <Activity className="h-4 w-4 text-sky-400" />
          </div>
          {loadingPipe ? (
            <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
              Cargando caché...
            </div>
          ) : (
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`text-2xl font-bold ${
                  failedRunsCount > 0 ? "text-rose-400" : "text-emerald-400"
                }`}
              >
                {failedRunsCount}
              </span>
              <span className="text-xs text-slate-400">
                fallo(s) en últimas {scopedPipelines.length} ejecuciones
              </span>
            </div>
          )}
          <div className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 transition group-hover:translate-x-0.5">
            Ver Pipelines <ArrowRight className="h-3 w-3" />
          </div>
        </button>

        <button
          onClick={() => onNavigate("settings")}
          className="group rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-left transition hover:border-indigo-500/60"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Alertas en Background</span>
            <Bell className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-100">{totalAlerts}</span>
            <span className="text-xs text-slate-400">
              {unreadPRAlertsCount} PR(s) · {failedPipelineAlertsCount} pipeline(s)
            </span>
          </div>
          <div className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 transition group-hover:translate-x-0.5">
            Configurar alertas <ArrowRight className="h-3 w-3" />
          </div>
        </button>
      </div>

      {/* Three-column activity preview */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Work Items */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Work Items Recientes</h3>
            <button
              onClick={() => onNavigate("work-items")}
              className="text-xs text-indigo-400 hover:underline"
            >
              Ver todos
            </button>
          </div>
          {loadingWi ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-800/70" />
              ))}
            </div>
          ) : activeWorkItems.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              Sin Work Items en caché. Pulsa "Sincronizar todo" o ve a Work Items.
            </p>
          ) : (
            <div className="space-y-2">
              {activeWorkItems.slice(0, 5).map((wi) => (
                <a
                  key={wi.id}
                  href={wi.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 text-xs transition hover:border-indigo-500/50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-indigo-400">#{wi.id}</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {wi.state}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-medium text-slate-200">{wi.title}</p>
                  </div>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Pending PR Reviews */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">PRs Pendientes de Revisión</h3>
            <button
              onClick={() => onNavigate("reviews")}
              className="text-xs text-indigo-400 hover:underline"
            >
              Ir a Revisiones
            </button>
          </div>
          {loadingRev ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-800/70" />
              ))}
            </div>
          ) : scopedReviews.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              No hay PRs abiertos de las personas configuradas en este momento.
            </p>
          ) : (
            <div className="space-y-2">
              {scopedReviews.slice(0, 5).map((pr) => (
                <a
                  key={pr.id}
                  href={pr.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 text-xs transition hover:border-indigo-500/50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-emerald-400">#{pr.id}</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {pr.repo_name}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-medium text-slate-200">{pr.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{pr.created_by}</p>
                  </div>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Recent Pipelines */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Últimos Pipelines</h3>
            <button
              onClick={() => onNavigate("pipelines")}
              className="text-xs text-indigo-400 hover:underline"
            >
              Ver todos
            </button>
          </div>
          {loadingPipe ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-800/70" />
              ))}
            </div>
          ) : scopedPipelines.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              Sin ejecuciones recientes para los pipelines configurados.
            </p>
          ) : (
            <div className="space-y-2">
              {scopedPipelines.slice(0, 5).map((run) => {
                const isFail = run.result === "failed" || run.result === "partiallySucceeded";
                const isOk = run.result === "succeeded";
                return (
                  <a
                    key={run.id}
                    href={run.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 text-xs transition hover:border-indigo-500/50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {isFail ? (
                          <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                        ) : isOk ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                        <span className="truncate font-medium text-slate-200">
                          {run.pipeline_name}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
                        {run.source_branch} · {run.result || run.status}
                      </p>
                    </div>
                    <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
