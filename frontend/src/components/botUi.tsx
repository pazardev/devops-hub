const HUES = [
  "bg-indigo-500/20 text-indigo-300 ring-indigo-500/40",
  "bg-emerald-500/20 text-emerald-300 ring-emerald-500/40",
  "bg-sky-500/20 text-sky-300 ring-sky-500/40",
  "bg-amber-500/20 text-amber-300 ring-amber-500/40",
  "bg-rose-500/20 text-rose-300 ring-rose-500/40",
  "bg-violet-500/20 text-violet-300 ring-violet-500/40",
  "bg-teal-500/20 text-teal-300 ring-teal-500/40",
];

const TEXT_HUES = [
  "text-indigo-300",
  "text-emerald-300",
  "text-sky-300",
  "text-amber-300",
  "text-rose-300",
  "text-violet-300",
  "text-teal-300",
];

function hash(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

export function nameColor(name: string): string {
  return TEXT_HUES[hash(name) % TEXT_HUES.length];
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const dim = size === "sm" ? "h-6 w-6 text-[10px]" : size === "lg" ? "h-10 w-10 text-sm" : "h-8 w-8 text-xs";
  const special = name === "tareas" ? "bg-slate-700/60 text-slate-300 ring-slate-500/40" : HUES[hash(name) % HUES.length];
  return (
    <span
      title={name}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase ring-1 ${dim} ${special}`}
    >
      {name === "all" ? "★" : name.slice(0, 2)}
    </span>
  );
}

export function timeAgo(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 45) return "hace un momento";
  if (s < 3600) return `hace ${Math.max(1, Math.floor(s / 60))} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  return `hace ${Math.floor(s / 86400)} d`;
}

export function isOnline(iso: string): boolean {
  return Date.now() - new Date(iso).getTime() < 5 * 60 * 1000;
}

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Hoy";
  if (d.toDateString() === y.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" });
}

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
}

export type BotPresence = "active" | "idle" | "offline";

export function presence(iso: string): BotPresence {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 5 * 60 * 1000) return "active";
  if (ms < 60 * 60 * 1000) return "idle";
  return "offline";
}

export const PRESENCE_LABEL: Record<BotPresence, string> = {
  active: "Activo",
  idle: "Quieto",
  offline: "Sin señal",
};

export const PRESENCE_DOT: Record<BotPresence, string> = {
  active: "bg-emerald-400",
  idle: "bg-amber-400",
  offline: "bg-slate-600",
};

export function duration(fromIso: string, toIso: string): string {
  const s = Math.max(0, Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.round(s / 3600)} h`;
}
