// สร้างภาพ "model sheet" ของพิณเขียว: สีหน้า 3 แบบ + มุมหัน จากริกตัวเดียวกับที่ใช้ทำอนิเมชั่น
// run: node sheet.js <out.png>
'use strict';
const { frameSVG } = require('./rig');
const base = { zoom: 1.25, tilt: 0, lookDown: 0, mouth: 0, blink: 0, wind: 0.5, windPhase: 0,
  breath: 0, subtitle: '', subAlpha: 0, card: null, cardAlpha: 0, fade: 0 };
const poses = [
  ['calm · สงบ', { turn: -0.15, squint: 0.15, brow: 0.35, smile: -0.05 }],
  ['glare · จ้องเขม็ง', { turn: 0.25, squint: 0.55, brow: 1.0, smile: -0.35 }],
  ['smirk · ยิ้มมุมปาก', { turn: 0.05, squint: 0.38, brow: 0.7, smile: 0.65 }],
  ['speak · พูด', { turn: 0, squint: 0.3, brow: 0.5, smile: 0, mouth: 0.9 }],
  ['blink · กะพริบ', { turn: -0.1, squint: 0.2, brow: 0.4, smile: 0, blink: 1 }],
  ['turn ±0.6', { turn: 0.6, squint: 0.3, brow: 0.5, smile: 0.1 }],
];
(async () => {
  const { chromium } = require('playwright');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 760 }, deviceScaleFactor: 1 });
  const cells = poses.map(([label, o]) => {
    const svg = frameSVG({ ...base, ...o }, 1280, 720).replace('<svg ', '<svg style="width:100%;height:auto;display:block" ');
    return `<figure>${svg}<figcaption>${label}</figcaption></figure>`;
  }).join('');
  await p.setContent(`<html><body style="margin:0;background:linear-gradient(#3a3d52,#8e8394);font-family:Loma,sans-serif;color:#eef">
    <h1 style="margin:14px 24px 0;font-size:34px;color:#38b07c">พิณเขียว — Model Sheet v0.1</h1>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:10px 24px">${cells}</div>
    <style>figure{margin:0;overflow:hidden;border-radius:10px;background:rgba(0,0,0,.15)}figcaption{padding:4px 10px;font-size:20px}</style></body></html>`);
  await p.screenshot({ path: process.argv[2], fullPage: true });
  await b.close();
  console.log('[sheet] ->', process.argv[2]);
})();
