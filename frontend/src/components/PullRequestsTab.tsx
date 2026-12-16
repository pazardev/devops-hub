import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { api } from "../api";
import {
  enqueuePRCreate,
  enqueuePRDiscoverSync,
  useSyncQueueStore,
  type PRCreateJobMeta,
} from "../store/useSyncQueueStore";
import type {
  CreatedPRResult,
  PRCandidate,
  PRCreateItem,
  PRMode,
  RepoInfo,
  WorkItemSummary,
} from "../types";
import { MultiSelect } from "./MultiSelect";
import { RepoBranchesModal } from "./RepoBranchesModal";
import { Switch } from "./Switch";
import type { TeamsDraft } from "./TeamsTab";
import { Tooltip } from "./Tooltip";

interface Props {
  preselectedWorkItem: WorkItemSummary | null;
  onDraftTeams: (draft: TeamsDraft) => void;
}

/** Create jobs whose follow-up re-scan was already triggered (survives tab remounts). */
const rescannedCreateJobIds = new Set<string>();

const MODE_LABELS: { value: PRMode; label: string; desc: string }[] = [
  { value: "feature", label: "Feature → develop", desc: "Rama de trabajo actual hacia develop" },
  { value: "qa", label: "Paso a QA (develop → release/*)", desc: "Integra develop a la última release/* o versión indicada" },
  { value: "prod", label: "Paso a PROD (release/* → main)", desc: "Promueve última release/* o versión indicada a main" },
  { value: "sync-main", label: "Sync main → develop", desc: "Backport de hotfixes desde main hacia develop" },
  { value: "sync-release", label: "Sync release/* → develop", desc: "Backport desde release/* hacia develop" },
];

export function PullRequestsTab({ preselectedWorkItem, onDraftTeams }: Props) {
  const [mode, setMode] = useState<PRMode>("feature");
  const [version, setVersion] = useState("");
  const [repos, setRepos] = useState<RepoInfo[]>([]);
  const [selectedRepos, setSelectedRepos] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<PRCandidate[]>([]);
  const [checkedRepos, setCheckedRepos] = useState<Record<string, boolean>>({});
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [workItemIdsText, setWorkItemIdsText] = useState("");
  const [discovering, setDiscovering] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<CreatedPRResult[]>([]);
  const [teamsMessage, setTeamsMessage] = useState("");
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [onlyEligible, setOnlyEligible] = useState(false);
  const [branchesRepo, setBranchesRepo] = useState<{ repoPath: string; repoName: string } | null>(null);
  const [scanProgress, setScanProgress] = useState<{
    message: string;
    percent: number;
    repos: { repo: string; note: string; eligible: boolean }[];
  } | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const isFirstModeRenderRef = useRef(true);

  useEffect(() => {
    api.getRepos().then(setRepos).catch(() => {});
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
    };
  }, []);

  useEffect(() => {
    if (isFirstModeRenderRef.current) {
      isFirstModeRenderRef.current = false;
    } else {
      setTitle("");
      setDescription("");
      setWorkItemIdsText("");
      setCandidates([]);
      setCheckedRepos({});
      setResults([]);
      setTeamsMessage("");
      setError(null);
    }
    handleDiscover(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (preselectedWorkItem) {
      setWorkItemIdsText(String(preselectedWorkItem.id));
      setTitle(`feat(#${preselectedWorkItem.id}): ${preselectedWorkItem.title}`);
    }
  }, [preselectedWorkItem]);

  const buildAutoMetadata = (list: PRCandidate[], currentMode: PRMode) => {
    if (list.length === 0) return null;

    const wiSet = new Set<number>();
    const allCommits: string[] = [];
    const descSections: string[] = [];

    for (const c of list) {
      for (const wid of c.detected_work_items || []) wiSet.add(wid);
      const commits = c.commits || [];
      for (const msg of commits) allCommits.push(msg);

      if (commits.length > 0) {
        descSections.push(
          `**${c.repo_name}** (\`${c.source_branch}\` -> \`${c.target_branch}\`):\n` +
            commits.map((m) => `- ${m}`).join("\n")
        );
      } else {
        descSections.push(
          `**${c.repo_name}** (\`${c.source_branch}\` -> \`${c.target_branch}\`)`
        );
      }
    }

    let autoTitle = "";
    if (currentMode === "feature") {
      autoTitle =
        allCommits[0] ||
        (list[0].source_branch ? `feat: ${list[0].source_branch}` : "");
    } else if (currentMode === "qa") {
      const target = list[0].target_branch || "release/*";
      autoTitle = `chore(release): paso a QA ${target}`;
    } else if (currentMode === "prod") {
      const source = list[0].source_branch || "release/*";
      autoTitle = `chore(release): paso a PROD ${source} -> main`;
    } else if (currentMode === "sync-main") {
      autoTitle = "chore(sync): sincronizar develop con main";
    } else if (currentMode === "sync-release") {
      const source = list[0].source_branch || "release/*";
      autoTitle = `chore(sync): sincronizar develop con ${source}`;
    }

    const autoDescription =
      descSections.length > 0
        ? `### Cambios incluidos\n\n${descSections.join("\n\n")}`
        : "";

    return {
      title: autoTitle,
      workItems: Array.from(wiSet).join(", "),
      description: autoDescription,
    };
  };

  const prJob = useSyncQueueStore((s) =>
    s.jobs.find(
      (j) =>
        j.kind === "pull-requests" &&
        (j.dedupeKey?.startsWith(`sync:pr:${mode}:`) ?? false)
    )
  );
  const isBgDiscovering = prJob?.status === "queued" || prJob?.status === "running";
  const lastAppliedPrJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!prJob) {
      setScanProgress(null);
      return;
    }
    if (isBgDiscovering) {
      const meta = (prJob.progressMeta || {}) as {
        repos?: { repo: string; note: string; eligible: boolean }[];
        candidates?: PRCandidate[];
      };
      const reposProgress = Array.isArray(meta.repos) ? meta.repos : [];
      setScanProgress({
        message: prJob.message,
        percent: prJob.percent,
        repos: reposProgress,
      });

      const partial = Array.isArray(meta.candidates) ? meta.candidates : [];
      if (partial.length > 0) {
        setCandidates((prev) => {
          const map = new Map(prev.map((c) => [c.repo_path, c]));
          for (const c of partial) {
            map.set(c.repo_path, c);
          }
          return Array.from(map.values());
        });
        setCheckedRepos((prev) => {
          const next = { ...prev };
          for (const c of partial) {
            if (!c.eligible) {
              next[c.repo_path] = false;
            } else if (!(c.repo_path in next)) {
              next[c.repo_path] = true;
            }
          }
          return next;
        });
      }
    } else if (prJob.status === "completed" && prJob.id !== lastAppliedPrJobIdRef.current) {
      lastAppliedPrJobIdRef.current = prJob.id;
      setScanProgress(null);
      const data = prJob.payload as {
        items?: PRCandidate[];
        last_updated_at?: string;
      } | undefined;
      if (data?.items) {
        const list = data.items;
        setCandidates(list);
        setCheckedRepos((prev) => {
          const nextChecked: Record<string, boolean> = {};
          for (const c of list) {
            if (!c.eligible) {
              nextChecked[c.repo_path] = false;
            } else if (c.repo_path in prev) {
              nextChecked[c.repo_path] = prev[c.repo_path];
            } else {
              nextChecked[c.repo_path] = true;
            }
          }
          return nextChecked;
        });
        const eligibleList = list.filter((c) => c.eligible);
        const auto = buildAutoMetadata(eligibleList.length > 0 ? eligibleList : list, mode);
        if (auto) {
          if (!title.trim() && auto.title) setTitle(auto.title);
          if (!workItemIdsText.trim() && auto.workItems) setWorkItemIdsText(auto.workItems);
          if (!description.trim() && auto.description) setDescription(auto.description);
        }
        setFromCache(false);
        setLastUpdatedAt(data.last_updated_at || new Date().toISOString());
      }
    } else if (prJob.status === "error") {
      setScanProgress(null);
      setError(prJob.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prJob]);

  const streamDiscover = () => {
    setError(null);
    setResults([]);
    setTeamsMessage("");
    enqueuePRDiscoverSync(mode, version, selectedRepos);
  };

  const handleDiscover = async (refresh = false) => {
    if (refresh) {
      streamDiscover();
      return;
    }
    setDiscovering(true);
    setError(null);
    setResults([]);
    setTeamsMessage("");
    try {
      const res = await api.discoverPRs({
        mode,
        version: version.trim() || undefined,
        repos: selectedRepos.length > 0 ? selectedRepos : undefined,
        refresh: false,
        cache_only: true,
      });
      if (!res.last_updated_at) {
        setCandidates([]);
        setFromCache(false);
        setLastUpdatedAt(null);
        streamDiscover();
        return;
      }
      setCandidates(res.candidates);
      setFromCache(!!res.from_cache);
      setLastUpdatedAt(res.last_updated_at || null);
      const nextChecked: Record<string, boolean> = {};
      const eligibleList: PRCandidate[] = [];
      for (const c of res.candidates) {
        nextChecked[c.repo_path] = c.eligible;
        if (c.eligible) eligibleList.push(c);
      }
      setCheckedRepos(nextChecked);

      const auto = buildAutoMetadata(
        eligibleList.length > 0 ? eligibleList : res.candidates,
        mode
      );
      if (auto) {
        if (!title.trim() && auto.title) setTitle(auto.title);
        if (!workItemIdsText.trim() && auto.workItems) setWorkItemIdsText(auto.workItems);
        if (!description.trim() && auto.description) setDescription(auto.description);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error analizando repositorios");
    } finally {
      setDiscovering(false);
    }
  };

  const selectedCandidates = candidates.filter((c) => checkedRepos[c.repo_path]);

  const createJob = useSyncQueueStore((s) => s.jobs.find((j) => j.kind === "pr-create"));
  const isCreatingBg = createJob?.status === "queued" || createJob?.status === "running";
  const createMeta = (createJob?.progressMeta || null) as PRCreateJobMeta | null;
  const lastAppliedCreateJobIdRef = useRef<string | null>(null);

  const buildTeamsMessage = (ok: CreatedPRResult[], prTitle: string) => {
    if (ok.length === 0) return "";
    const blocks = ok.map(
      (r) =>
        `- Repositorio: ${r.repo_name}\n  Rama: ${r.source_branch} -> ${r.target_branch}\n  PR: #${r.pull_request_id} - ${prTitle}\n  Enlace: ${r.url}`
    );
    return [
      "Buen día equipo,",
      "",
      "Se han generado los siguientes Pull Requests para revisión:",
      "",
      ...blocks,
      "",
      "Quedo atento a cualquier observación.",
    ].join("\n");
  };

  useEffect(() => {
    if (!createJob) return;
    if (createJob.status === "completed" && createJob.id !== lastAppliedCreateJobIdRef.current) {
      lastAppliedCreateJobIdRef.current = createJob.id;
      setCreating(false);
      const data = createJob.payload as { results?: CreatedPRResult[]; title?: string } | undefined;
      const res = data?.results || [];
      setResults(res);
      setTeamsMessage(buildTeamsMessage(res.filter((r) => r.success), data?.title || title.trim()));
      // Always re-scan once per job: created PRs and TF401179 conflicts both change the preview state
      if (!rescannedCreateJobIds.has(createJob.id)) {
        rescannedCreateJobIds.add(createJob.id);
        enqueuePRDiscoverSync(mode, version, selectedRepos);
      }
    } else if (createJob.status === "error" && createJob.id !== lastAppliedCreateJobIdRef.current) {
      lastAppliedCreateJobIdRef.current = createJob.id;
      setCreating(false);
      setError(createJob.message || "Error creando Pull Requests");
      if (!rescannedCreateJobIds.has(createJob.id)) {
        rescannedCreateJobIds.add(createJob.id);
        enqueuePRDiscoverSync(mode, version, selectedRepos);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createJob]);

  const handleCreatePRs = () => {
    if (selectedCandidates.length === 0) {
      setError("Selecciona al menos un repositorio para crear el PR.");
      return;
    }
    if (!title.trim()) {
      setError("Debes ingresar un título para los Pull Requests.");
      return;
    }
    if (isCreatingBg) return;
    setCreating(true);
    setError(null);
    setResults([]);
    setTeamsMessage("");

    const wiIds = workItemIdsText
      .split(/[\s,]+/)
      .map((s) => parseInt(s.replace("#", "").trim(), 10))
      .filter((n) => !Number.isNaN(n) && n > 0);

    const payload: PRCreateItem[] = selectedCandidates.map((c) => ({
      repo_path: c.repo_path,
      repo_name: c.repo_name,
      source_branch: c.source_branch,
      target_branch: c.target_branch,
      title: title.trim(),
      description: description.trim(),
      work_item_ids: wiIds,
      needs_push: c.needs_push,
    }));

    enqueuePRCreate(payload);
  };

  const showVersionInput = mode === "qa" || mode === "prod" || mode === "sync-release";

  return (
    <div className="space-y-5">
      {/* Config Panel */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-200">1. Flujo de Pull Request</h2>
          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {MODE_LABELS.map((m) => (
              <button
                key={m.value}
                onClick={() => setMode(m.value)}
                className={`rounded-xl border p-3 text-left transition ${
                  mode === m.value
                    ? "border-indigo-500 bg-indigo-500/15"
                    : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                }`}
              >
                <div className="text-xs font-semibold text-slate-100">{m.label}</div>
                <div className="mt-1 text-[11px] leading-snug text-slate-400">{m.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {showVersionInput && (
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Versión release/* (opcional — vacío = última SemVer)
              </label>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !discovering && !isBgDiscovering) {
                    handleDiscover(true);
                  }
                }}
                placeholder="Ej: 0.9.0"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <div className={showVersionInput ? "" : "md:col-span-2"}>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Repositorios ({selectedRepos.length === 0 ? "Todos los detectados" : `${selectedRepos.length} seleccionados`})
            </label>
            <MultiSelect
              label="Repositorios"
              options={repos.map((r) => ({
                value: r.path,
                label: `${r.name} (${r.current_branch})`,
              }))}
              selected={selectedRepos}
              onChange={setSelectedRepos}
              searchPlaceholder="Buscar repositorio o rama..."
            />
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Tooltip text="Encola en background el escaneo en vivo de ramas, commits y PRs activos sin perder progreso al cambiar de pestaña">
            <button
              onClick={() => handleDiscover(true)}
              disabled={discovering || isBgDiscovering}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {discovering || isBgDiscovering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {isBgDiscovering ? "Analizando..." : "Actualizar y Previsualizar PRs"}
            </button>
          </Tooltip>
        </div>
      </div>

      {scanProgress && (
        <div className="space-y-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between text-xs text-indigo-200">
            <span className="flex items-center gap-2 font-medium">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {scanProgress.message}
            </span>
            <span className="font-mono">{scanProgress.percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all duration-300"
              style={{ width: `${scanProgress.percent}%` }}
            />
          </div>
          {scanProgress.repos.length > 0 && (
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pt-1">
              {scanProgress.repos.map((r, idx) => (
                <span
                  key={`${r.repo}-${idx}`}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${
                    r.eligible
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                      : r.note.startsWith("ERROR")
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                      : "border-slate-700 bg-slate-900/80 text-slate-300"
                  }`}
                >
                  <strong>{r.repo}:</strong> {r.note}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Empty state */}
      {!discovering && !isBgDiscovering && candidates.length === 0 && lastUpdatedAt && (
        <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 p-5 text-sm text-slate-400">
          <div className="flex items-center gap-2.5">
            <Search className="h-4 w-4 text-slate-500" />
            <span>
              No se detectaron repositorios con ramas de trabajo activas o cambios pendientes para el flujo{" "}
              <strong className="text-slate-200">{mode}</strong>.
            </span>
          </div>
          <button
            onClick={() => handleDiscover(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Re-escanear
          </button>
        </div>
      )}

      {/* Preview Table */}
      {candidates.length > 0 && (() => {
        const eligibleCandidates = candidates.filter((c) => c.eligible);
        const visibleCandidates = onlyEligible
          ? candidates.filter((c) => c.eligible || c.active_pr)
          : candidates;
        const allEligibleSelected =
          eligibleCandidates.length > 0 &&
          eligibleCandidates.every((c) => !!checkedRepos[c.repo_path]);

        return (
        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-sm font-semibold text-slate-200">
                2. Vista Previa ({selectedCandidates.length} de {candidates.length} seleccionados)
              </h2>
              {lastUpdatedAt && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/70 px-2 py-0.5 text-[11px] text-slate-300">
                  <Database className="h-3 w-3 text-emerald-400" />
                  {fromCache ? "Caché SQLite" : "Sincronizado"} •{" "}
                  {new Date(lastUpdatedAt).toLocaleString()}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs text-slate-300">
                <Switch
                  size="sm"
                  checked={onlyEligible}
                  onChange={setOnlyEligible}
                  label="Solo elegibles / activos"
                />
                <span>Solo elegibles / activos ({eligibleCandidates.length})</span>
              </div>
              <Tooltip text="Re-escanea los repositorios en vivo para actualizar la tabla">
                <button
                  onClick={() => handleDiscover(true)}
                  disabled={discovering || isBgDiscovering}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${discovering || isBgDiscovering ? "animate-spin" : ""}`}
                  />
                  {isBgDiscovering ? "Actualizando..." : "Actualizar"}
                </button>
              </Tooltip>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400">
                <tr>
                  <th className="p-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={allEligibleSelected}
                        disabled={eligibleCandidates.length === 0}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCheckedRepos((prev) => {
                            const next = { ...prev };
                            for (const c of eligibleCandidates) {
                              next[c.repo_path] = checked;
                            }
                            return next;
                          });
                        }}
                        className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-500 disabled:opacity-40"
                      />
                      <span>Incluir</span>
                    </label>
                  </th>
                  <th className="p-3">Repositorio</th>
                  <th className="p-3">Origen → Destino</th>
                  <th className="p-3">Commits</th>
                  <th className="p-3">Auto-complete / Borrar rama</th>
                  <th className="p-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 bg-slate-900/40">
                {visibleCandidates.map((c) => (
                  <tr key={c.repo_path} className="hover:bg-slate-800/40">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={!!checkedRepos[c.repo_path]}
                        disabled={!c.eligible}
                        onChange={(e) =>
                          setCheckedRepos((prev) => ({ ...prev, [c.repo_path]: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                      />
                    </td>
                    <td className="p-3 font-medium text-slate-100">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{c.repo_name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setBranchesRepo({ repoPath: c.repo_path, repoName: c.repo_name })
                          }
                          title="Ver ramas, dueños y eliminar ramas de este repositorio"
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 hover:border-indigo-500 hover:text-indigo-300"
                        >
                          <GitBranch className="h-3 w-3" />
                          Ramas
                        </button>
                        <a
                          href={`https://dev.azure.com/your-org/tu proyecto/_git/${encodeURIComponent(c.repo_name)}/branches`}
                          target="_blank"
                          rel="noreferrer"
                          title="Abrir ramas en Azure DevOps"
                          className="text-slate-400 hover:text-indigo-300"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </td>
                    <td className="p-3 font-mono text-slate-300">
                      {c.source_branch} <span className="text-slate-500">→</span> {c.target_branch}
                    </td>
                    <td className="p-3 font-mono text-slate-300">{c.commits_ahead ?? "-"}</td>
                    <td className="p-3 text-slate-400">
                      {c.is_temporary_branch ? "Sí (borra rama temporal)" : "Sí (protege rama permanente)"}
                    </td>
                    <td className="p-3">
                      {c.active_pr ? (
                        <a
                          href={c.active_pr.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-amber-300 underline"
                        >
                          PR #{c.active_pr.id} activo
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span
                          className={
                            c.eligible
                              ? "text-emerald-300"
                              : c.status_note.startsWith("ERROR")
                              ? "text-rose-300"
                              : "text-amber-300"
                          }
                        >
                          {c.status_note}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* PR Metadata Form */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <span className="text-xs font-medium text-slate-400">
              Metadatos del PR (auto-generados o editables)
            </span>
            <Tooltip text="Regenera título, Work Items detectados y descripción a partir de los commits de los repos seleccionados">
              <button
                type="button"
                onClick={() => {
                  const auto = buildAutoMetadata(selectedCandidates, mode);
                  if (!auto) return;
                  if (auto.title) setTitle(auto.title);
                  setWorkItemIdsText(auto.workItems);
                  setDescription(auto.description);
                }}
                disabled={selectedCandidates.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Auto-generar desde commits
              </button>
            </Tooltip>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">Título del PR *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej: feat(#1234): nueva funcionalidad..."
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Work Items vinculados (IDs separados por coma o espacio)
              </label>
              <input
                type="text"
                value={workItemIdsText}
                onChange={(e) => setWorkItemIdsText(e.target.value)}
                placeholder="Ej: 1234, 1235"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-300">Descripción (opcional)</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contexto del cambio, commits incluidos o instrucciones de prueba..."
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Tooltip text="Empuja ramas locales si hace falta y crea los PRs seleccionados con auto-complete">
              <button
                onClick={handleCreatePRs}
                disabled={creating || isCreatingBg || selectedCandidates.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
              >
                {creating || isCreatingBg ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <GitPullRequest className="h-4 w-4" />
                )}
                {isCreatingBg
                  ? "Creando PRs en segundo plano..."
                  : `Confirmar y Crear ${selectedCandidates.length} PR(s)`}
              </button>
            </Tooltip>
          </div>
        </div>
        );
      })()}

      {/* Live PR creation progress (background job) */}
      {isCreatingBg && createJob && (
        <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
          <div className="flex items-center justify-between text-xs text-emerald-200">
            <span className="flex items-center gap-2 font-medium">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {createJob.message}
            </span>
            <span className="font-mono">{createJob.percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${createJob.percent}%` }}
            />
          </div>
          {createMeta?.rows && createMeta.rows.length > 0 && (
            <ul className="space-y-1.5">
              {createMeta.rows.map((r) => (
                <li
                  key={r.repo_path}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs ${
                    r.state === "success"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                      : r.state === "error"
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                      : r.state === "running"
                      ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-200"
                      : "border-slate-800 bg-slate-950/60 text-slate-400"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {r.state === "success" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : r.state === "error" ? (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    ) : r.state === "running" ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                      <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-600" />
                    )}
                    <span className="font-medium">{r.repo_name}</span>
                    <span className="truncate font-mono opacity-70">
                      {r.source_branch} → {r.target_branch}
                    </span>
                  </span>
                  <span className="shrink-0">
                    {r.state === "pending" && "En cola"}
                    {r.state === "running" && (r.step === "push" ? "Empujando rama y creando..." : "Creando PR...")}
                    {r.state === "success" && r.result?.url && (
                      <a
                        href={r.result.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono underline"
                      >
                        PR #{r.result.pull_request_id}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {r.state === "error" && (
                      <span className="line-clamp-1 max-w-xs" title={r.result?.error || ""}>
                        {r.result?.error?.includes("TF401179")
                          ? "Ya existe un PR activo"
                          : r.result?.error || "Error"}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-slate-400">
            Puedes cambiar de pestaña: la creación continúa en segundo plano y verás el aviso al terminar.
          </p>
        </div>
      )}

      {/* Results + Auto-generated Teams Message for DEV */}
      {results.length > 0 && (
        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="text-sm font-semibold text-slate-200">Resultado de Creación</h3>
          <div className="space-y-2">
            {results.map((r, idx) => (
              <div
                key={idx}
                className={`flex items-center justify-between rounded-lg border p-3 text-sm ${
                  r.success
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                }`}
              >
                <div className="flex items-center gap-2">
                  {r.success ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                  <span className="font-medium">{r.repo_name}</span>
                  <span className="font-mono text-xs opacity-80">
                    ({r.source_branch} → {r.target_branch})
                  </span>
                </div>
                {r.success && r.url ? (
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs underline"
                  >
                    PR #{r.pull_request_id}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <span className="text-xs" title={r.error || ""}>
                    {r.error?.includes("TF401179")
                      ? "Ya existe un PR activo entre estas ramas (TF401179)"
                      : r.error}
                  </span>
                )}
              </div>
            ))}
          </div>

          {teamsMessage && (
            <div className="space-y-2.5 rounded-xl border border-indigo-500/30 bg-slate-950/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-indigo-200">
                  Mensaje generado para Teams (DEV)
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      await navigator.clipboard.writeText(teamsMessage);
                      setCopiedMsg(true);
                      setTimeout(() => setCopiedMsg(false), 1500);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:text-indigo-300"
                  >
                    {copiedMsg ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copiar mensaje
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => onDraftTeams({ target: "DEV", message: teamsMessage })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-medium text-white transition hover:bg-indigo-500"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Abrir en pestaña Teams
                  </button>
                </div>
              </div>
              <textarea
                rows={7}
                value={teamsMessage}
                onChange={(e) => setTeamsMessage(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-slate-900/80 p-3 font-mono text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}
        </div>
      )}

      {branchesRepo && (
        <RepoBranchesModal
          repoPath={branchesRepo.repoPath}
          repoName={branchesRepo.repoName}
          onClose={() => setBranchesRepo(null)}
          onBranchDeleted={() => enqueuePRDiscoverSync(mode, version, selectedRepos)}
        />
      )}
    </div>
  );
}
