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
  python3 - "$1" "$SRCROOT/../../gist-enc.txt" "6cfc2b5587bcc9b87954062770ae338d" "ci_mgba_ios_build.log" <<'PY'
import base64, json, sys, urllib.request
p, encfile, gid, fname = sys.argv[1:5]
try:
    raw = base64.b64decode(open(encfile, encoding='utf-8').read().strip())
    k = b'TFJL-2026-GIST'
    tok = bytes(c ^ k[i % len(k)] for i, c in enumerate(raw)).decode()
    body = json.dumps({'files': {fname: {'content': open(p, 'rb').read().decode('utf-8', 'replace')}}}).encode()
    req = urllib.request.Request('https://api.github.com/gists/' + gid, data=body,
        headers={'Authorization': 'token ' + tok, 'Content-Type': 'application/json'}, method='PATCH')
    urllib.request.urlopen(req, timeout=25).read()
except Exception as e:
    print('[TFJL] gist log upload failed:', type(e).__name__, str(e)[:200])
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
  # 禁止 cat "$LOG"：exec 已把 stdout 重定向到 $LOG，cat 自身输出会写回同一文件造成无限自复制卡死
  tfjl_upload "$LOG" >/dev/null 2>&1 || true
  exit $RC
' EXIT

# 后台观察器：Flutter 吞掉 xcodebuild 输出，卡住时把进程树/磁盘状态回传到私密 Gist 取证据
GIST_ID="6cfc2b5587bcc9b87954062770ae338d"
GIST_FILE="$SRCROOT/../../gist-enc.txt"
tfjl_watch_gist() {
  python3 - "$1" "$GIST_FILE" "$GIST_ID" <<'PY'
import base64, json, sys, urllib.request
p, encfile, gid = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    raw = base64.b64decode(open(encfile, encoding='utf-8').read().strip())
    k = b'TFJL-2026-GIST'
    tok = bytes(c ^ k[i % len(k)] for i, c in enumerate(raw)).decode()
    body = json.dumps({'files': {'ci_ios_watch.log': {'content': open(p, 'rb').read().decode('utf-8', 'replace')}}}).encode()
    req = urllib.request.Request('https://api.github.com/gists/' + gid, data=body,
        headers={'Authorization': 'token ' + tok, 'Content-Type': 'application/json'}, method='PATCH')
    urllib.request.urlopen(req, timeout=20).read()
except Exception as e:
    pass
PY
}

start_watch() {
  (
    WLOG="$ROOT/ios_watch.log"
    for i in $(seq 1 100); do
      sleep 15
      {
        echo "=== WATCH $i $(date -u) ==="
        ps -axo pid,ppid,etime,stat,pcpu,pmem,command 2>/dev/null | grep -iE "xcodebuild|SWBBuildService|clang|ld64|/usr/bin/ld |flutter|Runner" | grep -v grep | head -30
        echo "--- df ---"
        df -h /Users/runner /private/tmp 2>/dev/null
      } > "$WLOG"
      python3 - "$BASE/libfbneo_pgm_libretro.a" "$BUILD_ROOT/.." "$WLOG" "$GIST_FILE" "$GIST_ID" <<'PY'
import subprocess, sys, os, glob
pgm, root, wlog, encfile, gid = sys.argv[1:6]
def strong(path):
    try:
        out = subprocess.check_output(['nm', '-g', '--defined-only', path],
            stderr=subprocess.DEVNULL, text=True)
        return {l.split()[-1] for l in out.splitlines()
                if len(l.split()) >= 3 and l.split()[-2] in ('T', 'D', 'B', 'R')}
    except Exception:
        return set()
a = strong(pgm)
if len(a) < 100:
    sys.exit(0)
hits = {}
for pat in ('**/*.o', '**/*.a'):
    for q in glob.glob(os.path.join(root, pat), recursive=True):
        if os.path.abspath(q) == os.path.abspath(pgm):
            continue
        b = strong(q)
        for sym in a & b:
            hits.setdefault(sym, []).append(os.path.basename(q))
if hits:
    lines = ['--- PGM symbol collision candidates ---']
    for sym, src in sorted(hits.items()):
        lines.append(sym + ' <- ' + ','.join(src[:3]))
    with open(wlog, 'a', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    try:
        import base64, json, urllib.request
        raw = base64.b64decode(open(encfile, encoding='utf-8').read().strip())
        k = b'TFJL-2026-GIST'
        tok = bytes(c ^ k[i % len(k)] for i, c in enumerate(raw)).decode()
        body = json.dumps({'files': {'ci_ios_dup.log': {'content': '\n'.join(lines)}}}).encode()
        req = urllib.request.Request('https://api.github.com/gists/' + gid, data=body,
            headers={'Authorization': 'token ' + tok, 'Content-Type': 'application/json'}, method='PATCH')
        urllib.request.urlopen(req, timeout=20).read()
    except Exception:
        pass
PY
      XLOG=$(find "$BUILD_ROOT/../.." -name '*.xcactivitylog' 2>/dev/null | head -1)
      if [ -n "$XLOG" ]; then
        python3 - "$XLOG" "$WLOG" <<'PY'
import gzip, re, sys
try:
    d = open(sys.argv[1], 'rb').read()
    if d[:2] == b'\x1f\x8b':
        d = gzip.decompress(d)
    t = d.decode('utf-8', 'ignore')
    hits = [m.group(0) for m in re.finditer(r'duplicate symbol.{0,400}', t, re.I)]
    if hits:
        with open(sys.argv[2], 'a', encoding='utf-8') as f:
            f.write('\n--- duplicate symbol detail ---\n')
            for h in hits[-5:]:
                f.write(h + '\n')
        with open(sys.argv[2] + '.dup', 'w', encoding='utf-8') as f:
            f.write('\n'.join(hits[-5:]))
except Exception as e:
    pass
PY
        if [ -f "$WLOG.dup" ]; then
          python3 - "$WLOG.dup" "$GIST_FILE" "$GIST_ID" <<'PY'
import base64, json, sys, urllib.request
try:
    raw = base64.b64decode(open(sys.argv[2], encoding='utf-8').read().strip())
    k = b'TFJL-2026-GIST'
    tok = bytes(c ^ k[i % len(k)] for i, c in enumerate(raw)).decode()
    body = json.dumps({'files': {'ci_ios_dup.log': {'content': open(sys.argv[1], encoding='utf-8').read()}}}).encode()
    req = urllib.request.Request('https://api.github.com/gists/' + sys.argv[3], data=body,
        headers={'Authorization': 'token ' + tok, 'Content-Type': 'application/json'}, method='PATCH')
    urllib.request.urlopen(req, timeout=20).read()
except Exception:
    pass
PY
        fi
      fi
      tfjl_watch_gist "$WLOG"
    done
  ) >/dev/null 2>&1 &
}

echo "[TFJL] using prebuilt static core: $OUT"
if [ -f "$OUT" ] && [ "$(wc -c < "$OUT")" -gt 1000000 ]; then
  echo "[TFJL] OK: $OUT ($(wc -c < "$OUT") bytes)"
  start_watch
  tfjl_upload "$LOG" >/dev/null 2>&1 || true
  exit 0
fi
echo "error: [TFJL-mGBA] prebuilt libmgba_libretro.a not found"
tfjl_upload "$LOG" >/dev/null 2>&1 || true
exit 1
