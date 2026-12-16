import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Filter,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  User,
  X,
  XCircle,
} from "lucide-react";
import { useUIStore } from "../store/useUIStore";
import { MultiSelect } from "./MultiSelect";
import { Tooltip } from "./Tooltip";
import { timeAgo } from "./botUi";

type Severity = "critical" | "error" | "warning" | "info";
type Status = "new" | "seen" | "resolved" | "ignored";
type KpiFilter = "ALL" | "NEW" | "SERIOUS" | "RESOLVED";

interface Report {
  id: number;
  title: string;
  body: string;
  severity: Severity;
  environment: string;
  source: string;
  reporter: string;
  status: Status;
  count: number;
  work_item_ids: number[];
  first_seen: string;
  last_seen: string;
  updated_at: string;
}

interface ReportDetail extends Report {
  events: { actor: string; kind: string; text: string; at: string }[];
}

const SEVERITY_META: Record<Severity, { text: string; cls: string; icon: React.ReactNode }> = {
  critical: { text: "Crítico", cls: "border-rose-500/40 bg-rose-500/20 text-rose-200", icon: <XCircle className="h-3 w-3" /> },
  error: { text: "Error", cls: "border-rose-500/30 bg-rose-500/10 text-rose-300", icon: <AlertCircle className="h-3 w-3" /> },
  warning: { text: "Advertencia", cls: "border-amber-500/30 bg-amber-500/15 text-amber-300", icon: <AlertTriangle className="h-3 w-3" /> },
  info: { text: "Info", cls: "border-sky-500/30 bg-sky-500/15 text-sky-300", icon: <Info className="h-3 w-3" /> },
};

const STATUS_META: Record<Status, { text: string; cls: string }> = {
  new: { text: "Nueva", cls: "border-indigo-500/40 bg-indigo-500/15 text-indigo-200" },
  seen: { text: "Vista", cls: "border-slate-600 bg-slate-800 text-slate-300" },
  resolved: { text: "Resuelta", cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300" },
  ignored: { text: "Ignorada", cls: "border-slate-700 bg-slate-900 text-slate-500" },
};

const ENV_CLS: Record<string, string> = {
  PROD: "border-rose-500/40 text-rose-300",
  QA: "border-amber-500/40 text-amber-300",
  DEV: "border-sky-500/40 text-sky-300",
};

const WI_BASE = "https://dev.azure.com/your-org/tu proyecto/_workitems/edit/";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.detail || `Error HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export function NoveltiesTab() {
  const [items, setItems] = useState<Report[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [envFilter, setEnvFilter] = useState<string[]>([]);
  const [sevFilter, setSevFilter] = useState<string[]>([]);
  const [sourceFilter, setSourceFilter] = useState<string[]>([]);
  const [reporterFilter, setReporterFilter] = useState<string[]>([]);
  const [kpi, setKpi] = useState<KpiFilter>("ALL");
  const [hideClosed, setHideClosed] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const activeFiltersCount =
    envFilter.length + sevFilter.length + sourceFilter.length + reporterFilter.length + (hideClosed ? 1 : 0);

  const [expanded, setExpanded] = useState<number | null>(null);
  const [detail, setDetail] = useState<ReportDetail | null>(null);
  const [comment, setComment] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  const REFRESH_INTERVAL_SEC = useUIStore((s) => s.refreshIntervalSeconds) || 30;
  const [secondsLeft, setSecondsLeft] = useState(REFRESH_INTERVAL_SEC);
  useEffect(() => setSecondsLeft(REFRESH_INTERVAL_SEC), [REFRESH_INTERVAL_SEC]);

  const [alerts, setAlerts] = useState<Report[]>([]);
  const knownRef = useRef<Map<number, number> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<Report[]>("/api/bots/reports?limit=500");
      const known = knownRef.current;
      if (known === null) {
        knownRef.current = new Map(data.map((r) => [r.id, r.count]));
      } else {
        const fresh = data.filter((r) => !known.has(r.id) || (known.get(r.id) ?? 0) < r.count);
        knownRef.current = new Map(data.map((r) => [r.id, r.count]));
        const relevant = fresh.filter((r) => r.status === "new" || r.status === "seen");
        if (relevant.length > 0) {
          setAlerts((prev) => {
            const ids = new Set(relevant.map((r) => r.id));
            return [...relevant, ...prev.filter((p) => !ids.has(p.id))].slice(0, 15);
          });
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            new Notification(`${relevant.length} novedad(es) de los bots`, {
              body: relevant.slice(0, 3).map((r) => `${r.severity.toUpperCase()} ${r.source}: ${r.title}`).join("\n"),
            });
          }
        }
      }
      setItems(data);
      setLastUpdatedAt(new Date().toISOString());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error cargando novedades");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (loading) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void load();
          return REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [loading, REFRESH_INTERVAL_SEC, load]);

  const openDetail = async (id: number) => {
    if (expanded === id) {
      setExpanded(null);
      setDetail(null);
      return;
    }
    setExpanded(id);
    try {
      setDetail(await api<ReportDetail>(`/api/bots/reports/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error cargando el detalle");
    }
  };

  const act = async (id: number, status?: Status, text?: string) => {
    try {
      await api(`/api/bots/reports/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, comment: text }),
      });
      setComment("");
      await load();
      if (expanded === id) setDetail(await api<ReportDetail>(`/api/bots/reports/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo actualizar");
    }
  };

  const options = useMemo(() => {
    const uniq = (f: (r: Report) => string) =>
      Array.from(new Set(items.map(f).filter(Boolean)))
        .sort((a, b) => a.localeCompare(b))
        .map((v) => ({ value: v, label: v }));
    return {
      envs: uniq((r) => r.environment),
      sevs: (Object.keys(SEVERITY_META) as Severity[]).map((v) => ({ value: v, label: SEVERITY_META[v].text })),
      sources: uniq((r) => r.source),
      reporters: uniq((r) => r.reporter),
    };
  }, [items]);

  const baseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((r) => {
      if (envFilter.length > 0 && !envFilter.includes(r.environment)) return false;
      if (sevFilter.length > 0 && !sevFilter.includes(r.severity)) return false;
      if (sourceFilter.length > 0 && !sourceFilter.includes(r.source)) return false;
      if (reporterFilter.length > 0 && !reporterFilter.includes(r.reporter)) return false;
      if (q && !`${r.id} ${r.title} ${r.body} ${r.source} ${r.environment} ${r.reporter}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, envFilter, sevFilter, sourceFilter, reporterFilter]);

  const filtered = useMemo(() => {
    return baseFiltered.filter((r) => {
      const closed = r.status === "resolved" || r.status === "ignored";
      if (hideClosed && closed && kpi !== "RESOLVED") return false;
      if (kpi === "NEW" && r.status !== "new") return false;
      if (kpi === "SERIOUS" && !(["critical", "error"].includes(r.severity) && !closed)) return false;
      if (kpi === "RESOLVED" && r.status !== "resolved") return false;
      return true;
    });
  }, [baseFiltered, kpi, hideClosed]);

  const counts = useMemo(() => {
    const open = baseFiltered.filter((r) => r.status === "new" || r.status === "seen");
    return {
      open: open.length,
      fresh: baseFiltered.filter((r) => r.status === "new").length,
      serious: open.filter((r) => r.severity === "critical" || r.severity === "error").length,
      resolved: baseFiltered.filter((r) => r.status === "resolved").length,
    };
  }, [baseFiltered]);

  const hasActiveFilters = search !== "" || activeFiltersCount > (hideClosed ? 1 : 0) || kpi !== "ALL" || !hideClosed;
  const resetFilters = () => {
    setSearch("");
    setEnvFilter([]);
    setSevFilter([]);
    setSourceFilter([]);
    setReporterFilter([]);
    setKpi("ALL");
    setHideClosed(true);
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
  const allSelected = filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id));
  const toggleAll = () =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of filtered) {
        if (allSelected) next.delete(r.id);
        else next.add(r.id);
      }
      return next;
    });
  const scope = selectedIds.size > 0 ? items.filter((r) => selectedIds.has(r.id)) : filtered;

  const shareText = (list: Report[]) =>
    list
      .map(
        (r) =>
          `- [${SEVERITY_META[r.severity].text}] ${r.environment || "—"} | ${r.source || "—"} | ${r.title} (x${r.count}, última: ${new Date(r.last_seen).toLocaleString()})`,
      )
      .join("\n");

  return (
    <div className="space-y-5">
      {/* Toolbar & Filters */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar #ID, título, servicio, texto del log..."
              className="w-80 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-9 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setFiltersOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-500"
            >
              <Filter className="h-3.5 w-3.5 text-indigo-400" />
              Filtros
              {activeFiltersCount > 0 && (
                <span className="rounded-full bg-indigo-600 px-1.5 font-mono text-[10px] font-bold text-white">{activeFiltersCount}</span>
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
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 font-mono text-xs text-indigo-300">
              <Clock className="h-3.5 w-3.5" />
              Auto: {loading ? "sync..." : `${secondsLeft}s`}
            </span>
            <button
              onClick={() => {
                setSecondsLeft(REFRESH_INTERVAL_SEC);
                if (typeof Notification !== "undefined" && Notification.permission === "default") {
                  void Notification.requestPermission();
                }
                void load();
              }}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Actualizar
            </button>
          </div>
        </div>

        {filtersOpen && (
          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-800/80 pt-3">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
              <Filter className="h-3.5 w-3.5" />
              Filtros:
            </span>
            <MultiSelect label="Entorno" options={options.envs} selected={envFilter} onChange={setEnvFilter} searchPlaceholder="Buscar entorno..." />
            <MultiSelect label="Severidad" options={options.sevs} selected={sevFilter} onChange={setSevFilter} searchPlaceholder="Buscar severidad..." />
            <MultiSelect label="Servicio / Fuente" options={options.sources} selected={sourceFilter} onChange={setSourceFilter} searchPlaceholder="Buscar servicio..." />
            <MultiSelect label="Reportó" options={options.reporters} selected={reporterFilter} onChange={setReporterFilter} searchPlaceholder="Buscar bot..." />
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={hideClosed}
                onChange={(e) => setHideClosed(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
              Ocultar resueltas e ignoradas
            </label>
          </div>
        )}
      </div>

      {alerts.length > 0 && (
        <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
              <BellRing className="h-4 w-4 text-emerald-400" />
              {alerts.length} novedad(es) nueva(s) o con más ocurrencias
            </div>
            <button onClick={() => setAlerts([])} className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20" title="Descartar aviso">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-1">
            {alerts.map((r) => (
              <div key={`al-${r.id}`} className="flex flex-wrap items-center gap-2 text-xs text-emerald-100">
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-medium">{r.environment || "—"}</span>
                <span className="font-mono">#{r.id}</span>
                <span>• {r.reporter}</span>
                <span className="truncate opacity-90">— {r.source}: {r.title} (x{r.count})</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { key: "ALL" as const, label: "Abiertas", count: counts.open },
          { key: "NEW" as const, label: "Nuevas sin ver", count: counts.fresh },
          { key: "SERIOUS" as const, label: "Críticas y errores", count: counts.serious },
          { key: "RESOLVED" as const, label: "Resueltas", count: counts.resolved },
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

      {/* Counter, badge & actions */}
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
            <strong className="text-slate-200">{items.length}</strong> novedades
          </span>
          {lastUpdatedAt && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-300">
              <Database className="h-3 w-3 text-emerald-400" />
              SQLite • {new Date(lastUpdatedAt).toLocaleString()}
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
            <Tooltip text="Copia un resumen (severidad, entorno, servicio, título, ocurrencias) para compartir por Teams">
              <button
                onClick={() => copyText(shareText(scope), "SHARE")}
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
          )}
        </div>
      </div>

      {/* List */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-12 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
            Cargando novedades...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">
            {items.length === 0
              ? "Aún no hay novedades. Los bots las publican con report_post."
              : "No se encontraron novedades con los filtros actuales."}
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filtered.map((r) => {
              const sev = SEVERITY_META[r.severity];
              const st = STATUS_META[r.status];
              const isSelected = selectedIds.has(r.id);
              const isOpen = expanded === r.id;
              const closed = r.status === "resolved" || r.status === "ignored";
              return (
                <div key={r.id} className={`p-4 transition ${isSelected ? "bg-indigo-500/10" : "hover:bg-slate-900/80"} ${closed ? "opacity-70" : ""}`}>
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(r.id)}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-950 text-indigo-500"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${sev.cls}`}>
                          {sev.icon}
                          {sev.text}
                        </span>
                        {r.environment && (
                          <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${ENV_CLS[r.environment] ?? "border-slate-700 text-slate-300"}`}>
                            {r.environment}
                          </span>
                        )}
                        {r.source && <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-200">{r.source}</span>}
                        <span className="font-mono text-xs font-semibold text-indigo-400">#{r.id}</span>
                        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${st.cls}`}>{st.text}</span>
                        {r.count > 1 && (
                          <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-200" title="Ocurrencias acumuladas">
                            ×{r.count}
                          </span>
                        )}
                      </div>

                      <button onClick={() => void openDetail(r.id)} className="block text-left text-sm font-medium text-slate-100 hover:text-indigo-300">
                        {r.title}
                      </button>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <User className="h-3 w-3 text-indigo-400" />
                          {r.reporter}
                        </span>
                        <span title={new Date(r.last_seen).toLocaleString()}>Última vez {timeAgo(r.last_seen)}</span>
                        <span title={new Date(r.first_seen).toLocaleString()}>• Primera vez {timeAgo(r.first_seen)}</span>
                        {r.work_item_ids.map((id) => (
                          <a
                            key={id}
                            href={`${WI_BASE}${id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300 hover:underline"
                          >
                            WI {id}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ))}
                      </div>

                      {isOpen && detail && detail.id === r.id && (
                        <div className="mt-3 space-y-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                          {detail.body ? (
                            <pre className="max-h-72 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-200">{detail.body}</pre>
                          ) : (
                            <p className="text-xs text-slate-500">Sin detalle adjunto.</p>
                          )}
                          <div>
                            <h4 className="mb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Historial</h4>
                            <ol className="space-y-1.5 border-l border-slate-800 pl-3 text-xs text-slate-300">
                              {detail.events.map((e, i) => (
                                <li key={i}>
                                  <span className="font-medium text-indigo-300">{e.actor}</span>{" "}
                                  <span className="text-slate-500">{e.kind === "occurrence" ? "sumó" : e.kind === "status" ? "cambió" : e.kind === "comment" ? "comentó" : "creó"}</span>{" "}
                                  {e.text}
                                  <span className="ml-2 text-slate-600">{timeAgo(e.at)}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                          <form
                            className="flex gap-2"
                            onSubmit={(ev) => {
                              ev.preventDefault();
                              if (comment.trim()) void act(r.id, undefined, comment);
                            }}
                          >
                            <input
                              value={comment}
                              onChange={(e) => setComment(e.target.value)}
                              placeholder="Agregar un comentario (lo verán los bots en el reporte)…"
                              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={!comment.trim()}
                              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-indigo-500 disabled:opacity-40"
                            >
                              Comentar
                            </button>
                          </form>
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                      <Tooltip text="Copiar esta novedad como texto">
                        <button
                          onClick={() => copyText(`${shareText([r])}\n${r.body}`.trim(), `r-${r.id}`)}
                          className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                        >
                          {copiedKey === `r-${r.id}` ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                        </button>
                      </Tooltip>
                      {r.status === "new" && (
                        <button
                          onClick={() => void act(r.id, "seen")}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 hover:border-indigo-500"
                        >
                          <Eye className="h-3.5 w-3.5" /> Visto
                        </button>
                      )}
                      {!closed && (
                        <>
                          <button
                            onClick={() => void act(r.id, "resolved")}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Resolver
                          </button>
                          <button
                            onClick={() => void act(r.id, "ignored")}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-600"
                          >
                            <EyeOff className="h-3.5 w-3.5" /> Ignorar
                          </button>
                        </>
                      )}
                      {closed && (
                        <button
                          onClick={() => void act(r.id, "new")}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:border-indigo-500"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Reabrir
                        </button>
                      )}
                    </div>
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
