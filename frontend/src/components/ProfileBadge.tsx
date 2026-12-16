import { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  RefreshCw,
  Settings,
  ShieldAlert,
  UserCheck,
  Users,
} from "lucide-react";
import { api } from "../api";
import type { AccountInfo, AuthProfile } from "../types";

interface Props {
  profile: AuthProfile | null;
  loading: boolean;
  onRefresh: () => void;
  onAccountChanged: (profile: AuthProfile) => void;
  onOpenSettings: () => void;
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ProfileBadge({
  profile,
  loading,
  onRefresh,
  onAccountChanged,
  onOpenSettings,
}: Props) {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    if (!open) return;
    api
      .getAccounts()
      .then(setAccounts)
      .catch(() => {});
  }, [open]);

  const handleSwitch = async (id: string) => {
    setSwitchingId(id);
    try {
      const nextProfile = await api.activateAccount(id);
      onAccountChanged(nextProfile);
      const updated = await api.getAccounts();
      setAccounts(updated);
    } finally {
      setSwitchingId(null);
    }
  };

  const displayName = profile?.display_name || (loading ? "Verificando..." : "Sin autenticar");
  const shortName = displayName.split(" ").slice(0, 2).join(" ");
  const isOk = Boolean(profile?.authenticated);

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs transition hover:border-indigo-500"
        title="Perfil autenticado y cambio rápido de cuenta"
      >
        <div
          className={`relative flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold ${
            isOk ? "bg-indigo-600 text-white" : "bg-rose-500/20 text-rose-300"
          }`}
        >
          {getInitials(displayName)}
          <span
            className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-slate-950 ${
              loading ? "bg-amber-400 animate-pulse" : isOk ? "bg-emerald-400" : "bg-rose-500"
            }`}
          />
        </div>
        <div className="hidden text-left sm:block">
          <div className="max-w-[130px] truncate font-medium text-slate-200">{shortName}</div>
        </div>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-slate-700 bg-slate-900 p-3.5 shadow-2xl">
          <div className="flex items-start gap-3 border-b border-slate-800 pb-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
                isOk ? "bg-indigo-600 text-white" : "bg-rose-500/20 text-rose-300"
              }`}
            >
              {getInitials(displayName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-semibold text-slate-100">{displayName}</span>
                {isOk ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                )}
              </div>
              {profile?.unique_name && (
                <p className="truncate text-xs text-slate-400">{profile.unique_name}</p>
              )}
              {profile?.organization && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Org: <span className="font-mono text-slate-300">{profile.organization}</span>
                </p>
              )}
            </div>
          </div>

          <div className="mt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-2">
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
                PAT activo
              </span>
              <span
                className={`font-mono text-[11px] font-medium ${
                  profile?.pat_configured ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {profile?.pat_configured ? profile.pat_masked || "Activo" : "No configurado"}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-2">
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <UserCheck className="h-3.5 w-3.5 text-indigo-400" />
                Webhooks Teams
              </span>
              <span className="font-mono text-[11px] text-slate-200">
                {profile?.teams_webhooks_configured?.length
                  ? profile.teams_webhooks_configured.join(", ")
                  : "Ninguno"}
              </span>
            </div>

            {accounts.length > 0 && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Users className="h-3 w-3 text-indigo-400" />
                  Cambiar cuenta
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {accounts.map((acc) => (
                    <button
                      key={acc.id}
                      onClick={() => !acc.is_active && handleSwitch(acc.id)}
                      disabled={switchingId === acc.id}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                        acc.is_active
                          ? "bg-indigo-600/20 text-indigo-200"
                          : "text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{acc.label}</div>
                        <div className="truncate text-[10px] text-slate-400">
                          {acc.unique_name || acc.pat_masked || "Sin PAT"}
                        </div>
                      </div>
                      {acc.is_active && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {profile?.error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-300">
                {profile.error}
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800 pt-2.5">
            <button
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refrescar
            </button>
            <button
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Settings className="h-3.5 w-3.5" />
              Cuentas / Config
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
