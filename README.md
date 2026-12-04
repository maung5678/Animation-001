# พิณเขียว — Animation-001

อนิเมชั่นการ์ตูนเล่าเรื่องที่**สร้างจากโค้ดทั้งหมด** โดยใช้หลายภาษาทำงานร่วมกัน
ได้แก่ Python, C, JavaScript/SVG, Go, Rust, Bash และ ffmpeg

![frames](docs/ep01_frames.png)

- 🎬 พรีวิว EP01: [`docs/ep01_preview.mp4`](docs/ep01_preview.mp4)
- 🧑‍🎨 Model sheet: [`docs/model_sheet.png`](docs/model_sheet.png)
- 📐 สไตล์ไกด์ (แตกองค์ประกอบจากภาพอ้างอิง): [`docs/STYLE_GUIDE.md`](docs/STYLE_GUIDE.md)
- 🗺️ แผนการผลิตและโรดแมป: [`docs/PLAN.md`](docs/PLAN.md)
- 🧪 แนวทางปรับปรุงตัวละคร/อนิเมชั่น (เทียบก่อน|หลัง): [`docs/IMPROVEMENTS.md`](docs/IMPROVEMENTS.md)
- 🎥 กล้องเทคเดียว (pull back → dolly zoom → crane up + land): `story/ep01.json` → `camera_track`

## รันอย่างไร

ต้องมี: `python3` (มี numpy), `cc`, `node` + `playwright` (Chromium), `go`, `cargo`, `ffmpeg`

```bash
./render.sh                      # ใช้ story/ep01.json แล้วได้ไฟล์ out/ep01.mp4 (ใช้เวลาประมาณ 1 นาที)
./render.sh story/ep02.json out/ep02.mp4
node pipeline/03_character/sheet.js docs/model_sheet.png   # สร้าง model sheet ใหม่
```

## โครงสร้าง

```
story/ep01.json                  บท: ช็อต กล้อง สีหน้า บทพูด การ์ด
pipeline/01_timeline/timeline.py Python  บทเป็นค่ารายเฟรม (easing, กะพริบตา, ลิปซิงก์ไทย)
pipeline/02_sky/sky.c            C       ท้องฟ้าและเมฆแบบ procedural
pipeline/03_character/rig.js     JS      ริก SVG ของพิณเขียว + แรสเตอร์ด้วย Chromium
pipeline/04_composite/main.go    Go      คอมโพสิตแบบ parallax หลายเธรด
pipeline/05_grade/src/main.rs    Rust    เกรดสีฟิล์ม ฮาเลชั่น เกรน วิกเน็ตต์
pipeline/06_audio/score.py       Python  ซาวด์พิณ Karplus-Strong + ลม
render.sh                        Bash    ร้อยทุกขั้นเข้าด้วยกันแล้วส่งให้ ffmpeg
```

## หมายเหตุเรื่องลิขสิทธิ์

ภาพอ้างอิงใช้เพื่อศึกษา**ภาษาภาพ**เท่านั้น ได้แก่ cel-shading แสงข้าง หน้ากากตาขาว ทักซิโด้ และโทนฟ้ายามค่ำ
ตัวละคร "พิณเขียว" ออกแบบใหม่ทั้งหมด มีชื่อ ธีมดนตรีพิณ สีประจำตัวหยก และเข็มกลัดรูปพิณเป็นของตัวเอง
ไม่ได้ลอกตัวละครที่มีลิขสิทธิ์
