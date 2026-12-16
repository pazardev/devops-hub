import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileWarning,
  GitMerge,
  Loader2,
  X,
} from "lucide-react";
import { api } from "../api";
import type {
  ConflictCompleteResult,
  ConflictFileDetail,
  ConflictSession,
  ConflictStrategy,
} from "../types";

export interface ConflictPRRef {
  id: number;
  repo_name: string;
  source_branch: string;
  target_branch: string;
  title?: string;
}

type Segment =
  | { kind: "text"; text: string }
  | { kind: "conflict"; ours: string; base: string | null; theirs: string };

const MARKER_START = /^<{7}(?: .*)?$/;
const MARKER_BASE = /^\|{7}(?: .*)?$/;
const MARKER_SEP = /^={7}$/;
const MARKER_END = /^>{7}(?: .*)?$/;

/** Split a file with git conflict markers into plain and conflict segments. */
function parseConflicts(content: string): Segment[] {
  const lines = content.split("\n");
  const segments: Segment[] = [];
  let buf: string[] = [];
  let i = 0;
  const flush = () => {
    if (buf.length > 0) segments.push({ kind: "text", text: buf.join("\n") });
    buf = [];
  };
  while (i < lines.length) {
    if (MARKER_START.test(lines[i])) {
      const ours: string[] = [];
      const base: string[] = [];
      const theirs: string[] = [];
      let section: "ours" | "base" | "theirs" = "ours";
      let j = i + 1;
      let closed = false;
      for (; j < lines.length; j++) {
        const l = lines[j];
        if (section === "ours" && MARKER_BASE.test(l)) section = "base";
        else if ((section === "ours" || section === "base") && MARKER_SEP.test(l)) section = "theirs";
        else if (section === "theirs" && MARKER_END.test(l)) {
          closed = true;
          break;
        } else if (section === "ours") ours.push(l);
        else if (section === "base") base.push(l);
        else theirs.push(l);
      }
      if (closed) {
        flush();
        segments.push({
          kind: "conflict",
          ours: ours.join("\n"),
          base: base.length > 0 ? base.join("\n") : null,
          theirs: theirs.join("\n"),
        });
        i = j + 1;
        continue;
      }
    }
    buf.push(lines[i]);
    i++;
  }
  flush();
  return segments;
}

function joinSegments(segments: Segment[], choices: Record<number, string>): string {
  return segments
    .map((s, idx) => {
      if (s.kind === "text") return s.text;
      const c = choices[idx];
      if (c === "ours") return s.ours;
      if (c === "theirs") return s.theirs;
      if (c === "both") return [s.ours, s.theirs].filter((x) => x.length > 0).join("\n");
      if (c === "both-rev") return [s.theirs, s.ours].filter((x) => x.length > 0).join("\n");
      const tail = s.base !== null ? `||||||| base\n${s.base}\n` : "";
      return `<<<<<<< origen\n${s.ours}\n${tail}=======\n${s.theirs}\n>>>>>>> destino`;
    })
    .join("\n");
}

function hasMarkers(text: string): boolean {
  return /^(<{7}|>{7})( |$)/m.test(text);
}

export function ResolveConflictsButton({
  pr,
  onResolved,
  compact = false,
}: {
  pr: ConflictPRRef;
  onResolved?: () => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title="Resolver los conflictos de este PR desde el hub"
        className={`inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 font-medium text-rose-200 transition hover:bg-rose-500/25 ${
          compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
        }`}
      >
        <GitMerge className="h-3.5 w-3.5" />
        Resolver conflictos
      </button>
      {open && (
        <ConflictResolverModal
          pr={pr}
          onClose={() => setOpen(false)}
          onDone={() => {
            onResolved?.();
          }}
        />
      )}
    </>
  );
}

export function ConflictResolverModal({
  pr,
  onClose,
  onDone,
}: {
  pr: ConflictPRRef;
  onClose: () => void;
  onDone?: (result: ConflictCompleteResult) => void;
}) {
  const [session, setSession] = useState<ConflictSession | null>(null);
  const [preparing, setPreparing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [file, setFile] = useState<ConflictFileDetail | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [editorText, setEditorText] = useState("");
  const [editorDirty, setEditorDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [helperTitle, setHelperTitle] = useState("");
  const [result, setResult] = useState<ConflictCompleteResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPreparing(true);
    api
      .prepareConflicts(pr.id)
      .then((s) => {
        if (cancelled) return;
        setSession(s);
        setHelperTitle(
          `fix(conflicts): integrar ${s.target_branch} en ${s.source_branch} para PR #${s.pr_id}`
        );
        const first = s.files.find((f) => !f.resolved) || s.files[0];
        if (first) setSelectedPath(first.path);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)))
      .finally(() => !cancelled && setPreparing(false));
    return () => {
      cancelled = true;
    };
  }, [pr.id]);

  useEffect(() => {
    if (!session || !selectedPath) return;
    setLoadingFile(true);
    setError(null);
    api
      .getConflictFile(session.session_id, selectedPath)
      .then((f) => {
        setFile(f);
        const segs = f.merged !== null ? parseConflicts(f.merged) : [];
        setSegments(segs);
        setChoices({});
        setEditorText(f.merged ?? "");
        setEditorDirty(false);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoadingFile(false));
  }, [session?.session_id, selectedPath]); // eslint-disable-line react-hooks/exhaustive-deps

  const conflictIdx = useMemo(
    () => segments.map((s, i) => (s.kind === "conflict" ? i : -1)).filter((i) => i >= 0),
    [segments]
  );

  const applyChoice = (idx: number, choice: string) => {
    const next = { ...choices, [idx]: choice };
    setChoices(next);
    setEditorText(joinSegments(segments, next));
    setEditorDirty(false);
  };

  const applyAll = (choice: string) => {
    const next: Record<number, string> = {};
    for (const i of conflictIdx) next[i] = choice;
    setChoices(next);
    setEditorText(joinSegments(segments, next));
    setEditorDirty(false);
  };

  const resolve = async (strategy: ConflictStrategy) => {
    if (!session || !selectedPath) return;
    if (strategy === "manual" && hasMarkers(editorText)) {
      setError("El resultado todavía tiene marcadores de conflicto. Resuelve todos los bloques.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const s = await api.resolveConflictFile(session.session_id, {
        path: selectedPath,
        strategy,
        content: strategy === "manual" ? editorText : undefined,
      });
      setSession(s);
      const nextPending = s.files.find((f) => !f.resolved && f.path !== selectedPath);
      if (nextPending) setSelectedPath(nextPending.path);
      else setFile((f) => (f ? { ...f, resolved: true } : f));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const complete = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.completeConflicts(
        session.session_id,
        session.strategy === "helper-branch" ? helperTitle.trim() : undefined
      );
      setResult(r);
      onDone?.(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (session && !result) {
      setBusy(true);
      try {
        await api.abortConflicts(session.session_id);
      } catch {
        /* session may already be gone */
      } finally {
        setBusy(false);
      }
    }
    onClose();
  };

  const allResolved = !!session && session.pending_count === 0;
  const isHelper = session?.strategy === "helper-branch";
  const unresolvedBlocks = conflictIdx.filter((i) => !choices[i]).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex h-[90vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4">
          <div className="min-w-0 space-y-1">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <GitMerge className="h-4 w-4 text-rose-300" />
              Resolver conflictos · {pr.repo_name} #{pr.id}
            </h2>
            <p className="truncate font-mono text-xs text-slate-400">
              {pr.source_branch} → {pr.target_branch}
              {pr.title ? ` · ${pr.title}` : ""}
            </p>
            {session && (
              <p className="text-[11px] text-slate-400">
                {isHelper ? (
                  <>
                    <AlertTriangle className="mr-1 inline h-3 w-3 text-amber-300" />
                    <strong className="text-amber-200">{session.source_branch}</strong> es una rama permanente: se
                    creará <code className="text-slate-200">{session.work_branch}</code> desde{" "}
                    {session.source_branch} con {session.target_branch} integrado, y un PR nuevo{" "}
                    {session.work_branch} → {session.source_branch}.
                  </>
                ) : (
                  <>
                    Se hará merge de <code className="text-slate-200">{session.target_branch}</code> en{" "}
                    <code className="text-slate-200">{session.source_branch}</code> y push directo: el PR se
                    actualiza solo.
                  </>
                )}
              </p>
            )}
          </div>
          <button
            onClick={cancel}
            disabled={busy}
            title={result ? "Cerrar" : "Cancelar y descartar el merge"}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}

        {preparing ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            Preparando worktree temporal y haciendo merge de prueba...
          </div>
        ) : result ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm">
            {result.success ? (
              <CheckCircle2 className="h-10 w-10 text-emerald-400" />
            ) : (
              <AlertCircle className="h-10 w-10 text-amber-400" />
            )}
            <p className="text-slate-200">
              Merge resuelto y enviado a <code>{result.pushed_branch}</code>.
            </p>
            {result.strategy === "helper-branch" && result.helper_pr && (
              result.helper_pr.success && result.helper_pr.url ? (
                <a
                  href={result.helper_pr.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-300 underline"
                >
                  PR nuevo #{result.helper_pr.pull_request_id} ({result.helper_pr.source_branch} →{" "}
                  {result.helper_pr.target_branch})
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <p className="text-amber-200">
                  La rama se subió pero no se pudo crear el PR: {result.helper_pr.error}
                </p>
              )
            )}
            <a
              href={result.original_pr_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-indigo-300 underline"
            >
              Ver PR original #{result.original_pr_id}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {result.strategy === "helper-branch" && (
              <p className="max-w-lg text-xs text-slate-400">
                Cuando el PR nuevo se complete, el PR original #{result.original_pr_id} dejará de tener conflictos.
              </p>
            )}
            <button
              onClick={onClose}
              className="mt-2 rounded-lg bg-slate-800 px-4 py-1.5 text-xs text-slate-100 hover:bg-slate-700"
            >
              Cerrar
            </button>
          </div>
        ) : session ? (
          <div className="flex min-h-0 flex-1">
            {/* File list */}
            <aside className="w-72 shrink-0 overflow-y-auto border-r border-slate-800 p-3">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Archivos ({session.files.length - session.pending_count}/{session.files.length} resueltos)
              </div>
              {session.files.length === 0 && (
                <p className="text-xs text-slate-400">
                  El merge local no generó conflictos (Azure puede tener el estado desactualizado). Puedes
                  confirmar para subir el merge.
                </p>
              )}
              <ul className="space-y-1">
                {session.files.map((f) => (
                  <li key={f.path}>
                    <button
                      onClick={() => setSelectedPath(f.path)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${
                        selectedPath === f.path
                          ? "bg-indigo-500/15 text-indigo-100"
                          : "text-slate-300 hover:bg-slate-900"
                      }`}
                    >
                      {f.resolved ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : f.binary ? (
                        <FileWarning className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      )}
                      <span className="truncate font-mono" title={f.path}>
                        {f.path}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>

            {/* Editor */}
            <section className="flex min-w-0 flex-1 flex-col">
              {loadingFile ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Cargando archivo...
                </div>
              ) : file ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-2.5">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-slate-200">{file.path}</span>
                      {file.resolved && (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                          Resuelto
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => resolve("ours")}
                        disabled={busy}
                        className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
                        title={file.ours_exists ? "Archivo completo de la rama origen" : "En origen el archivo fue eliminado"}
                      >
                        {file.ours_exists ? "Usar origen completo" : "Eliminar (como en origen)"}
                      </button>
                      <button
                        onClick={() => resolve("theirs")}
                        disabled={busy}
                        className="rounded-lg border border-violet-500/40 bg-violet-500/10 px-2.5 py-1 text-[11px] text-violet-200 hover:bg-violet-500/20 disabled:opacity-50"
                        title={file.theirs_exists ? "Archivo completo de la rama destino" : "En destino el archivo fue eliminado"}
                      >
                        {file.theirs_exists ? "Usar destino completo" : "Eliminar (como en destino)"}
                      </button>
                    </div>
                  </div>

                  {file.binary || file.merged === null ? (
                    <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-slate-400">
                      {file.binary
                        ? "Archivo binario: elige la versión de origen o de destino."
                        : "Conflicto de eliminación/renombrado: elige qué versión conservar."}
                    </div>
                  ) : (
                    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
                      {conflictIdx.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-300">
                              {conflictIdx.length} bloque(s) en conflicto · {unresolvedBlocks} sin decidir
                            </span>
                            <div className="flex gap-1.5">
                              <button
                                onClick={() => applyAll("ours")}
                                className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:border-sky-500"
                              >
                                Todos: origen
                              </button>
                              <button
                                onClick={() => applyAll("theirs")}
                                className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:border-violet-500"
                              >
                                Todos: destino
                              </button>
                            </div>
                          </div>
                          {conflictIdx.map((idx, n) => {
                            const seg = segments[idx] as Extract<Segment, { kind: "conflict" }>;
                            const choice = choices[idx];
                            return (
                              <div key={idx} className="overflow-hidden rounded-lg border border-slate-800">
                                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 px-3 py-1.5 text-[11px]">
                                  <span className="text-slate-300">Bloque {n + 1}</span>
                                  <div className="flex flex-wrap gap-1">
                                    {[
                                      ["ours", "Origen"],
                                      ["theirs", "Destino"],
                                      ["both", "Ambos (origen primero)"],
                                      ["both-rev", "Ambos (destino primero)"],
                                    ].map(([val, label]) => (
                                      <button
                                        key={val}
                                        onClick={() => applyChoice(idx, val)}
                                        className={`rounded px-2 py-0.5 ${
                                          choice === val
                                            ? "bg-indigo-600 text-white"
                                            : "border border-slate-700 text-slate-300 hover:border-indigo-500"
                                        }`}
                                      >
                                        {label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 divide-x divide-slate-800 text-[11px]">
                                  <div>
                                    <div className="bg-sky-500/10 px-3 py-1 text-sky-300">
                                      Origen ({session.source_branch})
                                    </div>
                                    <pre className="max-h-48 overflow-auto whitespace-pre p-3 font-mono text-slate-200">
                                      {seg.ours || "(vacío)"}
                                    </pre>
                                  </div>
                                  <div>
                                    <div className="bg-violet-500/10 px-3 py-1 text-violet-300">
                                      Destino ({session.target_branch})
                                    </div>
                                    <pre className="max-h-48 overflow-auto whitespace-pre p-3 font-mono text-slate-200">
                                      {seg.theirs || "(vacío)"}
                                    </pre>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex min-h-[16rem] flex-1 flex-col">
                        <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            Resultado final (editable){editorDirty ? " · editado a mano" : ""}
                          </span>
                          {hasMarkers(editorText) && (
                            <span className="text-amber-300">Aún hay marcadores de conflicto</span>
                          )}
                        </div>
                        <textarea
                          value={editorText}
                          onChange={(e) => {
                            setEditorText(e.target.value);
                            setEditorDirty(true);
                          }}
                          spellCheck={false}
                          className="min-h-[16rem] flex-1 resize-y rounded-lg border border-slate-800 bg-slate-900/80 p-3 font-mono text-[12px] leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          onClick={() => resolve("manual")}
                          disabled={busy || hasMarkers(editorText)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                          Marcar archivo como resuelto
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
                  Selecciona un archivo
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
            No se pudo preparar la sesión.
          </div>
        )}

        {/* Footer */}
        {session && !result && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-5 py-3">
            <div className="min-w-0 flex-1">
              {isHelper && (
                <label className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="shrink-0">Título del PR nuevo:</span>
                  <input
                    value={helperTitle}
                    onChange={(e) => setHelperTitle(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </label>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={cancel}
                disabled={busy}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-slate-500 disabled:opacity-50"
              >
                Cancelar (descartar merge)
              </button>
              <button
                onClick={complete}
                disabled={busy || !allResolved}
                title={allResolved ? "" : "Resuelve todos los archivos primero"}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitMerge className="h-3.5 w-3.5" />}
                {isHelper ? "Commit, push y crear PR nuevo" : `Commit y push a ${session.source_branch}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
