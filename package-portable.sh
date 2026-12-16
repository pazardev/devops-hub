#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_FILE="${1:-$SCRIPT_DIR/devops-hub-portable.tar.gz}"

tar -czf "$OUT_FILE" \
  -C "$(dirname "$SCRIPT_DIR")" \
  --exclude="devops-hub/.env" \
  --exclude="devops-hub/backups/*.db" \
  --exclude="devops-hub/backups/*.db.tmp" \
  --exclude="devops-hub/frontend/node_modules" \
  --exclude="devops-hub/frontend/dist" \
  --exclude="*/__pycache__" \
  --exclude="*.pyc" \
  --exclude="*.tar.gz" \
  "$(basename "$SCRIPT_DIR")"

echo "Paquete portable generado en: $OUT_FILE"
echo "Para usarlo en otra máquina:"
echo "  1. tar -xzf $(basename "$OUT_FILE")"
echo "  2. cd $(basename "$SCRIPT_DIR") && cp .env.example .env  # (opcional: ajusta WORKSPACE_DIR)"
echo "  3. docker compose up -d --build"
