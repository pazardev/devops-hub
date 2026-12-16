import { useState } from "react";
import { BookOpen, Check, Copy, ExternalLink, KeyRound, X } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
}

type HelpTab = "setup" | "flows";

const ENV_TEMPLATE = `AZURE_DEVOPS_EXT_PAT=tu_pat_full_access_aqui
TEAMS_WEBHOOK_DEV=https://prod-xx.westus.logic.azure.com:443/workflows/...
TEAMS_WEBHOOK_DEV_QA=https://prod-xx.westus.logic.azure.com:443/workflows/...`;

const SECTIONS = [
  {
    title: "Pestaña Work Items (Azure Boards)",
    items: [
      {
        name: "Actualizar",
        desc: "Sincroniza en vivo todos los proyectos de la organización desde Azure Boards (stream SSE) sin borrar la tabla actual y guarda el resultado en SQLite.",
      },
      {
        name: "Filtros múltiples + Zustand",
        desc: "Filtra por Proyecto, Asignado (incluye Sin asignar), Tipo, Estado, Prioridad, Tag e Iteración con buscador interno. Tus filtros se guardan automáticamente en el navegador.",
      },
      {
        name: "Seleccionar visibles / Copiar IDs",
        desc: "Marca uno o varios ítems para copiar sus IDs separados por coma, o copia todos los filtrados de un clic.",
      },
      {
        name: "Resolver bloqueos (N)",
        desc: "Consulta en paralelo las relaciones de los ítems en estado Blocked o Dependency visibles o seleccionados y las muestra en la fila.",
      },
      {
        name: "Avisar QA (N)",
        desc: "Prepara automáticamente el comunicado para Microsoft Teams (canal DEV_QA) incluyendo únicamente enlaces a los Work Items.",
      },
      {
        name: "Mover a... / Crear PR",
        desc: "Cambia el estado del Work Item en Azure Boards (New, In Progress, Ready, QA) o precarga su ID y título en la pestaña Pull Requests.",
      },
    ],
  },
  {
    title: "Pestaña Pull Requests (Multi-Repo)",
    items: [
      {
        name: "Actualizar y Previsualizar PRs",
        desc: "Escanea los repositorios locales (dry-run en vivo vía SSE), detecta commits incluidos, Work Items y PRs activos, y guarda el resultado en SQLite.",
      },
      {
        name: "Confirmar y Crear PR(s)",
        desc: "Empuja ramas locales si hace falta y crea los PRs seleccionados en Azure DevOps con auto-complete (borrando ramas temporales y protegiendo develop, release/* y main).",
      },
      {
        name: "Mensaje generado para Teams (DEV)",
        desc: "Al crear PRs con éxito, genera automáticamente el aviso listo para copiar o abrir en la pestaña Teams.",
      },
    ],
  },
  {
    title: "Pestaña Revisiones (PRs del Equipo)",
    items: [
      {
        name: "Exclusión automática + Auto-actualizar (30s)",
        desc: "Lista los PRs activos creados por otros miembros del equipo, permite aprobar/votar en un clic, copiar URLs para compartir y avisa cuando llegan nuevos PRs según Configuraciones.",
      },
    ],
  },
  {
    title: "Pestaña Teams, MCP y Configuraciones",
    items: [
      {
        name: "Teams",
        desc: "Auto-genera borradores desde PRs activos (con selector), paso a QA o resumen diario, mostrando vista previa obligatoria antes de enviar.",
      },
      {
        name: "MCP",
        desc: "Muestra cómo conectar el servidor MCP (11 herramientas) a Antigravity, Claude Desktop y Claude Code.",
      },
      {
        name: "Configuraciones",
        desc: "Configura en SQLite de qué personas quieres recibir alertas cuando aparezcan nuevos PRs por revisar.",
      },
    ],
  },
];

export function HelpModal({ open, onClose }: Props) {
  const [tab, setTab] = useState<HelpTab>("setup");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!open) return null;

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const CopyBtn = ({ id, text, label = "Copiar" }: { id: string; text: string; label?: string }) => (
    <button
      type="button"
      onClick={() => copy(id, text)}
      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
    >
      {copiedKey === id ? (
        <>
          <Check className="h-3 w-3 text-emerald-400" />
          Copiado
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" />
          {label}
        </>
      )}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Ayuda y Configuración — DevOps Hub
            </h2>
            <p className="text-xs text-slate-400">
              Guía para obtener tokens, webhooks de Teams, despliegue en Windows/Linux y uso del panel.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex gap-2 border-b border-slate-800 bg-slate-950/60 px-6 py-2.5">
          <button
            onClick={() => setTab("setup")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === "setup"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Tokens, Webhooks y Windows
          </button>
          <button
            onClick={() => setTab("flows")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === "flows"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Botones y Flujos
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-6">
          {tab === "setup" ? (
            <div className="space-y-6 text-xs leading-relaxed text-slate-300">
              {/* 1. AZURE_DEVOPS_EXT_PAT */}
              <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-indigo-300">
                    1. Cómo sacar AZURE_DEVOPS_EXT_PAT (Full Access)
                  </h3>
                  <a
                    href="https://dev.azure.com/your-org/_usersSettings/tokens"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25"
                  >
                    Abrir Personal Access Tokens
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <ol className="list-inside list-decimal space-y-1 text-slate-300">
                  <li>
                    Ingresa a <code className="text-indigo-300">https://dev.azure.com/your-org</code> y haz clic en el ícono de{" "}
                    <strong>User Settings</strong> (engranaje/persona arriba a la derecha, junto a tu avatar) →{" "}
                    <strong>Personal access tokens</strong>.
                  </li>
                  <li>
                    Haz clic en <strong>+ New Token</strong>.
                  </li>
                  <li>
                    <strong>Name:</strong> escribe por ejemplo <code className="text-slate-200">devops-hub</code>.
                  </li>
                  <li>
                    <strong>Organization:</strong> selecciona <code className="text-slate-200">tu-organizacion</code> (o{" "}
                    <em>All accessible organizations</em>).
                  </li>
                  <li>
                    <strong>Expiration:</strong> elige la vigencia (ej. 90 días o <em>Custom defined</em> hasta 1 año).
                  </li>
                  <li>
                    <strong>Scopes:</strong> selecciona <strong>Full access</strong> (si no aparece directo, marca{" "}
                    <em>Show all scopes</em> y elige <strong>Full access</strong>).
                  </li>
                  <li>
                    Haz clic en <strong>Create</strong> y <strong>copia el token inmediatamente</strong> (Azure DevOps no lo vuelve a mostrar).
                  </li>
                </ol>
              </div>

              {/* 2. TEAMS WEBHOOKS */}
              <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <h3 className="text-sm font-semibold text-violet-300">
                  2. Cómo extraer o crear TEAMS_WEBHOOK_DEV y TEAMS_WEBHOOK_DEV_QA
                </h3>
                <div className="space-y-2">
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                    <div className="flex items-center justify-between font-semibold text-slate-200">
                      <span>A. Si ya los tienes configurados en tu equipo Linux (~/.bashrc)</span>
                      <CopyBtn id="grep-teams" text="grep TEAMS_WEBHOOK ~/.bashrc" />
                    </div>
                    <p className="mt-1 text-slate-400">
                      Ejecuta <code className="text-slate-200">grep TEAMS_WEBHOOK ~/.bashrc</code> en tu terminal y copia ambas URLs en el archivo <code className="text-slate-200">.env</code>.
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                    <div className="font-semibold text-slate-200">
                      B. Si necesitas crearlos desde Microsoft Teams / Power Automate
                    </div>
                    <ol className="mt-1.5 list-inside list-decimal space-y-1 text-slate-300">
                      <li>
                        En Microsoft Teams, abre el chat o canal destino (<strong>DEV</strong> o <strong>DEV + QA</strong>), haz clic en{" "}
                        <strong>••• → Workflows</strong> (o entra a <strong>Power Automate → Create</strong>).
                      </li>
                      <li>
                        Crea un flujo con el disparador <strong>When a Teams webhook request is received</strong>.
                      </li>
                      <li>
                        En <em>Who can trigger the flow?</em> elige <strong>Anyone</strong> (o usuarios del tenant según política de tu organización).
                      </li>
                      <li>
                        Agrega la acción <strong>Post message in a chat or channel</strong>:
                        <ul className="mt-1 list-inside list-disc pl-4 text-slate-400">
                          <li><strong>Post as:</strong> Flow bot</li>
                          <li><strong>Post in:</strong> Group chat / Channel (elige el grupo correspondiente)</li>
                          <li>
                            <strong>Message:</strong> en expresión dinámica coloca{" "}
                            <code className="text-slate-200">@&#123;triggerBody()?['text']&#125;</code>
                          </li>
                        </ul>
                      </li>
                      <li>
                        Guarda el flujo y copia la <strong>HTTP POST URL</strong> generada en el trigger; esa URL es el valor de{" "}
                        <code className="text-slate-200">TEAMS_WEBHOOK_DEV</code> o{" "}
                        <code className="text-slate-200">TEAMS_WEBHOOK_DEV_QA</code>.
                      </li>
                    </ol>
                  </div>
                </div>
              </div>

              {/* 3. .env & Windows/Linux */}
              <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-emerald-300">
                    3. Guardar en .env y levantar en Linux o Windows
                  </h3>
                  <CopyBtn id="env-tpl" text={ENV_TEMPLATE} label="Copiar plantilla .env" />
                </div>
                <p className="text-slate-400">
                  Crea el archivo <code className="text-slate-200">.env</code> en la raíz del repositorio (<code className="text-slate-200">devops-hub/.env</code>):
                </p>
                <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 p-3 font-mono text-[11px] text-slate-200">
                  {ENV_TEMPLATE}
                </pre>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                    <div className="font-semibold text-slate-200">Linux / macOS / WSL</div>
                    <p className="mt-1 text-slate-400">
                      Verifica que tengas tu llave en <code className="text-slate-200">~/.ssh</code> y ejecuta:
                    </p>
                    <code className="mt-1 block font-mono text-[11px] text-indigo-300">
                      docker compose up -d --force-recreate devops-hub
                    </code>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                    <div className="font-semibold text-slate-200">Windows (Docker Desktop + WSL2)</div>
                    <p className="mt-1 text-slate-400">
                      Verifica que existan <code className="text-slate-200">%USERPROFILE%\.ssh</code> y{" "}
                      <code className="text-slate-200">%USERPROFILE%\.gitconfig</code>, y en PowerShell ejecuta:
                    </p>
                    <code className="mt-1 block font-mono text-[11px] text-indigo-300">
                      docker compose up -d --force-recreate devops-hub
                    </code>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {SECTIONS.map((sec) => (
                <div key={sec.title} className="space-y-2">
                  <h3 className="text-xs font-semibold tracking-wide text-indigo-300 uppercase">
                    {sec.title}
                  </h3>
                  <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
                    {sec.items.map((it) => (
                      <div key={it.name} className="p-3">
                        <div className="text-xs font-semibold text-slate-100">{it.name}</div>
                        <div className="mt-0.5 text-xs leading-relaxed text-slate-400">{it.desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
