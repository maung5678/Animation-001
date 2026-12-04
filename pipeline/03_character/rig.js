// ขั้นที่ 3 (JavaScript): ริกตัวละคร "พิณเขียว" แบบเวกเตอร์ SVG
// อ่านค่ารายเฟรมจาก frames.jsonl -> สร้าง SVG -> ใช้ Chromium (Playwright)
// แรสเตอร์เป็น PNG พื้นหลังโปร่งใส ให้ขั้น Go นำไปซ้อนกับท้องฟ้า
//
// run: node rig.js <frames.jsonl> <meta.json> <outdir> [--only N] [--svg]
'use strict';
const fs = require('fs');
const path = require('path');

// ───────────────────────── พาเลตต์ (ดู docs/STYLE_GUIDE.md) ─────────────────────────
const C = {
  ink: '#0b0b10',
  skinLit: '#d9b49b', skinShade: '#7d6463', skinDeep: '#5a4549',
  hair: '#111118', hairRim: '#3a4258',
  jade: '#38b07c', jadeDeep: '#1d5e43', jadeGlow: '#8ff0c0',
  eye: '#f3f7f1',
  suit: '#121218', suitRim: '#33354a', lapel: '#1a1b24',
  shirt: '#d6d6dc', shirtShade: '#8f909e',
  gold: '#c9a35a',
};

const f2 = (n) => Math.round(n * 100) / 100;
// ฟีเจอร์ที่เปิดอยู่ (มาจาก meta.features ที่ timeline.py เขียนไว้) — ดู docs/IMPROVEMENTS.md
let FEAT = {};
const setFeatures = (f) => { FEAT = f || {}; };
const lerp = (a, b, t) => a + (b - a) * t;

// การหันหน้าแบบ 2.5 มิติ: ฟีเจอร์เลื่อนตาม turn และด้านที่หันออกจะถูกบีบ
function makeProj(turn, lookDown) {
  const fx = turn * 30;
  return (x, y) => {
    const away = x * turn > 0; // ด้านที่หันออกจากกล้อง
    const k = away ? 1 - 0.32 * Math.abs(turn) : 1 + 0.08 * Math.abs(turn);
    return [f2(fx + x * k), f2(y + lookDown * 7)];
  };
}

// แปลงจุดชุดหนึ่งเป็นพาธ โดยเส้นระหว่างจุดเป็นโค้งที่ดันออกตาม bow
function spikyPath(pts, bow) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const nx = -(y1 - y0), ny = x1 - x0;
    const len = Math.hypot(nx, ny) || 1;
    const b = (pts[i][2] ?? bow);
    d += ` Q${f2(mx + (nx / len) * b)},${f2(my + (ny / len) * b)} ${f2(x1)},${f2(y1)}`;
  }
  return d + ' Z';
}

// ───────────────────────── ส่วนประกอบ ─────────────────────────
function hair(fr, P) {
  // [x, y, isTip] ในพิกัดศีรษะ – ปัดไปทางขวาบนเหมือนต้องลม
  const raw = [
    [-82, 18, 0], [-100, -36, 1], [-84, -62, 0], [-122, -112, 1], [-72, -112, 0],
    [-66, -192, 1], [-28, -142, 0], [18, -212, 1], [34, -152, 0], [118, -186, 1],
    [82, -124, 0], [176, -116, 1], [104, -82, 0], [158, -38, 1], [88, -40, 0],
    [84, 4, 0],
    // ผมหน้าม้า (จากขวาไปซ้าย)
    [60, -56, 0], [44, -20, 1], [22, -54, 0], [-2, -26, 1], [-22, -58, 0],
    [-48, -24, 1], [-62, -52, 0], [-80, -10, 1],
  ];
  let tipIdx = 0;
  const pts = raw.map(([x, y, tip]) => {
    let wx = 0, wy = 0;
    if (tip) {
      const lift = Math.max(0, -y) / 200; // ปลายที่สูงกว่าแกว่งมากกว่า
      wx = fr.wind * (6 + 10 * lift) * Math.sin(fr.windPhase + tipIdx * 0.9);
      wy = fr.wind * 3 * Math.cos(fr.windPhase * 1.3 + tipIdx);
      // secondary motion: โคนผมตามหลังหัวนิดเดียว ปลายผมสูงๆ ตามหลังมากและแกว่งนานกว่า
      wx += (fr.hairLagRoot ?? 0) * 0.35 * (1 - lift) + (fr.hairLagTip ?? 0) * (0.25 + 0.75 * lift);
      wy += (fr.hairLagY ?? 0) * (0.3 + lift);
      tipIdx++;
    }
    const [px, py] = P(x * 0.92 + wx, (y < -40 ? -40 + (y + 40) * 0.82 : y) + wy);
    return [px, py, tip ? 0 : 6];
  });
  const body = spikyPath(pts, 6);
  // ไฮไลต์ขอบขวา (rim light) + ปอยผมสีหยก (อยู่ในก้อนผม)
  const sw = fr.wind * 4 * Math.sin(fr.windPhase + 4) + (fr.hairLagTip ?? 0) * 0.8;
  const q = (x, y) => P(x * 0.92, -40 + (y + 40) * 0.82).join(',');
  const streak = `M${q(30, -140)} Q${q(70, -168)} ${q(108 + sw, -178)} Q${q(76, -150)} ${q(52, -132)} Z`;
  const rim = `M${q(96, -50)} Q${q(130, -60)} ${q(146, -44)} M${q(100, -92)} Q${q(140, -104)} ${q(162, -112)}`;
  return `
    <path d="${body}" fill="${C.hair}" stroke="${C.ink}" stroke-width="2" stroke-linejoin="round"/>
    <path d="${rim}" fill="none" stroke="${C.hairRim}" stroke-width="3" stroke-linecap="round" opacity=".8"/>
    <path d="${streak}" fill="url(#jadeHair)"/>
    ${FEAT.inklight ? hairShine(q) : ''}`;
}

// แถบเงาวาวบนผมแบบการ์ตูน (inklight)
function hairShine(q) {
  const pts = [[-46, -118], [-30, -128], [-14, -116], [4, -130], [22, -117], [44, -132], [70, -122],
    [64, -114], [42, -122], [24, -108], [6, -120], [-12, -106], [-30, -118], [-44, -110]];
  return `<path d="M${pts.map(([x, y]) => q(x, y)).join(' L')} Z" fill="${C.hairRim}" opacity=".38"/>`;
}

// ปากแบบวิซีม: กว้าง/แคบ + ห่อปาก + ฟันบน + ริมฝีปากล่าง (visemes)
function visemeMouth(fr, P) {
  const sm = fr.smile, op = Math.max(0, fr.mouth), w = fr.mouthW, rd = fr.mouthRound;
  const half = 15 * w * (1 - 0.35 * rd);
  const cy = 66 - sm * 2;
  const [lx, ly] = P(2 - half, cy + Math.max(0, -sm) * 4 - Math.max(0, sm) * 1);
  const [rx, ry] = P(2 + half + 1, cy + Math.max(0, -sm) * 3 - Math.max(0, sm) * 7);
  if (op < 0.06) {
    const press = w < 0.95 ? 3.4 : 2.6; // ม บ ป: ริมฝีปากกดเข้าหากัน เส้นหนาขึ้น
    const [mx, my] = P(2, cy + 3);
    return `<path d="M${lx},${ly} Q${mx},${my} ${rx},${ry}" fill="none" stroke="${C.ink}" stroke-width="${press}" stroke-linecap="round"/>`;
  }
  const h = op * 22;
  const [tx, ty] = P(2, cy - 2 - rd * h * 0.45);
  const [bx, by] = P(2, cy + h * (1 + rd * 0.25));
  const inner = `M${lx},${ly} Q${tx},${ty} ${rx},${ry} Q${bx},${by} ${lx},${ly} Z`;
  let teeth = '';
  if (op > 0.28 && rd < 0.5) {
    const [t1x, t1y] = P(2, cy + 2 + h * 0.25);
    teeth = `<clipPath id="mClip${fr.f ?? 0}"><path d="${inner}"/></clipPath>
      <path d="M${lx},${ly - 2} Q${tx},${ty - 2} ${rx},${ry - 2} L${rx},${ry + 1} Q${t1x},${t1y} ${lx},${ly + 1} Z" fill="#ecebef" clip-path="url(#mClip${fr.f ?? 0})"/>`;
  }
  const [lpx, lpy] = P(2, cy + h * (1 + rd * 0.25) + 5);
  return `<path d="${inner}" fill="#2a1418"/>${teeth}
    <path d="${inner}" fill="none" stroke="${C.ink}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M${f2((lx + bx) / 2)},${f2(lpy - 1)} Q${lpx},${lpy + 2} ${f2((rx + bx) / 2)},${f2(lpy - 1)}" fill="none" stroke="${C.ink}" stroke-width="1.4" opacity=".45" stroke-linecap="round"/>`;
}

function face(fr, P) {
  const t = fr.turn;
  const pts = (arr) => arr.map(([x, y]) => P(x, y).join(',')).join(' ');
  // โครงหน้า: ช่วงแก้มกว้าง คางแหลมเล็กน้อย
  const [ax, ay] = P(-78, -40), [bx, by] = P(-80, 24), [cx, cy] = P(-52, 80), [dx, dy] = P(0, 108),
    [ex, ey] = P(52, 80), [gx, gy] = P(80, 24), [hx, hy] = P(78, -40), [tx, ty] = P(0, -120);
  const faceD = `M${ax},${ay} C${bx},${by} ${cx},${cy} ${dx},${dy} C${ex},${ey} ${gx},${gy} ${hx},${hy} Q${tx},${ty} ${ax},${ay} Z`;

  // หู: ข้างที่หันเข้าหากล้องเลื่อนเข้าใน
  const ear = (side) => {
    const s = side;
    const show = 1 - Math.max(0, -s * t) * 0.6;
    const [x0, y0] = P(s * 76, -6), [x1, y1] = P(s * (96 * show + 4), 4), [x2, y2] = P(s * 74, 36);
    return `<path d="M${x0},${y0} Q${x1},${y1 - 20} ${x1},${y1 + 6} Q${x1 - s * 4},${y2} ${x2},${y2} Z" fill="${s > 0 ? C.skinLit : C.skinShade}" stroke="${C.ink}" stroke-width="2"/>`;
  };

  // เงาแข็งแบบ cel: แสงหลักจากขวา ซีกซ้ายและหน้าผากใต้ผมอยู่ในเงา
  const sh = pts([[-140, -160], [40, -160], [36, -40], [18, -12], [30, 20], [6, 46], [20, 70], [-8, 130], [-140, 130]]);
  const fringe = pts([[-120, -140], [120, -140], [110, -30], [60, -28], [36, -6], [10, -32], [-30, -6], [-80, -20], [-120, -10]]);

  // หน้ากากโดมิโน: มุมคิ้วเปลี่ยนตาม brow
  const br = fr.brow;
  const m = (x, y) => P(x, y).join(',');
  const maskD = `M${m(-90, -26 - br * 6)} Q${m(-60, -40 - br * 4)} ${m(-30, -26)} Q${m(-10, -18 + br * 8)} ${m(0, -10 + br * 10)}
    Q${m(10, -18 + br * 8)} ${m(30, -26)} Q${m(60, -40 - br * 4)} ${m(90, -26 - br * 6)}
    Q${m(78, 6)} ${m(58, 18)} Q${m(32, 24)} ${m(14, 10)} Q${m(0, 2)} ${m(-14, 10)} Q${m(-32, 24)} ${m(-58, 18)} Q${m(-78, 6)} ${m(-90, -26 - br * 6)} Z`;

  const eye = (s) => {
    const outer = [s * 66, -6 - br * 4];
    const inner = [s * 20, 0 + br * 6];
    const close = Math.max(fr.blink, 0);
    const topY = lerp(-20 + fr.squint * 14, 8, close);
    const innerTop = lerp(topY + br * 10, 8, close);
    const o = m(...outer), i = m(...inner);
    return `<path d="M${o} C${m(s * 52, topY)} ${m(s * 30, innerTop)} ${i} C${m(s * 30, 14)} ${m(s * 54, 14)} ${o} Z" fill="url(#eyeGlow)"/>`;
  };

  // ปาก
  const sm = fr.smile, op = fr.mouth;
  const [mlx, mly] = P(-12, 66 + Math.max(0, -sm) * 4 - Math.max(0, sm) * 1);
  const [mrx, mry] = P(14, 66 + Math.max(0, -sm) * 3 - Math.max(0, sm) * 7);
  const [mcx, mcy] = P(2, 66 - sm * 3);
  let mouth;
  if (fr.mouthW !== undefined) {
    mouth = visemeMouth(fr, P);
  } else if (op > 0.06) {
    const [bcx, bcy] = P(2, 66 + op * 14);
    mouth = `<path d="M${mlx},${mly} Q${mcx},${mcy - 2} ${mrx},${mry} Q${bcx},${bcy} ${mlx},${mly} Z" fill="#2a1418" stroke="${C.ink}" stroke-width="2" stroke-linejoin="round"/>`;
  } else {
    mouth = `<path d="M${mlx},${mly} Q${mcx},${mcy + 3} ${mrx},${mry}" fill="none" stroke="${C.ink}" stroke-width="2.6" stroke-linecap="round"/>`;
  }
  const [n1x, n1y] = P(14, 26), [n2x, n2y] = P(20, 40), [n3x, n3y] = P(10, 44);
  const nose = `<path d="M${n1x},${n1y} Q${n2x + 2},${n2y - 2} ${n3x},${n3y}" fill="none" stroke="${C.ink}" stroke-width="2" stroke-linecap="round" opacity=".75"/>`;
  // รอยย่นหว่างคิ้วตอนโกรธ
  const wr = br > 0.6 ? (() => {
    const a = (br - 0.6) / 0.4;
    const [w1x, w1y] = P(-8, -30), [w2x, w2y] = P(-4, -46), [w3x, w3y] = P(8, -28), [w4x, w4y] = P(12, -42);
    return `<g stroke="${C.ink}" stroke-width="1.8" opacity="${f2(a * 0.7)}" fill="none" stroke-linecap="round">
      <path d="M${w1x},${w1y} L${w2x},${w2y}"/><path d="M${w3x},${w3y} L${w4x},${w4y}"/></g>`;
  })() : '';

  return `
    ${ear(-1)}${ear(1)}
    <clipPath id="faceClip"><path d="${faceD}"/></clipPath>
    <path d="${faceD}" fill="${C.skinLit}"/>
    <g clip-path="url(#faceClip)">
      <polygon points="${sh}" fill="${C.skinShade}"/>
      <polygon points="${fringe}" fill="${C.skinDeep}" opacity=".85"/>
      ${FEAT.bounce ? `<ellipse cx="${P(0, 104)[0]}" cy="${P(0, 104)[1]}" rx="60" ry="22" fill="${C.skinDeep}" opacity=".35" filter="url(#softAO)"/>` : ''}
      ${FEAT.livelight && (fr.eyeFlash ?? 0) > 0.01 ? `<ellipse cx="${P(0, -4)[0]}" cy="${P(0, -4)[1]}" rx="82" ry="44" fill="${C.jadeGlow}" opacity="${f2(Math.min(1, fr.eyeFlash) * 0.2)}" filter="url(#softAO)" style="mix-blend-mode:screen"/>` : ''}
    </g>
    <path d="${faceD}" fill="none" stroke="${C.ink}" stroke-width="2.2"/>
    ${nose}${wr}
    <path d="${maskD}" fill="${C.ink}" stroke="${C.jade}" stroke-width="2.2" stroke-linejoin="round"/>
    ${FEAT.inklight ? `<path d="M${m(34, -31)} Q${m(58, -40)} ${m(80, -30)}" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" opacity=".45"/>
      <path d="M${m(-70, -16)} Q${m(-76, -2)} ${m(-66, 10)}" fill="none" stroke="${C.hairRim}" stroke-width="2" stroke-linecap="round" opacity=".6"/>` : ''}
    ${eye(-1)}${eye(1)}
    ${fr.eyeFlash > 0.01 ? `<g opacity="${f2(Math.min(1, fr.eyeFlash))}" filter="url(#eyeBloom)">${eye(-1)}${eye(1)}</g>` : ''}
    ${mouth}`;
}

function neckAndBody(fr) {
  // พิกัดจอ (1280x720) ก่อนแปลงกล้อง
  const b = fr.breath * 2.5;
  const shoulderY = 470 - b;
  return `
    <path d="M610,330 L612,420 L668,420 L672,330 Z" fill="${C.skinShade}"/>
    <path d="M646,330 L672,330 L670,400 Q658,380 650,350 Z" fill="${C.skinLit}" opacity=".55"/>
    <path d="M588,402 C520,424 450,440 418,${shoulderY} C372,500 350,600 330,760 L950,760 C930,600 908,500 862,${shoulderY} C830,440 760,424 692,402 Z"
          fill="${C.suit}" stroke="${C.ink}" stroke-width="2"/>
    <path d="M862,${shoulderY} C904,500 924,600 946,760" fill="none" stroke="${C.suitRim}" stroke-width="5" opacity=".9"/>
    <path d="M700,404 C780,424 832,440 858,${shoulderY + 4}" fill="none" stroke="${C.suitRim}" stroke-width="3" opacity=".7"/>
    <!-- เสื้อเชิ้ต (V) -->
    <path d="M596,398 L684,398 L682,420 L668,560 L640,668 L612,560 L598,420 Z" fill="${C.shirt}"/>
    <path d="M596,398 L640,398 L640,668 L612,560 L598,420 Z" fill="${C.shirtShade}"/>
    <path d="M640,430 L640,660" stroke="${C.ink}" stroke-width="1.6" opacity=".55"/>
    <!-- ปกสูท -->
    <path d="M600,412 L586,560 L640,672 L614,560 Z" fill="${C.lapel}" stroke="${C.ink}" stroke-width="1.5"/>
    <path d="M680,412 L694,560 L640,672 L666,560 Z" fill="${C.lapel}" stroke="${C.ink}" stroke-width="1.5"/>
    <!-- โบว์ไทสีหยก -->
    <g transform="translate(640 428) rotate(${f2(fr.bowRot ?? 0)})">
      <path d="M-6,-6 L-46,-22 Q-52,0 -46,22 L-6,6 Z" fill="${C.jadeDeep}" stroke="${C.ink}" stroke-width="2"/>
      <path d="M6,-6 L46,-22 Q52,0 46,22 L6,6 Z" fill="${C.jade}" stroke="${C.ink}" stroke-width="2"/>
      <rect x="-9" y="-9" width="18" height="18" rx="4" fill="${C.jade}" stroke="${C.ink}" stroke-width="2"/>
    </g>
    <!-- เข็มกลัดรูปพิณ -->
    <g transform="translate(724 520) rotate(-18)">
      <ellipse cx="0" cy="10" rx="9" ry="11" fill="${C.gold}" stroke="${C.ink}" stroke-width="1.5"/>
      <rect x="-2" y="-30" width="4" height="34" fill="${C.gold}" stroke="${C.ink}" stroke-width="1"/>
      <circle cx="0" cy="10" r="3.5" fill="${C.jade}"/>
      <path d="M-2,-30 L-6,-36 M2,-30 L6,-36" stroke="${C.gold}" stroke-width="2"/>
    </g>`;
}

function overlays(fr, W, H) {
  let s = '';
  if (fr.fade > 0.001) s += `<rect width="${W}" height="${H}" fill="#000" opacity="${f2(fr.fade)}"/>`;
  if (fr.card && fr.cardAlpha > 0.001) {
    s += `<g opacity="${f2(fr.cardAlpha)}" text-anchor="middle" font-family="Loma, sans-serif">
      <text x="${W / 2}" y="${H / 2 - 4}" font-size="104" font-weight="700" fill="${C.jade}" stroke="#07120d" stroke-width="10" paint-order="stroke" filter="url(#glow)">${fr.card.text}</text>
      <text x="${W / 2}" y="${H / 2 + 56}" font-size="30" fill="#e9efe9" letter-spacing="2">${fr.card.sub}</text></g>`;
  }
  if (fr.subtitle && fr.subAlpha > 0.001) {
    s += `<text x="${W / 2}" y="${H - SAFE.title * H - 12}" text-anchor="middle" font-family="Loma, sans-serif" font-size="36" font-weight="700"
      fill="#f4f4f0" stroke="#000" stroke-width="7" paint-order="stroke" opacity="${f2(fr.subAlpha)}">${fr.subtitle}</text>`;
  }
  return s;
}

// ───────────────────────── กล้องเสมือน + ชั้นความลึก ─────────────────────────
// ภาพทั้งฉากไม่เปลี่ยน มีแค่กล้องที่เคลื่อน ทุกชั้นใช้สูตรเดียวกัน ต่างกันที่ค่าความลึก k
// (k<1 = ไกลกว่าตัวละคร ขยับน้อยกว่า, k>1 = ใกล้กว่า ขยับมากกว่า) — ตรงกับ Go compositor
const PIVOT = [640, 270];
const SAFE = { action: 0.05, title: 0.1 };
const DEPTH = { dustFar: 0.8, subject: 1.0, dustNear: 1.6, fg: 3.0 };

function layerCam(fr, k) {
  // ซูมแบบ parallax + dolly zoom (ชั้นหน้าหดเมื่อฉากหลังยืด) + เครน/ทิลต์แนวตั้ง
  let scale = 1 + (fr.zoom - 1) * k;
  const bg = fr.bgZoom ?? 1;
  if (k > 1) scale /= 1 + (bg - 1) * 0.25 * (k - 1);
  else if (k < 1) scale *= 1 + (bg - 1) * Math.min(1, (1 - k) / 0.4);
  const camY = -fr.tilt * 640 + (fr.crane ?? 0);
  return `translate(${PIVOT[0]} ${f2(PIVOT[1] + camY * k)}) scale(${f2(scale * 1000) / 1000}) translate(${-PIVOT[0]} ${-PIVOT[1]})`;
}

// ฝุ่น/ละอองลอยในอากาศ 2 ระดับความลึก (กำหนดผลได้ด้วย seed คงที่)
const MOTES = (() => {
  let h = 1207;
  const rnd = () => ((h = (h * 1103515245 + 12345) >>> 0) / 4294967296);
  return Array.from({ length: 46 }, (_, i) => ({
    near: i % 3 === 0, x: rnd() * 1600 - 160, y: rnd() * 1000 - 140,
    r: 1 + rnd() * 2.2, vx: 6 + rnd() * 10, vy: 3 + rnd() * 6, ph: rnd() * 6.28, a: 0.18 + rnd() * 0.3,
  }));
})();

function motes(fr, near) {
  const t = fr.t;
  return MOTES.filter((m) => m.near === near).map((m) => {
    const x = ((m.x + t * m.vx * (near ? 1.6 : 1) + 160) % 1600 + 1600) % 1600 - 160;
    const y = ((m.y - t * m.vy + Math.sin(t * 0.8 + m.ph) * 8 + 140) % 1000 + 1000) % 1000 - 140;
    const tw = 0.6 + 0.4 * Math.sin(t * 2.1 + m.ph); // แสงระยิบ
    return `<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(m.r * (near ? 2.2 : 1))}" fill="#ece4ea" opacity="${f2(m.a * tw)}"/>`;
  }).join('');
}

// ฉากหน้า: ขอบดาดฟ้าคอนกรีต สีเข้มและเบลอ (ระยะชัดตื้น) ให้กล้องเครนผ่าน
function foreground() {
  return `<g filter="url(#dof)">
    <path d="M-2600,624 L520,596 L560,604 L3900,566 L3900,2400 L-2600,2400 Z" fill="${C.ink}"/>
    <path d="M-2600,624 L520,596 L560,604 L3900,566" fill="none" stroke="${C.suitRim}" stroke-width="5" opacity=".8"/>
    <rect x="150" y="520" width="22" height="110" fill="${C.ink}"/>
    <rect x="96" y="520" width="130" height="10" fill="${C.ink}"/>
    <path d="M172,520 L172,524" stroke="${C.suitRim}" stroke-width="3"/>
  </g>`;
}

// ───────────────────────── เส้นและแสง (inklight + ส่วนต่อยอด) ─────────────────────────
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mixHex = (a, b, t) => '#' + hex2rgb(a).map((v, i) => Math.round(lerp(v, hex2rgb(b)[i], t)).toString(16).padStart(2, '0')).join('');

// ทิศและสีของแสงขอบ ณ เฟรมนี้
//   ปกติ: แสงสีพีชจากขอบฟ้าด้านขวาบน
//   livelight: ดวงอาทิตย์ลดต่ำลงตามเวลา (มุมต่ำลง สีเข้มเป็นชมพูหม่น แสงจางลง)
//              และตอนตาเรืองแสง แสงขอบกลายเป็นสีหยก
function lightAt(fr) {
  let ang = 0.2, col = '#f4c8b6', a = 0.42;
  if (FEAT.livelight) {
    const d = fr.dusk ?? 0;
    ang = lerp(0.45, -0.05, d);
    col = mixHex('#f6d0b8', '#c98a9a', d);
    a = lerp(0.55, 0.3, d);
    const fl = Math.min(1, fr.eyeFlash ?? 0);
    col = mixHex(col, C.jadeGlow, fl * 0.85);
    a += fl * 0.35;
  }
  return { ang, col, a, dx: -Math.cos(ang), dy: Math.sin(ang) };
}

function inkFilter(fr) {
  const L = lightAt(fr);
  // เส้นขอบนอก: inkdir = บางด้านแสง หนาด้านเงา (เหมือนลงหมึกด้วยพู่กันจริง)
  let outline = FEAT.inkdir
    ? `<feMorphology in="SourceAlpha" operator="dilate" radius="1.3" result="d0"/>
       <feOffset in="d0" dx="${f2(L.dx * 2.6)}" dy="${f2(L.dy * 2.6)}" result="d1"/>
       <feMerge result="dil"><feMergeNode in="d0"/><feMergeNode in="d1"/></feMerge>`
    : `<feMorphology in="SourceAlpha" operator="dilate" radius="2.4" result="dil"/>`;
  // boil: เส้นสั่นแบบวาดมือ เปลี่ยนลายทุก 2 เฟรม (on twos)
  if (FEAT.boil) {
    outline += `<feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="1" seed="${Math.floor((fr.f ?? 0) / 2) % 97}" result="tb"/>
       <feDisplacementMap in="dil" in2="tb" scale="3.2" xChannelSelector="R" yChannelSelector="G" result="dilB"/>
       <feMorphology in="SourceAlpha" operator="dilate" radius="1" result="dilMin"/>
       <feMerge result="dil2"><feMergeNode in="dilMin"/><feMergeNode in="dilB"/></feMerge>`;
  }
  const dilOut = FEAT.boil ? 'dil2' : 'dil';
  // bounce: แสงสะท้อนสีฟ้าเย็นจากท้องฟ้าที่ขอบด้านเงา
  const bounce = FEAT.bounce
    ? `<feOffset in="SourceAlpha" dx="${f2(-L.dx * 7)}" dy="${f2(-L.dy * 3)}" result="bs"/>
       <feComposite in="SourceAlpha" in2="bs" operator="out" result="be"/>
       <feGaussianBlur in="be" stdDeviation="2.2" result="beB"/>
       <feFlood flood-color="#8e96c8"/><feComposite in2="beB" operator="in" result="bc"/>
       <feComposite in="bc" in2="SourceAlpha" operator="in" result="bc2"/>
       <feComponentTransfer in="bc2" result="bounceA"><feFuncA type="linear" slope="0.38"/></feComponentTransfer>`
    : '';
  return `<filter id="inkLight" x="-15%" y="-15%" width="130%" height="130%">
      ${outline}
      <feFlood flood-color="${C.ink}"/><feComposite in2="${dilOut}" operator="in" result="outline"/>
      <feOffset in="SourceAlpha" dx="${f2(L.dx * 5)}" dy="${f2(L.dy * 5)}" result="shift"/>
      <feComposite in="SourceAlpha" in2="shift" operator="out" result="edge"/>
      <feGaussianBlur in="edge" stdDeviation="1.4" result="edgeB"/>
      <feFlood flood-color="${L.col}"/><feComposite in2="edgeB" operator="in" result="rimC"/>
      <feComposite in="rimC" in2="SourceAlpha" operator="in" result="rim"/>
      <feComponentTransfer in="rim" result="rimA"><feFuncA type="linear" slope="${f2(L.a)}"/></feComponentTransfer>
      ${bounce}
      <feMerge><feMergeNode in="outline"/><feMergeNode in="SourceGraphic"/>${FEAT.bounce ? '<feMergeNode in="bounceA"/>' : ''}<feMergeNode in="rimA"/></feMerge>
    </filter>`;
}

function frameSVG(fr, W, H) {
  const P = makeProj(fr.turn, fr.lookDown);
  const headY = 262 + fr.breath * 1.5 + fr.lookDown * 6;
  const headX = 640 + fr.turn * 6;
  const roll = fr.turn * -2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="eyeGlow" cx="50%" cy="55%" r="60%">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".75" stop-color="${C.eye}"/><stop offset="1" stop-color="${C.jadeGlow}"/>
    </radialGradient>
    <linearGradient id="jadeHair" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${C.jade}"/><stop offset="1" stop-color="${C.jadeDeep}"/>
    </linearGradient>
    <filter id="glow" x="-20%" y="-50%" width="140%" height="200%">
      <feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="eyeBloom" x="-100%" y="-200%" width="300%" height="500%">
      <feMorphology operator="dilate" radius="2" in="SourceGraphic" result="d"/>
      <feGaussianBlur in="d" stdDeviation="7" result="b"/>
      <feFlood flood-color="${C.jadeGlow}"/><feComposite in2="b" operator="in" result="g"/>
      <feMerge><feMergeNode in="g"/><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="dof" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3.5"/></filter>
    ${inkFilter(fr)}
    <filter id="softAO" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter>
    <filter id="dofNear"><feGaussianBlur stdDeviation="1.6"/></filter>
  </defs>
  <g transform="${layerCam(fr, DEPTH.dustFar)}">${motes(fr, false)}</g>
  <g transform="${layerCam(fr, DEPTH.subject)}"${FEAT.inklight ? ' filter="url(#inkLight)"' : ''}>
    <g transform="translate(640 26) scale(0.84 1) translate(-640 0)">${neckAndBody(fr)}</g>
    <g transform="translate(${f2(headX)} ${f2(headY)}) rotate(${f2(roll)}) scale(1.25)">
      ${face(fr, P)}
      ${hair(fr, P)}
    </g>
  </g>
  <g transform="${layerCam(fr, DEPTH.dustNear)}" filter="url(#dofNear)">${motes(fr, true)}</g>
  <g transform="${layerCam(fr, DEPTH.fg)}">${foreground()}</g>
  ${overlays(fr, W, H)}
</svg>`;
}

async function main() {
  const [framesPath, metaPath, outDir] = process.argv.slice(2);
  const only = process.argv.includes('--only') ? +process.argv[process.argv.indexOf('--only') + 1] : null;
  const svgOnly = process.argv.includes('--svg');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  setFeatures(meta.features);
  const frames = fs.readFileSync(framesPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const W = meta.width, H = meta.height;
  fs.mkdirSync(outDir, { recursive: true });
  const todo = only === null ? frames : frames.filter((fr) => fr.f === only);

  if (svgOnly) {
    for (const fr of todo) fs.writeFileSync(path.join(outDir, `${String(fr.f).padStart(4, '0')}.svg`), frameSVG(fr, W, H));
    return;
  }
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent"><div id="s"></div></body></html>`);
  const t0 = Date.now();
  for (const fr of todo) {
    await page.evaluate((svg) => { document.getElementById('s').innerHTML = svg; }, frameSVG(fr, W, H));
    await page.screenshot({ path: path.join(outDir, `${String(fr.f).padStart(4, '0')}.png`), omitBackground: true });
    if (fr.f % 48 === 0) process.stdout.write(`[rig] frame ${fr.f}/${frames.length}\r`);
  }
  await browser.close();
  console.log(`[rig] ${todo.length} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${outDir}`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { frameSVG, layerCam, DEPTH, SAFE, setFeatures };
