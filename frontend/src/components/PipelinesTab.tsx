import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  Share2,
  User,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import { enqueuePipelinesSync, useSyncQueueStore } from "../store/useSyncQueueStore";
import { useUIStore } from "../store/useUIStore";
import type { PipelineNotificationSettings, PipelineRunInfo } from "../types";
import { MultiSelect } from "./MultiSelect";
import { PipelineDetailView } from "./PipelineDetailView";
import { Tooltip } from "./Tooltip";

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

export function PipelinesTab() {
  const [runs, setRuns] = useState<PipelineRunInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState<string[]>([]);
  const [pipelineFilter, setPipelineFilter] = useState<string[]>([]);
  const [branchFilter, setBranchFilter] = useState<string[]>([]);
  const [resultFilter, setResultFilter] = useState<"ALL" | "SUCCEEDED" | "FAILED" | "RUNNING">("ALL");
  const [pipeSettings, setPipeSettings] = useState<PipelineNotificationSettings | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);

  // Always-on auto-refresh using configurable interval with live countdown
  const REFRESH_INTERVAL_SEC = useUIStore((s) => s.refreshIntervalSeconds) || 30;
  const [secondsLeft, setSecondsLeft] = useState(REFRESH_INTERVAL_SEC);

  useEffect(() => {
    setSecondsLeft(REFRESH_INTERVAL_SEC);
  }, [REFRESH_INTERVAL_SEC]);

  const pipeJob = useSyncQueueStore((s) => s.jobs.find((j) => j.kind === "pipelines"));
  const isBgPipeSyncing = pipeJob?.status === "queued" || pipeJob?.status === "running";
  const lastAppliedPipeJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      pipeJob?.status === "completed" &&
      pipeJob.id !== lastAppliedPipeJobIdRef.current
    ) {
      lastAppliedPipeJobIdRef.current = pipeJob.id;
      const data = pipeJob.payload as {
        items?: PipelineRunInfo[];
        last_updated_at?: string;
      } | undefined;
      if (data?.items) {
        setRuns(data.items);
        setFromCache(false);
        setLastUpdatedAt(data.last_updated_at || new Date().toISOString());
      }
    }
  }, [pipeJob]);

  const load = async (refresh = false) => {
    if (refresh) {
      enqueuePipelinesSync();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPipelineRuns(refresh, 25);
      setRuns(res.items || []);
      setFromCache(!!res.from_cache);
      setLastUpdatedAt(res.last_updated_at || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error consultando Pipelines");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api
      .getPipelineNotificationSettings()
      .then((cfg) => setPipeSettings(cfg))
      .catch(() => {});
    load(false);
  }, []);

  useEffect(() => {
    if (loading) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          load(true);
          return REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [loading, REFRESH_INTERVAL_SEC]);

  const scopedRuns = useMemo(() => {
    if (pipeSettings?.notify_mode === "selected" && pipeSettings.watched_pipelines.length > 0) {
      return runs.filter((r) => pipeSettings.watched_pipelines.includes(r.pipeline_name));
    }
    return runs;
  }, [runs, pipeSettings]);

  const options = useMemo(() => {
    const hasConfigured =
      pipeSettings?.notify_mode === "selected" && pipeSettings.watched_pipelines.length > 0;
    const projects = Array.from(
      new Set(scopedRuns.map((r) => r.project || "").filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    const names = hasConfigured
      ? [...pipeSettings.watched_pipelines].sort((a, b) => a.localeCompare(b))
      : Array.from(new Set(scopedRuns.map((r) => r.pipeline_name))).sort((a, b) => a.localeCompare(b));
    const branches = Array.from(new Set(scopedRuns.map((r) => r.source_branch).filter(Boolean))).sort();
    return {
      projects: projects.map((p) => ({ value: p, label: p })),
      pipelines: names.map((n) => ({ value: n, label: n })),
      branches: branches.map((b) => ({ value: b, label: b })),
    };
  }, [scopedRuns, pipeSettings]);

  const baseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRuns.filter((r) => {
      if (projectFilter.length > 0 && !projectFilter.includes(r.project || "")) return false;
      if (pipelineFilter.length > 0 && !pipelineFilter.includes(r.pipeline_name)) return false;
      if (branchFilter.length > 0 && !branchFilter.includes(r.source_branch)) return false;

      if (q) {
        const hit =
          String(r.id).includes(q) ||
          (r.project || "").toLowerCase().includes(q) ||
          r.pipeline_name.toLowerCase().includes(q) ||
          r.source_branch.toLowerCase().includes(q) ||
          (r.requested_by || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [scopedRuns, projectFilter, pipelineFilter, branchFilter, search]);

  const filtered = useMemo(() => {
    return baseFiltered.filter((r) => {
      if (resultFilter === "SUCCEEDED" && r.result !== "succeeded") return false;
      if (resultFilter === "FAILED" && r.result !== "failed") return false;
      if (
        resultFilter === "RUNNING" &&
        r.status !== "inProgress" &&
        r.status !== "notStarted"
      ) {
        return false;
      }
      return true;
    });
  }, [baseFiltered, resultFilter]);

  const counts = useMemo(() => {
    return {
      total: baseFiltered.length,
      succeeded: baseFiltered.filter((r) => r.result === "succeeded").length,
      failed: baseFiltered.filter((r) => r.result === "failed").length,
      running: baseFiltered.filter((r) => r.status === "inProgress" || r.status === "notStarted").length,
    };
  }, [baseFiltered]);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const r of filtered) next.delete(r.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const r of filtered) next.add(r.id);
        return next;
      });
    }
  };

  const selectedRuns = useMemo(() => {
    const picked = scopedRuns.filter((r) => selectedIds.has(r.id));
    return picked.length > 0 ? picked : filtered;
  }, [scopedRuns, selectedIds, filtered]);

  const copySelectedUrls = () => {
    const lines = selectedRuns.map((r) => r.url).join("\n");
    copyText(lines, "urls");
  };

  const copySelectedSummary = () => {
    const lines = selectedRuns
      .map(
        (r) =>
          `- [${r.result || r.status}] ${r.pipeline_name} #${r.id} (${r.source_branch || "-"}) -> ${r.url}`
      )
      .join("\n");
    copyText(lines, "summary");
  };

  if (selectedRunId !== null) {
    const initialRun = runs.find((r) => r.id === selectedRunId) || null;
    return (
      <PipelineDetailView
        runId={selectedRunId}
        initialRun={initialRun}
        onBack={() => setSelectedRunId(null)}
        onSelectRun={(id) => setSelectedRunId(id)}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar #ID, pipeline, rama o solicitante..."
              className="w-80 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-9 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 font-mono text-xs text-indigo-300">
              <Clock className="h-3.5 w-3.5" />
              Auto: {loading ? "sync..." : `${secondsLeft}s`}
            </span>
            <Tooltip text="Encola en background la consulta en vivo de ejecuciones en DevOps sin perder progreso al cambiar de pestaña">
              <button
                onClick={() => {
                  setSecondsLeft(REFRESH_INTERVAL_SEC);
                  load(true);
                }}
                disabled={loading || isBgPipeSyncing}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {loading || isBgPipeSyncing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                {isBgPipeSyncing ? "Sincronizando..." : "Actualizar"}
              </button>
            </Tooltip>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-800/80 pt-3">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
            <Filter className="h-3.5 w-3.5" />
            Filtros:
          </span>

          {options.projects.length > 0 && (
            <MultiSelect
              label="Proyecto"
              options={options.projects}
              selected={projectFilter}
              onChange={setProjectFilter}
              searchPlaceholder="Buscar proyecto..."
            />
          )}

          <MultiSelect
            label="Pipeline"
            options={options.pipelines}
            selected={pipelineFilter}
            onChange={setPipelineFilter}
            searchPlaceholder="Buscar pipeline..."
          />

          <MultiSelect
            label="Rama"
            options={options.branches}
            selected={branchFilter}
            onChange={setBranchFilter}
            searchPlaceholder="Buscar rama..."
          />
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { key: "ALL" as const, label: "Total", count: counts.total },
          { key: "SUCCEEDED" as const, label: "Succeeded", count: counts.succeeded },
          { key: "FAILED" as const, label: "Failed", count: counts.failed },
          { key: "RUNNING" as const, label: "En ejecución", count: counts.running },
        ].map((card) => (
          <button
            key={card.key}
            onClick={() => setResultFilter((prev) => (prev === card.key ? "ALL" : card.key))}
            className={`rounded-xl border p-3 text-left transition ${
              resultFilter === card.key
                ? "border-indigo-500 bg-indigo-500/10"
                : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
            }`}
          >
            <div className="text-xs text-slate-400">{card.label}</div>
            <div className="mt-1 text-xl font-semibold text-slate-100">{card.count}</div>
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Mostrando <strong className="text-slate-200">{filtered.length}</strong> de{" "}
            <strong className="text-slate-200">{scopedRuns.length}</strong> ejecuciones
          </span>
          {lastUpdatedAt && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-300">
              <Database className="h-3 w-3 text-emerald-400" />
              {fromCache ? "Caché SQLite" : "Sincronizado"} • {new Date(lastUpdatedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filtered.length > 0 && (
            <button
              onClick={toggleSelectAllFiltered}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-indigo-500"
            >
              {allFilteredSelected ? "Deseleccionar visibles" : `Seleccionar visibles (${filtered.length})`}
            </button>
          )}
          {selectedRuns.length > 0 && (
            <>
              <Tooltip text="Copia las URLs de los pipelines seleccionados (o visibles si no hay selección)">
                <button
                  onClick={copySelectedUrls}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
                >
                  {copiedKey === "urls" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "urls"
                    ? "URLs copiadas"
                    : `Copiar URLs (${selectedIds.size > 0 ? selectedIds.size : filtered.length})`}
                </button>
              </Tooltip>
              <Tooltip text="Copia un resumen listo para compartir en Teams o chat">
                <button
                  onClick={copySelectedSummary}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
                >
                  {copiedKey === "summary" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Share2 className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "summary"
                    ? "Resumen copiado"
                    : `Copiar resumen (${selectedIds.size > 0 ? selectedIds.size : filtered.length})`}
                </button>
              </Tooltip>
            </>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
        {loading && runs.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-12 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
            Consultando Pipelines en Azure DevOps...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">
            No se encontraron ejecuciones con los filtros actuales.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filtered.map((run) => {
              const b = badgeForRun(run.status, run.result);
              const isSelected = selectedIds.has(run.id);
              return (
                <div
                  key={run.id}
                  onClick={() => setSelectedRunId(run.id)}
                  className={`flex cursor-pointer flex-col gap-2 p-4 transition md:flex-row md:items-center md:justify-between ${
                    isSelected ? "bg-indigo-500/10" : "hover:bg-slate-900/80"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelect(run.id)}
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-700 bg-slate-950 text-indigo-500"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${b.cls}`}>
                          {run.result === "succeeded" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : run.result === "failed" ? (
                            <XCircle className="h-3 w-3" />
                          ) : (
                            <Activity className="h-3 w-3" />
                          )}
                          {b.label}
                        </span>
                        {run.project && (
                          <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                            {run.project}
                          </span>
                        )}
                        <span className="text-sm font-medium text-slate-100 hover:text-indigo-300">
                          {run.pipeline_name}
                        </span>
                        <a
                          href={run.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 font-mono text-xs text-indigo-400 hover:underline"
                        >
                          #{run.id}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        <span className="font-mono text-slate-300">{run.source_branch || "-"}</span>
                        {run.requested_by && (
                          <span className="inline-flex items-center gap-1">
                            <User className="h-3 w-3 text-indigo-400" />
                            {run.requested_by}
                          </span>
                        )}
                        {run.queue_time && <span>{new Date(run.queue_time).toLocaleString()}</span>}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex shrink-0 items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => setSelectedRunId(run.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
                    >
                      Ver detalle
                    </button>
                    <button
                      onClick={() => copyText(run.url, `row-${run.id}`)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-indigo-500 hover:text-indigo-300"
                      title="Copiar URL del pipeline"
                    >
                      {copiedKey === `row-${run.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedKey === `row-${run.id}` ? "Copiada" : "Copiar URL"}
                    </button>
                    <a
                      href={run.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
                    >
                      Azure
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
