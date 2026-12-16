import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Cloud,
  CornerDownLeft,
  Cpu,
  ExternalLink,
  GitPullRequest,
  HelpCircle,
  KanbanSquare,
  LayoutDashboard,
  MessageSquare,
  Moon,
  Search,
  Settings,
  Sun,
  ThumbsUp,
} from "lucide-react";
import { api } from "../api";
import type { AppTab, ThemeMode } from "../store/useUIStore";
import type { PRReviewItem, WorkItemSummary } from "../types";

interface Props {
  open: boolean;
  onClose: () => void;
  theme: ThemeMode;
  onSelectTab: (tab: AppTab) => void;
  onToggleTheme: () => void;
  onOpenHelp: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  badge?: string;
  icon: React.ReactNode;
  action: () => void;
}

export function CommandPalette({
  open,
  onClose,
  theme,
  onSelectTab,
  onToggleTheme,
  onOpenHelp,
}: Props) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [cachedWIs, setCachedWIs] = useState<WorkItemSummary[]>([]);
  const [cachedPRs, setCachedPRs] = useState<PRReviewItem[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);

    // Load cached items quietly for instant search
    api
      .getWorkItems({
        allProjects: true,
        onlyMine: false,
        includeBlockedRelations: false,
        refresh: false,
      })
      .then((res) => setCachedWIs(res.items || []))
      .catch(() => {});
    api
      .getReviewPRs({ includeMine: true, cacheOnly: true })
      .then((res) => setCachedPRs(res.items || []))
      .catch(() => {});
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const navItems: PaletteItem[] = [
      {
        id: "nav-dashboard",
        group: "Navegación",
        title: "Inicio / Resumen",
        subtitle: "Métricas clave, mis pendientes y actividad reciente",
        icon: <LayoutDashboard className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onSelectTab("dashboard");
          onClose();
        },
      },
      {
        id: "nav-wi",
        group: "Navegación",
        title: "Work Items",
        subtitle: "Listar, filtrar, copiar IDs y actualizar estados",
        icon: <KanbanSquare className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onSelectTab("work-items");
          onClose();
        },
      },
      {
        id: "nav-pr",
        group: "Navegación",
        title: "Pull Requests",
        subtitle: "Analizar repositorios locales y crear PRs multi-repo",
        icon: <GitPullRequest className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onSelectTab("pull-requests");
          onClose();
        },
      },
      {
        id: "nav-reviews",
        group: "Navegación",
        title: "Revisiones de PRs",
        subtitle: "Aprobar o revisar PRs abiertos del equipo",
        icon: <ThumbsUp className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onSelectTab("reviews");
          onClose();
        },
      },
      {
        id: "nav-pipelines",
        group: "Navegación",
        title: "Pipelines (DevOps)",
        subtitle: "Monitorear ejecuciones y fallos en tiempo real",
        icon: <Activity className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onSelectTab("pipelines");
          onClose();
        },
      },
      {
        id: "nav-teams",
        group: "Navegación",
        title: "Microsoft Teams",
        subtitle: "Redactar y enviar comunicados a canales",
        icon: <MessageSquare className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onSelectTab("teams");
          onClose();
        },
      },
      {
        id: "nav-aws",
        group: "Navegación",
        title: "AWS Cloud",
        subtitle: "Revisar despliegues (ECS, Lambda) y CloudWatch Logs",
        icon: <Cloud className="h-4 w-4 text-amber-400" />,
        action: () => {
          onSelectTab("aws");
          onClose();
        },
      },
      {
        id: "nav-mcp",
        group: "Navegación",
        title: "MCP Server",
        subtitle: "Integración con Antigravity y Claude",
        icon: <Cpu className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onSelectTab("mcp");
          onClose();
        },
      },
      {
        id: "nav-settings",
        group: "Navegación",
        title: "Configuraciones",
        subtitle: "Perfil PAT, alertas de PRs y seguimiento de Pipelines",
        icon: <Settings className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onSelectTab("settings");
          onClose();
        },
      },
      {
        id: "act-theme",
        group: "Acciones Rápidas",
        title: theme === "dark" ? "Cambiar a Tema Claro" : "Cambiar a Tema Oscuro",
        subtitle: "Alternar apariencia de la interfaz",
        icon: theme === "dark" ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-400" />,
        action: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: "act-help",
        group: "Acciones Rápidas",
        title: "Abrir Guía rápida y Tokens",
        subtitle: "Ayuda sobre botones, PAT y webhooks de Teams",
        icon: <HelpCircle className="h-4 w-4 text-emerald-400" />,
        action: () => {
          onClose();
          onOpenHelp();
        },
      },
    ];

    const wiItems: PaletteItem[] = q
      ? cachedWIs
          .filter(
            (w) =>
              String(w.id).includes(q) ||
              w.title.toLowerCase().includes(q) ||
              w.project.toLowerCase().includes(q)
          )
          .slice(0, 6)
          .map((w) => ({
            id: `wi-${w.id}`,
            group: "Work Items (caché)",
            title: `#${w.id} · ${w.title}`,
            subtitle: `${w.project} · ${w.state}${w.assigned_to ? ` · ${w.assigned_to}` : ""}`,
            badge: w.work_item_type,
            icon: <ExternalLink className="h-4 w-4 text-sky-400" />,
            action: () => {
              window.open(w.url, "_blank", "noreferrer");
              onClose();
            },
          }))
      : [];

    const prItems: PaletteItem[] = q
      ? cachedPRs
          .filter(
            (p) =>
              String(p.id).includes(q) ||
              p.title.toLowerCase().includes(q) ||
              p.repo_name.toLowerCase().includes(q) ||
              p.created_by.toLowerCase().includes(q)
          )
          .slice(0, 6)
          .map((p) => ({
            id: `pr-${p.id}`,
            group: "Pull Requests (caché)",
            title: `PR #${p.id} · ${p.title}`,
            subtitle: `${p.repo_name} · ${p.source_branch} -> ${p.target_branch} · ${p.created_by}`,
            icon: <GitPullRequest className="h-4 w-4 text-emerald-400" />,
            action: () => {
              window.open(p.url, "_blank", "noreferrer");
              onClose();
            },
          }))
      : [];

    const filteredBase = q
      ? navItems.filter(
          (i) =>
            i.title.toLowerCase().includes(q) ||
            (i.subtitle || "").toLowerCase().includes(q)
        )
      : navItems;

    return [...filteredBase, ...wiItems, ...prItems];
  }, [query, cachedWIs, cachedPRs, theme, onSelectTab, onToggleTheme, onOpenHelp, onClose]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          items.length ? (prev - 1 + items.length) % items.length : 0
        );
      } else if (e.key === "Enter" && items[selectedIndex]) {
        e.preventDefault();
        items[selectedIndex].action();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, items, selectedIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir a pantalla, buscar Work Item por ID/título o PR..."
            className="w-full bg-transparent text-sm text-slate-100 placeholder-slate-500 outline-none"
          />
          <kbd className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No se encontraron comandos ni elementos en caché para "{query}".
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={item.action}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    active
                      ? "bg-indigo-600/20 text-slate-100"
                      : "text-slate-300 hover:bg-slate-800/50"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-slate-950">
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{item.title}</span>
                        {item.badge && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <div className="truncate text-xs text-slate-400">{item.subtitle}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[10px] uppercase tracking-wider text-slate-500">
                      {item.group}
                    </span>
                    {active && <CornerDownLeft className="h-3.5 w-3.5 text-indigo-400" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/60 px-4 py-2 text-[11px] text-slate-500">
          <span>Usa ↑↓ para navegar y Enter para ejecutar</span>
          <span className="font-mono">Ctrl+K / Cmd+K</span>
        </div>
      </div>
    </div>
  );
}
