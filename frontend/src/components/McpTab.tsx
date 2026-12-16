import { useState } from "react";
import { Check, Copy, Cpu, ExternalLink, ShieldCheck, Terminal, Wrench } from "lucide-react";

const ANTIGRAVITY_HTTP_JSON = `{
  "mcpServers": {
    "devops-hub": {
      "serverUrl": "http://localhost:4300/mcp"
    }
  }
}`;

const DOCKER_STDIO_JSON = `{
  "mcpServers": {
    "devops-hub": {
      "command": "docker",
      "args": [
        "exec",
        "-i",
        "devops_hub",
        "python",
        "-m",
        "app.mcp_server"
      ]
    }
  }
}`;

const CLAUDE_CODE_HTTP_CMD =
  "claude mcp add --transport http devops-hub http://localhost:4300/mcp";

const CLAUDE_CODE_STDIO_CMD =
  "claude mcp add devops-hub -- docker exec -i devops_hub python -m app.mcp_server";

const MCP_TOOL_GROUPS = [
  {
    group: "AWS Cloud (Despliegues y CloudWatch Logs)",
    tools: [
      {
        name: "aws_list_accounts",
        params: "Sin parámetros",
        desc: "Lista las cuentas/ambientes AWS configurados (DEV/QA/PROD) y la identidad STS activa.",
      },
      {
        name: "aws_switch_account",
        params: "account_id",
        desc: "Cambia el ambiente o cuenta AWS activa.",
      },
      {
        name: "aws_check_deployments",
        params: "service_filter?, account_id?",
        desc: "Revisa estado de despliegues en ECS/Fargate, AWS Lambda, CodePipeline y CloudFront.",
      },
      {
        name: "aws_list_log_groups",
        params: "prefix?, limit?, account_id?",
        desc: "Lista grupos de logs disponibles en CloudWatch Logs.",
      },
      {
        name: "aws_search_logs",
        params: "log_group, filter_pattern?, minutes?, limit?, account_id?",
        desc: "Consulta eventos y errores en CloudWatch Logs con filtros como ERROR, Exception o 500.",
      },
    ],
  },
  {
    group: "Azure Boards (Work Items)",
    tools: [
      {
        name: "list_azure_projects",
        params: "Sin parámetros",
        desc: "Lista todos los proyectos disponibles en la organización configurada.",
      },
      {
        name: "list_my_work_items",
        params: "projects?, all_projects?, include_blocked_relations?, only_mine?, refresh?",
        desc: "Lista Work Items (HUs, Bugs, etc.) usando la caché local SQLite salvo que refresh=true.",
      },
      {
        name: "get_work_item_details",
        params: "work_item_id",
        desc: "Obtiene descripción, criterios de aceptación, pasos de reproducción y relaciones de un Work Item.",
      },
      {
        name: "update_work_item_state",
        params: "work_item_id, state (New | In Progress | Ready | QA)",
        desc: "Actualiza el estado del Work Item en Azure Boards y sincroniza el caché local.",
      },
    ],
  },
  {
    group: "Pull Requests Multi-Repo (Git + Azure Repos)",
    tools: [
      {
        name: "list_local_repositories",
        params: "Sin parámetros",
        desc: "Escanea los repositorios Git locales del workspace (front/*, backend/*, database/*) con rama actual y cambios pendientes.",
      },
      {
        name: "discover_pull_requests",
        params: "mode (feature | qa | prod | sync-main | sync-release), version?, repos?",
        desc: "Vista previa (dry-run) de PRs a crear: commits ahead, ramas release/* SemVer y PRs ya activos.",
      },
      {
        name: "create_pull_requests",
        params: "items, confirm=true",
        desc: "Crea los PRs confirmados, hace git push si hace falta y aplica --auto-complete protegiendo ramas permanentes.",
      },
      {
        name: "list_prs_to_review",
        params: "include_mine?, refresh?",
        desc: "Lista PRs activos en tu proyecto no creados por ti (con estado de tu voto y caché SQLite).",
      },
      {
        name: "vote_pull_request",
        params: "pr_id, vote (approve | approve-with-suggestions | reset | wait-for-author | reject), confirm=true",
        desc: "Aprueba o emite un voto sobre un Pull Request en Azure DevOps.",
      },
      {
        name: "list_pipeline_runs",
        params: "top?, project='DevOps', refresh?",
        desc: "Consulta las últimas ejecuciones de Pipelines en DevOps para verificar despliegues.",
      },
    ],
  },
  {
    group: "Microsoft Teams (Comunicados)",
    tools: [
      {
        name: "list_teams_targets",
        params: "Sin parámetros",
        desc: "Lista los canales/grupos configurados (DEV, DEV_QA, etc.) y si tienen webhook activo.",
      },
      {
        name: "send_teams_message",
        params: "target, message, confirm=true",
        desc: "Envía comunicados vía Power Automate webhook tras confirmación explícita.",
      },
    ],
  },
];

const EXAMPLE_PROMPTS = [
  "Lista todos mis Work Items pendientes en mis proyectos.",
  "Muéstrame el detalle completo y criterios de aceptación del Work Item #80864.",
  "Previsualiza los PRs de paso a QA para front/devops-hub-app-web y backend/devops-hub-ms-user.",
  "Genera el borrador de aviso para DEV_QA con las HUs en estado QA y muéstramelo antes de enviarlo.",
];

export function McpTab() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const CopyBtn = ({ id, text, label = "Copiar" }: { id: string; text: string; label?: string }) => (
    <button
      type="button"
      onClick={() => copy(id, text)}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:text-indigo-300"
    >
      {copiedKey === id ? (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-400" />
          Copiado
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />
          {label}
        </>
      )}
    </button>
  );

  return (
    <div className="space-y-6">
      {/* Header / Endpoints */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Cpu className="h-5 w-5 text-indigo-400" />
              Servidor MCP — DevOps Hub
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Conecta este mismo contenedor a <strong>Antigravity</strong>, <strong>Claude Desktop</strong> o{" "}
              <strong>Claude Code</strong> para consultar Work Items, crear PRs y enviar avisos a Teams directamente desde el chat.
            </p>
          </div>
          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
          >
            API Swagger (/docs)
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-400 uppercase">
                Endpoint Streamable HTTP
              </div>
              <code className="block truncate font-mono text-xs text-indigo-300">
                http://localhost:4300/mcp
              </code>
            </div>
            <CopyBtn id="ep-http" text="http://localhost:4300/mcp" />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-400 uppercase">
                Comando stdio (Docker)
              </div>
              <code className="block truncate font-mono text-xs text-emerald-300">
                docker exec -i devops_hub python -m app.mcp_server
              </code>
            </div>
            <CopyBtn
              id="ep-stdio"
              text="docker exec -i devops_hub python -m app.mcp_server"
            />
          </div>
        </div>
      </div>

      {/* Setup Guides */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Antigravity */}
        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Terminal className="h-4 w-4 text-indigo-400" />
            Cómo agregarlo a Antigravity
          </h3>
          <p className="text-xs text-slate-400">
            Edita <code className="rounded bg-slate-950 px-1.5 py-0.5 text-slate-300">~/.gemini/antigravity/mcp_config.json</code>{" "}
            (o desde <strong>MCP Servers → Add Server</strong>) y recarga los servidores MCP:
          </p>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="font-medium">Opción A: HTTP (Recomendada)</span>
              <CopyBtn id="ag-http" text={ANTIGRAVITY_HTTP_JSON} />
            </div>
            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200">
              {ANTIGRAVITY_HTTP_JSON}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="font-medium">Opción B: stdio vía Docker</span>
              <CopyBtn id="ag-stdio" text={DOCKER_STDIO_JSON} />
            </div>
            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200">
              {DOCKER_STDIO_JSON}
            </pre>
          </div>
        </div>

        {/* Claude Desktop & Claude Code */}
        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Terminal className="h-4 w-4 text-violet-400" />
            Cómo agregarlo a Claude (Desktop y Code)
          </h3>

          <div className="space-y-1.5">
            <div className="text-xs text-slate-400">
              <strong>Claude Desktop:</strong> agrega este bloque en{" "}
              <code className="rounded bg-slate-950 px-1.5 py-0.5 text-slate-300">
                ~/.config/Claude/claude_desktop_config.json
              </code>{" "}
              (Linux) o <code className="rounded bg-slate-950 px-1.5 py-0.5 text-slate-300">%APPDATA%\Claude\claude_desktop_config.json</code>{" "}
              (Windows) y reinicia Claude:
            </div>
            <div className="flex justify-end">
              <CopyBtn id="claude-desktop" text={DOCKER_STDIO_JSON} />
            </div>
            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200">
              {DOCKER_STDIO_JSON}
            </pre>
          </div>

          <div className="space-y-2 border-t border-slate-800 pt-3">
            <div className="text-xs font-medium text-slate-300">
              Claude Code (CLI) — un solo comando:
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5">
              <code className="truncate font-mono text-xs text-slate-200">{CLAUDE_CODE_HTTP_CMD}</code>
              <CopyBtn id="cc-http" text={CLAUDE_CODE_HTTP_CMD} />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5">
              <code className="truncate font-mono text-xs text-slate-200">{CLAUDE_CODE_STDIO_CMD}</code>
              <CopyBtn id="cc-stdio" text={CLAUDE_CODE_STDIO_CMD} />
            </div>
          </div>
        </div>
      </div>

      {/* Available Tools List */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Wrench className="h-4 w-4 text-emerald-400" />
            Herramientas y Funcionalidades Disponibles (12 Tools)
          </h3>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-200">
            <ShieldCheck className="h-3.5 w-3.5" />
            PRs y Teams exigen confirm=true tras vista previa
          </span>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {MCP_TOOL_GROUPS.map((grp) => (
            <div
              key={grp.group}
              className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
            >
              <div className="text-xs font-semibold tracking-wide text-indigo-300 uppercase">
                {grp.group}
              </div>
              <div className="space-y-2.5">
                {grp.tools.map((t) => (
                  <div key={t.name} className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5">
                    <div className="font-mono text-xs font-semibold text-slate-100">{t.name}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-400">{t.params}</div>
                    <div className="mt-1 text-xs leading-snug text-slate-300">{t.desc}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Example Prompts */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h3 className="text-sm font-semibold text-slate-100">
          Ejemplos de Prompts que puedes usar en Antigravity o Claude
        </h3>
        <div className="grid gap-2 md:grid-cols-2">
          {EXAMPLE_PROMPTS.map((p, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-200"
            >
              <span>"{p}"</span>
              <CopyBtn id={`prompt-${idx}`} text={p} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
