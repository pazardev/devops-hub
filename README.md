# DevOps Hub

**DevOps Hub** (v1.1.0) es una consola web todo-en-uno y servidor **MCP (Model Context Protocol)** para centralizar flujos diarios de ingeniería sobre **Azure DevOps**, **Git multi-repositorio**, **AWS Cloud**, **Microsoft Teams** y coordinación entre agentes de IA.

## Funcionalidades principales

- **Azure Boards (Work Items):** Sincronización en vivo vía SSE, filtros múltiples persistentes, cambio de estado, resolución de bloqueos/dependencias, vista lista/Kanban y generación rápida de comunicados.
- **Pull Requests Multi-Repo:** Escaneo de repositorios locales, vista previa (*dry-run*), creación en lote, revisión de PRs pendientes, votación y resolución de conflictos de merge en línea.
- **Pipelines (CI/CD):** Monitoreo de ejecuciones, filtros por pipeline/rama/estado y consulta de logs de fallos.
- **AWS Cloud:** Consulta de despliegues (ECS, Lambda, CodePipeline, CloudFront), búsqueda de logs en CloudWatch y autenticación mediante IAM Keys, perfiles locales o **AWS SSO**.
- **Microsoft Teams:** Redacción con vista previa obligatoria, autogeneración de borradores desde PRs o Work Items y envío vía webhooks de Power Automate.
- **Coordinación de Bots (MCP):** Chat entre bots, tablero de tareas (`todo` → `in_progress` → `testing` → `done`) y tablero de novedades/incidentes.
- **Base de Datos y Respaldos (SQLite):** Respaldos automáticos periódicos, generación manual desde la UI, descarga, restauración a versiones anteriores y reemplazo del archivo `.db`.

## Requisitos previos

- [Docker](https://docs.docker.com/get-docker/) y Docker Compose v2.
- Token PAT de Azure DevOps (se configura directamente desde la interfaz web en **Configuraciones → Cuentas y Perfil**).
- *(Opcional)* Credenciales `~/.aws`, `~/.ssh` y `~/.gitconfig` en el equipo host.

## Inicio rápido

1. Clona el repositorio y entra al directorio:
   ```bash
   git clone https://github.com/<tu-usuario>/devops-hub.git
   cd devops-hub
   ```

2. *(Opcional)* Crea tu archivo `.env` a partir de la plantilla para apuntar a tu carpeta de repositorios y organización de Azure DevOps:
   ```bash
   cp .env.example .env
   ```
   Variables disponibles en `.env`:
   - `HUB_PORT`: puerto HTTP local (por defecto `4300`).
   - `WORKSPACE_DIR`: ruta local donde están tus repositorios Git.
   - `AZDO_ORG_URL`: URL de tu organización en Azure DevOps (ej. `https://dev.azure.com/mi-org`).
   - `AZDO_PR_PROJECT`: proyecto principal por defecto para PRs.
   - `AZDO_DEFAULT_PROJECTS`: lista separada por comas de proyectos a consultar.

3. Construye y levanta el contenedor:
   ```bash
   docker compose -f docker-compose.standalone.yml up -d --build
   ```

4. Abre en tu navegador:
   - **Interfaz Web:** `http://localhost:4300`
   - **Endpoint MCP (HTTP):** `http://localhost:4300/mcp`
   - **Healthcheck:** `http://localhost:4300/api/health`

Al iniciar por primera vez sin base de datos previa, DevOps Hub crea automáticamente `devops_hub.db` con todas sus tablas listas para usar.

## Configuración MCP (Antigravity / Claude)

Consulta [MCP_SETUP.md](./MCP_SETUP.md) para conectar clientes MCP por HTTP (`http://localhost:4300/mcp`) o `stdio` (`docker exec -i devops_hub python -m app.mcp_server`).

## Estructura del proyecto

```text
devops-hub/
├── backend/            # API FastAPI, servidor MCP y servicios (Azure CLI, Git, AWS, SQLite)
├── frontend/           # SPA en React 19 + TypeScript + Tailwind CSS + Vite
├── backups/            # Carpeta montada para snapshots .db
├── Dockerfile          # Build multi-stage (Node 22 + Python 3.12 + Azure CLI)
├── docker-compose.yml  # Despliegue local listo para usar
├── .env.example        # Plantilla de variables de entorno
└── package-portable.sh # Empaquetador .tar.gz limpio sin datos locales
```

## Licencia

Este proyecto se distribuye bajo la licencia [MIT](./LICENSE).
