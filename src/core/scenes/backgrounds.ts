// Procedural, code-only background painter. Draws in stage/world coordinates
// (1920×1080 stage, ground at y=900) and extends beyond the stage so vertical
// framings never show empty space.
import type { Palette, TimeOfDay } from '../types';
import type { BgPreset } from './locations';
import { mulberry32, mix, shade, rgba, hslToHex } from '../util';

type Ctx = CanvasRenderingContext2D;

export const STAGE_W = 1920;
export const STAGE_H = 1080;
export const GROUND_Y = 900;
/** extended paint region (world units) */
export const EXT = { x: -800, y: -1000, w: 3520, h: 2900 };

interface Sky { top: string; mid: string; bottom: string; sun: string; ambient: number }

export function skyFor(tod: TimeOfDay, pal: Palette): Sky {
  switch (tod) {
    case 'night': return { top: '#0b1030', mid: '#1b2350', bottom: '#33365f', sun: '#f4f1d6', ambient: 0.45 };
    case 'sunset': return { top: '#3a2d6b', mid: '#e0607a', bottom: '#ffb14a', sun: '#ffe08a', ambient: 0.85 };
    case 'dawn': return { top: '#7aa7d9', mid: '#f3b5a5', bottom: '#ffe1b0', sun: '#fff1c4', ambient: 0.9 };
    default: return { top: mix('#5fb4f0', pal.secondary, 0.1), mid: '#9fd6f5', bottom: '#e8f6ff', sun: '#fff6c9', ambient: 1 };
  }
}

function linear(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
function radial(ctx: Ctx, x: number, y: number, r: number, stops: [number, string][]) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

function fillSky(ctx: Ctx, sky: Sky, horizon = GROUND_Y) {
  ctx.fillStyle = linear(ctx, 0, EXT.y, 0, horizon, [[0, sky.top], [0.55, sky.mid], [1, sky.bottom]]);
  ctx.fillRect(EXT.x, EXT.y, EXT.w, horizon - EXT.y + 2);
}

function stars(ctx: Ctx, seed: number, n = 160) {
  const r = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const x = EXT.x + r() * EXT.w, y = EXT.y + r() * (GROUND_Y - EXT.y) * 0.8;
    ctx.fillStyle = rgba('#ffffff', 0.35 + r() * 0.6);
    ctx.beginPath(); ctx.arc(x, y, 1 + r() * 2.2, 0, Math.PI * 2); ctx.fill();
  }
}

function sunOrMoon(ctx: Ctx, x: number, y: number, r: number, sky: Sky, tod: TimeOfDay) {
  ctx.fillStyle = radial(ctx, x, y, r * 4, [[0, rgba(sky.sun, 0.55)], [1, rgba(sky.sun, 0)]]);
  ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  ctx.fillStyle = tod === 'sunset' ? '#ff7a3c' : sky.sun;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  if (tod === 'night') { ctx.fillStyle = rgba('#c9c6a8', 0.5); ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.2, r * 0.18, 0, 7); ctx.arc(x + r * 0.35, y + r * 0.25, r * 0.12, 0, 7); ctx.fill(); }
}

function cloud(ctx: Ctx, x: number, y: number, s: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 40 * s, 0, 7); ctx.arc(x + 45 * s, y - 20 * s, 52 * s, 0, 7); ctx.arc(x + 100 * s, y, 42 * s, 0, 7);
  ctx.rect(x, y, 100 * s, 40 * s); ctx.fill();
}

function hills(ctx: Ctx, seed: number, baseY: number, amp: number, color: string, freq = 0.004) {
  const r = mulberry32(seed);
  const ph = r() * 10, ph2 = r() * 10;
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(EXT.x, EXT.y + EXT.h);
  for (let x = EXT.x; x <= EXT.x + EXT.w; x += 20) ctx.lineTo(x, baseY - amp * (0.6 * Math.sin(x * freq + ph) + 0.4 * Math.sin(x * freq * 2.3 + ph2)));
  ctx.lineTo(EXT.x + EXT.w, EXT.y + EXT.h); ctx.closePath(); ctx.fill();
}

function ground(ctx: Ctx, top: string, bottom: string, y = GROUND_Y) {
  ctx.fillStyle = linear(ctx, 0, y, 0, EXT.y + EXT.h, [[0, top], [1, bottom]]);
  ctx.fillRect(EXT.x, y, EXT.w, EXT.y + EXT.h - y);
}

function palm(ctx: Ctx, x: number, y: number, h: number, color: string, lean: number) {
  ctx.strokeStyle = color; ctx.lineWidth = h * 0.045; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + lean * h * 0.3, y - h * 0.5, x + lean * h * 0.18, y - h); ctx.stroke();
  const tx = x + lean * h * 0.18, ty = y - h;
  ctx.fillStyle = color;
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI + (i / 6) * Math.PI + (i % 2 ? 0.15 : -0.1);
    const len = h * (0.42 + (i % 3) * 0.06);
    ctx.beginPath(); ctx.moveTo(tx, ty);
    const ex = tx + Math.cos(a) * len, ey = ty + Math.sin(a) * len * 0.55 + len * 0.25;
    ctx.quadraticCurveTo(tx + Math.cos(a) * len * 0.5, ty + Math.sin(a) * len * 0.6 - len * 0.15, ex, ey);
    ctx.quadraticCurveTo(tx + Math.cos(a) * len * 0.45, ty + Math.sin(a) * len * 0.3, tx, ty);
    ctx.fill();
  }
}

function roundTree(ctx: Ctx, x: number, y: number, s: number, leaf: string, trunk: string) {
  ctx.fillStyle = trunk; ctx.fillRect(x - 10 * s, y - 120 * s, 20 * s, 120 * s);
  ctx.fillStyle = leaf;
  ctx.beginPath(); ctx.arc(x, y - 170 * s, 80 * s, 0, 7); ctx.arc(x - 60 * s, y - 130 * s, 55 * s, 0, 7); ctx.arc(x + 60 * s, y - 130 * s, 58 * s, 0, 7); ctx.fill();
  ctx.fillStyle = rgba('#ffffff', 0.12); ctx.beginPath(); ctx.arc(x - 25 * s, y - 195 * s, 35 * s, 0, 7); ctx.fill();
}

function pine(ctx: Ctx, x: number, y: number, s: number, c: string) {
  ctx.fillStyle = c;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(x, y - (200 - i * 45) * s - 40 * s); ctx.lineTo(x - (70 - i * 12) * s, y - i * 55 * s - 30 * s); ctx.lineTo(x + (70 - i * 12) * s, y - i * 55 * s - 30 * s); ctx.fill(); }
  ctx.fillRect(x - 8 * s, y - 32 * s, 16 * s, 32 * s);
}

function windowFrame(ctx: Ctx, x: number, y: number, w: number, h: number, sky: Sky, tod: TimeOfDay, frame: string, curtains?: string) {
  ctx.fillStyle = linear(ctx, 0, y, 0, y + h, [[0, sky.top], [1, sky.bottom]]); ctx.fillRect(x, y, w, h);
  if (tod === 'night') { ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); sunOrMoon(ctx, x + w * 0.7, y + h * 0.3, h * 0.09, sky, tod); ctx.restore(); }
  else { ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); cloud(ctx, x + w * 0.2, y + h * 0.35, w / 400, rgba('#ffffff', 0.85)); ctx.restore(); }
  ctx.strokeStyle = frame; ctx.lineWidth = 14; ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); ctx.stroke();
  ctx.fillStyle = frame; ctx.fillRect(x - 20, y + h, w + 40, 16);
  if (curtains) {
    ctx.fillStyle = curtains;
    for (const side of [-1, 1]) {
      const cx = side < 0 ? x - 30 : x + w + 30;
      ctx.beginPath(); ctx.moveTo(cx, y - 30); ctx.lineTo(cx + side * -110, y - 30);
      ctx.quadraticCurveTo(cx + side * -40, y + h * 0.5, cx + side * -70, y + h + 40); ctx.lineTo(cx, y + h + 40); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = shade(curtains, -0.3); ctx.fillRect(x - 60, y - 44, w + 120, 18);
  }
}

function bookshelf(ctx: Ctx, x: number, y: number, w: number, h: number, wood: string, seed: number) {
  const r = mulberry32(seed);
  ctx.fillStyle = shade(wood, -0.25); ctx.fillRect(x, y, w, h);
  ctx.fillStyle = wood; ctx.fillRect(x - 12, y - 18, w + 24, 22);
  const rows = Math.max(3, Math.round(h / 150));
  const rh = h / rows;
  for (let i = 0; i < rows; i++) {
    const sy = y + i * rh;
    ctx.fillStyle = shade(wood, -0.5); ctx.fillRect(x + 10, sy + 8, w - 20, rh - 22);
    let bx = x + 16;
    while (bx < x + w - 30) {
      const bw = 14 + r() * 22, bh = rh * (0.55 + r() * 0.3);
      const hue = Math.floor(r() * 360);
      const c = hslToHex(hue, 45 + r() * 25, 35 + r() * 20);
      if (r() < 0.12) { ctx.save(); ctx.translate(bx, sy + rh - 14); ctx.rotate(-0.25); ctx.fillStyle = c; ctx.fillRect(0, -bh, bw, bh); ctx.restore(); bx += bw + 14; continue; }
      ctx.fillStyle = c; ctx.fillRect(bx, sy + rh - 14 - bh, bw, bh);
      ctx.fillStyle = rgba('#ffffff', 0.18); ctx.fillRect(bx + 3, sy + rh - 14 - bh + 10, bw - 6, 4);
      bx += bw + 2;
    }
    ctx.fillStyle = wood; ctx.fillRect(x, sy + rh - 14, w, 14);
  }
}

function lamp(ctx: Ctx, x: number, y: number, shadeColor: string, lit: boolean) {
  if (lit) { ctx.fillStyle = radial(ctx, x, y - 40, 260, [[0, rgba('#ffd98a', 0.45)], [1, rgba('#ffd98a', 0)]]); ctx.fillRect(x - 260, y - 300, 520, 520); }
  ctx.fillStyle = '#c9a24a'; ctx.fillRect(x - 5, y - 70, 10, 70); ctx.fillRect(x - 30, y - 6, 60, 8);
  ctx.fillStyle = shadeColor; ctx.beginPath(); ctx.moveTo(x - 55, y - 60); ctx.lineTo(x + 55, y - 60); ctx.lineTo(x + 32, y - 115); ctx.lineTo(x - 32, y - 115); ctx.closePath(); ctx.fill();
}

function desk(ctx: Ctx, x: number, y: number, w: number, wood: string) {
  ctx.fillStyle = shade(wood, 0.05); ctx.fillRect(x, y, w, 26);
  ctx.fillStyle = shade(wood, -0.25); ctx.fillRect(x + 20, y + 26, 22, GROUND_Y - y - 26); ctx.fillRect(x + w - 42, y + 26, 22, GROUND_Y - y - 26);
  ctx.fillRect(x + 20, y + 26, w - 40, 60);
}

function rug(ctx: Ctx, cx: number, color: string) {
  ctx.fillStyle = shade(color, -0.2); ctx.beginPath(); ctx.ellipse(cx, GROUND_Y + 90, 520, 70, 0, 0, 7); ctx.fill();
  ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(cx, GROUND_Y + 86, 480, 58, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = rgba('#ffe0a0', 0.5); ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(cx, GROUND_Y + 86, 420, 44, 0, 0, 7); ctx.stroke();
}

function floorboards(ctx: Ctx, wood: string) {
  ground(ctx, shade(wood, -0.1), shade(wood, -0.45));
  ctx.strokeStyle = rgba('#000000', 0.18); ctx.lineWidth = 3;
  for (let i = 0; i < 14; i++) { const y = GROUND_Y + 12 + i * i * 6; ctx.beginPath(); ctx.moveTo(EXT.x, y); ctx.lineTo(EXT.x + EXT.w, y); ctx.stroke(); }
  ctx.fillStyle = shade(wood, -0.35); ctx.fillRect(EXT.x, GROUND_Y - 14, EXT.w, 18);
}

function wall(ctx: Ctx, color: string, pattern: 'stripes' | 'planks' | 'plain' | 'tiles' = 'plain') {
  ctx.fillStyle = linear(ctx, 0, EXT.y, 0, GROUND_Y, [[0, shade(color, -0.25)], [0.6, color], [1, shade(color, -0.1)]]);
  ctx.fillRect(EXT.x, EXT.y, EXT.w, GROUND_Y - EXT.y);
  ctx.strokeStyle = rgba('#000000', 0.08); ctx.lineWidth = 4;
  if (pattern === 'stripes') for (let x = EXT.x; x < EXT.x + EXT.w; x += 70) { ctx.beginPath(); ctx.moveTo(x, EXT.y); ctx.lineTo(x, GROUND_Y); ctx.stroke(); }
  if (pattern === 'planks') for (let x = EXT.x; x < EXT.x + EXT.w; x += 120) { ctx.beginPath(); ctx.moveTo(x, EXT.y); ctx.lineTo(x, GROUND_Y); ctx.stroke(); }
  if (pattern === 'tiles') for (let y = GROUND_Y - 420; y < GROUND_Y; y += 60) for (let x = EXT.x; x < EXT.x + EXT.w; x += 60) ctx.strokeRect(x, y, 60, 60);
  // wainscot
  ctx.fillStyle = rgba('#000000', 0.12); ctx.fillRect(EXT.x, GROUND_Y - 220, EXT.w, 220);
  ctx.fillStyle = rgba('#ffffff', 0.08); ctx.fillRect(EXT.x, GROUND_Y - 226, EXT.w, 8);
}

function building(ctx: Ctx, x: number, w: number, h: number, color: string, roof: string, seed: number, western = false) {
  const r = mulberry32(seed);
  const y = GROUND_Y - h;
  ctx.fillStyle = color; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = shade(color, -0.15); ctx.fillRect(x + w - 14, y, 14, h);
  if (western) { ctx.fillStyle = shade(color, 0.08); ctx.fillRect(x - 10, y - 60, w + 20, 70); }
  else { ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(x - 20, y); ctx.lineTo(x + w / 2, y - w * 0.35); ctx.lineTo(x + w + 20, y); ctx.closePath(); ctx.fill(); }
  const cols = Math.max(1, Math.floor(w / 90)), rows = Math.max(1, Math.floor((h - 120) / 110));
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const wx = x + 25 + i * ((w - 50) / cols), wy = y + 30 + j * 110;
    ctx.fillStyle = r() < 0.3 ? '#ffe7a3' : '#6fa3c9'; ctx.fillRect(wx, wy, 50, 64);
    ctx.strokeStyle = shade(color, -0.4); ctx.lineWidth = 5; ctx.strokeRect(wx, wy, 50, 64);
  }
  ctx.fillStyle = shade(color, -0.45); ctx.fillRect(x + w / 2 - 35, GROUND_Y - 120, 70, 120);
}

function chest(ctx: Ctx, x: number, y: number, s: number, glow: boolean) {
  if (glow) { ctx.fillStyle = radial(ctx, x, y - 60 * s, 380 * s, [[0, rgba('#ffc85a', 0.75)], [0.4, rgba('#ff8a3a', 0.25)], [1, rgba('#ff8a3a', 0)]]); ctx.fillRect(x - 400 * s, y - 460 * s, 800 * s, 800 * s); }
  ctx.fillStyle = '#6b3d1f'; ctx.fillRect(x - 120 * s, y - 110 * s, 240 * s, 110 * s);
  ctx.beginPath(); ctx.ellipse(x, y - 110 * s, 120 * s, 50 * s, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#e0b040'; ctx.fillRect(x - 120 * s, y - 70 * s, 240 * s, 16 * s);
  ctx.fillRect(x - 90 * s, y - 160 * s, 16 * s, 160 * s); ctx.fillRect(x + 74 * s, y - 160 * s, 16 * s, 160 * s);
  ctx.fillStyle = '#ffd860'; ctx.fillRect(x - 18 * s, y - 86 * s, 36 * s, 44 * s);
  ctx.fillStyle = '#5a3a10'; ctx.beginPath(); ctx.arc(x, y - 70 * s, 6 * s, 0, 7); ctx.fill();
}

// ------------------------------------------------------------- presets ----

export function paintBackground(ctx: Ctx, preset: BgPreset, tod: TimeOfDay, pal: Palette, seed: number) {
  const sky = skyFor(tod, pal);
  const r = mulberry32(seed);
  const night = tod === 'night';
  switch (preset) {
    case 'library': {
      const wood = night ? '#5a3a26' : '#7a4f30';
      wall(ctx, night ? '#3a2a3a' : '#c79c6b', 'planks');
      for (let i = -3; i < 8; i++) bookshelf(ctx, i * 380 + 40, 120, 330, GROUND_Y - 140, wood, seed + i);
      windowFrame(ctx, 760, 170, 400, 380, sky, tod, '#4a2f1d');
      floorboards(ctx, '#6b4428');
      rug(ctx, 960, night ? '#5a2a4a' : '#9a3a3a');
      desk(ctx, 1250, 700, 420, '#7a4a2a');
      lamp(ctx, 1530, 700, '#2f8a4a', true);
      desk(ctx, 160, 720, 320, '#7a4a2a');
      break;
    }
    case 'room': {
      wall(ctx, night ? '#4a4566' : mix('#f4dcb4', pal.surface, 0.3), 'stripes');
      windowFrame(ctx, 760, 200, 400, 360, sky, tod, '#8a5a3a', mix(pal.primary, '#c0392b', 0.5));
      ctx.fillStyle = '#8a5a3a'; ctx.fillRect(300, 260, 180, 140); ctx.fillStyle = mix(pal.secondary, '#88bbdd', 0.5); ctx.fillRect(316, 276, 148, 108);
      ctx.fillStyle = '#8a5a3a'; ctx.fillRect(1480, 300, 140, 180); ctx.fillStyle = mix(pal.warm, '#f0e0a0', 0.4); ctx.fillRect(1494, 314, 112, 152);
      floorboards(ctx, '#9a6a40');
      rug(ctx, 960, mix(pal.primary, '#b04040', 0.5));
      ctx.fillStyle = mix(pal.primary, '#5a4a8a', 0.4);
      ctx.beginPath(); ctx.roundRect?.(1300, 640, 460, 200, 40); ctx.fill();
      ctx.fillStyle = shade(mix(pal.primary, '#5a4a8a', 0.4), 0.15); ctx.fillRect(1320, 700, 420, 90);
      if (night) lamp(ctx, 260, GROUND_Y, '#e0a040', true);
      break;
    }
    case 'tavern': {
      wall(ctx, night ? '#4a3020' : '#a06a3a', 'planks');
      for (let i = -2; i < 6; i++) { ctx.fillStyle = '#5a3a1e'; ctx.fillRect(i * 500 + 100, 200, 360, 16); ctx.fillRect(i * 500 + 100, 330, 360, 16);
        for (let b = 0; b < 8; b++) { ctx.fillStyle = hslToHex(Math.floor(r() * 360), 40, 40); ctx.fillRect(i * 500 + 120 + b * 42, 140 + (b % 2) * 6, 22, 60); ctx.fillRect(i * 500 + 125 + b * 42, 270, 22, 60); } }
      for (const lx of [400, 960, 1520]) { ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(lx, EXT.y); ctx.lineTo(lx, 120); ctx.stroke(); lamp(ctx, lx, 230, '#d9a040', true); }
      floorboards(ctx, '#7a4a28');
      ctx.fillStyle = '#5a3418'; ctx.fillRect(EXT.x, 600, 900 - EXT.x, 300); ctx.fillStyle = '#7a4a24'; ctx.fillRect(EXT.x, 585, 920 - EXT.x, 24);
      for (const tx of [1250, 1700]) { ctx.fillStyle = '#6a3e1e'; ctx.beginPath(); ctx.ellipse(tx, 760, 140, 30, 0, 0, 7); ctx.fill(); ctx.fillRect(tx - 12, 760, 24, 140); }
      break;
    }
    case 'kitchen': {
      wall(ctx, night ? '#506080' : '#dff2ee', 'tiles');
      ctx.fillStyle = '#c98b52'; ctx.fillRect(EXT.x, 120, EXT.w, 240);
      for (let x = -600; x < 2600; x += 200) { ctx.strokeStyle = shade('#c98b52', -0.3); ctx.lineWidth = 6; ctx.strokeRect(x, 130, 190, 220); }
      windowFrame(ctx, 820, 400, 280, 220, sky, tod, '#ffffff');
      ctx.fillStyle = '#e8e8ee'; ctx.fillRect(EXT.x, 660, EXT.w, 30); ctx.fillStyle = '#c98b52'; ctx.fillRect(EXT.x, 690, EXT.w, GROUND_Y - 690);
      floorboards(ctx, '#b0b8c0');
      break;
    }
    case 'school': {
      wall(ctx, night ? '#4c5a6a' : '#f3e6c4');
      ctx.fillStyle = '#7a5030'; ctx.fillRect(540, 180, 840, 440); ctx.fillStyle = '#2f5a45'; ctx.fillRect(560, 200, 800, 400);
      ctx.strokeStyle = rgba('#ffffff', 0.7); ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(620, 300); ctx.lineTo(900, 300); ctx.moveTo(620, 380); ctx.lineTo(1100, 380); ctx.stroke();
      windowFrame(ctx, -300, 220, 380, 380, sky, tod, '#ffffff'); windowFrame(ctx, 1700, 220, 380, 380, sky, tod, '#ffffff');
      floorboards(ctx, '#a87a4a');
      for (const dx of [200, 760, 1320]) { ctx.fillStyle = '#c98b52'; ctx.fillRect(dx, 790, 300, 22); ctx.fillStyle = '#8a8a96'; ctx.fillRect(dx + 20, 812, 12, 90); ctx.fillRect(dx + 268, 812, 12, 90); }
      break;
    }
    case 'cave': {
      ctx.fillStyle = linear(ctx, 0, EXT.y, 0, GROUND_Y, [[0, '#14080a'], [1, '#5a1e14']]); ctx.fillRect(EXT.x, EXT.y, EXT.w, GROUND_Y - EXT.y);
      for (let i = 0; i < 24; i++) { const x = EXT.x + r() * EXT.w; ctx.fillStyle = rgba('#200808', 0.6 + r() * 0.4); ctx.beginPath(); ctx.moveTo(x - 80, EXT.y); ctx.quadraticCurveTo(x, 300 + r() * 260, x + 80, EXT.y); ctx.fill(); }
      for (let i = 0; i < 9; i++) { const x = r() * STAGE_W; ctx.strokeStyle = rgba('#1e3a12', 0.8); ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(x, EXT.y); ctx.quadraticCurveTo(x + 40, 200, x - 20, 260 + r() * 200); ctx.stroke(); }
      ground(ctx, '#4a1a10', '#1a0604');
      ctx.fillStyle = radial(ctx, 960, GROUND_Y + 60, 700, [[0, rgba('#ff9a4a', 0.35)], [1, rgba('#ff9a4a', 0)]]); ctx.fillRect(260, GROUND_Y - 600, 1400, 1300);
      chest(ctx, 960, GROUND_Y - 30, 1.4, true);
      break;
    }
    case 'desert': {
      fillSky(ctx, tod === 'day' ? { ...sky, mid: '#f7d9a0', bottom: '#fbe7c1' } : sky);
      sunOrMoon(ctx, 1500, 260, 110, sky, tod);
      hills(ctx, seed, 760, 60, night ? '#5a4a6a' : '#e8b878', 0.003);
      hills(ctx, seed + 1, 820, 40, night ? '#6a5470' : '#e0a660', 0.005);
      ground(ctx, night ? '#7a6070' : '#f0c27a', night ? '#3a2a3a' : '#d49a54');
      // ranch gate
      ctx.fillStyle = '#6b4226'; ctx.fillRect(700, 420, 34, 480); ctx.fillRect(1186, 420, 34, 480);
      ctx.beginPath(); ctx.moveTo(620, 450); ctx.lineTo(960, 330); ctx.lineTo(1300, 450); ctx.lineTo(1300, 480); ctx.lineTo(960, 362); ctx.lineTo(620, 480); ctx.fill();
      for (const [cx, s] of [[260, 1], [1680, 0.8], [-300, 1.2], [2200, 0.9]] as const) { ctx.fillStyle = night ? '#2f4a3a' : '#4f9a5a'; ctx.beginPath(); ctx.roundRect?.(cx - 26 * s, GROUND_Y - 260 * s, 52 * s, 260 * s, 26 * s); ctx.roundRect?.(cx - 90 * s, GROUND_Y - 190 * s, 30 * s, 100 * s, 15 * s); ctx.roundRect?.(cx + 58 * s, GROUND_Y - 220 * s, 30 * s, 110 * s, 15 * s); ctx.fill(); ctx.fillRect(cx - 90 * s, GROUND_Y - 110 * s, 80 * s, 24 * s); ctx.fillRect(cx + 10 * s, GROUND_Y - 130 * s, 78 * s, 24 * s); }
      ctx.fillStyle = rgba('#ffffff', 0.65); ctx.fillRect(EXT.x, GROUND_Y + 90, EXT.w, 50);
      break;
    }
    case 'town': {
      fillSky(ctx, sky); if (!night) { cloud(ctx, 200, 160, 1.3, rgba('#ffffff', 0.9)); cloud(ctx, 1300, 110, 1, rgba('#ffffff', 0.85)); } else stars(ctx, seed);
      sunOrMoon(ctx, 1650, 180, 70, sky, tod);
      hills(ctx, seed, 640, 120, night ? '#2f3a5a' : '#6d8fb0', 0.0025);
      hills(ctx, seed + 3, 700, 70, night ? '#2a4a3a' : '#7fae7a', 0.004);
      const cols = ['#c98a5a', '#e7d3a8', '#b45a3c', '#d9b97a', '#8fb0c9', '#e3c7a0'];
      // church
      ctx.fillStyle = '#efe4cf'; ctx.fillRect(820, 420, 280, 480); ctx.fillRect(920, 250, 80, 200);
      ctx.fillStyle = '#b4583c'; ctx.beginPath(); ctx.moveTo(905, 250); ctx.lineTo(960, 170); ctx.lineTo(1015, 250); ctx.fill(); ctx.beginPath(); ctx.moveTo(800, 420); ctx.lineTo(960, 330); ctx.lineTo(1120, 420); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(960, 320, 26, 0, 7); ctx.fill(); ctx.strokeStyle = '#333'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(960, 320); ctx.lineTo(960, 302); ctx.moveTo(960, 320); ctx.lineTo(974, 326); ctx.stroke();
      let bx = -700; let i = 0;
      while (bx < 2600) { const w = 220 + r() * 160; if (bx + w > 780 && bx < 1140) { bx = 1150; continue; } building(ctx, bx, w, 300 + r() * 220, cols[i % cols.length], '#8a4a3a', seed + i, true); bx += w + 20 + r() * 60; i++; }
      ground(ctx, night ? '#6a5a5a' : '#e8cf9a', night ? '#3a3030' : '#caa56a');
      if (night) { ctx.fillStyle = rgba('#0a0f30', 0.25); ctx.fillRect(EXT.x, EXT.y, EXT.w, EXT.h); }
      break;
    }
    case 'city': {
      fillSky(ctx, sky); if (night) stars(ctx, seed, 80); else cloud(ctx, 400, 160, 1.2, rgba('#ffffff', 0.9));
      for (let x = -800; x < 2700; x += 140 + r() * 60) { ctx.fillStyle = night ? '#2a2f50' : '#9fb7cf'; ctx.fillRect(x, 300 + r() * 250, 130, 700); }
      let bx = -700; let i = 0;
      while (bx < 2600) { const w = 240 + r() * 180; building(ctx, bx, w, 380 + r() * 260, hslToHex(Math.floor(r() * 360), 35, night ? 35 : 68), '#6a6a80', seed + i); bx += w + 30; i++; }
      ctx.fillStyle = '#b8b8c0'; ctx.fillRect(EXT.x, GROUND_Y, EXT.w, 40);
      ground(ctx, '#6a6a74', '#3a3a44');
      ctx.fillStyle = '#ffffff'; for (let x = -700; x < 2600; x += 220) ctx.fillRect(x, GROUND_Y + 140, 120, 14);
      break;
    }
    case 'beach': {
      const sunset = tod === 'day' ? sky : skyFor('sunset', pal);
      fillSky(ctx, tod === 'night' ? sky : sunset, 700); if (night) stars(ctx, seed);
      sunOrMoon(ctx, 960, 640, 110, tod === 'night' ? sky : sunset, tod === 'night' ? 'night' : 'sunset');
      ctx.fillStyle = linear(ctx, 0, 700, 0, GROUND_Y, [[0, night ? '#1a2a50' : '#3a3a7a'], [1, night ? '#0a1430' : '#1a2a5a']]); ctx.fillRect(EXT.x, 700, EXT.w, GROUND_Y - 700 + 2);
      for (let i = 0; i < 12; i++) { ctx.fillStyle = rgba('#ffd08a', 0.6 - i * 0.04); const w = 220 - i * 14; ctx.fillRect(960 - w / 2, 712 + i * 10, w, 4); }
      ground(ctx, night ? '#5a4a6a' : '#d9a07a', night ? '#2a2034' : '#8a5a4a');
      ctx.fillStyle = night ? '#0a0a18' : '#2a1428';
      for (const [x, h, l] of [[-200, 760, 0.5], [150, 640, 0.3], [1700, 700, -0.4], [2050, 820, -0.6], [520, 520, 0.2], [1420, 560, -0.25]] as const) palm(ctx, x, GROUND_Y + 30, h, night ? '#0a0a18' : '#2a1428', l);
      break;
    }
    case 'sea': {
      fillSky(ctx, { top: '#060c1c', mid: '#14243e', bottom: '#2a3a5a', sun: '#9ab', ambient: 0.4 });
      for (let i = 0; i < 6; i++) { ctx.fillStyle = rgba('#1a2540', 0.85); cloud(ctx, -600 + i * 600, 80 + (i % 2) * 70, 2.6, rgba('#1c2742', 0.9)); }
      for (let l = 0; l < 4; l++) hills(ctx, seed + l, 560 + l * 70, 50 + l * 10, mix('#1d3a6a', '#0a1830', l / 4), 0.006 + l * 0.001);
      // boat deck (perspective planks)
      ctx.fillStyle = '#6b4a2e'; ctx.beginPath(); ctx.moveTo(EXT.x, EXT.y + EXT.h); ctx.lineTo(420, 700); ctx.lineTo(1500, 700); ctx.lineTo(EXT.x + EXT.w, EXT.y + EXT.h); ctx.fill();
      ctx.strokeStyle = rgba('#2a1808', 0.6); ctx.lineWidth = 5;
      for (let i = 0; i <= 12; i++) { const t = i / 12; ctx.beginPath(); ctx.moveTo(420 + t * 1080, 700); ctx.lineTo(EXT.x + t * EXT.w, EXT.y + EXT.h); ctx.stroke(); }
      ctx.fillStyle = '#4a3020'; ctx.fillRect(900, -400, 28, 1110);
      ctx.fillStyle = rgba('#c8c8d0', 0.55); ctx.beginPath(); ctx.moveTo(930, -300); ctx.lineTo(1300, 560); ctx.lineTo(930, 560); ctx.fill();
      ctx.strokeStyle = '#3a2416'; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(420, 700); ctx.lineTo(120, 520); ctx.moveTo(1500, 700); ctx.lineTo(1800, 520); ctx.stroke();
      break;
    }
    case 'jungle': {
      fillSky(ctx, night ? { ...sky, top: '#06141a', mid: '#0e2a30', bottom: '#1a3a3a' } : { ...sky, mid: '#bde6c4', bottom: '#e8f7d8' });
      for (let l = 0; l < 4; l++) {
        const c = night ? mix('#0e3a36', '#04120f', l / 3) : mix('#9bd28a', '#1f5a30', l / 3);
        for (let i = 0; i < 14; i++) { const x = EXT.x + i * 280 + l * 90 + r() * 60; roundTree(ctx, x, GROUND_Y - 120 + l * 40, 1.6 + l * 0.35 + r() * 0.3, c, shade(c, -0.3)); }
      }
      ground(ctx, night ? '#0e2a24' : '#5a8a3a', night ? '#041210' : '#2f5a22');
      ctx.fillStyle = night ? rgba('#7affd8', 0.12) : rgba('#fff3b0', 0.35);
      ctx.beginPath(); ctx.moveTo(860, GROUND_Y - 10); ctx.lineTo(1060, GROUND_Y - 10); ctx.lineTo(1500, EXT.y + EXT.h); ctx.lineTo(420, EXT.y + EXT.h); ctx.fill();
      for (const [x, s] of [[-150, 1], [2050, -1]] as const) { ctx.fillStyle = night ? '#03100c' : '#1d4a26'; for (let k = 0; k < 5; k++) { ctx.save(); ctx.translate(x, GROUND_Y - 200 - k * 160); ctx.rotate(s * (0.4 + k * 0.1)); ctx.beginPath(); ctx.ellipse(s * 200, 0, 240, 60, 0, 0, 7); ctx.fill(); ctx.restore(); } }
      break;
    }
    case 'park': {
      fillSky(ctx, sky); if (night) stars(ctx, seed); else { cloud(ctx, 220, 180, 1.4, rgba('#ffffff', 0.95)); cloud(ctx, 1350, 120, 1.1, rgba('#ffffff', 0.9)); }
      sunOrMoon(ctx, 1650, 200, 80, sky, tod);
      hills(ctx, seed, 740, 80, night ? '#1f3a2a' : '#8fd18a', 0.003);
      for (let i = 0; i < 9; i++) roundTree(ctx, -500 + i * 360 + r() * 80, 820, 1 + r() * 0.5, night ? '#1a4030' : hslToHex(110 + r() * 30, 45, 42), '#6a4428');
      ground(ctx, night ? '#2a4a30' : '#7cc46a', night ? '#10261a' : '#4f9a45');
      ctx.fillStyle = '#8a5a34'; ctx.fillRect(1250, 760, 300, 20); ctx.fillRect(1250, 710, 300, 16); ctx.fillRect(1270, 780, 14, 80); ctx.fillRect(1516, 780, 14, 80);
      for (let i = 0; i < 40; i++) { ctx.fillStyle = ['#ff6b8a', '#ffd24a', '#ffffff', '#b48aff'][i % 4]; ctx.beginPath(); ctx.arc(EXT.x + r() * EXT.w, GROUND_Y + 30 + r() * 240, 6 + r() * 6, 0, 7); ctx.fill(); }
      break;
    }
    case 'mountain': {
      fillSky(ctx, sky); if (night) stars(ctx, seed);
      sunOrMoon(ctx, 1500, 220, 80, sky, tod);
      ctx.fillStyle = night ? '#2a3050' : '#8a9ac0';
      for (let i = 0; i < 7; i++) { const x = -800 + i * 560; ctx.beginPath(); ctx.moveTo(x - 400, GROUND_Y); ctx.lineTo(x, 200 + r() * 200); ctx.lineTo(x + 400, GROUND_Y); ctx.fill(); }
      ctx.fillStyle = '#ffffff'; for (let i = 0; i < 7; i++) { const x = -800 + i * 560; const py = 200 + mulberry32(seed)() * 0; void py; }
      hills(ctx, seed + 2, 760, 80, night ? '#1f3a3a' : '#6fa07a', 0.003);
      for (let i = 0; i < 16; i++) pine(ctx, EXT.x + r() * EXT.w, 860, 1 + r() * 0.8, night ? '#0e2a20' : '#2f6a40');
      ground(ctx, night ? '#2a3a2a' : '#7aa860', night ? '#10200f' : '#4a7a3a');
      break;
    }
    case 'space': {
      ctx.fillStyle = linear(ctx, 0, EXT.y, 0, EXT.y + EXT.h, [[0, '#090418'], [0.5, '#1c0f3a'], [1, '#0a0620']]); ctx.fillRect(EXT.x, EXT.y, EXT.w, EXT.h);
      ctx.fillStyle = radial(ctx, 700, 300, 700, [[0, rgba(pal.primary, 0.35)], [1, rgba(pal.primary, 0)]]); ctx.fillRect(EXT.x, EXT.y, EXT.w, EXT.h);
      stars(ctx, seed, 400);
      ctx.fillStyle = pal.warm; ctx.beginPath(); ctx.arc(1550, 260, 120, 0, 7); ctx.fill();
      ctx.strokeStyle = rgba('#ffffff', 0.6); ctx.lineWidth = 10; ctx.beginPath(); ctx.ellipse(1550, 260, 200, 40, -0.3, 0, 7); ctx.stroke();
      ctx.fillStyle = '#6a5a8a'; ctx.beginPath(); ctx.ellipse(960, GROUND_Y + 900, 2200, 1000, 0, 0, 7); ctx.fill();
      break;
    }
    case 'studio':
    default: {
      ctx.fillStyle = linear(ctx, 0, EXT.y, 0, EXT.y + EXT.h, [[0, shade(pal.bg, 0.05)], [1, shade(pal.bg, -0.3)]]); ctx.fillRect(EXT.x, EXT.y, EXT.w, EXT.h);
      ctx.fillStyle = radial(ctx, 960, 500, 1200, [[0, rgba(pal.primary, 0.3)], [1, rgba(pal.primary, 0)]]); ctx.fillRect(EXT.x, EXT.y, EXT.w, EXT.h);
      break;
    }
  }
  // interior night tint
  if (night && ['library', 'room', 'tavern', 'kitchen', 'school'].includes(preset)) {
    ctx.fillStyle = rgba('#141a40', 0.28); ctx.fillRect(EXT.x, EXT.y, EXT.w, EXT.h);
  }
}

/** paints a user/AI image so it covers the stage and extends with soft edges */
export function paintImageBackground(ctx: Ctx, img: CanvasImageSource & { width: number; height: number }) {
  const s = Math.max(STAGE_W / img.width, STAGE_H / img.height);
  const w = img.width * s, h = img.height * s;
  const x = (STAGE_W - w) / 2, y = (STAGE_H - h) / 2;
  // extensions: stretch edge strips outward
  const strip = Math.max(2, Math.round(img.height * 0.04));
  ctx.drawImage(img, 0, 0, img.width, strip, EXT.x, EXT.y, EXT.w, y - EXT.y + 2);
  ctx.drawImage(img, 0, img.height - strip, img.width, strip, EXT.x, y + h - 2, EXT.w, EXT.y + EXT.h - (y + h) + 2);
  const sx = Math.max(2, Math.round(img.width * 0.04));
  ctx.drawImage(img, 0, 0, sx, img.height, EXT.x, y, x - EXT.x + 2, h);
  ctx.drawImage(img, img.width - sx, 0, sx, img.height, x + w - 2, y, EXT.x + EXT.w - (x + w) + 2, h);
  // soft falloff into the extended (vertical-framing) area, no hard seam at the image edge
  const top = ctx.createLinearGradient(0, y, 0, EXT.y); top.addColorStop(0, 'rgba(0,0,0,0)'); top.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = top; ctx.fillRect(EXT.x, EXT.y, EXT.w, y - EXT.y);
  const bot = ctx.createLinearGradient(0, y + h, 0, EXT.y + EXT.h); bot.addColorStop(0, 'rgba(0,0,0,0)'); bot.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = bot; ctx.fillRect(EXT.x, y + h, EXT.w, EXT.y + EXT.h - y - h);
  ctx.drawImage(img, x, y, w, h);
}
