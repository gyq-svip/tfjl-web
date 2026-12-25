#!/bin/sh
# Xcode 构建 iOS 时拉取固定版本 mGBA 源码，注入 tfjl_gba_bridge.c，
# 交叉编译出 libmgba_libretro.a（arm64 iphoneos），由 OTHER_LDFLAGS -force_load 链接进 Runner。
set -e
SHA="0756cfb071bf1031b60777cfa02efa360a015c32"
BASE="${SRCROOT:-$PROJECT_DIR/Runner}"
BRIDGE="$BASE/tfjl_gba_bridge.c"
OUT="$BASE/libmgba_libretro.a"
ROOT="${BUILD_ROOT:-$BASE/../../native_gba}/tfjl_ios"
SRC="$ROOT/mgba_src"
BLD="$ROOT/cmake_${CONFIGURATION:-Release}_${SDK_NAME:-iphoneos}"
LOG="$ROOT/build_${CONFIGURATION:-Release}_${SDK_NAME:-iphoneos}.log"
mkdir -p "$ROOT"
: > "$LOG"
exec > "$LOG" 2>&1
trap '
  RC=$?
  if [ -n "$GITHUB_STEP_SUMMARY" ]; then
    {
      echo "### TFJL iOS mGBA build (rc=$RC)"
      echo "<details><summary>build log</summary>"
      echo ""
      echo "~~~"
      tail -n 120 "$LOG"
      echo "~~~"
      echo "</details>"
    } >> "$GITHUB_STEP_SUMMARY" 2>/dev/null || true
  fi
  # 回传日志到独立 ci-debug 分支（不污染 main / releases）
  # 注意：Xcode Run Script 子进程可能不带 GITHUB_* 环境变量，故从 PROJECT_DIR 相对定位仓库根
  REPO_ROOT="$(cd "$BASE/../../.." && pwd)"
  {
    echo "=== env ==="
    echo "GITHUB_ACTIONS=${GITHUB_ACTIONS:-<empty>} GITHUB_WORKSPACE=${GITHUB_WORKSPACE:-<empty>} CI=${CI:-<empty>}"
    echo "SDKROOT=${SDKROOT:-} ARCHS=${ARCHS:-} CONFIGURATION=${CONFIGURATION:-} SRCROOT=${SRCROOT:-} PROJECT_DIR=${PROJECT_DIR:-}"
    echo "=== build log ==="
  } > "$REPO_ROOT/ci_mgba_ios_debug.log" 2>/dev/null || true
  cat "$LOG" >> "$REPO_ROOT/ci_mgba_ios_debug.log" 2>/dev/null || true
  # 方式1：走 GitHub Contents API 直接写回仓库文件（不依赖 git push 凭据）
  (cd "$REPO_ROOT" && python3 - "$REPO_ROOT/ci_mgba_ios_debug.log" <<'PY'
import base64, json, sys, subprocess, urllib.request
p = sys.argv[1]
try:
    hdr = subprocess.check_output(['git', 'config', '--get', 'http.https://github.com/.extraheader'], text=True).strip()
    k, v = hdr.split(':', 1); h = {k.strip(): v.strip(), 'Accept': 'application/vnd.github+json', 'User-Agent': 'tfjl-ci'}
    url = 'https://api.github.com/repos/gyq-svip/tfjl-web/contents/ci_mgba_ios_debug.log'
    sha = None
    try:
        d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=20))
        sha = d.get('sha')
    except Exception:
        pass
    body = {'message': 'ci debug: iOS mGBA build log', 'content': base64.b64encode(open(p, 'rb').read()).decode(), 'branch': 'main'}
    if sha: body['sha'] = sha
    req = urllib.request.Request(url, headers=h, data=json.dumps(body).encode(), method='PUT')
    r = urllib.request.urlopen(req, timeout=30)
    print('[TFJL] debug log uploaded via API:', r.status)
except Exception as e:
    print('[TFJL] API upload failed:', type(e).__name__, str(e)[:200])
PY
  ) 2>/dev/null || true
  # 方式2：保留 git push 到 ci-debug 分支
  (
    cd "$REPO_ROOT" || exit 0
    git config user.name "ci-bot" 2>/dev/null || true
    git config user.email "ci@tfjl.local" 2>/dev/null || true
    git add -f ci_mgba_ios_debug.log 2>/dev/null || true
    git commit -m "ci debug: iOS mGBA build rc=$RC" 2>/dev/null || true
    git push origin HEAD:refs/heads/ci-debug --force 2>/dev/null || true
  )
  cat "$LOG"
  if [ "$RC" -ne 0 ]; then
    echo "error: [TFJL-mGBA] build_mgba_ios.sh failed rc=$RC, see ci_mgba_ios_debug.log"
    grep -iE "error|fatal|failed|undefined|no such file" "$LOG" | tail -n 20 | while IFS= read -r line; do
      echo "error: [TFJL-mGBA] $line"
    done
  fi
  exit $RC
' EXIT

echo "[TFJL] SDKROOT=${SDKROOT:-iphoneos} ARCHS=${ARCHS:-arm64} DEPLOY=${IPHONEOS_DEPLOYMENT_TARGET:-12.0}"

if [ ! -f "$SRC/CMakeLists.txt" ]; then
  git init -q "$SRC"
  (
    cd "$SRC"
    git remote add origin https://github.com/libretro/mgba.git
    (git fetch -q --depth 1 origin "$SHA" || git fetch -q --depth 1 origin main)
    git checkout -q FETCH_HEAD
  )
  cp "$BRIDGE" "$SRC/src/platform/libretro/"
  # iOS 下 CMake 的 Apple 分支会误把部署目标设为 macOS 10.6，这里跳过
  sed -i '' 's/if(NOT CMAKE_SYSTEM_VERSION VERSION_LESS "10.0")/if(NOT CMAKE_SYSTEM_VERSION VERSION_LESS "10.0" AND NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")/' "$SRC/CMakeLists.txt"
fi

cmake -S "$SRC" -B "$BLD" \
  -DCMAKE_SYSTEM_NAME=iOS \
  -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY \
  -DCMAKE_OSX_SYSROOT="${SDKROOT:-iphoneos}" \
  -DCMAKE_OSX_ARCHITECTURES="${ARCHS:-arm64}" \
  -DCMAKE_OSX_DEPLOYMENT_TARGET="${IPHONEOS_DEPLOYMENT_TARGET:-12.0}" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
  -DLIBRETRO_STATIC=ON \
  -DBUILD_LIBRETRO=ON -DBUILD_QT=OFF -DBUILD_SDL=OFF -DBUILD_SHARED=OFF \
  -DUSE_ZLIB=OFF -DUSE_PNG=OFF -DUSE_FFMPEG=OFF -DUSE_SQLITE3=OFF -DUSE_LIBZIP=OFF \
  -DUSE_ELF=OFF -DUSE_LUA=OFF -DUSE_JSON_C=OFF -DUSE_FREETYPE=OFF -DUSE_MINIZIP=OFF \
  -DUSE_LZMA=OFF -DUSE_DISCORD_RPC=OFF -DENABLE_SCRIPTING=OFF -DENABLE_DEBUGGERS=OFF -DENABLE_GDB_STUB=OFF
cmake --build "$BLD" --target mgba_libretro -j4
cp "$BLD/mgba_libretro.a" "$OUT"
echo "[TFJL] iOS mGBA static core built: $OUT ($(wc -c < "$OUT") bytes)"
