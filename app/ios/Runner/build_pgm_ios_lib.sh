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

if [ -f "$LIB" ] && [ "$(wc -c < "$LIB")" -gt 1000000 ] && nm -gU "$LIB" | grep -q '_pgm_retro_init' && nm -gU "$LIB" | grep -q '_pgmlc_rfopen'; then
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
PGM_LC_PREFIX := -Dcompat_strcasestr=pgmlc_compat_strcasestr -Dconfig_file_add_reference=pgmlc_config_file_add_reference -Dconfig_file_append_conf=pgmlc_config_file_append_conf -Dconfig_file_deinitialize=pgmlc_config_file_deinitialize -Dconfig_file_dump=pgmlc_config_file_dump -Dconfig_file_free=pgmlc_config_file_free -Dconfig_file_get_io_default=pgmlc_config_file_get_io_default -Dconfig_file_initialize=pgmlc_config_file_initialize -Dconfig_file_load_file=pgmlc_config_file_load_file -Dconfig_file_new_alloc=pgmlc_config_file_new_alloc -Dconfig_file_new_from_string=pgmlc_config_file_new_from_string -Dconfig_file_new_take_string=pgmlc_config_file_new_take_string -Dconfig_file_new_take_string_with_io=pgmlc_config_file_new_take_string_with_io -Dconfig_file_new_with_io=pgmlc_config_file_new_with_io -Dconfig_file_set_io_default=pgmlc_config_file_set_io_default -Dconfig_file_stream_finish=pgmlc_config_file_stream_finish -Dconfig_file_stream_free=pgmlc_config_file_stream_free -Dconfig_file_stream_new=pgmlc_config_file_stream_new -Dconfig_file_stream_push=pgmlc_config_file_stream_push -Dconfig_get_array=pgmlc_config_get_array -Dconfig_get_bool=pgmlc_config_get_bool -Dconfig_get_char=pgmlc_config_get_char -Dconfig_get_config_path=pgmlc_config_get_config_path -Dconfig_get_double=pgmlc_config_get_double -Dconfig_get_entry=pgmlc_config_get_entry -Dconfig_get_entry_list_head=pgmlc_config_get_entry_list_head -Dconfig_get_entry_list_next=pgmlc_config_get_entry_list_next -Dconfig_get_float=pgmlc_config_get_float -Dconfig_get_hex=pgmlc_config_get_hex -Dconfig_get_int=pgmlc_config_get_int -Dconfig_get_path=pgmlc_config_get_path -Dconfig_get_size_t=pgmlc_config_get_size_t -Dconfig_get_string=pgmlc_config_get_string -Dconfig_get_uint=pgmlc_config_get_uint -Dconfig_get_uint64=pgmlc_config_get_uint64 -Dconfig_set_char=pgmlc_config_set_char -Dconfig_set_double=pgmlc_config_set_double -Dconfig_set_float=pgmlc_config_set_float -Dconfig_set_hex=pgmlc_config_set_hex -Dconfig_set_int=pgmlc_config_set_int -Dconfig_set_path=pgmlc_config_set_path -Dconfig_set_string=pgmlc_config_set_string -Dconfig_set_uint=pgmlc_config_set_uint -Dconfig_set_uint64=pgmlc_config_set_uint64 -Dconfig_take_string=pgmlc_config_take_string -Dconfig_unset=pgmlc_config_unset -Dconfig_userdata_free=pgmlc_config_userdata_free -Dconfig_userdata_get_float=pgmlc_config_userdata_get_float -Dconfig_userdata_get_float_array=pgmlc_config_userdata_get_float_array -Dconfig_userdata_get_hex=pgmlc_config_userdata_get_hex -Dconfig_userdata_get_int=pgmlc_config_userdata_get_int -Dconfig_userdata_get_int_array=pgmlc_config_userdata_get_int_array -Dconfig_userdata_get_string=pgmlc_config_userdata_get_string -Dcpu_features_get=pgmlc_cpu_features_get -Dcpu_features_get_core_amount=pgmlc_cpu_features_get_core_amount -Dcpu_features_get_model_name=pgmlc_cpu_features_get_model_name -Dcpu_features_get_perf_counter=pgmlc_cpu_features_get_perf_counter -Dcpu_features_get_time_usec=pgmlc_cpu_features_get_time_usec -Ddirent_vfs_init=pgmlc_dirent_vfs_init -Dfilestream_close=pgmlc_filestream_close -Dfilestream_cmp=pgmlc_filestream_cmp -Dfilestream_copy=pgmlc_filestream_copy -Dfilestream_delete=pgmlc_filestream_delete -Dfilestream_eof=pgmlc_filestream_eof -Dfilestream_error=pgmlc_filestream_error -Dfilestream_exists=pgmlc_filestream_exists -Dfilestream_flush=pgmlc_filestream_flush -Dfilestream_get_mapped_ptr=pgmlc_filestream_get_mapped_ptr -Dfilestream_get_path=pgmlc_filestream_get_path -Dfilestream_get_size=pgmlc_filestream_get_size -Dfilestream_get_vfs_handle=pgmlc_filestream_get_vfs_handle -Dfilestream_getc=pgmlc_filestream_getc -Dfilestream_getline=pgmlc_filestream_getline -Dfilestream_gets=pgmlc_filestream_gets -Dfilestream_matches_buf=pgmlc_filestream_matches_buf -Dfilestream_open=pgmlc_filestream_open -Dfilestream_printf=pgmlc_filestream_printf -Dfilestream_putc=pgmlc_filestream_putc -Dfilestream_read=pgmlc_filestream_read -Dfilestream_read_file=pgmlc_filestream_read_file -Dfilestream_rename=pgmlc_filestream_rename -Dfilestream_rewind=pgmlc_filestream_rewind -Dfilestream_scanf=pgmlc_filestream_scanf -Dfilestream_seek=pgmlc_filestream_seek -Dfilestream_set_mapped_ptr_cb=pgmlc_filestream_set_mapped_ptr_cb -Dfilestream_tell=pgmlc_filestream_tell -Dfilestream_truncate=pgmlc_filestream_truncate -Dfilestream_vfs_init=pgmlc_filestream_vfs_init -Dfilestream_vprintf=pgmlc_filestream_vprintf -Dfilestream_vscanf=pgmlc_filestream_vscanf -Dfilestream_write=pgmlc_filestream_write -Dfilestream_write_file=pgmlc_filestream_write_file -Dfill_dated_filename=pgmlc_fill_dated_filename -Dfill_pathname=pgmlc_fill_pathname -Dfill_pathname_abbreviate_special=pgmlc_fill_pathname_abbreviate_special -Dfill_pathname_abbreviated_or_relative=pgmlc_fill_pathname_abbreviated_or_relative -Dfill_pathname_base=pgmlc_fill_pathname_base -Dfill_pathname_basedir=pgmlc_fill_pathname_basedir -Dfill_pathname_dir=pgmlc_fill_pathname_dir -Dfill_pathname_expand_special=pgmlc_fill_pathname_expand_special -Dfill_pathname_join=pgmlc_fill_pathname_join -Dfill_pathname_join_delim=pgmlc_fill_pathname_join_delim -Dfill_pathname_join_special=pgmlc_fill_pathname_join_special -Dfill_pathname_join_special_ext=pgmlc_fill_pathname_join_special_ext -Dfill_pathname_parent_dir=pgmlc_fill_pathname_parent_dir -Dfill_pathname_parent_dir_name=pgmlc_fill_pathname_parent_dir_name -Dfill_pathname_resolve_relative=pgmlc_fill_pathname_resolve_relative -Dfill_pathname_slash=pgmlc_fill_pathname_slash -Dfill_str_dated_filename=pgmlc_fill_str_dated_filename -Dfind_last_slash=pgmlc_find_last_slash -Dis_path_accessible_using_standard_io=pgmlc_is_path_accessible_using_standard_io -Dlocal_to_utf8_string_alloc=pgmlc_local_to_utf8_string_alloc -Dlr_char_props=pgmlc_lr_char_props -Dmemalign_alloc=pgmlc_memalign_alloc -Dmemalign_alloc_aligned=pgmlc_memalign_alloc_aligned -Dmemalign_free=pgmlc_memalign_free -Dpath_basedir=pgmlc_path_basedir -Dpath_basedir_wrapper=pgmlc_path_basedir_wrapper -Dpath_basename=pgmlc_path_basename -Dpath_basename_nocompression=pgmlc_path_basename_nocompression -Dpath_get_archive_delim=pgmlc_path_get_archive_delim -Dpath_get_extension=pgmlc_path_get_extension -Dpath_get_extension_mutable=pgmlc_path_get_extension_mutable -Dpath_get_size=pgmlc_path_get_size -Dpath_is_absolute=pgmlc_path_is_absolute -Dpath_is_character_special=pgmlc_path_is_character_special -Dpath_is_compressed_file=pgmlc_path_is_compressed_file -Dpath_is_directory=pgmlc_path_is_directory -Dpath_is_valid=pgmlc_path_is_valid -Dpath_linked_list_add_path=pgmlc_path_linked_list_add_path -Dpath_linked_list_free=pgmlc_path_linked_list_free -Dpath_linked_list_new=pgmlc_path_linked_list_new -Dpath_mkdir=pgmlc_path_mkdir -Dpath_parent_dir=pgmlc_path_parent_dir -Dpath_relative_to=pgmlc_path_relative_to -Dpath_remove_extension=pgmlc_path_remove_extension -Dpath_resolve_realpath=pgmlc_path_resolve_realpath -Dpath_stat=pgmlc_path_stat -Dpath_vfs_init=pgmlc_path_vfs_init -Dpathname_conform_slashes_to_os=pgmlc_pathname_conform_slashes_to_os -Dpathname_make_slashes_portable=pgmlc_pathname_make_slashes_portable -Dretro_closedir=pgmlc_retro_closedir -Dretro_dirent_error=pgmlc_retro_dirent_error -Dretro_dirent_get_name=pgmlc_retro_dirent_get_name -Dretro_dirent_is_dir=pgmlc_retro_dirent_is_dir -Dretro_opendir=pgmlc_retro_opendir -Dretro_opendir_include_hidden=pgmlc_retro_opendir_include_hidden -Dretro_readdir=pgmlc_retro_readdir -Dretro_vfs_closedir_impl=pgmlc_retro_vfs_closedir_impl -Dretro_vfs_dirent_get_name_impl=pgmlc_retro_vfs_dirent_get_name_impl -Dretro_vfs_dirent_is_dir_impl=pgmlc_retro_vfs_dirent_is_dir_impl -Dretro_vfs_file_close_impl=pgmlc_retro_vfs_file_close_impl -Dretro_vfs_file_error_impl=pgmlc_retro_vfs_file_error_impl -Dretro_vfs_file_flush_impl=pgmlc_retro_vfs_file_flush_impl -Dretro_vfs_file_get_mapped_ptr_impl=pgmlc_retro_vfs_file_get_mapped_ptr_impl -Dretro_vfs_file_get_path_impl=pgmlc_retro_vfs_file_get_path_impl -Dretro_vfs_file_open_impl=pgmlc_retro_vfs_file_open_impl -Dretro_vfs_file_read_impl=pgmlc_retro_vfs_file_read_impl -Dretro_vfs_file_remove_impl=pgmlc_retro_vfs_file_remove_impl -Dretro_vfs_file_rename_impl=pgmlc_retro_vfs_file_rename_impl -Dretro_vfs_file_seek_impl=pgmlc_retro_vfs_file_seek_impl -Dretro_vfs_file_seek_internal=pgmlc_retro_vfs_file_seek_internal -Dretro_vfs_file_size_impl=pgmlc_retro_vfs_file_size_impl -Dretro_vfs_file_tell_impl=pgmlc_retro_vfs_file_tell_impl -Dretro_vfs_file_truncate_impl=pgmlc_retro_vfs_file_truncate_impl -Dretro_vfs_file_write_impl=pgmlc_retro_vfs_file_write_impl -Dretro_vfs_mkdir_impl=pgmlc_retro_vfs_mkdir_impl -Dretro_vfs_opendir_impl=pgmlc_retro_vfs_opendir_impl -Dretro_vfs_readdir_impl=pgmlc_retro_vfs_readdir_impl -Dretro_vfs_stat_64_impl=pgmlc_retro_vfs_stat_64_impl -Dretro_vfs_stat_impl=pgmlc_retro_vfs_stat_impl -Drfclose=pgmlc_rfclose -Drfeof=pgmlc_rfeof -Drferror=pgmlc_rferror -Drfflush=pgmlc_rfflush -Drfgetc=pgmlc_rfgetc -Drfgets=pgmlc_rfgets -Drfopen=pgmlc_rfopen -Drfprintf=pgmlc_rfprintf -Drfputc=pgmlc_rfputc -Drfread=pgmlc_rfread -Drfscanf=pgmlc_rfscanf -Drfseek=pgmlc_rfseek -Drftell=pgmlc_rftell -Drfwrite=pgmlc_rfwrite -Drtime_deinit=pgmlc_rtime_deinit -Drtime_init=pgmlc_rtime_init -Drtime_localtime=pgmlc_rtime_localtime -Dsanitize_path_part=pgmlc_sanitize_path_part -Dstrftime_am_pm=pgmlc_strftime_am_pm -Dstring_copy_only_ascii=pgmlc_string_copy_only_ascii -Dstring_count_occurrences_single_character=pgmlc_string_count_occurrences_single_character -Dstring_ext_list_append_dedup=pgmlc_string_ext_list_append_dedup -Dstring_ext_list_find=pgmlc_string_ext_list_find -Dstring_ext_list_merge_dedup=pgmlc_string_ext_list_merge_dedup -Dstring_find_index_substring_string=pgmlc_string_find_index_substring_string -Dstring_hex_to_unsigned=pgmlc_string_hex_to_unsigned -Dstring_index_last_occurance=pgmlc_string_index_last_occurance -Dstring_list_append=pgmlc_string_list_append -Dstring_list_append_n=pgmlc_string_list_append_n -Dstring_list_capacity=pgmlc_string_list_capacity -Dstring_list_clone=pgmlc_string_list_clone -Dstring_list_deinitialize=pgmlc_string_list_deinitialize -Dstring_list_find_elem=pgmlc_string_list_find_elem -Dstring_list_find_elem_prefix=pgmlc_string_list_find_elem_prefix -Dstring_list_free=pgmlc_string_list_free -Dstring_list_initialize=pgmlc_string_list_initialize -Dstring_list_join_concat=pgmlc_string_list_join_concat -Dstring_list_join_concat_special=pgmlc_string_list_join_concat_special -Dstring_list_new=pgmlc_string_list_new -Dstring_remove_all_chars=pgmlc_string_remove_all_chars -Dstring_remove_all_whitespace=pgmlc_string_remove_all_whitespace -Dstring_replace_all_chars=pgmlc_string_replace_all_chars -Dstring_replace_multi_space_with_single_space=pgmlc_string_replace_multi_space_with_single_space -Dstring_replace_substring=pgmlc_string_replace_substring -Dstring_replace_whitespace_with_single_character=pgmlc_string_replace_whitespace_with_single_character -Dstring_split=pgmlc_string_split -Dstring_split_noalloc=pgmlc_string_split_noalloc -Dstring_to_lower=pgmlc_string_to_lower -Dstring_to_unsigned=pgmlc_string_to_unsigned -Dstring_to_upper=pgmlc_string_to_upper -Dstring_tokenize=pgmlc_string_tokenize -Dstring_trim_whitespace=pgmlc_string_trim_whitespace -Dstring_trim_whitespace_left=pgmlc_string_trim_whitespace_left -Dstring_trim_whitespace_right=pgmlc_string_trim_whitespace_right -Dstring_ucwords=pgmlc_string_ucwords -Dstrlcat_retro__=pgmlc_strlcat_retro__ -Dstrlcpy_append=pgmlc_strlcpy_append -Dstrlcpy_retro__=pgmlc_strlcpy_retro__ -Dstrldup=pgmlc_strldup -Dutf16_conv_utf8=pgmlc_utf16_conv_utf8 -Dutf16_to_char_string=pgmlc_utf16_to_char_string -Dutf16_to_utf8_string_alloc=pgmlc_utf16_to_utf8_string_alloc -Dutf8_conv_utf32=pgmlc_utf8_conv_utf32 -Dutf8_to_local_string_alloc=pgmlc_utf8_to_local_string_alloc -Dutf8_to_utf16_string_alloc=pgmlc_utf8_to_utf16_string_alloc -Dutf8_walk=pgmlc_utf8_walk -Dutf8cpy=pgmlc_utf8cpy -Dutf8len=pgmlc_utf8len -Dutf8skip=pgmlc_utf8skip -Dword_wrap=pgmlc_word_wrap -Dword_wrap_wideglyph=pgmlc_word_wrap_wideglyph
CFLAGS += $(PGM_LC_PREFIX)
CXXFLAGS += $(PGM_LC_PREFIX)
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
