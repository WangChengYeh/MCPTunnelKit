#!/usr/bin/env bash
# The same Go library as an Android .aar. Needs the Android SDK with an NDK (ANDROID_HOME). Not tried in this repository's CI.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?set ANDROID_HOME to the Android SDK}"
export GOBIN="$PWD/build/tools"; export PATH="$GOBIN:$PATH"
mkdir -p "$GOBIN" dist
version=$(go list -m -f '{{.Version}}' golang.org/x/mobile)
go install "golang.org/x/mobile/cmd/gomobile@$version" "golang.org/x/mobile/cmd/gobind@$version"
gomobile bind -target=android/arm64 -androidapi 26 -javapkg io.mcptunnelkit -o dist/mcptunnelkit.aar ./mobile
