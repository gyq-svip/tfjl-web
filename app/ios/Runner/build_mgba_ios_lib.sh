#!/bin/sh
# 在 Android Gradle 构建阶段（macOS runner，资源充裕）预编译 iOS mGBA 静态库，
# 并自动提交回 GitHub 仓库 app/ios/Runner/libmgba_libretro.a，供 iOS 构建直接链接。
set -e
SHA="0756cfb071bf1031b60777cfa02efa360a015c32"
BASE="${SRCROOT:-$PROJECT_DIR}/Runner"
if [ ! -f "$BASE/tfjl_gba_bridge.c" ]; then
  BASE="$(cd "$(dirname "$0")" && pwd)"
fi
LIB="$BASE/libmgba_libretro.a"
ROOT="${TMPDIR:-/tmp}/tfjl_mgba_ios"
SRC="$ROOT/mgba-$SHA"
BLD="$ROOT/cmake_ios"
LOG="$ROOT/prebuild.log"
mkdir -p "$ROOT"
: > "$LOG"

if [ -f "$LIB" ] && [ "$(wc -c < "$LIB")" -gt 1000000 ]; then
  echo "[TFJL-IOSLIB] already exists: $LIB ($(wc -c < "$LIB") bytes)"
  exit 0
fi

exec 3>&1
exec > "$LOG" 2>&1
trap 'RC=$?; cat "$LOG" >&3 2>/dev/null || true; exit $RC' EXIT
echo "[TFJL-IOSLIB] START $(date -u) BASE=$BASE"
SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
echo "[TFJL-IOSLIB] SDK=$SDK"

if [ ! -f "$SRC/CMakeLists.txt" ]; then
  curl -fL --retry 2 --max-time 240 -o "$ROOT/mgba.zip" "https://codeload.github.com/libretro/mgba/zip/$SHA"
  unzip -qo "$ROOT/mgba.zip" -d "$ROOT"
  SRC="$(find "$ROOT" -maxdepth 1 -type d -name 'mgba-*' | head -n 1)"
  cp "$BASE/tfjl_gba_bridge.c" "$SRC/src/platform/libretro/"
  sed -i '' 's/if(NOT CMAKE_SYSTEM_VERSION VERSION_LESS "10.0")/if(NOT CMAKE_SYSTEM_VERSION VERSION_LESS "10.0" AND NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")/' "$SRC/CMakeLists.txt"
fi

cmake -S "$SRC" -B "$BLD" \
  -DCMAKE_SYSTEM_NAME=iOS \
  -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY \
  -DCMAKE_OSX_SYSROOT="$SDK" \
  -DCMAKE_OSX_ARCHITECTURES="arm64" \
  -DCMAKE_OSX_DEPLOYMENT_TARGET="12.0" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
  -DLIBRETRO_STATIC=ON \
  -DBUILD_LTO=OFF \
  -DSKIP_GIT=ON \
  -DHAVE_POPCOUNT32=0 \
  -DBUILD_LIBRETRO=ON -DBUILD_QT=OFF -DBUILD_SDL=OFF -DBUILD_SHARED=OFF \
  -DUSE_ZLIB=OFF -DUSE_PNG=OFF -DUSE_FFMPEG=OFF -DUSE_SQLITE3=OFF -DUSE_LIBZIP=OFF \
  -DUSE_ELF=OFF -DUSE_LUA=OFF -DUSE_JSON_C=OFF -DUSE_FREETYPE=OFF -DUSE_MINIZIP=OFF \
  -DUSE_LZMA=OFF -DUSE_DISCORD_RPC=OFF -DENABLE_SCRIPTING=OFF -DENABLE_DEBUGGERS=OFF -DENABLE_GDB_STUB=OFF
cmake --build "$BLD" --target mgba_libretro -j4
cp "$BLD/mgba_libretro.a" "$LIB"
echo "[TFJL-IOSLIB] BUILT: $LIB ($(wc -c < "$LIB") bytes) $(date -u)"

# 提交回 GitHub 仓库（使用 checkout 注入的 GITHUB_TOKEN）
REPO_ROOT="$(cd "$BASE/../../.." && pwd)"
(cd "$REPO_ROOT" && python3 - "$LIB" <<'PY'
import base64, json, sys, subprocess, urllib.request
p = sys.argv[1]
hdr = subprocess.check_output(['git', 'config', '--get', 'http.https://github.com/.extraheader'], text=True).strip()
k, v = hdr.split(':', 1)
h = {k.strip(): v.strip(), 'Accept': 'application/vnd.github+json', 'User-Agent': 'tfjl-ci'}
url = 'https://api.github.com/repos/gyq-svip/tfjl-web/contents/app/ios/Runner/libmgba_libretro.a'
sha = None
try:
    d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=20))
    sha = d.get('sha')
except Exception:
    pass
body = {'message': 'ci(ios): prebuilt libmgba_libretro.a for iOS', 'content': base64.b64encode(open(p, 'rb').read()).decode(), 'branch': 'main'}
if sha:
    body['sha'] = sha
req = urllib.request.Request(url, headers=h, data=json.dumps(body).encode(), method='PUT')
r = urllib.request.urlopen(req, timeout=180)
print('[TFJL-IOSLIB] committed to GitHub:', r.status)
PY
) || echo "[TFJL-IOSLIB] commit to GitHub failed (build continues)"
echo "[TFJL-IOSLIB] DONE $(date -u)"
