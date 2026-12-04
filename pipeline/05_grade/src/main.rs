//! ขั้นที่ 5 (Rust): เกรดสีแบบ "ฟิล์มยามค่ำ" ให้เหมือนภาพอ้างอิง
//! อ่าน RGB ดิบจาก stdin ทีละเฟรม -> เกรด -> เขียน RGB ดิบออก stdout (ส่งต่อ ffmpeg)
//!
//! 1) ลดความอิ่มสีเล็กน้อย  2) split-tone: เงาอมน้ำเงินม่วง / ไฮไลต์อมอุ่น
//! 3) S-curve คอนทราสต์      4) ฮาเลชั่นรอบจุดสว่าง (ตาหน้ากากเรืองแสง)
//! 5) วิกเน็ตต์              6) ฟิล์มเกรนแบบกำหนดผลได้ (seed + frame)
//!
//! run: grade <width> <height> <seed>  < in.rgb  > out.rgb
use std::io::{self, BufReader, BufWriter, Read, Write};

fn hash(x: u32, y: u32, f: u32, seed: u32) -> f32 {
    let mut h = x
        .wrapping_mul(0x8da6_b343)
        ^ y.wrapping_mul(0xd816_3841)
        ^ f.wrapping_mul(0xcb1a_b31f)
        ^ seed.wrapping_mul(0x9e37_79b9);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2c1b_3c6d);
    h ^= h >> 12;
    (h & 0xffff) as f32 / 65535.0
}

fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// เบลอแบบกล่องสองรอบ (แยกแกน) บนภาพความสว่างย่อขนาด ใช้ทำฮาเลชั่น
fn box_blur(src: &[f32], w: usize, h: usize, r: usize) -> Vec<f32> {
    let mut tmp = vec![0.0; w * h];
    let mut dst = vec![0.0; w * h];
    let norm = 1.0 / (2 * r + 1) as f32;
    for y in 0..h {
        for x in 0..w {
            let mut s = 0.0;
            for k in 0..=2 * r {
                let xx = (x + k).saturating_sub(r).min(w - 1);
                s += src[y * w + xx];
            }
            tmp[y * w + x] = s * norm;
        }
    }
    for y in 0..h {
        for x in 0..w {
            let mut s = 0.0;
            for k in 0..=2 * r {
                let yy = (y + k).saturating_sub(r).min(h - 1);
                s += tmp[yy * w + x];
            }
            dst[y * w + x] = s * norm;
        }
    }
    dst
}

fn main() -> io::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 4 {
        eprintln!("usage: grade W H seed < in.rgb > out.rgb");
        std::process::exit(1);
    }
    let w: usize = args[1].parse().unwrap();
    let h: usize = args[2].parse().unwrap();
    let seed: u32 = args[3].parse().unwrap();

    let mut input = BufReader::with_capacity(1 << 22, io::stdin().lock());
    let mut output = BufWriter::with_capacity(1 << 22, io::stdout().lock());
    let mut frame = vec![0u8; w * h * 3];
    let (sw, sh) = (w / 4, h / 4);
    let mut f: u32 = 0;

    loop {
        match input.read_exact(&mut frame) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e),
        }

        // แผนที่จุดสว่างย่อส่วน 1/4 สำหรับฮาเลชั่น
        let mut bright = vec![0.0f32; sw * sh];
        for y in 0..sh {
            for x in 0..sw {
                let i = ((y * 4) * w + x * 4) * 3;
                let l = (0.2126 * frame[i] as f32 + 0.7152 * frame[i + 1] as f32 + 0.0722 * frame[i + 2] as f32) / 255.0;
                bright[y * sw + x] = smoothstep(0.82, 1.0, l);
            }
        }
        let glow = box_blur(&box_blur(&bright, sw, sh, 3), sw, sh, 3);

        for y in 0..h {
            for x in 0..w {
                let i = (y * w + x) * 3;
                let mut c = [
                    frame[i] as f32 / 255.0,
                    frame[i + 1] as f32 / 255.0,
                    frame[i + 2] as f32 / 255.0,
                ];
                let l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
                // 1) desaturate 12%
                for ch in c.iter_mut() {
                    *ch = l + (*ch - l) * 0.88;
                }
                // 2) split-tone
                let shadow = 1.0 - smoothstep(0.0, 0.45, l);
                let high = smoothstep(0.55, 1.0, l);
                c[0] += -0.010 * shadow + 0.025 * high;
                c[1] += -0.004 * shadow + 0.012 * high;
                c[2] += 0.030 * shadow - 0.010 * high;
                // 3) S-curve + ยกเงาดำขึ้นนิดให้เป็นสีฟิล์ม
                for ch in c.iter_mut() {
                    let v = ch.clamp(0.0, 1.0);
                    let s = v * v * (3.0 - 2.0 * v);
                    *ch = 0.035 + (v + (s - v) * 0.35) * 0.95;
                }
                // 4) halation (อมเขียวหยกจางๆ จากตาเรืองแสง)
                let g = glow[(y / 4).min(sh - 1) * sw + (x / 4).min(sw - 1)];
                c[0] += g * 0.10;
                c[1] += g * 0.16;
                c[2] += g * 0.12;
                // 5) vignette
                let nx = x as f32 / w as f32 - 0.5;
                let ny = y as f32 / h as f32 - 0.5;
                let v = 1.0 - smoothstep(0.35, 0.85, (nx * nx * 1.2 + ny * ny * 1.6).sqrt()) * 0.45;
                // 6) grain (แรงในโทนกลาง)
                let n = (hash(x as u32, y as u32, f, seed) + hash(x as u32 + 7, y as u32 + 3, f, seed) - 1.0) * 0.045;
                let mid = 1.0 - (l - 0.5).abs() * 1.2;
                for ch in c.iter_mut() {
                    *ch = (*ch * v + n * mid).clamp(0.0, 1.0);
                }
                frame[i] = (c[0] * 255.0 + 0.5) as u8;
                frame[i + 1] = (c[1] * 255.0 + 0.5) as u8;
                frame[i + 2] = (c[2] * 255.0 + 0.5) as u8;
            }
        }
        output.write_all(&frame)?;
        f += 1;
    }
    output.flush()?;
    eprintln!("[grade] {} frames graded", f);
    Ok(())
}
