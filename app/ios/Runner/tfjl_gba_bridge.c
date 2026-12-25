// ============================================================
// tfjl_gba_bridge.c — 给 Flutter/Dart FFI 用的 mGBA libretro 精简桥
//   导出符号：tfjl_gba_*（link.T 已放行）
//   画面：RGB565 帧缓冲 -> RGBA8888；音频：立体声 int16 交错队列
// ============================================================
#include "libretro.h"
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdbool.h>

#define TFJL_MAX_W 512
#define TFJL_MAX_H 512
#define TFJL_AUDIO_MAX (48000 * 2) // 2 秒立体声帧缓冲

static uint16_t g_frame[TFJL_MAX_W * TFJL_MAX_H];
static int g_frame_w = 240;
static int g_frame_h = 160;
static int g_has_frame = 0;

static int16_t g_audio[TFJL_AUDIO_MAX * 2];
static int g_audio_frames = 0;

static uint16_t g_buttons = 0;
static char g_system_dir[1024] = "/data/local/tmp";

static bool env_cb(unsigned cmd, void *data) {
    switch (cmd) {
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: {
        enum retro_pixel_format fmt = *(const enum retro_pixel_format *)data;
        return fmt == RETRO_PIXEL_FORMAT_RGB565;
    }
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
        if (data) *(const char **)data = g_system_dir;
        return true;
    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
        if (data) *(bool *)data = false;
        return true;
    default:
        return false;
    }
}

static void video_cb(const void *data, unsigned width, unsigned height, size_t pitch) {
    if (!data) return;
    if (width > TFJL_MAX_W || height > TFJL_MAX_H) return;
    g_frame_w = (int)width;
    g_frame_h = (int)height;
    const uint8_t *src = (const uint8_t *)data;
    for (unsigned y = 0; y < height; y++) {
        memcpy(&g_frame[y * width], src + (size_t)y * pitch, width * 2);
    }
    g_has_frame = 1;
}

static size_t audio_batch_cb(const int16_t *data, size_t frames) {
    if (!data || frames == 0) return frames;
    int room = TFJL_AUDIO_MAX - g_audio_frames;
    int n = (int)frames;
    if (n > room) n = room;
    if (n > 0) {
        memcpy(&g_audio[g_audio_frames * 2], data, (size_t)n * 2 * sizeof(int16_t));
        g_audio_frames += n;
    }
    return frames;
}

static void audio_sample_cb(int16_t left, int16_t right) {
    int16_t buf[2] = { left, right };
    audio_batch_cb(buf, 1);
}

static void input_poll_cb(void) {}

static int16_t input_state_cb(unsigned port, unsigned device, unsigned index, unsigned id) {
    (void)device; (void)index;
    if (port != 0 || id > 15) return 0;
    return (g_buttons >> id) & 1;
}

int tfjl_gba_init(void) {
    retro_set_environment(env_cb);
    retro_set_video_refresh(video_cb);
    retro_set_audio_sample(audio_sample_cb);
    retro_set_audio_sample_batch(audio_batch_cb);
    retro_set_input_poll(input_poll_cb);
    retro_set_input_state(input_state_cb);
    retro_init();
    retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
    return 1;
}

void tfjl_gba_set_system_dir(const char *dir) {
    if (!dir) return;
    strncpy(g_system_dir, dir, sizeof(g_system_dir) - 1);
    g_system_dir[sizeof(g_system_dir) - 1] = 0;
}

void tfjl_gba_deinit(void) { retro_deinit(); }

int tfjl_gba_load_rom(const char *path) {
    struct retro_game_info info;
    memset(&info, 0, sizeof(info));
    info.path = path;
    g_has_frame = 0;
    g_audio_frames = 0;
    g_buttons = 0;
    if (!retro_load_game(&info)) return 0;
    return 1;
}

void tfjl_gba_unload_rom(void) { retro_unload_game(); }
void tfjl_gba_run_frame(void) { retro_run(); }
void tfjl_gba_reset(void) { retro_reset(); }
void tfjl_gba_set_buttons(unsigned mask) { g_buttons = (uint16_t)mask; }
int tfjl_gba_frame_width(void) { return g_frame_w; }
int tfjl_gba_frame_height(void) { return g_frame_h; }
int tfjl_gba_has_frame(void) { return g_has_frame; }

// RGB565 -> RGBA8888（输出 g_frame_w * g_frame_h * 4 字节）
void tfjl_gba_copy_frame_rgba(unsigned char *out) {
    int n = g_frame_w * g_frame_h;
    for (int i = 0; i < n; i++) {
        uint16_t v = g_frame[i];
        unsigned r = (v >> 11) & 0x1F;
        unsigned g = (v >> 5) & 0x3F;
        unsigned b = v & 0x1F;
        out[i * 4 + 0] = (unsigned char)((r << 3) | (r >> 2));
        out[i * 4 + 1] = (unsigned char)((g << 2) | (g >> 4));
        out[i * 4 + 2] = (unsigned char)((b << 3) | (b >> 2));
        out[i * 4 + 3] = 255;
    }
}

// 取音频：立体声交错 int16，最多 max_frames 帧，返回实际帧数
int tfjl_gba_get_audio(short *out, int max_frames) {
    if (!out || max_frames <= 0 || g_audio_frames <= 0) return 0;
    int n = g_audio_frames < max_frames ? g_audio_frames : max_frames;
    memcpy(out, g_audio, (size_t)n * 2 * sizeof(int16_t));
    int remain = g_audio_frames - n;
    if (remain > 0) memmove(g_audio, g_audio + (size_t)n * 2, (size_t)remain * 2 * sizeof(int16_t));
    g_audio_frames = remain;
    return n;
}

int tfjl_gba_audio_available(void) { return g_audio_frames; }
void tfjl_gba_clear_audio(void) { g_audio_frames = 0; }

int tfjl_gba_state_size(void) { return (int)retro_serialize_size(); }
int tfjl_gba_save_state(unsigned char *buf, int max_bytes) {
    size_t sz = retro_serialize_size();
    if (!buf || sz == 0 || (size_t)max_bytes < sz) return 0;
    return retro_serialize(buf, sz) ? (int)sz : 0;
}
int tfjl_gba_load_state(const unsigned char *buf, int bytes) {
    if (!buf || bytes <= 0) return 0;
    return retro_unserialize(buf, (size_t)bytes) ? 1 : 0;
}

int tfjl_gba_sram_size(void) { return (int)retro_get_memory_size(RETRO_MEMORY_SAVE_RAM); }
int tfjl_gba_get_sram(unsigned char *buf, int max_bytes) {
    int sz = (int)retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
    const unsigned char *src = (const unsigned char *)retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    if (!src || sz <= 0 || !buf || max_bytes < sz) return 0;
    memcpy(buf, src, sz);
    return sz;
}
int tfjl_gba_set_sram(const unsigned char *buf, int bytes) {
    int sz = (int)retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
    unsigned char *dst = (unsigned char *)retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    if (!dst || sz <= 0 || !buf || bytes <= 0) return 0;
    if (bytes > sz) bytes = sz;
    memcpy(dst, buf, bytes);
    return bytes;
}
