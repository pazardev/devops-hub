import { useState } from "react";
import {
  BookOpen,
  Check,
  Cloud,
  Copy,
  ExternalLink,
  KeyRound,
  MessageSquare,
  Terminal,
} from "lucide-react";
import { PowerAutomateFlowDiagram } from "./PowerAutomateFlowDiagram";

type SubTab = "pat" | "teams" | "aws" | "deploy" | "flows";

const ENV_TEMPLATE = `AZURE_DEVOPS_EXT_PAT=tu_pat_full_access_aqui
TEAMS_WEBHOOK_DEV=https://prod-xx.westus.logic.azure.com:443/workflows/...
TEAMS_WEBHOOK_DEV_QA=https://prod-xx.westus.logic.azure.com:443/workflows/...`;

const AWS_CONFIG_TEMPLATE = `[profile devops-hub-dev]
region = us-east-1
output = json`;

const AWS_CREDENTIALS_TEMPLATE = `[devops-hub-dev]
aws_access_key_id = AKIA...
aws_secret_access_key = ...
# aws_session_token = ... (solo si usas credenciales temporales/SSO)`;

const AWS_CLI_LINUX = `curl "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscliv2.zip
unzip /tmp/awscliv2.zip -d /tmp
sudo /tmp/aws/install
rm -rf /tmp/awscliv2.zip /tmp/aws
aws --version`;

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
    title: "Pestaña Revisiones y Pipelines",
    items: [
      {
        name: "Exclusión automática + Auto-actualizar (30s)",
        desc: "Lista los PRs activos creados por otros miembros del equipo, permite aprobar/votar en un clic, copiar URLs para compartir y avisa cuando llegan nuevos PRs según Configuraciones.",
      },
      {
        name: "Monitoreo de Pipelines (DevOps)",
        desc: "Consulta las últimas ejecuciones en el proyecto DevOps con auto-actualización cada 30s y alertas en la campana superior cuando falla algún pipeline vigilado.",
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
        name: "Configuraciones (Multi-cuenta, Webhooks, AWS y Alertas)",
        desc: "Administra múltiples cuentas de Azure DevOps (PAT), configura webhooks de Microsoft Teams, cuentas/ambientes AWS y define alertas de PRs y Pipelines.",
      },
      {
        name: "AWS Cloud (Despliegues y CloudWatch Logs)",
        desc: "Inspecciona servicios ECS/Fargate, funciones Lambda, CodePipeline, CloudFront y consulta logs en CloudWatch Logs con filtros de errores.",
      },
    ],
  },
];

export function HelpTab() {
  const [tab, setTab] = useState<SubTab>("pat");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
    <div className="space-y-5">
      {/* Horizontal Segmented Sub-Tabs (matching SettingsTab) */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-2">
        <button
          onClick={() => setTab("pat")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            tab === "pat"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <KeyRound className="h-4 w-4" />
          Token Azure DevOps
        </button>

        <button
          onClick={() => setTab("teams")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            tab === "teams"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          Webhooks Teams
        </button>

        <button
          onClick={() => setTab("aws")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            tab === "aws"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <Cloud className="h-4 w-4" />
          Perfiles AWS
        </button>

        <button
          onClick={() => setTab("deploy")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            tab === "deploy"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <Terminal className="h-4 w-4" />
          Despliegue & .env
        </button>

        <button
          onClick={() => setTab("flows")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            tab === "flows"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <BookOpen className="h-4 w-4" />
          Botones y Flujos
        </button>
      </div>

      {tab === "pat" && (
        <div className="space-y-5 text-xs leading-relaxed text-slate-300">
          {/* 1. AZURE_DEVOPS_EXT_PAT */}
          <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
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
            <p className="text-slate-400">
              Puedes configurarlo como variable de entorno (<code className="text-slate-200">AZURE_DEVOPS_EXT_PAT</code>) o agregar varias cuentas directamente en <strong>Configuraciones → Cuentas Azure DevOps</strong>.
            </p>
            <ol className="list-inside list-decimal space-y-1 text-slate-300">
              <li>
                Ingresa a <code className="text-indigo-300">https://dev.azure.com/your-org</code> y haz clic en{" "}
                <strong>User Settings</strong> (arriba a la derecha, junto a tu avatar) →{" "}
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
        </div>
      )}

      {tab === "teams" && (
        <div className="space-y-5 text-xs leading-relaxed text-slate-300">
          {/* 2. TEAMS WEBHOOKS */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-violet-300">
                2. Cómo extraer o crear Webhooks de Microsoft Teams (Power Automate)
              </h3>
              <a
                href="https://make.powerautomate.com"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/15 px-2.5 py-1 text-[11px] font-medium text-violet-200 hover:bg-violet-500/25"
              >
                Abrir Power Automate
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <p className="text-slate-400">
              Puedes guardarlos en <strong>Configuraciones → Webhooks de Microsoft Teams</strong> (se almacenan en SQLite sin reiniciar el contenedor) o definirlos en <code className="text-slate-200">.env</code>.
            </p>

            {/* Interactive React Flow diagram */}
            <PowerAutomateFlowDiagram />

            <div className="grid gap-3 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="font-semibold text-slate-200">
                  A. Si ya los tienes guardados en tu equipo
                </div>
                <div className="space-y-2 text-slate-400">
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                    <div className="flex items-center justify-between font-medium text-slate-200">
                      <span>Linux / macOS (Bash / Zsh)</span>
                      <CopyBtn id="grep-teams" text="grep TEAMS_WEBHOOK ~/.bashrc ~/.zshrc 2>/dev/null" />
                    </div>
                    <code className="mt-1 block font-mono text-[11px] text-indigo-300">
                      grep TEAMS_WEBHOOK ~/.bashrc ~/.zshrc 2&gt;/dev/null
                    </code>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                    <div className="flex items-center justify-between font-medium text-slate-200">
                      <span>Windows (PowerShell)</span>
                      <CopyBtn id="ps-teams" text="Get-ChildItem Env:TEAMS_WEBHOOK_*" />
                    </div>
                    <code className="mt-1 block font-mono text-[11px] text-indigo-300">
                      Get-ChildItem Env:TEAMS_WEBHOOK_*
                    </code>
                  </div>
                </div>
                <p className="text-slate-400">
                  Copia las URLs resultantes y pégalas en <strong>Configuraciones → Webhooks Teams</strong> o en <code className="text-slate-200">.env</code>.
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex items-center justify-between font-semibold text-slate-200">
                  <span>B. Guía paso a paso en Power Automate</span>
                  <CopyBtn id="pa-expr" text="triggerBody()?['text']" label="Copiar expresión" />
                </div>
                <ol className="list-inside list-decimal space-y-1.5 text-slate-300">
                  <li>
                    En Microsoft Teams, ve al grupo o canal destino (<strong>DEV</strong> o <strong>DEV + QA</strong>) →{" "}
                    <strong>••• → Workflows</strong> (o entra a <strong>make.powerautomate.com → + Create → Instant cloud flow</strong>).
                  </li>
                  <li>
                    Selecciona el disparador <strong>When a Teams webhook request is received</strong> y en{" "}
                    <em>Who can trigger the flow?</em> elige <strong>Anyone</strong>.
                  </li>
                  <li>
                    Haz clic en <strong>+ New step</strong> → busca <strong>Microsoft Teams</strong> → elige{" "}
                    <strong>Post message in a chat or channel</strong>:
                    <ul className="mt-1 list-inside list-disc pl-4 text-slate-400">
                      <li><strong>Post as:</strong> <code className="text-slate-200">Flow bot</code></li>
                      <li><strong>Post in:</strong> <code className="text-slate-200">Group chat</code> (o <code className="text-slate-200">Channel</code>) y elige el grupo destino.</li>
                      <li>
                        <strong>Message:</strong> haz clic en el ícono de fórmula (<code className="text-slate-200">fx</code>) → pestaña <em>Expression</em> → pega{" "}
                        <code className="text-indigo-300">triggerBody()?['text']</code> → <strong>OK</strong>.
                      </li>
                    </ul>
                  </li>
                  <li>
                    Pulsa <strong>Save</strong> (arriba a la derecha). Al guardar, abre de nuevo el primer bloque (<em>Trigger</em>) y copia la{" "}
                    <strong>HTTP POST URL</strong> generada.
                  </li>
                  <li>
                    Pega esa URL en <strong>Configuraciones → Webhooks de Microsoft Teams</strong> para <code className="text-slate-200">DEV</code> o <code className="text-slate-200">DEV_QA</code>.
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "deploy" && (
        <div className="space-y-5 text-xs leading-relaxed text-slate-300">
          {/* 3. .env & Windows/Linux/macOS */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-emerald-300">
                3. Plantilla .env y ejecución en Linux, Windows y macOS
              </h3>
              <CopyBtn id="env-tpl" text={ENV_TEMPLATE} label="Copiar plantilla .env" />
            </div>
            <p className="text-slate-400">
              Crea el archivo <code className="text-slate-200">.env</code> en la raíz del repositorio (<code className="text-slate-200">devops-hub/.env</code>) con tus variables base (también puedes gestionar múltiples cuentas y webhooks desde <strong>Configuraciones</strong>):
            </p>
            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-200">
              {ENV_TEMPLATE}
            </pre>
            <div className="grid gap-3 lg:grid-cols-3">
              <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="font-semibold text-slate-200">Linux (Ubuntu / Debian / WSL)</div>
                <ul className="list-inside list-disc space-y-1 text-slate-400">
                  <li>Llave SSH en <code className="text-slate-200">~/.ssh</code> y Git en <code className="text-slate-200">~/.gitconfig</code>.</li>
                  <li>Levanta o recrea el servicio:</li>
                </ul>
                <code className="block rounded bg-slate-900 p-2 font-mono text-[11px] text-indigo-300">
                  docker compose up -d --force-recreate devops-hub
                </code>
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="font-semibold text-slate-200">Windows (PowerShell + Docker Desktop)</div>
                <ul className="list-inside list-disc space-y-1 text-slate-400">
                  <li>Verifica <code className="text-slate-200">%USERPROFILE%\.ssh</code> y <code className="text-slate-200">%USERPROFILE%\.gitconfig</code>.</li>
                  <li>En PowerShell (opcional si no usas <code className="text-slate-200">.env</code>):</li>
                </ul>
                <code className="block rounded bg-slate-900 p-2 font-mono text-[11px] text-amber-300">
                  $env:AZURE_DEVOPS_EXT_PAT="tu_pat"
                </code>
                <code className="block rounded bg-slate-900 p-2 font-mono text-[11px] text-indigo-300">
                  docker compose up -d --force-recreate devops-hub
                </code>
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="font-semibold text-slate-200">macOS (Docker Desktop / OrbStack)</div>
                <ul className="list-inside list-disc space-y-1 text-slate-400">
                  <li>Verifica <code className="text-slate-200">~/.ssh</code> y permisos <code className="text-slate-200">chmod 600 ~/.ssh/id_*</code>.</li>
                  <li>En Terminal (Zsh):</li>
                </ul>
                <code className="block rounded bg-slate-900 p-2 font-mono text-[11px] text-indigo-300">
                  docker compose up -d --force-recreate devops-hub
                </code>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "aws" && (
        <div className="space-y-5 text-xs leading-relaxed text-slate-300">
          {/* 4. AWS PROFILE */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h3 className="text-sm font-semibold text-amber-300">
              4. Cómo configurar cuentas y perfiles de AWS (DEV / QA / PROD)
            </h3>
            <p className="text-slate-400">
              Puedes conectar varias cuentas o ambientes de AWS para revisar despliegues (ECS, Lambda, CodePipeline, CloudFront) y consultar CloudWatch Logs tanto desde la pestaña <strong>AWS Cloud</strong> como desde el <strong>MCP</strong>.
            </p>

            <div className="grid gap-3 lg:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="font-semibold text-slate-200">
                  A. Desde la interfaz (Access Key + Secret Key)
                </div>
                <ol className="list-inside list-decimal space-y-1 text-slate-300">
                  <li>
                    Ve a <strong>Configuraciones → AWS Cloud</strong> y selecciona <strong>Access Key + Secret Key</strong>.
                  </li>
                  <li>
                    Escribe una etiqueta (ej. <code className="text-slate-200">DevOps Hub DEV</code>), elige el ambiente (<code className="text-slate-200">DEV</code>, <code className="text-slate-200">QA</code>, <code className="text-slate-200">PROD</code>) y la región (ej. <code className="text-slate-200">us-east-1</code>).
                  </li>
                  <li>
                    Pega <code className="text-slate-200">AWS_ACCESS_KEY_ID</code>, <code className="text-slate-200">AWS_SECRET_ACCESS_KEY</code> y opcionalmente <code className="text-slate-200">Session Token</code> (si usas credenciales temporales/SSO).
                  </li>
                  <li>
                    Pulsa <strong>Agregar</strong>: el backend valida la identidad con <code className="text-indigo-300">sts:GetCallerIdentity</code> y la guarda en SQLite.
                  </li>
                </ol>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex items-center justify-between font-semibold text-slate-200">
                  <span>B. Usando perfiles locales (~/.aws)</span>
                  <CopyBtn id="aws-creds" text={AWS_CREDENTIALS_TEMPLATE} label="Copiar credentials" />
                </div>
                <p className="text-slate-400">
                  Si ya usas AWS CLI en tu equipo, el contenedor monta la carpeta <code className="text-slate-200">.aws</code> en modo lectura (<code className="text-slate-200">/root/.aws:ro</code>):
                </p>
                <ul className="list-inside list-disc space-y-0.5 text-[11px] text-slate-400">
                  <li><strong>Linux / macOS:</strong> <code className="text-slate-200">~/.aws/config</code> y <code className="text-slate-200">~/.aws/credentials</code></li>
                  <li><strong>Windows:</strong> <code className="text-slate-200">%USERPROFILE%\.aws\config</code> y <code className="text-slate-200">%USERPROFILE%\.aws\credentials</code></li>
                </ul>
                <p className="text-slate-400">
                  Luego en <strong>Configuraciones → AWS Cloud</strong> elige <strong>Perfil ~/.aws</strong> e ingresa el nombre del perfil.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      ~/.aws/config
                    </div>
                    <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 p-2 font-mono text-[10px] text-slate-200">
                      {AWS_CONFIG_TEMPLATE}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      ~/.aws/credentials
                    </div>
                    <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 p-2 font-mono text-[10px] text-slate-200">
                      {AWS_CREDENTIALS_TEMPLATE}
                    </pre>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  Si usas AWS SSO, ejecuta primero <code className="text-indigo-300">aws sso login --profile devops-hub-dev</code> en tu host para refrescar el token local.
                </p>
              </div>
            </div>
          </div>

          {/* 4B. Install AWS CLI v2 & configure SSO */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h3 className="text-sm font-semibold text-amber-300">
              Instalar AWS CLI v2 y configurar SSO (<code className="font-mono">aws configure sso</code>)
            </h3>

            <div className="grid gap-3 lg:grid-cols-3">
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex items-center justify-between font-semibold text-slate-200">
                  <span>Linux (Ubuntu / Debian)</span>
                  <CopyBtn id="aws-cli-linux" text={AWS_CLI_LINUX} label="Copiar" />
                </div>
                <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 p-2 font-mono text-[10px] text-indigo-300">
                  {AWS_CLI_LINUX}
                </pre>
                <p className="text-[11px] text-slate-400">
                  Alternativa Snap: <code className="text-slate-200">sudo snap install aws-cli --classic</code> (si falta <code className="text-slate-200">unzip</code>: <code className="text-slate-200">sudo apt install -y unzip curl</code>).
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex items-center justify-between font-semibold text-slate-200">
                  <span>Windows (PowerShell)</span>
                  <CopyBtn id="aws-cli-win" text="winget install Amazon.AWSCLI" label="Copiar" />
                </div>
                <code className="block rounded-lg border border-slate-800 bg-slate-900 p-2 font-mono text-[11px] text-indigo-300">
                  winget install Amazon.AWSCLI
                </code>
                <p className="text-[11px] text-slate-400">
                  Luego abre una nueva terminal PowerShell y verifica con <code className="text-slate-200">aws --version</code>.
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex items-center justify-between font-semibold text-slate-200">
                  <span>macOS (Homebrew)</span>
                  <CopyBtn id="aws-cli-mac" text="brew install awscli" label="Copiar" />
                </div>
                <code className="block rounded-lg border border-slate-800 bg-slate-900 p-2 font-mono text-[11px] text-indigo-300">
                  brew install awscli
                </code>
                <p className="text-[11px] text-slate-400">
                  Verifica la instalación ejecutando <code className="text-slate-200">aws --version</code>.
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between font-semibold text-slate-200">
                <span>Ejecutar aws configure sso</span>
                <CopyBtn id="aws-sso-cmd" text="aws configure sso" label="Copiar comando" />
              </div>
              <ol className="list-inside list-decimal space-y-1 text-slate-300">
                <li>
                  <strong>SSO session name:</strong> nombre corto para tu sesión (ej. <code className="text-slate-200">devops-hub</code>).
                </li>
                <li>
                  <strong>SSO start URL:</strong> URL del portal AWS Access de tu organización sin el <code className="text-slate-200">#/?tab=accounts</code> (ej.{" "}
                  <code className="text-slate-200">https://d-xxxxxxxxxx.awsapps.com/start</code>).
                </li>
                <li>
                  <strong>SSO region:</strong> región donde está configurado el SSO (ej. <code className="text-slate-200">us-east-2</code> o <code className="text-slate-200">us-east-1</code>).
                </li>
                <li>
                  <strong>SSO registration scopes [sso:account:access]:</strong> presiona <strong>Enter</strong> para aceptar el valor por defecto <code className="text-slate-200">sso:account:access</code>.
                </li>
                <li>
                  Se abrirá el navegador para autorizar; luego elige la <strong>cuenta</strong> (DEV/QA/PROD), el <strong>rol</strong> y el <strong>nombre del perfil</strong> (ej. <code className="text-slate-200">devops-hub-dev</code>).
                </li>
              </ol>
              <p className="text-[11px] text-slate-400">
                Tip: si el contenedor aún no tiene montado <code className="text-slate-200">~/.aws</code>, también puedes abrir el portal AWS Access → <em>Access keys</em> de tu cuenta/rol y pegar <strong>Access Key + Secret Key + Session Token</strong> directamente en <strong>Configuraciones → AWS Cloud</strong>.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === "flows" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {SECTIONS.map((sec) => (
            <div key={sec.title} className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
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
  );
}
