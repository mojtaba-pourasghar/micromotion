// Code-drawn characters: toon (Nika-like), bean (Viko-like), stick (reel-like),
// animals, and user-provided artwork with procedural motion.
import type { Character, CharacterLook } from '../types';
import type { ExprDef, Limb, PoseDef } from './rig';
import { shade, rgba, mix } from '../util';

type Ctx = CanvasRenderingContext2D;
export type ImageLike = CanvasImageSource & { width: number; height: number };

export const ADULT_H = 560; // world px for a height-1.0 character

export interface DrawState {
  pose: PoseDef;
  poseName: string;
  expr: ExprDef;
  mouth: number;   // 0..1 lip-sync openness
  blink: number;   // 0..1
  facing: 1 | -1;
  item?: string | null;
  time: number;
  talking: number;
  bob: number;     // vertical bob in px
}

export function charHeight(c: Character) {
  const base = c.style === 'stick' ? 0.92 : 1;
  if (c.role === 'cat' || c.role === 'dog') return ADULT_H * 0.36;
  if (c.role === 'monkey' || c.role === 'rabbit') return ADULT_H * 0.42;
  if (c.role === 'bear') return ADULT_H * 0.8;
  if (c.role === 'bird') return ADULT_H * 0.24;
  return ADULT_H * c.look.height * base;
}

/** head centre in local coords (for camera framing) */
export function headAnchor(c: Character): { y: number; r: number } {
  const H = charHeight(c);
  if (c.role === 'cat' || c.role === 'dog') return { y: -H * 0.72, r: H * 0.25 };
  if (c.role === 'monkey' || c.role === 'rabbit' || c.role === 'bear') return { y: -H * 0.7, r: H * 0.22 };
  if (c.role === 'bird') return { y: -H * 0.6, r: H * 0.3 };
  if (c.custom) return { y: -H * 0.82, r: H * 0.14 };
  if (c.style === 'toon') { const kid = c.look.height < 0.85; return { y: -H * (kid ? 0.79 : 0.83), r: H * (kid ? 0.165 : 0.125) }; }
  if (c.style === 'bean') return { y: -H * 0.82, r: H * 0.1 };
  return { y: -H * 0.82, r: H * 0.13 };
}

function outline(c: string) { return shade(c, -0.6); }

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function limb(side: -1 | 1, x: number, y: number, l: Limb, len1: number, len2: number) {
  const ex = x + side * Math.sin(l[0]) * len1, ey = y + Math.cos(l[0]) * len1;
  const hx = ex + side * Math.sin(l[1]) * len2, hy = ey + Math.cos(l[1]) * len2;
  return { ex, ey, hx, hy };
}

function strokeLimb(ctx: Ctx, pts: { x: number; y: number }[], w: number, color: string, ol: string, olw: number) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  if (olw > 0) { ctx.strokeStyle = ol; ctx.lineWidth = w + olw * 2; ctx.stroke(); }
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
}

function circle(ctx: Ctx, x: number, y: number, r: number, fill: string, ol?: string, olw = 0) {
  ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  if (ol && olw) { ctx.strokeStyle = ol; ctx.lineWidth = olw; ctx.stroke(); }
}

// ------------------------------------------------------------------ face ----

export function drawFace(ctx: Ctx, cx: number, cy: number, R: number, e: ExprDef, s: DrawState, look: Pick<CharacterLook, 'eyes' | 'blush' | 'freckles' | 'glasses' | 'skin'>, detail: 'toon' | 'simple') {
  const eyeDX = R * 0.36, eyeY = cy - R * 0.02;
  const open = Math.max(0.06, e.eyeOpen * (1 - s.blink));
  const ew = R * (detail === 'toon' ? 0.21 : 0.13), eh = R * (detail === 'toon' ? 0.27 : 0.15) * open;
  const ink = '#2a1a14';
  // blush
  if (look.blush && e.blush > 0) {
    ctx.fillStyle = rgba('#ff6f7d', 0.28 * e.blush);
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * R * 0.55, cy + R * 0.28, R * 0.17, R * 0.1, 0, 0, 7); ctx.fill(); }
  }
  if (look.freckles) { ctx.fillStyle = rgba('#a0522d', 0.55); for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) circle(ctx, cx + sx * R * (0.45 + i * 0.07), cy + R * (0.2 + (i % 2) * 0.05), R * 0.022, rgba('#a0522d', 0.55)); }
  for (const sx of [-1, 1]) {
    const ex = cx + sx * eyeDX;
    if (detail === 'toon') {
      if (e.mouth === 'open' && e.eyeOpen < 0.3) {
        // happy closed eyes ^ ^
        ctx.strokeStyle = ink; ctx.lineWidth = R * 0.06; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(ex, eyeY + R * 0.05, ew, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
        continue;
      }
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(ex, eyeY, ew, Math.max(0.5, eh), 0, 0, 7); ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = R * 0.03; ctx.stroke();
      if (open > 0.2) {
        ctx.save(); ctx.beginPath(); ctx.ellipse(ex, eyeY, ew, Math.max(0.5, eh), 0, 0, 7); ctx.clip();
        const px = ex + e.lookX * ew * 0.45 * s.facing, py = eyeY + e.lookY * eh * 0.4;
        circle(ctx, px, py, ew * 0.72 * e.pupil, look.eyes);
        circle(ctx, px, py, ew * 0.4 * e.pupil, '#1a0f0a');
        circle(ctx, px + ew * 0.25, py - ew * 0.3, ew * 0.22, '#ffffff');
        circle(ctx, px - ew * 0.2, py + ew * 0.25, ew * 0.09, rgba('#ffffff', 0.8));
        ctx.restore();
        // upper lid line
        ctx.strokeStyle = ink; ctx.lineWidth = R * 0.055; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.ellipse(ex, eyeY, ew * 1.02, Math.max(0.5, eh * 1.02), 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
      }
    } else {
      // simple dot eyes
      if (open < 0.3 || (e.mouth === 'open' && e.eyeOpen < 0.3)) { ctx.strokeStyle = ink; ctx.lineWidth = R * 0.07; ctx.beginPath(); ctx.moveTo(ex - ew, eyeY); ctx.lineTo(ex + ew, eyeY); ctx.stroke(); }
      else { ctx.fillStyle = ink; ctx.beginPath(); ctx.ellipse(ex + e.lookX * ew * 0.3 * s.facing, eyeY, ew * 0.75 * e.pupil, eh * 1.1, 0, 0, 7); ctx.fill(); circle(ctx, ex + ew * 0.25, eyeY - eh * 0.4, ew * 0.25, '#fff'); }
    }
    // brows
    const by = eyeY - R * (detail === 'toon' ? 0.36 : 0.3) - e.browY * R * 0.18;
    const inner = -sx * e.brow * R * 0.12;
    ctx.strokeStyle = ink; ctx.lineWidth = R * (detail === 'toon' ? 0.06 : 0.07); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ex + sx * ew * 1.1, by + R * 0.02); ctx.quadraticCurveTo(ex, by - R * 0.05, ex - sx * ew * 1.0, by + inner * sx * -1 - e.brow * R * 0.1 * 0 + (e.brow < 0 ? -inner * sx : -Math.abs(inner))); ctx.stroke();
  }
  if (look.glasses) {
    ctx.strokeStyle = '#c99a3a'; ctx.lineWidth = R * 0.04;
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + sx * eyeDX, eyeY, ew * 1.55, 0, 7); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - eyeDX + ew * 1.55, eyeY); ctx.lineTo(cx + eyeDX - ew * 1.55, eyeY); ctx.stroke();
  }
  // nose
  if (detail === 'toon') { ctx.strokeStyle = rgba(shade(look.skin, -0.45), 0.8); ctx.lineWidth = R * 0.035; ctx.beginPath(); ctx.moveTo(cx + R * 0.02, cy + R * 0.12); ctx.quadraticCurveTo(cx + R * 0.08, cy + R * 0.22, cx - R * 0.03, cy + R * 0.24); ctx.stroke(); }
  drawMouth(ctx, cx, cy + R * (detail === 'toon' ? 0.45 : 0.42), R, e, s.mouth, detail);
  drawExtra(ctx, cx, cy, R, e, s.time);
}

function drawMouth(ctx: Ctx, mx: number, my: number, R: number, e: ExprDef, open: number, detail: 'toon' | 'simple') {
  const w = R * 0.32 * e.mouthW;
  const ink = '#3a1a14';
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const o = Math.max(open, e.mouth === 'o' ? 0.55 : e.mouth === 'open' ? 0.6 : 0);
  if (o > 0.08) {
    const h = R * 0.32 * o;
    const ww = e.mouth === 'o' ? w * 0.6 : w;
    ctx.fillStyle = '#5a1d1d';
    ctx.beginPath();
    if (e.mouth === 'frown' || e.mouth === 'wavy') { ctx.ellipse(mx, my + h * 0.1, ww, h * 0.6, 0, 0, 7); }
    else { ctx.moveTo(mx - ww, my - h * 0.15); ctx.quadraticCurveTo(mx, my - h * 0.35, mx + ww, my - h * 0.15); ctx.quadraticCurveTo(mx + ww * 0.8, my + h, mx, my + h); ctx.quadraticCurveTo(mx - ww * 0.8, my + h, mx - ww, my - h * 0.15); }
    ctx.fill();
    if (detail === 'toon') {
      ctx.save(); ctx.clip();
      ctx.fillStyle = '#ff7f8a'; ctx.beginPath(); ctx.ellipse(mx, my + h * 0.85, ww * 0.6, h * 0.45, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(mx - ww, my - h * 0.4, ww * 2, h * 0.28);
      ctx.restore();
    }
    ctx.strokeStyle = ink; ctx.lineWidth = R * 0.035; ctx.stroke();
    return;
  }
  ctx.strokeStyle = ink; ctx.lineWidth = R * (detail === 'toon' ? 0.05 : 0.06);
  ctx.beginPath();
  switch (e.mouth) {
    case 'grin': ctx.moveTo(mx - w, my - R * 0.03); ctx.quadraticCurveTo(mx, my + R * 0.2, mx + w, my - R * 0.03); ctx.closePath(); ctx.fillStyle = '#ffffff'; ctx.fill(); break;
    case 'smile': ctx.moveTo(mx - w, my); ctx.quadraticCurveTo(mx, my + R * 0.12, mx + w, my); break;
    case 'frown': ctx.moveTo(mx - w, my + R * 0.06); ctx.quadraticCurveTo(mx, my - R * 0.08, mx + w, my + R * 0.06); break;
    case 'flat': ctx.moveTo(mx - w, my); ctx.lineTo(mx + w, my); break;
    case 'smirk': ctx.moveTo(mx - w, my + R * 0.02); ctx.quadraticCurveTo(mx + w * 0.2, my + R * 0.06, mx + w, my - R * 0.05); break;
    case 'wavy': ctx.moveTo(mx - w, my); ctx.quadraticCurveTo(mx - w / 2, my - R * 0.06, mx, my); ctx.quadraticCurveTo(mx + w / 2, my + R * 0.06, mx + w, my); break;
    default: ctx.moveTo(mx - w, my); ctx.quadraticCurveTo(mx, my + R * 0.1, mx + w, my);
  }
  ctx.stroke();
}

function drawExtra(ctx: Ctx, cx: number, cy: number, R: number, e: ExprDef, time: number) {
  switch (e.extra) {
    case 'sweat': {
      const y = cy - R * 0.55 + ((time * 0.6) % 1) * R * 0.25;
      ctx.fillStyle = '#7fd0ff'; ctx.beginPath(); ctx.moveTo(cx + R * 0.85, y - R * 0.14);
      ctx.quadraticCurveTo(cx + R * 0.97, y + R * 0.02, cx + R * 0.85, y + R * 0.06); ctx.quadraticCurveTo(cx + R * 0.73, y + R * 0.02, cx + R * 0.85, y - R * 0.14); ctx.fill();
      ctx.strokeStyle = '#2a7ab0'; ctx.lineWidth = R * 0.02; ctx.stroke(); break;
    }
    case 'tear': {
      const y = cy + R * 0.12 + ((time * 0.8) % 1) * R * 0.35;
      ctx.fillStyle = rgba('#7fd0ff', 0.9); ctx.beginPath(); ctx.ellipse(cx - R * 0.38, y, R * 0.04, R * 0.07, 0, 0, 7); ctx.fill(); break;
    }
    case 'anger': {
      ctx.strokeStyle = '#e53935'; ctx.lineWidth = R * 0.06; const ax = cx + R * 0.75, ay = cy - R * 0.75; const p = 1 + Math.sin(time * 10) * 0.08;
      for (let i = 0; i < 4; i++) { ctx.save(); ctx.translate(ax, ay); ctx.rotate(i * Math.PI / 2); ctx.beginPath(); ctx.arc(R * 0.12 * p, R * 0.12 * p, R * 0.09 * p, Math.PI, Math.PI * 1.5); ctx.stroke(); ctx.restore(); }
      break;
    }
    case 'question': {
      ctx.fillStyle = '#e53935'; ctx.font = `900 ${R * 0.45}px Vazirmatn`; ctx.textAlign = 'center';
      ctx.fillText('؟', cx + R * 1.05, cy - R * 0.9 + Math.sin(time * 3) * R * 0.05); break;
    }
    case 'sparkle': {
      const a = 0.5 + 0.5 * Math.sin(time * 6);
      ctx.fillStyle = rgba('#ffd54a', a);
      for (const [dx, dy, s] of [[-1.05, -0.9, 0.12], [1.0, -0.7, 0.09]] as const) {
        const x = cx + dx * R, y = cy + dy * R, r = s * R;
        ctx.beginPath(); ctx.moveTo(x, y - r * 2); ctx.quadraticCurveTo(x, y, x + r * 2, y); ctx.quadraticCurveTo(x, y, x, y + r * 2); ctx.quadraticCurveTo(x, y, x - r * 2, y); ctx.quadraticCurveTo(x, y, x, y - r * 2); ctx.fill();
      }
      break;
    }
    case 'zzz': {
      ctx.fillStyle = rgba('#ffffff', 0.85); ctx.font = `900 ${R * 0.3}px Vazirmatn`;
      for (let i = 0; i < 3; i++) { const k = (time * 0.5 + i / 3) % 1; ctx.globalAlpha = 1 - k; ctx.fillText('z', cx + R * (0.8 + k * 0.5), cy - R * (0.6 + k * 0.8)); }
      ctx.globalAlpha = 1; break;
    }
  }
}

// ----------------------------------------------------------------- items ----

export function drawItem(ctx: Ctx, item: string, x: number, y: number, s: number, time: number) {
  const k = item.trim();
  ctx.save(); ctx.translate(x, y);
  if (/سکه|coin|طلا/.test(k)) {
    circle(ctx, 0, 0, 22 * s, '#ffcf3a', '#b8860b', 4 * s); ctx.fillStyle = '#b8860b'; ctx.font = `900 ${22 * s}px Vazirmatn`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★', 0, 1);
    ctx.fillStyle = rgba('#ffffff', 0.5 + 0.5 * Math.sin(time * 8)); ctx.beginPath(); ctx.arc(-8 * s, -8 * s, 4 * s, 0, 7); ctx.fill();
  } else if (/کتاب|book|دفتر/.test(k)) {
    ctx.rotate(-0.1); ctx.fillStyle = '#c0392b'; rr(ctx, -45 * s, -60 * s, 90 * s, 120 * s, 8 * s); ctx.fill(); ctx.strokeStyle = '#6e1a12'; ctx.lineWidth = 4 * s; ctx.stroke();
    ctx.fillStyle = '#f5e6c8'; ctx.fillRect(-30 * s, -30 * s, 60 * s, 30 * s); ctx.fillStyle = '#6e1a12'; ctx.fillRect(-20 * s, -20 * s, 40 * s, 4 * s); ctx.fillRect(-20 * s, -10 * s, 30 * s, 4 * s);
  } else if (/نقشه|کاغذ|نامه|map|paper|letter|یادداشت/.test(k)) {
    ctx.rotate(0.06); ctx.fillStyle = '#f3e7c9'; ctx.beginPath(); ctx.moveTo(-80 * s, -45 * s); ctx.lineTo(80 * s, -50 * s); ctx.lineTo(84 * s, 45 * s); ctx.lineTo(-78 * s, 50 * s); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#a08a5a'; ctx.lineWidth = 3 * s; ctx.stroke();
    ctx.setLineDash([6 * s, 6 * s]); ctx.strokeStyle = '#8a6a3a'; ctx.beginPath(); ctx.moveTo(-60 * s, 20 * s); ctx.quadraticCurveTo(0, -30 * s, 55 * s, 10 * s); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 5 * s; ctx.beginPath(); ctx.moveTo(45 * s, 0); ctx.lineTo(62 * s, 18 * s); ctx.moveTo(62 * s, 0); ctx.lineTo(45 * s, 18 * s); ctx.stroke();
  } else if (/چراغ|فانوس|flashlight|lamp|torch/.test(k)) {
    ctx.fillStyle = rgba('#fff3b0', 0.25); ctx.beginPath(); ctx.moveTo(0, -30 * s); ctx.lineTo(200 * s, -110 * s); ctx.lineTo(200 * s, 60 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e53935'; rr(ctx, -50 * s, -16 * s, 70 * s, 32 * s, 8 * s); ctx.fill(); ctx.fillStyle = '#ffd54a'; ctx.fillRect(18 * s, -20 * s, 14 * s, 40 * s);
  } else if (/کلید|key/.test(k)) {
    ctx.strokeStyle = '#d4a017'; ctx.lineWidth = 8 * s; ctx.beginPath(); ctx.arc(-20 * s, 0, 16 * s, 0, 7); ctx.moveTo(-4 * s, 0); ctx.lineTo(50 * s, 0); ctx.moveTo(38 * s, 0); ctx.lineTo(38 * s, 14 * s); ctx.moveTo(48 * s, 0); ctx.lineTo(48 * s, 12 * s); ctx.stroke();
  } else if (/گوشی|موبایل|phone/.test(k)) {
    ctx.fillStyle = '#222'; rr(ctx, -26 * s, -48 * s, 52 * s, 96 * s, 10 * s); ctx.fill(); ctx.fillStyle = '#6ad0ff'; rr(ctx, -20 * s, -40 * s, 40 * s, 76 * s, 5 * s); ctx.fill();
  } else if (/لیوان|فنجان|چای|cup/.test(k)) {
    ctx.fillStyle = '#ffffff'; rr(ctx, -24 * s, -30 * s, 48 * s, 56 * s, 8 * s); ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7 * s; ctx.beginPath(); ctx.arc(26 * s, -2 * s, 12 * s, -1.4, 1.4); ctx.stroke();
    ctx.fillStyle = '#b5651d'; ctx.fillRect(-20 * s, -26 * s, 40 * s, 10 * s);
  } else if (/سبد|basket/.test(k)) {
    ctx.fillStyle = '#c28a4a'; ctx.beginPath(); ctx.moveTo(-50 * s, -10 * s); ctx.lineTo(50 * s, -10 * s); ctx.lineTo(38 * s, 40 * s); ctx.lineTo(-38 * s, 40 * s); ctx.fill();
    ctx.strokeStyle = '#8a5a2a'; ctx.lineWidth = 6 * s; ctx.beginPath(); ctx.arc(0, -10 * s, 40 * s, Math.PI, 0); ctx.stroke();
  } else if (/قیچی|scissors/.test(k)) {
    ctx.strokeStyle = '#9aa'; ctx.lineWidth = 6 * s; ctx.beginPath(); ctx.moveTo(-30 * s, -20 * s); ctx.lineTo(40 * s, 15 * s); ctx.moveTo(-30 * s, 20 * s); ctx.lineTo(40 * s, -15 * s); ctx.stroke(); circle(ctx, -36 * s, -22 * s, 10 * s, 'rgba(0,0,0,0)', '#e53935', 5 * s); circle(ctx, -36 * s, 22 * s, 10 * s, 'rgba(0,0,0,0)', '#e53935', 5 * s);
  } else {
    circle(ctx, 0, 0, 26 * s, '#9b7bff', '#4a2a9a', 4 * s);
  }
  ctx.restore();
}

// ------------------------------------------------------------- headwear ----

function drawHeadwear(ctx: Ctx, kind: CharacterLook['headwear'], color: string, cx: number, cy: number, R: number, front: boolean) {
  const ol = outline(color);
  const olw = R * 0.045;
  switch (kind) {
    case 'headscarf':
      if (!front) { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(cx, cy + R * 0.15, R * 1.28, R * 1.35, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ol; ctx.lineWidth = olw; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx - R * 1.2, cy + R * 0.6); ctx.quadraticCurveTo(cx, cy + R * 1.75, cx + R * 1.2, cy + R * 0.6); ctx.lineTo(cx + R * 0.9, cy + R * 1.3); ctx.quadraticCurveTo(cx, cy + R * 1.6, cx - R * 0.9, cy + R * 1.3); ctx.fillStyle = color; ctx.fill(); }
      else { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(cx, cy - R * 0.55, R * 1.05, R * 0.6, 0, Math.PI, 0); ctx.fill(); ctx.fillStyle = rgba('#ffffff', 0.18); ctx.beginPath(); ctx.ellipse(cx - R * 0.35, cy - R * 0.85, R * 0.35, R * 0.15, -0.3, 0, 7); ctx.fill(); }
      break;
    case 'cap':
      if (front) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy - R * 0.25, R * 1.02, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.strokeStyle = ol; ctx.lineWidth = olw; ctx.stroke();
        ctx.beginPath(); ctx.ellipse(cx + R * 0.55, cy - R * 0.28, R * 0.75, R * 0.16, 0.05, 0, 7); ctx.fill(); ctx.stroke(); circle(ctx, cx, cy - R * 1.25, R * 0.09, shade(color, -0.2)); }
      break;
    case 'strawHat': case 'cowboyHat':
      if (front) { const c = color; ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(cx, cy - R * 0.62, R * 1.9, R * 0.38, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ol; ctx.lineWidth = olw; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx - R * 0.95, cy - R * 0.7); ctx.quadraticCurveTo(cx - R * 0.95, cy - R * 1.6, cx, cy - R * (kind === 'cowboyHat' ? 1.45 : 1.55)); ctx.quadraticCurveTo(cx + R * 0.95, cy - R * 1.6, cx + R * 0.95, cy - R * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = kind === 'strawHat' ? '#f2c230' : shade(c, -0.35); ctx.fillRect(cx - R * 0.95, cy - R * 0.92, R * 1.9, R * 0.2); }
      break;
    case 'witchHat':
      if (front) { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(cx, cy - R * 0.6, R * 1.7, R * 0.3, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(cx - R * 0.9, cy - R * 0.65); ctx.lineTo(cx + R * 0.15, cy - R * 2.6); ctx.lineTo(cx + R * 0.9, cy - R * 0.65); ctx.fill(); ctx.fillStyle = '#7a3d8f'; ctx.fillRect(cx - R * 0.88, cy - R * 0.9, R * 1.76, R * 0.18); }
      break;
    case 'beanie':
      if (front) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy - R * 0.3, R * 1.05, Math.PI, 0); ctx.fill(); ctx.fillStyle = shade(color, -0.2); ctx.fillRect(cx - R * 1.06, cy - R * 0.45, R * 2.12, R * 0.3); circle(ctx, cx, cy - R * 1.38, R * 0.2, shade(color, 0.3)); }
      break;
    case 'crown':
      if (front) { ctx.fillStyle = '#ffcf3a'; ctx.beginPath(); ctx.moveTo(cx - R * 0.7, cy - R * 0.75); for (let i = 0; i <= 4; i++) { ctx.lineTo(cx - R * 0.7 + i * R * 0.35, cy - R * (i % 2 ? 1.05 : 1.4)); } ctx.lineTo(cx + R * 0.7, cy - R * 0.75); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#b8860b'; ctx.lineWidth = olw; ctx.stroke(); }
      break;
  }
}

function drawHair(ctx: Ctx, look: CharacterLook, cx: number, cy: number, R: number, front: boolean) {
  if (look.headwear === 'headscarf' || look.headwear === 'witchHat') {
    if (front && look.headwear === 'headscarf' && look.hairStyle !== 'bald') { ctx.fillStyle = look.hair; ctx.beginPath(); ctx.ellipse(cx - R * 0.15, cy - R * 0.62, R * 0.78, R * 0.32, -0.12, 0, 7); ctx.fill(); }
    return;
  }
  const c = look.hair; const ol = outline(c);
  ctx.fillStyle = c; ctx.strokeStyle = ol; ctx.lineWidth = R * 0.04;
  switch (look.hairStyle) {
    case 'long':
      if (!front) { ctx.beginPath(); ctx.moveTo(cx - R * 1.05, cy - R * 0.2); ctx.quadraticCurveTo(cx - R * 1.25, cy + R * 1.4, cx - R * 0.7, cy + R * 1.5); ctx.lineTo(cx + R * 0.7, cy + R * 1.5); ctx.quadraticCurveTo(cx + R * 1.25, cy + R * 1.4, cx + R * 1.05, cy - R * 0.2); ctx.arc(cx, cy - R * 0.1, R * 1.06, 0, Math.PI, true); ctx.fill(); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(cx, cy - R * 0.12, R * 1.02, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(cx + R * 0.2, cy - R * 0.6, cx - R * 0.2, cy - R * 0.45); ctx.quadraticCurveTo(cx - R * 0.6, cy - R * 0.5, cx - R * 1.0, cy - R * 0.05); ctx.fill(); }
      break;
    case 'ponytail':
      if (!front) { ctx.beginPath(); ctx.ellipse(cx + R * 0.95, cy + R * 0.1, R * 0.35, R * 0.8, -0.35, 0, 7); ctx.fill(); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(cx, cy - R * 0.12, R * 1.03, Math.PI * 1.0, Math.PI * 2.0); ctx.quadraticCurveTo(cx + R * 0.3, cy - R * 0.55, cx - R * 1.03, cy - R * 0.1); ctx.fill(); circle(ctx, cx + R * 0.85, cy - R * 0.55, R * 0.14, '#ff6b8a'); }
      break;
    case 'bun':
      if (!front) { circle(ctx, cx, cy - R * 1.12, R * 0.42, c, ol, R * 0.04); }
      else { ctx.beginPath(); ctx.arc(cx, cy - R * 0.1, R * 1.04, Math.PI * 1.0, Math.PI * 2.0); ctx.quadraticCurveTo(cx + R * 0.4, cy - R * 0.62, cx, cy - R * 0.55); ctx.quadraticCurveTo(cx - R * 0.4, cy - R * 0.62, cx - R * 1.04, cy - R * 0.1); ctx.fill(); ctx.strokeStyle = rgba(ol, 0.4); ctx.beginPath(); ctx.moveTo(cx - R * 0.5, cy - R * 0.85); ctx.quadraticCurveTo(cx, cy - R * 0.7, cx + R * 0.5, cy - R * 0.85); ctx.stroke(); }
      break;
    case 'spiky':
      if (front) { ctx.beginPath(); ctx.moveTo(cx - R * 1.05, cy - R * 0.05); for (let i = 0; i <= 8; i++) { const a = Math.PI + (i / 8) * Math.PI; const rr2 = i % 2 ? R * 1.45 : R * 1.0; ctx.lineTo(cx + Math.cos(a) * rr2, cy - R * 0.15 + Math.sin(a) * rr2); } ctx.quadraticCurveTo(cx + R * 0.4, cy - R * 0.4, cx - R * 0.2, cy - R * 0.5); ctx.quadraticCurveTo(cx - R * 0.6, cy - R * 0.4, cx - R * 1.05, cy - R * 0.05); ctx.fill(); ctx.stroke(); }
      break;
    case 'curly':
      if (front) for (let i = 0; i < 9; i++) { const a = Math.PI * 1.02 + (i / 8) * Math.PI * 0.96; circle(ctx, cx + Math.cos(a) * R * 0.95, cy - R * 0.15 + Math.sin(a) * R * 0.95, R * 0.3, c, ol, R * 0.03); }
      break;
    case 'short':
      if (front) { ctx.beginPath(); ctx.arc(cx, cy - R * 0.12, R * 1.03, Math.PI * 1.0, Math.PI * 2.0); ctx.quadraticCurveTo(cx + R * 0.5, cy - R * 0.5, cx + R * 0.1, cy - R * 0.62); ctx.quadraticCurveTo(cx - R * 0.5, cy - R * 0.45, cx - R * 1.03, cy - R * 0.12); ctx.fill(); ctx.stroke(); }
      break;
    case 'bald':
      if (front && look.beard) { /* side tufts */ circle(ctx, cx - R * 0.95, cy - R * 0.05, R * 0.2, c); circle(ctx, cx + R * 0.95, cy - R * 0.05, R * 0.2, c); }
      break;
  }
}

// ------------------------------------------------------------- toon body ----

function drawToon(ctx: Ctx, c: Character, s: DrawState) {
  const L = c.look; const H = charHeight(c); const kid = L.height < 0.85;
  const p = s.pose;
  const R = H * (kid ? 0.165 : 0.125);
  const olw = H * 0.006;
  const hipY = -H * (kid ? 0.36 : 0.42) + p.squat * H;
  const shY = -H * (kid ? 0.6 : 0.69) + p.squat * H - p.shoulders * H * 0.3;
  const shW = H * (kid ? 0.11 : 0.12) * L.build;
  const legLen = (H * (kid ? 0.36 : 0.42)) / 2;
  const armLen = H * (kid ? 0.13 : 0.155);
  const limbW = H * (kid ? 0.065 : 0.06);
  const skin = L.skin;

  ctx.save();
  ctx.rotate(p.lean);
  // shadow handled by renderer; legs
  for (const side of [-1, 1] as const) {
    const l = side < 0 ? p.ll : p.rl;
    const hx = side * H * 0.05 * L.build;
    const g = limb(side, hx, hipY, l, legLen, legLen);
    const pants = L.outfit === 'dress' ? skin : L.pants;
    strokeLimb(ctx, [{ x: hx, y: hipY }, { x: g.ex, y: g.ey }, { x: g.hx, y: g.hy - H * 0.02 }], limbW * 1.05, pants, outline(pants), olw);
    // shoe
    ctx.fillStyle = L.shoes; ctx.beginPath(); ctx.ellipse(g.hx + side * H * 0.02, g.hy - H * 0.012, H * 0.055, H * 0.03, 0, 0, 7); ctx.fill(); ctx.strokeStyle = outline(L.shoes); ctx.lineWidth = olw; ctx.stroke();
    ctx.fillStyle = rgba('#ffffff', 0.7); ctx.fillRect(g.hx - H * 0.035 + side * H * 0.02, g.hy - H * 0.006, H * 0.07, H * 0.008);
  }
  // torso
  const tTop = shY - H * 0.02, tBot = hipY + H * (L.outfit === 'dress' ? 0.12 : L.outfit === 'coat' ? 0.09 : 0.03);
  const oc = L.outfitColor;
  ctx.beginPath();
  if (L.outfit === 'dress') {
    ctx.moveTo(-shW, tTop); ctx.lineTo(shW, tTop); ctx.quadraticCurveTo(shW * 1.05, hipY - H * 0.05, shW * 1.55, tBot); ctx.lineTo(-shW * 1.55, tBot); ctx.quadraticCurveTo(-shW * 1.05, hipY - H * 0.05, -shW, tTop);
  } else {
    const r = shW * 0.45;
    ctx.moveTo(-shW + r, tTop); ctx.lineTo(shW - r, tTop); ctx.quadraticCurveTo(shW, tTop, shW * 1.02, tTop + r);
    ctx.lineTo(shW * 1.08, tBot); ctx.lineTo(-shW * 1.08, tBot); ctx.lineTo(-shW * 1.02, tTop + r); ctx.quadraticCurveTo(-shW, tTop, -shW + r, tTop);
  }
  ctx.closePath(); ctx.fillStyle = oc; ctx.fill(); ctx.strokeStyle = outline(oc); ctx.lineWidth = olw; ctx.stroke();
  ctx.save(); ctx.clip();
  ctx.fillStyle = rgba('#000000', 0.12); ctx.fillRect(shW * 0.45, tTop, shW, tBot - tTop); // side shade
  switch (L.outfit) {
    case 'hoodie':
      ctx.fillStyle = shade(oc, -0.12); rr(ctx, -shW * 0.6, hipY - H * 0.1, shW * 1.2, H * 0.08, H * 0.02); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = H * 0.006; ctx.beginPath(); ctx.moveTo(-shW * 0.22, tTop + H * 0.03); ctx.lineTo(-shW * 0.22, tTop + H * 0.11); ctx.moveTo(shW * 0.22, tTop + H * 0.03); ctx.lineTo(shW * 0.22, tTop + H * 0.11); ctx.stroke();
      break;
    case 'cardigan': case 'coat':
      ctx.fillStyle = L.outfitColor2; ctx.fillRect(-shW * 0.18, tTop, shW * 0.36, tBot - tTop);
      for (let i = 0; i < 4; i++) circle(ctx, shW * 0.0, tTop + H * 0.05 + i * (tBot - tTop) / 5, H * 0.008, '#f2c230');
      break;
    case 'dress':
      for (let i = 0; i < 4; i++) circle(ctx, 0, tTop + H * 0.05 + i * H * 0.06, H * 0.008, '#f2c230');
      ctx.fillStyle = shade(oc, -0.15); rr(ctx, shW * 0.25, hipY - H * 0.06, shW * 0.45, H * 0.06, H * 0.01); ctx.fill();
      break;
    case 'apron':
      ctx.fillStyle = '#ffffff'; rr(ctx, -shW * 0.7, tTop + H * 0.06, shW * 1.4, tBot - tTop, H * 0.02); ctx.fill(); ctx.strokeStyle = '#d33'; ctx.lineWidth = H * 0.008; ctx.stroke();
      break;
    case 'suit':
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(-shW * 0.35, tTop); ctx.lineTo(0, tTop + H * 0.12); ctx.lineTo(shW * 0.35, tTop); ctx.fill();
      ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.moveTo(-H * 0.012, tTop + H * 0.02); ctx.lineTo(H * 0.012, tTop + H * 0.02); ctx.lineTo(H * 0.02, tTop + H * 0.12); ctx.lineTo(0, tTop + H * 0.14); ctx.lineTo(-H * 0.02, tTop + H * 0.12); ctx.fill();
      break;
    case 'stripes':
      ctx.fillStyle = L.outfitColor2; for (let x = -shW * 1.2; x < shW * 1.2; x += shW * 0.42) ctx.fillRect(x, tTop, shW * 0.16, tBot - tTop);
      break;
    default:
      ctx.fillStyle = shade(oc, -0.15); ctx.fillRect(-shW * 1.1, hipY - H * 0.015, shW * 2.2, H * 0.03);
  }
  ctx.restore();

  // neck + head (head tilts)
  const headX = 0, headY = shY - R * (kid ? 0.95 : 1.05);
  ctx.save();
  ctx.translate(headX, shY); ctx.rotate(p.head * 0.5); ctx.translate(-headX, -shY);
  ctx.fillStyle = shade(skin, -0.1); ctx.fillRect(-R * 0.22, shY - R * 0.4, R * 0.44, R * 0.45);
  if (L.outfit === 'hoodie') { ctx.fillStyle = shade(oc, -0.05); ctx.beginPath(); ctx.ellipse(0, shY - H * 0.005, shW * 0.95, H * 0.035, 0, 0, 7); ctx.fill(); ctx.strokeStyle = outline(oc); ctx.lineWidth = olw; ctx.stroke(); }
  drawHeadwear(ctx, L.headwear, L.headwearColor, headX, headY, R, false);
  drawHair(ctx, L, headX, headY, R, false);
  // ears
  for (const sx of [-1, 1]) { circle(ctx, headX + sx * R * 0.98, headY + R * 0.08, R * 0.17, skin, outline(skin), olw); }
  ctx.beginPath(); ctx.ellipse(headX, headY, R, R * 1.04, 0, 0, 7); ctx.fillStyle = skin; ctx.fill(); ctx.strokeStyle = outline(skin); ctx.lineWidth = olw; ctx.stroke();
  ctx.save(); ctx.clip(); ctx.fillStyle = rgba('#000000', 0.06); ctx.beginPath(); ctx.arc(headX + R * 0.6, headY + R * 0.2, R * 0.9, 0, 7); ctx.fill(); ctx.restore();
  if (L.beard) { ctx.fillStyle = L.hair; ctx.beginPath(); ctx.moveTo(headX - R * 0.85, headY + R * 0.15); ctx.quadraticCurveTo(headX, headY + R * 1.7, headX + R * 0.85, headY + R * 0.15); ctx.quadraticCurveTo(headX, headY + R * 0.75, headX - R * 0.85, headY + R * 0.15); ctx.fill(); }
  drawFace(ctx, headX, headY + R * 0.08, R, s.expr, s, L, 'toon');
  drawHair(ctx, L, headX, headY, R, true);
  drawHeadwear(ctx, L.headwear, L.headwearColor, headX, headY, R, true);
  ctx.restore();

  // arms (sleeves + hands)
  const handR = H * (kid ? 0.03 : 0.028);
  let itemHand: { x: number; y: number } | null = null;
  const holdingBoth = s.poseName === 'hold';
  if (s.item && holdingBoth) itemHand = { x: 0, y: shY + armLen * 1.15 };
  if (s.item && holdingBoth) drawItem(ctx, s.item, itemHand!.x, itemHand!.y, H / 520, s.time);
  for (const side of [-1, 1] as const) {
    const a = side < 0 ? p.la : p.ra;
    const sx = side * shW * 0.92, sy = shY + H * 0.015;
    const g = limb(side, sx, sy, a, armLen, armLen * 0.95);
    const sleeve = L.outfit === 'dress' && L.outfitColor ? L.outfitColor : L.outfitColor;
    strokeLimb(ctx, [{ x: sx, y: sy }, { x: g.ex, y: g.ey }, { x: g.hx, y: g.hy }], limbW, sleeve, outline(sleeve), olw);
    ctx.fillStyle = shade(sleeve, -0.12); ctx.beginPath(); ctx.arc(g.hx, g.hy, limbW * 0.55, 0, 7); ctx.fill();
    circle(ctx, g.hx + side * Math.sin(a[1]) * handR * 0.6, g.hy + Math.cos(a[1]) * handR * 0.6, handR, skin, outline(skin), olw);
    if (s.poseName === 'point' && side === 1) {
      const fx = g.hx + Math.sin(a[1]) * handR * 2.2, fy = g.hy + Math.cos(a[1]) * handR * 2.2;
      strokeLimb(ctx, [{ x: g.hx, y: g.hy }, { x: fx, y: fy }], handR * 0.6, skin, outline(skin), olw);
    }
    if (s.item && !holdingBoth && side === 1) drawItem(ctx, s.item, g.hx + Math.sin(a[1]) * handR * 2, g.hy + Math.cos(a[1]) * handR * 2 - handR, H / 640, s.time);
  }
  ctx.restore();
}

// ------------------------------------------------------------- bean body ----

function drawBean(ctx: Ctx, c: Character, s: DrawState) {
  const L = c.look; const H = charHeight(c); const p = s.pose;
  const ink = '#3a2a1a'; const line = H * 0.011;
  const bodyTop = -H * 0.66 + p.squat * H, bodyBot = -H * 0.3 + p.squat * H;
  const bw = H * 0.13 * L.build;
  const legLen = H * 0.15;
  ctx.save(); ctx.rotate(p.lean);
  for (const side of [-1, 1] as const) {
    const l = side < 0 ? p.ll : p.rl;
    const hx = side * bw * 0.35;
    const g = limb(side, hx, bodyBot - H * 0.02, l, legLen, legLen);
    strokeLimb(ctx, [{ x: hx, y: bodyBot - H * 0.02 }, { x: g.ex, y: g.ey }, { x: g.hx, y: g.hy - H * 0.02 }], line, ink, ink, 0);
    ctx.fillStyle = shade(L.shoes === '#e9e9ef' ? '#a0603a' : L.shoes, 0); ctx.beginPath(); ctx.ellipse(g.hx + side * H * 0.025, g.hy - H * 0.018, H * 0.05, H * 0.025, side * 0.15, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = line * 0.6; ctx.stroke();
  }
  // bean body
  const oc = L.outfitColor;
  ctx.beginPath(); ctx.ellipse(0, (bodyTop + bodyBot) / 2, bw, (bodyBot - bodyTop) / 2, 0, 0, 7);
  ctx.fillStyle = oc; ctx.fill();
  ctx.save(); ctx.clip();
  if (L.outfit === 'stripes') { ctx.fillStyle = L.outfitColor2; for (let x = -bw; x < bw; x += bw * 0.38) { ctx.beginPath(); ctx.ellipse(x, (bodyTop + bodyBot) / 2, bw * 0.08, (bodyBot - bodyTop) / 2, 0, 0, 7); ctx.fill(); } }
  if (L.outfit === 'apron') { ctx.fillStyle = '#ffffff'; ctx.fillRect(-bw * 0.6, bodyTop + (bodyBot - bodyTop) * 0.25, bw * 1.2, bodyBot - bodyTop); }
  if (L.outfit === 'dress') { ctx.fillStyle = shade(oc, -0.3); ctx.fillRect(-bw, bodyTop + (bodyBot - bodyTop) * 0.45, bw * 2, (bodyBot - bodyTop) * 0.12); }
  ctx.fillStyle = rgba('#ffffff', 0.15); ctx.beginPath(); ctx.ellipse(-bw * 0.35, bodyTop + (bodyBot - bodyTop) * 0.3, bw * 0.25, (bodyBot - bodyTop) * 0.18, -0.3, 0, 7); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = ink; ctx.lineWidth = line * 0.7; ctx.beginPath(); ctx.ellipse(0, (bodyTop + bodyBot) / 2, bw, (bodyBot - bodyTop) / 2, 0, 0, 7); ctx.stroke();
  // head
  const R = H * 0.1;
  const hy = bodyTop - R * 0.85;
  ctx.save(); ctx.translate(0, bodyTop); ctx.rotate(p.head * 0.5); ctx.translate(0, -bodyTop);
  const headCol = L.skin === '#f2d0b0' ? '#f7efe6' : mix(L.skin, '#ffffff', 0.55);
  if (L.beard) { ctx.fillStyle = '#e8e4dc'; ctx.beginPath(); ctx.moveTo(-R * 0.8, hy + R * 0.2); ctx.quadraticCurveTo(0, hy + R * 2.4, R * 0.8, hy + R * 0.2); ctx.fill(); }
  circle(ctx, 0, hy, R, headCol, ink, line * 0.6);
  drawFace(ctx, 0, hy + R * 0.05, R, s.expr, s, { ...L, blush: true, freckles: false }, 'simple');
  drawHeadwear(ctx, L.headwear === 'none' && c.role !== 'girl' ? 'none' : L.headwear, L.headwearColor, 0, hy, R * 1.05, true);
  ctx.restore();
  // arms: thin lines + white round hands
  for (const side of [-1, 1] as const) {
    const a = side < 0 ? p.la : p.ra;
    const sx = side * bw * 0.85, sy = bodyTop + (bodyBot - bodyTop) * 0.25;
    const g = limb(side, sx, sy, a, H * 0.13, H * 0.12);
    strokeLimb(ctx, [{ x: sx, y: sy }, { x: g.ex, y: g.ey }, { x: g.hx, y: g.hy }], line, ink, ink, 0);
    circle(ctx, g.hx, g.hy, H * 0.022, '#ffffff', ink, line * 0.5);
    if (s.item && side === 1) drawItem(ctx, s.item, g.hx + Math.sin(a[1]) * H * 0.04, g.hy + Math.cos(a[1]) * H * 0.04, H / 600, s.time);
  }
  ctx.restore();
}

// ------------------------------------------------------------ stick body ----

function drawStick(ctx: Ctx, c: Character, s: DrawState) {
  const L = c.look; const H = charHeight(c); const p = s.pose;
  const ink = '#141414'; const line = H * 0.014;
  const R = H * 0.13;
  const neckY = -H * 0.64 + p.squat * H, hipY = -H * 0.36 + p.squat * H;
  ctx.save(); ctx.rotate(p.lean);
  ctx.lineCap = 'round';
  for (const side of [-1, 1] as const) {
    const g = limb(side, 0, hipY, side < 0 ? p.ll : p.rl, H * 0.18, H * 0.18);
    strokeLimb(ctx, [{ x: 0, y: hipY }, { x: g.ex, y: g.ey }, { x: g.hx, y: g.hy }], line, ink, ink, 0);
  }
  strokeLimb(ctx, [{ x: 0, y: neckY }, { x: 0, y: hipY }], line, ink, ink, 0);
  for (const side of [-1, 1] as const) {
    const a = side < 0 ? p.la : p.ra;
    const g = limb(side, 0, neckY + H * 0.04, a, H * 0.14, H * 0.13);
    strokeLimb(ctx, [{ x: 0, y: neckY + H * 0.04 }, { x: g.ex, y: g.ey }, { x: g.hx, y: g.hy }], line, ink, ink, 0);
    if (s.item && side === 1) drawItem(ctx, s.item, g.hx, g.hy, H / 600, s.time);
  }
  const hy = neckY - R * 0.95;
  ctx.save(); ctx.translate(0, neckY); ctx.rotate(p.head * 0.5); ctx.translate(0, -neckY);
  circle(ctx, 0, hy, R, L.headColor, ink, line * 0.8);
  ctx.save(); ctx.beginPath(); ctx.arc(0, hy, R, 0, 7); ctx.clip(); ctx.fillStyle = rgba('#000000', 0.12); ctx.beginPath(); ctx.arc(R * 0.5, hy + R * 0.4, R, 0, 7); ctx.fill(); ctx.restore();
  drawFace(ctx, 0, hy + R * 0.1, R, s.expr, s, { ...L, blush: false, freckles: false, glasses: L.glasses }, 'simple');
  drawHeadwear(ctx, L.headwear === 'none' ? 'cap' : L.headwear, L.headwear === 'none' ? '#e53935' : L.headwearColor, 0, hy, R, true);
  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------- animals ----

function drawCat(ctx: Ctx, c: Character, s: DrawState, dog = false) {
  const H = charHeight(c); const ink = '#1a1a1a'; const fur = dog ? '#c98a4a' : '#2a2a30'; const belly = '#f4f4f4';
  const olw = H * 0.015;
  // tail
  ctx.strokeStyle = fur; ctx.lineWidth = H * 0.07; ctx.lineCap = 'round';
  const tw = Math.sin(s.time * 2.4) * 0.4;
  ctx.beginPath(); ctx.moveTo(H * 0.2, -H * 0.12); ctx.quadraticCurveTo(H * (0.55 + tw * 0.2), -H * 0.2, H * (0.45 + tw * 0.3), -H * 0.6); ctx.stroke();
  // body
  ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, -H * 0.3, H * 0.27, H * 0.32, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = olw; ctx.stroke();
  ctx.fillStyle = belly; ctx.beginPath(); ctx.ellipse(0, -H * 0.25, H * 0.14, H * 0.24, 0, 0, 7); ctx.fill();
  for (const sx of [-1, 1]) { ctx.fillStyle = belly; ctx.beginPath(); ctx.ellipse(sx * H * 0.1, -H * 0.02, H * 0.08, H * 0.045, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.stroke(); }
  // head
  const hy = -H * 0.72 + s.pose.squat * H, R = H * 0.25;
  ctx.save(); ctx.translate(0, -H * 0.55); ctx.rotate(s.pose.head * 0.4); ctx.translate(0, H * 0.55);
  for (const sx of [-1, 1]) {
    ctx.fillStyle = fur; ctx.beginPath();
    if (dog) { ctx.ellipse(sx * R * 0.95, hy + R * 0.2, R * 0.28, R * 0.6, sx * 0.3, 0, 7); }
    else { ctx.moveTo(sx * R * 0.85, hy - R * 0.2); ctx.lineTo(sx * R * 0.75, hy - R * 1.15); ctx.lineTo(sx * R * 0.2, hy - R * 0.75); }
    ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = olw; ctx.stroke();
    if (!dog) { ctx.fillStyle = '#f7a8b8'; ctx.beginPath(); ctx.moveTo(sx * R * 0.72, hy - R * 0.35); ctx.lineTo(sx * R * 0.68, hy - R * 0.95); ctx.lineTo(sx * R * 0.32, hy - R * 0.7); ctx.fill(); }
  }
  ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, hy, R, R * 0.88, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.stroke();
  ctx.fillStyle = belly; ctx.beginPath(); ctx.ellipse(0, hy + R * 0.35, R * 0.55, R * 0.45, 0, 0, 7); ctx.fill();
  ctx.fillStyle = belly; ctx.beginPath(); ctx.moveTo(0, hy - R * 0.85); ctx.lineTo(R * 0.2, hy); ctx.lineTo(-R * 0.2, hy); ctx.fill();
  const e = s.expr; const open = Math.max(0.08, e.eyeOpen * (1 - s.blink));
  for (const sx of [-1, 1]) { ctx.fillStyle = dog ? '#3a2a1a' : '#f2b233'; ctx.beginPath(); ctx.ellipse(sx * R * 0.38, hy - R * 0.05, R * 0.17, R * 0.2 * open, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = olw * 0.7; ctx.stroke(); if (open > 0.3) { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.ellipse(sx * R * 0.38 + e.lookX * R * 0.05, hy - R * 0.05, R * 0.06, R * 0.15 * open, 0, 0, 7); ctx.fill(); circle(ctx, sx * R * 0.38 + R * 0.06, hy - R * 0.12, R * 0.04, '#fff'); } }
  circle(ctx, 0, hy + R * 0.22, R * 0.07, '#f7889a');
  drawMouth(ctx, 0, hy + R * 0.38, R * 0.8, e, s.mouth, 'simple');
  ctx.strokeStyle = rgba('#ffffff', 0.7); ctx.lineWidth = olw * 0.5;
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(sx * R * 0.3, hy + R * 0.28); ctx.lineTo(sx * R * 1.0, hy + R * (0.15 + i * 0.12)); ctx.stroke(); }
  // collar
  ctx.restore();
  ctx.strokeStyle = '#e53935'; ctx.lineWidth = H * 0.035; ctx.beginPath(); ctx.ellipse(0, -H * 0.53, H * 0.16, H * 0.04, 0, 0.2, Math.PI - 0.2); ctx.stroke();
  circle(ctx, 0, -H * 0.49, H * 0.025, '#f2c230', ink, olw * 0.5);
}

// ------------------------------------------------- monkey / rabbit / bear ----
function drawCritter(ctx: Ctx, c: Character, s: DrawState) {
  const H = charHeight(c); const ink = '#4a2a12'; const olw = H * 0.016;
  const kind = c.role;
  const fur = c.look.hair && kind !== 'monkey' ? (kind === 'rabbit' ? '#efe6dc' : '#8a5a33') : '#c9772f';
  const face = kind === 'monkey' ? '#f6cf98' : kind === 'rabbit' ? '#ffffff' : '#d9a56b';
  const p = s.pose; const cheer = s.poseName === 'cheer' || s.talking > 0.5;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // tail
  if (kind === 'monkey') {
    const tw = Math.sin(s.time * 2.2) * 0.25;
    ctx.strokeStyle = ink; ctx.lineWidth = H * 0.06; ctx.beginPath(); ctx.moveTo(H * 0.12, -H * 0.2); ctx.bezierCurveTo(H * 0.5, -H * 0.1, H * (0.55 + tw * 0.2), -H * 0.55, H * (0.32 + tw * 0.2), -H * 0.5); ctx.stroke();
    ctx.strokeStyle = fur; ctx.lineWidth = H * 0.04; ctx.stroke();
  } else if (kind === 'rabbit') circle(ctx, H * 0.2, -H * 0.18, H * 0.07, '#ffffff', ink, olw);
  // legs
  for (const sx of [-1, 1]) { ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(sx * H * 0.1, -H * 0.06, H * 0.08, H * 0.07, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = olw; ctx.stroke(); }
  // body
  ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, -H * 0.3, H * 0.18, H * 0.23, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = olw; ctx.stroke();
  ctx.fillStyle = face; ctx.beginPath(); ctx.ellipse(0, -H * 0.27, H * 0.11, H * 0.16, 0, 0, 7); ctx.fill();
  // arms (raised when cheering/talking, like the jungle reel)
  for (const sx of [-1, 1]) {
    const up = cheer ? -1 : (p.ra[0] + p.la[0]) * 0.2;
    const ax = sx * H * 0.16, ay = -H * 0.42; const ang = cheer ? sx * (0.5 + 0.15 * Math.sin(s.time * 6 + sx)) - Math.PI / 2 * (1 + up * 0.1) : sx * 0.35 + Math.PI / 2;
    const ex = ax + Math.cos(ang) * H * 0.22, ey = ay + Math.sin(ang) * H * 0.22;
    ctx.strokeStyle = ink; ctx.lineWidth = H * 0.075; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = fur; ctx.lineWidth = H * 0.05; ctx.stroke();
    circle(ctx, ex, ey, H * 0.04, face, ink, olw * 0.8);
  }
  // head
  const R = H * 0.2; const hy = -H * 0.68 + p.squat * H;
  ctx.save(); ctx.translate(0, hy); ctx.rotate(p.head * 0.4);
  if (kind === 'rabbit') for (const sx of [-1, 1]) { ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(sx * R * 0.4, -R * 1.45, R * 0.28, R * 0.85, sx * 0.15, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = olw; ctx.stroke(); ctx.fillStyle = '#f7b3c2'; ctx.beginPath(); ctx.ellipse(sx * R * 0.4, -R * 1.4, R * 0.13, R * 0.6, sx * 0.15, 0, 7); ctx.fill(); }
  else for (const sx of [-1, 1]) { circle(ctx, sx * R * (kind === 'bear' ? 0.75 : 1.0), kind === 'bear' ? -R * 0.75 : -R * 0.05, R * (kind === 'bear' ? 0.32 : 0.36), fur, ink, olw); circle(ctx, sx * R * (kind === 'bear' ? 0.75 : 1.0), kind === 'bear' ? -R * 0.75 : -R * 0.05, R * 0.2, face); }
  circle(ctx, 0, 0, R, fur, ink, olw);
  // face mask
  ctx.fillStyle = face; ctx.beginPath();
  if (kind === 'monkey') { ctx.ellipse(-R * 0.3, -R * 0.15, R * 0.42, R * 0.5, 0, 0, 7); ctx.ellipse(R * 0.3, -R * 0.15, R * 0.42, R * 0.5, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(0, R * 0.35, R * 0.62, R * 0.45, 0, 0, 7); }
  else ctx.ellipse(0, R * 0.3, R * 0.5, R * 0.4, 0, 0, 7);
  ctx.fill();
  const e = s.expr; const open = Math.max(0.08, e.eyeOpen * (1 - s.blink));
  for (const sx of [-1, 1]) { ctx.fillStyle = '#1a120c'; ctx.beginPath(); ctx.ellipse(sx * R * 0.3 + e.lookX * R * 0.05, -R * 0.15, R * 0.1, R * 0.14 * open, 0, 0, 7); ctx.fill(); if (open > 0.4) circle(ctx, sx * R * 0.3 + R * 0.04, -R * 0.2, R * 0.035, '#fff'); }
  circle(ctx, 0, R * 0.18, R * 0.07, kind === 'rabbit' ? '#f7889a' : '#3a2010');
  drawMouth(ctx, 0, R * 0.45, R * 0.75, e, s.mouth, 'simple');
  ctx.restore();
}

function drawBird(ctx: Ctx, c: Character, s: DrawState) {
  const H = charHeight(c); const ink = '#2a2a2a'; const col = c.look.outfitColor || '#ffcc33';
  const hop = Math.abs(Math.sin(s.time * 5)) * H * 0.04 * s.talking;
  ctx.save(); ctx.translate(0, -hop);
  for (const sx of [-1, 1]) { ctx.strokeStyle = '#e0892a'; ctx.lineWidth = H * 0.03; ctx.beginPath(); ctx.moveTo(sx * H * 0.08, -H * 0.15); ctx.lineTo(sx * H * 0.1, 0); ctx.stroke(); }
  circle(ctx, 0, -H * 0.5, H * 0.36, col, ink, H * 0.02);
  const flap = Math.sin(s.time * (s.talking ? 14 : 3)) * 0.4;
  for (const sx of [-1, 1]) { ctx.save(); ctx.translate(sx * H * 0.3, -H * 0.5); ctx.rotate(sx * (0.4 + flap)); ctx.fillStyle = shade(col, -0.15); ctx.beginPath(); ctx.ellipse(sx * H * 0.06, 0, H * 0.14, H * 0.08, 0, 0, 7); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = H * 0.015; ctx.stroke(); ctx.restore(); }
  const e = s.expr; const open = Math.max(0.08, e.eyeOpen * (1 - s.blink));
  for (const sx of [-1, 1]) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(sx * H * 0.12, -H * 0.62, H * 0.07, H * 0.08 * open, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(sx * H * 0.12, -H * 0.61, H * 0.035 * Math.min(1, open + 0.2), 0, 7); ctx.fill(); }
  const m = s.mouth; ctx.fillStyle = '#f39a1e'; ctx.strokeStyle = ink; ctx.lineWidth = H * 0.012;
  ctx.beginPath(); ctx.moveTo(-H * 0.07, -H * 0.5); ctx.lineTo(H * 0.07, -H * 0.5); ctx.lineTo(0, -H * (0.42 - m * 0.04)); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-H * 0.06, -H * (0.5 - m * 0.05)); ctx.lineTo(H * 0.06, -H * (0.5 - m * 0.05)); ctx.lineTo(0, -H * (0.38 - m * 0.06)); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

// ------------------------------------------------------------ custom art ----

export function drawCustom(ctx: Ctx, c: Character, s: DrawState, imgs: { base?: ImageLike; talk?: ImageLike }) {
  const H = charHeight(c);
  const img = s.mouth > 0.3 && imgs.talk ? imgs.talk : imgs.base;
  if (!img) return;
  const anchor = c.custom?.anchorY ?? 1;
  const sc = H / (img.height * anchor);
  const breathe = 1 + Math.sin(s.time * 2.1 + c.seed) * 0.012;
  const talkBounce = s.talking ? Math.abs(Math.sin(s.time * 9)) * 0.015 * s.mouth : 0;
  const squash = 1 + talkBounce;
  const w = img.width * sc, h = img.height * sc;
  ctx.save();
  ctx.rotate(s.pose.lean * 0.6 + s.pose.head * 0.08);
  ctx.scale(1 / Math.sqrt(squash), breathe * squash);
  ctx.drawImage(img, -w / 2, -h * anchor, w, h);
  ctx.restore();
}

// ------------------------------------------------------------- dispatcher ----

export function drawCharacter(ctx: Ctx, c: Character, s: DrawState, custom?: { base?: ImageLike; talk?: ImageLike }) {
  ctx.save();
  ctx.translate(0, s.bob);
  if (s.facing === -1) ctx.scale(-1, 1);
  // ground contact shadow
  const H = charHeight(c);
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(0, -s.bob + 2, H * 0.16, H * 0.025, 0, 0, 7); ctx.fill();
  if ((c.group ?? 1) > 1) { drawGroup(ctx, c, s, custom); ctx.restore(); return; }
  drawOne(ctx, c, s, custom);
  ctx.restore();
}

/** several members of a group, each with its own timing, speaking together */
function drawGroup(ctx: Ctx, c: Character, s: DrawState, custom?: { base?: ImageLike; talk?: ImageLike }) {
  const n = c.group ?? 1; const H = charHeight(c); const gap = H * 0.62;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(b - (n - 1) / 2) - Math.abs(a - (n - 1) / 2));
  for (const i of order) {
    const off = (i - (n - 1) / 2) * gap; const k = 0.88 + ((i * 37) % 5) * 0.04; const ph = i * 1.7;
    ctx.save(); ctx.translate(off, -Math.abs(Math.sin(s.time * 3 + ph)) * H * 0.03 * (s.talking ? 1 : 0.3)); ctx.scale(k * (i % 2 ? -1 : 1), k);
    drawOne(ctx, c, { ...s, time: s.time + ph, blink: blinkAtLocal(s.time + ph * 3.1), mouth: s.mouth * (0.75 + 0.25 * Math.sin(s.time * 11 + ph)) }, custom);
    ctx.restore();
  }
}
const blinkAtLocal = (t: number) => { const p = (t % 3.7) / 3.7; return p > 0.96 ? 1 : 0; };

function drawOne(ctx: Ctx, c: Character, s: DrawState, custom?: { base?: ImageLike; talk?: ImageLike }) {
  if (c.custom && custom?.base) drawCustom(ctx, c, s, custom);
  else if (c.role === 'monkey' || c.role === 'rabbit' || c.role === 'bear') drawCritter(ctx, c, s);
  else if (c.role === 'bird') drawBird(ctx, c, s);
  else if (c.role === 'cat') drawCat(ctx, c, s);
  else if (c.role === 'dog') drawCat(ctx, c, s, true);
  else if (c.style === 'bean') drawBean(ctx, c, s);
  else if (c.style === 'stick') drawStick(ctx, c, s);
  else drawToon(ctx, c, s);
}

/** whether a character has a visible body on stage */
export function hasBody(c: Character) {
  return c.role !== 'narrator' && c.role !== 'crowd';
}
