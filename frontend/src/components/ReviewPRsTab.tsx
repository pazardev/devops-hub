import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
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
  Settings,
  Share2,
  ThumbsUp,
  User,
  X,
} from "lucide-react";
import { api } from "../api";
import { enqueueReviewsSync, useSyncQueueStore } from "../store/useSyncQueueStore";
import { ResolveConflictsButton } from "./ConflictResolver";
import { useUIStore } from "../store/useUIStore";
import type { PRReviewItem, PRVoteValue, ReviewNotificationSettings } from "../types";
import { MultiSelect } from "./MultiSelect";
import { SingleSelect } from "./SingleSelect";
import { Switch } from "./Switch";
import { Tooltip } from "./Tooltip";
import { playAlertTone } from "../utils/sound";

interface Props {
  onOpenSettings?: () => void;
}

const VOTE_LABELS: Record<number, { text: string; cls: string }> = {
  10: { text: "Aprobado", cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300" },
  5: { text: "Aprobado c/sug.", cls: "border-teal-500/30 bg-teal-500/15 text-teal-300" },
  0: { text: "Sin mi voto", cls: "border-slate-700 bg-slate-800 text-slate-300" },
  [-5]: { text: "En espera", cls: "border-amber-500/30 bg-amber-500/15 text-amber-300" },
  [-10]: { text: "Rechazado", cls: "border-rose-500/30 bg-rose-500/15 text-rose-300" },
};

export function ReviewPRsTab({ onOpenSettings }: Props) {
  const [items, setItems] = useState<PRReviewItem[]>([]);
  const [myName, setMyName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [votingId, setVotingId] = useState<number | null>(null);
  const [voteFeedback, setVoteFeedback] = useState<{ id: number; ok: boolean; msg: string } | null>(
    null
  );

  const [syncProgress, setSyncProgress] = useState<{
    message: string;
    percent: number;
    details: string[];
  } | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [repoFilter, setRepoFilter] = useState<string[]>([]);
  const [creatorFilter, setCreatorFilter] = useState<string[]>([]);
  const [targetFilter, setTargetFilter] = useState<string[]>([]);
  const [voteFilter, setVoteFilter] = useState<"ALL" | "PENDING" | "APPROVED" | "DRAFT">("ALL");
  const [hideDrafts, setHideDrafts] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkApproving, setBulkApproving] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [togglingAutoApprove, setTogglingAutoApprove] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const activeFiltersCount =
    repoFilter.length +
    creatorFilter.length +
    targetFilter.length +
    (hideDrafts ? 1 : 0);

  // Always-on auto-refresh using configurable interval with live countdown
  const REFRESH_INTERVAL_SEC = useUIStore((s) => s.refreshIntervalSeconds) || 30;
  const [secondsLeft, setSecondsLeft] = useState(REFRESH_INTERVAL_SEC);

  useEffect(() => {
    setSecondsLeft(REFRESH_INTERVAL_SEC);
  }, [REFRESH_INTERVAL_SEC]);

  // Notification settings & newly-discovered PR alerts
  const [notifSettings, setNotifSettings] = useState<ReviewNotificationSettings | null>(null);
  const [newPRAlerts, setNewPRAlerts] = useState<PRReviewItem[]>([]);
  const knownPrIdsRef = useRef<Set<number> | null>(null);
  const notifSettingsRef = useRef<ReviewNotificationSettings | null>(null);

  useEffect(() => {
    notifSettingsRef.current = notifSettings;
  }, [notifSettings]);

  const reviewJob = useSyncQueueStore((s) => s.jobs.find((j) => j.kind === "reviews"));
  const isBgReviewSyncing = reviewJob?.status === "queued" || reviewJob?.status === "running";
  const lastAppliedReviewJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!reviewJob) return;
    if (isBgReviewSyncing) {
      setSyncProgress({
        message: reviewJob.message,
        percent: reviewJob.percent,
        details: [],
      });
    } else if (
      reviewJob.status === "completed" &&
      reviewJob.id !== lastAppliedReviewJobIdRef.current
    ) {
      lastAppliedReviewJobIdRef.current = reviewJob.id;
      setSyncProgress(null);
      const data = reviewJob.payload as {
        items?: PRReviewItem[];
        my_display_name?: string;
        last_updated_at?: string;
      } | undefined;
      if (data?.items) {
        setItems(data.items);
        if (data.my_display_name) setMyName(data.my_display_name);
        setFromCache(false);
        setLastUpdatedAt(data.last_updated_at || new Date().toISOString());
      }
    } else if (reviewJob.status === "error") {
      setSyncProgress(null);
    }
  }, [reviewJob, isBgReviewSyncing]);

  const evaluateNewPRNotifications = (incoming: PRReviewItem[]) => {
    const known = knownPrIdsRef.current;
    if (known === null) {
      knownPrIdsRef.current = new Set(incoming.map((p) => p.id));
      return;
    }

    const newlyArrived = incoming.filter((p) => !known.has(p.id));
    for (const p of incoming) known.add(p.id);
    if (newlyArrived.length === 0) return;

    const cfg = notifSettingsRef.current;
    if (!cfg || !cfg.enabled) return;

    const matching =
      cfg.notify_mode === "all"
        ? newlyArrived
        : newlyArrived.filter((p) => cfg.watched_creators.includes(p.created_by));

    if (matching.length === 0) return;

    setNewPRAlerts((prev) => {
      const seen = new Set(prev.map((x) => x.id));
      return [...matching.filter((m) => !seen.has(m.id)), ...prev];
    });

    if (cfg.sound_enabled) {
      playAlertTone();
    }

    if (
      cfg.browser_notifications &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      const summary = matching
        .slice(0, 3)
        .map((p) => `#${p.id} (${p.repo_name}) - ${p.created_by}`)
        .join("\n");
      new Notification(
        `${matching.length} nuevo(s) PR(s) por revisar`,
        { body: summary }
      );
    }
  };

  const streamSync = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    setLoading(true);
    setError(null);
    setFromCache(false);
    setSyncProgress({
      message: "Iniciando consulta de Pull Requests para revisión...",
      percent: 5,
      details: [],
    });

    const es = new EventSource("/api/prs/reviews/stream?include_mine=false");
    eventSourceRef.current = es;

    es.addEventListener("init", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data);
      setSyncProgress({
        message: data.message || "Iniciando...",
        percent: data.percent || 10,
        details: [],
      });
    });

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
      const nextItems: PRReviewItem[] = data.items || [];
      setItems(nextItems);
      evaluateNewPRNotifications(nextItems);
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
      const res = await api.getReviewPRs({ includeMine: false, cacheOnly: true });
      if (!res.last_updated_at) {
        streamSync();
        return;
      }
      const cachedItems: PRReviewItem[] = res.items || [];
      knownPrIdsRef.current = new Set(cachedItems.map((p) => p.id));
      setItems(cachedItems);
      setMyName(res.my_display_name || null);
      setFromCache(!!res.from_cache);
      setLastUpdatedAt(res.last_updated_at);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando PRs para revisión");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api
      .getReviewNotificationSettings()
      .then((cfg) => setNotifSettings(cfg))
      .catch(() => {});
    loadInitial();
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
    };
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

  const scopedItems = useMemo(() => {
    if (notifSettings?.notify_mode === "selected" && notifSettings.watched_creators.length > 0) {
      return items.filter((it) => notifSettings.watched_creators.includes(it.created_by));
    }
    return items;
  }, [items, notifSettings]);

  const options = useMemo(() => {
    const repos = new Set<string>();
    const hasConfigured =
      notifSettings?.notify_mode === "selected" && notifSettings.watched_creators.length > 0;
    const creators = new Set<string>(hasConfigured ? notifSettings.watched_creators : []);
    const targets = new Set<string>();
    for (const it of scopedItems) {
      if (it.repo_name) repos.add(it.repo_name);
      if (!hasConfigured && it.created_by) creators.add(it.created_by);
      if (it.target_branch) targets.add(it.target_branch);
    }
    return {
      repos: Array.from(repos).sort().map((r) => ({ value: r, label: r })),
      creators: Array.from(creators).sort((a, b) => a.localeCompare(b)).map((c) => ({ value: c, label: c })),
      targets: Array.from(targets).sort().map((t) => ({ value: t, label: t })),
    };
  }, [scopedItems, notifSettings]);

  const baseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedItems.filter((it) => {
      if (hideDrafts && it.is_draft) return false;
      if (repoFilter.length > 0 && !repoFilter.includes(it.repo_name)) return false;
      if (creatorFilter.length > 0 && !creatorFilter.includes(it.created_by)) return false;
      if (targetFilter.length > 0 && !targetFilter.includes(it.target_branch)) return false;

      if (q) {
        const hit =
          String(it.id).includes(q) ||
          it.title.toLowerCase().includes(q) ||
          it.repo_name.toLowerCase().includes(q) ||
          it.created_by.toLowerCase().includes(q) ||
          it.source_branch.toLowerCase().includes(q) ||
          it.target_branch.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [scopedItems, hideDrafts, repoFilter, creatorFilter, targetFilter, search]);

  const filtered = useMemo(() => {
    return baseFiltered.filter((it) => {
      if (voteFilter === "PENDING" && it.my_vote !== 0) return false;
      if (voteFilter === "APPROVED" && it.my_vote < 5) return false;
      if (voteFilter === "DRAFT" && !it.is_draft) return false;
      return true;
    });
  }, [baseFiltered, voteFilter]);

  const counts = useMemo(() => {
    return {
      total: baseFiltered.length,
      pending: baseFiltered.filter((i) => i.my_vote === 0 && !i.is_draft).length,
      approved: baseFiltered.filter((i) => i.my_vote >= 5).length,
      drafts: baseFiltered.filter((i) => i.is_draft).length,
    };
  }, [baseFiltered]);

  const hasActiveFilters =
    search !== "" ||
    repoFilter.length > 0 ||
    creatorFilter.length > 0 ||
    targetFilter.length > 0 ||
    voteFilter !== "ALL" ||
    hideDrafts;

  const resetFilters = () => {
    setSearch("");
    setRepoFilter([]);
    setCreatorFilter([]);
    setTargetFilter([]);
    setVoteFilter("ALL");
    setHideDrafts(false);
  };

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
    filtered.length > 0 && filtered.every((pr) => selectedIds.has(pr.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const pr of filtered) next.delete(pr.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const pr of filtered) next.add(pr.id);
        return next;
      });
    }
  };

  const targetScopePRs =
    selectedIds.size > 0
      ? items.filter((pr) => selectedIds.has(pr.id))
      : filtered;

  const handleVote = async (prId: number, vote: PRVoteValue) => {
    setVotingId(prId);
    setVoteFeedback(null);
    try {
      const res = await api.votePR(prId, vote);
      if (res.success) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === prId ? { ...it, my_vote: res.my_vote_code ?? it.my_vote } : it
          )
        );
        setVoteFeedback({
          id: prId,
          ok: true,
          msg: `PR #${prId} actualizado (${vote}).`,
        });
      } else {
        setVoteFeedback({
          id: prId,
          ok: false,
          msg: res.error || `Error votando PR #${prId}`,
        });
      }
    } catch (err) {
      setVoteFeedback({
        id: prId,
        ok: false,
        msg: err instanceof Error ? err.message : `Error votando PR #${prId}`,
      });
    } finally {
      setVotingId(null);
    }
  };

  const handleBulkApprove = async () => {
    const ids = items.filter((pr) => selectedIds.has(pr.id)).map((pr) => pr.id);
    if (ids.length === 0 || bulkApproving) return;
    setBulkApproving(true);
    setVoteFeedback(null);

    let okCount = 0;
    const failedIds: number[] = [];
    const succeededIds = new Set<number>();

    try {
      for (let idx = 0; idx < ids.length; idx++) {
        const prId = ids[idx];
        setBulkProgress(`Aprobando ${idx + 1}/${ids.length}...`);
        setVotingId(prId);
        try {
          const res = await api.votePR(prId, "approve");
          if (res.success) {
            okCount++;
            succeededIds.add(prId);
            setItems((prev) =>
              prev.map((it) =>
                it.id === prId ? { ...it, my_vote: res.my_vote_code ?? 10 } : it
              )
            );
          } else {
            failedIds.push(prId);
          }
        } catch {
          failedIds.push(prId);
        }
      }

      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of succeededIds) next.delete(id);
        return next;
      });

      setVoteFeedback({
        id: ids[0],
        ok: failedIds.length === 0,
        msg:
          failedIds.length === 0
            ? `${okCount} PR(s) aprobados correctamente.`
            : `${okCount} PR(s) aprobados; fallaron: ${failedIds.map((id) => `#${id}`).join(", ")}.`,
      });
    } finally {
      setVotingId(null);
      setBulkApproving(false);
      setBulkProgress(null);
    }
  };

  const handleToggleAutoApprove = async (checked: boolean) => {
    setTogglingAutoApprove(true);
    setVoteFeedback(null);
    try {
      const current: ReviewNotificationSettings = notifSettings ?? {
        enabled: true,
        notify_mode: "selected",
        watched_creators: [],
        browser_notifications: true,
        sound_enabled: false,
      };
      const saved = await api.saveReviewNotificationSettings({
        ...current,
        auto_approve_enabled: checked,
      });
      setNotifSettings(saved);

      if (checked) {
        const eligible = items.filter((p) => {
          if (p.is_draft || p.merge_status === "conflicts" || p.my_vote !== 0) return false;
          const validTarget =
            p.target_branch === "develop" || p.target_branch.startsWith("release/");
          if (!validTarget) return false;
          if (saved.notify_mode === "all") return true;
          return saved.watched_creators.some(
            (c) => c.toLowerCase() === p.created_by.toLowerCase()
          );
        });
        let approved = 0;
        for (const pr of eligible) {
          try {
            const res = await api.votePR(pr.id, "approve");
            if (res.success) {
              approved++;
              setItems((prev) =>
                prev.map((it) =>
                  it.id === pr.id ? { ...it, my_vote: res.my_vote_code ?? 10 } : it
                )
              );
            }
          } catch {
            // continue with next PR
          }
        }
        setVoteFeedback({
          id: eligible[0]?.id ?? 0,
          ok: true,
          msg:
            approved > 0
              ? `Auto-aprobador activado: ${approved} PR(s) elegibles aprobados.`
              : "Auto-aprobador activado (creadores configurados, sin Draft/conflictos hacia develop o release/*).",
        });
      }
    } catch (err) {
      setVoteFeedback({
        id: 0,
        ok: false,
        msg: err instanceof Error ? err.message : "Error guardando auto-aprobador",
      });
    } finally {
      setTogglingAutoApprove(false);
    }
  };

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
                placeholder="Buscar #ID, título, repo, rama o creador..."
                className="w-80 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-9 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {myName && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs text-slate-300">
                <User className="h-3.5 w-3.5 text-indigo-400" />
                Excluyendo PRs de <strong>{myName}</strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Tooltip text="Aprueba automáticamente PRs sin Draft ni conflictos hacia develop o release/* de los creadores configurados en Notificaciones">
              <div
                className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition ${
                  notifSettings?.auto_approve_enabled
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                    : "border-slate-700 bg-slate-950 text-slate-300"
                }`}
              >
                <Switch
                  size="sm"
                  checked={Boolean(notifSettings?.auto_approve_enabled)}
                  onChange={handleToggleAutoApprove}
                  disabled={togglingAutoApprove}
                  label="Auto-aprobador"
                />
                <span className="font-medium">Auto-aprobador</span>
              </div>
            </Tooltip>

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

            {onOpenSettings && (
              <Tooltip text="Configurar alertas de nuevos PRs por persona en SQLite">
                <button
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300"
                >
                  <Settings className="h-3.5 w-3.5" />
                  {notifSettings?.enabled
                    ? notifSettings.notify_mode === "all"
                      ? "Notif: Todas"
                      : `Notif: ${notifSettings.watched_creators.length}`
                    : "Notif: Off"}
                </button>
              </Tooltip>
            )}

            <Tooltip text="Encola en background la consulta en vivo de PRs activos sin perder el progreso al cambiar de pestaña">
              <button
                onClick={() => {
                  setSecondsLeft(REFRESH_INTERVAL_SEC);
                  enqueueReviewsSync();
                }}
                disabled={loading || isBgReviewSyncing}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {loading || isBgReviewSyncing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                {isBgReviewSyncing ? "Sincronizando..." : "Actualizar"}
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Multi-select filters */}
        {filtersOpen && (
          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-800/80 pt-3">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
              <Filter className="h-3.5 w-3.5" />
              Filtros:
            </span>

          <MultiSelect
            label="Repositorio"
            options={options.repos}
            selected={repoFilter}
            onChange={setRepoFilter}
            searchPlaceholder="Buscar repo..."
          />

          <MultiSelect
            label="Creador"
            options={options.creators}
            selected={creatorFilter}
            onChange={setCreatorFilter}
            searchPlaceholder="Buscar creador..."
          />

          <MultiSelect
            label="Rama destino"
            options={options.targets}
            selected={targetFilter}
            onChange={setTargetFilter}
            searchPlaceholder="Buscar rama..."
          />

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

      {newPRAlerts.length > 0 && (
        <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
              <BellRing className="h-4 w-4 text-emerald-400" />
              Se encontraron {newPRAlerts.length} nuevo(s) PR(s) por revisar
            </div>
            <button
              onClick={() => setNewPRAlerts([])}
              className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
              title="Descartar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-1">
            {newPRAlerts.map((pr) => (
              <div key={`alert-${pr.id}`} className="flex flex-wrap items-center gap-2 text-xs text-emerald-100">
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-medium">{pr.repo_name}</span>
                <a href={pr.url} target="_blank" rel="noreferrer" className="font-mono underline">
                  #{pr.id}
                </a>
                <span>• {pr.created_by}</span>
                <span className="truncate opacity-90">— {pr.title}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Sync Progress Card */}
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
          {syncProgress.details.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {syncProgress.details.map((d, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-200"
                >
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  {d}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { key: "ALL" as const, label: "Total para revisar", count: counts.total },
          { key: "PENDING" as const, label: "Sin mi voto", count: counts.pending },
          { key: "APPROVED" as const, label: "Aprobados por mí", count: counts.approved },
          { key: "DRAFT" as const, label: "Borradores (Draft)", count: counts.drafts },
        ].map((card) => (
          <button
            key={card.key}
            onClick={() => setVoteFilter((prev) => (prev === card.key ? "ALL" : card.key))}
            className={`rounded-xl border p-3 text-left transition ${
              voteFilter === card.key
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

      {voteFeedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${
            voteFeedback.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {voteFeedback.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          {voteFeedback.msg}
        </div>
      )}

      {/* Counter, Cache Badge & Selection/Copy Actions */}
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
            <strong className="text-slate-200">{items.length}</strong> PRs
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
          {selectedIds.size > 0 && (
            <>
              <Tooltip text="Aprueba todos los Pull Requests seleccionados">
                <button
                  onClick={handleBulkApprove}
                  disabled={bulkApproving || votingId !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {bulkApproving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  {bulkApproving
                    ? bulkProgress || "Aprobando..."
                    : `Aprobar seleccionados (${selectedIds.size})`}
                </button>
              </Tooltip>
              <button
                onClick={() => setSelectedIds(new Set())}
                disabled={bulkApproving}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600 disabled:opacity-50"
              >
                Limpiar selección ({selectedIds.size})
              </button>
            </>
          )}
          {targetScopePRs.length > 0 && (
            <>
              <Tooltip text="Copia únicamente las URLs de los PRs (una por línea)">
                <button
                  onClick={() =>
                    copyText(targetScopePRs.map((p) => p.url).join("\n"), "URLS")
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:text-indigo-300"
                >
                  {copiedKey === "URLS" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      URLs copiadas ({targetScopePRs.length})
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copiar URLs ({targetScopePRs.length})
                    </>
                  )}
                </button>
              </Tooltip>
              <Tooltip text="Copia lista formateada (repo, #ID, título y URL) para compartir por Teams">
                <button
                  onClick={() => {
                    const text = targetScopePRs
                      .map(
                        (p) =>
                          `- ${p.repo_name} | #${p.id} (${p.source_branch} -> ${p.target_branch}): ${p.title}\n  ${p.url}`
                      )
                      .join("\n");
                    copyText(text, "SHARE");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25"
                >
                  {copiedKey === "SHARE" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Resumen copiado ({targetScopePRs.length})
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" />
                      Copiar para compartir ({targetScopePRs.length})
                    </>
                  )}
                </button>
              </Tooltip>
            </>
          )}
        </div>
      </div>

      {/* PR List */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-12 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
            Consultando Pull Requests en Azure DevOps...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">
            No se encontraron Pull Requests con los filtros actuales.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filtered.map((pr) => {
              const voteMeta = VOTE_LABELS[pr.my_vote] || VOTE_LABELS[0];
              const isApproved = pr.my_vote >= 5;
              const isSelected = selectedIds.has(pr.id);
              return (
                <div
                  key={pr.id}
                  className={`flex flex-col gap-3 p-4 transition md:flex-row md:items-center md:justify-between ${
                    isSelected ? "bg-indigo-500/10" : "hover:bg-slate-900/80"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(pr.id)}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-950 text-indigo-500"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-200">
                          {pr.repo_name}
                        </span>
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
                          {copiedKey === `pr-${pr.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      <span className="font-mono text-xs text-slate-300">
                        {pr.source_branch} <span className="text-slate-500">→</span> {pr.target_branch}
                      </span>
                      {pr.is_draft && (
                        <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300">
                          Draft
                        </span>
                      )}
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${voteMeta.cls}`}>
                        {voteMeta.text}
                      </span>
                      {pr.merge_status === "conflicts" && (
                        <ResolveConflictsButton compact pr={pr} onResolved={() => enqueueReviewsSync()} />
                      )}
                    </div>

                    <a
                      href={pr.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block text-sm font-medium text-slate-100 hover:text-indigo-300"
                    >
                      {pr.title}
                    </a>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3 w-3 text-indigo-400" />
                        {pr.created_by}
                      </span>
                      {pr.creation_date && (
                        <span>{new Date(pr.creation_date).toLocaleString()}</span>
                      )}
                      {pr.reviewers.length > 0 && (
                        <span>
                          • {pr.reviewers.filter((r) => r.vote >= 5).length}/{pr.reviewers.length}{" "}
                          aprobaciones
                        </span>
                      )}
                    </div>
                  </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Tooltip text="Aprobar este Pull Request (az repos pr set-vote --vote approve)">
                      <button
                        onClick={() => handleVote(pr.id, "approve")}
                        disabled={votingId === pr.id || isApproved}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          isApproved
                            ? "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 opacity-80"
                            : "bg-emerald-600 text-white hover:bg-emerald-500"
                        } disabled:cursor-not-allowed`}
                      >
                        {votingId === pr.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ThumbsUp className="h-3.5 w-3.5" />
                        )}
                        {isApproved ? "Aprobado" : "Aprobar"}
                      </button>
                    </Tooltip>

                    <SingleSelect
                      placeholder="Otro voto..."
                      searchable={false}
                      disabled={votingId === pr.id}
                      value=""
                      onChange={(val) => {
                        if (val) handleVote(pr.id, val as PRVoteValue);
                      }}
                      className="w-40"
                      dropdownWidthClass="w-56"
                      options={[
                        { value: "approve-with-suggestions", label: "Aprobar con sugerencias" },
                        { value: "wait-for-author", label: "Esperar al autor" },
                        { value: "reject", label: "Rechazar" },
                        { value: "reset", label: "Quitar mi voto" },
                      ]}
                    />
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
