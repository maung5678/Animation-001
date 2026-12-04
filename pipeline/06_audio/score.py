#!/usr/bin/env python3
"""ขั้นที่ 6 (Python + NumPy): สังเคราะห์ซาวด์แทร็กจากโค้ดล้วน

- เสียงพิณ: Karplus-Strong (ดีดสาย) + เสียงโดรนสายเปิดแบบพิณอีสาน
- เสียงลม: brown noise กรองความถี่ต่ำ + ปรับความดังช้าๆ
- จุดเล่าเรื่อง: ช็อต S03 มีโน้ต "ผิดคีย์" (เพี้ยน +60 cents) แล้ว S04 ไถลกลับเข้าคีย์

run: score.py <story.json> <out.wav>
"""
import json
import sys
import wave

import numpy as np

SR = 44100


def ks_pluck(freq, dur, rng, bright=0.5, decay=0.996, glide_to=None):
    """Karplus-Strong ที่รองรับการไถลระดับเสียง (สำหรับฉาก 'ตั้งสายใหม่')"""
    n = int(dur * SR)
    out = np.zeros(n)
    period = SR / freq
    buf_len = int(np.ceil(period)) + 2
    buf = rng.uniform(-1, 1, buf_len)
    # ทำให้เสียงตั้งต้นนุ่มลงตามค่า bright
    for _ in range(int((1 - bright) * 4)):
        buf = 0.5 * (buf + np.roll(buf, 1))
    # ดีเลย์ไลน์แบบวงกลม อ่านตำแหน่งเศษส่วน แล้วเฉลี่ยสองแซมเปิล (lowpass ของ KS)
    for i in range(n):
        if glide_to is not None:
            k = min(1.0, i / (0.6 * SR))
            period = SR / (freq * (glide_to / freq) ** (k * k * (3 - 2 * k)))
        read = i - period
        r0 = int(np.floor(read))
        frac = read - r0
        if r0 < 0:  # ช่วงแรกยังอ่านจากสัญญาณดีดตั้งต้น
            x0 = buf[r0 % buf_len]
            x1 = buf[(r0 + 1) % buf_len]
        else:
            x0 = out[r0] if r0 < i else 0.0
            x1 = out[r0 + 1] if r0 + 1 < i else x0
        x_prev = out[r0 - 1] if 0 <= r0 - 1 < i else buf[(r0 - 1) % buf_len]
        cur = x0 + (x1 - x0) * frac
        out[i] = decay * (0.75 * cur + 0.25 * x_prev)
    env = np.minimum(1, np.arange(n) / (0.004 * SR))
    return out * env


def cents(f, c):
    return f * 2 ** (c / 1200)


def main(story_path, out_path):
    story = json.load(open(story_path, encoding="utf-8"))
    total = sum(s["duration"] for s in story["shots"])
    starts, t = {}, 0.0
    for s in story["shots"]:
        starts[s["id"]] = t
        t += s["duration"]
    rng = np.random.default_rng(story.get("seed", 0))
    n = int(total * SR)
    L = np.zeros(n)
    R = np.zeros(n)

    def place(sig, at, gain=0.3, pan=0.0):
        i = int(at * SR)
        j = min(n, i + len(sig))
        L[i:j] += sig[: j - i] * gain * (1 - pan) * 0.5 * 2 ** 0.5
        R[i:j] += sig[: j - i] * gain * (1 + pan) * 0.5 * 2 ** 0.5

    # โน้ตเพนทาโทนิก A minor (ลายพิณแบบเรียบง่าย)
    A3, C4, D4, E4, G4, A4, C5 = 220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25

    # ลม
    wnoise = np.cumsum(rng.normal(0, 1, n))
    wnoise -= np.convolve(wnoise, np.ones(4000) / 4000, mode="same")
    wnoise /= np.max(np.abs(wnoise)) + 1e-9
    tt = np.arange(n) / SR
    wind_env = 0.5 + 0.5 * np.sin(tt * 0.9) * np.sin(tt * 2.3 + 1.0)
    # ลมดังขึ้นตามความเร็วกล้อง (ทุกมูฟ ease in/out เสียงจึงค่อยๆ พองแล้วยุบ)
    track = story.get("camera_track", {"moves": []})
    for mv in track["moves"]:
        u = np.clip((tt - mv["t0"]) / (mv["t1"] - mv["t0"]), 0, 1)
        wind_env += 0.9 * np.sin(np.pi * u) ** 2
    L += wnoise * 0.10 * (0.4 + 0.6 * wind_env)
    R += np.roll(wnoise, 900) * 0.10 * (0.4 + 0.6 * wind_env)

    # โดรนสายเปิด (A2 + E3) เบาๆ ตลอดเรื่อง
    drone = 0.035 * (np.sin(2 * np.pi * 110 * tt) + 0.6 * np.sin(2 * np.pi * 164.81 * tt + 0.3))
    drone *= np.minimum(1, tt / 2.5)
    L += drone
    R += drone

    EP01 = ("S01_sky", "S02_quiet", "S03_offkey", "S04_retune", "S05_end")
    if all(k in starts for k in EP01):  # เพลงของ EP01 (สตอรีเดโมได้แค่ลม+โดรน)
        s1, s2, s3, s4, s5 = (starts[k] for k in EP01)

        # S01–S02: วลีเงียบๆ
        phrase = [(0.6, E4), (1.4, D4), (2.0, C4), (2.9, A3)]
        for dt, f in phrase:
            place(ks_pluck(f, 2.5, rng, 0.4), s1 + dt, 0.28, -0.2)
        for dt, f in [(0.5, A3), (1.5, C4), (2.4, E4)]:
            place(ks_pluck(f, 2.5, rng, 0.35), s2 + dt, 0.22, 0.15)

        # S03: โน้ตผิดคีย์ (เพี้ยนขึ้น 60 cents) สองครั้ง
        for dt in (0.15, 0.75):
            place(ks_pluck(cents(G4, 60), 2.2, rng, 0.8), s3 + dt, 0.30, 0.4)
        place(ks_pluck(cents(D4, -45), 2.5, rng, 0.6), s3 + 2.0, 0.22, -0.3)

        # S04: ตั้งสายใหม่ = ไถลจากเพี้ยนเข้า G4 ให้เข้าคีย์ "ตรงเฟรมที่กล้องเครนจอด"
        land = next((mv["t1"] for mv in track["moves"] if mv.get("key_moment")), s4 + 0.8)
        place(ks_pluck(cents(G4, 60), 2.0, rng, 0.7, glide_to=G4), land - 0.6, 0.32, 0.0)
        place(ks_pluck(G4 / 2, 3.0, rng, 0.9), land, 0.30, -0.1)  # เน้นจังหวะจอด
        for dt, f in [(0.2, A4), (0.55, C5), (0.9, A4), (1.4, E4)]:
            place(ks_pluck(f, 2.4, rng, 0.6), land + dt, 0.26, 0.1)

        # S05: ปิดด้วยคอร์ดเปิด
        for k, f in enumerate((A3, E4, A4)):
            place(ks_pluck(f, 3.0, rng, 0.5), s5 + 1.2 + k * 0.05, 0.22, -0.2 + 0.2 * k)

    mix = np.stack([L, R], axis=1)
    # เฟดเข้า/ออก
    fade = np.minimum(1, tt / 0.5) * np.minimum(1, (total - tt) / 1.0)
    mix *= fade[:, None]
    mix *= 0.89 / (np.max(np.abs(mix)) + 1e-9)  # normalize
    pcm = (mix * 32767).astype("<i2")
    with wave.open(out_path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f"[audio] {total:.2f}s stereo -> {out_path}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
