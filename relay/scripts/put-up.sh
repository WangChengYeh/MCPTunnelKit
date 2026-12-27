#!/bin/bash
# Puts the hosted relay on Cloudflare and checks it from outside. It makes an address public: only after the account's owner said yes to that.
#   scripts/put-up.sh products/yoga-3d-city.json closed     only an app that brings the invitation gets a key
#   scripts/put-up.sh products/yoga-3d-city.json open       any copy of the app does
# The invitation is made here once and stays in this computer's own file; nothing of it is printed.
set -euo pipefail
cd "$(dirname "$0")/.."
product=${1:?products/….json}; how=${2:?closed or open}; [[ $how == closed || $how == open ]] || { echo "closed or open"; exit 2; }
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
name=$(node -p "require('./$product').cloud"); config=build/cloudflare/wrangler.json; invitation=${INVITATION:-$HOME/.config/mcp-relay/$name.invite}
npx wrangler whoami 2>&1 | grep -qi "not authenticated" && { echo "First: npx wrangler login --device --scopes account:read user:read workers_scripts:write"; exit 1; }
node scripts/cloud-config.mjs "$product" --enrol "$how" >/dev/null
said=$(npx wrangler deploy -c "$config" </dev/null 2>&1) || { echo "$said"; exit 1; }
at=$(grep -oE 'https://[a-z0-9.-]+\.workers\.dev' <<<"$said" | head -1); [[ -n $at ]] || { echo "$said"; echo "No address"; exit 1; }
if [[ $how == closed ]]; then
  if [[ ! -s $invitation ]]; then mkdir -p "$(dirname "$invitation")"; (umask 077; openssl rand -hex 24 >"$invitation"); fi
  tr -d "\n" <"$invitation" | npx wrangler secret put INVITE -c "$config" >/dev/null
fi
echo "It is up, $how: $at"
for _ in $(seq 30); do curl -fsS -o /dev/null --max-time 5 "$at/healthz" 2>/dev/null && break; sleep 4; done # a new name takes a while to be known
sleep 5
if [[ $how == closed ]]; then INVITE=$(cat "$invitation") node scripts/check-live.mjs "$at"; else node scripts/check-live.mjs "$at"; fi
