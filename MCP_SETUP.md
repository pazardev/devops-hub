# DevOps Hub — Guía de Despliegue y Configuración MCP (Antigravity y Claude)

Panel web (**React + Vite + Tailwind**) + API (**FastAPI**) + Servidor **MCP** para gestionar:
1. **Work Items de Azure Boards** en todos los proyectos (todos los proyectos configurados en la organización).
2. **Pull Requests multi-repositorio** siguiendo los 5 flujos de DevOps Hub (`feature`, `qa`, `prod`, `sync-main`, `sync-release`), con vista previa obligatoria antes de crear.

---

## 1. Levantar el servicio en Docker Compose local

Desde la raíz del repositorio (`devops-hub/`):

```bash
docker compose up -d --build devops-hub
```

Una vez iniciado:
- **Frontend Web:** `http://localhost:4300`
- **API Docs (Swagger):** `http://localhost:4300/docs`
- **Endpoint MCP (Streamable HTTP):** `http://localhost:4300/mcp`

### Autenticación con Azure DevOps
El contenedor monta automáticamente `${HOME}/.azure`, `${HOME}/.ssh` y `${HOME}/.gitconfig`:
- Si ya iniciaste sesión con `az login` en tu máquina Linux, funcionará automáticamente.
- Como alternativa (o si tu sesión expira), puedes definir un Personal Access Token (PAT) en tu entorno o archivo `.env` antes de levantar el contenedor:
  ```bash
  export AZURE_DEVOPS_EXT_PAT="tu_pat_de_azure_devops"
  docker compose up -d devops-hub
  ```

---

## 2. Cómo agregar el MCP a Antigravity

En Antigravity puedes conectar el servidor MCP de dos maneras (elige la que prefieras):

### Opción A: Por HTTP (Recomendada — requiere el contenedor corriendo)
Edita el archivo de configuración MCP de Antigravity en `~/.gemini/antigravity/mcp_config.json` (o desde la interfaz de Antigravity en **MCP Servers → Add Server**):

```json
{
  "mcpServers": {
    "devops-hub": {
      "serverUrl": "http://localhost:4300/mcp"
    }
  }
}
```

### Opción B: Por `stdio` usando `docker exec`
Si prefieres conexión directa por entrada/salida estándar hacia el contenedor:

```json
{
  "mcpServers": {
    "devops-hub": {
      "command": "docker",
      "args": [
        "exec",
        "-i",
        "devops_hub",
        "python",
        "-m",
        "app.mcp_server"
      ]
    }
  }
}
```

Luego guarda el archivo y **recarga los servidores MCP** en Antigravity (o reinicia la sesión).

---

## 3. Cómo agregar el MCP a Claude

### A. Claude Desktop
Edita el archivo de configuración según tu sistema operativo:
- **Linux:** `~/.config/Claude/claude_desktop_config.json`
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

Agrega el bloque `devops-hub` (Claude Desktop usa `stdio`, por lo que `docker exec -i` es la forma estándar):

```json
{
  "mcpServers": {
    "devops-hub": {
      "command": "docker",
      "args": [
        "exec",
        "-i",
        "devops_hub",
        "python",
        "-m",
        "app.mcp_server"
      ]
    }
  }
}
```

Reinicia **Claude Desktop** para que cargue las nuevas herramientas.

### B. Claude Code (CLI)
Puedes registrarlo con un solo comando desde la terminal:

**Vía HTTP (recomendado):**
```bash
claude mcp add --transport http devops-hub http://localhost:4300/mcp
```

**Vía `stdio` (Docker):**
```bash
claude mcp add devops-hub -- docker exec -i devops_hub python -m app.mcp_server
```

---

## 4. Herramientas MCP Disponibles

| Herramienta | Descripción |
| :--- | :--- |
| `list_azure_projects` | Lista los proyectos de Azure DevOps en la organización configurada. |
| `list_my_work_items` | Lista HUs y Bugs asignados a `@me` (con relaciones de ítems `Blocked`/`Dependency`). |
| `get_work_item_details` | Obtiene descripción, criterios de aceptación, pasos de reproducción y relaciones de un Work Item. |
| `update_work_item_state` | Cambia el estado de un Work Item (`New`, `In Progress`, `Ready`, `QA`). |
| `list_local_repositories` | Lista los repositorios Git locales del workspace con su rama actual y cambios sin commit. |
| `discover_pull_requests` | Analiza y previsualiza PRs sin crearlos (`feature`, `qa`, `prod`, `sync-main`, `sync-release`). |
| `create_pull_requests` | Crea los PRs en Azure DevOps (exige `confirm=True` tras mostrar la vista previa). |
| `list_prs_to_review` | Lista los PRs activos no creados por `@me` (con caché SQLite) para revisión. |
| `vote_pull_request` | Aprueba o vota un Pull Request (`approve`, `approve-with-suggestions`, `reset`, `wait-for-author`, `reject`; exige `confirm=True`). |
| `list_pipeline_runs` | Consulta las últimas ejecuciones de Pipelines en el proyecto `DevOps` (con caché SQLite). |
| `list_teams_targets` | Lista los destinos de Microsoft Teams (`DEV`, `DEV_QA`, etc.) y si tienen webhook configurado. |
| `send_teams_message` | Envía un comunicado a Microsoft Teams (exige `confirm=True` tras mostrar vista previa). |
| `get_auth_profile` | Muestra la identidad/credencial de Azure DevOps en uso. |
| `list_team_members` | Lista los miembros de los equipos (para asignar Work Items). |
| `list_work_item_comments` | Lee los comentarios de un Work Item. |
| `add_work_item_comment` | Comenta un Work Item (`confirm=True`). |
| `update_work_item_fields` | Reasigna o edita título/estado/campos de un Work Item (`confirm=True`). |
| `create_work_item` | Crea un Bug/PBI/Task (`confirm=True`). |
| `link_work_items` | Relaciona dos Work Items (`confirm=True`). |
| `list_active_pull_requests` | Lista PRs activos de todos los autores. |
| `get_pull_request` | Detalle de un PR: revisores, votos, Work Items y comentarios. |
| `get_pull_request_changed_files` | Archivos modificados de un PR. |
| `add_pull_request_comment` | Comenta un PR, un archivo/línea o responde un hilo (`confirm=True`). |
| `link_pull_request_to_work_items` | Vincula Work Items a un PR (`confirm=True`). |
| `list_pipeline_definitions` | Lista los pipelines de un proyecto. |
| `get_pipeline_run_detail` | Detalle y pasos de una ejecución de pipeline. |
| `get_pipeline_run_log` | Log de un paso de una ejecución (diagnóstico de builds rojos). |
| `aws_list_accounts` / `aws_switch_account` | Cuentas AWS configuradas y cambio de cuenta activa. |
| `aws_check_deployments` | Estado de ECS, Lambdas, CodePipelines y CloudFront. |
| `aws_list_log_groups` / `aws_search_logs` | Grupos de logs y búsqueda en CloudWatch Logs. |
| `aws_list_alarms` | Alarmas de CloudWatch (por defecto las que están en `ALARM`). |
| `aws_get_metric` | Métricas de CloudWatch (CPU, errores de Lambda, 5xx, RDS...). |
| `aws_list_rds` | Instancias RDS y clústeres Aurora con su estado. |
| `aws_list_sqs_queues` | Colas SQS con mensajes visibles, en vuelo y retrasados. |
| `update_pull_request` | Edita título, descripción, borrador o estado (`abandoned`/`active`) de un PR. No completa PRs (`confirm=True`). |
| `resolve_azure_user` | Busca una persona de Azure DevOps por nombre o correo. |
| `add_pull_request_reviewers` | Agrega revisores a un PR, opcionalmente obligatorios (`confirm=True`). |
| `remove_pull_request_reviewers` | Quita revisores de un PR (`confirm=True`). |
