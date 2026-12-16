import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns3,
  Copy,
  Database,
  ExternalLink,
  Filter,
  GitPullRequest,
  LayoutList,
  Link2,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Tag,
  User,
  X,
} from "lucide-react";
import { api } from "../api";
import { useFiltersStore, type SortKey } from "../store/useFiltersStore";
import { enqueueWorkItemsSync, useSyncQueueStore } from "../store/useSyncQueueStore";
import type { AllowedState, WorkItemDetail, WorkItemSummary } from "../types";
import { MultiSelect } from "./MultiSelect";
import { SingleSelect } from "./SingleSelect";
import type { TeamsDraft } from "./TeamsTab";
import { Tooltip } from "./Tooltip";
import { WorkItemsKanban } from "./WorkItemsKanban";

interface Props {
  onUseForPR: (item: WorkItemSummary) => void;
  onDraftTeams: (draft: TeamsDraft) => void;
}

const STATE_BADGES: Record<string, string> = {
  "In Progress": "bg-sky-500/15 text-sky-300 border-sky-500/30",
  New: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  Open: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  Ready: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  QA: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  Dependency: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  Blocked: "bg-rose-500/15 text-rose-300 border-rose-500/30",
};

const TRANSITIONS: AllowedState[] = ["New", "In Progress", "Ready", "QA"];

function parseTags(tags?: string | null): string[] {
  if (!tags) return [];
  return tags
    .split(";")
    .map((t) => t.trim())
    .filter(Boolean);
}

export function WorkItemsTab({ onUseForPR, onDraftTeams }: Props) {
  const [items, setItems] = useState<WorkItemSummary[]>([]);
  const [projectsQueried, setProjectsQueried] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | "BULK" | null>(null);

  const [syncProgress, setSyncProgress] = useState<{
    message: string;
    percent: number;
    projects: Record<string, number>;
  } | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const syncedIdsRef = useRef<Set<number>>(new Set());
  const syncHadErrorRef = useRef<boolean>(false);

  // Persisted multi-select filters via Zustand
  const {
    search,
    projectFilter,
    stateFilter,
    typeFilter,
    assigneeFilter,
    priorityFilter,
    tagFilter,
    iterationFilter,
    sortBy,
    workItemsViewMode,
    setSearch,
    setProjectFilter,
    setStateFilter,
    setTypeFilter,
    setAssigneeFilter,
    setPriorityFilter,
    setTagFilter,
    setIterationFilter,
    setSortBy,
    setWorkItemsViewMode,
    resetFilters,
  } = useFiltersStore();

  // Selection for copying IDs
  const [filtersOpen, setFiltersOpen] = useState(true);
  const activeFiltersCount =
    projectFilter.length +
    stateFilter.length +
    typeFilter.length +
    assigneeFilter.length +
    priorityFilter.length +
    tagFilter.length +
    iterationFilter.length;
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [resolvingRelations, setResolvingRelations] = useState(false);
  const [detail, setDetail] = useState<WorkItemDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const wiJob = useSyncQueueStore((s) => s.jobs.find((j) => j.kind === "work-items"));
  const isBgSyncing = wiJob?.status === "queued" || wiJob?.status === "running";
  const lastAppliedJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!wiJob) return;
    if (isBgSyncing) {
      setSyncProgress({
        message: wiJob.message,
        percent: wiJob.percent,
        projects: {},
      });
    } else if (wiJob.status === "completed" && wiJob.id !== lastAppliedJobIdRef.current) {
      lastAppliedJobIdRef.current = wiJob.id;
      setSyncProgress(null);
      const data = wiJob.payload as {
        items?: WorkItemSummary[];
        projects_queried?: string[];
        last_updated_at?: string;
      } | undefined;
      if (data?.items) {
        setItems(data.items);
        if (data.projects_queried) setProjectsQueried(data.projects_queried);
        setFromCache(false);
        setLastUpdatedAt(data.last_updated_at || new Date().toISOString());
      } else {
        loadInitial();
      }
    } else if (wiJob.status === "error") {
      setSyncProgress(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wiJob]);

  const streamSync = () => {
    setErrors([]);
    enqueueWorkItemsSync();
  };

  const loadInitial = async () => {
    setLoading(true);
    setErrors([]);
    try {
      const qs = new URLSearchParams({
        all_projects: "true",
        only_mine: "false",
        include_blocked_relations: "false",
      });
      const res = await fetch(`/api/work-items?${qs.toString()}`);
      if (!res.ok) throw new Error(`Error HTTP ${res.status}`);
      const data = await res.json();
      setItems(data.items || []);
      setProjectsQueried(data.projects_queried || []);
      setErrors(data.errors || []);
      setFromCache(!!data.from_cache);
      setLastUpdatedAt(data.last_updated_at || null);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : "Error cargando Work Items"]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInitial();
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
    };
  }, []);

  const copyText = async (text: string, marker: number | "BULK") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(marker);
      setTimeout(() => setCopiedId((curr) => (curr === marker ? null : curr)), 1500);
    } catch {
      // Clipboard API fallback ignored
    }
  };

  const filterOptions = useMemo(() => {
    const types = new Set<string>();
    const states = new Set<string>();
    const assignees = new Set<string>();
    const priorities = new Set<number>();
    const tags = new Set<string>();
    const iterations = new Set<string>();

    for (const it of items) {
      if (it.work_item_type) types.add(it.work_item_type);
      if (it.state) states.add(it.state);
      if (it.assigned_to) assignees.add(it.assigned_to);
      if (it.priority != null) priorities.add(it.priority);
      for (const tg of parseTags(it.tags)) tags.add(tg);
      if (it.iteration_path) iterations.add(it.iteration_path);
    }

    return {
      types: Array.from(types).sort(),
      states: Array.from(states).sort(),
      assignees: Array.from(assignees).sort((a, b) => a.localeCompare(b)),
      priorities: Array.from(priorities).sort((a, b) => a - b),
      tags: Array.from(tags).sort((a, b) => a.localeCompare(b)),
      iterations: Array.from(iterations).sort((a, b) => a.localeCompare(b)),
    };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((it) => {
      if (projectFilter.length > 0 && !projectFilter.includes(it.project)) return false;
      if (stateFilter.length > 0 && !stateFilter.includes(it.state)) return false;
      if (typeFilter.length > 0 && !typeFilter.includes(it.work_item_type)) return false;

      if (assigneeFilter.length > 0) {
        const key = it.assigned_to || "__UNASSIGNED__";
        if (!assigneeFilter.includes(key)) return false;
      }

      if (priorityFilter.length > 0 && !priorityFilter.includes(String(it.priority ?? ""))) {
        return false;
      }

      if (tagFilter.length > 0) {
        const itemTags = parseTags(it.tags);
        if (!tagFilter.some((tg) => itemTags.includes(tg))) return false;
      }

      if (iterationFilter.length > 0 && !iterationFilter.includes(it.iteration_path || "")) {
        return false;
      }

      if (q) {
        const matchId = String(it.id).includes(q);
        const matchTitle = it.title.toLowerCase().includes(q);
        const matchProj = it.project.toLowerCase().includes(q);
        const matchAssigned = (it.assigned_to || "").toLowerCase().includes(q);
        const matchTags = (it.tags || "").toLowerCase().includes(q);
        if (!matchId && !matchTitle && !matchProj && !matchAssigned && !matchTags) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === "id_desc") return b.id - a.id;
      if (sortBy === "id_asc") return a.id - b.id;
      if (sortBy === "priority_asc") return (a.priority ?? 99) - (b.priority ?? 99);
      if (sortBy === "state") return a.state.localeCompare(b.state);
      return (b.changed_date || "").localeCompare(a.changed_date || "");
    });
    return sorted;
  }, [
    items,
    projectFilter,
    stateFilter,
    typeFilter,
    assigneeFilter,
    priorityFilter,
    tagFilter,
    iterationFilter,
    search,
    sortBy,
  ]);

  const hasActiveFilters =
    search !== "" ||
    projectFilter.length > 0 ||
    stateFilter.length > 0 ||
    typeFilter.length > 0 ||
    assigneeFilter.length > 0 ||
    priorityFilter.length > 0 ||
    tagFilter.length > 0 ||
    iterationFilter.length > 0;

  const counts = useMemo(() => {
    return {
      total: filtered.length,
      inProgress: filtered.filter((i) => i.state === "In Progress").length,
      ready: filtered.filter((i) => i.state === "Ready").length,
      qa: filtered.filter((i) => i.state === "QA").length,
      blocked: filtered.filter((i) => i.state === "Blocked" || i.state === "Dependency").length,
      bugs: filtered.filter((i) => i.work_item_type.toLowerCase() === "bug").length,
    };
  }, [filtered]);

  const toggleSelectItem = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((it) => selectedIds.has(it.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const it of filtered) next.delete(it.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const it of filtered) next.add(it.id);
        return next;
      });
    }
  };

  const idsToCopy =
    selectedIds.size > 0
      ? Array.from(selectedIds)
      : filtered.map((i) => i.id);

  const targetScopeItems =
    selectedIds.size > 0
      ? items.filter((it) => selectedIds.has(it.id))
      : filtered;

  const blockedToResolve = targetScopeItems.filter(
    (it) => it.state === "Blocked" || it.state === "Dependency"
  );

  const handleResolveRelations = async () => {
    if (blockedToResolve.length === 0) return;
    setResolvingRelations(true);
    setErrors([]);
    try {
      const resolved = await api.resolveRelations(
        blockedToResolve.map((it) => ({ id: it.id, project: it.project }))
      );
      setItems((prev) =>
        prev.map((it) =>
          resolved[it.id] ? { ...it, related_items: resolved[it.id] } : it
        )
      );
    } catch (err) {
      setErrors([err instanceof Error ? err.message : "Error resolviendo bloqueos"]);
    } finally {
      setResolvingRelations(false);
    }
  };

  const handleDraftQaTeams = () => {
    const scope = targetScopeItems.slice(0, 30);
    if (scope.length === 0) return;
    const lines = scope.map(
      (it) => `- [${it.work_item_type} #${it.id}](${it.url}): ${it.title}`
    );
    const msg = [
      "Buen día equipo de QA,",
      "",
      "Se informa que los siguientes ítems han sido pasados al ambiente de QA para su validación:",
      "",
      ...lines,
      "",
      "Quedo atento a cualquier novedad o hallazgo.",
    ].join("\n");
    onDraftTeams({ target: "DEV_QA", message: msg });
  };

  const handleStateChange = async (id: number, newState: AllowedState) => {
    setUpdatingId(id);
    try {
      const updated = await api.updateWorkItemState(id, newState);
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, state: updated.state } : it)));
      if (detail?.id === id) {
        setDetail((prev) => (prev ? { ...prev, state: updated.state } : null));
      }
    } catch (err) {
      setErrors([err instanceof Error ? err.message : `Error actualizando #${id}`]);
    } finally {
      setUpdatingId(null);
    }
  };

  const openDetail = async (id: number) => {
    setDetailLoading(true);
    try {
      const d = await api.getWorkItemDetail(id);
      setDetail(d);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : `Error leyendo detalle #${id}`]);
    } finally {
      setDetailLoading(false);
    }
  };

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
              placeholder="Buscar #ID, título, asignado o tag..."
              className="w-80 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-9 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setFiltersOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-500"
            >
              <Filter className="h-3.5 w-3.5 text-indigo-400" />
              Filtros
              {activeFiltersCount > 0 && (
                <span className="rounded-full bg-indigo-600 px-1.5 py-0.2 font-mono text-[10px] font-bold text-white">
                  {activeFiltersCount}
                </span>
              )}
              {filtersOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {hasActiveFilters && (
              <Tooltip text="Restablece todos los filtros guardados a su valor por defecto">
                <button
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Limpiar filtros
                </button>
              </Tooltip>
            )}
            <Tooltip text="Encola la sincronización en vivo desde Azure Boards en background sin perder el progreso al cambiar de pestaña">
              <button
                onClick={streamSync}
                disabled={loading || isBgSyncing}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {loading || isBgSyncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                {isBgSyncing ? "Sincronizando..." : "Actualizar"}
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Granular Multi-Select Filters with Search */}
        {filtersOpen && (
          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-800/80 pt-3">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
              <Filter className="h-3.5 w-3.5" />
              Filtros:
            </span>

          <MultiSelect
            label="Proyecto"
            options={projectsQueried.map((p) => ({ value: p, label: p }))}
            selected={projectFilter}
            onChange={setProjectFilter}
            searchPlaceholder="Buscar proyecto..."
          />

          <MultiSelect
            label="Asignado"
            options={[
              { value: "__UNASSIGNED__", label: "Sin asignar" },
              ...filterOptions.assignees.map((a) => ({ value: a, label: a })),
            ]}
            selected={assigneeFilter}
            onChange={setAssigneeFilter}
            searchPlaceholder="Buscar persona..."
          />

          <MultiSelect
            label="Tipo"
            options={filterOptions.types.map((t) => ({ value: t, label: t }))}
            selected={typeFilter}
            onChange={setTypeFilter}
            searchPlaceholder="Buscar tipo..."
          />

          <MultiSelect
            label="Estado"
            options={filterOptions.states.map((s) => ({ value: s, label: s }))}
            selected={stateFilter}
            onChange={setStateFilter}
            searchPlaceholder="Buscar estado..."
          />

          {filterOptions.priorities.length > 0 && (
            <MultiSelect
              label="Prioridad"
              options={filterOptions.priorities.map((p) => ({ value: String(p), label: `P${p}` }))}
              selected={priorityFilter}
              onChange={setPriorityFilter}
              searchPlaceholder="Buscar prioridad..."
            />
          )}

          {filterOptions.tags.length > 0 && (
            <MultiSelect
              label="Tag"
              options={filterOptions.tags.map((t) => ({ value: t, label: t }))}
              selected={tagFilter}
              onChange={setTagFilter}
              searchPlaceholder="Buscar tag..."
            />
          )}

          {filterOptions.iterations.length > 0 && (
            <MultiSelect
              label="Iteración"
              options={filterOptions.iterations.map((it) => ({ value: it, label: it }))}
              selected={iterationFilter}
              onChange={setIterationFilter}
              searchPlaceholder="Buscar iteración..."
            />
          )}

          <SingleSelect
            label="Orden"
            searchable={false}
            value={sortBy}
            onChange={(val) => setSortBy(val as SortKey)}
            className="ml-auto w-48"
            dropdownWidthClass="w-56"
            options={[
              { value: "changed_desc", label: "Más recientes" },
              { value: "id_desc", label: "ID desc" },
              { value: "id_asc", label: "ID asc" },
              { value: "priority_asc", label: "Prioridad" },
              { value: "state", label: "Estado" },
            ]}
          />
        </div>
        )}
      </div>

      {/* Live Sync Progress Detail */}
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
            <div
              className="h-full rounded-full bg-indigo-500 transition-all duration-300"
              style={{ width: `${syncProgress.percent}%` }}
            />
          </div>
          {Object.keys(syncProgress.projects).length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {Object.entries(syncProgress.projects).map(([proj, cnt]) => (
                <span
                  key={proj}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200"
                >
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  {proj}: <strong>{cnt}</strong> ítems
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* KPI Pills */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            key: "ALL",
            label: "Total",
            count: counts.total,
            active: stateFilter.length === 0 && typeFilter.length === 0,
            onClick: () => {
              setStateFilter([]);
              setTypeFilter([]);
            },
          },
          {
            key: "In Progress",
            label: "In Progress",
            count: counts.inProgress,
            active: stateFilter.length === 1 && stateFilter[0] === "In Progress",
            onClick: () =>
              setStateFilter((prev) =>
                prev.length === 1 && prev[0] === "In Progress" ? [] : ["In Progress"]
              ),
          },
          {
            key: "Ready",
            label: "Ready",
            count: counts.ready,
            active: stateFilter.length === 1 && stateFilter[0] === "Ready",
            onClick: () =>
              setStateFilter((prev) => (prev.length === 1 && prev[0] === "Ready" ? [] : ["Ready"])),
          },
          {
            key: "QA",
            label: "QA",
            count: counts.qa,
            active: stateFilter.length === 1 && stateFilter[0] === "QA",
            onClick: () =>
              setStateFilter((prev) => (prev.length === 1 && prev[0] === "QA" ? [] : ["QA"])),
          },
          {
            key: "Blocked",
            label: "Blocked",
            count: counts.blocked,
            active: stateFilter.length === 1 && stateFilter[0] === "Blocked",
            onClick: () =>
              setStateFilter((prev) =>
                prev.length === 1 && prev[0] === "Blocked" ? [] : ["Blocked"]
              ),
          },
          {
            key: "BUGS",
            label: "Bugs",
            count: counts.bugs,
            active: typeFilter.length === 1 && typeFilter[0] === "Bug",
            onClick: () =>
              setTypeFilter((prev) => (prev.length === 1 && prev[0] === "Bug" ? [] : ["Bug"])),
          },
        ].map((card) => (
          <button
            key={card.key}
            onClick={card.onClick}
            className={`rounded-xl border p-3 text-left transition ${
              card.active
                ? "border-indigo-500 bg-indigo-500/10"
                : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
            }`}
          >
            <div className="text-xs text-slate-400">{card.label}</div>
            <div className="mt-1 text-xl font-semibold text-slate-100">{card.count}</div>
          </button>
        ))}
      </div>

      {errors.length > 0 && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          {errors.map((e, idx) => (
            <div key={idx}>{e}</div>
          ))}
        </div>
      )}

      {/* Counter, Cache Status & Selector + Bulk Copy */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          {filtered.length > 0 && (
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-slate-200">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
              Seleccionar visibles
            </label>
          )}
          <span>
            Mostrando <strong className="text-slate-200">{filtered.length}</strong> de{" "}
            <strong className="text-slate-200">{items.length}</strong> Work Items
          </span>
          {lastUpdatedAt && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-300">
              <Database className="h-3 w-3 text-emerald-400" />
              {fromCache ? "Caché SQLite" : "Sincronizado"} •{" "}
              {new Date(lastUpdatedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {blockedToResolve.length > 0 && (
            <Tooltip text="Consulta las relaciones de los ítems Blocked/Dependency visibles o seleccionados">
              <button
                onClick={handleResolveRelations}
                disabled={resolvingRelations}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
              >
                {resolvingRelations ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                Resolver bloqueos ({blockedToResolve.length})
              </button>
            </Tooltip>
          )}
          {targetScopeItems.length > 0 && (
            <Tooltip text="Genera el comunicado para el grupo DEV_QA solo con enlaces a Work Items">
              <button
                onClick={handleDraftQaTeams}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:text-indigo-300"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Avisar QA ({selectedIds.size > 0 ? selectedIds.size : filtered.length})
              </button>
            </Tooltip>
          )}
          {selectedIds.size > 0 && (
            <Tooltip text="Deselecciona todos los ítems marcados">
              <button
                onClick={() => setSelectedIds(new Set())}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600"
              >
                Limpiar selección ({selectedIds.size})
              </button>
            </Tooltip>
          )}
          {idsToCopy.length > 0 && (
            <Tooltip text="Copia los IDs al portapapeles separados por coma">
              <button
                onClick={() => copyText(idsToCopy.join(", "), "BULK")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:text-indigo-300"
              >
                {copiedId === "BULK" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    IDs copiados ({idsToCopy.length})
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    {selectedIds.size > 0
                      ? `Copiar seleccionados (${selectedIds.size})`
                      : `Copiar filtrados (${filtered.length})`}
                  </>
                )}
              </button>
            </Tooltip>
          )}

          {/* Lista / Kanban toggle */}
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => setWorkItemsViewMode("list")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                workItemsViewMode === "list"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
              title="Vista de lista"
            >
              <LayoutList className="h-3.5 w-3.5" />
              Lista
            </button>
            <button
              type="button"
              onClick={() => setWorkItemsViewMode("kanban")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                workItemsViewMode === "kanban"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
              title="Vista tablero Kanban"
            >
              <Columns3 className="h-3.5 w-3.5" />
              Kanban
            </button>
          </div>
        </div>
      </div>

      {/* List or Kanban */}
      {workItemsViewMode === "kanban" && !(loading && items.length === 0) && filtered.length > 0 ? (
        <WorkItemsKanban
          items={filtered}
          selectedIds={selectedIds}
          updatingId={updatingId}
          copiedId={copiedId}
          onToggleSelect={toggleSelectItem}
          onCopyId={(id) => copyText(String(id), id)}
          onOpenDetail={openDetail}
          onMoveState={handleStateChange}
          onUseForPR={onUseForPR}
        />
      ) : (
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-12 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
            Consultando Azure Boards...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">
            No se encontraron Work Items con los filtros actuales.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filtered.map((item) => {
              const itemTags = parseTags(item.tags);
              const isSelected = selectedIds.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`flex flex-col gap-3 p-4 transition md:flex-row md:items-center md:justify-between ${
                    isSelected ? "bg-indigo-500/10" : "hover:bg-slate-900/80"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectItem(item.id)}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-950 text-indigo-500"
                    />

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-300">
                          {item.project}
                        </span>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-indigo-400 hover:underline"
                        >
                          #{item.id}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <button
                          onClick={() => copyText(String(item.id), item.id)}
                          title={`Copiar ID ${item.id}`}
                          className="inline-flex items-center rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                        >
                          {copiedId === item.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                          {item.work_item_type.toLowerCase() === "bug" && (
                            <Bug className="h-3.5 w-3.5 text-rose-400" />
                          )}
                          {item.work_item_type}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                            STATE_BADGES[item.state] || "border-slate-700 bg-slate-800 text-slate-300"
                          }`}
                        >
                          {item.state}
                        </span>
                        {item.priority != null && (
                          <span className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                            P{item.priority}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950/80 px-2 py-0.5 text-xs text-slate-300">
                          <User className="h-3 w-3 text-indigo-400" />
                          {item.assigned_to || "Sin asignar"}
                        </span>
                      </div>

                      <button
                        onClick={() => openDetail(item.id)}
                        className="text-left text-sm font-medium text-slate-100 hover:text-indigo-300"
                      >
                        {item.title}
                      </button>

                      {(itemTags.length > 0 || item.iteration_path) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                          {item.iteration_path && (
                            <span className="rounded bg-slate-950 px-1.5 py-0.5 text-slate-400">
                              {item.iteration_path}
                            </span>
                          )}
                          {itemTags.map((tg) => (
                            <span
                              key={tg}
                              className="inline-flex items-center gap-1 rounded bg-indigo-500/10 px-1.5 py-0.5 text-indigo-300"
                            >
                              <Tag className="h-2.5 w-2.5" />
                              {tg}
                            </span>
                          ))}
                        </div>
                      )}

                      {item.related_items.length > 0 && (
                        <div className="mt-1 space-y-1 pl-2 text-xs text-amber-300/90">
                          {item.related_items.map((rel) => (
                            <div key={`${item.id}-${rel.id}`} className="flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                              <span>[{rel.relation_type}]</span>
                              <a href={rel.url} target="_blank" rel="noreferrer" className="font-mono underline">
                                #{rel.id}
                              </a>
                              <span>
                                ({rel.work_item_type} - {rel.state}): {rel.title}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <SingleSelect
                      placeholder="Mover a..."
                      searchable={false}
                      disabled={updatingId === item.id}
                      value={TRANSITIONS.includes(item.state as AllowedState) ? item.state : ""}
                      onChange={(val) => handleStateChange(item.id, val as AllowedState)}
                      className="w-36"
                      dropdownWidthClass="w-44"
                      options={TRANSITIONS.map((st) => ({ value: st, label: st }))}
                    />

                    <button
                      onClick={() => onUseForPR(item)}
                      title="Vincular este Work Item en un Pull Request"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
                    >
                      <GitPullRequest className="h-3.5 w-3.5" />
                      Crear PR
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Detail Modal */}
      {(detail || detailLoading) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            {detailLoading && !detail ? (
              <div className="flex items-center justify-center gap-2 py-10 text-slate-300">
                <Loader2 className="h-5 w-5 animate-spin" />
                Cargando detalle...
              </div>
            ) : detail ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span>{detail.project}</span>
                      <span>•</span>
                      <span>#{detail.id}</span>
                      <span>•</span>
                      <span>{detail.work_item_type}</span>
                      <span>•</span>
                      <span className="text-indigo-300">{detail.state}</span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1 text-slate-300">
                        <User className="h-3 w-3 text-indigo-400" />
                        {detail.assigned_to || "Sin asignar"}
                      </span>
                    </div>
                    <h3 className="mt-1 text-lg font-semibold text-slate-100">{detail.title}</h3>
                  </div>
                  <button
                    onClick={() => setDetail(null)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {detail.related_items && detail.related_items.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                    <div className="font-semibold uppercase tracking-wide text-amber-300">
                      Ítems Relacionados ({detail.related_items.length})
                    </div>
                    {detail.related_items.map((rel) => (
                      <div key={rel.id} className="flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span>[{rel.relation_type}]</span>
                        <a href={rel.url} target="_blank" rel="noreferrer" className="font-mono underline">
                          #{rel.id}
                        </a>
                        <span>
                          ({rel.work_item_type} - {rel.state}): {rel.title}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {detail.description && (
                  <div>
                    <h4 className="mb-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">Descripción</h4>
                    <div
                      className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm text-slate-200"
                      dangerouslySetInnerHTML={{ __html: detail.description }}
                    />
                  </div>
                )}

                {detail.acceptance_criteria && (
                  <div>
                    <h4 className="mb-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                      Criterios de Aceptación
                    </h4>
                    <div
                      className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm text-slate-200"
                      dangerouslySetInnerHTML={{ __html: detail.acceptance_criteria }}
                    />
                  </div>
                )}

                {detail.repro_steps && (
                  <div>
                    <h4 className="mb-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                      Pasos de Reproducción
                    </h4>
                    <div
                      className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm text-slate-200"
                      dangerouslySetInnerHTML={{ __html: detail.repro_steps }}
                    />
                  </div>
                )}

                <div className="flex items-center justify-end gap-3 pt-2">
                  <a
                    href={detail.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
                  >
                    Abrir en Azure DevOps
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
