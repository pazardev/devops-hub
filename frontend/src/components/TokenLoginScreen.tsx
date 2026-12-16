import { useState } from "react";
import {
  AlertCircle,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { api } from "../api";
import type { AuthProfile } from "../types";

interface Props {
  initialError?: string | null;
  onAuthenticated: (profile: AuthProfile) => void;
}

export function TokenLoginScreen({ initialError, onAuthenticated }: Props) {
  const [pat, setPat] = useState("");
  const [showPat, setShowPat] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [organization, setOrganization] = useState("https://dev.azure.com/your-org");
  const [label, setLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    initialError && !initialError.includes("No hay un token PAT configurado")
      ? initialError
      : null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPat = pat.trim();
    if (!cleanPat) {
      setError("Debes ingresar tu token PAT de Azure DevOps.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.addAccount({
        label: label.trim(),
        organization: organization.trim() || "https://dev.azure.com/your-org",
        pat: cleanPat,
        activate: true,
      });
      const profile = await api.getAuthProfile(true);
      if (!profile.authenticated) {
        setError(profile.error || "No se pudo validar la sesión con el token ingresado.");
        return;
      }
      onAuthenticated(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error validando el token PAT.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-8 text-slate-100">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-800 bg-slate-900/75 p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/15 text-indigo-400">
            <GitBranch className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-100">DevOps Hub</h1>
          <p className="mt-1 text-xs text-slate-400">
            Ingresa tu Personal Access Token (PAT) de Azure DevOps para continuar.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
              Token PAT *
            </label>
            <div className="relative">
              <input
                type={showPat ? "text" : "password"}
                value={pat}
                onChange={(e) => setPat(e.target.value)}
                placeholder="Pega aquí tu token de Azure DevOps..."
                autoFocus
                autoComplete="off"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pr-10 pl-3.5 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPat((v) => !v)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-200"
                tabIndex={-1}
                title={showPat ? "Ocultar token" : "Mostrar token"}
              >
                {showPat ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300"
            >
              {showAdvanced ? "Ocultar opciones avanzadas" : "Opciones avanzadas (organización / etiqueta)"}
            </button>
            {showAdvanced && (
              <div className="mt-3 space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300">
                    Organización Azure DevOps
                  </label>
                  <input
                    type="text"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="https://dev.azure.com/your-org"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-300">
                    Etiqueta de cuenta (opcional)
                  </label>
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Ej: Mi cuenta principal"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Validando token...
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" />
                Conectar
              </>
            )}
          </button>
        </form>

        <div className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[11px] text-slate-400">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            El token se valida contra Azure DevOps y se almacena encriptado (AES/Fernet) en la base
            de datos SQLite local, sin usar variables de entorno.
          </span>
        </div>
      </div>
    </div>
  );
}
