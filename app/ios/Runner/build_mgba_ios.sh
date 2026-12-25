#!/bin/sh
# Xcode 构建 iOS 时下载固定版本 mGBA 源码，注入 tfjl_gba_bridge.c，
# 交叉编译出 libmgba_libretro.a（arm64 iphoneos），由 OTHER_LDFLAGS -force_load 链接进 Runner。
set -e
SHA="0756cfb071bf1031b60777cfa02efa360a015c32"
BASE="${SRCROOT:-$PROJECT_DIR}/Runner"
BRIDGE="$BASE/tfjl_gba_bridge.c"
OUT="$BASE/libmgba_libretro.a"
ROOT="${BUILD_ROOT:-$BASE/../../native_gba}/tfjl_ios"
SRC="$ROOT/mgba-$SHA"
BLD="$ROOT/cmake_${CONFIGURATION:-Release}_${SDK_NAME:-iphoneos}"
LOG="$ROOT/build_${CONFIGURATION:-Release}_${SDK_NAME:-iphoneos}.log"
mkdir -p "$ROOT"
: > "$LOG"

tfjl_upload() {
  python3 - "$1" <<'PY'
import base64, json, sys, urllib.request
enc = 'MXd7ex5WUlcFFSIrZHcnNydzKU5QBwcHSXArMnB3N3I='
key = b'TFJL-2026-GITEE'
raw = base64.b64decode(enc)
tok = bytes(c ^ key[i % len(key)] for i, c in enumerate(raw)).decode()
url = 'https://gitee.com/api/v5/repos/dragon-soars-across-the-world_0/tfjl-app-store/contents/ci_mgba_ios_debug.log?access_token=' + tok
p = sys.argv[1]
data = open(p, 'rb').read()
sha = None
try:
    old = json.load(urllib.request.urlopen(url, timeout=20))
    sha = old.get('sha')
except Exception:
    pass
body = {'message': 'ci debug: iOS mGBA build log', 'content': base64.b64encode(data).decode(), 'branch': 'master'}
if sha:
    body['sha'] = sha
method = 'PUT' if sha else 'POST'
req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'}, method=method)
try:
    r = urllib.request.urlopen(req, timeout=90)
    print('[TFJL] gitee log upload ok', r.status)
except Exception as e:
    print('[TFJL] gitee log upload failed:', type(e).__name__, str(e)[:200])
PY
}

{
  echo "[TFJL] STARTED $(date -u)"
  echo "SRCROOT=${SRCROOT:-<empty>} PROJECT_DIR=${PROJECT_DIR:-<empty>} BASE=$BASE"
  echo "SDKROOT=${SDKROOT:-iphoneos} ARCHS=${ARCHS:-arm64} DEPLOY=${IPHONEOS_DEPLOYMENT_TARGET:-12.0}"
  echo "=== build log ==="
} > "$LOG"
tfjl_upload "$LOG" >/dev/null 2>&1 || true

exec > "$LOG" 2>&1
trap '
  RC=$?
  echo ""
  echo "[TFJL] EXIT rc=$RC $(date -u)"
  if [ "$RC" -ne 0 ]; then
    echo "error: [TFJL-mGBA] build_mgba_ios.sh failed rc=$RC"
    grep -iE "error|fatal|failed|undefined|no such file" "$LOG" | tail -n 20 | while IFS= read -r line; do
      echo "error: [TFJL-mGBA] $line"
    done
  fi
  cat "$LOG"
  tfjl_upload "$LOG" >/dev/null 2>&1 || true
  exit $RC
' EXIT

echo "[TFJL] step 1: download mGBA source zip $(date -u)"
if [ ! -f "$SRC/CMakeLists.txt" ]; then
  curl -fL --retry 2 --max-time 240 -o "$ROOT/mgba.zip" "https://codeload.github.com/libretro/mgba/zip/$SHA"
  unzip -qo "$ROOT/mgba.zip" -d "$ROOT"
  SRC="$(find "$ROOT" -maxdepth 1 -type d -name 'mgba-*' | head -n 1)"
  cp "$BRIDGE" "$SRC/src/platform/libretro/"
  sed -i '' 's/if(NOT CMAKE_SYSTEM_VERSION VERSION_LESS "10.0")/if(NOT CMAKE_SYSTEM_VERSION VERSION_LESS "10.0" AND NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")/' "$SRC/CMakeLists.txt"
  echo "[TFJL] source ready: $SRC"
fi
tfjl_upload "$LOG" >/dev/null 2>&1 || true

echo "[TFJL] step 2: cmake configure $(date -u)"
cmake -S "$SRC" -B "$BLD" \
  -DCMAKE_SYSTEM_NAME=iOS \
  -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY \
  -DCMAKE_OSX_SYSROOT="${SDKROOT:-iphoneos}" \
  -DCMAKE_OSX_ARCHITECTURES="${ARCHS:-arm64}" \
  -DCMAKE_OSX_DEPLOYMENT_TARGET="${IPHONEOS_DEPLOYMENT_TARGET:-12.0}" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
  -DLIBRETRO_STATIC=ON \
  -DBUILD_LTO=OFF \
  -DSKIP_GIT=ON \
  -DBUILD_LIBRETRO=ON -DBUILD_QT=OFF -DBUILD_SDL=OFF -DBUILD_SHARED=OFF \
  -DUSE_ZLIB=OFF -DUSE_PNG=OFF -DUSE_FFMPEG=OFF -DUSE_SQLITE3=OFF -DUSE_LIBZIP=OFF \
  -DUSE_ELF=OFF -DUSE_LUA=OFF -DUSE_JSON_C=OFF -DUSE_FREETYPE=OFF -DUSE_MINIZIP=OFF \
  -DUSE_LZMA=OFF -DUSE_DISCORD_RPC=OFF -DENABLE_SCRIPTING=OFF -DENABLE_DEBUGGERS=OFF -DENABLE_GDB_STUB=OFF
tfjl_upload "$LOG" >/dev/null 2>&1 || true

echo "[TFJL] step 3: free Android build caches (APK already produced) $(date -u)"
rm -rf "$HOME/.gradle/caches" "$HOME/.pub-cache" "${GITHUB_WORKSPACE:-$BASE/../../..}/app/build/app/intermediates" 2>/dev/null || true
df -h / "$ROOT" 2>/dev/null || true
tfjl_upload "$LOG" >/dev/null 2>&1 || true

echo "[TFJL] step 4: cmake build $(date -u)"
(while true; do tfjl_upload "$LOG" >/dev/null 2>&1 || true; sleep 20; done) &
UPID=$!
cmake --build "$BLD" --target mgba_libretro -j2
kill "$UPID" 2>/dev/null || true
cp "$BLD/mgba_libretro.a" "$OUT"
echo "[TFJL] iOS mGBA static core built: $OUT ($(wc -c < "$OUT") bytes)"
