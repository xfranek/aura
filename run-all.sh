#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
LOG_DIR="$ROOT_DIR/run-all-logs"
mkdir -p "$LOG_DIR"

WITH_MOBILE=0
COLD_START=0
WITH_LOGS=0
TMUX_SESSION_NAME="castar-stack-logs"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --with-mobile)
      WITH_MOBILE=1
      shift
      ;;
    --cold-start)
      COLD_START=1
      shift
      ;;
    --logs)
      WITH_LOGS=1
      shift
      ;;
    --help|-h)
      cat <<'USAGE'
Usage:
  ./run-all.sh                   # start all services except mobile app
  ./run-all.sh --cold-start      # rebuild xPerx demo DB, then start services
  ./run-all.sh --logs            # start services and open tmux log panes
  ./run-all.sh --with-mobile     # additionally run Expo in iOS simulator mode
  ./run-all.sh --cold-start --logs
  ./run-all.sh --cold-start --with-mobile
USAGE
      exit 0
      ;;
    *)
      echo "Unknown flag: $1"
      echo "Use --help for options."
      exit 1
      ;;
  esac
done

log() {
  printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$1"
}

is_port_listening() {
  lsof -iTCP:"$1" -sTCP:LISTEN -P -n -t >/dev/null 2>&1
}

kill_by_ports() {
  local port
  for port in "$@"; do
    local pids
    pids="$(lsof -iTCP:"$port" -sTCP:LISTEN -P -n -t || true)"
    if [[ -n "$pids" ]]; then
      log "Port $port occupied, cleaning old process(es): $pids"
      echo "$pids" | xargs -r kill -9
    fi
  done
}

wait_for_http() {
  local url="$1"
  local name="$2"
  local attempts="${3:-45}"
  local i

  for i in $(seq 1 "$attempts"); do
    if curl -sSf "$url" >/dev/null 2>&1; then
      log "$name is healthy"
      return 0
    fi
    sleep 1
  done

  log "Timeout waiting for $name ($url)"
  return 1
}

wait_for_port() {
  local port="$1"
  local name="$2"
  local attempts="${3:-60}"
  local i

  for i in $(seq 1 "$attempts"); do
    if is_port_listening "$port"; then
      log "$name is listening on $port"
      return 0
    fi
    sleep 1
  done

  log "Timeout waiting for $name on port $port"
  return 1
}

wait_for_port_either() {
  local primary="$1"
  local fallback="$2"
  local name="$3"
  local attempts="${4:-60}"
  local i

  for i in $(seq 1 "$attempts"); do
    if is_port_listening "$primary"; then
      echo "$primary"
      return 0
    fi
    if [[ -n "$fallback" ]] && is_port_listening "$fallback"; then
      echo "$fallback"
      return 0
    fi
    sleep 1
  done

  log "Timeout waiting for $name on port $primary or $fallback"
  return 1
}

start_service() {
  local name="$1"
  local cwd="$2"
  shift 2

  log "Starting $name..."
  (
    cd "$cwd"
    nohup env "$@" > "$LOG_DIR/${name}.log" 2>&1
  ) &
  local pid=$!
  echo "$pid" >> "$RUN_ALL_PIDS_FILE"
  log "$name started with PID $pid (log: $LOG_DIR/${name}.log)"
}

require_cmd() {
  local cmd="$1"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Missing required command: $cmd"
    exit 1
  fi
}

get_env_value() {
  local file="$1"
  local key="$2"
  [[ -f "$file" ]] || return 0
  awk -F= -v key="$key" '$1 == key {print $2; exit}' "$file"
}

db_name_from_url() {
  node -e 'const input = process.argv[1]; const url = new URL(input); process.stdout.write(url.pathname.replace(/^\//, ""));' "$1"
}

admin_db_url() {
  node -e 'const input = process.argv[1]; const url = new URL(input); url.pathname = "/postgres"; process.stdout.write(url.toString());' "$1"
}

ensure_castar_schema() {
  local db_url="$1"

  if ! command -v psql >/dev/null 2>&1; then
    log "psql is not installed; skipping Castar schema check"
    return 0
  fi

  local has_users
  has_users="$(psql "$db_url" -Atqc "SELECT to_regclass('public.users') IS NOT NULL;" 2>/dev/null || true)"
  if [[ "$has_users" == "t" ]]; then
    log "Castar schema already present"
    return 0
  fi

  log "Castar schema missing, initializing with drizzle-kit push --force"
  (
    cd "$ROOT_DIR/aura/backend"
    DATABASE_URL="$db_url" bunx drizzle-kit push --force
  )
}

reset_xperx_database() {
  local db_url="$1"
  local db_name
  local admin_url

  db_name="$(db_name_from_url "$db_url")"
  admin_url="$(admin_db_url "$db_url")"

  if [[ -z "$db_name" ]]; then
    log "Could not determine xPerx database name from DATABASE_URL"
    exit 1
  fi

  log "Resetting xPerx database '$db_name'"
  psql "$admin_url" -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$db_name' AND pid <> pg_backend_pid();" >/dev/null
  psql "$admin_url" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$db_name\";" >/dev/null
  psql "$admin_url" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$db_name\";" >/dev/null
}

run_xperx_cold_start() {
  local db_url="$1"

  if ! command -v psql >/dev/null 2>&1; then
    log "psql is required for --cold-start"
    exit 1
  fi

  reset_xperx_database "$db_url"

  log "Running xPerx migrations"
  (
    cd "$ROOT_DIR/xperx/packages/backend"
    bun run db:migrate
  )

  log "Seeding xPerx demo catalog"
  (
    cd "$ROOT_DIR/xperx/packages/backend"
    bun run db:seed
  )
}

verify_xperx_catalog() {
  local base_url="$1"
  local api_key="$2"

  if [[ -z "$api_key" ]]; then
    log "Skipping xPerx catalog verification because XPERX client key is not configured"
    return 0
  fi

  if curl -sSf "${base_url}/v1/client/perks/catalog?chain=763373" \
    -H "Authorization: Bearer ${api_key}" >/dev/null 2>&1; then
    log "xPerx client catalog check passed"
    return 0
  fi

  log "xPerx client catalog check failed"
  return 1
}

open_logs_session() {
  require_cmd tmux

  local session_name="${TMUX_SESSION_NAME}"
  local castar_log="$LOG_DIR/aura-backend.log"
  local xperx_log="$LOG_DIR/xperx-backend.log"
  local partner_log="$LOG_DIR/partner-demo.log"
  local berkshire_server_log="$LOG_DIR/berkshire-server.log"
  local berkshire_log="$LOG_DIR/berkshire-demo.log"

  tmux has-session -t "$session_name" 2>/dev/null && tmux kill-session -t "$session_name"

  tmux new-session -d -s "$session_name" -n logs "tail -n 120 -F '$castar_log'"
  tmux split-window -h -t "${session_name}:logs" "tail -n 120 -F '$xperx_log'"
  tmux split-window -v -t "${session_name}:logs.0" "tail -n 120 -F '$partner_log'"
  tmux split-window -v -t "${session_name}:logs.1" "tail -n 120 -F '$berkshire_server_log'"
  tmux select-layout -t "${session_name}:logs" tiled

  tmux select-pane -t "${session_name}:logs.0" -T "Aura Backend"
  tmux select-pane -t "${session_name}:logs.1" -T "xPerx Backend"
  tmux select-pane -t "${session_name}:logs.2" -T "Partner Demo"
  tmux select-pane -t "${session_name}:logs.3" -T "Berkshire Server"

  tmux new-window -t "$session_name" -n berkshire-ui "tail -n 120 -F '$berkshire_log'"

  if [[ "${DISABLE_EMBEDDED_WATCHER:-}" == "true" ]]; then
    tmux new-window -t "$session_name" -n watcher "tail -n 120 -F '$LOG_DIR/xperx-watcher.log'"
  fi

  if [[ "$WITH_MOBILE" -eq 1 ]]; then
    tmux new-window -t "$session_name" -n mobile "tail -n 120 -F '$LOG_DIR/mobile.log'"
  fi

  log "Opening tmux log session '$session_name' (detach with Ctrl-b then d)"
  tmux attach-session -t "$session_name"
}

cleanup() {
  if [[ -f "$RUN_ALL_PIDS_FILE" ]]; then
    log "Shutting down services..."
    xargs -r kill -9 < "$RUN_ALL_PIDS_FILE" || true
    rm -f "$RUN_ALL_PIDS_FILE"
  fi
}

trap cleanup EXIT INT TERM

RUN_ALL_PIDS_FILE="$(mktemp)"
: > "$RUN_ALL_PIDS_FILE"

require_cmd bun
require_cmd node
require_cmd lsof
require_cmd curl

log "Stop stale local services from previous run"
pkill -f "aura/backend/src/index.ts|xperx/packages/backend/src/index.ts|xperx/packages/backend/src/watcher.ts|xperx/packages/partner-demo/src/index.ts|xperx/packages/berkshire-demo.*vite|aura/mobile/node_modules/.bin/expo|expo start --ios|run-all.sh" 2>/dev/null || true
kill_by_ports 3000 3001 4000 4100 5173 8081

if command -v docker >/dev/null 2>&1; then
  if is_port_listening 5432; then
    log "PostgreSQL already running on 5432, skipping compose start"
  else
    log "Starting Aura Postgres from aura/backend/docker-compose.yml"
    (cd "$ROOT_DIR/aura/backend" && docker compose up -d)
    wait_for_port 5432 "PostgreSQL" 60
  fi
else
  log "docker is not installed; skipping automatic Postgres container start"
fi

DB_URL_BACKEND="$(get_env_value "$ROOT_DIR/aura/backend/.env" DATABASE_URL)"
XPERX_BASE_URL_BACKEND="$(get_env_value "$ROOT_DIR/aura/backend/.env" XPERX_BASE_URL)"
XPERX_CLIENT_API_KEY_BACKEND="$(get_env_value "$ROOT_DIR/aura/backend/.env" XPERX_CLIENT_API_KEY)"
if command -v psql >/dev/null 2>&1; then
  if psql "$DB_URL_BACKEND" -c '\q' >/dev/null 2>&1; then
    log "Castar DB connection OK"
  else
    log "Castar DB connection failed. Check aura/backend/.env and database users/tables."
  fi
fi

DB_URL_XPERX="$(get_env_value "$ROOT_DIR/xperx/packages/backend/.env" DATABASE_URL)"
DISABLE_EMBEDDED_WATCHER="$(get_env_value "$ROOT_DIR/xperx/packages/backend/.env" DISABLE_EMBEDDED_WATCHER)"
if command -v psql >/dev/null 2>&1; then
  if psql "$DB_URL_XPERX" -c '\q' >/dev/null 2>&1; then
    log "xPerx DB connection OK"
  else
    log "xPerx DB connection failed. Check xperx/packages/backend/.env."
  fi
fi

ensure_castar_schema "$DB_URL_BACKEND"

if [[ "$COLD_START" -eq 1 ]]; then
  run_xperx_cold_start "$DB_URL_XPERX"
fi

start_service "xperx-backend" "$ROOT_DIR/xperx/packages/backend" bun run start
wait_for_http "http://127.0.0.1:3001/health" "xPerx backend" 90

verify_xperx_catalog "${XPERX_BASE_URL_BACKEND:-http://127.0.0.1:3001}" "$XPERX_CLIENT_API_KEY_BACKEND"

if [[ "${DISABLE_EMBEDDED_WATCHER:-}" == "true" ]]; then
  start_service "xperx-watcher" "$ROOT_DIR/xperx/packages/backend" bun run watcher
fi

start_service "aura-backend" "$ROOT_DIR/aura/backend" bun run start
wait_for_http "http://127.0.0.1:3000/health" "Aura backend" 60

start_service "partner-demo" "$ROOT_DIR/xperx/packages/partner-demo" bun run start
PARTNER_DEMO_PORT="$(get_env_value "$ROOT_DIR/xperx/packages/partner-demo/.env" PARTNER_DEMO_PORT)"
PARTNER_DEMO_PORT="${PARTNER_DEMO_PORT:-4000}"
wait_for_port "$PARTNER_DEMO_PORT" "Partner demo" 90

BERKSHIRE_DEMO_PORT="$(get_env_value "$ROOT_DIR/xperx/packages/berkshire-demo/.env" BERKSHIRE_DEMO_PORT)"
BERKSHIRE_DEMO_PORT="${BERKSHIRE_DEMO_PORT:-4100}"
start_service "berkshire-server" "$ROOT_DIR/xperx/packages/berkshire-demo" bun run server
wait_for_port "$BERKSHIRE_DEMO_PORT" "Berkshire demo server" 90

start_service "berkshire-demo" "$ROOT_DIR/xperx/packages/berkshire-demo" bun run dev
wait_for_port 5173 "Berkshire demo UI" 120

if [[ "$WITH_MOBILE" -eq 1 ]]; then
  MOBILE_API_BASE_URL="${EXPO_PUBLIC_API_BASE_URL:-http://127.0.0.1:3000}"
  start_service "mobile" "$ROOT_DIR/aura/mobile" EXPO_PUBLIC_API_BASE_URL="$MOBILE_API_BASE_URL" bun run ios
fi

log "All requested services are running."
log "Aura API:         http://127.0.0.1:3000"
log "xPerx API:          http://127.0.0.1:3001"
log "Partner demo:       http://127.0.0.1:${PARTNER_DEMO_PORT}"
log "Berkshire API:      http://127.0.0.1:${BERKSHIRE_DEMO_PORT}"
log "Berkshire demo:     http://127.0.0.1:5173"
if [[ "$WITH_MOBILE" -eq 1 ]]; then
  log "Mobile:             started (log: $LOG_DIR/mobile.log)"
fi
log "Logs:               $LOG_DIR/<service>.log"
if [[ "$WITH_LOGS" -eq 1 ]]; then
  log "tmux logs:          auto-open enabled"
fi
log "Press Ctrl+C to stop everything."

if [[ "$WITH_LOGS" -eq 1 ]]; then
  open_logs_session
fi

while true; do
  while IFS= read -r pid; do
    if [[ -n "${pid}" ]] && ! kill -0 "$pid" 2>/dev/null; then
      log "Service with PID $pid exited unexpectedly; stopping the stack"
      exit 1
    fi
  done < "$RUN_ALL_PIDS_FILE"
  sleep 3
done
