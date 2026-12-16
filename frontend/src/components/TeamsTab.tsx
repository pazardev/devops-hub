import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, ExternalLink, Loader2, Search, Send, Sparkles, X } from "lucide-react";
import { api } from "../api";
import { useFiltersStore } from "../store/useFiltersStore";
import type { TeamsSendResponse, TeamsTargetInfo, WorkItemSummary } from "../types";
import { MultiSelect } from "./MultiSelect";
import { SingleSelect } from "./SingleSelect";
import { Switch } from "./Switch";
import { Tooltip } from "./Tooltip";

interface ActivePR {
  id: number;
  repo_name: string;
  source_branch: string;
  target_branch: string;
  title: string;
  created_by: string;
  creation_date?: string | null;
  url: string;
}

export interface TeamsDraft {
  target: string;
  message: string;
}

interface Props {
  initialDraft: TeamsDraft | null;
}

const ROLE_HINTS: Record<string, string> = {
  dev: "Desarrollo (PRs y comunicados de desarrollo)",
  qa: "QA / Pruebas (Solo enlaces a Work Items, sin enlaces de PR)",
  custom: "Chat personalizado",
};

function resolveRoleTarget(
  list: TeamsTargetInfo[],
  role: "dev" | "qa"
): string {
  return (
    list.find((t) => t.role === role && t.is_default)?.target ||
    list.find((t) => t.role === role)?.target ||
    list[0]?.target ||
    ""
  );
}

export function TeamsTab({ initialDraft }: Props) {
  const [targets, setTargets] = useState<TeamsTargetInfo[]>([]);
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState("");
  const [confirmedPreview, setConfirmedPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [generating, setGenerating] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [result, setResult] = useState<TeamsSendResponse | null>(null);

  // Interactive Active PR picker state
  const [prPickerOpen, setPrPickerOpen] = useState(false);
  const [activePRs, setActivePRs] = useState<ActivePR[]>([]);
  const [selectedPRIds, setSelectedPRIds] = useState<Set<number>>(new Set());
  const [prRepoFilter, setPrRepoFilter] = useState<string[]>([]);
  const [prCreatorFilter, setPrCreatorFilter] = useState<string[]>([]);
  const [prSearch, setPrSearch] = useState("");

  const { projectFilter, assigneeFilter } = useFiltersStore();

  useEffect(() => {
    api
      .getTeamsTargets()
      .then((list) => {
        setTargets(list);
        setTarget((prev) => {
          if (prev && list.some((t) => t.target === prev)) return prev;
          return resolveRoleTarget(list, "dev") || list[0]?.target || "";
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialDraft) {
      const wanted = initialDraft.target;
      const resolved =
        targets.some((t) => t.target === wanted)
          ? wanted
          : wanted === "DEV_QA"
            ? resolveRoleTarget(targets, "qa")
            : resolveRoleTarget(targets, "dev");
      setTarget(resolved || wanted);
      setMessage(initialDraft.message);
      setConfirmedPreview(false);
      setResult(null);
    }
  }, [initialDraft, targets]);

  const currentTargetInfo = targets.find((t) => t.target === target);

  const applyGenerated = (nextTarget: string, nextMsg: string) => {
    const resolved =
      targets.some((t) => t.target === nextTarget)
        ? nextTarget
        : nextTarget === "DEV_QA"
          ? resolveRoleTarget(targets, "qa")
          : resolveRoleTarget(targets, "dev");
    setTarget(resolved || nextTarget);
    setMessage(nextMsg);
    setConfirmedPreview(false);
    setResult(null);
    setGenError(null);
  };

  const openPRPicker = async () => {
    setGenerating("prs");
    setGenError(null);
    try {
      const prs = await api.getActivePRs(40);
      if (prs.length === 0) {
        setGenError("No se encontraron Pull Requests activos en el proyecto tu proyecto.");
        return;
      }
      setActivePRs(prs);
      setSelectedPRIds(new Set());
      setPrPickerOpen(true);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "Error consultando PRs activos");
    } finally {
      setGenerating(null);
    }
  };

  const prRepoOptions = useMemo(() => {
    const repos = Array.from(new Set(activePRs.map((p) => p.repo_name))).sort();
    return repos.map((r) => ({ value: r, label: r }));
  }, [activePRs]);

  const prCreatorOptions = useMemo(() => {
    const creators = Array.from(
      new Set(activePRs.map((p) => p.created_by).filter(Boolean))
    ).sort();
    return creators.map((c) => ({ value: c, label: c }));
  }, [activePRs]);

  const filteredPRs = useMemo(() => {
    const q = prSearch.trim().toLowerCase();
    return activePRs.filter((pr) => {
      if (prRepoFilter.length > 0 && !prRepoFilter.includes(pr.repo_name)) return false;
      if (prCreatorFilter.length > 0 && !prCreatorFilter.includes(pr.created_by)) return false;
      if (q) {
        const hit =
          String(pr.id).includes(q) ||
          pr.title.toLowerCase().includes(q) ||
          pr.repo_name.toLowerCase().includes(q) ||
          pr.source_branch.toLowerCase().includes(q) ||
          pr.target_branch.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [activePRs, prRepoFilter, prCreatorFilter, prSearch]);

  const togglePRSelection = (id: number) => {
    setSelectedPRIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const generateFromSelectedPRs = () => {
    const chosen = activePRs.filter((pr) => selectedPRIds.has(pr.id));
    if (chosen.length === 0) return;
    const blocks = chosen.map(
      (pr) =>
        `- Repositorio: ${pr.repo_name}\n  Rama: ${pr.source_branch} -> ${pr.target_branch}\n  PR: #${pr.id} - ${pr.title}\n  Enlace: ${pr.url}`
    );
    applyGenerated(
      "DEV",
      [
        "Buen día equipo,",
        "",
        "Se han generado los siguientes Pull Requests para revisión:",
        "",
        ...blocks,
        "",
        "Quedo atento a cualquier observación.",
      ].join("\n")
    );
    setPrPickerOpen(false);
  };

  const loadCachedItems = async (): Promise<WorkItemSummary[]> => {
    const qs = new URLSearchParams({
      all_projects: "true",
      only_mine: "false",
      include_blocked_relations: "false",
    });
    const res = await fetch(`/api/work-items?${qs.toString()}`);
    if (!res.ok) throw new Error(`Error HTTP ${res.status}`);
    const data = await res.json();
    let list: WorkItemSummary[] = data.items || [];
    if (projectFilter.length > 0) {
      list = list.filter((it) => projectFilter.includes(it.project));
    }
    if (assigneeFilter.length > 0) {
      list = list.filter((it) =>
        assigneeFilter.includes(it.assigned_to || "__UNASSIGNED__")
      );
    }
    return list;
  };

  const generateFromQAItems = async () => {
    setGenerating("qa");
    setGenError(null);
    try {
      const list = await loadCachedItems();
      const qaItems = list.filter((it) => it.state === "QA").slice(0, 25);
      if (qaItems.length === 0) {
        setGenError("No hay Work Items en estado QA con los filtros actuales.");
        return;
      }
      const lines = qaItems.map(
        (it) => `- [${it.work_item_type} #${it.id}](${it.url}): ${it.title}`
      );
      applyGenerated(
        "DEV_QA",
        [
          "Buen día equipo de QA,",
          "",
          "Se informa que los siguientes ítems han sido pasados al ambiente de QA para su validación:",
          "",
          ...lines,
          "",
          "Quedo atento a cualquier novedad o hallazgo.",
        ].join("\n")
      );
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "Error consultando Work Items");
    } finally {
      setGenerating(null);
    }
  };

  const generateDailySummary = async () => {
    setGenerating("summary");
    setGenError(null);
    try {
      const list = await loadCachedItems();
      const active = list.filter((it) =>
        ["In Progress", "Ready", "QA", "Blocked"].includes(it.state)
      );
      if (active.length === 0) {
        setGenError("No hay Work Items activos con los filtros actuales.");
        return;
      }
      const byState: Record<string, WorkItemSummary[]> = {};
      for (const it of active.slice(0, 30)) {
        byState[it.state] = byState[it.state] || [];
        byState[it.state].push(it);
      }
      const sections: string[] = [];
      for (const st of ["In Progress", "Ready", "QA", "Blocked"]) {
        const group = byState[st];
        if (!group || group.length === 0) continue;
        sections.push(`${st} (${group.length}):`);
        for (const it of group) {
          sections.push(`- [${it.work_item_type} #${it.id}](${it.url}): ${it.title}`);
        }
        sections.push("");
      }
      applyGenerated(
        "DEV",
        [
          "Buen día equipo,",
          "",
          "Comparto el resumen de estado actual de los ítems:",
          "",
          ...sections,
          "Quedo atento a cualquier comentario.",
        ].join("\n")
      );
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "Error generando resumen");
    } finally {
      setGenerating(null);
    }
  };

  const handleSend = async () => {
    if (!message.trim() || !confirmedPreview) return;
    setSending(true);
    setResult(null);
    try {
      const res = await api.sendTeamsMessage({ target, message });
      setResult(res);
      if (res.success) {
        setMessage("");
        setConfirmedPreview(false);
      }
    } catch (err) {
      setResult({
        success: false,
        target,
        error: err instanceof Error ? err.message : "Error enviando mensaje",
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Auto-Generator Bar */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              Auto-generar borrador (siempre muestra vista previa antes de enviar)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Usa los PRs activos de Azure DevOps o los Work Items en caché (respetando tus filtros de Proyecto/Asignado).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Tooltip text="Lista los PRs activos en tu proyecto para filtrar por repo/creador y elegir cuáles incluir">
            <button
              onClick={openPRPicker}
              disabled={generating !== null}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
            >
              {generating === "prs" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Elegir PRs activos (DEV)
            </button>
          </Tooltip>

          <Tooltip text="Toma los Work Items en estado QA y arma el aviso para DEV_QA (solo enlaces de Work Items)">
            <button
              onClick={generateFromQAItems}
              disabled={generating !== null}
              className="inline-flex items-center gap-2 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
            >
              {generating === "qa" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Generar paso a QA (DEV_QA)
            </button>
          </Tooltip>

          <Tooltip text="Genera un resumen agrupado por estado desde los Work Items en caché">
            <button
              onClick={generateDailySummary}
              disabled={generating !== null}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
            >
              {generating === "summary" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Generar resumen de estado (DEV)
            </button>
          </Tooltip>
        </div>

        {genError && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {genError}
          </div>
        )}

        {/* Interactive PR Picker */}
        {prPickerOpen && (
          <div className="space-y-3 rounded-xl border border-indigo-500/30 bg-slate-950/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-indigo-200">
                Selecciona los PRs a incluir ({selectedPRIds.size} seleccionados)
              </div>
              <button
                onClick={() => setPrPickerOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={prSearch}
                  onChange={(e) => setPrSearch(e.target.value)}
                  placeholder="Buscar #ID, título o rama..."
                  className="w-56 rounded-lg border border-slate-700 bg-slate-900 py-1 pr-2.5 pl-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <MultiSelect
                label="Repositorio"
                options={prRepoOptions}
                selected={prRepoFilter}
                onChange={setPrRepoFilter}
                searchPlaceholder="Buscar repo..."
              />

              <MultiSelect
                label="Creador"
                options={prCreatorOptions}
                selected={prCreatorFilter}
                onChange={setPrCreatorFilter}
                searchPlaceholder="Buscar creador..."
              />

              <button
                onClick={() => {
                  const next = new Set(selectedPRIds);
                  for (const p of filteredPRs) next.add(p.id);
                  setSelectedPRIds(next);
                }}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-indigo-500"
              >
                Marcar visibles ({filteredPRs.length})
              </button>

              {selectedPRIds.size > 0 && (
                <button
                  onClick={() => setSelectedPRIds(new Set())}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-rose-500"
                >
                  Limpiar
                </button>
              )}
            </div>

            <div className="max-h-64 divide-y divide-slate-800 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900/60">
              {filteredPRs.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  No hay PRs con esos filtros.
                </div>
              ) : (
                filteredPRs.map((pr) => {
                  const checked = selectedPRIds.has(pr.id);
                  return (
                    <label
                      key={pr.id}
                      className={`flex cursor-pointer items-start gap-3 p-2.5 text-xs transition ${
                        checked ? "bg-indigo-500/10" : "hover:bg-slate-800/60"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePRSelection(pr.id)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-950 text-indigo-500"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-medium text-slate-200">
                            {pr.repo_name}
                          </span>
                          <a
                            href={pr.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-mono text-indigo-400 hover:underline"
                          >
                            #{pr.id}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <span className="font-mono text-[11px] text-slate-400">
                            {pr.source_branch} → {pr.target_branch}
                          </span>
                          {pr.created_by && (
                            <span className="text-[11px] text-slate-400">• {pr.created_by}</span>
                          )}
                          {pr.creation_date && (
                            <span className="text-[11px] text-slate-500">
                              • {new Date(pr.creation_date).toLocaleString()}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-slate-200">{pr.title}</div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex justify-end">
              <button
                onClick={generateFromSelectedPRs}
                disabled={selectedPRIds.size === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Generar borrador con {selectedPRIds.size} PR(s)
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Editor + Preview */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-200">
            Comunicados a Microsoft Teams (devops-hub-teams-comms)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Tono profesional, sin emojis. Para DEV_QA incluir únicamente enlaces de Work Items.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Canal / Grupo destino</label>
            <SingleSelect
              placeholder={targets.length === 0 ? "Sin chats configurados" : "Seleccionar chat..."}
              value={target}
              onChange={(next) => {
                setTarget(next);
                setConfirmedPreview(false);
              }}
              options={targets.map((t) => ({
                value: t.target,
                label: t.label || t.target,
                sublabel: `${t.target} · ${
                  t.role === "dev" ? "Desarrollo" : t.role === "qa" ? "QA" : "Personalizado"
                }`,
              }))}
              searchPlaceholder="Buscar chat o rol..."
              dropdownWidthClass="w-80"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              {currentTargetInfo
                ? ROLE_HINTS[currentTargetInfo.role || "custom"]
                : "Configura tus chats en Configuraciones → Webhooks de Teams."}
            </p>
          </div>

          <div className="flex items-end">
            {(targets.length === 0 || (currentTargetInfo && !currentTargetInfo.configured)) && (
              <div className="w-full rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                No hay chats configurados en SQLite. Agrégalos en{" "}
                <strong>Configuraciones → Webhooks de Teams</strong>.
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300">
            Mensaje (editable antes de enviar)
          </label>
          <textarea
            rows={8}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setConfirmedPreview(false);
            }}
            placeholder={"Buen día equipo,\n\nSe han generado los siguientes Pull Requests..."}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {message.trim() && (
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Eye className="h-3.5 w-3.5 text-indigo-400" />
              Vista Previa ({target})
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm text-slate-200">{message}</pre>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div
            onClick={() => setConfirmedPreview((prev) => !prev)}
            className="flex cursor-pointer select-none items-center gap-2.5 text-xs text-slate-300"
          >
            <Switch
              checked={confirmedPreview}
              onChange={setConfirmedPreview}
              size="sm"
              label={`Confirmo que revisé la vista previa y el destino (${target})`}
            />
            <span>Confirmo que revisé la vista previa y el destino ({target})</span>
          </div>

          <Tooltip text="Publica el mensaje en el canal de Teams seleccionado vía webhook">
            <button
              onClick={handleSend}
              disabled={sending || !confirmedPreview || !message.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Enviar a Teams
            </button>
          </Tooltip>
        </div>
      </div>

      {result && (
        <div
          className={`flex items-center gap-2 rounded-xl border p-3.5 text-sm ${
            result.success
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {result.success ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          {result.success
            ? `Mensaje enviado correctamente a ${result.target} (HTTP ${result.status_code ?? 200}).`
            : `No se pudo enviar a ${result.target}: ${result.error}`}
        </div>
      )}
    </div>
  );
}
