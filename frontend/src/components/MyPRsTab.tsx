import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Filter,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  User,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import { enqueueMyPRsSync, useSyncQueueStore } from "../store/useSyncQueueStore";
import { ResolveConflictsButton } from "./ConflictResolver";
import { useUIStore } from "../store/useUIStore";
import type { PRReviewItem } from "../types";
import { MultiSelect } from "./MultiSelect";
import { Tooltip } from "./Tooltip";

type StatusKey = "READY" | "WAITING" | "CHANGES" | "REJECTED" | "CONFLICTS";
type KpiFilter = "ALL" | "READY" | "WAITING" | "ATTENTION" | "DRAFT";

const STATUS_META: Record<StatusKey, { text: string; cls: string; icon: React.ReactNode }> = {
  READY: {
    text: "Listo para completar",
    cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
    icon: <CheckCircle2 className="h-3 w-3" />,
  },
  WAITING: {
    text: "Esperando revisión",
    cls: "border-sky-500/30 bg-sky-500/15 text-sky-300",
    icon: <Clock className="h-3 w-3" />,
  },
  CHANGES: {
    text: "Cambios solicitados",
    cls: "border-amber-500/30 bg-amber-500/15 text-amber-300",
    icon: <AlertCircle className="h-3 w-3" />,
  },
  REJECTED: {
    text: "Rechazado",
    cls: "border-rose-500/30 bg-rose-500/15 text-rose-300",
    icon: <XCircle className="h-3 w-3" />,
  },
  CONFLICTS: {
    text: "Con conflictos",
    cls: "border-rose-500/30 bg-rose-500/15 text-rose-300",
    icon: <AlertTriangle className="h-3 w-3" />,
  },
};

function statusOf(pr: PRReviewItem): StatusKey {
  if (pr.merge_status === "conflicts") return "CONFLICTS";
  if (pr.reviewers.some((r) => r.vote <= -10)) return "REJECTED";
  if (pr.reviewers.some((r) => r.vote <= -5)) return "CHANGES";
  const required = pr.reviewers.filter((r) => r.is_required);
  const pool = required.length > 0 ? required : pr.reviewers;
  if (pool.length > 0 && pool.every((r) => r.vote >= 5)) return "READY";
  return "WAITING";
}

function voteMeta(v: number): { text: string; cls: string } {
  if (v >= 10) return { text: "Aprobó", cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300" };
  if (v >= 5) return { text: "Aprobó c/sug.", cls: "border-teal-500/30 bg-teal-500/15 text-teal-300" };
  if (v <= -10) return { text: "Rechazó", cls: "border-rose-500/30 bg-rose-500/15 text-rose-300" };
  if (v <= -5) return { text: "En espera", cls: "border-amber-500/30 bg-amber-500/15 text-amber-300" };
  return { text: "Sin votar", cls: "border-slate-700 bg-slate-800 text-slate-300" };
}

function ageDays(iso?: string | null): number {
  if (!iso) return 0;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

function ageLabel(iso?: string | null): { text: string; cls: string } {
  const d = ageDays(iso);
  const text = d <= 0 ? "hoy" : d === 1 ? "hace 1 día" : `hace ${d} días`;
  const cls = d >= 7 ? "text-rose-300" : d >= 3 ? "text-amber-300" : "text-slate-400";
  return { text, cls };
}

function describeChange(prev: PRReviewItem, next: PRReviewItem): string | null {
  const a = statusOf(prev);
  const b = statusOf(next);
  if (a !== b) return `ahora está: ${STATUS_META[b].text.toLowerCase()}`;
  for (const r of next.reviewers) {
    const old = prev.reviewers.find((x) => x.display_name === r.display_name);
    if ((old?.vote ?? 0) !== r.vote) return `${r.display_name}: ${voteMeta(r.vote).text.toLowerCase()}`;
  }
  return null;
}

interface ChangeAlert {
  key: string;
  pr: PRReviewItem;
  text: string;
  tone: "good" | "bad" | "info";
}

export function MyPRsTab() {
  const [items, setItems] = useState<PRReviewItem[]>([]);
  const [myName, setMyName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<{ message: string; percent: number; details: string[] } | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  const [search, setSearch] = useState("");
  const [repoFilter, setRepoFilter] = useState<string[]>([]);
  const [targetFilter, setTargetFilter] = useState<string[]>([]);
  const [reviewerFilter, setReviewerFilter] = useState<string[]>([]);
  const [kpi, setKpi] = useState<KpiFilter>("ALL");
  const [hideDrafts, setHideDrafts] = useState(false);
  const [oldestFirst, setOldestFirst] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const activeFiltersCount = repoFilter.length + targetFilter.length + reviewerFilter.length + (hideDrafts ? 1 : 0);

  const REFRESH_INTERVAL_SEC = useUIStore((s) => s.refreshIntervalSeconds) || 30;
  const [secondsLeft, setSecondsLeft] = useState(REFRESH_INTERVAL_SEC);
  useEffect(() => setSecondsLeft(REFRESH_INTERVAL_SEC), [REFRESH_INTERVAL_SEC]);

  const [alerts, setAlerts] = useState<ChangeAlert[]>([]);
  const knownRef = useRef<Map<number, PRReviewItem> | null>(null);

  const job = useSyncQueueStore((s) => s.jobs.find((j) => j.kind === "my-prs"));
  const isBgSyncing = job?.status === "queued" || job?.status === "running";
  const lastAppliedJobRef = useRef<string | null>(null);

  const detectChanges = (incoming: PRReviewItem[]) => {
    const known = knownRef.current;
    if (known === null) {
      knownRef.current = new Map(incoming.map((p) => [p.id, p]));
      return;
    }
    const found: ChangeAlert[] = [];
    const now = new Map(incoming.map((p) => [p.id, p]));
    for (const p of incoming) {
      const old = known.get(p.id);
      if (!old) {
        found.push({ key: `new-${p.id}-${Date.now()}`, pr: p, text: "nuevo PR abierto", tone: "info" });
        continue;
      }
      const msg = describeChange(old, p);
      if (msg) {
        const st = statusOf(p);
        const tone = st === "READY" ? "good" : st === "WAITING" ? "info" : "bad";
        found.push({ key: `chg-${p.id}-${Date.now()}`, pr: p, text: msg, tone });
      }
    }
    for (const [id, old] of known) {
      if (!now.has(id)) {
        found.push({ key: `closed-${id}-${Date.now()}`, pr: old, text: "ya no está abierto (completado o abandonado)", tone: "good" });
      }
    }
    knownRef.current = now;
    if (found.length > 0) {
      setAlerts((prev) => [...found, ...prev].slice(0, 20));
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification(`${found.length} cambio(s) en tus PRs`, {
          body: found.slice(0, 3).map((a) => `#${a.pr.id}: ${a.text}`).join("\n"),
        });
      }
    }
  };

  useEffect(() => {
    if (!job) return;
    if (isBgSyncing) {
      setSyncProgress({ message: job.message, percent: job.percent, details: [] });
    } else if (job.status === "completed" && job.id !== lastAppliedJobRef.current) {
      lastAppliedJobRef.current = job.id;
      setSyncProgress(null);
      const data = job.payload as { items?: PRReviewItem[]; my_display_name?: string; last_updated_at?: string } | undefined;
      if (data?.items) {
        setItems(data.items);
        detectChanges(data.items);
        if (data.my_display_name) setMyName(data.my_display_name);
        setFromCache(false);
        setLastUpdatedAt(data.last_updated_at || new Date().toISOString());
      }
    } else if (job.status === "error") {
      setSyncProgress(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, isBgSyncing]);

  const streamSync = () => {
    eventSourceRef.current?.close();
    setLoading(true);
    setError(null);
    setFromCache(false);
    setSyncProgress({ message: "Iniciando consulta de mis Pull Requests...", percent: 5, details: [] });

    const es = new EventSource("/api/prs/mine/stream");
    eventSourceRef.current = es;

    es.addEventListener("progress", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data);
      setSyncProgress((prev) => ({
        message: data.message || "Procesando...",
        percent: data.percent || prev?.percent || 25,
        details: prev?.details ? [...prev.details, data.message] : [data.message],
      }));
    });
    es.addEventListener("items", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data);
      const next: PRReviewItem[] = data.items || [];
      setItems(next);
      detectChanges(next);
      if (data.my_display_name) setMyName(data.my_display_name);
      setSyncProgress((prev) => ({
        message: data.message || "PRs cargados",
        percent: data.percent || 90,
        details: prev?.details ? [...prev.details, data.message] : [data.message],
      }));
    });
    es.addEventListener("error_item", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data);
      if (data.error) setError(data.error);
    });
    es.addEventListener("done", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data);
      setLastUpdatedAt(data.last_updated_at || new Date().toISOString());
      setSyncProgress(null);
      setLoading(false);
      es.close();
      eventSourceRef.current = null;
    });
    es.onerror = () => {
      setSyncProgress(null);
      setLoading(false);
      es.close();
      eventSourceRef.current = null;
    };
  };

  const loadInitial = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMyPRs({ cacheOnly: true });
      if (!res.last_updated_at) {
        streamSync();
        return;
      }
      const cached = res.items || [];
      knownRef.current = new Map(cached.map((p) => [p.id, p]));
      setItems(cached);
      setMyName(res.my_display_name || null);
      setFromCache(!!res.from_cache);
      setLastUpdatedAt(res.last_updated_at);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando mis PRs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInitial();
    return () => eventSourceRef.current?.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (loading) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          streamSync();
          return REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, REFRESH_INTERVAL_SEC]);

  const options = useMemo(() => {
    const repos = new Set<string>();
    const targets = new Set<string>();
    const reviewers = new Set<string>();
    for (const it of items) {
      repos.add(it.repo_name);
      targets.add(it.target_branch);
      for (const r of it.reviewers) reviewers.add(r.display_name);
    }
    const toOpts = (set: Set<string>) =>
      Array.from(set).sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }));
    return { repos: toOpts(repos), targets: toOpts(targets), reviewers: toOpts(reviewers) };
  }, [items]);

  const baseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (hideDrafts && it.is_draft) return false;
      if (repoFilter.length > 0 && !repoFilter.includes(it.repo_name)) return false;
      if (targetFilter.length > 0 && !targetFilter.includes(it.target_branch)) return false;
      if (reviewerFilter.length > 0 && !it.reviewers.some((r) => reviewerFilter.includes(r.display_name))) return false;
      if (q) {
        const hit =
          String(it.id).includes(q) ||
          it.title.toLowerCase().includes(q) ||
          it.repo_name.toLowerCase().includes(q) ||
          it.source_branch.toLowerCase().includes(q) ||
          it.target_branch.toLowerCase().includes(q) ||
          it.reviewers.some((r) => r.display_name.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [items, hideDrafts, repoFilter, targetFilter, reviewerFilter, search]);

  const filtered = useMemo(() => {
    const list = baseFiltered.filter((it) => {
      const st = statusOf(it);
      if (kpi === "READY" && st !== "READY") return false;
      if (kpi === "WAITING" && st !== "WAITING") return false;
      if (kpi === "ATTENTION" && !["CONFLICTS", "REJECTED", "CHANGES"].includes(st)) return false;
      if (kpi === "DRAFT" && !it.is_draft) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const d = (a.creation_date ?? "").localeCompare(b.creation_date ?? "");
      return oldestFirst ? d : -d;
    });
  }, [baseFiltered, kpi, oldestFirst]);

  const counts = useMemo(
    () => ({
      total: baseFiltered.length,
      ready: baseFiltered.filter((i) => statusOf(i) === "READY").length,
      waiting: baseFiltered.filter((i) => statusOf(i) === "WAITING").length,
      attention: baseFiltered.filter((i) => ["CONFLICTS", "REJECTED", "CHANGES"].includes(statusOf(i))).length,
      drafts: baseFiltered.filter((i) => i.is_draft).length,
    }),
    [baseFiltered],
  );

  const hasActiveFilters = search !== "" || activeFiltersCount > 0 || kpi !== "ALL";
  const resetFilters = () => {
    setSearch("");
    setRepoFilter([]);
    setTargetFilter([]);
    setReviewerFilter([]);
    setKpi("ALL");
    setHideDrafts(false);
  };

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1500);
    } catch {
      // clipboard blocked
    }
  };

  const toggleSelect = (id: number) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allSelected = filtered.length > 0 && filtered.every((p) => selectedIds.has(p.id));
  const toggleAll = () =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of filtered) {
        if (allSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });

  const scope = selectedIds.size > 0 ? items.filter((p) => selectedIds.has(p.id)) : filtered;

  return (
    <div className="space-y-5">
      {/* Toolbar & Filters */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar #ID, título, repo, rama o revisor..."
                className="w-80 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-9 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            {myName && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs text-slate-300">
                <User className="h-3.5 w-3.5 text-indigo-400" />
                PRs abiertos de <strong>{myName}</strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setFiltersOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-500"
            >
              <Filter className="h-3.5 w-3.5 text-indigo-400" />
              Filtros
              {activeFiltersCount > 0 && (
                <span className="rounded-full bg-indigo-600 px-1.5 font-mono text-[10px] font-bold text-white">
                  {activeFiltersCount}
                </span>
              )}
              {filtersOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {hasActiveFilters && (
              <Tooltip text="Restablece todos los filtros">
                <button
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Limpiar filtros
                </button>
              </Tooltip>
            )}
            <Tooltip text={oldestFirst ? "Mostrando primero los más antiguos" : "Mostrando primero los más recientes"}>
              <button
                onClick={() => setOldestFirst((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:border-indigo-500"
              >
                <ArrowDownUp className="h-3.5 w-3.5" />
                {oldestFirst ? "Antiguos primero" : "Recientes primero"}
              </button>
            </Tooltip>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 font-mono text-xs text-indigo-300">
              <Clock className="h-3.5 w-3.5" />
              Auto: {loading ? "sync..." : `${secondsLeft}s`}
            </span>
            <Tooltip text="Encola en background la consulta en vivo de tus PRs sin perder el progreso al cambiar de pestaña">
              <button
                onClick={() => {
                  setSecondsLeft(REFRESH_INTERVAL_SEC);
                  if (typeof Notification !== "undefined" && Notification.permission === "default") {
                    void Notification.requestPermission();
                  }
                  enqueueMyPRsSync();
                }}
                disabled={loading || isBgSyncing}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {loading || isBgSyncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                {isBgSyncing ? "Sincronizando..." : "Actualizar"}
              </button>
            </Tooltip>
          </div>
        </div>

        {filtersOpen && (
          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-800/80 pt-3">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
              <Filter className="h-3.5 w-3.5" />
              Filtros:
            </span>
            <MultiSelect label="Repositorio" options={options.repos} selected={repoFilter} onChange={setRepoFilter} searchPlaceholder="Buscar repo..." />
            <MultiSelect label="Rama destino" options={options.targets} selected={targetFilter} onChange={setTargetFilter} searchPlaceholder="Buscar rama..." />
            <MultiSelect label="Revisor" options={options.reviewers} selected={reviewerFilter} onChange={setReviewerFilter} searchPlaceholder="Buscar revisor..." />
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={hideDrafts}
                onChange={(e) => setHideDrafts(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
              Ocultar borradores (Draft)
            </label>
          </div>
        )}
      </div>

      {alerts.length > 0 && (
        <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
              <BellRing className="h-4 w-4 text-emerald-400" />
              {alerts.length} cambio(s) en tus PRs desde la última vez
            </div>
            <button onClick={() => setAlerts([])} className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20" title="Descartar avisos">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-1">
            {alerts.map((a) => (
              <div key={a.key} className="flex flex-wrap items-center gap-2 text-xs text-emerald-100">
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-medium">{a.pr.repo_name}</span>
                <a href={a.pr.url} target="_blank" rel="noreferrer" className="font-mono underline">
                  #{a.pr.id}
                </a>
                <span className={a.tone === "bad" ? "text-rose-300" : a.tone === "good" ? "text-emerald-200" : "text-sky-200"}>
                  {a.text}
                </span>
                <span className="truncate opacity-80">— {a.pr.title}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {syncProgress && (
        <div className="space-y-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between text-xs text-indigo-200">
            <span className="flex items-center gap-2 font-medium">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {syncProgress.message}
            </span>
            <span className="font-mono">{syncProgress.percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-indigo-500 transition-all duration-300" style={{ width: `${syncProgress.percent}%` }} />
          </div>
          {syncProgress.details.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {syncProgress.details.map((d, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-200">
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  {d}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { key: "ALL" as const, label: "Total abiertos", count: counts.total },
          { key: "WAITING" as const, label: "Esperando revisión", count: counts.waiting },
          { key: "READY" as const, label: "Listos para completar", count: counts.ready },
          { key: "ATTENTION" as const, label: "Requieren atención", count: counts.attention },
          { key: "DRAFT" as const, label: "Borradores (Draft)", count: counts.drafts },
        ].map((card) => (
          <button
            key={card.key}
            onClick={() => setKpi((prev) => (prev === card.key ? "ALL" : card.key))}
            className={`rounded-xl border p-3 text-left transition ${
              kpi === card.key ? "border-indigo-500 bg-indigo-500/10" : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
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

      {/* Counter, cache badge & copy actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          {filtered.length > 0 && (
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-slate-200">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
              Seleccionar visibles
            </label>
          )}
          <span>
            Mostrando <strong className="text-slate-200">{filtered.length}</strong> de{" "}
            <strong className="text-slate-200">{items.length}</strong> PRs
          </span>
          {lastUpdatedAt && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-300">
              <Database className="h-3 w-3 text-emerald-400" />
              {fromCache ? "Caché SQLite" : "Sincronizado"} • {new Date(lastUpdatedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <button
              onClick={() => setSelectedIds(new Set())}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600"
            >
              Limpiar selección ({selectedIds.size})
            </button>
          )}
          {scope.length > 0 && (
            <>
              <Tooltip text="Copia únicamente las URLs de los PRs (una por línea)">
                <button
                  onClick={() => copyText(scope.map((p) => p.url).join("\n"), "URLS")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:text-indigo-300"
                >
                  {copiedKey === "URLS" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      URLs copiadas ({scope.length})
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copiar URLs ({scope.length})
                    </>
                  )}
                </button>
              </Tooltip>
              <Tooltip text="Copia lista formateada (repo, #ID, título y URL) para pedir revisión por Teams">
                <button
                  onClick={() =>
                    copyText(
                      scope
                        .map((p) => `- ${p.repo_name} | #${p.id} (${p.source_branch} -> ${p.target_branch}): ${p.title}\n  ${p.url}`)
                        .join("\n"),
                      "SHARE",
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25"
                >
                  {copiedKey === "SHARE" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Resumen copiado ({scope.length})
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" />
                      Copiar para compartir ({scope.length})
                    </>
                  )}
                </button>
              </Tooltip>
            </>
          )}
        </div>
      </div>

      {/* PR list */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-12 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
            Consultando tus Pull Requests en Azure DevOps...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">
            {items.length === 0 ? "No tienes PRs abiertos." : "No se encontraron Pull Requests con los filtros actuales."}
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filtered.map((pr) => {
              const st = STATUS_META[statusOf(pr)];
              const age = ageLabel(pr.creation_date);
              const isSelected = selectedIds.has(pr.id);
              const approvals = pr.reviewers.filter((r) => r.vote >= 5).length;
              return (
                <div
                  key={pr.id}
                  className={`flex flex-col gap-3 p-4 transition ${isSelected ? "bg-indigo-500/10" : "hover:bg-slate-900/80"}`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(pr.id)}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-950 text-indigo-500"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-200">{pr.repo_name}</span>
                        <a
                          href={pr.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-indigo-400 hover:underline"
                        >
                          #{pr.id}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <button
                          onClick={() => copyText(pr.url, `pr-${pr.id}`)}
                          title="Copiar URL del PR"
                          className="inline-flex items-center rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                        >
                          {copiedKey === `pr-${pr.id}` ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <span className="font-mono text-xs text-slate-300">
                          {pr.source_branch} <span className="text-slate-500">→</span> {pr.target_branch}
                        </span>
                        {pr.is_draft && (
                          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300">Draft</span>
                        )}
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${st.cls}`}>
                          {st.icon}
                          {st.text}
                        </span>
                        {pr.merge_status === "conflicts" && (
                          <ResolveConflictsButton compact pr={pr} onResolved={() => enqueueMyPRsSync()} />
                        )}
                      </div>

                      <a href={pr.url} target="_blank" rel="noreferrer" className="block text-sm font-medium text-slate-100 hover:text-indigo-300">
                        {pr.title}
                      </a>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        {pr.creation_date && (
                          <span className={age.cls} title={new Date(pr.creation_date).toLocaleString()}>
                            Abierto {age.text}
                          </span>
                        )}
                        {pr.reviewers.length > 0 && (
                          <span>
                            • {approvals}/{pr.reviewers.length} aprobaciones
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {pr.reviewers.length === 0 && <span className="text-xs text-slate-500">Sin revisores asignados</span>}
                        {pr.reviewers.map((r) => {
                          const v = voteMeta(r.vote);
                          return (
                            <span key={r.display_name} className={`rounded-full border px-2.5 py-0.5 text-[11px] ${v.cls}`}>
                              {r.display_name}
                              {r.is_required ? " *" : ""} · {v.text}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <p className="text-[11px] text-slate-600">* revisor obligatorio. Los PRs completados o abandonados salen de la lista.</p>
    </div>
  );
}
