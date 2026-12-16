import { create } from "zustand";
import { api } from "../api";
import type { CreatedPRResult, PRCreateItem, PRMode } from "../types";
import type { AppTab } from "./useUIStore";

export type SyncJobKind =
  | "work-items"
  | "pull-requests"
  | "pr-create"
  | "reviews"
  | "my-prs"
  | "pipelines"
  | "aws";

export interface SyncJob {
  id: string;
  dedupeKey?: string;
  kind: SyncJobKind;
  title: string;
  targetTab: AppTab;
  status: "queued" | "running" | "completed" | "error";
  percent: number;
  message: string;
  resultSummary?: string;
  createdAt: string;
  finishedAt?: string;
  payload?: unknown;
  progressMeta?: unknown;
}

export interface SyncToast {
  id: string;
  title: string;
  summary: string;
  ok: boolean;
  targetTab: AppTab;
}

export interface SyncCompletionNotice {
  id: string;
  kind: SyncJobKind;
  title: string;
  summary: string;
  ok: boolean;
  targetTab: AppTab;
  timestamp: string;
}

type JobRunner = (ctx: {
  updateProgress: (percent: number, message: string, meta?: unknown) => void;
}) => Promise<{ summary: string; payload?: unknown }>;

const runners = new Map<string, JobRunner>();
const MAX_CONCURRENT = 2;

interface SyncQueueState {
  jobs: SyncJob[];
  toasts: SyncToast[];
  completionNotices: SyncCompletionNotice[];
  enqueue: (opts: {
    kind: SyncJobKind;
    title: string;
    targetTab: AppTab;
    dedupeKey?: string;
    run: JobRunner;
  }) => string;
  dismissToast: (id: string) => void;
  clearCompletedJobs: () => void;
  setCompletionNotices: (notices: SyncCompletionNotice[]) => void;
  dismissCompletionNotice: (id: string) => void;
  clearCompletionNotices: () => void;
}

export const useSyncQueueStore = create<SyncQueueState>((set, get) => {
  const pump = () => {
    const state = get();
    const runningCount = state.jobs.filter((j) => j.status === "running").length;
    if (runningCount >= MAX_CONCURRENT) return;

    const availableSlots = MAX_CONCURRENT - runningCount;
    const nextJobs = state.jobs.filter((j) => j.status === "queued").slice(0, availableSlots);
    if (nextJobs.length === 0) return;

    for (const job of nextJobs) {
      const runner = runners.get(job.id);
      if (!runner) continue;

      set((s) => ({
        jobs: s.jobs.map((j) =>
          j.id === job.id
            ? { ...j, status: "running", percent: Math.max(j.percent, 5), message: "Iniciando..." }
            : j
        ),
      }));

      const updateProgress = (percent: number, message: string, meta?: unknown) => {
        set((s) => ({
          jobs: s.jobs.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  percent: Math.min(99, Math.max(0, percent)),
                  message,
                  ...(meta !== undefined ? { progressMeta: meta } : {}),
                }
              : j
          ),
        }));
      };

      runner({ updateProgress })
        .then(({ summary, payload }) => {
          const finishedAt = new Date().toISOString();
          set((s) => ({
            jobs: s.jobs.map((j) =>
              j.id === job.id
                ? {
                    ...j,
                    status: "completed",
                    percent: 100,
                    message: summary,
                    resultSummary: summary,
                    finishedAt,
                    payload,
                  }
                : j
            ),
            toasts: [
              ...s.toasts,
              { id: job.id, title: job.title, summary, ok: true, targetTab: job.targetTab },
            ],
            completionNotices: [
              {
                id: job.id,
                kind: job.kind,
                title: job.title,
                summary,
                ok: true,
                targetTab: job.targetTab,
                timestamp: finishedAt,
              },
              ...s.completionNotices,
            ].slice(0, 20),
          }));

          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            new Notification(`${job.title} completado`, { body: summary });
          }
        })
        .catch((err) => {
          const finishedAt = new Date().toISOString();
          const summary = err instanceof Error ? err.message : "Error en la actualización";
          set((s) => ({
            jobs: s.jobs.map((j) =>
              j.id === job.id
                ? {
                    ...j,
                    status: "error",
                    percent: 100,
                    message: summary,
                    resultSummary: summary,
                    finishedAt,
                  }
                : j
            ),
            toasts: [
              ...s.toasts,
              { id: job.id, title: job.title, summary, ok: false, targetTab: job.targetTab },
            ],
            completionNotices: [
              {
                id: job.id,
                kind: job.kind,
                title: job.title,
                summary,
                ok: false,
                targetTab: job.targetTab,
                timestamp: finishedAt,
              },
              ...s.completionNotices,
            ].slice(0, 20),
          }));
        })
        .finally(() => {
          runners.delete(job.id);
          setTimeout(() => get().dismissToast(job.id), 6000);
          pump();
        });
    }
  };

  return {
    jobs: [],
    toasts: [],
    completionNotices: [],
    enqueue: ({ kind, title, targetTab, dedupeKey, run }) => {
      if (dedupeKey) {
        const existing = get().jobs.find(
          (j) => j.dedupeKey === dedupeKey && (j.status === "queued" || j.status === "running")
        );
        if (existing) return existing.id;
      }

      const id = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      runners.set(id, run);
      const job: SyncJob = {
        id,
        dedupeKey,
        kind,
        title,
        targetTab,
        status: "queued",
        percent: 0,
        message: "En cola...",
        createdAt: new Date().toISOString(),
      };

      set((s) => ({
        jobs: [job, ...s.jobs].slice(0, 25),
      }));

      setTimeout(pump, 0);
      return id;
    },
    dismissToast: (id) =>
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    clearCompletedJobs: () =>
      set((s) => ({
        jobs: s.jobs.filter((j) => j.status === "queued" || j.status === "running"),
      })),
    setCompletionNotices: (notices) => set({ completionNotices: notices }),
    dismissCompletionNotice: (id) =>
      set((s) => ({
        completionNotices: s.completionNotices.filter((n) => n.id !== id),
      })),
    clearCompletionNotices: () => set({ completionNotices: [] }),
  };
});

export function enqueueWorkItemsSync(): string {
  return useSyncQueueStore.getState().enqueue({
    kind: "work-items",
    title: "Work Items (Azure Boards)",
    targetTab: "work-items",
    dedupeKey: "sync:work-items",
    run: ({ updateProgress }) =>
      new Promise((resolve, reject) => {
        const qs = new URLSearchParams({
          all_projects: "true",
          only_mine: "false",
          include_blocked_relations: "false",
        });
        const es = new EventSource(`/api/work-items/stream?${qs.toString()}`);
        const collected = new Map<number, unknown>();
        let projectsQueried: string[] = [];

        es.addEventListener("init", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          if (Array.isArray(data.projects_queried)) projectsQueried = data.projects_queried;
          updateProgress(data.percent || 10, data.message || "Consultando proyectos...");
        });
        es.addEventListener("progress", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          updateProgress(data.percent || 25, data.message || "Procesando...");
        });
        es.addEventListener("items_chunk", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          for (const it of data.items || []) {
            collected.set(it.id, it);
          }
        });
        es.addEventListener("done", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          es.close();
          const items = Array.from(collected.values());
          resolve({
            summary: `${items.length} Work Items actualizados en caché SQLite`,
            payload: {
              items,
              projects_queried: projectsQueried,
              last_updated_at: data.last_updated_at || new Date().toISOString(),
            },
          });
        });
        es.onerror = () => {
          es.close();
          reject(new Error("Error sincronizando Work Items desde Azure Boards"));
        };
      }),
  });
}

export function enqueuePRDiscoverSync(
  mode: PRMode,
  version: string,
  repos: string[]
): string {
  const verKey = version.trim();
  const reposKey = [...repos].sort().join(",");
  return useSyncQueueStore.getState().enqueue({
    kind: "pull-requests",
    title: `Pull Requests (${mode.toUpperCase()})`,
    targetTab: "pull-requests",
    dedupeKey: `sync:pr:${mode}:${verKey}:${reposKey}`,
    run: ({ updateProgress }) =>
      new Promise((resolve, reject) => {
        const qs = new URLSearchParams({ mode });
        if (verKey) qs.set("version", verKey);
        for (const r of repos) qs.append("repos", r);

        const es = new EventSource(`/api/prs/discover/stream?${qs.toString()}`);
        const collected = new Map<string, unknown>();
        const progressRepos: { repo: string; note: string; eligible: boolean }[] = [];

        es.addEventListener("init", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          updateProgress(data.percent || 10, data.message || "Escaneando repositorios...", {
            repos: [],
            candidates: [],
          });
        });
        es.addEventListener("progress", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          updateProgress(data.percent || 25, data.message || "Analizando repos...");
        });
        es.addEventListener("candidate", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          if (data.candidate) {
            collected.set(data.candidate.repo_path, data.candidate);
          }
          if (data.repo) {
            progressRepos.push({
              repo: data.repo,
              note: data.status_note || "",
              eligible: !!data.eligible,
            });
          }
          updateProgress(data.percent || 50, `Analizado ${data.repo || "repo"}`, {
            repos: [...progressRepos],
            candidates: Array.from(collected.values()),
          });
        });
        es.addEventListener("done", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          es.close();
          const items = Array.from(collected.values());
          resolve({
            summary: `${items.length} repositorio(s) analizados en caché SQLite`,
            payload: {
              items,
              last_updated_at: data.last_updated_at || new Date().toISOString(),
            },
          });
        });
        es.onerror = () => {
          es.close();
          reject(new Error("Error escaneando repositorios de Pull Requests"));
        };
      }),
  });
}

export function enqueueMyPRsSync(): string {
  return useSyncQueueStore.getState().enqueue({
    kind: "my-prs",
    title: "Mis PRs abiertos",
    targetTab: "my-prs",
    dedupeKey: "sync:my-prs",
    run: ({ updateProgress }) =>
      new Promise((resolve, reject) => {
        const es = new EventSource("/api/prs/mine/stream");
        let items: unknown[] = [];
        let myDisplayName: string | undefined;

        es.addEventListener("progress", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          updateProgress(data.percent || 30, data.message || "Consultando mis PRs...");
        });
        es.addEventListener("items", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          if (Array.isArray(data.items)) items = data.items;
          if (data.my_display_name) myDisplayName = data.my_display_name;
          updateProgress(data.percent || 90, data.message || "PRs cargados");
        });
        es.addEventListener("done", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          es.close();
          resolve({
            summary: `${items.length} PR(s) tuyos abiertos sincronizados`,
            payload: {
              items,
              my_display_name: myDisplayName,
              last_updated_at: data.last_updated_at || new Date().toISOString(),
            },
          });
        });
        es.onerror = () => {
          es.close();
          reject(new Error("Error consultando mis PRs"));
        };
      }),
  });
}

export function enqueueReviewsSync(): string {
  return useSyncQueueStore.getState().enqueue({
    kind: "reviews",
    title: "Revisiones de PRs",
    targetTab: "reviews",
    dedupeKey: "sync:reviews",
    run: ({ updateProgress }) =>
      new Promise((resolve, reject) => {
        const qs = new URLSearchParams({ include_mine: "false" });
        const es = new EventSource(`/api/prs/reviews/stream?${qs.toString()}`);
        let items: unknown[] = [];
        let myDisplayName: string | undefined;

        es.addEventListener("progress", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          updateProgress(data.percent || 30, data.message || "Consultando PRs...");
        });
        es.addEventListener("items", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          if (Array.isArray(data.items)) items = data.items;
          if (data.my_display_name) myDisplayName = data.my_display_name;
          updateProgress(data.percent || 90, data.message || "PRs cargados");
        });
        es.addEventListener("done", (ev) => {
          const data = JSON.parse((ev as MessageEvent).data);
          es.close();
          resolve({
            summary: `${items.length} PR(s) abiertos sincronizados`,
            payload: {
              items,
              my_display_name: myDisplayName,
              last_updated_at: data.last_updated_at || new Date().toISOString(),
            },
          });
        });
        es.onerror = () => {
          es.close();
          reject(new Error("Error consultando PRs para revisión"));
        };
      }),
  });
}

export function enqueuePipelinesSync(): string {
  return useSyncQueueStore.getState().enqueue({
    kind: "pipelines",
    title: "Pipelines (DevOps)",
    targetTab: "pipelines",
    dedupeKey: "sync:pipelines",
    run: async ({ updateProgress }) => {
      updateProgress(35, "Consultando ejecuciones en Azure DevOps...");
      const res = await api.getPipelineRuns(true, 25);
      return {
        summary: `${res.items?.length || 0} ejecuciones actualizadas`,
        payload: res,
      };
    },
  });
}

export type PRCreateRowState = "pending" | "running" | "success" | "error";

export interface PRCreateRow {
  repo_path: string;
  repo_name: string;
  source_branch: string;
  target_branch: string;
  state: PRCreateRowState;
  step?: "push" | "create";
  result?: CreatedPRResult;
}

export interface PRCreateJobMeta {
  rows: PRCreateRow[];
  title: string;
}

/** Parse an SSE stream delivered over fetch (POST), invoking onEvent per message. */
async function readSseStream(
  res: Response,
  onEvent: (event: string, data: Record<string, unknown>) => void
): Promise<void> {
  if (!res.body) throw new Error("Respuesta sin cuerpo de streaming");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) >= 0) {
      const chunk = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let event = "message";
      const dataLines: string[] = [];
      for (const line of chunk.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      }
      if (dataLines.length === 0) continue;
      try {
        onEvent(event, JSON.parse(dataLines.join("\n")));
      } catch {
        /* ignore malformed chunk */
      }
    }
  }
}

export function enqueuePRCreate(items: PRCreateItem[]): string {
  const title = items[0]?.title || "";
  return useSyncQueueStore.getState().enqueue({
    kind: "pr-create",
    title: `Creación de ${items.length} PR(s)`,
    targetTab: "pull-requests",
    run: async ({ updateProgress }) => {
      const rows: PRCreateRow[] = items.map((it) => ({
        repo_path: it.repo_path,
        repo_name: it.repo_name,
        source_branch: it.source_branch,
        target_branch: it.target_branch,
        state: "pending",
      }));
      const emit = (percent: number, message: string) =>
        updateProgress(percent, message, { rows: rows.map((r) => ({ ...r })), title } as PRCreateJobMeta);

      emit(2, `Creando ${items.length} PR(s)...`);

      const res = await fetch("/api/prs/create/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Error HTTP ${res.status}`);
      }

      let finalResults: CreatedPRResult[] | null = null;
      await readSseStream(res, (event, data) => {
        const repoPath = data.repo_path as string | undefined;
        const row = repoPath ? rows.find((r) => r.repo_path === repoPath) : undefined;
        if (event === "progress" && row) {
          row.state = "running";
          row.step = (data.step as "push" | "create") || "create";
        } else if (event === "result" && row) {
          const result = data.result as CreatedPRResult;
          row.result = result;
          row.state = result?.success ? "success" : "error";
        } else if (event === "done") {
          finalResults = (data.results as CreatedPRResult[]) || [];
        }
        emit(Number(data.percent) || 50, String(data.message || "Creando PRs..."));
      });

      const results: CreatedPRResult[] =
        finalResults ?? rows.filter((r) => r.result).map((r) => r.result as CreatedPRResult);
      const ok = results.filter((r) => r.success).length;
      return {
        summary: `${ok} de ${items.length} PR(s) creados`,
        payload: { results, rows, title },
      };
    },
  });
}
