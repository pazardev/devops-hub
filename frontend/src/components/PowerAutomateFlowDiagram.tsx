import { useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Check, Copy, MessageSquare, Send, Webhook, Zap } from "lucide-react";

interface StepDetail {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  accent: string;
  icon: "send" | "webhook" | "zap" | "teams";
  fields: { label: string; value: string; copyable?: boolean }[];
  note: string;
}

const STEP_DETAILS: Record<string, StepDetail> = {
  hub: {
    id: "hub",
    badge: "Paso 1 · Origen",
    title: "DevOps Hub",
    subtitle: "Envía petición HTTP POST",
    accent: "indigo",
    icon: "send",
    fields: [
      { label: "Método HTTP", value: "POST" },
      { label: "Header", value: "Content-Type: application/json" },
      {
        label: "Payload JSON enviado",
        value: '{"text": "<p>PR #123 creado...</p>"}',
        copyable: true,
      },
    ],
    note: "La app convierte tu mensaje Markdown a HTML limpio y lo envía dentro de la propiedad 'text' hacia la URL guardada en Configuraciones o .env.",
  },
  trigger: {
    id: "trigger",
    badge: "Paso 2 · Trigger",
    title: "When a Teams webhook request is received",
    subtitle: "Disparador en Power Automate",
    accent: "violet",
    icon: "webhook",
    fields: [
      { label: "Conector", value: "Microsoft Teams" },
      { label: "Who can trigger the flow?", value: "Anyone (cualquiera con la URL)" },
      { label: "Salida", value: "Genera la HTTP POST URL al guardar el flujo" },
    ],
    note: "Importante: la 'HTTP POST URL' aparece vacía mientras editas el flujo; solo se genera cuando haces clic en Guardar (Save).",
  },
  action: {
    id: "action",
    badge: "Paso 3 · Acción",
    title: "Post message in a chat or channel",
    subtitle: "Publica usando expresión dinámica",
    accent: "sky",
    icon: "zap",
    fields: [
      { label: "Post as", value: "Flow bot" },
      { label: "Post in", value: "Group chat (o Channel)" },
      { label: "Expresión en Message (fx)", value: "triggerBody()?['text']", copyable: true },
      { label: "Valor completo en texto", value: "@{triggerBody()?['text']}", copyable: true },
    ],
    note: "En el campo Message haz clic en el ícono de fórmula (fx) -> pestaña Expression -> pega triggerBody()?['text'] -> OK.",
  },
  teams: {
    id: "teams",
    badge: "Paso 4 · Destino",
    title: "Chat / Canal en Microsoft Teams",
    subtitle: "DEV o DEV + QA",
    accent: "emerald",
    icon: "teams",
    fields: [
      { label: "Target DEV", value: "TEAMS_WEBHOOK_DEV" },
      { label: "Target DEV_QA", value: "TEAMS_WEBHOOK_DEV_QA" },
      { label: "Dónde pegarla", value: "Configuraciones -> Webhooks de Microsoft Teams" },
    ],
    note: "El Flow bot publica el mensaje con enlaces clicables directamente en el grupo o canal configurado.",
  },
};

function FlowNode({ data, selected }: NodeProps) {
  const detail = STEP_DETAILS[String(data.stepId)];
  const iconEl =
    detail.icon === "send" ? (
      <Send className="h-4 w-4 text-indigo-400" />
    ) : detail.icon === "webhook" ? (
      <Webhook className="h-4 w-4 text-violet-400" />
    ) : detail.icon === "zap" ? (
      <Zap className="h-4 w-4 text-sky-400" />
    ) : (
      <MessageSquare className="h-4 w-4 text-emerald-400" />
    );

  return (
    <div
      className={`w-56 rounded-xl border bg-slate-900 p-3 shadow-lg transition ${
        selected
          ? "border-indigo-400 ring-2 ring-indigo-500/40"
          : "border-slate-700 hover:border-slate-500"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-indigo-400" />
      <div className="flex items-center gap-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-950">
          {iconEl}
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {detail.badge}
          </div>
          <div className="truncate text-xs font-semibold text-slate-100">{detail.title}</div>
        </div>
      </div>
      <div className="mt-1.5 truncate text-[11px] text-slate-400">{detail.subtitle}</div>
      <Handle type="source" position={Position.Right} className="!bg-indigo-400" />
    </div>
  );
}

const nodeTypes = { flowNode: FlowNode };

const INITIAL_NODES: Node[] = [
  { id: "hub", type: "flowNode", position: { x: 10, y: 40 }, data: { stepId: "hub" } },
  { id: "trigger", type: "flowNode", position: { x: 275, y: 40 }, data: { stepId: "trigger" } },
  { id: "action", type: "flowNode", position: { x: 540, y: 40 }, data: { stepId: "action" } },
  { id: "teams", type: "flowNode", position: { x: 805, y: 40 }, data: { stepId: "teams" } },
];

const INITIAL_EDGES: Edge[] = [
  {
    id: "e1",
    source: "hub",
    target: "trigger",
    animated: true,
    label: "POST JSON",
    style: { stroke: "#818cf8" },
    labelStyle: { fill: "#94a3b8", fontSize: 10 },
    labelBgStyle: { fill: "#0f172a" },
    markerEnd: { type: MarkerType.ArrowClosed, color: "#818cf8" },
  },
  {
    id: "e2",
    source: "trigger",
    target: "action",
    animated: true,
    label: "triggerBody()",
    style: { stroke: "#a78bfa" },
    labelStyle: { fill: "#94a3b8", fontSize: 10 },
    labelBgStyle: { fill: "#0f172a" },
    markerEnd: { type: MarkerType.ArrowClosed, color: "#a78bfa" },
  },
  {
    id: "e3",
    source: "action",
    target: "teams",
    animated: true,
    label: "Flow bot",
    style: { stroke: "#34d399" },
    labelStyle: { fill: "#94a3b8", fontSize: 10 },
    labelBgStyle: { fill: "#0f172a" },
    markerEnd: { type: MarkerType.ArrowClosed, color: "#34d399" },
  },
];

export function PowerAutomateFlowDiagram() {
  const [selectedId, setSelectedId] = useState<string>("action");
  const [copied, setCopied] = useState<string | null>(null);

  const detail = STEP_DETAILS[selectedId] || STEP_DETAILS.action;

  const copy = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopied(val);
      setTimeout(() => setCopied((c) => (c === val ? null : c)), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-3">
      <div className="h-56 w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
        <ReactFlow
          nodes={INITIAL_NODES.map((n) => ({ ...n, selected: n.id === selectedId }))}
          edges={INITIAL_EDGES}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => setSelectedId(node.id)}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          proOptions={{ hideAttribution: true }}
          nodesDraggable={false}
          nodesConnectable={false}
        >
          <Background gap={16} size={1} color="#1e293b" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>

      {/* Selected node inspector */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
          <div>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-400">
              {detail.badge}
            </span>
            <h4 className="text-sm font-semibold text-slate-100">{detail.title}</h4>
          </div>
          <span className="text-[11px] text-slate-400">Haz clic en cualquier nodo del diagrama</span>
        </div>

        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {detail.fields.map((f) => (
            <div
              key={f.label}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2"
            >
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">{f.label}</div>
                <div className="truncate font-mono text-[11px] text-slate-200">{f.value}</div>
              </div>
              {f.copyable && (
                <button
                  type="button"
                  onClick={() => copy(f.value)}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-slate-300 hover:border-indigo-500"
                >
                  {copied === f.value ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copied === f.value ? "Copiado" : "Copiar"}
                </button>
              )}
            </div>
          ))}
        </div>

        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">{detail.note}</p>
      </div>
    </div>
  );
}
