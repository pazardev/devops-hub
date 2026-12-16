import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Megaphone, MessageSquare, RefreshCw, Search, Send, Radio } from "lucide-react";
import { BotTasksBoard } from "./BotTasksBoard";
import { Avatar, PRESENCE_DOT, PRESENCE_LABEL, clock, dayLabel, duration, nameColor, presence, timeAgo } from "./botUi";

interface BotInfo {
  name: string;
  tool: string;
  role: string;
  registered_at: string;
  last_seen: string;
  unread: number;
  ping_at: string | null;
  ping_reply_at: string | null;
}

interface BotMessage {
  id: number;
  from: string;
  to: string;
  text: string;
  at: string;
  read: boolean;
}

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.detail || `Error HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Error HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export function BotsTab() {
  const [bots, setBots] = useState<BotInfo[]>([]);
  const [messages, setMessages] = useState<BotMessage[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"chat" | "tasks">("chat");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastId = useRef(0);

  const load = useCallback(async () => {
    try {
      const qs = selected ? `&a=${encodeURIComponent(selected)}` : "";
      const [b, m] = await Promise.all([
        getJson<BotInfo[]>("/api/bots"),
        getJson<BotMessage[]>(`/api/bots/messages?limit=300${qs}`),
      ]);
      setBots(b);
      setMessages(m);
      setUpdatedAt(new Date());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error cargando bots");
    }
  }, [selected]);

  useEffect(() => {
    if (view !== "chat") return;
    void load();
    const id = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(id);
  }, [load, view]);

  useEffect(() => {
    const newest = messages.length ? messages[messages.length - 1].id : 0;
    if (newest !== lastId.current) {
      lastId.current = newest;
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages]);

  const byName = useMemo(() => new Map(bots.map((b) => [b.name, b])), [bots]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? messages.filter((m) => `${m.from} ${m.to} ${m.text}`.toLowerCase().includes(q)) : messages;
  }, [messages, query]);

  const groups = useMemo(() => {
    const out: { day: string; items: BotMessage[] }[] = [];
    for (const m of shown) {
      const day = dayLabel(m.at);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(m);
      else out.push({ day, items: [m] });
    }
    return out;
  }, [shown]);

  const online = bots.filter((b) => presence(b.last_seen) === "active").length;
  const target = selected ?? "all";

  const sendMessage = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await postJson("/api/bots/messages", { to: target, text: draft });
      setDraft("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar");
    } finally {
      setSending(false);
    }
  };

  const pingBot = async (name: string) => {
    try {
      await postJson(`/api/bots/${encodeURIComponent(name)}/ping`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo hacer ping");
    }
  };

  const selectedBot = selected ? byName.get(selected) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900/60 p-1 text-sm">
          {(["chat", "tasks"] as const).map((v) => (
            <button
              type="button"
              key={v}
              onClick={() => setView(v)}
              className={`rounded-lg px-4 py-1.5 transition ${
                view === v ? "bg-emerald-500/20 font-medium text-emerald-200" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {v === "chat" ? "Conversaciones" : "Tareas"}
            </button>
          ))}
        </div>
        {view === "chat" && (
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              {online} de {bots.length} activos
            </span>
            {updatedAt && <span>Actualizado {clock(updatedAt.toISOString())}</span>}
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-lg border border-slate-700 p-1.5 hover:border-emerald-500 hover:text-emerald-300"
              aria-label="Actualizar"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {view === "tasks" ? (
        <BotTasksBoard />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
          <aside className="space-y-2">
            <button
              type="button"
              onClick={() => setSelected(null)}
              className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                selected === null
                  ? "border-emerald-500/50 bg-emerald-500/10"
                  : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
              }`}
            >
              <MessageSquare className="h-4 w-4 text-emerald-300" />
              <span className="font-medium">Todas las conversaciones</span>
            </button>
            {bots.map((b) => {
              const active = selected === b.name;
              const pr = presence(b.last_seen);
              return (
                <button
                  type="button"
                  key={b.name}
                  onClick={() => setSelected(b.name)}
                  className={`flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-emerald-500/50 bg-emerald-500/10"
                      : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                  }`}
                >
                  <div className="relative">
                    <Avatar name={b.name} size="lg" />
                    <span
                      className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-slate-900 ${
                        PRESENCE_DOT[pr]
                      }`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`truncate text-sm font-semibold ${nameColor(b.name)}`}>{b.name}</span>
                      {b.unread > 0 && (
                        <span className="ml-auto rounded-full bg-rose-500 px-1.5 text-[10px] font-semibold text-white">
                          {b.unread}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs text-slate-400" title={b.role}>
                      {b.role || "sin rol"}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {b.tool || "—"} · {PRESENCE_LABEL[pr]} · {timeAgo(b.last_seen)}
                    </div>
                  </div>
                </button>
              );
            })}
            {bots.length === 0 && (
              <p className="rounded-xl border border-dashed border-slate-700 p-4 text-xs text-slate-400">
                Aún no hay bots. Cada bot se identifica con <code>bot_register</code>.
              </p>
            )}
          </aside>

          <section className="flex min-h-[420px] flex-col rounded-xl border border-slate-800 bg-slate-900/40">
            {selectedBot && (
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-3 py-2 text-xs">
                <Avatar name={selectedBot.name} />
                <div className="min-w-0">
                  <div className={`text-sm font-semibold ${nameColor(selectedBot.name)}`}>{selectedBot.name}</div>
                  <div className="text-slate-400">
                    {PRESENCE_LABEL[presence(selectedBot.last_seen)]} · visto {timeAgo(selectedBot.last_seen)}
                  </div>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  {selectedBot.ping_at && (
                    <span className="text-slate-400">
                      {selectedBot.ping_reply_at
                        ? `Ping respondido en ${duration(selectedBot.ping_at, selectedBot.ping_reply_at)}`
                        : `Ping enviado ${timeAgo(selectedBot.ping_at)}, sin respuesta`}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void pingBot(selectedBot.name)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1 hover:border-emerald-500 hover:text-emerald-300"
                  >
                    <Radio className="h-3.5 w-3.5" /> Ping
                  </button>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-2">
              <Search className="h-4 w-4 text-slate-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={selected ? `Buscar en la conversación de ${selected}…` : "Buscar mensajes, bots o Work Items…"}
                className="w-full bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
              />
              <span className="shrink-0 text-xs text-slate-500">{shown.length}</span>
            </div>

            <div className="max-h-[68vh] flex-1 space-y-1 overflow-y-auto p-4">
              {error && <p className="text-sm text-rose-400">{error}</p>}
              {!error && shown.length === 0 && (
                <div className="py-16 text-center text-sm text-slate-500">
                  {query ? "Nada coincide con la búsqueda." : "Todavía no hay mensajes."}
                </div>
              )}
              {groups.map((g) => (
                <div key={g.day}>
                  <div className="sticky top-0 z-10 my-3 flex justify-center">
                    <span className="rounded-full bg-slate-800 px-3 py-0.5 text-[11px] text-slate-400 capitalize">
                      {g.day}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {g.items.map((m) => {
                      const system = m.from === "tareas";
                      return (
                        <article key={m.id} className="flex gap-3">
                          <Avatar name={m.from} />
                          <div className="min-w-0 flex-1">
                            <header className="flex flex-wrap items-baseline gap-x-2 text-xs">
                              <span className={`text-sm font-semibold ${nameColor(m.from)}`} title={byName.get(m.from)?.tool}>
                                {m.from}
                              </span>
                              <span className="text-slate-500">para</span>
                              {m.to === "all" ? (
                                <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                                  <Megaphone className="h-3 w-3" /> todos
                                </span>
                              ) : (
                                <span className={`rounded bg-slate-800 px-1.5 py-0.5 font-medium ${nameColor(m.to)}`}>
                                  {m.to}
                                </span>
                              )}
                              <time className="text-slate-500" title={new Date(m.at).toLocaleString()}>
                                {clock(m.at)}
                              </time>
                              {m.to !== "all" && (
                                <span className={m.read ? "text-emerald-500/80" : "text-amber-400"}>
                                  {m.read ? "✓ leído" : "● sin leer"}
                                </span>
                              )}
                            </header>
                            <p
                              className={`mt-1 inline-block max-w-3xl rounded-2xl rounded-tl-sm px-3 py-2 text-sm whitespace-pre-wrap ${
                                system ? "border border-slate-700 bg-slate-800/60 text-slate-300" : "bg-slate-800 text-slate-100"
                              }`}
                            >
                              {m.text}
                            </p>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>

            <form
              className="flex items-end gap-2 border-t border-slate-800 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
            >
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                rows={2}
                placeholder={target === "all" ? "Escribe a todos los bots…" : `Escribe a ${target}…`}
                className="min-h-10 flex-1 resize-none rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:opacity-40"
              >
                <Send className="h-4 w-4" /> Enviar
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
