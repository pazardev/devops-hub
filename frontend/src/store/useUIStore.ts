import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AppTab =
  | "dashboard"
  | "work-items"
  | "pull-requests"
  | "reviews"
  | "my-prs"
  | "pipelines"
  | "teams"
  | "aws"
  | "bots"
  | "novelties"
  | "mcp"
  | "settings"
  | "help";

export type ThemeMode = "dark" | "light";
export type AccentColor = "indigo" | "emerald" | "sky" | "violet" | "amber" | "rose";
export type SurfacePreset =
  | "default"
  | "obsidian"
  | "ocean"
  | "forest"
  | "warm"
  | "mint"
  | "lavender";

interface UIState {
  activeTab: AppTab;
  theme: ThemeMode;
  accentColor: AccentColor;
  surfacePreset: SurfacePreset;
  sidebarCollapsed: boolean;
  refreshIntervalSeconds: number;
  setActiveTab: (tab: AppTab) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setAccentColor: (accent: AccentColor) => void;
  setSurfacePreset: (preset: SurfacePreset) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  setRefreshIntervalSeconds: (seconds: number) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      activeTab: "dashboard",
      theme: "dark",
      accentColor: "indigo",
      surfacePreset: "default",
      sidebarCollapsed: false,
      refreshIntervalSeconds: 30,
      setActiveTab: (activeTab) => set({ activeTab }),
      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set((state) => ({ theme: state.theme === "dark" ? "light" : "dark" })),
      setAccentColor: (accentColor) => set({ accentColor }),
      setSurfacePreset: (surfacePreset) => set({ surfacePreset }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () =>
        set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setRefreshIntervalSeconds: (refreshIntervalSeconds) =>
        set({ refreshIntervalSeconds }),
    }),
    {
      name: "devops-hub-ui",
    }
  )
);
