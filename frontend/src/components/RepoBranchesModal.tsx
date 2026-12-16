import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
} from "lucide-react";
import { api } from "../api";
import type { RepoBranchInfo, RepoBranchesResponse } from "../types";
import { Switch } from "./Switch";

interface Props {
  repoPath: string;
  repoName: string;
  onClose: () => void;
  onBranchDeleted?: () => void;
}

export function RepoBranchesModal({
  repoPath,
  repoName,
  onClose,
  onBranchDeleted,
}: Props) {
  const [data, setData] = useState<RepoBranchesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [onlyTemporary, setOnlyTemporary] = useState(true);
  const [confirmBranch, setConfirmBranch] = useState<RepoBranchInfo | null>(null);
  const [deleteScope, setDeleteScope] = useState<"local" | "remote" | "both">("both");
  const [forceDelete, setForceDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async (fetchRemote = true) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRepoBranches(repoPath, fetchRemote);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando ramas.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoPath]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.branches.filter((b) => {
      if (onlyTemporary && b.is_protected) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.author_name.toLowerCase().includes(q) ||
        b.author_email.toLowerCase().includes(q) ||
        b.last_commit_subject.toLowerCase().includes(q)
      );
    });
  }, [data, search, onlyTemporary]);

  const openDeleteConfirm = (b: RepoBranchInfo) => {
    setConfirmBranch(b);
    setForceDelete(false);
    if (b.has_local && b.has_remote) setDeleteScope("both");
    else if (b.has_local) setDeleteScope("local");
    else setDeleteScope("remote");
  };

  const handleDelete = async () => {
    if (!confirmBranch) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.deleteRepoBranch({
        repo_path: repoPath,
        branch: confirmBranch.name,
        scope: deleteScope,
        force: forceDelete,
      });
      const parts: string[] = [];
      if (res.deleted_local) parts.push("local");
      if (res.deleted_remote) parts.push("remota");
      setNotice(
        `Rama '${res.branch}' eliminada (${parts.join(" y ") || "ok"}).` +
          (res.switched_to ? ` Repositorio cambiado a '${res.switched_to}'.` : "")
      );
      setConfirmBranch(null);
      await load(false);
      onBranchDeleted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error eliminando rama.");
    } finally {
      setDeleting(false);
    }
  };

  const azureBranchesUrl =
    data?.branches_url ||
    `https://dev.azure.com/your-org/tu proyecto/_git/${encodeURIComponent(repoName)}/branches`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <GitBranch className="h-4 w-4 text-indigo-400" />
              Ramas de <span className="font-mono text-indigo-300">{repoName}</span>
            </h2>
            {data && (
              <p className="mt-0.5 text-xs text-slate-400">
                Rama actual: <code className="text-slate-200">{data.current_branch}</code>
                {data.dirty_count > 0 && (
                  <span className="ml-2 text-amber-300">
                    ({data.dirty_count} cambio(s) sin commit)
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <a
              href={azureBranchesUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
            >
              Ver ramas en Azure DevOps
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              onClick={() => load(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:border-indigo-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Actualizar
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/50 px-5 py-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute top-2 left-3 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar rama, dueño (autor), correo o commit..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="inline-flex items-center gap-2 text-xs text-slate-300">
            <Switch
              size="sm"
              checked={onlyTemporary}
              onChange={setOnlyTemporary}
              label="Ocultar ramas permanentes"
            />
            <span>Ocultar ramas permanentes (develop, main, release/*)</span>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mx-5 mt-3 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Delete confirmation bar */}
        {confirmBranch && (
          <div className="mx-5 mt-3 space-y-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-rose-100">
                Eliminar rama <code className="font-mono font-semibold">{confirmBranch.name}</code>{" "}
                (dueño: <strong>{confirmBranch.author_name || "Desconocido"}</strong>)
              </span>
              {!confirmBranch.is_merged && (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-200">
                  Tiene commits que aún no están en {data?.base_branch || "develop"}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {confirmBranch.has_local && confirmBranch.has_remote && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
                    <input
                      type="radio"
                      checked={deleteScope === "both"}
                      onChange={() => setDeleteScope("both")}
                    />
                    Local y remota (origin)
                  </label>
                )}
                {confirmBranch.has_local && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
                    <input
                      type="radio"
                      checked={deleteScope === "local"}
                      onChange={() => setDeleteScope("local")}
                    />
                    Solo local
                  </label>
                )}
                {confirmBranch.has_remote && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
                    <input
                      type="radio"
                      checked={deleteScope === "remote"}
                      onChange={() => setDeleteScope("remote")}
                    />
                    Solo remota (origin)
                  </label>
                )}
                {!confirmBranch.is_merged && (deleteScope === "local" || deleteScope === "both") && (
                  <div className="inline-flex items-center gap-2 text-amber-200">
                    <Switch
                      size="sm"
                      checked={forceDelete}
                      onChange={setForceDelete}
                      label="Forzar (-D)"
                    />
                    <span>Forzar (-D)</span>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setConfirmBranch(null)}
                  disabled={deleting}
                  className="rounded-lg border border-slate-700 px-3 py-1 text-slate-300 hover:border-slate-500"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 font-medium text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Confirmar eliminación
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Branch list */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Consultando ramas y autores...
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No se encontraron ramas con los filtros actuales.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900 text-slate-400">
                  <tr>
                    <th className="p-3">Rama</th>
                    <th className="p-3">Dueño (último autor)</th>
                    <th className="p-3">Último commit</th>
                    <th className="p-3">Estado</th>
                    <th className="p-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 bg-slate-950/60">
                  {filtered.map((b) => (
                    <tr key={b.name} className="hover:bg-slate-900/60">
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-medium text-slate-100">{b.name}</span>
                          {b.is_current && (
                            <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
                              Actual
                            </span>
                          )}
                          {b.is_protected && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                              Protegida
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex gap-1.5 text-[10px] text-slate-500">
                          {b.has_local && <span>local</span>}
                          {b.has_local && b.has_remote && <span>·</span>}
                          {b.has_remote && <span>origin</span>}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5 font-medium text-slate-200">
                          <User className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                          <span>{b.author_name || "Desconocido"}</span>
                        </div>
                        {b.author_email && (
                          <div className="mt-0.5 text-[11px] text-slate-400">{b.author_email}</div>
                        )}
                      </td>
                      <td className="max-w-xs p-3">
                        <div className="truncate text-slate-300" title={b.last_commit_subject}>
                          {b.last_commit_subject || "-"}
                        </div>
                        {b.last_commit_date && (
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {new Date(b.last_commit_date).toLocaleString()}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        {b.is_merged ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                            Ya en {data?.base_branch || "develop"}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300">
                            Con cambios propios
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        {!b.is_protected && (
                          <button
                            onClick={() => openDeleteConfirm(b)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                            title="Eliminar esta rama"
                          >
                            <Trash2 className="h-3 w-3" />
                            Eliminar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
