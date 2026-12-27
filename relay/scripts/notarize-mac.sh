#!/bin/sh
# Apple looks at the packed app, so that other people's Macs open it without a warning. Needs a paid Apple Developer account; nothing secret is kept here.
#   once: xcrun notarytool store-credentials mcp-relay --apple-id … --team-id …
#   MAC_SIGN_ID="Developer ID Application: NAME (TEAMID)" node scripts/pack-mac.mjs && scripts/notarize-mac.sh "build/mac-arm64/MCP Relay.app"
set -e
APP=$1; [ -d "$APP" ] || { echo "usage: $0 path/to/the.app"; exit 2; }
ZIP="${APP%.app}-to-apple.zip"
ditto -c -k --keepParent "$APP" "$ZIP"
xcrun notarytool submit "$ZIP" --keychain-profile "${MAC_NOTARY_PROFILE:-mcp-relay}" --wait
rm -f "$ZIP"; xcrun stapler staple "$APP"; spctl --assess --type execute --verbose "$APP"
ditto -c -k --keepParent "$APP" "${APP%.app}.zip"; echo "ready: ${APP%.app}.zip"
