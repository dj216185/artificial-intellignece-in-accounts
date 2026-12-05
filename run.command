#!/bin/bash
# BRS Agent launcher (double-click, or:  ./run.command local | wifi | public)
#   local  - only on this computer
#   wifi   - anyone on the same Wi-Fi can open it (phones, the next stall's laptop)
#   public - a temporary https:// link anyone on the internet can open, while this window stays open
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js is required: https://nodejs.org"; read -p "Press Enter"; exit 1; }
if ! command -v pnpm >/dev/null; then echo "Installing pnpm..."; (corepack enable && corepack prepare pnpm@latest --activate) 2>/dev/null || npm i -g pnpm; fi
[ -f .env ] || cp .env.example .env
pnpm install --silent

MODE="$1"
if [ -z "$MODE" ]; then
  echo ""; echo "  BRS Agent - how do you want to run it?"
  echo "   1) Just on this computer (default)"
  echo "   2) Share on my Wi-Fi (other devices can open it)"
  echo "   3) Public link on the internet (for hosting the demo)"
  read -p "  Choose 1, 2 or 3: " c
  case "$c" in 2) MODE=wifi;; 3) MODE=public;; *) MODE=local;; esac
fi

PORT="${PORT:-3000}"
while lsof -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT+1)); done
export PORT
[ "$MODE" = "local" ] && export HOST=127.0.0.1 || export HOST=0.0.0.0

cleanup() { kill $SERVER_PID $TUNNEL_PID 2>/dev/null; }
trap cleanup EXIT INT TERM

node server.js &
SERVER_PID=$!
sleep 1.5

case "$MODE" in
  wifi)
    IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}')
    echo ""; echo "  Share this on the same Wi-Fi:  http://$IP:$PORT"; echo ""
    open "http://localhost:$PORT" 2>/dev/null ;;
  public)
    echo ""; echo "  Starting a public link (keep this window open)..."
    if command -v cloudflared >/dev/null; then
      cloudflared tunnel --url "http://localhost:$PORT" 2>&1 | grep --line-buffered -E "trycloudflare.com|ERR" &
    else
      echo "  (cloudflared not found, using localtunnel. For a smoother link:  brew install cloudflared)"
      npx -y localtunnel --port "$PORT" &
    fi
    TUNNEL_PID=$!
    open "http://localhost:$PORT" 2>/dev/null ;;
  *) open "http://localhost:$PORT" 2>/dev/null ;;
esac

wait $SERVER_PID
