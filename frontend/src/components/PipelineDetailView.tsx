import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  GitCommit,
  History,
  Loader2,
  MinusCircle,
  RefreshCw,
  Search,
  Server,
  Terminal,
  User,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import type {
  PipelineLogResponse,
  PipelineRunDetailResponse,
  PipelineRunInfo,
  PipelineTimelineStep,
} from "../types";

interface PipelineDetailViewProps {
  runId: number;
  initialRun?: PipelineRunInfo | null;
  onBack: () => void;
  onSelectRun: (runId: number) => void;
}

function formatDuration(start?: string | null, finish?: string | null): string | null {
  if (!start) return null;
  const s = new Date(start).getTime();
  const f = finish ? new Date(finish).getTime() : Date.now();
  if (Number.isNaN(s) || Number.isNaN(f) || f < s) return null;
  const totalSec = Math.floor((f - s) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m ${secs}s`;
  }
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

function badgeForRun(status: string, result?: string | null) {
  if (status === "inProgress" || status === "notStarted") {
    return {
      label: status === "inProgress" ? "En ejecución" : "En cola",
      cls: "border-sky-500/30 bg-sky-500/15 text-sky-300",
    };
  }
  if (result === "succeeded") {
    return { label: "Succeeded", cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300" };
  }
  if (result === "partiallySucceeded") {
    return { label: "Partial", cls: "border-amber-500/30 bg-amber-500/15 text-amber-300" };
  }
  if (result === "failed") {
    return { label: "Failed", cls: "border-rose-500/30 bg-rose-500/15 text-rose-300" };
  }
  if (result === "canceled") {
    return { label: "Canceled", cls: "border-slate-600 bg-slate-800 text-slate-300" };
  }
  return { label: result || status, cls: "border-slate-700 bg-slate-800 text-slate-300" };
}

function StepIcon({ state, result }: { state?: string | null; result?: string | null }) {
  if (state === "inProgress") {
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />;
  }
  if (state === "pending" || state === "notStarted") {
    return <Clock className="h-4 w-4 shrink-0 text-slate-400" />;
  }
  if (result === "succeeded") {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />;
  }
  if (result === "failed") {
    return <XCircle className="h-4 w-4 shrink-0 text-rose-400" />;
  }
  if (result === "partiallySucceeded") {
    return <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />;
  }
  if (result === "skipped" || result === "canceled") {
    return <MinusCircle className="h-4 w-4 shrink-0 text-slate-500" />;
  }
  return <Activity className="h-4 w-4 shrink-0 text-slate-400" />;
}

export function PipelineDetailView({
  runId,
  initialRun,
  onBack,
  onSelectRun,
}: PipelineDetailViewProps) {
  const [detail, setDetail] = useState<PipelineRunDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedStep, setSelectedStep] = useState<PipelineTimelineStep | null>(null);
  const [logData, setLogData] = useState<PipelineLogResponse | null>(null);
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const runProject = initialRun?.project || detail?.project || "DevOps";

  const fetchDetail = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await api.getPipelineRunDetail(runId, runProject);
      setDetail(res);
      setSelectedStep((prev) => {
        if (prev && res.steps.some((s) => s.id === prev.id)) {
          return res.steps.find((s) => s.id === prev.id) || prev;
        }
        const failedWithLog = res.steps.find((s) => s.result === "failed" && s.log_id != null);
        const runningWithLog = res.steps.find((s) => s.state === "inProgress" && s.log_id != null);
        const firstWithLog = res.steps.find((s) => s.type === "Task" && s.log_id != null)
          || res.steps.find((s) => s.log_id != null);
        return failedWithLog || runningWithLog || firstWithLog || null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando detalle del pipeline");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedStep(null);
    setLogData(null);
    setLogError(null);
    fetchDetail(false);
  }, [runId]);

  const isActive =
    detail?.run.status === "inProgress" ||
    detail?.run.status === "notStarted" ||
    (!detail && (initialRun?.status === "inProgress" || initialRun?.status === "notStarted"));

  // Auto-refresh every 10s while the pipeline is running/queued
  useEffect(() => {
    if (!isActive) return;
    const timer = setInterval(() => {
      fetchDetail(true);
    }, 10000);
    return () => clearInterval(timer);
  }, [isActive, runId]);

  useEffect(() => {
    if (!selectedStep?.log_id) {
      setLogData(null);
      return;
    }
    let cancelled = false;
    setLogLoading(true);
    setLogError(null);
    api
      .getPipelineRunLog(runId, selectedStep.log_id, 600, runProject)
      .then((res) => {
        if (!cancelled) setLogData(res);
      })
      .catch((err) => {
        if (!cancelled) setLogError(err instanceof Error ? err.message : "Error cargando log");
      })
      .finally(() => {
        if (!cancelled) setLogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [runId, selectedStep?.id, selectedStep?.log_id, selectedStep?.state]);

  const depthMap = useMemo(() => {
    const steps = detail?.steps || [];
    const byId = new Map(steps.map((s) => [s.id, s]));
    const depths = new Map<string, number>();
    const calc = (id: string, seen = new Set<string>()): number => {
      if (depths.has(id)) return depths.get(id)!;
      if (seen.has(id)) return 0;
      seen.add(id);
      const step = byId.get(id);
      if (!step?.parent_id || !byId.has(step.parent_id)) {
        depths.set(id, 0);
        return 0;
      }
      const d = Math.min(3, calc(step.parent_id, seen) + 1);
      depths.set(id, d);
      return d;
    };
    for (const s of steps) calc(s.id);
    return depths;
  }, [detail?.steps]);

  const filteredLogLines = useMemo(() => {
    const lines = logData?.lines || [];
    const q = logFilter.trim().toLowerCase();
    if (!q) return lines;
    return lines.filter((l) => l.toLowerCase().includes(q));
  }, [logData, logFilter]);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1500);
    } catch {
      // Ignore clipboard errors
    }
  };

  const run = detail?.run || initialRun;
  const badge = run ? badgeForRun(run.status, run.result) : null;
  const duration = formatDuration(detail?.start_time || run?.queue_time, run?.finish_time);

  return (
    <div className="space-y-5">
      {/* Top navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:border-indigo-500 hover:bg-slate-800 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver a Pipelines
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {isActive && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Auto-actualizando cada 10s
            </span>
          )}
          <button
            onClick={() => fetchDetail(false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
          {run && (
            <>
              <button
                onClick={() => copyText(run.url, "url")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500"
              >
                {copiedKey === "url" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === "url" ? "URL copiada" : "Copiar URL"}
              </button>
              <a
                href={run.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Abrir en Azure DevOps
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </>
          )}
        </div>
      </div>

      {/* Header metadata card */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              {badge && (
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-medium ${badge.cls}`}>
                  {badge.label}
                </span>
              )}
              <h2 className="text-lg font-semibold text-slate-100">
                {run?.pipeline_name || `Pipeline #${runId}`}
              </h2>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-indigo-300">
                #{runId}
              </span>
              {run?.build_number && (
                <span className="font-mono text-xs text-slate-400">Build {run.build_number}</span>
              )}
            </div>

            {detail?.commit_message && (
              <p className="text-sm text-slate-300">{detail.commit_message}</p>
            )}

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-slate-400">
              {run?.source_branch && (
                <span className="inline-flex items-center gap-1.5 font-mono text-slate-300">
                  <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
                  {run.source_branch}
                </span>
              )}
              {detail?.source_version && (
                <span className="inline-flex items-center gap-1.5 font-mono text-slate-300">
                  <GitCommit className="h-3.5 w-3.5 text-indigo-400" />
                  {detail.source_version.slice(0, 8)}
                </span>
              )}
              {run?.requested_by && (
                <span className="inline-flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-indigo-400" />
                  {run.requested_by}
                </span>
              )}
              {detail?.queue_name && (
                <span className="inline-flex items-center gap-1.5">
                  <Server className="h-3.5 w-3.5 text-indigo-400" />
                  Pool: {detail.queue_name}
                </span>
              )}
              {detail?.reason && (
                <span className="rounded bg-slate-800/80 px-2 py-0.5 text-[11px] text-slate-300">
                  Trigger: {detail.reason}
                </span>
              )}
              {duration && (
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Clock className="h-3.5 w-3.5 text-emerald-400" />
                  Duración: {duration}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1 text-right text-xs text-slate-400">
            {run?.queue_time && (
              <div>En cola: {new Date(run.queue_time).toLocaleString()}</div>
            )}
            {detail?.start_time && (
              <div>Inicio: {new Date(detail.start_time).toLocaleString()}</div>
            )}
            {run?.finish_time && (
              <div>Fin: {new Date(run.finish_time).toLocaleString()}</div>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {loading && !detail ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/40 p-12 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
          Cargando stages, jobs y logs desde Azure DevOps...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Timeline steps */}
          <div className="space-y-4 lg:col-span-5">
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                <h3 className="text-sm font-semibold text-slate-200">
                  Ejecución y Steps ({detail?.steps.length || 0})
                </h3>
                <span className="text-[11px] text-slate-400">Clic en un step para ver log</span>
              </div>

              {!detail?.steps.length ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Aún no hay steps registrados para esta ejecución.
                </div>
              ) : (
                <div className="max-h-[540px] divide-y divide-slate-800/60 overflow-y-auto">
                  {detail.steps.map((step) => {
                    const depth = depthMap.get(step.id) || 0;
                    const isSelected = selectedStep?.id === step.id;
                    const stepDur = formatDuration(step.start_time, step.finish_time);
                    const isHeading = step.type === "Stage" || step.type === "Phase" || step.type === "Job";
                    return (
                      <button
                        key={step.id}
                        type="button"
                        onClick={() => step.log_id != null && setSelectedStep(step)}
                        disabled={step.log_id == null}
                        style={{ paddingLeft: `${14 + depth * 16}px` }}
                        className={`w-full pr-4 py-2.5 text-left transition ${
                          isSelected
                            ? "bg-indigo-500/15"
                            : step.log_id != null
                              ? "hover:bg-slate-800/50"
                              : "cursor-default opacity-80"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <StepIcon state={step.state} result={step.result} />
                            <span
                              className={`truncate text-xs ${
                                isHeading ? "font-semibold text-slate-100" : "text-slate-200"
                              }`}
                            >
                              {step.name}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-[11px]">
                            {step.error_count > 0 && (
                              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
                                {step.error_count} err
                              </span>
                            )}
                            {step.warning_count > 0 && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                                {step.warning_count} warn
                              </span>
                            )}
                            {stepDur && <span className="font-mono text-slate-400">{stepDur}</span>}
                          </div>
                        </div>

                        {step.issues.length > 0 && (
                          <div className="mt-1.5 space-y-1 pl-6">
                            {step.issues.slice(0, 3).map((iss, idx) => (
                              <div
                                key={idx}
                                className="rounded border border-rose-500/20 bg-rose-950/30 px-2 py-1 text-[11px] text-rose-200"
                              >
                                {iss}
                              </div>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Recent runs of the same pipeline */}
            {detail && detail.recent_runs.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
                <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
                  <History className="h-4 w-4 text-indigo-400" />
                  <h3 className="text-sm font-semibold text-slate-200">
                    Últimas ejecuciones de este pipeline
                  </h3>
                </div>
                <div className="max-h-64 divide-y divide-slate-800/60 overflow-y-auto">
                  {detail.recent_runs.map((r) => {
                    const rb = badgeForRun(r.status, r.result);
                    const isCurrent = r.id === runId;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onSelectRun(r.id)}
                        className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs transition ${
                          isCurrent ? "bg-indigo-500/15" : "hover:bg-slate-800/50"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${rb.cls}`}>
                            {rb.label}
                          </span>
                          <span className="font-mono text-slate-200">#{r.id}</span>
                          <span className="truncate font-mono text-slate-400">
                            {r.source_branch || "-"}
                          </span>
                        </div>
                        {r.queue_time && (
                          <span className="shrink-0 text-[11px] text-slate-500">
                            {new Date(r.queue_time).toLocaleString()}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Live Log Viewer */}
          <div className="lg:col-span-7">
            <div className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/70 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Terminal className="h-4 w-4 shrink-0 text-indigo-400" />
                  <span className="truncate text-sm font-semibold text-slate-200">
                    {selectedStep ? selectedStep.name : "Logs del step"}
                  </span>
                  {logData && (
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-400">
                      {logData.truncated
                        ? `Últimas ${logData.lines.length} de ${logData.total_lines} líneas`
                        : `${logData.total_lines} líneas`}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-500" />
                    <input
                      type="text"
                      value={logFilter}
                      onChange={(e) => setLogFilter(e.target.value)}
                      placeholder="Filtrar log..."
                      className="w-44 rounded-lg border border-slate-700 bg-slate-950 py-1 pr-2.5 pl-8 text-xs text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  {logData && logData.lines.length > 0 && (
                    <button
                      onClick={() => copyText(logData.lines.join("\n"), "log")}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-indigo-500"
                    >
                      {copiedKey === "log" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedKey === "log" ? "Copiado" : "Copiar log"}
                    </button>
                  )}
                </div>
              </div>

              <div className="min-h-[420px] max-h-[760px] flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed">
                {!selectedStep ? (
                  <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                    Selecciona un step con logs en el panel izquierdo.
                  </div>
                ) : logLoading ? (
                  <div className="flex h-64 items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Cargando log del step...
                  </div>
                ) : logError ? (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                    {logError}
                  </div>
                ) : filteredLogLines.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Sin líneas para mostrar.
                  </div>
                ) : (
                  filteredLogLines.map((line, i) => {
                    const lower = line.toLowerCase();
                    const isErr = lower.includes("##[error]") || lower.includes("error:");
                    const isWarn = lower.includes("##[warning]") || lower.includes("warning:");
                    const isCmd = line.startsWith("##[command]") || line.startsWith("##[section]");
                    return (
                      <div
                        key={i}
                        className={`whitespace-pre-wrap break-all px-1.5 py-0.5 ${
                          isErr
                            ? "bg-rose-500/10 text-rose-300"
                            : isWarn
                              ? "bg-amber-500/10 text-amber-200"
                              : isCmd
                                ? "text-sky-300"
                                : "text-slate-300"
                        }`}
                      >
                        {line}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
