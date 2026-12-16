import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  Bell,
  CheckCircle2,
  Clock,
  Cloud,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageSquare,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { api } from "../api";
import {
  useUIStore,
  type AccentColor,
  type SurfacePreset,
} from "../store/useUIStore";
import type {
  AccountInfo,
  AuthProfile,
  AwsAccountInfo,
  AwsSsoRoleOption,
  AwsSsoStartResponse,
  PipelineNotificationSettings,
  ReviewNotificationSettings,
  TeamsWebhookConfig,
} from "../types";
import { ConfirmModal } from "./ConfirmModal";
import { MultiSelect } from "./MultiSelect";
import { SingleSelect } from "./SingleSelect";
import { Switch } from "./Switch";
import { Tooltip } from "./Tooltip";

const REFRESH_INTERVAL_OPTIONS = [
  { value: "10", label: "Cada 10 segundos", sublabel: "Máxima inmediatez" },
  { value: "15", label: "Cada 15 segundos", sublabel: "Rápido" },
  { value: "30", label: "Cada 30 segundos (recomendado)", sublabel: "Balanceado" },
  { value: "45", label: "Cada 45 segundos" },
  { value: "60", label: "Cada 1 minuto (60s)" },
  { value: "120", label: "Cada 2 minutos (120s)", sublabel: "Menor consumo" },
  { value: "300", label: "Cada 5 minutos (300s)", sublabel: "Bajo consumo" },
];

type SettingsSubTab =
  | "accounts"
  | "webhooks"
  | "aws"
  | "pr-alerts"
  | "pipeline-alerts"
  | "backups"
  | "appearance";

const ACCENT_OPTIONS: { id: AccentColor; label: string; swatch: string }[] = [
  { id: "indigo", label: "Indigo (Original)", swatch: "#6366f1" },
  { id: "emerald", label: "Esmeralda", swatch: "#10b981" },
  { id: "sky", label: "Cielo / Cyan", swatch: "#0ea5e9" },
  { id: "violet", label: "Violeta", swatch: "#8b5cf6" },
  { id: "amber", label: "Ámbar", swatch: "#f59e0b" },
  { id: "rose", label: "Rosa", swatch: "#f43f5e" },
];

const DARK_SURFACE_OPTIONS: { id: SurfacePreset; label: string; desc: string; bg: string; card: string }[] = [
  { id: "default", label: "Midnight Slate", desc: "Azul pizarra clásico", bg: "#020617", card: "#0f172a" },
  { id: "obsidian", label: "Obsidian Black", desc: "Negro profundo neutro", bg: "#09090b", card: "#121216" },
  { id: "ocean", label: "Deep Ocean", desc: "Azul marino profundo", bg: "#041021", card: "#091a32" },
  { id: "forest", label: "Forest Night", desc: "Verde bosque oscuro", bg: "#051411", card: "#0a201b" },
];

const LIGHT_SURFACE_OPTIONS: { id: SurfacePreset; label: string; desc: string; bg: string; card: string }[] = [
  { id: "default", label: "Clean Slate", desc: "Gris frío luminoso", bg: "#f1f5f9", card: "#ffffff" },
  { id: "warm", label: "Warm Paper", desc: "Crema cálido tipo papel", bg: "#f7f4ef", card: "#fffcf7" },
  { id: "mint", label: "Cool Mint", desc: "Menta suave fresco", bg: "#ecfdf5", card: "#ffffff" },
  { id: "lavender", label: "Soft Lavender", desc: "Lavanda claro", bg: "#f5f3ff", card: "#ffffff" },
];

interface SettingsTabProps {
  onAccountChanged?: (profile: AuthProfile) => void;
}

export function SettingsTab({ onAccountChanged }: SettingsTabProps) {
  const {
    theme,
    setTheme,
    accentColor,
    setAccentColor,
    surfacePreset,
    setSurfacePreset,
    refreshIntervalSeconds,
    setRefreshIntervalSeconds,
  } = useUIStore();
  const [savingRefresh, setSavingRefresh] = useState(false);
  const [subTab, setSubTab] = useState<SettingsSubTab>("accounts");
  const [settings, setSettings] = useState<ReviewNotificationSettings>({
    enabled: true,
    notify_mode: "selected",
    watched_creators: [],
    browser_notifications: true,
    sound_enabled: false,
  });
  const [knownCreators, setKnownCreators] = useState<string[]>([]);
  const [customCreator, setCustomCreator] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshingMembers, setRefreshingMembers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Pipeline failure notification settings
  const [pipeSettings, setPipeSettings] = useState<PipelineNotificationSettings>({
    enabled: true,
    notify_mode: "selected",
    watched_projects: ["DevOps"],
    watched_pipelines: [],
    browser_notifications: true,
    sound_enabled: false,
  });
  const [availableProjects, setAvailableProjects] = useState<string[]>([]);
  const [knownPipelines, setKnownPipelines] = useState<string[]>([]);
  const [refreshingPipelines, setRefreshingPipelines] = useState(false);
  const [savingPipe, setSavingPipe] = useState(false);
  const [pipeStatusMsg, setPipeStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [notifPermission, setNotifPermission] = useState<string>(
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );

  const [authProfile, setAuthProfile] = useState<AuthProfile | null>(null);
  const [refreshingProfile, setRefreshingProfile] = useState(false);

  // Multi-account state
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [newAccLabel, setNewAccLabel] = useState("");
  const [newAccOrg, setNewAccOrg] = useState("https://dev.azure.com/your-org");
  const [newAccPat, setNewAccPat] = useState("");
  const [addingAccount, setAddingAccount] = useState(false);
  const [accountMsg, setAccountMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Teams webhooks state
  const [webhooks, setWebhooks] = useState<TeamsWebhookConfig[]>([]);
  const [whTarget, setWhTarget] = useState("");
  const [whLabel, setWhLabel] = useState("");
  const [whRole, setWhRole] = useState<"dev" | "qa" | "custom">("dev");
  const [whDefault, setWhDefault] = useState(true);
  const [whUrl, setWhUrl] = useState("");
  const [savingWh, setSavingWh] = useState(false);
  const [whMsg, setWhMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // AWS accounts state
  const [awsAccounts, setAwsAccounts] = useState<AwsAccountInfo[]>([]);
  const [awsLabel, setAwsLabel] = useState("");
  const [awsEnv, setAwsEnv] = useState("DEV");
  const [awsRegion, setAwsRegion] = useState("us-east-1");
  const [awsAuthType, setAwsAuthType] = useState<"keys" | "profile" | "sso">("sso");
  const [awsProfileName, setAwsProfileName] = useState("");
  const [awsAccessKey, setAwsAccessKey] = useState("");
  const [awsSecretKey, setAwsSecretKey] = useState("");
  const [awsSessionToken, setAwsSessionToken] = useState("");
  const [addingAws, setAddingAws] = useState(false);
  const [awsMsg, setAwsMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // AWS SSO state
  const [ssoStartUrl, setSsoStartUrl] = useState("");
  const [ssoRegion, setSsoRegion] = useState("us-east-1");
  const [ssoStart, setSsoStart] = useState<AwsSsoStartResponse | null>(null);
  const [ssoRoles, setSsoRoles] = useState<AwsSsoRoleOption[]>([]);
  const [ssoStarting, setSsoStarting] = useState(false);
  const [ssoPolling, setSsoPolling] = useState(false);
  const [ssoTargetEnv, setSsoTargetEnv] = useState("DEV");
  const [ssoTargetRegion, setSsoTargetRegion] = useState("us-east-1");

  // Backups & SQLite DB state
  const [dbInfo, setDbInfo] = useState<{
    db_path: string;
    backup_dir: string;
    exists: boolean;
    size_bytes: number;
    updated_at: string | null;
    records: number;
    backups_count: number;
  } | null>(null);
  const [backups, setBackups] = useState<
    Array<{ name: string; size_bytes: number; created_at: string; records: number }>
  >([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoringName, setRestoringName] = useState<string | null>(null);
  const [deletingName, setDeletingName] = useState<string | null>(null);
  const [uploadingDb, setUploadingDb] = useState(false);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: "danger" | "warning" | "primary";
    onConfirm: () => Promise<void>;
  } | null>(null);

  const loadBackups = async () => {
    setBackupsLoading(true);
    try {
      const [info, list] = await Promise.all([api.getBackupsInfo(), api.getBackups()]);
      setDbInfo(info);
      setBackups(list);
    } catch (err) {
      setBackupMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error cargando respaldos.",
      });
    } finally {
      setBackupsLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === "backups") {
      void loadBackups();
    }
  }, [subTab]);

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    setBackupMsg(null);
    try {
      const res = await api.createBackup();
      if (res.created) {
        setBackupMsg({
          ok: true,
          text: `Respaldo creado: ${res.name} (${res.records ?? 0} registros de bots).`,
        });
      } else {
        setBackupMsg({ ok: false, text: res.reason || "No se pudo crear el respaldo." });
      }
      await loadBackups();
    } catch (err) {
      setBackupMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error generando respaldo.",
      });
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRestoreBackup = (name: string) => {
    setConfirmModal({
      title: "Restaurar respaldo",
      description: `¿Restaurar la base de datos desde "${name}"? Se creará un respaldo automático de la base actual antes de reemplazarla.`,
      confirmLabel: "Restaurar versión",
      tone: "warning",
      onConfirm: async () => {
        setRestoringName(name);
        setBackupMsg(null);
        try {
          const res = await api.restoreBackup(name);
          setBackupMsg({
            ok: true,
            text: `Base restaurada desde ${res.from} (${res.records} registros).${res.pre_backup ? ` Respaldo previo guardado: ${res.pre_backup}` : ""}`,
          });
          await loadBackups();
        } catch (err) {
          setBackupMsg({
            ok: false,
            text: err instanceof Error ? err.message : "Error restaurando respaldo.",
          });
        } finally {
          setRestoringName(null);
          setConfirmModal(null);
        }
      },
    });
  };

  const handleDeleteBackup = (name: string) => {
    setConfirmModal({
      title: "Eliminar respaldo",
      description: `¿Eliminar permanentemente el respaldo "${name}"? Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar",
      tone: "danger",
      onConfirm: async () => {
        setDeletingName(name);
        setBackupMsg(null);
        try {
          await api.deleteBackup(name);
          setBackupMsg({ ok: true, text: `Respaldo eliminado: ${name}.` });
          await loadBackups();
        } catch (err) {
          setBackupMsg({
            ok: false,
            text: err instanceof Error ? err.message : "Error eliminando respaldo.",
          });
        } finally {
          setDeletingName(null);
          setConfirmModal(null);
        }
      },
    });
  };

  const handleUploadDb = (file: File | undefined) => {
    if (!file) return;
    setConfirmModal({
      title: "Cambiar archivo de base de datos",
      description: `¿Reemplazar la base de datos activa con "${file.name}"? Se creará un respaldo automático de la base actual antes de cambiarla.`,
      confirmLabel: "Reemplazar base de datos",
      tone: "warning",
      onConfirm: async () => {
        setUploadingDb(true);
        setBackupMsg(null);
        try {
          const res = await api.uploadDbFile(file);
          setBackupMsg({
            ok: true,
            text: `Base de datos reemplazada con ${res.filename} (${res.records} registros).${res.pre_backup ? ` Respaldo previo guardado: ${res.pre_backup}` : ""}`,
          });
          await loadBackups();
        } catch (err) {
          setBackupMsg({
            ok: false,
            text: err instanceof Error ? err.message : "Error subiendo archivo .db.",
          });
        } finally {
          setUploadingDb(false);
          setConfirmModal(null);
        }
      },
    });
  };

  const refreshProfile = async () => {
    setRefreshingProfile(true);
    try {
      const p = await api.getAuthProfile(true);
      setAuthProfile(p);
      onAccountChanged?.(p);
    } finally {
      setRefreshingProfile(false);
    }
  };

  const handleAddAccount = async () => {
    if (!newAccPat.trim()) return;
    setAddingAccount(true);
    setAccountMsg(null);
    try {
      await api.addAccount({
        label: newAccLabel.trim(),
        organization: newAccOrg.trim() || undefined,
        pat: newAccPat.trim(),
        activate: true,
      });
      const [accs, prof] = await Promise.all([api.getAccounts(), api.getAuthProfile(true)]);
      setAccounts(accs);
      setAuthProfile(prof);
      onAccountChanged?.(prof);
      setNewAccLabel("");
      setNewAccPat("");
      setAccountMsg({ ok: true, text: "Cuenta validada, guardada y activada." });
    } catch (err) {
      setAccountMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error validando cuenta.",
      });
    } finally {
      setAddingAccount(false);
    }
  };

  const handleActivateAccount = async (id: string) => {
    setAccountMsg(null);
    try {
      const prof = await api.activateAccount(id);
      const accs = await api.getAccounts();
      setAccounts(accs);
      setAuthProfile(prof);
      onAccountChanged?.(prof);
      setAccountMsg({ ok: true, text: "Cuenta activa cambiada correctamente." });
    } catch (err) {
      setAccountMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error cambiando de cuenta.",
      });
    }
  };

  const handleDeleteAccount = async (id: string) => {
    setAccountMsg(null);
    try {
      await api.deleteAccount(id);
      const [accs, prof] = await Promise.all([api.getAccounts(), api.getAuthProfile(true)]);
      setAccounts(accs);
      setAuthProfile(prof);
      onAccountChanged?.(prof);
    } catch (err) {
      setAccountMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error eliminando cuenta.",
      });
    }
  };

  const handleSaveWebhook = async () => {
    const cleanTarget = (
      whTarget.trim() || whLabel.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "")
    );
    const exists = webhooks.some((w) => w.target === cleanTarget.toUpperCase());
    if (!cleanTarget || (!whUrl.trim() && !exists)) return;
    setSavingWh(true);
    setWhMsg(null);
    try {
      await api.saveTeamsWebhook(cleanTarget, whUrl.trim(), {
        label: whLabel.trim(),
        role: whRole,
        is_default: whRole === "custom" ? false : whDefault,
      });
      const [list, prof] = await Promise.all([api.getTeamsWebhooks(), api.getAuthProfile(true)]);
      setWebhooks(list);
      setAuthProfile(prof);
      onAccountChanged?.(prof);
      setWhTarget("");
      setWhLabel("");
      setWhUrl("");
      setWhMsg({
        ok: true,
        text: `Chat ${cleanTarget.toUpperCase()} guardado encriptado en SQLite.`,
      });
    } catch (err) {
      setWhMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error guardando webhook.",
      });
    } finally {
      setSavingWh(false);
    }
  };

  const handleDeleteWebhook = async (target: string) => {
    setWhMsg(null);
    try {
      await api.deleteTeamsWebhook(target);
      const [list, prof] = await Promise.all([api.getTeamsWebhooks(), api.getAuthProfile(true)]);
      setWebhooks(list);
      setAuthProfile(prof);
      onAccountChanged?.(prof);
    } catch (err) {
      setWhMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error eliminando webhook.",
      });
    }
  };

  const handleAddAws = async () => {
    if (awsAuthType === "sso") return;
    setAddingAws(true);
    setAwsMsg(null);
    try {
      await api.addAwsAccount({
        label: awsLabel.trim() || `AWS ${awsEnv}`,
        environment: awsEnv.trim().toUpperCase() || "DEV",
        region: awsRegion.trim() || "us-east-1",
        auth_type: awsAuthType,
        profile_name: awsProfileName.trim(),
        access_key_id: awsAccessKey.trim(),
        secret_access_key: awsSecretKey.trim(),
        session_token: awsSessionToken.trim(),
        activate: true,
      });
      const list = await api.getAwsAccounts();
      setAwsAccounts(list);
      setAwsLabel("");
      setAwsAccessKey("");
      setAwsSecretKey("");
      setAwsSessionToken("");
      setAwsProfileName("");
      setAwsMsg({ ok: true, text: "Cuenta AWS validada con STS, guardada y activada." });
    } catch (err) {
      setAwsMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error validando cuenta AWS.",
      });
    } finally {
      setAddingAws(false);
    }
  };

  const handleStartSso = async () => {
    if (!ssoStartUrl.trim()) return;
    setSsoStarting(true);
    setAwsMsg(null);
    setSsoRoles([]);
    setSsoStart(null);
    try {
      const started = await api.startAwsSso(ssoStartUrl.trim(), ssoRegion.trim() || "us-east-1");
      setSsoStart(started);
      setSsoPolling(true);
      if (started.verification_uri_complete) {
        window.open(started.verification_uri_complete, "_blank", "noreferrer");
      }
    } catch (err) {
      setAwsMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error iniciando flujo SSO.",
      });
    } finally {
      setSsoStarting(false);
    }
  };

  useEffect(() => {
    if (!ssoStart || !ssoPolling) return;
    const timer = setInterval(async () => {
      try {
        const res = await api.pollAwsSso(ssoStart.session_id);
        if (res.authorized) {
          setSsoPolling(false);
          setSsoRoles(res.accounts || []);
          setAwsMsg({
            ok: true,
            text: `Sesión SSO autorizada. Se encontraron ${res.accounts?.length || 0} rol(es) disponibles.`,
          });
        } else if (!res.pending && res.error) {
          setSsoPolling(false);
          setAwsMsg({ ok: false, text: res.error });
        }
      } catch {
        // ignore transient poll error
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [ssoStart, ssoPolling]);

  const handleSelectSsoRole = async (opt: AwsSsoRoleOption) => {
    if (!ssoStart) return;
    setAddingAws(true);
    setAwsMsg(null);
    try {
      await api.selectAwsSsoRole({
        session_id: ssoStart.session_id,
        account_id: opt.account_id,
        account_name: opt.account_name,
        role_name: opt.role_name,
        region: ssoTargetRegion.trim() || ssoRegion || "us-east-1",
        environment: ssoTargetEnv,
        label: `${opt.account_name} (${opt.role_name})`,
        activate: true,
      });
      setAwsAccounts(await api.getAwsAccounts());
      setAwsMsg({
        ok: true,
        text: `Cuenta ${opt.account_name} (${opt.role_name}) conectada y activada en ${ssoTargetRegion}.`,
      });
    } catch (err) {
      setAwsMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error activando rol SSO.",
      });
    } finally {
      setAddingAws(false);
    }
  };

  const handleActivateAws = async (id: string) => {
    setAwsMsg(null);
    try {
      await api.activateAwsAccount(id);
      setAwsAccounts(await api.getAwsAccounts());
      setAwsMsg({ ok: true, text: "Cuenta/ambiente AWS activado." });
    } catch (err) {
      setAwsMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error cambiando cuenta AWS.",
      });
    }
  };

  const handleDeleteAws = async (id: string) => {
    setAwsMsg(null);
    try {
      await api.deleteAwsAccount(id);
      setAwsAccounts(await api.getAwsAccounts());
    } catch (err) {
      setAwsMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error eliminando cuenta AWS.",
      });
    }
  };

  useEffect(() => {
    Promise.all([
      api.getAuthProfile(false).catch(() => null),
      api.getAccounts().catch(() => []),
      api.getTeamsWebhooks().catch(() => []),
      api.getAwsAccounts().catch(() => []),
      api.getReviewNotificationSettings().catch(() => null),
      api.getTeamMembers(false).catch(() => null),
      api.getReviewPRs({ includeMine: false, cacheOnly: true }).catch(() => null),
      api.getPipelineNotificationSettings().catch(() => null),
      api.getPipelineDefinitions(false).catch(() => null),
      api.getProjects(true).catch(() => null),
    ]).then(([profileRes, accsRes, whRes, awsRes, saved, teamRes, reviews, savedPipe, pipeDefs, projsRes]) => {
      if (profileRes) setAuthProfile(profileRes);
      if (Array.isArray(accsRes)) setAccounts(accsRes);
      if (Array.isArray(whRes)) setWebhooks(whRes);
      if (Array.isArray(awsRes)) setAwsAccounts(awsRes);
      if (saved) setSettings(saved);
      const names = new Set<string>(teamRes?.members || []);
      if (reviews?.items) {
        for (const it of reviews.items) {
          if (it.created_by) names.add(it.created_by);
        }
      }
      setKnownCreators(Array.from(names).sort((a, b) => a.localeCompare(b)));

      if (savedPipe) {
        setPipeSettings({
          ...savedPipe,
          watched_projects:
            savedPipe.watched_projects && savedPipe.watched_projects.length > 0
              ? savedPipe.watched_projects
              : ["DevOps"],
        });
      }
      if (pipeDefs?.pipelines) setKnownPipelines(pipeDefs.pipelines);
      if (projsRes?.projects && Array.isArray(projsRes.projects)) {
        setAvailableProjects(
          projsRes.projects
            .filter(Boolean)
            .sort((a: string, b: string) => a.localeCompare(b))
        );
      }

      setLoading(false);
    });
  }, []);

  const refreshPipelinesList = async () => {
    setRefreshingPipelines(true);
    try {
      const projs =
        pipeSettings.watched_projects && pipeSettings.watched_projects.length > 0
          ? pipeSettings.watched_projects
          : ["DevOps"];
      const res = await api.getPipelineDefinitions(true, projs);
      setKnownPipelines(res.pipelines || []);
    } finally {
      setRefreshingPipelines(false);
    }
  };

  const projectOptions = useMemo(() => {
    const merged = new Set([
      ...availableProjects,
      ...(pipeSettings.watched_projects || ["DevOps"]),
    ]);
    return Array.from(merged)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ value: name, label: name }));
  }, [availableProjects, pipeSettings.watched_projects]);

  const pipelineOptions = useMemo(() => {
    const merged = new Set([...knownPipelines, ...pipeSettings.watched_pipelines]);
    return Array.from(merged)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ value: name, label: name }));
  }, [knownPipelines, pipeSettings.watched_pipelines]);

  const handleSavePipelines = async () => {
    setSavingPipe(true);
    setPipeStatusMsg(null);
    try {
      const saved = await api.savePipelineNotificationSettings({
        enabled: pipeSettings.enabled,
        notify_mode: pipeSettings.notify_mode,
        watched_pipelines: pipeSettings.watched_pipelines,
        browser_notifications: pipeSettings.browser_notifications,
        sound_enabled: pipeSettings.sound_enabled,
      });
      setPipeSettings(saved);
      setPipeStatusMsg({ ok: true, text: "Configuración de Pipelines guardada en SQLite." });
    } catch (err) {
      setPipeStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error guardando configuración de Pipelines",
      });
    } finally {
      setSavingPipe(false);
    }
  };

  const refreshMembersList = async () => {
    setRefreshingMembers(true);
    try {
      const res = await api.getTeamMembers(true);
      setKnownCreators(res.members || []);
    } finally {
      setRefreshingMembers(false);
    }
  };

  const creatorOptions = useMemo(() => {
    const merged = new Set([...knownCreators, ...settings.watched_creators]);
    return Array.from(merged)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ value: name, label: name }));
  }, [knownCreators, settings.watched_creators]);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const saved = await api.saveReviewNotificationSettings({
        enabled: settings.enabled,
        notify_mode: settings.notify_mode,
        watched_creators: settings.watched_creators,
        browser_notifications: settings.browser_notifications,
        sound_enabled: settings.sound_enabled,
      });
      setSettings(saved);
      setStatusMsg({ ok: true, text: "Configuración guardada en SQLite correctamente." });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Error guardando configuración",
      });
    } finally {
      setSaving(false);
    }
  };

  const addCustomCreator = () => {
    const name = customCreator.trim();
    if (!name) return;
    if (!settings.watched_creators.includes(name)) {
      setSettings((prev) => ({
        ...prev,
        watched_creators: [...prev.watched_creators, name],
      }));
    }
    setCustomCreator("");
  };

  const requestBrowserPermission = async () => {
    if (typeof Notification === "undefined") {
      setNotifPermission("unsupported");
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === "granted") {
      new Notification("DevOps Hub", {
        body: "Notificaciones de nuevos PRs activadas correctamente.",
      });
    }
  };

  const handleChangeRefreshInterval = async (nextValue: string) => {
    const sec = Number(nextValue);
    if (!Number.isFinite(sec) || sec < 10) return;
    setSavingRefresh(true);
    try {
      const saved = await api.saveRefreshSettings(sec);
      setRefreshIntervalSeconds(saved.refresh_interval_seconds);
      const msg = { ok: true, text: `Intervalo de actualización guardado: cada ${saved.refresh_interval_seconds}s` };
      setStatusMsg(msg);
      setPipeStatusMsg(msg);
    } catch (err) {
      const msg = { ok: false, text: err instanceof Error ? err.message : "No se pudo guardar el intervalo" };
      setStatusMsg(msg);
      setPipeStatusMsg(msg);
    } finally {
      setSavingRefresh(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/40 p-12 text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin" />
        Cargando configuraciones desde SQLite...
      </div>
    );
  }

  const configuredWebhooksCount = webhooks.filter((w) => w.configured).length;

  return (
    <div className="space-y-5">
      {/* Horizontal Segmented Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-2">
        <button
          onClick={() => setSubTab("accounts")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            subTab === "accounts"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <Users className="h-4 w-4" />
          Cuentas y Perfil
          <span
            className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
              subTab === "accounts"
                ? "bg-white/20 text-white"
                : authProfile?.authenticated
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-rose-500/20 text-rose-300"
            }`}
          >
            {accounts.length}
          </span>
        </button>

        <button
          onClick={() => setSubTab("webhooks")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            subTab === "webhooks"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          Webhooks Teams
          <span
            className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
              subTab === "webhooks"
                ? "bg-white/20 text-white"
                : "bg-slate-800 text-slate-300"
            }`}
          >
            {configuredWebhooksCount}/{webhooks.length}
          </span>
        </button>

        <button
          onClick={() => setSubTab("aws")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            subTab === "aws"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <Cloud className="h-4 w-4" />
          AWS Cloud
          <span
            className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
              subTab === "aws" ? "bg-white/20 text-white" : "bg-slate-800 text-slate-300"
            }`}
          >
            {awsAccounts.length}
          </span>
        </button>

        <button
          onClick={() => setSubTab("pr-alerts")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            subTab === "pr-alerts"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <Bell className="h-4 w-4" />
          Alertas PRs
          <span
            className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
              subTab === "pr-alerts"
                ? "bg-white/20 text-white"
                : "bg-slate-800 text-slate-300"
            }`}
          >
            {!settings.enabled
              ? "Off"
              : settings.notify_mode === "all"
                ? "Todas"
                : settings.watched_creators.length}
          </span>
        </button>

        <button
          onClick={() => setSubTab("pipeline-alerts")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            subTab === "pipeline-alerts"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <Activity className="h-4 w-4" />
          Alertas Pipelines
          <span
            className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
              subTab === "pipeline-alerts"
                ? "bg-white/20 text-white"
                : "bg-slate-800 text-slate-300"
            }`}
          >
            {!pipeSettings.enabled
              ? "Off"
              : pipeSettings.notify_mode === "all"
                ? "Todos"
                : pipeSettings.watched_pipelines.length}
          </span>
        </button>

        <button
          onClick={() => setSubTab("backups")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            subTab === "backups"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <Database className="h-4 w-4" />
          Base de Datos y Respaldos
        </button>

        <button
          onClick={() => setSubTab("appearance")}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
            subTab === "appearance"
              ? "bg-indigo-600 text-white shadow-sm"
              : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
          }`}
        >
          <Palette className="h-4 w-4" />
          Apariencia y Tema
        </button>
      </div>

      {subTab === "accounts" && (
      <>
      {/* Authenticated Profile & Connection Card */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <UserCheck className="h-5 w-5 text-indigo-400" />
              Perfil Autenticado y Conexión
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Identidad resuelta desde Azure DevOps con <code className="rounded bg-slate-950 px-1 py-0.5 font-mono text-indigo-300">AZURE_DEVOPS_EXT_PAT</code> y estado de integraciones.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {authProfile?.authenticated ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Conectado
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300">
                <ShieldAlert className="h-3.5 w-3.5" />
                Sin autenticar
              </span>
            )}
            <button
              onClick={refreshProfile}
              disabled={refreshingProfile}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingProfile ? "animate-spin" : ""}`} />
              Verificar perfil
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Usuario</div>
            <div className="mt-1 truncate text-sm font-semibold text-slate-100">
              {authProfile?.display_name || "No identificado"}
            </div>
            {authProfile?.unique_name && (
              <div className="mt-0.5 truncate text-xs text-slate-400">{authProfile.unique_name}</div>
            )}
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Organización / ID</div>
            <div className="mt-1 truncate font-mono text-sm font-medium text-slate-200">
              {authProfile?.organization || "—"}
            </div>
            {authProfile?.id && (
              <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                ID: {authProfile.id}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-slate-500">
              <KeyRound className="h-3 w-3" />
              Token PAT
            </div>
            <div
              className={`mt-1 font-mono text-sm font-medium ${
                authProfile?.pat_configured ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {authProfile?.pat_configured ? authProfile.pat_masked || "Configurado" : "No definido"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Variable AZURE_DEVOPS_EXT_PAT</div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Webhooks Teams</div>
            <div className="mt-1 text-sm font-medium text-slate-200">
              {authProfile?.teams_webhooks_configured?.length
                ? authProfile.teams_webhooks_configured.join(", ")
                : "Ninguno"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">TEAMS_WEBHOOK_*</div>
          </div>
        </div>

        {authProfile?.error && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{authProfile.error}</span>
          </div>
        )}
      </div>

      {/* Multi-Account Management */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Users className="h-5 w-5 text-indigo-400" />
            Cuentas Azure DevOps (Multi-Cuenta)
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Agrega varias cuentas con su PAT y cambia entre ellas sin reiniciar el contenedor. Las consultas de Boards, PRs y Pipelines usarán la cuenta activa.
          </p>
        </div>

        <div className="space-y-2">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs ${
                acc.is_active
                  ? "border-indigo-500/50 bg-indigo-500/10"
                  : "border-slate-800 bg-slate-950/60"
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-100">{acc.label}</span>
                  {acc.is_active && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      Activa
                    </span>
                  )}
                  {acc.is_env && (
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                      Entorno
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                  {acc.unique_name && <span>{acc.unique_name}</span>}
                  <span className="font-mono">{acc.organization}</span>
                  <span className="font-mono">
                    PAT: {acc.pat_configured ? acc.pat_masked : "No definido"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!acc.is_active && (
                  <button
                    onClick={() => handleActivateAccount(acc.id)}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    Activar
                  </button>
                )}
                {!acc.is_env && (
                  <button
                    onClick={() => handleDeleteAccount(acc.id)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                    title="Eliminar cuenta"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 sm:grid-cols-3">
          <input
            type="text"
            value={newAccLabel}
            onChange={(e) => setNewAccLabel(e.target.value)}
            placeholder="Etiqueta (ej. Cuenta QA)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="text"
            value={newAccOrg}
            onChange={(e) => setNewAccOrg(e.target.value)}
            placeholder="Organización URL"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <div className="flex gap-2">
            <input
              type="password"
              value={newAccPat}
              onChange={(e) => setNewAccPat(e.target.value)}
              placeholder="Token PAT de Azure DevOps..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              onClick={handleAddAccount}
              disabled={addingAccount || !newAccPat.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {addingAccount ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Agregar
            </button>
          </div>
        </div>

        {accountMsg && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs ${
              accountMsg.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {accountMsg.text}
          </div>
        )}
      </div>
      </>
      )}

      {subTab === "webhooks" && (
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <MessageSquare className="h-5 w-5 text-violet-400" />
            Chats y Webhooks de Microsoft Teams
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Agrega todos los chats que necesites (Desarrollo, QA u otros) con su rol y URL. Se guardan encriptados en SQLite sin usar variables de entorno.
          </p>
        </div>

        <div className="space-y-2">
          {webhooks.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-4 text-center text-xs text-slate-400">
              Aún no hay chats de Teams configurados. Agrega abajo tu chat de Desarrollo, QA o cualquier otro canal.
            </div>
          )}
          {webhooks.map((wh) => {
            const roleLabel =
              wh.role === "dev" ? "Desarrollo" : wh.role === "qa" ? "QA / Pruebas" : "Personalizado";
            const roleCls =
              wh.role === "dev"
                ? "bg-indigo-500/20 text-indigo-300"
                : wh.role === "qa"
                  ? "bg-amber-500/20 text-amber-300"
                  : "bg-slate-800 text-slate-300";
            return (
              <div
                key={wh.target}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-100">{wh.label || wh.target}</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                      {wh.target}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${roleCls}`}>
                      {roleLabel}
                    </span>
                    {wh.is_default && (wh.role === "dev" || wh.role === "qa") && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                        Por defecto
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                    {wh.masked_url || "Sin URL"}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setWhTarget(wh.target);
                      setWhLabel(wh.label || "");
                      setWhRole((wh.role as "dev" | "qa" | "custom") || "custom");
                      setWhDefault(Boolean(wh.is_default));
                      setWhUrl("");
                    }}
                    className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300"
                  >
                    Editar
                  </button>
                  <button
                    onClick={() => handleDeleteWebhook(wh.target)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                    title="Eliminar chat"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              type="text"
              value={whLabel}
              onChange={(e) => setWhLabel(e.target.value)}
              placeholder="Nombre (ej. DEV)"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              value={whTarget}
              onChange={(e) => setWhTarget(e.target.value)}
              placeholder="ID opcional (ej. DEV)"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <SingleSelect
              label="Rol"
              searchable={false}
              value={whRole}
              onChange={(v) => setWhRole(v as "dev" | "qa" | "custom")}
              options={[
                { value: "dev", label: "Desarrollo", sublabel: "PRs y avisos de código" },
                { value: "qa", label: "QA / Pruebas", sublabel: "Pasos a QA (Work Items)" },
                { value: "custom", label: "Personalizado", sublabel: "Otro chat o canal" },
              ]}
              dropdownWidthClass="w-72"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="url"
              value={whUrl}
              onChange={(e) => setWhUrl(e.target.value)}
              placeholder={
                webhooks.some((w) => w.target === whTarget.trim().toUpperCase())
                  ? "Nueva URL (opcional si solo editas nombre/rol)"
                  : "https://prod-xx.westus.logic.azure.com:443/workflows/..."
              }
              className="min-w-[260px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            {(whRole === "dev" || whRole === "qa") && (
              <div className="inline-flex items-center gap-2 text-xs text-slate-300">
                <Switch
                  size="sm"
                  checked={whDefault}
                  onChange={setWhDefault}
                  label={`Por defecto para ${whRole === "dev" ? "Desarrollo" : "QA"}`}
                />
                <span>Por defecto para {whRole === "dev" ? "Desarrollo" : "QA"}</span>
              </div>
            )}
            <button
              onClick={handleSaveWebhook}
              disabled={
                savingWh ||
                (!whTarget.trim() && !whLabel.trim()) ||
                (!whUrl.trim() && !webhooks.some((w) => w.target === whTarget.trim().toUpperCase()))
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {savingWh ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Guardar Chat
            </button>
          </div>
        </div>

        {whMsg && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs ${
              whMsg.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {whMsg.text}
          </div>
        )}
      </div>
      )}

      {subTab === "aws" && (
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Cloud className="h-5 w-5 text-amber-400" />
            Cuentas y Ambientes AWS (DEV / QA / PROD)
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Administra credenciales AWS (Access Key / Secret Key / Session Token) o perfiles locales de{" "}
            <code className="rounded bg-slate-950 px-1 py-0.5 font-mono text-slate-300">~/.aws</code> en SQLite para consultar CloudWatch Logs y despliegues.
          </p>
        </div>

        <div className="space-y-2">
          {awsAccounts.map((acc) => (
            <div
              key={acc.id}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs ${
                acc.is_active
                  ? "border-amber-500/50 bg-amber-500/10"
                  : "border-slate-800 bg-slate-950/60"
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-100">{acc.label}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                    {acc.environment} · {acc.region}
                  </span>
                  {acc.is_active && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      Activa
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-slate-400">
                  {acc.account_id && <span className="font-mono">Cuenta: {acc.account_id}</span>}
                  {acc.auth_type === "profile" ? (
                    <span className="font-mono">Perfil: {acc.profile_name}</span>
                  ) : (
                    <span className="font-mono">
                      Key: {acc.access_key_masked || "Variables / ~/.aws"}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!acc.is_active && (
                  <button
                    onClick={() => handleActivateAws(acc.id)}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    Activar
                  </button>
                )}
                {acc.id !== "env" && (
                  <button
                    onClick={() => handleDeleteAws(acc.id)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                    title="Eliminar cuenta AWS"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAwsAuthType("sso")}
              className={`rounded-lg px-3 py-1 font-medium ${
                awsAuthType === "sso"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-700 text-slate-300"
              }`}
            >
              AWS SSO (IAM Identity Center)
            </button>
            <button
              type="button"
              onClick={() => setAwsAuthType("keys")}
              className={`rounded-lg px-3 py-1 font-medium ${
                awsAuthType === "keys"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-700 text-slate-300"
              }`}
            >
              Access Key + Secret Key
            </button>
            <button
              type="button"
              onClick={() => setAwsAuthType("profile")}
              className={`rounded-lg px-3 py-1 font-medium ${
                awsAuthType === "profile"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-700 text-slate-300"
              }`}
            >
              Perfil ~/.aws
            </button>
          </div>

          {awsAuthType === "sso" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  type="url"
                  value={ssoStartUrl}
                  onChange={(e) => setSsoStartUrl(e.target.value)}
                  placeholder="https://d-xxxxxxxxxx.awsapps.com/start"
                  className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <div className="flex gap-2">
                  <SingleSelect
                    label="SSO"
                    searchable={false}
                    value={ssoRegion}
                    onChange={setSsoRegion}
                    className="w-full"
                    dropdownWidthClass="w-48"
                    options={["us-east-1", "us-east-2", "us-west-2", "sa-east-1", "eu-west-1"].map((r) => ({
                      value: r,
                      label: r,
                    }))}
                  />
                  <button
                    type="button"
                    onClick={handleStartSso}
                    disabled={ssoStarting || !ssoStartUrl.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-50"
                  >
                    {ssoStarting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
                    Iniciar SSO
                  </button>
                </div>
              </div>

              {ssoStart && ssoPolling && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      Esperando autorización en AWS... Código:{" "}
                      <strong className="font-mono">{ssoStart.user_code}</strong>
                    </span>
                  </div>
                  <a
                    href={ssoStart.verification_uri_complete || ssoStart.verification_uri}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1 font-medium text-white hover:bg-amber-500"
                  >
                    Abrir portal AWS para autorizar
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              {ssoRoles.length > 0 && (
                <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200">
                      Selecciona la cuenta / rol a conectar ({ssoRoles.length})
                    </span>
                    <div className="flex items-center gap-2">
                      <SingleSelect
                        searchable={false}
                        value={ssoTargetEnv}
                        onChange={setSsoTargetEnv}
                        className="w-28"
                        dropdownWidthClass="w-36"
                        options={["DEV", "QA", "STAGING", "PROD"].map((env) => ({
                          value: env,
                          label: env,
                        }))}
                      />
                      <SingleSelect
                        label="Zona"
                        searchable={false}
                        value={ssoTargetRegion}
                        onChange={setSsoTargetRegion}
                        className="w-44"
                        dropdownWidthClass="w-48"
                        options={[
                          "us-east-1",
                          "us-east-2",
                          "us-west-1",
                          "us-west-2",
                          "sa-east-1",
                          "eu-west-1",
                          "eu-central-1",
                          "ap-southeast-1",
                        ].map((r) => ({ value: r, label: r }))}
                      />
                    </div>
                  </div>
                  <div className="max-h-52 divide-y divide-slate-800 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60">
                    {ssoRoles.map((opt) => (
                      <div
                        key={`${opt.account_id}-${opt.role_name}`}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-100">
                            {opt.account_name}{" "}
                            <span className="font-mono text-[11px] text-slate-400">
                              ({opt.account_id})
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-indigo-300">
                            Rol: {opt.role_name}
                            {opt.email_address ? ` · ${opt.email_address}` : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSsoRole(opt)}
                          disabled={addingAws}
                          className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          Conectar
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  type="text"
                  value={awsLabel}
                  onChange={(e) => setAwsLabel(e.target.value)}
                  placeholder="Etiqueta (ej. DevOps Hub DEV)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <SingleSelect
                  label="Ambiente"
                  searchable={false}
                  value={awsEnv}
                  onChange={setAwsEnv}
                  className="w-full"
                  dropdownWidthClass="w-44"
                  options={["DEV", "QA", "STAGING", "PROD"].map((env) => ({
                    value: env,
                    label: env,
                  }))}
                />
                <input
                  type="text"
                  value={awsRegion}
                  onChange={(e) => setAwsRegion(e.target.value)}
                  placeholder="Región (ej. us-east-1)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {awsAuthType === "profile" ? (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={awsProfileName}
                    onChange={(e) => setAwsProfileName(e.target.value)}
                    placeholder="Nombre del perfil en ~/.aws/config (ej. devops-hub-dev)"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    onClick={handleAddAws}
                    disabled={addingAws || !awsProfileName.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-50"
                  >
                    {addingAws ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                    Validar y guardar
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    value={awsAccessKey}
                    onChange={(e) => setAwsAccessKey(e.target.value)}
                    placeholder="AWS_ACCESS_KEY_ID"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    type="password"
                    value={awsSecretKey}
                    onChange={(e) => setAwsSecretKey(e.target.value)}
                    placeholder="AWS_SECRET_ACCESS_KEY"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={awsSessionToken}
                      onChange={(e) => setAwsSessionToken(e.target.value)}
                      placeholder="Session Token (opcional)"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      onClick={handleAddAws}
                      disabled={addingAws || !awsAccessKey.trim() || !awsSecretKey.trim()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-50"
                    >
                      {addingAws ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                      Agregar
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {awsMsg && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs ${
              awsMsg.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {awsMsg.text}
          </div>
        )}
      </div>
      )}

      {subTab === "pr-alerts" && (
      <>
      <div className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Bell className="h-5 w-5 text-indigo-400" />
              Notificaciones de Nuevos PRs por Revisar
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Cada vez que la pestaña <strong>Revisiones</strong> se actualice (cada {refreshIntervalSeconds}s o manual) y detecte PRs nuevos, te avisará según estas reglas.
            </p>
          </div>
          {settings.updated_at && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300">
              <Database className="h-3 w-3 text-emerald-400" />
              Guardado en SQLite • {new Date(settings.updated_at).toLocaleString()}
            </span>
          )}
        </div>

        {/* Master Toggle */}
        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div>
            <div className="text-sm font-medium text-slate-100">
              Activar alertas de nuevos PRs por revisar
            </div>
            <div className="text-xs text-slate-400">
              Muestra un banner destacado en Revisiones cuando aparecen nuevos PRs.
            </div>
          </div>
          <Switch
            checked={settings.enabled}
            onChange={(checked) => setSettings((p) => ({ ...p, enabled: checked }))}
            label="Activar alertas de nuevos PRs por revisar"
          />
        </label>

        {/* Auto-Approver Toggle */}
        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <span>Auto-aprobador de Pull Requests</span>
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                develop / release/*
              </span>
            </div>
            <div className="text-xs text-slate-400">
              Aprueba automáticamente PRs sin conflictos, sin Draft y sin voto previo dirigidos a{" "}
              <code className="text-slate-200">develop</code> o{" "}
              <code className="text-slate-200">release/*</code> de los creadores seleccionados abajo.
            </div>
          </div>
          <Switch
            checked={Boolean(settings.auto_approve_enabled)}
            onChange={(checked) =>
              setSettings((p) => ({ ...p, auto_approve_enabled: checked }))
            }
            label="Auto-aprobador de Pull Requests"
          />
        </label>

        {/* Global Refresh Interval Selector */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <Clock className="h-4 w-4 text-indigo-400" />
              Frecuencia de auto-actualización
            </div>
            <div className="text-xs text-slate-400">
              Define cada cuántos segundos se actualizan automáticamente Revisiones, Pipelines y el monitoreo en segundo plano.
            </div>
          </div>
          <div className="flex items-center gap-2">
            {savingRefresh && <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />}
            <SingleSelect
              options={REFRESH_INTERVAL_OPTIONS}
              value={String(refreshIntervalSeconds)}
              onChange={handleChangeRefreshInterval}
              searchable={false}
              dropdownWidthClass="w-72"
            />
          </div>
        </div>

        {/* Scope: Selected vs All */}
        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
          <div className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
            ¿De quién quieres recibir notificaciones?
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setSettings((p) => ({ ...p, notify_mode: "selected" }))}
              className={`rounded-xl border p-3 text-left transition ${
                settings.notify_mode === "selected"
                  ? "border-indigo-500 bg-indigo-500/15"
                  : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
              }`}
            >
              <div className="text-xs font-semibold text-slate-100">
                Solo de las personas seleccionadas
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Notifica únicamente cuando alguna de las personas elegidas cree un nuevo PR.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSettings((p) => ({ ...p, notify_mode: "all" }))}
              className={`rounded-xl border p-3 text-left transition ${
                settings.notify_mode === "all"
                  ? "border-indigo-500 bg-indigo-500/15"
                  : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
              }`}
            >
              <div className="text-xs font-semibold text-slate-100">
                De cualquier persona del equipo
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Notifica ante cualquier nuevo PR activo creado por otro compañero.
              </div>
            </button>
          </div>

          {settings.notify_mode === "selected" && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center gap-3">
                <MultiSelect
                  label={`Personas (${creatorOptions.length})`}
                  options={creatorOptions}
                  selected={settings.watched_creators}
                  onChange={(next) =>
                    setSettings((p) => ({ ...p, watched_creators: next }))
                  }
                  searchPlaceholder="Buscar persona..."
                />

                <Tooltip text="Recarga todos los miembros de los equipos en Azure DevOps y actualiza el caché SQLite">
                  <button
                    type="button"
                    onClick={refreshMembersList}
                    disabled={refreshingMembers}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingMembers ? "animate-spin" : ""}`} />
                    Actualizar lista
                  </button>
                </Tooltip>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customCreator}
                    onChange={(e) => setCustomCreator(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCustomCreator();
                      }
                    }}
                    placeholder="Agregar nombre exacto..."
                    className="w-56 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={addCustomCreator}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:border-indigo-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar
                  </button>
                </div>
              </div>

              {settings.watched_creators.length === 0 ? (
                <p className="text-xs text-amber-300/90">
                  No has seleccionado ninguna persona todavía. Selecciona al menos una (o cambia el modo a "De cualquier persona").
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {settings.watched_creators.map((name) => (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-0.5 text-xs text-indigo-200"
                    >
                      {name}
                      <button
                        type="button"
                        onClick={() =>
                          setSettings((p) => ({
                            ...p,
                            watched_creators: p.watched_creators.filter((c) => c !== name),
                          }))
                        }
                        className="rounded-full p-0.5 hover:bg-indigo-500/30"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Browser Notifications & Sound */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="pr-3">
              <div className="text-xs font-medium text-slate-100">
                Notificación nativa del navegador
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                Estado de permiso: <strong className="text-slate-200">{notifPermission}</strong>
              </div>
              {notifPermission !== "granted" && notifPermission !== "unsupported" && (
                <button
                  type="button"
                  onClick={requestBrowserPermission}
                  className="mt-2 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25"
                >
                  Solicitar permiso y probar
                </button>
              )}
            </div>
            <Switch
              checked={settings.browser_notifications}
              onChange={(checked) =>
                setSettings((p) => ({ ...p, browser_notifications: checked }))
              }
              label="Notificación nativa del navegador"
              size="sm"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-start gap-2.5">
              <Volume2 className="mt-0.5 h-4 w-4 text-indigo-400" />
              <div>
                <div className="text-xs font-medium text-slate-100">Sonido de alerta</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Reproduce un tono breve cuando se detectan nuevos PRs.
                </div>
              </div>
            </div>
            <Switch
              checked={settings.sound_enabled}
              onChange={(checked) =>
                setSettings((p) => ({ ...p, sound_enabled: checked }))
              }
              label="Sonido de alerta"
              size="sm"
            />
          </label>
        </div>

        <div className="flex justify-end pt-1">
          <Tooltip text="Guarda estas preferencias en SQLite">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Guardar configuración
            </button>
          </Tooltip>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`flex items-center gap-2 rounded-xl border p-3.5 text-sm ${
            statusMsg.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {statusMsg.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          {statusMsg.text}
        </div>
      )}
      </>
      )}

      {subTab === "pipeline-alerts" && (
      <>
      {/* Pipeline Failure Notifications Card */}
      <div className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Activity className="h-5 w-5 text-rose-400" />
              Alertas de Fallos en Pipelines (DevOps)
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Monitorea en segundo plano cada {refreshIntervalSeconds}s si alguno de los pipelines elegidos falla o termina parcialmente.
            </p>
          </div>
          {pipeSettings.updated_at && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300">
              <Database className="h-3 w-3 text-emerald-400" />
              Guardado en SQLite • {new Date(pipeSettings.updated_at).toLocaleString()}
            </span>
          )}
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div>
            <div className="text-sm font-medium text-slate-100">
              Activar alertas cuando falle un Pipeline
            </div>
            <div className="text-xs text-slate-400">
              Notifica en la campana superior, navegador y sonido cuando aparezca una nueva ejecución fallida.
            </div>
          </div>
          <Switch
            checked={pipeSettings.enabled}
            onChange={(checked) => setPipeSettings((p) => ({ ...p, enabled: checked }))}
            label="Activar alertas cuando falle un Pipeline"
          />
        </label>

        {/* Global Refresh Interval Selector */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <Clock className="h-4 w-4 text-indigo-400" />
              Frecuencia de auto-actualización
            </div>
            <div className="text-xs text-slate-400">
              Define cada cuántos segundos se actualizan automáticamente Pipelines, Revisiones y el monitoreo en segundo plano.
            </div>
          </div>
          <div className="flex items-center gap-2">
            {savingRefresh && <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />}
            <SingleSelect
              options={REFRESH_INTERVAL_OPTIONS}
              value={String(refreshIntervalSeconds)}
              onChange={handleChangeRefreshInterval}
              searchable={false}
              dropdownWidthClass="w-72"
            />
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
          <div className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
            Proyectos a consultar en Pipelines
          </div>
          <p className="text-xs text-slate-400">
            Elige uno o varios proyectos de Azure DevOps. Todas sus ejecuciones se centralizan en la pestaña Pipelines y en el monitoreo de fallos.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <MultiSelect
              label={`Proyectos (${projectOptions.length})`}
              options={projectOptions}
              selected={pipeSettings.watched_projects || ["DevOps"]}
              onChange={(next) =>
                setPipeSettings((p) => ({
                  ...p,
                  watched_projects: next.length > 0 ? next : ["DevOps"],
                }))
              }
              searchPlaceholder="Buscar proyecto..."
            />
            {availableProjects.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setPipeSettings((p) => ({
                    ...p,
                    watched_projects: availableProjects,
                  }))
                }
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300"
              >
                Seleccionar todos ({availableProjects.length})
              </button>
            )}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
          <div className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
            ¿Qué pipelines quieres monitorear?
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setPipeSettings((p) => ({ ...p, notify_mode: "selected" }))}
              className={`rounded-xl border p-3 text-left transition ${
                pipeSettings.notify_mode === "selected"
                  ? "border-indigo-500 bg-indigo-500/15"
                  : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
              }`}
            >
              <div className="text-xs font-semibold text-slate-100">
                Solo los pipelines seleccionados
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Notifica únicamente cuando falle alguno de los pipelines elegidos.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPipeSettings((p) => ({ ...p, notify_mode: "all" }))}
              className={`rounded-xl border p-3 text-left transition ${
                pipeSettings.notify_mode === "all"
                  ? "border-indigo-500 bg-indigo-500/15"
                  : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
              }`}
            >
              <div className="text-xs font-semibold text-slate-100">
                Cualquier pipeline de DevOps
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Notifica si falla cualquier pipeline del proyecto DevOps.
              </div>
            </button>
          </div>

          {pipeSettings.notify_mode === "selected" && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center gap-3">
                <MultiSelect
                  label={`Pipelines (${pipelineOptions.length})`}
                  options={pipelineOptions}
                  selected={pipeSettings.watched_pipelines}
                  onChange={(next) =>
                    setPipeSettings((p) => ({ ...p, watched_pipelines: next }))
                  }
                  searchPlaceholder="Buscar pipeline..."
                />

                <Tooltip text="Recarga todos los pipelines desde Azure DevOps y actualiza el caché SQLite">
                  <button
                    type="button"
                    onClick={refreshPipelinesList}
                    disabled={refreshingPipelines}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingPipelines ? "animate-spin" : ""}`} />
                    Actualizar lista
                  </button>
                </Tooltip>
              </div>

              {pipeSettings.watched_pipelines.length === 0 ? (
                <p className="text-xs text-amber-300/90">
                  No has seleccionado ningún pipeline todavía.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {pipeSettings.watched_pipelines.map((name) => (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-xs text-rose-200"
                    >
                      {name}
                      <button
                        type="button"
                        onClick={() =>
                          setPipeSettings((p) => ({
                            ...p,
                            watched_pipelines: p.watched_pipelines.filter((c) => c !== name),
                          }))
                        }
                        className="rounded-full p-0.5 hover:bg-rose-500/30"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div>
              <div className="text-xs font-medium text-slate-100">
                Notificación nativa del navegador
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                Muestra alerta del sistema operativo si falla un pipeline.
              </div>
            </div>
            <Switch
              checked={pipeSettings.browser_notifications}
              onChange={(checked) =>
                setPipeSettings((p) => ({ ...p, browser_notifications: checked }))
              }
              label="Notificación nativa del navegador"
              size="sm"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-start gap-2.5">
              <Volume2 className="mt-0.5 h-4 w-4 text-rose-400" />
              <div>
                <div className="text-xs font-medium text-slate-100">Sonido de alerta</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Reproduce un tono breve cuando falle un pipeline vigilado.
                </div>
              </div>
            </div>
            <Switch
              checked={pipeSettings.sound_enabled}
              onChange={(checked) =>
                setPipeSettings((p) => ({ ...p, sound_enabled: checked }))
              }
              label="Sonido de alerta"
              size="sm"
            />
          </label>
        </div>

        <div className="flex justify-end pt-1">
          <Tooltip text="Guarda las preferencias de Pipelines en SQLite">
            <button
              type="button"
              onClick={handleSavePipelines}
              disabled={savingPipe}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {savingPipe ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Guardar configuración de Pipelines
            </button>
          </Tooltip>
        </div>
      </div>

      {pipeStatusMsg && (
        <div
          className={`flex items-center gap-2 rounded-xl border p-3.5 text-sm ${
            pipeStatusMsg.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {pipeStatusMsg.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          {pipeStatusMsg.text}
        </div>
      )}
      </>
      )}

      {subTab === "backups" && (
        <div className="space-y-5">
          {/* Active DB Info & Actions */}
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
                  <Database className="h-5 w-5 text-indigo-400" />
                  Archivo de Base de Datos Activo (SQLite)
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Administra la base de datos SQLite local (cuentas, webhooks, caché, chats, tareas y novedades), genera respaldos manuales o reemplaza el archivo activo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadBackups()}
                  disabled={backupsLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${backupsLoading ? "animate-spin" : ""}`} />
                  Actualizar
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateBackup()}
                  disabled={creatingBackup}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {creatingBackup ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Generar backup ahora
                </button>
              </div>
            </div>

            {backupMsg && (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  backupMsg.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                }`}
              >
                {backupMsg.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
                <span>{backupMsg.text}</span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[11px] text-slate-400">Ruta activa</div>
                <div className="mt-1 truncate font-mono text-xs text-slate-200" title={dbInfo?.db_path || ""}>
                  {dbInfo?.db_path || "—"}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[11px] text-slate-400">Tamaño</div>
                <div className="mt-1 font-mono text-xs text-slate-200">
                  {dbInfo ? `${(dbInfo.size_bytes / 1024).toFixed(1)} KB` : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[11px] text-slate-400">Registros de bots</div>
                <div className="mt-1 font-mono text-xs text-slate-200">
                  {dbInfo ? dbInfo.records : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[11px] text-slate-400">Última modificación</div>
                <div className="mt-1 font-mono text-xs text-slate-200">
                  {dbInfo?.updated_at ? new Date(dbInfo.updated_at).toLocaleString() : "—"}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20">
                {uploadingDb ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {uploadingDb ? "Subiendo..." : "Cambiar archivo .db"}
                <input
                  type="file"
                  accept=".db,.sqlite,.sqlite3"
                  disabled={uploadingDb}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void handleUploadDb(f);
                  }}
                />
              </label>

              <a
                href="/api/backups/download"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
              >
                <Download className="h-3.5 w-3.5" />
                Descargar DB actual
              </a>

              <span className="text-[11px] text-slate-500">
                Carpeta de backups: <code className="text-slate-400">{dbInfo?.backup_dir || "/app/backups"}</code>
              </span>
            </div>
          </div>

          {/* Backups List */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-200">
                Respaldos disponibles ({backups.length})
              </h3>
              <span className="text-[11px] text-slate-400">
                Al restaurar una versión, se guarda primero un backup automático de la base actual.
              </span>
            </div>

            {backupsLoading && backups.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Cargando respaldos...
              </div>
            ) : backups.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
                No hay respaldos generados todavía. Usa "Generar backup ahora" para crear el primero.
              </div>
            ) : (
              <div className="divide-y divide-slate-800 overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60">
                {backups.map((b) => (
                  <div key={b.name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs font-semibold text-slate-100">{b.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                        <span>{new Date(b.created_at).toLocaleString()}</span>
                        <span>{(b.size_bytes / 1024).toFixed(1)} KB</span>
                        <span>{b.records} registros de bots</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={`/api/backups/download?name=${encodeURIComponent(b.name)}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Descargar
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleRestoreBackup(b.name)}
                        disabled={restoringName === b.name || deletingName === b.name}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                      >
                        {restoringName === b.name ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5" />
                        )}
                        Restaurar versión
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBackup(b.name)}
                        disabled={deletingName === b.name || restoringName === b.name}
                        title={`Eliminar ${b.name}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        {deletingName === b.name ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Eliminar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "appearance" && (
        <div className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
                <Palette className="h-5 w-5 text-indigo-400" />
                Apariencia, Tema y Paleta de Colores
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Personaliza el modo oscuro o claro, el tono de fondo y el color de acento en todo el aplicativo.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTheme("dark");
                setAccentColor("indigo");
                setSurfacePreset("default");
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300"
            >
              Restablecer original
            </button>
          </div>

          {/* Base Mode: Dark vs Light */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
              Modo base
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setTheme("dark");
                  if (["warm", "mint", "lavender"].includes(surfacePreset)) {
                    setSurfacePreset("default");
                  }
                }}
                className={`flex items-center justify-between rounded-xl border p-4 text-left transition ${
                  theme === "dark"
                    ? "border-indigo-500 bg-indigo-500/15"
                    : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-indigo-400">
                    <Moon className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-100">Modo Oscuro (Dark)</div>
                    <div className="text-xs text-slate-400">Ideal para jornadas largas y logs</div>
                  </div>
                </div>
                {theme === "dark" && <CheckCircle2 className="h-5 w-5 text-indigo-400" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setTheme("light");
                  if (["obsidian", "ocean", "forest"].includes(surfacePreset)) {
                    setSurfacePreset("default");
                  }
                }}
                className={`flex items-center justify-between rounded-xl border p-4 text-left transition ${
                  theme === "light"
                    ? "border-indigo-500 bg-indigo-500/15"
                    : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-amber-400">
                    <Sun className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-100">Modo Claro (Light)</div>
                    <div className="text-xs text-slate-400">Alto contraste para entornos iluminados</div>
                  </div>
                </div>
                {theme === "light" && <CheckCircle2 className="h-5 w-5 text-indigo-400" />}
              </button>
            </div>
          </div>

          {/* Surface / Background Palette */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
              Paleta de fondo ({theme === "dark" ? "Oscuro" : "Claro"})
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(theme === "dark" ? DARK_SURFACE_OPTIONS : LIGHT_SURFACE_OPTIONS).map((preset) => {
                const active = surfacePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSurfacePreset(preset.id)}
                    className={`flex flex-col gap-2 rounded-xl border p-3.5 text-left transition ${
                      active
                        ? "border-indigo-500 bg-indigo-500/15"
                        : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-5 w-5 rounded-md border border-slate-600/50"
                          style={{ backgroundColor: preset.bg }}
                        />
                        <span
                          className="h-5 w-5 rounded-md border border-slate-600/50"
                          style={{ backgroundColor: preset.card }}
                        />
                      </div>
                      {active && <CheckCircle2 className="h-4 w-4 text-indigo-400" />}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-100">{preset.label}</div>
                      <div className="text-[11px] text-slate-400">{preset.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Color */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
              Color de acento (botones, switches y selecciones)
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              {ACCENT_OPTIONS.map((opt) => {
                const active = accentColor === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAccentColor(opt.id)}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? "border-indigo-500 bg-indigo-500/15"
                        : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                    }`}
                  >
                    <span
                      className="h-4 w-4 shrink-0 rounded-full ring-2 ring-white/20"
                      style={{ backgroundColor: opt.swatch }}
                    />
                    <span className="truncate text-xs font-medium text-slate-100">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <ConfirmModal
        open={Boolean(confirmModal)}
        title={confirmModal?.title || ""}
        description={confirmModal?.description || ""}
        confirmLabel={confirmModal?.confirmLabel}
        tone={confirmModal?.tone}
        loading={Boolean(restoringName || deletingName || uploadingDb)}
        onConfirm={() => {
          if (confirmModal) void confirmModal.onConfirm();
        }}
        onCancel={() => setConfirmModal(null)}
      />
    </div>
  );
}
