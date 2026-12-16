import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Layers,
  Loader2,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useSyncQueueStore } from "../store/useSyncQueueStore";
import type { AppTab } from "../store/useUIStore";

interface Props {
  onNavigate: (tab: AppTab) => void;
}

export function SyncQueueTray({ onNavigate }: Props) {
  const { jobs, clearCompletedJobs } = useSyncQueueStore();
  const [open, setOpen] = useState(false);
  const trayRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (trayRef.current && !trayRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const activeJobs = jobs.filter((j) => j.status === "running" || j.status === "queued");
  const runningJob = jobs.find((j) => j.status === "running");

  return (
    <div ref={trayRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
          activeJobs.length > 0
            ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
            : "border-slate-800 bg-slate-950 text-slate-300 hover:border-indigo-500"
        }`}
        title="Cola de actualizaciones en background"
      >
        {activeJobs.length > 0 ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
        ) : (
          <Layers className="h-3.5 w-3.5 text-slate-400" />
        )}
        <span className="hidden sm:inline">
          {activeJobs.length > 0
            ? `Cola (${activeJobs.length}) · ${runningJob ? `${runningJob.percent}%` : "..."}`
            : "Cola"}
        </span>
        {jobs.length > 0 && activeJobs.length === 0 && (
          <span className="rounded-full bg-slate-800 px-1.5 py-0.2 font-mono text-[10px] text-slate-300">
            {jobs.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-96 max-w-[92vw] rounded-xl border border-slate-700 bg-slate-900 p-3.5 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-xs font-semibold text-slate-100">
              Cola de Actualizaciones ({activeJobs.length} activas)
            </span>
            {jobs.some((j) => j.status === "completed" || j.status === "error") && (
              <button
                onClick={clearCompletedJobs}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
              >
                <Trash2 className="h-3 w-3" />
                Limpiar
              </button>
            )}
          </div>

          {jobs.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              No hay tareas de actualización en cola.
            </div>
          ) : (
            <div className="mt-2.5 max-h-80 space-y-2 overflow-y-auto pr-1">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {job.status === "running" ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
                      ) : job.status === "queued" ? (
                        <Clock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : job.status === "completed" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      )}
                      <span className="truncate font-semibold text-slate-100">{job.title}</span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[10px] text-slate-400">
                        {job.status === "queued" ? "En cola" : `${job.percent}%`}
                      </span>
                      <button
                        onClick={() => {
                          onNavigate(job.targetTab);
                          setOpen(false);
                        }}
                        className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-indigo-300 hover:bg-indigo-600 hover:text-white"
                      >
                        Ir <ArrowRight className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-1 truncate text-[11px] text-slate-400">{job.message}</div>

                  {(job.status === "running" || job.status === "queued") && (
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          job.status === "queued" ? "bg-amber-500/50" : "bg-indigo-500"
                        }`}
                        style={{ width: `${Math.max(5, job.percent)}%` }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SyncToastContainer({ onNavigate }: Props) {
  const { toasts, dismissToast } = useSyncQueueStore();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed right-5 bottom-5 z-[9999] flex w-84 max-w-[92vw] flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs shadow-2xl backdrop-blur ${
            t.ok
              ? "border-emerald-500/40 bg-slate-900/95 text-slate-100"
              : "border-rose-500/40 bg-slate-900/95 text-rose-100"
          }`}
        >
          {t.ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          )}
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{t.title}</div>
            <div className="mt-0.5 text-[11px] text-slate-300">{t.summary}</div>
            <button
              onClick={() => {
                onNavigate(t.targetTab);
                dismissToast(t.id);
              }}
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 hover:underline"
            >
              Ver en pantalla <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <button
            onClick={() => dismissToast(t.id)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            title="Cerrar notificación"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
