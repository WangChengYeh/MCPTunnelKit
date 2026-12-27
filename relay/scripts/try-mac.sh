#!/bin/sh
# Tries the packed app on a real Mac as a person would: opened, there at login, opened again, taken away. Leaves nothing behind.
#   scripts/try-mac.sh "build/mac-arm64/MCP Relay.app"
set -eu
APP=$1; TITLE=$(basename "$APP" .app); ID=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$APP/Contents/Info.plist")
FOLDER="$HOME/Library/Application Support/$TITLE"; PLACE="$HOME/Applications/$TITLE.app"; AGENT="$HOME/Library/LaunchAgents/$ID.plist"; SERVICE="gui/$(id -u)/$ID"
die() { echo "FAILED: $1"; launchctl print "$SERVICE" 2>/dev/null | head -40; exit 1; }
[ ! -e "$PLACE" ] && [ ! -e "$FOLDER" ] || die "it is on this Mac already: not touched"
field() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$FOLDER/page.json" "$1"; }
"$APP/Contents/MacOS/relay" || die "did not open"
[ -d "$PLACE" ] && [ -f "$AGENT" ] || die "not in its place"
URL=$(field url); PASS=${URL#*#}; AT=${URL%/#*}
curl -fsS -H "x-pass: $PASS" "$AT/state" | grep -q '"way":null' || die "no page"
PID=$(field pid); kill -9 "$PID"; for _ in $(seq 40); do sleep 1; NOW=$(field pid); [ "$NOW" != "$PID" ] && break; done
[ "$NOW" != "$PID" ] || die "not started again after it fell over"
"$PLACE/Contents/MacOS/relay" || die "did not open a second time"
[ "$(field pid)" = "$NOW" ] || die "a second copy was started"
URL=$(field url); PASS=${URL#*#}
curl -fsS -H "x-pass: $PASS" -d '{"do":"own","at":"https://made-up.app"}' "$AT/do" | grep -q 'https://made-up.app/mcp' || die "takes no address"
curl -fsS -H "x-pass: $PASS" -d '{"do":"remove"}' "$AT/do" >/dev/null || die "cannot be removed"
for _ in $(seq 20); do sleep 1; launchctl print "$SERVICE" >/dev/null 2>&1 || break; done
launchctl print "$SERVICE" >/dev/null 2>&1 && die "still runs"
for LEFT in "$PLACE" "$FOLDER" "$AGENT"; do [ ! -e "$LEFT" ] || die "left behind: $LEFT"; done
echo "ok: opened, started again by itself, opened twice, removed"
