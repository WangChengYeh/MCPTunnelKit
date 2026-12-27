#!/bin/sh
# Makes self/windows/ngrok.node.gz: ngrok's own library for Windows, from ngrok's own source, so that it needs nothing that a fresh Windows lacks.
# (The one in ngrok's package needs VCRUNTIME140.dll, which only comes with other programs; without it the relay would not open at all.)
#   Debian or Ubuntu: apt-get install gcc-mingw-w64-x86-64 nasm cmake; rustup target add x86_64-pc-windows-gnu
# Again only when @ngrok/ngrok in package.json changes: then VERSION and COMMIT here too.
set -eu
VERSION=1.8.1 COMMIT=bc6c441b3d626fa20c87694015da4b4ee0aed7e4 T=x86_64-pc-windows-gnu
OUT=$(cd "$(dirname "$0")/../self/windows" && pwd)/ngrok.node.gz; W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
grep -q "\"@ngrok/ngrok\": \"$VERSION\"" "$(dirname "$0")/../package.json" || { echo "package.json has another version than $VERSION"; exit 1; }
git clone -q --depth 1 -b "v$VERSION" https://github.com/ngrok/ngrok-javascript "$W/src"
[ "$(git -C "$W/src" rev-parse HEAD)" = "$COMMIT" ] || { echo "v$VERSION is not $COMMIT"; exit 1; }
printf 'LIBRARY node.exe\nEXPORTS\n' > "$W/none.def"; x86_64-w64-mingw32-dlltool -d "$W/none.def" -l "$W/libnode.dll" # asked for by the build, not used: Node's part is found as it runs
(cd "$W/src" && LIBNODE_PATH=$W AWS_LC_SYS_PREBUILT_NASM=1 cargo build --release --locked --target $T)
x86_64-w64-mingw32-strip "$W/src/target/$T/release/ngrok_javascript.dll"
if x86_64-w64-mingw32-objdump -p "$W/src/target/$T/release/ngrok_javascript.dll" | grep -iE 'DLL Name: (vcruntime|libgcc|libwinpthread|libstdc)'; then echo "it needs a file that Windows does not have"; exit 1; fi
gzip -9nc "$W/src/target/$T/release/ngrok_javascript.dll" > "$OUT"; ls -l "$OUT"
