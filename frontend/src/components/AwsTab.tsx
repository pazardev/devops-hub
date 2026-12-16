import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowDownUp,
  Box,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  FileText,
  FunctionSquare,
  Globe,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Terminal,
  WrapText,
} from "lucide-react";
import { api } from "../api";
import type {
  AwsAccountInfo,
  AwsCloudFrontInfo,
  AwsCodePipelineInfo,
  AwsEcsServiceInfo,
  AwsLambdaInfo,
  AwsLogEventInfo,
  AwsLogGroupInfo,
  AwsStatusResponse,
} from "../types";
import { SingleSelect } from "./SingleSelect";

interface Props {
  onOpenSettings: () => void;
}

type AwsSubTab = "deployments" | "logs";
type DeploySectionFilter = "ALL" | "ECS" | "LAMBDA" | "PIPELINE" | "CF";

const AWS_REGIONS = [
  { value: "us-east-1", label: "us-east-1", sublabel: "N. Virginia" },
  { value: "us-east-2", label: "us-east-2", sublabel: "Ohio" },
  { value: "us-west-1", label: "us-west-1", sublabel: "N. California" },
  { value: "us-west-2", label: "us-west-2", sublabel: "Oregon" },
  { value: "sa-east-1", label: "sa-east-1", sublabel: "São Paulo" },
  { value: "eu-west-1", label: "eu-west-1", sublabel: "Ireland" },
  { value: "eu-central-1", label: "eu-central-1", sublabel: "Frankfurt" },
  { value: "ap-southeast-1", label: "ap-southeast-1", sublabel: "Singapore" },
];

const TIME_WINDOWS = [
  { value: "15", label: "Últimos 15 min" },
  { value: "60", label: "Última 1 hora" },
  { value: "360", label: "Últimas 6 horas" },
  { value: "1440", label: "Últimas 24 horas" },
];

const LOG_LIMITS = [
  { value: "100", label: "100 eventos" },
  { value: "200", label: "200 eventos" },
  { value: "500", label: "500 eventos" },
];

function classifyLogSeverity(msg: string): "ERROR" | "WARN" | "INFO" {
  if (/\b(error|exception|fatal|traceback|critical)\b/i.test(msg)) return "ERROR";
  if (/\b(warn|warning)\b/i.test(msg)) return "WARN";
  return "INFO";
}

function shortImageTag(image: string): string {
  if (!image) return "";
  const parts = image.split("/");
  return parts[parts.length - 1] || image;
}

export function AwsTab({ onOpenSettings }: Props) {
  const [subTab, setSubTab] = useState<AwsSubTab>("deployments");
  const [sectionFilter, setSectionFilter] = useState<DeploySectionFilter>("ALL");
  const [accounts, setAccounts] = useState<AwsAccountInfo[]>([]);
  const [status, setStatus] = useState<AwsStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  // Deployments state
  const [deployFilter, setDeployFilter] = useState("");
  const [loadingDeploy, setLoadingDeploy] = useState(false);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [ecsServices, setEcsServices] = useState<AwsEcsServiceInfo[]>([]);
  const [lambdas, setLambdas] = useState<AwsLambdaInfo[]>([]);
  const [pipelines, setPipelines] = useState<AwsCodePipelineInfo[]>([]);
  const [cloudfront, setCloudfront] = useState<AwsCloudFrontInfo[]>([]);

  // Logs state
  const [logPrefix, setLogPrefix] = useState("");
  const [logGroups, setLogGroups] = useState<AwsLogGroupInfo[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState("");
  const [filterPattern, setFilterPattern] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [logLimit, setLogLimit] = useState(200);
  const [logEvents, setLogEvents] = useState<AwsLogEventInfo[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [copiedLineIdx, setCopiedLineIdx] = useState<number | null>(null);

  // Local instant log filters & viewer options
  const [localLogSearch, setLocalLogSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"ALL" | "ERROR" | "WARN" | "INFO">("ALL");
  const [streamFilter, setStreamFilter] = useState("");
  const [newestFirst, setNewestFirst] = useState(true);
  const [wrapLines, setWrapLines] = useState(true);
  const [autoTail, setAutoTail] = useState(false);

  const loadHeader = async () => {
    setStatusLoading(true);
    try {
      const [accs, st] = await Promise.all([
        api.getAwsAccounts().catch(() => []),
        api.getAwsStatus().catch(() => null),
      ]);
      setAccounts(accs);
      setStatus(st);
      return st;
    } finally {
      setStatusLoading(false);
    }
  };

  const loadDeployments = async () => {
    setLoadingDeploy(true);
    setDeployError(null);
    const errors: string[] = [];
    const [ecsRes, lamRes, pipeRes, cfRes] = await Promise.all([
      api.getAwsEcs("").catch((e) => {
        errors.push(e instanceof Error ? e.message : "Error ECS");
        return [] as AwsEcsServiceInfo[];
      }),
      api.getAwsLambdas("").catch((e) => {
        errors.push(e instanceof Error ? e.message : "Error Lambda");
        return [] as AwsLambdaInfo[];
      }),
      api.getAwsPipelines("").catch((e) => {
        errors.push(e instanceof Error ? e.message : "Error CodePipeline");
        return [] as AwsCodePipelineInfo[];
      }),
      api.getAwsCloudfront().catch((e) => {
        errors.push(e instanceof Error ? e.message : "Error CloudFront");
        return [] as AwsCloudFrontInfo[];
      }),
    ]);
    setEcsServices(ecsRes);
    setLambdas(lamRes);
    setPipelines(pipeRes);
    setCloudfront(cfRes);
    if (errors.length > 0) setDeployError(errors.join(" | "));
    setLoadingDeploy(false);
  };

  const loadLogGroups = async (prefixVal = logPrefix) => {
    setLoadingGroups(true);
    setLogsError(null);
    try {
      const groups = await api.getAwsLogGroups(prefixVal, 100);
      setLogGroups(groups);
      if (!selectedGroup && groups.length > 0) {
        setSelectedGroup(groups[0].name);
      }
    } catch (err) {
      setLogsError(err instanceof Error ? err.message : "Error listando Log Groups");
    } finally {
      setLoadingGroups(false);
    }
  };

  const queryLogs = async (
    groupName = selectedGroup,
    patternVal = filterPattern,
    mins = minutes,
    lim = logLimit
  ) => {
    if (!groupName.trim()) return;
    setLoadingLogs(true);
    setLogsError(null);
    try {
      const events = await api.getAwsLogEvents({
        logGroup: groupName,
        filterPattern: patternVal,
        minutes: mins,
        limit: lim,
      });
      setLogEvents(events);
    } catch (err) {
      setLogsError(err instanceof Error ? err.message : "Error consultando logs");
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (!autoTail || subTab !== "logs" || !selectedGroup) return;
    const timer = setInterval(() => {
      queryLogs(selectedGroup, filterPattern, minutes, logLimit);
    }, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTail, subTab, selectedGroup, filterPattern, minutes, logLimit]);

  useEffect(() => {
    loadHeader().then((st) => {
      if (st?.connected) {
        loadDeployments();
        loadLogGroups("");
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwitchAccount = async (id: string) => {
    setStatusLoading(true);
    try {
      const nextSt = await api.activateAwsAccount(id);
      setStatus(nextSt);
      setAccounts(await api.getAwsAccounts());
      if (nextSt.connected) {
        loadDeployments();
        loadLogGroups("");
      }
    } finally {
      setStatusLoading(false);
    }
  };

  const handleSwitchRegion = async (nextRegion: string) => {
    const accId = activeAccount?.id || "env";
    setStatusLoading(true);
    try {
      const nextSt = await api.updateAwsAccountRegion(accId, nextRegion);
      setStatus(nextSt);
      setAccounts(await api.getAwsAccounts());
      if (nextSt.connected) {
        loadDeployments();
        loadLogGroups("");
      }
    } finally {
      setStatusLoading(false);
    }
  };

  const openLogsForEcsService = (svcName: string) => {
    const normalized = svcName.toLowerCase();
    const matched = logGroups.find((g) => g.name.toLowerCase().includes(normalized));
    const targetGroup = matched?.name || `/ecs/${svcName}`;
    setSelectedGroup(targetGroup);
    setSubTab("logs");
    queryLogs(targetGroup, filterPattern, minutes);
  };

  const openLogsForGroup = (groupName: string) => {
    setSelectedGroup(groupName);
    setSubTab("logs");
    queryLogs(groupName, filterPattern, minutes);
  };

  const q = deployFilter.trim().toLowerCase();
  const filteredEcs = useMemo(
    () =>
      ecsServices.filter(
        (s) => !q || s.service_name.toLowerCase().includes(q) || s.cluster.toLowerCase().includes(q)
      ),
    [ecsServices, q]
  );
  const filteredLambdas = useMemo(
    () => lambdas.filter((f) => !q || f.function_name.toLowerCase().includes(q)),
    [lambdas, q]
  );
  const filteredPipelines = useMemo(
    () => pipelines.filter((p) => !q || p.name.toLowerCase().includes(q)),
    [pipelines, q]
  );
  const filteredCf = useMemo(
    () =>
      cloudfront.filter(
        (c) =>
          !q ||
          c.domain_name.toLowerCase().includes(q) ||
          c.aliases.some((a) => a.toLowerCase().includes(q))
      ),
    [cloudfront, q]
  );

  const healthyEcsCount = ecsServices.filter(
    (s) => s.running_count >= s.desired_count && s.desired_count > 0
  ).length;
  const activeLambdasCount = lambdas.filter((f) => f.state === "Active").length;

  const activeAccount = accounts.find((a) => a.is_active);
  const accountOptions = useMemo(
    () =>
      accounts.map((acc) => ({
        value: acc.id,
        label: acc.label,
        sublabel: `${acc.environment} · ${acc.region}${acc.account_id ? ` · ${acc.account_id}` : ""}`,
      })),
    [accounts]
  );

  const logGroupOptions = useMemo(() => {
    const opts = logGroups.map((g) => ({
      value: g.name,
      label: g.name,
      sublabel: g.retention_days ? `Retención: ${g.retention_days}d` : undefined,
    }));
    if (selectedGroup && !logGroups.some((g) => g.name === selectedGroup)) {
      opts.unshift({ value: selectedGroup, label: selectedGroup, sublabel: "Seleccionado" });
    }
    return opts;
  }, [logGroups, selectedGroup]);

  const logStreamOptions = useMemo(() => {
    const streams = Array.from(new Set(logEvents.map((e) => e.log_stream).filter(Boolean))).sort();
    return [
      { value: "", label: `Todos los streams (${streams.length})` },
      ...streams.map((s) => ({ value: s, label: s })),
    ];
  }, [logEvents]);

  const severityCounts = useMemo(() => {
    let err = 0;
    let warn = 0;
    let info = 0;
    for (const ev of logEvents) {
      const sev = classifyLogSeverity(ev.message);
      if (sev === "ERROR") err++;
      else if (sev === "WARN") warn++;
      else info++;
    }
    return { total: logEvents.length, error: err, warn, info };
  }, [logEvents]);

  const filteredLogs = useMemo(() => {
    const qLog = localLogSearch.trim().toLowerCase();
    const list = logEvents.filter((ev) => {
      if (streamFilter && ev.log_stream !== streamFilter) return false;
      const sev = classifyLogSeverity(ev.message);
      if (severityFilter !== "ALL" && sev !== severityFilter) return false;
      if (qLog) {
        return (
          ev.message.toLowerCase().includes(qLog) ||
          ev.log_stream.toLowerCase().includes(qLog)
        );
      }
      return true;
    });
    return newestFirst ? [...list].reverse() : list;
  }, [logEvents, streamFilter, severityFilter, localLogSearch, newestFirst]);

  const copyAllLogs = async () => {
    const text = filteredLogs
      .map((e) => `[${new Date(e.timestamp).toLocaleString()}] (${e.log_stream}) ${e.message}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 1500);
    } catch {
      // ignore
    }
  };

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const exportLogsAs = (format: "log" | "json" | "csv") => {
    if (filteredLogs.length === 0) return;
    const slug = (selectedGroup || "cloudwatch").replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

    if (format === "log") {
      const content = filteredLogs
        .map((e) => `[${e.timestamp}] [${e.log_stream}] ${e.message}`)
        .join("\n");
      downloadFile(`${slug}_${stamp}.log`, content, "text/plain;charset=utf-8");
    } else if (format === "json") {
      const content = JSON.stringify(
        {
          log_group: selectedGroup,
          exported_at: new Date().toISOString(),
          count: filteredLogs.length,
          events: filteredLogs,
        },
        null,
        2
      );
      downloadFile(`${slug}_${stamp}.json`, content, "application/json;charset=utf-8");
    } else {
      const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
      const rows = [
        "timestamp,log_stream,severity,message",
        ...filteredLogs.map((e) =>
          [
            esc(e.timestamp),
            esc(e.log_stream),
            esc(classifyLogSeverity(e.message)),
            esc(e.message),
          ].join(",")
        ),
      ];
      downloadFile(`${slug}_${stamp}.csv`, rows.join("\n"), "text/csv;charset=utf-8");
    }
  };

  return (
    <div className="space-y-5">
      {/* AWS Connection & Environment Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
            <Cloud className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-slate-100">
                {status?.label || "AWS Cloud"}
              </h2>
              {statusLoading ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                  <Loader2 className="h-3 w-3 animate-spin" /> Verificando...
                </span>
              ) : status?.connected ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Conectado ({status.account_id})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                  <ShieldAlert className="h-3 w-3" /> Sin credenciales AWS
                </span>
              )}
              {status?.environment && (
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                  {status.environment} · {status.region}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
              {status?.arn || status?.error || "Configura tus credenciales AWS en Configuraciones -> AWS Cloud."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {accountOptions.length > 0 && (
            <SingleSelect
              label="Cuenta"
              options={accountOptions}
              value={activeAccount?.id || "env"}
              onChange={handleSwitchAccount}
              searchPlaceholder="Buscar cuenta o ambiente..."
              dropdownWidthClass="w-80"
              className="w-60"
            />
          )}
          <SingleSelect
            label="Zona"
            options={AWS_REGIONS}
            value={status?.region || activeAccount?.region || "us-east-1"}
            onChange={handleSwitchRegion}
            searchPlaceholder="Buscar región AWS..."
            dropdownWidthClass="w-64"
            className="w-40"
          />
          <button
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500"
          >
            <Settings className="h-3.5 w-3.5" />
            Cuentas AWS
          </button>
          <button
            onClick={() => {
              if (subTab === "deployments") loadDeployments();
              else {
                loadLogGroups();
                if (selectedGroup) queryLogs();
              }
            }}
            disabled={loadingDeploy || loadingLogs}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingDeploy || loadingLogs ? "animate-spin" : ""}`}
            />
            Actualizar
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
          <button
            onClick={() => setSubTab("deployments")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              subTab === "deployments"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            Despliegues
          </button>
          <button
            onClick={() => setSubTab("logs")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              subTab === "logs"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            CloudWatch Logs ({logGroups.length})
          </button>
        </div>

        {subTab === "deployments" && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={deployFilter}
              onChange={(e) => setDeployFilter(e.target.value)}
              placeholder="Filtrar servicio, lambda, pipeline o dominio..."
              className="w-80 rounded-xl border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        )}
      </div>

      {!status?.connected && !statusLoading ? (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-center text-xs text-amber-200">
          <p className="text-sm font-semibold">No hay credenciales AWS activas</p>
          <p className="mt-1 text-amber-300/80">
            Inicia sesión con <strong>AWS SSO</strong> o agrega tus credenciales en{" "}
            <strong>Configuraciones → AWS Cloud</strong> para consultar despliegues y logs.
          </p>
          <button
            onClick={onOpenSettings}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-500"
          >
            <Settings className="h-3.5 w-3.5" />
            Configurar credenciales AWS
          </button>
        </div>
      ) : subTab === "deployments" ? (
        <div className="space-y-4">
          {deployError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {deployError}
            </div>
          )}

          {/* Interactive KPI Section Filters */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              {
                key: "ECS" as const,
                title: "ECS / Fargate",
                count: ecsServices.length,
                sub: `${healthyEcsCount} saludables`,
                icon: <Box className="h-4 w-4 text-indigo-400" />,
              },
              {
                key: "LAMBDA" as const,
                title: "AWS Lambda",
                count: lambdas.length,
                sub: `${activeLambdasCount} activas`,
                icon: <FunctionSquare className="h-4 w-4 text-amber-400" />,
              },
              {
                key: "PIPELINE" as const,
                title: "CodePipeline",
                count: pipelines.length,
                sub: "pipelines CI/CD",
                icon: <Activity className="h-4 w-4 text-emerald-400" />,
              },
              {
                key: "CF" as const,
                title: "CloudFront",
                count: cloudfront.length,
                sub: "distribuciones",
                icon: <Globe className="h-4 w-4 text-violet-400" />,
              },
            ].map((kpi) => {
              const active = sectionFilter === kpi.key;
              return (
                <button
                  key={kpi.key}
                  onClick={() => setSectionFilter((prev) => (prev === kpi.key ? "ALL" : kpi.key))}
                  className={`rounded-2xl border p-3.5 text-left transition ${
                    active
                      ? "border-indigo-500 bg-indigo-500/10"
                      : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>{kpi.title}</span>
                    {kpi.icon}
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-xl font-bold text-slate-100">{kpi.count}</span>
                    <span className="text-[11px] text-slate-400">{kpi.sub}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* ECS Services */}
          {(sectionFilter === "ALL" || sectionFilter === "ECS") && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Box className="h-4 w-4 text-indigo-400" />
                  ECS / Fargate ({filteredEcs.length})
                </h3>
              </div>
              {loadingDeploy ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-800/60" />
                  ))}
                </div>
              ) : filteredEcs.length === 0 ? (
                <p className="py-4 text-xs text-slate-400">No se encontraron servicios ECS.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {filteredEcs.map((svc) => {
                    const healthy = svc.running_count >= svc.desired_count && svc.desired_count > 0;
                    return (
                      <div
                        key={`${svc.cluster}-${svc.service_name}`}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs transition hover:border-slate-700"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="truncate font-semibold text-slate-100">
                              {svc.service_name}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                  healthy
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-amber-500/20 text-amber-300"
                                }`}
                              >
                                {svc.running_count}/{svc.desired_count} running
                              </span>
                              {svc.rollout_state && (
                                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-300">
                                  {svc.rollout_state}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                              {svc.cluster}
                            </span>
                            <span className="truncate font-mono text-slate-400">
                              {shortImageTag(svc.images[0] || svc.task_definition)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                          <span className="truncate font-mono text-[10px] text-slate-500">
                            {svc.task_definition}
                          </span>
                          <button
                            onClick={() => openLogsForEcsService(svc.service_name)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-indigo-500"
                          >
                            <Terminal className="h-3 w-3 text-indigo-400" />
                            Ver Logs
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Lambdas */}
          {(sectionFilter === "ALL" || sectionFilter === "LAMBDA") && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
                <FunctionSquare className="h-4 w-4 text-amber-400" />
                AWS Lambda ({filteredLambdas.length})
              </h3>
              {loadingDeploy ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {[1, 2].map((i) => (
                    <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-800/60" />
                  ))}
                </div>
              ) : filteredLambdas.length === 0 ? (
                <p className="py-4 text-xs text-slate-400">No se encontraron funciones Lambda.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {filteredLambdas.map((fn) => (
                    <div
                      key={fn.function_name}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs transition hover:border-slate-700"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="truncate font-semibold text-slate-100">
                            {fn.function_name}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {fn.runtime && (
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                                {fn.runtime}
                              </span>
                            )}
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                              {fn.state}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                          <span>{fn.memory_size} MB · {fn.timeout}s</span>
                          {fn.last_modified && (
                            <span>{new Date(fn.last_modified).toLocaleString()}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                        <span className="truncate font-mono text-[10px] text-slate-500">
                          {fn.log_group}
                        </span>
                        <button
                          onClick={() => openLogsForGroup(fn.log_group)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-indigo-500"
                        >
                          <Terminal className="h-3 w-3 text-amber-400" />
                          Ver Logs
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* CodePipeline & CloudFront */}
          {(sectionFilter === "ALL" || sectionFilter === "PIPELINE" || sectionFilter === "CF") && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {(sectionFilter === "ALL" || sectionFilter === "PIPELINE") && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <Activity className="h-4 w-4 text-emerald-400" />
                    CodePipeline ({filteredPipelines.length})
                  </h3>
                  {filteredPipelines.length === 0 ? (
                    <p className="py-4 text-xs text-slate-400">Sin pipelines en esta cuenta/región.</p>
                  ) : (
                    <div className="space-y-2">
                      {filteredPipelines.map((cp) => (
                        <div
                          key={cp.name}
                          className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
                        >
                          <div className="font-semibold text-slate-100">{cp.name}</div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {cp.stages.map((st) => (
                              <span
                                key={st.name}
                                className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                                  st.status === "Succeeded"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : st.status === "Failed"
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-sky-500/20 text-sky-300"
                                }`}
                              >
                                {st.name}: {st.status}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {(sectionFilter === "ALL" || sectionFilter === "CF") && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <Globe className="h-4 w-4 text-violet-400" />
                    CloudFront ({filteredCf.length})
                  </h3>
                  {filteredCf.length === 0 ? (
                    <p className="py-4 text-xs text-slate-400">Sin distribuciones CloudFront.</p>
                  ) : (
                    <div className="space-y-2">
                      {filteredCf.map((cf) => (
                        <div
                          key={cf.id}
                          className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono font-semibold text-slate-100">
                              {cf.aliases[0] || cf.domain_name}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                cf.enabled && cf.status === "Deployed"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-amber-500/20 text-amber-300"
                              }`}
                            >
                              {cf.status}
                            </span>
                          </div>
                          <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
                            Origin: {cf.origins[0] || "-"}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* CloudWatch Logs Viewer */
        <div className="space-y-4">
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={logPrefix}
                onChange={(e) => setLogPrefix(e.target.value)}
                placeholder="Prefijo Log Group (ej. /aws/lambda/ o /ecs/)"
                className="w-64 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                onClick={() => loadLogGroups(logPrefix)}
                disabled={loadingGroups}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500"
              >
                {loadingGroups ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Buscar grupos
              </button>

              <SingleSelect
                placeholder="Selecciona un Log Group..."
                options={logGroupOptions}
                value={selectedGroup}
                onChange={(val) => {
                  setSelectedGroup(val);
                  queryLogs(val, filterPattern, minutes);
                }}
                searchPlaceholder="Buscar Log Group..."
                dropdownWidthClass="w-[28rem]"
                className="min-w-[260px] flex-1"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={filterPattern}
                onChange={(e) => setFilterPattern(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && selectedGroup) queryLogs();
                }}
                placeholder='Filtro CloudWatch API (ej. ERROR, Exception, "500")'
                className="min-w-[240px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <div className="flex items-center gap-1">
                {["ERROR", "WARN", "Exception", "500"].map((chip) => (
                  <button
                    key={chip}
                    onClick={() => setFilterPattern((prev) => (prev === chip ? "" : chip))}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                      filterPattern === chip
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500"
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <SingleSelect
                options={TIME_WINDOWS}
                value={String(minutes)}
                onChange={(val) => setMinutes(Number(val))}
                searchable={false}
                dropdownWidthClass="w-48"
                className="w-36"
              />
              <SingleSelect
                options={LOG_LIMITS}
                value={String(logLimit)}
                onChange={(val) => setLogLimit(Number(val))}
                searchable={false}
                dropdownWidthClass="w-40"
                className="w-32"
              />
              <button
                onClick={() => setAutoTail((a) => !a)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  autoTail
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500"
                }`}
                title="Actualizar logs automáticamente cada 15 segundos"
              >
                <span className={`h-2 w-2 rounded-full ${autoTail ? "bg-emerald-400 animate-pulse" : "bg-slate-500"}`} />
                Live 15s
              </button>
              <button
                onClick={() => queryLogs()}
                disabled={loadingLogs || !selectedGroup}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {loadingLogs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                Consultar Logs
              </button>
            </div>

            {/* Instant Local Filters */}
            {logEvents.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-800/80 pt-3">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={localLogSearch}
                    onChange={(e) => setLocalLogSearch(e.target.value)}
                    placeholder="Filtrar en resultados cargados (instantáneo)..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {logStreamOptions.length > 2 && (
                  <SingleSelect
                    label="Stream"
                    options={logStreamOptions}
                    value={streamFilter}
                    onChange={setStreamFilter}
                    searchPlaceholder="Buscar log stream..."
                    dropdownWidthClass="w-80"
                    className="w-56"
                  />
                )}

                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { key: "ALL" as const, label: `Todos (${severityCounts.total})`, activeCls: "bg-indigo-600 text-white border-indigo-500" },
                    { key: "ERROR" as const, label: `ERROR (${severityCounts.error})`, activeCls: "bg-rose-600 text-white border-rose-500" },
                    { key: "WARN" as const, label: `WARN (${severityCounts.warn})`, activeCls: "bg-amber-600 text-white border-amber-500" },
                    { key: "INFO" as const, label: `INFO (${severityCounts.info})`, activeCls: "bg-sky-600 text-white border-sky-500" },
                  ].map((pill) => (
                    <button
                      key={pill.key}
                      onClick={() => setSeverityFilter(pill.key)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        severityFilter === pill.key
                          ? pill.activeCls
                          : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {logsError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {logsError}
            </div>
          )}

          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5 text-xs text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  Mostrando <strong className="text-slate-200">{filteredLogs.length}</strong> de{" "}
                  <strong className="text-slate-200">{logEvents.length}</strong> eventos
                </span>
                <button
                  onClick={() => setNewestFirst((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-indigo-500"
                  title="Cambiar orden cronológico"
                >
                  <ArrowDownUp className="h-3 w-3 text-indigo-400" />
                  {newestFirst ? "Más recientes arriba" : "Orden cronológico"}
                </button>
                <button
                  onClick={() => setWrapLines((w) => !w)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition ${
                    wrapLines
                      ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-200"
                      : "border-slate-800 bg-slate-900 text-slate-300"
                  }`}
                  title="Ajustar líneas largas"
                >
                  <WrapText className="h-3 w-3" />
                  {wrapLines ? "Ajuste de línea" : "Sin ajuste"}
                </button>
              </div>

              {filteredLogs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={copyAllLogs}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-indigo-500"
                  >
                    {copiedLogs ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copiedLogs ? "Copiado" : "Copiar"}
                  </button>
                  <button
                    onClick={() => exportLogsAs("log")}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-indigo-500"
                  >
                    <Download className="h-3 w-3 text-indigo-400" />
                    .LOG
                  </button>
                  <button
                    onClick={() => exportLogsAs("csv")}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-indigo-500"
                  >
                    <Download className="h-3 w-3 text-emerald-400" />
                    .CSV
                  </button>
                  <button
                    onClick={() => exportLogsAs("json")}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-indigo-500"
                  >
                    <Download className="h-3 w-3 text-amber-400" />
                    .JSON
                  </button>
                </div>
              )}
            </div>

            <div className="max-h-[500px] space-y-1 overflow-auto font-mono text-[11px]">
              {loadingLogs ? (
                <div className="flex items-center justify-center gap-2 py-12 text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" /> Consultando CloudWatch Logs...
                </div>
              ) : filteredLogs.length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  {logEvents.length === 0
                    ? 'Selecciona un Log Group y pulsa "Consultar Logs".'
                    : "Ningún evento coincide con los filtros locales."}
                </div>
              ) : (
                filteredLogs.map((ev, idx) => {
                  const sev = classifyLogSeverity(ev.message);
                  return (
                    <div
                      key={`${ev.timestamp}-${idx}`}
                      className={`group flex items-start justify-between gap-2 rounded px-2 py-1 ${
                        sev === "ERROR"
                          ? "bg-rose-500/10 text-rose-200"
                          : sev === "WARN"
                            ? "bg-amber-500/10 text-amber-200"
                            : "text-slate-300 hover:bg-slate-900"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="mr-2 text-slate-500">
                          [{new Date(ev.timestamp).toLocaleTimeString()}]
                        </span>
                        <span
                          className={`mr-2 inline-block rounded px-1 py-0.2 text-[9px] font-bold ${
                            sev === "ERROR"
                              ? "bg-rose-500/25 text-rose-300"
                              : sev === "WARN"
                                ? "bg-amber-500/25 text-amber-300"
                                : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {sev}
                        </span>
                        <span className={wrapLines ? "whitespace-pre-wrap break-all" : "whitespace-pre"}>
                          {ev.message}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(ev.message);
                            setCopiedLineIdx(idx);
                            setTimeout(() => setCopiedLineIdx((c) => (c === idx ? null : c)), 1200);
                          } catch {
                            // ignore
                          }
                        }}
                        className="shrink-0 rounded p-1 text-slate-500 opacity-0 transition hover:bg-slate-800 hover:text-slate-200 group-hover:opacity-100"
                        title="Copiar esta línea"
                      >
                        {copiedLineIdx === idx ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
