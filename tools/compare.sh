#!/usr/bin/env bash
# เรนเดอร์เดโมเทียบ "ก่อน | หลัง" ของฟีเจอร์ปรับปรุงตัวละคร/อนิเมชั่นทีละตัว
# usage: tools/compare.sh <name> <story.json> <features> [label] [before-features]
#   เช่น  tools/compare.sh spring story/demos/motion.json spring "ผมมีสปริง"
set -euo pipefail
cd "$(dirname "$0")/.."
NAME=$1; STORY=$2; FEATS=$3; LABEL=${4:-$3}; BEFORE=${5:-none}
D=out/demos; mkdir -p "$D" docs/improvements
RIG_FEATURES="$BEFORE" ./render.sh "$STORY" "$D/${NAME}_before.mp4" >/dev/null 2>&1
RIG_FEATURES="$FEATS" ./render.sh "$STORY" "$D/${NAME}_after.mp4"  >/dev/null 2>&1
FONT=$(fc-match -f '%{file}' 'Loma:bold')
TXT="fontfile=$FONT:fontsize=30:fontcolor=white:borderw=4:bordercolor=black:x=20:y=18"
ffmpeg -v error -y -i "$D/${NAME}_before.mp4" -i "$D/${NAME}_after.mp4" -filter_complex \
  "[0:v]scale=960:-2,drawtext=text='ก่อน${BEFORE_LABEL:-}':$TXT[a];[1:v]scale=960:-2,drawtext=text='หลัง — $LABEL':$TXT[b];[a][b]hstack[v]" \
  -map "[v]" -map 1:a -c:v libx264 -crf 24 -preset slow -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart \
  "docs/improvements/${NAME}.mp4"
echo "✔ docs/improvements/${NAME}.mp4"
