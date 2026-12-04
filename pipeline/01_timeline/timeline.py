#!/usr/bin/env python3
"""ขั้นที่ 1 (Python): แปลงบท story/*.json -> ไทม์ไลน์รายเฟรม (JSON Lines)

ทุกค่าที่ขั้นต่อไปต้องใช้ (กล้อง, ท่าทาง, สีหน้า, ปาก, กะพริบตา, ซับไตเติล, เฟด)
ถูกคำนวณที่นี่ที่เดียว ภาษาอื่นแค่ "อ่านแล้ววาด" ตามค่าที่ได้
"""
import json
import math
import os
import random
import sys

EASE = {
    "linear": lambda x: x,
    "inOutQuad": lambda x: 2 * x * x if x < 0.5 else 1 - (-2 * x + 2) ** 2 / 2,
    "inOutCubic": lambda x: 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2,
    "outCubic": lambda x: 1 - (1 - x) ** 3,
    "inOutSine": lambda x: 0.5 - 0.5 * math.cos(math.pi * x),
    # ยกกล้อง: เร่งช่วงสั้น แล้วชะลอยาวจนจอดนิ่ง (อนุพันธ์เป็นศูนย์ทั้งสองปลาย)
    "craneLand": lambda x: EASE["inOutCubic"](x ** 0.8),
}

CAM_KEYS = ("zoom", "tilt", "crane", "bgZoom")


def camera_at(track, t):
    """กล้องเทคเดียว: เดินมูฟทีละอัน ระหว่างมูฟค้างค่าไว้ (hold)
    คืน (ค่ากล้อง, ชื่อมูฟที่กำลังเคลื่อน หรือ 'hold')"""
    cam = dict(track["start"])
    label = "hold"
    for mv in track["moves"]:
        if t <= mv["t0"]:
            break
        u = min(1.0, (t - mv["t0"]) / (mv["t1"] - mv["t0"]))
        e = EASE[mv.get("ease", "inOutCubic")](u)
        for k, v in mv["to"].items():
            cam[k] = lerp(cam[k], v, e)
        if u < 1.0:
            label = mv["move"]
    return cam, label


def key_moments(track):
    return [(mv["t1"], mv["key_moment"]) for mv in track["moves"] if "key_moment" in mv]

# สีหน้าตั้งต้น: squint = เปลือกตาหน้ากากลดลง, brow = มุมคิ้วโกรธ, smile = มุมปาก
EXPR = {
    "calm":  {"squint": 0.15, "brow": 0.35, "smile": -0.05},
    "glare": {"squint": 0.55, "brow": 1.00, "smile": -0.35},
    "smirk": {"squint": 0.38, "brow": 0.70, "smile": 0.65},
}

THAI_SKIP = set("่้๊๋์ัิีึืุู็ํ")  # วรรณยุกต์/สระบนล่าง ไม่นับเป็นจังหวะปาก

# ───────────── ฟีเจอร์ปรับปรุง (เปิด/ปิดได้ทีละตัว เพื่อเทียบก่อน/หลัง) ─────────────
#   spring   – ผมและโบว์ไทมีสปริง: ตามหลังการหันหัว (follow-through) แล้วแกว่งเกินก่อนนิ่ง
#   acting   – หลักอนิเมชั่น: ท่าเตรียม (anticipation) + เลยเป้า (overshoot) + กะพริบตาตอนหันหัว + moving hold
#   visemes  – ลิปซิงก์ตามเสียงสระ/พยัญชนะไทย (ปิดปาก ม บ ป, อ้า อา, ยิ้มกว้าง อี เอ, ห่อปาก อู โอ)
#   inklight – เส้นขอบนอกหนาขึ้น + rim light จากขอบฟ้า + เงาวาวบนหน้ากากและผม (ทำใน rig.js)
#   ต่อยอด inklight:
#   inkdir   – น้ำหนักเส้นตามทิศแสง (บางด้านสว่าง หนาด้านเงา)
#   boil     – เส้นสั่นแบบวาดมือ (line boil) เปลี่ยนทุก 2 เฟรม
#   bounce   – แสงสะท้อนฟ้าเย็นที่ขอบด้านเงา + เงาบดบัง (AO) ใต้คาง
#   livelight – แสงมีชีวิต: ดวงอาทิตย์ลดต่ำตามเวลา + แสงหยกจากตาสาดบนใบหน้าตอนจังหวะสำคัญ
FEATURE_NAMES = ("spring", "acting", "visemes", "inklight", "inkdir", "boil", "bounce", "livelight")


def resolve_features(story):
    feats = dict.fromkeys(FEATURE_NAMES, False)
    feats.update(story.get("features", {}))
    env = os.environ.get("RIG_FEATURES")  # เช่น "spring,visemes" | "all" | "none"
    if env is not None:
        on = {x.strip() for x in env.split(",") if x.strip()}
        feats = {k: ("all" in on or k in on) for k in FEATURE_NAMES}
    return feats


def ease_acting(x):
    """easeInOutBack: ถอยไปทางตรงข้ามนิดหนึ่งก่อน (anticipation) แล้วเลยเป้า (overshoot) ก่อนเข้าที่"""
    c = 1.70158 * 1.525
    if x < 0.5:
        return ((2 * x) ** 2 * ((c + 1) * 2 * x - c)) / 2
    return ((2 * x - 2) ** 2 * ((c + 1) * (2 * x - 2) + c) + 2) / 2


class Spring:
    """สปริงหน่วง (semi-implicit Euler) ใช้ทำ secondary motion"""

    def __init__(self, k, c, x0):
        self.k, self.c, self.x, self.v = k, c, x0, 0.0

    def step(self, target, dt, sub=6):
        h = dt / sub
        for _ in range(sub):
            self.v += (-self.k * (self.x - target) - self.c * self.v) * h
            self.x += self.v * h
        return self.x - target  # ระยะที่ตามหลังเป้า


# ── วิซีม (รูปปาก) สำหรับภาษาไทย: (อ้า, กว้าง, ห่อ) ──
VIS = {"A": (1.0, 1.0, 0.0), "E": (0.38, 1.3, 0.0), "O": (0.62, 0.62, 1.0),
       "C": (0.5, 1.0, 0.1), "M": (0.0, 0.92, 0.0), "F": (0.12, 1.05, 0.0), "rest": (0.0, 1.0, 0.0)}
BILABIAL, LABIODENT = set("มบปพภผ"), set("ฟฝ")
LEAD_VOWEL = {"เ": "E", "แ": "E", "โ": "O", "ไ": "A", "ใ": "A"}
POST_VOWEL = {"า": "A", "ะ": "A", "ำ": "A", "ั": "A", "ิ": "E", "ี": "E", "ึ": "E", "ื": "E", "ุ": "O", "ู": "O"}
TONE = set("่้๊๋์็ํ")


def viseme_track(text, rng):
    """แยกพยางค์แบบหยาบจากตัวอักษรไทย คืน beats พร้อมรูปปากพยัญชนะต้น + สระ"""
    beats, t, pending = [], 0.0, None
    prev_cons = False
    for ch in text:
        if ch in TONE:
            continue
        if ch == ".":
            t += 0.12; pending = None; prev_cons = False; continue
        if ch == " ":
            t += 0.08; prev_cons = False; continue
        if ch in LEAD_VOWEL:
            pending = LEAD_VOWEL[ch]; continue
        if ch in POST_VOWEL and beats:
            beats[-1]["vowel"] = POST_VOWEL[ch]
            if ch in "าำ":
                beats[-1]["dur"] += 0.03; t += 0.03
            continue
        if ch in "อว" and prev_cons and beats and beats[-1]["vowel"] is None:
            beats[-1]["vowel"] = "O"; continue
        dur = 0.075 + rng.random() * 0.03
        cons = "M" if ch in BILABIAL else "F" if ch in LABIODENT else "C"
        beats.append({"start": t, "dur": dur, "amp": 0.6 + rng.random() * 0.4, "cons": cons, "vowel": pending})
        pending, prev_cons = None, True
        t += dur
    return beats, t


def viseme_at(beats, local):
    for b in beats:
        span = b["dur"] * 1.5
        if b["start"] <= local <= b["start"] + span:
            x = (local - b["start"]) / span
            key = b["cons"] if (x < 0.3 and b["cons"] in "MF") else (b["vowel"] or "C")
            o, w, r = VIS[key]
            env = math.sin(math.pi * min(1.0, x * 1.15)) ** 0.5
            return o * b["amp"] * env, w, r
    return VIS["rest"]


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
    feats = resolve_features(story)

    # เตรียมช่วงเวลาของแต่ละช็อต
    t0, shots = 0.0, []
    for s in story["shots"]:
        s = dict(s)
        s["t0"], s["t1"] = t0, t0 + s["duration"]
        if "line" in s:
            s["_beats"], s["_speech_len"] = speech_track(s["line"]["text"], rng)
            s["_vis"], _ = viseme_track(s["line"]["text"], random.Random(story.get("seed", 0)))
        shots.append(s)
        t0 = s["t1"]
    total = t0
    n_frames = int(round(total * fps))

    def pose_of(s):
        p = dict(EXPR[s["pose"]["expr"]])
        p["turn"] = s["pose"]["turn"]
        p["lookDown"] = s["pose"]["lookDown"]
        return p

    track = story.get("camera_track")
    moments = key_moments(track) if track else []

    BLEND = 0.7 if feats["acting"] else 0.45  # วินาทีที่ใช้เปลี่ยนท่าระหว่างช็อต
    dt = 1.0 / fps
    first = pose_of(shots[0])
    # สปริง: โคนผม (แข็ง) / ปลายผม (อ่อน กว่าจะนิ่งช้ากว่า) / แนวตั้งตามการก้มเงย
    sp_root = Spring(140, 15, first["turn"])
    sp_tip = Spring(50, 5.5, first["turn"])
    sp_y = Spring(90, 9, first["lookDown"])
    mouth_state = [0.0, 1.0, 0.0]
    out = open(out_path, "w", encoding="utf-8")
    for f in range(n_frames):
        t = f / fps
        idx = next(i for i, s in enumerate(shots) if t < s["t1"] or i == len(shots) - 1)
        s = shots[idx]
        local = t - s["t0"]
        u = min(1.0, local / s["duration"])

        if track:
            cam, move = camera_at(track, t)
        else:  # รูปแบบเดิม: กล้องรายช็อต
            c = s["camera"]
            e = EASE[c.get("ease", "linear")](u)
            cam = {"zoom": lerp(c["from"]["zoom"], c["to"]["zoom"], e),
                   "tilt": lerp(c["from"]["tilt"], c["to"]["tilt"], e), "crane": 0.0, "bgZoom": 1.0}
            move = s["id"]

        # จังหวะสำคัญตรงเฟรมที่กล้องจอด: ตาเรืองแสงวาบ + ลมกระโชก
        flash, gust = 0.0, 0.0
        for tk, kind in moments:
            d = t - tk
            if kind == "eye_flash":
                if -0.12 <= d < 0:
                    flash = max(flash, smoothstep(-0.12, 0.0, d))
                elif d >= 0:
                    flash = max(flash, math.exp(-d / 0.45))
                gust = max(gust, math.exp(-((d + 0.1) / 0.5) ** 2))

        # ท่าทาง: ผสมกับช็อตก่อนหน้าช่วงต้นช็อต
        pose = pose_of(s)
        if idx > 0 and local < BLEND:
            prev = pose_of(shots[idx - 1])
            k = ease_acting(local / BLEND) if feats["acting"] else smoothstep(0, BLEND, local)
            pose = {key: lerp(prev[key], pose[key], k) for key in pose}
        if feats["acting"]:
            # moving hold: ตัวละครไม่เคยนิ่งสนิท ส่ายศีรษะเล็กน้อยแบบไม่เป็นจังหวะ
            pose["turn"] += 0.018 * math.sin(t * 1.3) + 0.01 * math.sin(t * 2.9 + 1.0)
            pose["lookDown"] += 0.014 * math.sin(t * 1.7 + 2.0)

        # กะพริบตา: ปิดเร็ว เปิดช้า
        blink = 0.0
        blinks = list(s.get("blinks", []))
        if feats["acting"] and idx > 0 and abs(pose_of(s)["turn"] - pose_of(shots[idx - 1])["turn"]) > 0.15:
            blinks.append(0.12)  # กะพริบตาตอนหันหัว ทำให้ดูเป็นธรรมชาติ
        for b in blinks:
            d = local - b
            if 0 <= d < 0.06:
                blink = d / 0.06
            elif 0.06 <= d < 0.18:
                blink = 1 - (d - 0.06) / 0.12

        # บทพูด + ปาก + ซับไตเติล
        mouth, subtitle, sub_alpha = 0.0, "", 0.0
        vis = VIS["rest"]
        if "line" in s:
            ls = local - s["line"]["at"]
            mouth = mouth_at(s["_beats"], ls)
            vis = viseme_at(s["_vis"], ls)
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

        extra = {}
        if feats["visemes"]:
            # coarticulation: รูปปากไหลต่อกันแทนการกระโดด
            a = 1 - math.exp(-dt / 0.03)
            mouth_state = [m + (v - m) * a for m, v in zip(mouth_state, vis)]
            mouth = mouth_state[0]
            extra.update(mouthW=mouth_state[1], mouthRound=mouth_state[2])
        if feats["spring"]:
            lr = sp_root.step(pose["turn"], dt)
            lt = sp_tip.step(pose["turn"], dt)
            ly = sp_y.step(pose["lookDown"], dt)
            extra.update(hairLagRoot=lr * 90, hairLagTip=lt * 90, hairLagY=ly * 60, bowRot=lr * 25)

        frame = {
            "f": f, "t": round(t, 4), "shot": s["id"],
            "zoom": cam["zoom"], "tilt": cam["tilt"], "crane": cam["crane"], "bgZoom": cam["bgZoom"],
            "move": move, "eyeFlash": flash,
            "turn": pose["turn"], "lookDown": pose["lookDown"],
            "squint": pose["squint"], "brow": pose["brow"], "smile": pose["smile"],
            "mouth": mouth, "blink": blink,
            "wind": 0.6 + 0.4 * math.sin(t * 0.9) * math.sin(t * 2.3 + 1.0) + 0.9 * gust,
            "windPhase": t * 2 * math.pi * 0.55,
            "breath": math.sin(t * 2 * math.pi / 3.6),
            "dusk": t / total,
            "cloudScroll": t * 14.0,          # พิกเซลต่อวินาที (ชั้นเมฆหลัก)
            "subtitle": subtitle, "subAlpha": sub_alpha, **extra,
            "card": card, "cardAlpha": card_alpha,
            "fade": fade,
        }
        out.write(json.dumps(frame, ensure_ascii=False) + "\n")
    out.close()

    meta = {"fps": fps, "frames": n_frames, "width": story["width"],
            "height": story["height"], "seed": story.get("seed", 0),
            "duration": total, "title": story["title"], "features": feats,
            "camera_moves": [{k: mv[k] for k in ("move", "t0", "t1")} for mv in (track or {}).get("moves", [])]}
    json.dump(meta, open(out_path.replace(".jsonl", ".meta.json"), "w"), ensure_ascii=False)
    on = ",".join(k for k, v in feats.items() if v) or "none"
    print(f"[timeline] {n_frames} frames, {total:.2f}s @ {fps}fps, features={on} -> {out_path}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
