import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitPullRequest,
  GripVertical,
  Loader2,
  Tag,
  User,
} from "lucide-react";
import type { AllowedState, WorkItemSummary } from "../types";

interface WorkItemsKanbanProps {
  items: WorkItemSummary[];
  selectedIds: Set<number>;
  updatingId: number | null;
  copiedId: number | "BULK" | null;
  onToggleSelect: (id: number) => void;
  onCopyId: (id: number) => void;
  onOpenDetail: (id: number) => void;
  onMoveState: (id: number, newState: AllowedState) => void;
  onUseForPR: (item: WorkItemSummary) => void;
}

const MOVABLE_STATES = new Set<string>(["New", "In Progress", "Ready", "QA"]);

const COLUMN_META: Record<string, { label: string; dot: string; border: string }> = {
  New: {
    label: "New",
    dot: "bg-slate-400",
    border: "border-slate-700/80",
  },
  Open: {
    label: "Open",
    dot: "bg-slate-400",
    border: "border-slate-700/80",
  },
  "In Progress": {
    label: "In Progress",
    dot: "bg-sky-400",
    border: "border-sky-500/30",
  },
  Ready: {
    label: "Ready",
    dot: "bg-emerald-400",
    border: "border-emerald-500/30",
  },
  QA: {
    label: "QA",
    dot: "bg-violet-400",
    border: "border-violet-500/30",
  },
  Dependency: {
    label: "Dependency",
    dot: "bg-amber-400",
    border: "border-amber-500/30",
  },
  Blocked: {
    label: "Blocked",
    dot: "bg-rose-400",
    border: "border-rose-500/30",
  },
};

function parseTags(tags?: string | null): string[] {
  if (!tags) return [];
  return tags
    .split(";")
    .map((t) => t.trim())
    .filter(Boolean);
}

export function WorkItemsKanban({
  items,
  selectedIds,
  updatingId,
  copiedId,
  onToggleSelect,
  onCopyId,
  onOpenDetail,
  onMoveState,
  onUseForPR,
}: WorkItemsKanbanProps) {
  const [draggedItem, setDraggedItem] = useState<WorkItemSummary | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const columns = useMemo(() => {
    const hasOpen = items.some((i) => i.state === "Open");
    const order = hasOpen
      ? ["New", "Open", "In Progress", "Ready", "QA", "Dependency", "Blocked"]
      : ["New", "In Progress", "Ready", "QA", "Dependency", "Blocked"];

    const grouped = new Map<string, WorkItemSummary[]>();
    for (const col of order) grouped.set(col, []);
    for (const item of items) {
      const list = grouped.get(item.state);
      if (list) list.push(item);
      else {
        order.push(item.state);
        grouped.set(item.state, [item]);
      }
    }
    return order.map((state) => ({
      state,
      meta: COLUMN_META[state] || {
        label: state,
        dot: "bg-slate-400",
        border: "border-slate-700/80",
      },
      items: grouped.get(state) || [],
    }));
  }, [items]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>
          Arrastra tarjetas hacia <strong className="text-slate-200">New</strong>,{" "}
          <strong className="text-slate-200">In Progress</strong>,{" "}
          <strong className="text-slate-200">Ready</strong> o{" "}
          <strong className="text-slate-200">QA</strong> para cambiar su estado en Azure Boards.
        </span>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-3">
        {columns.map(({ state, meta, items: colItems }) => {
          const canDrop = MOVABLE_STATES.has(state);
          const isOver = dragOverCol === state && canDrop && draggedItem?.state !== state;

          return (
            <div
              key={state}
              onDragOver={(e) => {
                if (!canDrop || !draggedItem || draggedItem.state === state) return;
                e.preventDefault();
                setDragOverCol(state);
              }}
              onDragLeave={() => {
                if (dragOverCol === state) setDragOverCol(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverCol(null);
                if (draggedItem && canDrop && draggedItem.state !== state) {
                  onMoveState(draggedItem.id, state as AllowedState);
                }
                setDraggedItem(null);
              }}
              className={`flex min-h-[420px] w-72 shrink-0 flex-col rounded-xl border bg-slate-900/50 transition ${
                isOver
                  ? "border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/40"
                  : meta.border
              }`}
            >
              {/* Column header */}
              <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${meta.dot}`} />
                  <span className="text-xs font-semibold text-slate-100">{meta.label}</span>
                </div>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                  {colItems.length}
                </span>
              </div>

              {/* Column body */}
              <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
                {colItems.length === 0 ? (
                  <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-slate-800 text-[11px] text-slate-500">
                    {canDrop ? "Suelta aquí para mover" : "Sin ítems"}
                  </div>
                ) : (
                  colItems.map((item) => {
                    const isBug = item.work_item_type.toLowerCase().includes("bug");
                    const isSelected = selectedIds.has(item.id);
                    const tags = parseTags(item.tags);
                    const isUpdating = updatingId === item.id;

                    return (
                      <div
                        key={item.id}
                        draggable={!isUpdating}
                        onDragStart={() => setDraggedItem(item)}
                        onDragEnd={() => {
                          setDraggedItem(null);
                          setDragOverCol(null);
                        }}
                        className={`group relative cursor-grab rounded-xl border p-3 transition active:cursor-grabbing ${
                          isSelected
                            ? "border-indigo-500/60 bg-indigo-500/10"
                            : "border-slate-800 bg-slate-950/70 hover:border-slate-700"
                        } ${isUpdating ? "opacity-60" : ""}`}
                      >
                        {/* Top row: checkbox, type + ID, priority */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => onToggleSelect(item.id)}
                              className="h-3.5 w-3.5 cursor-pointer rounded border-slate-700 bg-slate-950 text-indigo-500"
                            />
                            {isBug ? (
                              <Bug className="h-3.5 w-3.5 text-rose-400" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 text-indigo-400" />
                            )}
                            <button
                              type="button"
                              onClick={() => onCopyId(item.id)}
                              title="Copiar ID"
                              className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-indigo-300 hover:underline"
                            >
                              #{item.id}
                              {copiedId === item.id ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-2.5 w-2.5 opacity-60" />
                              )}
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            {item.priority != null && (
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                  item.priority === 1
                                    ? "bg-rose-500/20 text-rose-300"
                                    : item.priority === 2
                                      ? "bg-amber-500/20 text-amber-300"
                                      : "bg-slate-800 text-slate-400"
                                }`}
                              >
                                P{item.priority}
                              </span>
                            )}
                            <GripVertical className="h-3.5 w-3.5 text-slate-600 opacity-0 transition group-hover:opacity-100" />
                          </div>
                        </div>

                        {/* Title */}
                        <button
                          type="button"
                          onClick={() => onOpenDetail(item.id)}
                          className="mt-2 block w-full text-left text-xs font-medium leading-snug text-slate-100 hover:text-indigo-300"
                        >
                          {item.title}
                        </button>

                        {/* Project & Assignee */}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-400">
                          <span className="max-w-[115px] truncate rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {item.project}
                          </span>
                          <span className="inline-flex max-w-[125px] items-center gap-1 truncate">
                            <User className="h-3 w-3 shrink-0 text-indigo-400" />
                            <span className="truncate">{item.assigned_to || "Sin asignar"}</span>
                          </span>
                        </div>

                        {/* Tags */}
                        {tags.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-1">
                            {tags.slice(0, 2).map((t) => (
                              <span
                                key={t}
                                className="inline-flex items-center gap-0.5 rounded bg-slate-800/70 px-1.5 py-0.5 text-[10px] text-slate-300"
                              >
                                <Tag className="h-2.5 w-2.5 text-slate-500" />
                                {t}
                              </span>
                            ))}
                            {tags.length > 2 && (
                              <span className="text-[10px] text-slate-500">+{tags.length - 2}</span>
                            )}
                          </div>
                        )}

                        {/* Footer actions */}
                        <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/70 pt-2">
                          <button
                            type="button"
                            onClick={() => onUseForPR(item)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
                          >
                            <GitPullRequest className="h-3 w-3" />
                            Crear PR
                          </button>

                          <div className="flex items-center gap-1.5">
                            {isUpdating && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                            )}
                            {(item.state === "Blocked" || item.state === "Dependency") && (
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                            )}
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noreferrer"
                              title="Abrir en Azure Boards"
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-indigo-300"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
