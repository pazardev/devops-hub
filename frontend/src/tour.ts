import { driver, type DriveStep } from "driver.js";
import "driver.js/dist/driver.css";

export function startOnboardingTour(
  onFinished: (status: "completed" | "skipped") => void
) {
  let completed = false;
  let saved = false;

  const finish = (status: "completed" | "skipped") => {
    if (saved) return;
    saved = true;
    onFinished(status);
  };

  const rawSteps: { selector?: string; title: string; description: string; side?: "left" | "right" | "top" | "bottom" }[] = [
    {
      title: "Bienvenido a DevOps Hub",
      description:
        "Esta consola centraliza Azure Boards, Pull Requests multi-repositorio, Revisiones, Pipelines, Microsoft Teams, AWS Cloud y MCP. Hagamos un recorrido rápido.",
    },
    {
      selector: '[data-tour="nav-dashboard"]',
      title: "Inicio / Resumen",
      description:
        "Vista ejecutiva con métricas clave basadas en caché local SQLite y sincronización en vivo con barra de progreso.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-work-items"]',
      title: "Work Items (Azure Boards)",
      description:
        "Lista, filtra y actualiza estados de HUs/Bugs de todos los proyectos. Puedes copiar IDs, resolver bloqueos y enviar avisos a QA.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-pull-requests"]',
      title: "Pull Requests Multi-Repo",
      description:
        "Escanea tus repositorios locales, detecta Work Items y commits, crea PRs con auto-complete y genera el mensaje listo para Teams.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-reviews"]',
      title: "Revisiones de PRs",
      description:
        "Consulta cada 30s los PRs abiertos de las personas que configures, apruébalos en 1 clic o copia sus URLs para compartir.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-pipelines"]',
      title: "Pipelines (DevOps)",
      description:
        "Monitorea ejecuciones de los pipelines vigilados, filtra por rama/resultado y copia o comparte resúmenes.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-teams"]',
      title: "Microsoft Teams",
      description:
        "Redacta, previsualiza y envía comunicados a canales como DEV y DEV + QA, con autogeneración desde PRs activos.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-aws"]',
      title: "AWS Cloud (Despliegues y Logs)",
      description:
        "Inspecciona servicios ECS/Fargate, Lambdas, CodePipeline, CloudFront y consulta/exporta logs de CloudWatch Logs por ambiente y zona.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-mcp"]',
      title: "MCP Server",
      description:
        "Conecta todas estas herramientas (Boards, PRs, Teams y AWS) a Antigravity o Claude mediante Streamable HTTP o Docker stdio.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-settings"]',
      title: "Configuraciones",
      description:
        "Administra múltiples cuentas Azure DevOps (PAT), webhooks de Teams, sesiones AWS SSO/IAM, y qué personas o pipelines vigilar.",
      side: "right",
    },
    {
      selector: '[data-tour="nav-help"]',
      title: "Guía y Tokens",
      description:
        "Instrucciones paso a paso para Linux, Windows y macOS: cómo sacar PATs, webhooks con diagrama Power Automate y perfiles AWS SSO.",
      side: "right",
    },
    {
      selector: '[data-tour="topbar-search"]',
      title: "Paleta Rápida (Ctrl+K)",
      description:
        "Salta a cualquier pantalla o busca al instante Work Items y PRs guardados en caché usando Ctrl+K.",
      side: "bottom",
    },
    {
      selector: '[data-tour="topbar-bell"]',
      title: "Monitoreo en Background",
      description:
        "Cada 30s revisa en segundo plano si llegaron nuevos PRs por revisar o si falló algún pipeline vigilado.",
      side: "bottom",
    },
    {
      selector: '[data-tour="topbar-profile"]',
      title: "Perfil y Cambio Rápido de Cuenta",
      description:
        "Muestra el usuario autenticado con el token actual y te permite cambiar entre cuentas Azure DevOps sin reiniciar.",
      side: "bottom",
    },
  ];

  // Only include steps whose target element is currently visible in the DOM (handles mobile/collapsed viewports)
  const steps: DriveStep[] = rawSteps
    .filter((s) => !s.selector || Boolean(document.querySelector(s.selector)))
    .map((s) => ({
      element: s.selector,
      popover: {
        title: s.title,
        description: s.description,
        side: s.side,
        align: "center",
      },
    }));

  const driverObj = driver({
    showProgress: true,
    allowClose: true,
    animate: true,
    popoverClass: "devops-driver-popover",
    nextBtnText: "Siguiente",
    prevBtnText: "Anterior",
    doneBtnText: "Finalizar",
    progressText: "{{current}} de {{total}}",
    steps,
    onNextClick: () => {
      if (driverObj.isLastStep()) {
        completed = true;
        driverObj.destroy();
      } else {
        driverObj.moveNext();
      }
    },
    onDestroyStarted: () => {
      if (driverObj.isLastStep()) {
        // User reached the final step; if they didn't click X explicitly, treat Done as completed
      }
      driverObj.destroy();
    },
    onDestroyed: () => {
      finish(completed ? "completed" : "skipped");
    },
  });

  driverObj.drive();
}
