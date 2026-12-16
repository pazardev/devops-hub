import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bell,
  Bug,
  Cloud,
  Compass,
  Cpu,
  ExternalLink,
  GitPullRequest,
  HelpCircle,
  KanbanSquare,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Terminal,
  ThumbsUp,
  X,
} from "lucide-react";
import { api } from "./api";
import { AwsTab } from "./components/AwsTab";
import { BotsTab } from "./components/BotsTab";
import { NoveltiesTab } from "./components/NoveltiesTab";
import { CommandPalette } from "./components/CommandPalette";
import { DashboardTab } from "./components/DashboardTab";
import { HelpTab } from "./components/HelpTab";
import { McpTab } from "./components/McpTab";
import { PipelinesTab } from "./components/PipelinesTab";
import { ProfileBadge } from "./components/ProfileBadge";
import { PullRequestsTab } from "./components/PullRequestsTab";
import { MyPRsTab } from "./components/MyPRsTab";
import { ReviewPRsTab } from "./components/ReviewPRsTab";
import { SettingsTab } from "./components/SettingsTab";
import { SyncQueueTray, SyncToastContainer } from "./components/SyncQueueTray";
import { TeamsTab, type TeamsDraft } from "./components/TeamsTab";
import { TokenLoginScreen } from "./components/TokenLoginScreen";
import { Tooltip } from "./components/Tooltip";
import { WorkItemsTab } from "./components/WorkItemsTab";
import { useSyncQueueStore } from "./store/useSyncQueueStore";
import { type AppTab, useUIStore } from "./store/useUIStore";
import { startOnboardingTour } from "./tour";
import { playAlertTone } from "./utils/sound";
import type {
  AuthProfile,
  PRReviewItem,
  PipelineNotificationSettings,
  PipelineRunInfo,
  ReviewNotificationSettings,
  WorkItemSummary,
} from "./types";

const TAB_META: Record<AppTab, { title: string; subtitle: string }> = {
  dashboard: {
    title: "Inicio / Resumen",
    subtitle: "Métricas clave, pendientes y monitoreo en tiempo real",
  },
  "work-items": {
    title: "Work Items",
    subtitle: "Azure Boards multi-proyecto · Filtros, copias de IDs y estados",
  },
  "my-prs": {
    title: "Mis PRs abiertos",
    subtitle: "Pull Requests que creaste y siguen sin cerrar",
  },
  "pull-requests": {
    title: "Pull Requests",
    subtitle: "Detección local multi-repositorio y creación masiva en Azure Repos",
  },
  reviews: {
    title: "Revisiones de PRs",
    subtitle: "PRs abiertos del equipo pendientes de aprobación o revisión",
  },
  pipelines: {
    title: "Pipelines",
    subtitle: "Últimas ejecuciones de CI/CD en el proyecto DevOps",
  },
  teams: {
    title: "Microsoft Teams",
    subtitle: "Redacción, previsualización y envío de comunicados a canales",
  },
  aws: {
    title: "AWS Cloud",
    subtitle: "Despliegues (ECS, Lambda, CodePipeline, CloudFront) y CloudWatch Logs",
  },
  novelties: {
    title: "Novedades",
    subtitle: "Errores y hallazgos que reportan los bots, como Radar con los logs",
  },
  bots: {
    title: "Chat de Bots",
    subtitle: "Conversaciones, estado de los bots y tablero de tareas",
  },
  mcp: {
    title: "MCP Server",
    subtitle: "Integración Streamable HTTP para Antigravity y Claude",
  },
  settings: {
    title: "Configuraciones",
    subtitle: "Cuentas Azure DevOps, Webhooks de Teams, alertas de PRs y Pipelines",
  },
  help: {
    title: "Guía y Tokens",
    subtitle: "Cómo obtener PATs, webhooks de Teams, despliegue y uso del panel",
  },
};

export function App() {
  const {
    activeTab: tab,
    setActiveTab: setTab,
    theme,
    accentColor,
    surfacePreset,
    toggleTheme,
    sidebarCollapsed,
    toggleSidebar,
    refreshIntervalSeconds,
    setRefreshIntervalSeconds,
  } = useUIStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [preselectedWorkItem, setPreselectedWorkItem] = useState<WorkItemSummary | null>(null);
  const [teamsDraft, setTeamsDraft] = useState<TeamsDraft | null>(null);

  // Authenticated profile via AZURE_DEVOPS_EXT_PAT
  const [authProfile, setAuthProfile] = useState<AuthProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [appVersion, setAppVersion] = useState("1.1.0");

  // Global background PR review + Pipeline failure monitor + Bell popover
  const [bellOpen, setBellOpen] = useState(false);
  const [unreadAlerts, setUnreadAlerts] = useState<PRReviewItem[]>([]);
  const [failedPipelineAlerts, setFailedPipelineAlerts] = useState<PipelineRunInfo[]>([]);
  const [bgSecondsLeft, setBgSecondsLeft] = useState(refreshIntervalSeconds || 30);
  const [bgChecking, setBgChecking] = useState(false);
  const {
    completionNotices,
    setCompletionNotices,
    dismissCompletionNotice,
    clearCompletionNotices,
  } = useSyncQueueStore();
  const inboxHydratedRef = useRef(false);
  const knownPrIdsRef = useRef<Set<number> | null>(null);
  const autoApprovedIdsRef = useRef<Set<number>>(new Set());
  const knownFailedRunIdsRef = useRef<Set<number> | null>(null);
  const notifSettingsRef = useRef<ReviewNotificationSettings | null>(null);
  const pipeSettingsRef = useRef<PipelineNotificationSettings | null>(null);
  const bellRef = useRef<HTMLDivElement | null>(null);

  // Sync theme, accent color, and surface preset on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("theme-dark", "theme-light");
    root.classList.add(theme === "light" ? "theme-light" : "theme-dark");
    root.setAttribute("data-accent", accentColor || "indigo");
    root.setAttribute("data-surface", surfacePreset || "default");
  }, [theme, accentColor, surfacePreset]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Close bell popover on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const loadAuthProfile = async (refresh = false) => {
    setProfileLoading(true);
    try {
      const profile = await api.getAuthProfile(refresh);
      setAuthProfile(profile);
    } catch {
      // ignore
    } finally {
      setProfileLoading(false);
    }
  };

  useEffect(() => {
    loadAuthProfile(false);
    api
      .getOnboardingSettings()
      .then((res) => {
        if (!res.seen) {
          setTimeout(() => {
            startOnboardingTour((status) => {
              api.saveOnboardingSettings({ seen: true, status }).catch(() => {});
            });
          }, 500);
        }
      })
      .catch(() => {});
    api
      .getNotificationsInbox()
      .then((inbox) => {
        if (Array.isArray(inbox.unread_pr_alerts) && inbox.unread_pr_alerts.length > 0) {
          setUnreadAlerts(inbox.unread_pr_alerts);
        }
        if (
          Array.isArray(inbox.failed_pipeline_alerts) &&
          inbox.failed_pipeline_alerts.length > 0
        ) {
          setFailedPipelineAlerts(inbox.failed_pipeline_alerts);
        }
        if (Array.isArray(inbox.completion_notices) && inbox.completion_notices.length > 0) {
          setCompletionNotices(inbox.completion_notices);
        }
      })
      .catch(() => {})
      .finally(() => {
        inboxHydratedRef.current = true;
      });
  }, [setCompletionNotices]);

  useEffect(() => {
    if (!inboxHydratedRef.current) return;
    api
      .saveNotificationsInbox({
        unread_pr_alerts: unreadAlerts,
        failed_pipeline_alerts: failedPipelineAlerts,
        completion_notices: completionNotices,
      })
      .catch(() => {});
  }, [unreadAlerts, failedPipelineAlerts, completionNotices]);

  const replayTour = () => {
    startOnboardingTour((status) => {
      api.saveOnboardingSettings({ seen: true, status }).catch(() => {});
    });
  };

  const checkBackgroundPRs = async (isInitial = false) => {
    setBgChecking(true);
    try {
      const [cfg, reviews, pipeCfg, pipeRuns] = await Promise.all([
        api.getReviewNotificationSettings().catch(() => null),
        api.getReviewPRs({ includeMine: false, refresh: !isInitial, cacheOnly: false }).catch(() => null),
        api.getPipelineNotificationSettings().catch(() => null),
        api.getPipelineRuns(!isInitial, 25).catch(() => null),
      ]);
      if (cfg) notifSettingsRef.current = cfg;
      if (pipeCfg) pipeSettingsRef.current = pipeCfg;

      // 1. Check new PRs to review
      if (reviews?.items) {
        const known = knownPrIdsRef.current;
        if (known === null) {
          knownPrIdsRef.current = new Set(reviews.items.map((p) => p.id));
        } else {
          const newlyArrived = reviews.items.filter((p) => !known.has(p.id));
          for (const p of reviews.items) known.add(p.id);
          if (newlyArrived.length > 0) {
            const activeCfg = notifSettingsRef.current;
            if (!activeCfg || activeCfg.enabled) {
              const matching =
                !activeCfg || activeCfg.notify_mode === "all"
                  ? newlyArrived
                  : newlyArrived.filter((p) => activeCfg.watched_creators.includes(p.created_by));
              if (matching.length > 0) {
                setUnreadAlerts((prev) => {
                  const seen = new Set(prev.map((x) => x.id));
                  return [...matching.filter((m) => !seen.has(m.id)), ...prev];
                });
                if (activeCfg?.sound_enabled) playAlertTone();
                if (
                  activeCfg?.browser_notifications &&
                  typeof Notification !== "undefined" &&
                  Notification.permission === "granted"
                ) {
                  new Notification(`${matching.length} nuevo(s) PR(s) por revisar`, {
                    body: matching
                      .slice(0, 3)
                      .map((p) => `#${p.id} (${p.repo_name}) - ${p.created_by}`)
                      .join("\n"),
                  });
                }
              }
            }
          }
        }

        // 1b. Auto-approve eligible PRs if enabled
        const activeCfg = notifSettingsRef.current;
        if (activeCfg?.auto_approve_enabled) {
          const toAutoApprove = reviews.items.filter((p) => {
            if (p.is_draft) return false;
            if (p.merge_status === "conflicts") return false;
            if (p.my_vote !== 0) return false;
            if (autoApprovedIdsRef.current.has(p.id)) return false;
            const validTarget =
              p.target_branch === "develop" || p.target_branch.startsWith("release/");
            if (!validTarget) return false;
            if (activeCfg.notify_mode === "all") return true;
            return activeCfg.watched_creators.some(
              (c) => c.toLowerCase() === p.created_by.toLowerCase()
            );
          });

          for (const pr of toAutoApprove) {
            autoApprovedIdsRef.current.add(pr.id);
            try {
              const voteRes = await api.votePR(pr.id, "approve");
              if (voteRes.success) {
                const toastId = `auto-approve-${pr.id}-${Date.now()}`;
                useSyncQueueStore.setState((s) => ({
                  toasts: [
                    ...s.toasts,
                    {
                      id: toastId,
                      title: `Auto-aprobado PR #${pr.id}`,
                      summary: `${pr.repo_name} (${pr.source_branch} → ${pr.target_branch}) · ${pr.created_by}`,
                      ok: true,
                      targetTab: "reviews",
                    },
                  ],
                }));
                setTimeout(() => useSyncQueueStore.getState().dismissToast(toastId), 6000);
              }
            } catch {
              // Keep in autoApprovedIdsRef for this session to avoid retry loops
            }
          }
        }
      }

      // 2. Check newly failed pipelines
      if (pipeRuns?.items) {
        const failedNow = pipeRuns.items.filter(
          (r) => r.result === "failed" || r.result === "partiallySucceeded"
        );
        const knownFailed = knownFailedRunIdsRef.current;
        if (knownFailed === null) {
          knownFailedRunIdsRef.current = new Set(failedNow.map((r) => r.id));
        } else {
          const newFailures = failedNow.filter((r) => !knownFailed.has(r.id));
          for (const r of failedNow) knownFailed.add(r.id);
          if (newFailures.length > 0) {
            const pCfg = pipeSettingsRef.current;
            if (!pCfg || pCfg.enabled) {
              const matchingFails =
                !pCfg || pCfg.notify_mode === "all"
                  ? newFailures
                  : newFailures.filter((r) => pCfg.watched_pipelines.includes(r.pipeline_name));
              if (matchingFails.length > 0) {
                setFailedPipelineAlerts((prev) => {
                  const seen = new Set(prev.map((x) => x.id));
                  return [...matchingFails.filter((m) => !seen.has(m.id)), ...prev];
                });
                if (pCfg?.sound_enabled) playAlertTone();
                if (
                  pCfg?.browser_notifications &&
                  typeof Notification !== "undefined" &&
                  Notification.permission === "granted"
                ) {
                  new Notification(`${matchingFails.length} pipeline(s) con fallo`, {
                    body: matchingFails
                      .slice(0, 3)
                      .map((r) => `${r.pipeline_name} (#${r.id} - ${r.source_branch})`)
                      .join("\n"),
                  });
                }
              }
            }
          }
        }
      }
    } finally {
      setBgChecking(false);
    }
  };

  useEffect(() => {
    api
      .getHealth()
      .then((h) => {
        if (h?.version) setAppVersion(h.version);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    api
      .getRefreshSettings()
      .then((cfg) => {
        if (cfg?.refresh_interval_seconds) {
          setRefreshIntervalSeconds(cfg.refresh_interval_seconds);
        }
      })
      .catch(() => {});
  }, [setRefreshIntervalSeconds]);

  useEffect(() => {
    if (authProfile?.authenticated) {
      checkBackgroundPRs(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authProfile?.authenticated]);

  useEffect(() => {
    setBgSecondsLeft(refreshIntervalSeconds);
    if (!authProfile?.authenticated) return;
    const timer = setInterval(() => {
      setBgSecondsLeft((prev) => {
        if (prev <= 1) {
          checkBackgroundPRs(false);
          return refreshIntervalSeconds;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshIntervalSeconds, authProfile?.authenticated]);

  const handleUseForPR = (item: WorkItemSummary) => {
    setPreselectedWorkItem(item);
    setTab("pull-requests");
  };

  const handleDraftTeams = (draft: TeamsDraft) => {
    setTeamsDraft(draft);
    setTab("teams");
  };

  const selectTab = (next: AppTab) => {
    setTab(next);
    setMobileMenuOpen(false);
  };

  const navGroups: {
    label: string;
    items: { id: AppTab; label: string; icon: React.ReactNode; badge?: number; tip: string }[];
  }[] = [
    {
      label: "Principal",
      items: [
        {
          id: "dashboard",
          label: "Inicio",
          icon: <LayoutDashboard className="h-4 w-4 shrink-0" />,
          tip: "Resumen ejecutivo con métricas clave",
        },
        {
          id: "work-items",
          label: "Work Items",
          icon: <KanbanSquare className="h-4 w-4 shrink-0" />,
          tip: "Listar, filtrar, copiar IDs y actualizar estados",
        },
        {
          id: "pull-requests",
          label: "Pull Requests",
          icon: <GitPullRequest className="h-4 w-4 shrink-0" />,
          tip: "Analizar repositorios locales y crear PRs multi-repo",
        },
        {
          id: "my-prs",
          label: "Mis PRs",
          icon: <GitPullRequest className="h-4 w-4 shrink-0" />,
          tip: "Tus Pull Requests abiertos y su estado de revisión",
        },
        {
          id: "reviews",
          label: "Revisiones",
          icon: <ThumbsUp className="h-4 w-4 shrink-0" />,
          badge: unreadAlerts.length || undefined,
          tip: "Ver y aprobar PRs abiertos del equipo",
        },
        {
          id: "pipelines",
          label: "Pipelines",
          icon: <Activity className="h-4 w-4 shrink-0" />,
          badge: failedPipelineAlerts.length || undefined,
          tip: "Monitorear ejecuciones en el proyecto DevOps",
        },
      ],
    },
    {
      label: "Integraciones",
      items: [
        {
          id: "teams",
          label: "Teams",
          icon: <MessageSquare className="h-4 w-4 shrink-0" />,
          tip: "Redactar y enviar comunicados a Microsoft Teams",
        },
        {
          id: "aws",
          label: "AWS Cloud",
          icon: <Cloud className="h-4 w-4 shrink-0" />,
          tip: "Revisar despliegues y CloudWatch Logs en AWS",
        },
        {
          id: "novelties",
          label: "Novedades",
          icon: <Bug className="h-4 w-4 shrink-0" />,
          tip: "Errores y hallazgos reportados por los bots (logs de AWS, etc.)",
        },
        {
          id: "bots",
          label: "Chat de Bots",
          icon: <Cpu className="h-4 w-4 shrink-0" />,
          tip: "Ver conversaciones entre bots y quién las envía",
        },
        {
          id: "mcp",
          label: "MCP",
          icon: <Cpu className="h-4 w-4 shrink-0" />,
          tip: "Guía MCP para Antigravity/Claude y herramientas",
        },
      ],
    },
    {
      label: "Sistema",
      items: [
        {
          id: "settings",
          label: "Configuraciones",
          icon: <Settings className="h-4 w-4 shrink-0" />,
          tip: "Multi-cuenta, webhooks de Teams y alertas",
        },
        {
          id: "help",
          label: "Guía y Tokens",
          icon: <HelpCircle className="h-4 w-4 shrink-0" />,
          tip: "Guía para tokens PAT, webhooks y flujos",
        },
      ],
    },
  ];

  const meta = TAB_META[tab] || TAB_META.dashboard;
  const totalAlerts =
    unreadAlerts.length + failedPipelineAlerts.length + completionNotices.length;

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="flex h-full flex-col justify-between">
      <div>
        {/* Brand */}
        <div
          className={`flex items-center border-b border-slate-800 px-3.5 py-4 ${
            collapsed ? "justify-center" : "justify-between"
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Terminal className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-sm font-bold tracking-tight text-slate-100">
                  DevOps Hub
                </div>
                <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-400">
                  <span>DevOps Console</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.2 font-mono text-[10px] text-indigo-300">
                    v{appVersion}
                  </span>
                </div>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              onClick={toggleSidebar}
              className="hidden rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200 lg:inline-flex"
              title="Colapsar menú"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <div className="space-y-5 px-2.5 py-4">
          {navGroups.map((group) => (
            <div key={group.label}>
              {!collapsed && (
                <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {group.label}
                </div>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const active = tab === item.id;
                  const btn = (
                    <button
                      key={item.id}
                      data-tour={`nav-${item.id}`}
                      onClick={() => selectTab(item.id)}
                      className={`group flex w-full items-center rounded-xl px-2.5 py-2 text-sm font-medium transition ${
                        collapsed ? "justify-center" : "justify-between"
                      } ${
                        active
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        {item.icon}
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!collapsed && item.badge ? (
                        <span className="rounded-full bg-rose-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                  return collapsed ? (
                    <Tooltip key={item.id} text={`${item.label} — ${item.tip}`} position="right">
                      {btn}
                    </Tooltip>
                  ) : (
                    btn
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Sidebar footer */}
      <div className="border-t border-slate-800 p-2.5">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <span
              className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300"
              title={`DevOps Hub v${appVersion}`}
            >
              v{appVersion}
            </span>
            <button
              onClick={toggleSidebar}
              className="hidden w-full items-center justify-center rounded-xl px-2.5 py-2 text-slate-400 transition hover:bg-slate-800/70 hover:text-slate-100 lg:flex"
              title="Expandir menú"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between px-2 py-1 text-[11px] text-slate-400">
            <span>Versión</span>
            <span className="rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[10px] font-medium text-indigo-300">
              v{appVersion}
            </span>
          </div>
        )}
      </div>
    </div>
  );

  if (authProfile === null && profileLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        <div className="flex items-center gap-2.5 text-sm">
          <RefreshCw className="h-4 w-4 animate-spin text-indigo-400" />
          Verificando sesión...
        </div>
      </div>
    );
  }

  if (authProfile !== null && !authProfile.authenticated) {
    return (
      <TokenLoginScreen
        initialError={authProfile.error}
        onAuthenticated={(next) => {
          setAuthProfile(next);
          checkBackgroundPRs(true);
        }}
      />
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-slate-800 bg-slate-900/80 backdrop-blur transition-all duration-200 lg:block ${
          sidebarCollapsed ? "w-[70px]" : "w-60"
        }`}
      >
        <div className="sticky top-0 h-screen overflow-y-auto">
          {renderSidebarContent(sidebarCollapsed)}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-slate-800 bg-slate-900">
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1 text-slate-400 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900/70 backdrop-blur">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-xl border border-slate-800 bg-slate-950 p-2 text-slate-300 lg:hidden"
                aria-label="Abrir menú"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base font-semibold tracking-tight text-slate-100">
                  {meta.title}
                </h1>
                <p className="hidden truncate text-xs text-slate-400 sm:block">{meta.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Quick Command Palette */}
              <Tooltip text="Paleta rápida de comandos y búsqueda (Ctrl+K)" position="bottom">
                <button
                  data-tour="topbar-search"
                  onClick={() => setPaletteOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-400 transition hover:border-indigo-500 hover:text-slate-200"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Buscar o ir a...</span>
                  <kbd className="hidden rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline">
                    Ctrl+K
                  </kbd>
                </button>
              </Tooltip>

              {/* Replay Onboarding Tour */}
              <Tooltip text="Ver recorrido guiado de la aplicación" position="bottom">
                <button
                  onClick={replayTour}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-indigo-500 hover:text-indigo-300"
                >
                  <Compass className="h-4 w-4 text-indigo-400" />
                  <span className="hidden sm:inline">Tour</span>
                </button>
              </Tooltip>

              {/* Theme Toggle */}
              <Tooltip
                text={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
                position="bottom"
              >
                <button
                  onClick={toggleTheme}
                  className="inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950 p-2 text-slate-300 transition hover:border-indigo-500 hover:text-indigo-300"
                  aria-label="Cambiar tema"
                >
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
              </Tooltip>

              {/* Global Background Sync Queue Tray */}
              <SyncQueueTray onNavigate={setTab} />

              {/* Background Monitor Bell */}
              <div ref={bellRef} data-tour="topbar-bell" className="relative">
                <Tooltip
                  text={`Novedades en background (próxima revisión en ${bgChecking ? "..." : `${bgSecondsLeft}s`})`}
                  position="bottom"
                >
                  <button
                    onClick={() => setBellOpen((o) => !o)}
                    className={`relative inline-flex items-center justify-center rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                      totalAlerts > 0
                        ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                        : "border-slate-800 bg-slate-950 text-slate-300 hover:border-indigo-500 hover:text-indigo-300"
                    }`}
                  >
                    <Bell
                      className={`h-4 w-4 ${totalAlerts > 0 ? "animate-pulse text-indigo-300" : ""}`}
                    />
                    {totalAlerts > 0 && (
                      <span className="ml-1.5 rounded-full bg-rose-500 px-1.5 py-0.2 font-mono text-[10px] font-bold text-white">
                        {totalAlerts}
                      </span>
                    )}
                  </button>
                </Tooltip>

                {bellOpen && (
                  <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-2xl">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <span className="text-xs font-semibold text-slate-100">
                        Novedades ({totalAlerts})
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {bgChecking ? "revisando..." : `auto ${bgSecondsLeft}s`}
                      </span>
                    </div>

                    {totalAlerts === 0 ? (
                      <div className="py-5 text-center text-xs text-slate-400">
                        Sin nuevos PRs ni fallos de pipelines desde tu última visita.
                      </div>
                    ) : (
                      <div className="mt-2 max-h-72 space-y-2 overflow-y-auto">
                        {failedPipelineAlerts.map((run) => (
                          <div
                            key={`bell-pipe-${run.id}`}
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-medium text-rose-200">
                                Pipeline {run.result || "failed"}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={run.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-mono text-rose-300 hover:underline"
                                >
                                  #{run.id}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                                <button
                                  onClick={() =>
                                    setFailedPipelineAlerts((prev) =>
                                      prev.filter((x) => x.id !== run.id)
                                    )
                                  }
                                  className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                                  title="Quitar notificación"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                            <div className="mt-1 truncate font-medium text-slate-100">
                              {run.pipeline_name}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-slate-300">
                              {run.source_branch}
                            </div>
                          </div>
                        ))}

                        {unreadAlerts.map((pr) => (
                          <div
                            key={`bell-${pr.id}`}
                            className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-200">
                                {pr.repo_name}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={pr.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-mono text-indigo-400 hover:underline"
                                >
                                  #{pr.id}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                                <button
                                  onClick={() =>
                                    setUnreadAlerts((prev) => prev.filter((x) => x.id !== pr.id))
                                  }
                                  className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                                  title="Quitar notificación"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                            <div className="mt-1 truncate font-medium text-slate-100">{pr.title}</div>
                            <div className="mt-0.5 text-[11px] text-slate-400">{pr.created_by}</div>
                          </div>
                        ))}

                        {completionNotices.map((n) => (
                          <div
                            key={`sync-${n.id}`}
                            className={`rounded-lg border p-2.5 text-xs ${
                              n.ok
                                ? "border-emerald-500/30 bg-emerald-500/10"
                                : "border-rose-500/30 bg-rose-500/10"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-semibold text-slate-100">{n.title}</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => {
                                    setTab(n.targetTab);
                                    setBellOpen(false);
                                    dismissCompletionNotice(n.id);
                                  }}
                                  className="text-[11px] font-medium text-indigo-300 hover:underline"
                                >
                                  Abrir
                                </button>
                                <button
                                  onClick={() => dismissCompletionNotice(n.id)}
                                  className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                                  title="Quitar notificación"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-300">{n.summary}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2.5">
                      {totalAlerts > 0 ? (
                        <button
                          onClick={() => {
                            setUnreadAlerts([]);
                            setFailedPipelineAlerts([]);
                            clearCompletionNotices();
                          }}
                          className="text-[11px] text-slate-400 hover:text-slate-200"
                        >
                          Marcar leídas
                        </button>
                      ) : (
                        <span />
                      )}
                      <div className="flex items-center gap-1.5">
                        {failedPipelineAlerts.length > 0 && (
                          <button
                            onClick={() => {
                              setTab("pipelines");
                              setBellOpen(false);
                              setFailedPipelineAlerts([]);
                            }}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-500"
                          >
                            Ir a Pipelines
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setTab("reviews");
                            setBellOpen(false);
                            setUnreadAlerts([]);
                          }}
                          className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                        >
                          Ir a Revisiones
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Authenticated User Profile Badge */}
              <div data-tour="topbar-profile">
                <ProfileBadge
                  profile={authProfile}
                  loading={profileLoading}
                  onRefresh={() => loadAuthProfile(true)}
                  onAccountChanged={(next) => setAuthProfile(next)}
                  onOpenSettings={() => setTab("settings")}
                />
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {tab === "dashboard" ? (
            <DashboardTab
              profile={authProfile}
              unreadPRAlertsCount={unreadAlerts.length}
              failedPipelineAlertsCount={failedPipelineAlerts.length}
              onNavigate={setTab}
            />
          ) : tab === "work-items" ? (
            <WorkItemsTab onUseForPR={handleUseForPR} onDraftTeams={handleDraftTeams} />
          ) : tab === "pull-requests" ? (
            <PullRequestsTab preselectedWorkItem={preselectedWorkItem} onDraftTeams={handleDraftTeams} />
          ) : tab === "my-prs" ? (
            <MyPRsTab />
          ) : tab === "reviews" ? (
            <ReviewPRsTab onOpenSettings={() => setTab("settings")} />
          ) : tab === "pipelines" ? (
            <PipelinesTab />
          ) : tab === "teams" ? (
            <TeamsTab initialDraft={teamsDraft} />
          ) : tab === "aws" ? (
            <AwsTab onOpenSettings={() => setTab("settings")} />
          ) : tab === "novelties" ? (
            <NoveltiesTab />
          ) : tab === "bots" ? (
            <BotsTab />
          ) : tab === "mcp" ? (
            <McpTab />
          ) : tab === "help" ? (
            <HelpTab />
          ) : (
            <SettingsTab onAccountChanged={(next) => setAuthProfile(next)} />
          )}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        theme={theme}
        onSelectTab={setTab}
        onToggleTheme={toggleTheme}
        onOpenHelp={() => setTab("help")}
      />

      <SyncToastContainer onNavigate={setTab} />
    </div>
  );
}

export default App;
