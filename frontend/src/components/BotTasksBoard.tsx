import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, MessageSquare, RefreshCw, Search, X } from "lucide-react";
import { Avatar, clock, nameColor, timeAgo } from "./botUi";
import { SingleSelect } from "./SingleSelect";

type Status = "todo" | "in_progress" | "testing" | "done" | "blocked";

interface BotTask {
  id: number;
  title: string;
  description: string;
  status: Status;
  created_by: string;
  assigned_to: string;
  work_item_ids: number[];
  comment_count?: number;
  created_at: string;
  updated_at: string;
}

interface BotTaskDetail extends BotTask {
  comments: { id: number; author: string; text: string; at: string }[];
  history: { actor: string; from: string | null; to: string; at: string }[];
}

const COLUMNS: { id: Status; label: string; dot: string; head: string }[] = [
  { id: "todo", label: "Por hacer", dot: "bg-slate-400", head: "border-slate-600" },
  { id: "in_progress", label: "En progreso", dot: "bg-sky-400", head: "border-sky-500/60" },
  { id: "testing", label: "Probando", dot: "bg-amber-400", head: "border-amber-500/60" },
  { id: "done", label: "Completado", dot: "bg-emerald-400", head: "border-emerald-500/60" },
  { id: "blocked", label: "Bloqueado", dot: "bg-rose-400", head: "border-rose-500/60" },
];

const STATUS_LABEL = Object.fromEntries(COLUMNS.map((c) => [c.id, c.label])) as Record<string, string>;
const WI_BASE = "https://dev.azure.com/your-org/tu proyecto/_workitems/edit/";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Error HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export function BotTasksBoard() {
  const [tasks, setTasks] = useState<BotTask[]>([]);
  const [detail, setDetail] = useState<BotTaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [bot, setBot] = useState("");
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      setTasks(await getJson<BotTask[]>("/api/bots/tasks"));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error cargando tareas");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDetail(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const open = async (id: number) => {
    try {
      setDetail(await getJson<BotTaskDetail>(`/api/bots/tasks/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error cargando la tarea");
    }
  };

  const botNames = useMemo(
    () => [...new Set(tasks.flatMap((t) => [t.created_by, t.assigned_to]))].sort(),
    [tasks],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      if (bot && t.assigned_to !== bot && t.created_by !== bot) return false;
      if (!q) return true;
      return `${t.id} ${t.title} ${t.description} ${t.work_item_ids.join(" ")}`.toLowerCase().includes(q);
    });
  }, [tasks, query, bot]);

  const open_ = filtered.filter((t) => t.status !== "done").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-60 flex-1 items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2">
          <Search className="h-4 w-4 text-slate-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por título, #tarea o Work Item…"
            className="w-full bg-transparent text-sm placeholder-slate-500 focus:outline-none"
          />
        </div>
        <SingleSelect
          value={bot}
          onChange={setBot}
          searchable={botNames.length > 5}
          searchPlaceholder="Buscar bot..."
          className="w-44"
          dropdownWidthClass="w-52"
          options={[
            { value: "", label: "Todos los bots" },
            ...botNames.map((n) => ({ value: n, label: n })),
          ]}
        />
        <span className="text-xs text-slate-400">
          {open_} abiertas · {filtered.length} en total
        </span>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:border-emerald-500 hover:text-emerald-300"
          aria-label="Actualizar"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      {error && <p className="text-sm text-rose-400">{error}</p>}

      {loaded && tasks.length === 0 && !error && (
        <div className="rounded-xl border border-dashed border-slate-700 p-10 text-center text-sm text-slate-400">
          Aún no hay tareas. Los bots las crean con <code>task_create</code> y aparecerán aquí.
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {COLUMNS.map((col) => {
          const items = filtered.filter((t) => t.status === col.id);
          return (
            <section key={col.id} className="rounded-xl border border-slate-800 bg-slate-900/40">
              <h4 className={`flex items-center gap-2 border-b-2 px-3 py-2 text-xs font-semibold tracking-wide uppercase ${col.head}`}>
                <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                {col.label}
                <span className="ml-auto rounded-full bg-slate-800 px-2 py-0.5 text-slate-300">{items.length}</span>
              </h4>
              <div className="max-h-[62vh] space-y-2 overflow-y-auto p-2">
                {items.length === 0 && <p className="py-6 text-center text-xs text-slate-600">Sin tareas</p>}
                {items.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => void open(t.id)}
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 p-3 text-left transition hover:-translate-y-0.5 hover:border-emerald-500/50 hover:shadow-lg hover:shadow-black/30"
                  >
                    <div className="text-[11px] text-slate-500">#{t.id}</div>
                    <div className="text-sm leading-snug font-medium text-slate-100">{t.title}</div>
                    {t.work_item_ids.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {t.work_item_ids.map((id) => (
                          <span key={id} className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] text-sky-300">
                            WI {id}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Avatar name={t.created_by} size="sm" />
                      <span>→</span>
                      <Avatar name={t.assigned_to} size="sm" />
                      <span className={`truncate font-medium ${nameColor(t.assigned_to)}`}>{t.assigned_to}</span>
                      {!!t.comment_count && (
                        <span className="ml-auto inline-flex items-center gap-0.5">
                          <MessageSquare className="h-3 w-3" />
                          {t.comment_count}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-600">{timeAgo(t.updated_at)}</div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={() => setDetail(null)}>
          <aside
            className="h-full w-full max-w-xl overflow-y-auto border-l border-slate-800 bg-slate-950 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500">Tarea #{detail.id}</div>
                <h3 className="text-lg leading-snug font-semibold">{detail.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                aria-label="Cerrar"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-slate-800 px-2.5 py-1 font-medium">{STATUS_LABEL[detail.status]}</span>
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <Avatar name={detail.created_by} size="sm" /> {detail.created_by} →{" "}
                <Avatar name={detail.assigned_to} size="sm" /> {detail.assigned_to}
              </span>
            </div>

            {detail.description && (
              <p className="mt-4 rounded-lg bg-slate-900 p-3 text-sm whitespace-pre-wrap text-slate-200">{detail.description}</p>
            )}

            {detail.work_item_ids.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {detail.work_item_ids.map((id) => (
                  <a
                    key={id}
                    href={`${WI_BASE}${id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs text-sky-300 hover:bg-sky-500/20"
                  >
                    Work Item {id} <ExternalLink className="h-3 w-3" />
                  </a>
                ))}
              </div>
            )}

            <h4 className="mt-6 text-xs font-semibold tracking-wide text-slate-400 uppercase">
              Comentarios ({detail.comments.length})
            </h4>
            {detail.comments.length === 0 && <p className="mt-2 text-xs text-slate-600">Sin comentarios.</p>}
            <div className="mt-2 space-y-3">
              {detail.comments.map((c) => (
                <div key={c.id} className="flex gap-2">
                  <Avatar name={c.author} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs">
                      <span className={`font-semibold ${nameColor(c.author)}`}>{c.author}</span>{" "}
                      <span className="text-slate-500">{timeAgo(c.at)}</span>
                    </div>
                    <p className="mt-0.5 rounded-xl rounded-tl-sm bg-slate-800 px-3 py-2 text-sm whitespace-pre-wrap">{c.text}</p>
                  </div>
                </div>
              ))}
            </div>

            <h4 className="mt-6 text-xs font-semibold tracking-wide text-slate-400 uppercase">Historial</h4>
            <ol className="mt-2 space-y-2 border-l border-slate-800 pl-4 text-xs text-slate-300">
              {detail.history.map((h, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[21px] mt-1 h-2 w-2 rounded-full bg-emerald-400" />
                  <span className={`font-medium ${nameColor(h.actor)}`}>{h.actor}</span>{" "}
                  {h.from ? `pasó de ${STATUS_LABEL[h.from]} a ${STATUS_LABEL[h.to]}` : `creó la tarea (${STATUS_LABEL[h.to]})`}
                  <div className="text-slate-500">{clock(h.at)} · {timeAgo(h.at)}</div>
                </li>
              ))}
            </ol>
          </aside>
        </div>
      )}
    </div>
  );
}
