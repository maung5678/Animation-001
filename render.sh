#!/usr/bin/env bash
# ขั้นที่ 7 (Bash + ffmpeg): ร้อยทุกภาษาเข้าด้วยกันแล้วเข้ารหัสเป็นวิดีโอ
#
#   story.json ─▶ Python(timeline) ─▶ frames.jsonl ─┬─▶ JS(rig) ─▶ char/*.png ─┐
#                                                   │                          ▼
#   C(sky) ─▶ sky_far.ppm + clouds.pam ────────────────────────▶ Go(composite) ─▶ Rust(grade) ─▶ ffmpeg ─▶ MP4
#   Python(score) ─▶ audio.wav ────────────────────────────────────────────────────────────────────┘
#
# usage: ./render.sh [story.json] [out.mp4]
set -euo pipefail
cd "$(dirname "$0")"

STORY=${1:-story/ep01.json}
OUT=${2:-out/ep01.mp4}
B=out/build; L=out/layers; CH=out/layers/char
mkdir -p "$B" "$L" "$CH"

meta() { python3 -c "import json,sys;print(json.load(open('out/frames.meta.json'))['$1'])"; }

echo "── 1/6 Python: timeline"
python3 pipeline/01_timeline/timeline.py "$STORY" out/frames.jsonl
W=$(meta width); H=$(meta height); FPS=$(meta fps); SEED=$(meta seed)

echo "── 2/6 C: sky + clouds"
cc -O2 -Wall -o "$B/sky" pipeline/02_sky/sky.c -lm
"$B/sky" $((W * 2 + 40)) $((H * 2 + 60)) "$SEED" "$L"

echo "── 3/6 JavaScript: character rig (Chromium raster)"
rm -f "$CH"/*.png
node pipeline/03_character/rig.js out/frames.jsonl out/frames.meta.json "$CH"

echo "── 4/6 Python: soundtrack"
python3 pipeline/06_audio/score.py "$STORY" out/audio.wav

echo "── 5/6 Go + Rust: build"
(cd pipeline/04_composite && go build -o "../../$B/composite" .)
(cd pipeline/05_grade && cargo build --release -q && cp target/release/grade "../../$B/grade")

echo "── 6/6 Go composite │ Rust grade │ ffmpeg encode"
"$B/composite" out/frames.jsonl out/frames.meta.json "$L" "$CH" \
  | "$B/grade" "$W" "$H" "$SEED" \
  | ffmpeg -v error -y -f rawvideo -pix_fmt rgb24 -s "${W}x${H}" -r "$FPS" -i - \
      -i out/audio.wav -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p \
      -c:a aac -b:a 192k -shortest -movflags +faststart "$OUT"

echo "✔ done: $OUT"
