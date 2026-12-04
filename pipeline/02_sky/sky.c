/* ขั้นที่ 2 (C): สร้างท้องฟ้ายามโพล้เพล้แบบ procedural
 *
 * ผลลัพธ์ 2 ไฟล์ (กว้างกว่าจอ เพื่อให้ Go เลื่อนแบบ parallax ได้):
 *   sky_far.ppm   – ไล่สีท้องฟ้า + แสงเรืองขอบฟ้า (RGB)
 *   clouds.pam    – ชั้นเมฆ cel-shade 3 ระดับ มีช่องอัลฟา (RGBA)
 *
 * ใช้ fBm value-noise ล้วน ไม่มีไลบรารีภายนอก
 * build: cc -O2 -o sky sky.c -lm
 * run:   ./sky <width> <height> <seed> <outdir>
 */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint32_t SEED = 1207;

static float hash2(int x, int y) {
    uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + SEED * 2246822519u;
    h = (h ^ (h >> 13)) * 1274126177u;
    h ^= h >> 16;
    return (h & 0xffffff) / 16777215.0f;
}

static float smooth(float t) { return t * t * (3.f - 2.f * t); }

static float vnoise(float x, float y) {
    int xi = (int)floorf(x), yi = (int)floorf(y);
    float tx = smooth(x - xi), ty = smooth(y - yi);
    float a = hash2(xi, yi), b = hash2(xi + 1, yi);
    float c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
    return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
}

static float fbm(float x, float y, int oct) {
    float v = 0, amp = 0.5f, f = 1;
    for (int i = 0; i < oct; i++) {
        v += amp * vnoise(x * f, y * f);
        f *= 2.03f;
        amp *= 0.5f;
    }
    return v;
}

static float mixf(float a, float b, float t) { return a + (b - a) * t; }
static float clampf(float v, float lo, float hi) { return v < lo ? lo : v > hi ? hi : v; }
static float sstep(float a, float b, float x) { return smooth(clampf((x - a) / (b - a), 0, 1)); }

/* โทนสีจากภาพอ้างอิง: น้ำเงินอมม่วงหม่นด้านบน -> ม่วงเทาอุ่นที่ขอบฟ้า */
static const float TOP[3]  = {0.20f, 0.22f, 0.30f};
static const float MID[3]  = {0.36f, 0.37f, 0.47f};
static const float HOR[3]  = {0.62f, 0.55f, 0.58f};

int main(int argc, char **argv) {
    if (argc < 5) {
        fprintf(stderr, "usage: %s W H seed outdir\n", argv[0]);
        return 1;
    }
    int W = atoi(argv[1]), H = atoi(argv[2]);
    SEED = (uint32_t)atoi(argv[3]);
    const char *dir = argv[4];
    char path[1024];

    unsigned char *rgb = malloc((size_t)W * H * 3);
    unsigned char *rgba = malloc((size_t)W * H * 4);

    for (int y = 0; y < H; y++) {
        float v = (float)y / (H - 1); /* 0 = บน, 1 = ล่าง */
        for (int x = 0; x < W; x++) {
            float u = (float)x / (W - 1);
            /* --- ท้องฟ้า --- */
            float c[3];
            float k1 = sstep(0.0f, 0.6f, v), k2 = sstep(0.55f, 1.0f, v);
            for (int i = 0; i < 3; i++) c[i] = mixf(mixf(TOP[i], MID[i], k1), HOR[i], k2);
            /* แสงเรืองขอบฟ้าด้านขวา (ทิศเดียวกับแสงที่ตกกระทบตัวละคร) */
            float glow = expf(-powf((u - 0.78f) * 2.2f, 2)) * sstep(0.45f, 1.0f, v) * 0.18f;
            c[0] += glow; c[1] += glow * 0.75f; c[2] += glow * 0.6f;
            /* หมอกบางๆ */
            float haze = fbm(u * 6.f, v * 3.f, 4) - 0.5f;
            for (int i = 0; i < 3; i++) c[i] += haze * 0.03f;
            size_t p = ((size_t)y * W + x) * 3;
            for (int i = 0; i < 3; i++) rgb[p + i] = (unsigned char)(clampf(c[i], 0, 1) * 255.f + 0.5f);

            /* --- เมฆ: ความหนาแน่นจาก fBm + บีบให้เป็นแถบแนวนอน --- */
            float nx = u * 5.0f, ny = v * 9.0f;
            float d = fbm(nx + fbm(nx * 0.5f, ny * 0.5f, 3) * 1.2f, ny, 6);
            /* เมฆหนาที่ขอบขวาและแถบล่าง เหมือนภาพอ้างอิง */
            float band = 0.55f * sstep(0.35f, 0.95f, v) + 0.35f * sstep(0.55f, 1.0f, u) * sstep(0.15f, 0.7f, v);
            float dens = d + band * 0.32f - 0.64f + (0.25f - v) * 0.12f * (v < 0.25f);
            float a = sstep(0.0f, 0.06f, dens);           /* ขอบคม แบบ cel */
            /* เงาเมฆ 3 ระดับ: ด้านแสง (ขวาบน), กลาง, เงา */
            float light = fbm(nx + 0.08f, ny - 0.12f, 5) - d; /* ทิศแสง */
            float tone = light > 0.015f ? 2.f : (light > -0.02f ? 1.f : 0.f);
            float shade[3][3] = {
                {0.17f, 0.17f, 0.23f},
                {0.27f, 0.27f, 0.34f},
                {0.55f, 0.49f, 0.53f},
            };
            float *s = shade[(int)tone];
            /* เมฆใกล้ขอบฟ้าโดนแสงอุ่นมากขึ้น */
            float warm = sstep(0.6f, 1.0f, v) * 0.08f;
            size_t q = ((size_t)y * W + x) * 4;
            rgba[q + 0] = (unsigned char)(clampf(s[0] + warm, 0, 1) * 255);
            rgba[q + 1] = (unsigned char)(clampf(s[1] + warm * 0.6f, 0, 1) * 255);
            rgba[q + 2] = (unsigned char)(clampf(s[2] + warm * 0.4f, 0, 1) * 255);
            rgba[q + 3] = (unsigned char)(clampf(a * 0.92f, 0, 1) * 255);
        }
    }

    snprintf(path, sizeof path, "%s/sky_far.ppm", dir);
    FILE *f = fopen(path, "wb");
    if (!f) { perror(path); return 1; }
    fprintf(f, "P6\n%d %d\n255\n", W, H);
    fwrite(rgb, 3, (size_t)W * H, f);
    fclose(f);

    snprintf(path, sizeof path, "%s/clouds.pam", dir);
    f = fopen(path, "wb");
    if (!f) { perror(path); return 1; }
    fprintf(f, "P7\nWIDTH %d\nHEIGHT %d\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n", W, H);
    fwrite(rgba, 4, (size_t)W * H, f);
    fclose(f);

    free(rgb);
    free(rgba);
    printf("[sky] %dx%d seed=%u -> %s/{sky_far.ppm,clouds.pam}\n", W, H, SEED, dir);
    return 0;
}
