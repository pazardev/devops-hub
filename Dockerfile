# Stage 1: Build React + Vite frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# Stage 2: FastAPI + MCP + Azure CLI runtime
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    STATIC_DIR=/app/static \
    DEVOPS_HUB_WORKSPACE=/workspace \
    AZURE_EXTENSION_DIR=/usr/local/share/azure-cli/extensions

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    openssh-client \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Azure CLI and azure-devops extension
RUN pip install --no-cache-dir azure-cli \
    && az extension add --name azure-devops --yes

WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY --from=frontend-builder /frontend/dist ./static

RUN git config --global --add safe.directory '*'

EXPOSE 4300

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "4300"]
