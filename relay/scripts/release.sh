#!/bin/sh
# Publishes the personal relay for Windows and Linux: packs it from main, makes the release on GitHub, downloads it again and compares. For everybody to
# see, so only on the owner's word. Needs Node 24 and `gh` signed in as somebody who may make releases. The Mac's two zips are added by hand (docs/RELEASE.md).
#   relay/scripts/release.sh          says what it would do
#   relay/scripts/release.sh publish
# A version ending in .0 (0.4.0, 0.5.0) is a stable one: a full release, made Latest, which the app's releases/latest link points at.
# Any other (0.4.1, 0.4.2) is an update that may come any time: a pre-release, never Latest.
set -eu
MODE=${1:-}
cd "$(dirname "$0")/.."; REPO=WangChengYeh/MCPTunnelKit; V=$(node -p 'require("./package.json").version'); TAG=relay-v$V; NOTES=$PWD/../docs/releases/relay-$V.md
git fetch -q origin main; COMMIT=$(git rev-parse HEAD)
[ -z "$(git status --porcelain)" ] && [ "$COMMIT" = "$(git rev-parse origin/main)" ] || { echo "only from a clean main"; exit 1; }
[ -f "$NOTES" ] || { echo "no $NOTES"; exit 1; }
case $V in *.0) KIND="--latest";; *) KIND="--prerelease --latest=false";; esac
gh release view "$TAG" -R $REPO >/dev/null 2>&1 && { echo "$TAG is there already"; exit 1; }
npm ci --ignore-scripts --no-audit --no-fund >/dev/null; npm rebuild bun >/dev/null
P=products/yoga-3d-city.json; node scripts/pack.mjs --product $P --os windows; for A in x64 arm64; do node scripts/pack.mjs --product $P --os linux --arch $A; done
set -- build/windows-x64/*.exe build/linux-x64/*.tar.gz build/linux-arm64/*.tar.gz; for F in "$@"; do set -- "$@" "$F.sha256"; done
echo "$TAG at $COMMIT ($KIND):"; ls -l "$@"
[ "$MODE" = publish ] || exit 0
gh release create "$TAG" -R $REPO $KIND --target "$COMMIT" --title "個人中轉站 $V / Personal relay $V" --notes-file "$NOTES" "$@"
W=$(mktemp -d); gh release download "$TAG" -R $REPO -D "$W"; (cd "$W" && for S in *.sha256; do shasum -a 256 -c "$S"; done); rm -rf "$W"
echo "https://github.com/$REPO/releases/tag/$TAG"
