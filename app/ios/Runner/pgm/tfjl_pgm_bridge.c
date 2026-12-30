// ============================================================
// tfjl_pgm_bridge.c — Flutter/Dart FFI 用的 FBNeo PGM 精简桥
//   导出符号：tfjl_pgm_*（link.T 已放行）
//   画面：RGB565 / XRGB8888 -> RGBA8888；音频：立体声 int16 交错队列
//   版权边界：本桥仅接入开源模拟器核心，不含任何 ROM/BIOS 数据
// ============================================================
#include "libretro.h"
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdbool.h>

#define TFJL_MAX_W 640
#define TFJL_MAX_H 512
#define TFJL_AUDIO_MAX (48000 * 2)

static uint32_t g_frame[TFJL_MAX_W * TFJL_MAX_H];
static int g_frame_w = 448;
static int g_frame_h = 224;
static int g_has_frame = 0;
static int g_fmt = RETRO_PIXEL_FORMAT_RGB565;

static int16_t g_audio[TFJL_AUDIO_MAX * 2];
static int g_audio_frames = 0;

static uint32_t g_buttons = 0;
static char g_system_dir[1024] = "/data/local/tmp";

static bool env_cb(unsigned cmd, void *data) {
    switch (cmd) {
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: {
        enum retro_pixel_format fmt = *(const enum retro_pixel_format *)data;
        if (fmt == RETRO_PIXEL_FORMAT_RGB565 || fmt == RETRO_PIXEL_FORMAT_XRGB8888) {
            g_fmt = (int)fmt;
            return true;
        }
        return false;
    }
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
        if (data) *(const char **)data = g_system_dir;
        return true;
    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
        if (data) *(bool *)data = false;
        return true;
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE:
    case RETRO_ENVIRONMENT_GET_PERF_INTERFACE:
        return false;
    default:
        return false;
    }
}

static void video_cb(const void *data, unsigned width, unsigned height, size_t pitch) {
    if (!data || width == 0 || height == 0) return;
    if (width > TFJL_MAX_W || height > TFJL_MAX_H) return;
    g_frame_w = (int)width;
    g_frame_h = (int)height;
    const uint8_t *src = (const uint8_t *)data;
    if (g_fmt == RETRO_PIXEL_FORMAT_XRGB8888) {
        for (unsigned y = 0; y < height; y++) {
            memcpy(&g_frame[y * width], src + (size_t)y * pitch, width * 4);
        }
    } else {
        for (unsigned y = 0; y < height; y++) {
            const uint16_t *row = (const uint16_t *)(src + (size_t)y * pitch);
            for (unsigned x = 0; x < width; x++) {
                uint16_t v = row[x];
                unsigned r = (v >> 11) & 0x1F;
                unsigned g = (v >> 5) & 0x3F;
                unsigned b = v & 0x1F;
                g_frame[y * width + x] = ((r << 3) | (r >> 2)) |
                                         (((g << 2) | (g >> 4)) << 8) |
                                         (((b << 3) | (b >> 2)) << 16) |
                                         (0xFFu << 24);
            }
        }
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
    return (int16_t)((g_buttons >> id) & 1u);
}

int tfjl_pgm_init(void) {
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

void tfjl_pgm_set_system_dir(const char *dir) {
    if (!dir) return;
    strncpy(g_system_dir, dir, sizeof(g_system_dir) - 1);
    g_system_dir[sizeof(g_system_dir) - 1] = 0;
}

void tfjl_pgm_deinit(void) { retro_deinit(); }

/// path 指向用户本地选择的 PGM 游戏 zip（如 orlegend.zip），同目录/系统目录需含 pgm.zip BIOS
int tfjl_pgm_load_game(const char *path) {
    struct retro_game_info info;
    memset(&info, 0, sizeof(info));
    info.path = path;
    g_has_frame = 0;
    g_audio_frames = 0;
    g_buttons = 0;
    return retro_load_game(&info) ? 1 : 0;
}

void tfjl_pgm_unload_game(void) { retro_unload_game(); }
void tfjl_pgm_run_frame(void) { retro_run(); }
void tfjl_pgm_reset(void) { retro_reset(); }
void tfjl_pgm_set_buttons(unsigned mask) { g_buttons = mask; }
int tfjl_pgm_frame_width(void) { return g_frame_w; }
int tfjl_pgm_frame_height(void) { return g_frame_h; }
int tfjl_pgm_has_frame(void) { return g_has_frame; }

void tfjl_pgm_get_av_info(int *fps, int *sample_rate) {
    struct retro_system_av_info av;
    memset(&av, 0, sizeof(av));
    retro_get_system_av_info(&av);
    if (fps) *fps = (int)(av.timing.fps + 0.5);
    if (sample_rate) *sample_rate = (int)av.timing.sample_rate;
}

void tfjl_pgm_copy_frame_rgba(unsigned char *out) {
    if (!out) return;
    int n = g_frame_w * g_frame_h;
    for (int i = 0; i < n; i++) {
        uint32_t v = g_frame[i];
        out[i * 4 + 0] = (unsigned char)(v & 0xFF);
        out[i * 4 + 1] = (unsigned char)((v >> 8) & 0xFF);
        out[i * 4 + 2] = (unsigned char)((v >> 16) & 0xFF);
        out[i * 4 + 3] = 255;
    }
}

int tfjl_pgm_get_audio(short *out, int max_frames) {
    if (!out || max_frames <= 0 || g_audio_frames <= 0) return 0;
    int n = g_audio_frames < max_frames ? g_audio_frames : max_frames;
    memcpy(out, g_audio, (size_t)n * 2 * sizeof(int16_t));
    int remain = g_audio_frames - n;
    if (remain > 0) memmove(g_audio, g_audio + (size_t)n * 2, (size_t)remain * 2 * sizeof(int16_t));
    g_audio_frames = remain;
    return n;
}

int tfjl_pgm_audio_available(void) { return g_audio_frames; }
void tfjl_pgm_clear_audio(void) { g_audio_frames = 0; }

int tfjl_pgm_state_size(void) { return (int)retro_serialize_size(); }
int tfjl_pgm_save_state(unsigned char *buf, int max_bytes) {
    size_t sz = retro_serialize_size();
    if (!buf || sz == 0 || (size_t)max_bytes < sz) return 0;
    return retro_serialize(buf, sz) ? (int)sz : 0;
}
int tfjl_pgm_load_state(const unsigned char *buf, int bytes) {
    if (!buf || bytes <= 0) return 0;
    return retro_unserialize(buf, (size_t)bytes) ? 1 : 0;
}

int tfjl_pgm_sram_size(void) { return (int)retro_get_memory_size(RETRO_MEMORY_SAVE_RAM); }
int tfjl_pgm_get_sram(unsigned char *buf, int max_bytes) {
    int sz = (int)retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
    const unsigned char *src = (const unsigned char *)retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    if (!src || sz <= 0 || !buf || max_bytes < sz) return 0;
    memcpy(buf, src, sz);
    return sz;
}
int tfjl_pgm_set_sram(const unsigned char *buf, int bytes) {
    int sz = (int)retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
    unsigned char *dst = (unsigned char *)retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    if (!dst || sz <= 0 || !buf || bytes <= 0) return 0;
    if (bytes > sz) bytes = sz;
    memcpy(dst, buf, bytes);
    return bytes;
}
