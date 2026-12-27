#!/bin/sh
# Apple looks at the packed app, so that other people's Macs open it without a warning. Needs a paid Apple Developer account; nothing secret is kept here.
#   once: xcrun notarytool store-credentials mcp-relay --apple-id … --team-id …
#   MAC_SIGN_ID="Developer ID Application: NAME (TEAMID)" node scripts/pack.mjs && scripts/notarize-mac.sh "build/mac-arm64/MCP Relay.app"
# The zip that pack.mjs made is made again with Apple's answer in it: that one is for giving away.
set -e
APP=$1; [ -d "$APP" ] || { echo "usage: $0 path/to/the.app"; exit 2; }
ZIP=$(ls "$(dirname "$APP")"/*-mac-*.zip); [ -f "$ZIP" ] || { echo "no zip of pack.mjs beside it"; exit 1; }
xcrun notarytool submit "$ZIP" --keychain-profile "${MAC_NOTARY_PROFILE:-mcp-relay}" --wait
xcrun stapler staple "$APP"; spctl --assess --type execute --verbose "$APP"
rm -f "$ZIP"; ditto -c -k --keepParent "$APP" "$ZIP"
(cd "$(dirname "$ZIP")" && shasum -a 256 "$(basename "$ZIP")" > "$(basename "$ZIP").sha256"); echo "ready: $ZIP"
