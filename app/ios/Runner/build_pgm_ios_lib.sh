#!/bin/sh
# 在 Android Gradle 构建阶段（macOS runner）预编译 iOS FBNeo PGM 静态库，
# 并自动提交回 GitHub 仓库 app/ios/Runner/libfbneo_pgm_libretro.a，供 iOS 构建直接链接。
# 注意：不使用 exec 重定向 + trap cat 日志（曾导致自复制死循环），日志直接输出到 CI 控制台。
set -e
SHA="c80a9ca5fec60d8928012ed05bed22f62aafeb9f"
BASE="${SRCROOT:-$PROJECT_DIR}/Runner"
if [ ! -f "$BASE/pgm/tfjl_pgm_bridge.c" ]; then
  BASE="$(cd "$(dirname "$0")" && pwd)"
fi
LIB="$BASE/libfbneo_pgm_libretro.a"
ROOT="${TMPDIR:-/tmp}/tfjl_pgm_ios"
SRC="$ROOT/FBNeo-$SHA"
PATCH="$BASE/pgm"

if [ -f "$LIB" ] && [ "$(wc -c < "$LIB")" -gt 1000000 ] && nm -gU "$LIB" | grep -q '_pgm_retro_init' && nm -gU "$LIB" | grep -q '_rfopen'; then
  echo "[TFJL-IOSPGM] already exists (prefixed + libretro-common): $LIB ($(wc -c < "$LIB") bytes)"
  exit 0
fi

echo "[TFJL-IOSPGM] START $(date -u) BASE=$BASE"
SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
echo "[TFJL-IOSPGM] SDK=$SDK"
mkdir -p "$ROOT"

if [ ! -f "$SRC/src/burner/libretro/Makefile" ]; then
  curl -fL --retry 2 --max-time 300 -o "$ROOT/fbneo.zip" "https://codeload.github.com/libretro/FBNeo/zip/$SHA"
  unzip -qo "$ROOT/fbneo.zip" -d "$ROOT"
fi

cp "$PATCH/Makefile.pgm" "$SRC/src/burner/libretro/"
cp "$PATCH/driverlist.h" "$SRC/src/dep/generated/"
cp "$PATCH/tfjl_pgm_bridge.c" "$SRC/src/burner/libretro/"
cp "$PATCH/link.T" "$SRC/src/burner/libretro/"

# STATIC_LINKING=1 时 Makefile.common 会跳过 libretro-common，补回源文件
cat >> "$SRC/src/burner/libretro/Makefile.pgm" <<'EOSC'
SOURCES_C += $(LIBRETRO_COMM_DIR)/file/file_path.c \
	$(LIBRETRO_COMM_DIR)/file/file_path_io.c \
	$(LIBRETRO_COMM_DIR)/file/retro_dirent.c \
	$(LIBRETRO_COMM_DIR)/encodings/encoding_utf.c \
	$(LIBRETRO_COMM_DIR)/compat/compat_posix_string.c \
	$(LIBRETRO_COMM_DIR)/compat/compat_strcasestr.c \
	$(LIBRETRO_COMM_DIR)/compat/compat_strl.c \
	$(LIBRETRO_COMM_DIR)/compat/compat_strldup.c \
	$(LIBRETRO_COMM_DIR)/compat/fopen_utf8.c \
	$(LIBRETRO_COMM_DIR)/string/stdstring.c \
	$(LIBRETRO_COMM_DIR)/streams/file_stream.c \
	$(LIBRETRO_COMM_DIR)/streams/file_stream_transforms.c \
	$(LIBRETRO_COMM_DIR)/features/features_cpu.c \
	$(LIBRETRO_COMM_DIR)/file/config_file.c \
	$(LIBRETRO_COMM_DIR)/file/config_file_userdata.c \
	$(LIBRETRO_COMM_DIR)/lists/string_list.c \
	$(LIBRETRO_COMM_DIR)/memmap/memalign.c \
	$(LIBRETRO_COMM_DIR)/time/rtime.c \
	$(LIBRETRO_COMM_DIR)/vfs/vfs_implementation.c
EOSC

# 避免与 mGBA 静态库的 libretro 标准符号重复定义：给 PGM 侧 retro_* 加独立前缀
cat >> "$SRC/src/burner/libretro/Makefile.pgm" <<'EOF'
PGM_RETRO_PREFIX := -Dretro_api_version=pgm_retro_api_version -Dretro_cheat_reset=pgm_retro_cheat_reset -Dretro_cheat_set=pgm_retro_cheat_set -Dretro_deinit=pgm_retro_deinit -Dretro_get_memory_data=pgm_retro_get_memory_data -Dretro_get_memory_size=pgm_retro_get_memory_size -Dretro_get_region=pgm_retro_get_region -Dretro_get_system_av_info=pgm_retro_get_system_av_info -Dretro_get_system_info=pgm_retro_get_system_info -Dretro_init=pgm_retro_init -Dretro_load_game=pgm_retro_load_game -Dretro_load_game_special=pgm_retro_load_game_special -Dretro_reset=pgm_retro_reset -Dretro_run=pgm_retro_run -Dretro_serialize=pgm_retro_serialize -Dretro_serialize_size=pgm_retro_serialize_size -Dretro_set_audio_sample=pgm_retro_set_audio_sample -Dretro_set_audio_sample_batch=pgm_retro_set_audio_sample_batch -Dretro_set_controller_port_device=pgm_retro_set_controller_port_device -Dretro_set_environment=pgm_retro_set_environment -Dretro_set_input_poll=pgm_retro_set_input_poll -Dretro_set_input_state=pgm_retro_set_input_state -Dretro_set_video_refresh=pgm_retro_set_video_refresh -Dretro_unload_game=pgm_retro_unload_game -Dretro_unserialize=pgm_retro_unserialize
CFLAGS += $(PGM_RETRO_PREFIX)
CXXFLAGS += $(PGM_RETRO_PREFIX)
EOF

cd "$SRC/src/burner/libretro"
rm -f fbneo_pgm_libretro_ios.dylib
make -j4 platform=ios-arm64 STATIC_LINKING=1 SUBSET=pgm \
  CC="xcrun --sdk iphoneos clang -arch arm64 -miphoneos-version-min=12.0" \
  CXX="xcrun --sdk iphoneos clang++ -arch arm64 -miphoneos-version-min=12.0" \
  AR="$(xcrun --sdk iphoneos -f ar)" \
  IOSSDK="$SDK" MINVERSION="-miphoneos-version-min=12.0" \
  LDFLAGS= LIBS= INCLUDE_CHD_SUPPORT=0 INCLUDE_7Z_SUPPORT=0 \
  EXTERNAL_ZLIB=0 ENABLE_RECOMPILER_FRAMEWORK=0 HAVE_NEON=0

OUT="fbneo_pgm_libretro_ios.dylib"
if [ ! -f "$OUT" ]; then
  echo "[TFJL-IOSPGM] ERROR: $OUT not found" >&2
  exit 1
fi
cp "$OUT" "$LIB"
echo "[TFJL-IOSPGM] BUILT: $LIB ($(wc -c < "$LIB") bytes)"
lipo -info "$LIB"
nm -gU "$LIB" | grep -c '_tfjl_pgm_'

REPO_ROOT="$(cd "$BASE/../../.." && pwd)"
(cd "$REPO_ROOT" && python3 - "$LIB" <<'PY'
import base64, json, sys, subprocess, urllib.request
p = sys.argv[1]
hdr = subprocess.check_output(['git', 'config', '--get', 'http.https://github.com/.extraheader'], text=True).strip()
k, v = hdr.split(':', 1)
h = {k.strip(): v.strip(), 'Accept': 'application/vnd.github+json', 'User-Agent': 'tfjl-ci'}
url = 'https://api.github.com/repos/gyq-svip/tfjl-web/contents/app/ios/Runner/libfbneo_pgm_libretro.a'
sha = None
try:
    d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=20))
    sha = d.get('sha')
except Exception:
    pass
body = {'message': 'ci(ios): prebuilt libfbneo_pgm_libretro.a for iOS', 'content': base64.b64encode(open(p, 'rb').read()).decode(), 'branch': 'main'}
if sha:
    body['sha'] = sha
req = urllib.request.Request(url, headers=h, data=json.dumps(body).encode(), method='PUT')
r = urllib.request.urlopen(req, timeout=180)
print('[TFJL-IOSPGM] committed to GitHub:', r.status)
PY
) || echo "[TFJL-IOSPGM] commit to GitHub failed (build continues)"
echo "[TFJL-IOSPGM] DONE $(date -u)"
