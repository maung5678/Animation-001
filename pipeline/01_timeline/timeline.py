#!/usr/bin/env python3
"""ขั้นที่ 1 (Python): แปลงบท story/*.json -> ไทม์ไลน์รายเฟรม (JSON Lines)

ทุกค่าที่ขั้นต่อไปต้องใช้ (กล้อง, ท่าทาง, สีหน้า, ปาก, กะพริบตา, ซับไตเติล, เฟด)
ถูกคำนวณที่นี่ที่เดียว ภาษาอื่นแค่ "อ่านแล้ววาด" ตามค่าที่ได้
"""
import json
import math
import random
import sys

EASE = {
    "linear": lambda x: x,
    "inOutQuad": lambda x: 2 * x * x if x < 0.5 else 1 - (-2 * x + 2) ** 2 / 2,
    "inOutCubic": lambda x: 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2,
    "outCubic": lambda x: 1 - (1 - x) ** 3,
}

# สีหน้าตั้งต้น: squint = เปลือกตาหน้ากากลดลง, brow = มุมคิ้วโกรธ, smile = มุมปาก
EXPR = {
    "calm":  {"squint": 0.15, "brow": 0.35, "smile": -0.05},
    "glare": {"squint": 0.55, "brow": 1.00, "smile": -0.35},
    "smirk": {"squint": 0.38, "brow": 0.70, "smile": 0.65},
}

THAI_SKIP = set("่้๊๋์ัิีึืุู็ํ")  # วรรณยุกต์/สระบนล่าง ไม่นับเป็นจังหวะปาก


def smoothstep(a, b, x):
    if b == a:
        return 1.0 if x >= b else 0.0
    x = min(1.0, max(0.0, (x - a) / (b - a)))
    return x * x * (3 - 2 * x)


def lerp(a, b, t):
    return a + (b - a) * t


def speech_track(text, rng):
    """คืน list ของ (เวลาเริ่ม, ความยาว, ความกว้างปาก) แบบหยาบจากตัวอักษร"""
    beats, t = [], 0.0
    for ch in text:
        if ch in THAI_SKIP:
            continue
        if ch == ".":
            t += 0.12
            continue
        if ch == " ":
            t += 0.08
            continue
        dur = 0.075 + rng.random() * 0.03
        beats.append((t, dur, 0.45 + rng.random() * 0.55))
        t += dur
    return beats, t


def mouth_at(beats, local):
    v = 0.0
    for start, dur, amp in beats:
        if start <= local <= start + dur * 1.6:
            x = (local - start) / (dur * 1.6)
            v = max(v, amp * math.sin(math.pi * x))
    return v


def main(story_path, out_path):
    story = json.load(open(story_path, encoding="utf-8"))
    fps = story["fps"]
    rng = random.Random(story.get("seed", 0))

    # เตรียมช่วงเวลาของแต่ละช็อต
    t0, shots = 0.0, []
    for s in story["shots"]:
        s = dict(s)
        s["t0"], s["t1"] = t0, t0 + s["duration"]
        if "line" in s:
            s["_beats"], s["_speech_len"] = speech_track(s["line"]["text"], rng)
        shots.append(s)
        t0 = s["t1"]
    total = t0
    n_frames = int(round(total * fps))

    def pose_of(s):
        p = dict(EXPR[s["pose"]["expr"]])
        p["turn"] = s["pose"]["turn"]
        p["lookDown"] = s["pose"]["lookDown"]
        return p

    BLEND = 0.45  # วินาทีที่ใช้เปลี่ยนท่าระหว่างช็อต
    out = open(out_path, "w", encoding="utf-8")
    for f in range(n_frames):
        t = f / fps
        idx = next(i for i, s in enumerate(shots) if t < s["t1"] or i == len(shots) - 1)
        s = shots[idx]
        local = t - s["t0"]
        u = min(1.0, local / s["duration"])

        cam = s["camera"]
        e = EASE[cam.get("ease", "linear")](u)
        zoom = lerp(cam["from"]["zoom"], cam["to"]["zoom"], e)
        tilt = lerp(cam["from"]["tilt"], cam["to"]["tilt"], e)

        # ท่าทาง: ผสมกับช็อตก่อนหน้าช่วงต้นช็อต
        pose = pose_of(s)
        if idx > 0 and local < BLEND:
            prev = pose_of(shots[idx - 1])
            k = smoothstep(0, BLEND, local)
            pose = {key: lerp(prev[key], pose[key], k) for key in pose}

        # กะพริบตา: ปิดเร็ว เปิดช้า
        blink = 0.0
        for b in s.get("blinks", []):
            d = local - b
            if 0 <= d < 0.06:
                blink = d / 0.06
            elif 0.06 <= d < 0.18:
                blink = 1 - (d - 0.06) / 0.12

        # บทพูด + ปาก + ซับไตเติล
        mouth, subtitle, sub_alpha = 0.0, "", 0.0
        if "line" in s:
            ls = local - s["line"]["at"]
            mouth = mouth_at(s["_beats"], ls)
            end = s["_speech_len"] + 1.1
            if -0.15 <= ls <= end:
                subtitle = s["line"]["text"]
                sub_alpha = smoothstep(-0.15, 0.1, ls) * (1 - smoothstep(end - 0.3, end, ls))

        # การ์ดชื่อเรื่อง
        card, card_alpha = None, 0.0
        for key in ("title_card", "end_card"):
            if key in s:
                c = s[key]
                a_in = smoothstep(c["in"], c["in"] + 0.6, local)
                a_out = 1 - smoothstep(c.get("out", 1e9), c.get("out", 1e9) + 0.6, local)
                card_alpha = a_in * a_out
                card = {"text": c["text"], "sub": c["sub"], "kind": key}

        fade = 0.0
        if "fade_out" in s:
            fade = smoothstep(s["fade_out"]["start"], s["fade_out"]["end"], local)
        fade = max(fade, 1 - smoothstep(0.0, 0.5, t))  # เฟดเข้าตอนเริ่ม

        frame = {
            "f": f, "t": round(t, 4), "shot": s["id"],
            "zoom": zoom, "tilt": tilt,
            "turn": pose["turn"], "lookDown": pose["lookDown"],
            "squint": pose["squint"], "brow": pose["brow"], "smile": pose["smile"],
            "mouth": mouth, "blink": blink,
            "wind": 0.6 + 0.4 * math.sin(t * 0.9) * math.sin(t * 2.3 + 1.0),
            "windPhase": t * 2 * math.pi * 0.55,
            "breath": math.sin(t * 2 * math.pi / 3.6),
            "cloudScroll": t * 14.0,          # พิกเซลต่อวินาที (ชั้นเมฆหลัก)
            "subtitle": subtitle, "subAlpha": sub_alpha,
            "card": card, "cardAlpha": card_alpha,
            "fade": fade,
        }
        out.write(json.dumps(frame, ensure_ascii=False) + "\n")
    out.close()

    meta = {"fps": fps, "frames": n_frames, "width": story["width"],
            "height": story["height"], "seed": story.get("seed", 0),
            "duration": total, "title": story["title"]}
    json.dump(meta, open(out_path.replace(".jsonl", ".meta.json"), "w"), ensure_ascii=False)
    print(f"[timeline] {n_frames} frames, {total:.2f}s @ {fps}fps -> {out_path}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
