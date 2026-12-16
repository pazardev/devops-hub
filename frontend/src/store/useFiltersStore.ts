import { create } from "zustand";
import { persist } from "zustand/middleware";

export type SortKey = "changed_desc" | "id_desc" | "id_asc" | "priority_asc" | "state";
export type WorkItemsViewMode = "list" | "kanban";

interface FiltersState {
  search: string;
  projectFilter: string[];
  stateFilter: string[];
  typeFilter: string[];
  assigneeFilter: string[];
  priorityFilter: string[];
  tagFilter: string[];
  iterationFilter: string[];
  sortBy: SortKey;
  workItemsViewMode: WorkItemsViewMode;
  setSearch: (search: string) => void;
  setProjectFilter: (projectFilter: string[]) => void;
  setStateFilter: (
    updater: string[] | ((prev: string[]) => string[])
  ) => void;
  setTypeFilter: (
    updater: string[] | ((prev: string[]) => string[])
  ) => void;
  setAssigneeFilter: (assigneeFilter: string[]) => void;
  setPriorityFilter: (priorityFilter: string[]) => void;
  setTagFilter: (tagFilter: string[]) => void;
  setIterationFilter: (iterationFilter: string[]) => void;
  setSortBy: (sortBy: SortKey) => void;
  setWorkItemsViewMode: (mode: WorkItemsViewMode) => void;
  resetFilters: () => void;
}

const INITIAL_STATE = {
  search: "",
  projectFilter: [] as string[],
  stateFilter: [] as string[],
  typeFilter: [] as string[],
  assigneeFilter: [] as string[],
  priorityFilter: [] as string[],
  tagFilter: [] as string[],
  iterationFilter: [] as string[],
  sortBy: "changed_desc" as SortKey,
  workItemsViewMode: "list" as WorkItemsViewMode,
};

export const useFiltersStore = create<FiltersState>()(
  persist(
    (set) => ({
      ...INITIAL_STATE,
      setSearch: (search) => set({ search }),
      setProjectFilter: (projectFilter) => set({ projectFilter }),
      setStateFilter: (updater) =>
        set((state) => ({
          stateFilter:
            typeof updater === "function" ? updater(state.stateFilter) : updater,
        })),
      setTypeFilter: (updater) =>
        set((state) => ({
          typeFilter:
            typeof updater === "function" ? updater(state.typeFilter) : updater,
        })),
      setAssigneeFilter: (assigneeFilter) => set({ assigneeFilter }),
      setPriorityFilter: (priorityFilter) => set({ priorityFilter }),
      setTagFilter: (tagFilter) => set({ tagFilter }),
      setIterationFilter: (iterationFilter) => set({ iterationFilter }),
      setSortBy: (sortBy) => set({ sortBy }),
      setWorkItemsViewMode: (workItemsViewMode) => set({ workItemsViewMode }),
      resetFilters: () => set({ ...INITIAL_STATE }),
    }),
    {
      name: "devops-hub-filters",
    }
  )
);
