// Persian-aware text layout for canvas. Supports *highlight* markup.
import { clamp } from './util';

export type Ctx = CanvasRenderingContext2D;

export const FONT_BODY = 'Vazirmatn';
export const FONT_DISPLAY = 'Lalezar';

export function font(size: number, weight: 400 | 700 | 900 = 700, family = FONT_BODY) {
  return `${weight} ${Math.round(size)}px ${family}`;
}

export interface Run { text: string; hl: boolean }

/** "نقطه قوت: *آزادی*" -> runs */
export function parseRich(s: string): Run[] {
  const out: Run[] = [];
  const re = /\*([^*]+)\*/g;
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), hl: false });
    out.push({ text: m[1], hl: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), hl: false });
  return out.filter((r) => r.text.length);
}
export const stripRich = (s: string) => s.replace(/\*/g, '');

interface Word { text: string; hl: boolean; w: number }

function words(ctx: Ctx, s: string): Word[] {
  const res: Word[] = [];
  for (const r of parseRich(s)) {
    for (const w of r.text.split(/\s+/).filter(Boolean)) res.push({ text: w, hl: r.hl, w: ctx.measureText(w).width });
  }
  return res;
}

/** wrap rich text to lines of words, RTL order kept logical (first word = rightmost) */
export function wrapRich(ctx: Ctx, s: string, maxW: number): Word[][] {
  const ws = words(ctx, s);
  const space = ctx.measureText(' ').width;
  const lines: Word[][] = [];
  let cur: Word[] = []; let cw = 0;
  for (const w of ws) {
    const add = (cur.length ? space : 0) + w.w;
    if (cur.length && cw + add > maxW) { lines.push(cur); cur = [w]; cw = w.w; }
    else { cur.push(w); cw += add; }
  }
  if (cur.length) lines.push(cur);
  // balance last line: avoid a single orphan word if possible
  if (lines.length >= 2 && lines[lines.length - 1].length === 1 && lines[lines.length - 2].length > 2) {
    const prev = lines[lines.length - 2];
    lines[lines.length - 1].unshift(prev.pop()!);
  }
  return lines;
}

export interface RichOpts {
  x: number; y: number; maxW: number; size: number; lineH?: number;
  color: string; hlColor: string; weight?: 400 | 700 | 900; family?: string;
  align?: 'center' | 'right'; shadow?: string; reveal?: number; // 0..1 word reveal
  stroke?: { color: string; width: number };
}

/** draws RTL rich text block, returns its height */
export function drawRich(ctx: Ctx, s: string, o: RichOpts): { height: number; width: number; lines: number } {
  ctx.save();
  ctx.font = font(o.size, o.weight ?? 700, o.family ?? FONT_BODY);
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  const lines = wrapRich(ctx, s, o.maxW);
  const lh = o.lineH ?? o.size * 1.45;
  const space = ctx.measureText(' ').width;
  const total = lines.reduce((n, l) => n + l.length, 0);
  const shown = o.reveal === undefined ? total : Math.floor(clamp(o.reveal) * total + 0.0001);
  let idx = 0; let maxWidth = 0;
  lines.forEach((line, li) => {
    const lw = line.reduce((a, w) => a + w.w, 0) + space * (line.length - 1);
    maxWidth = Math.max(maxWidth, lw);
    let x = (o.align ?? 'center') === 'center' ? o.x + lw / 2 : o.x;
    const y = o.y + li * lh;
    for (const w of line) {
      if (idx >= shown) { idx++; continue; }
      if (o.shadow) { ctx.shadowColor = o.shadow; ctx.shadowBlur = o.size * 0.25; ctx.shadowOffsetY = o.size * 0.06; }
      if (o.stroke) { ctx.lineJoin = 'round'; ctx.strokeStyle = o.stroke.color; ctx.lineWidth = o.stroke.width; ctx.strokeText(w.text, x, y); }
      ctx.fillStyle = w.hl ? o.hlColor : o.color;
      ctx.fillText(w.text, x, y);
      x -= w.w + space;
      idx++;
    }
  });
  ctx.restore();
  return { height: lines.length * lh, width: maxWidth, lines: lines.length };
}

export function measureRich(ctx: Ctx, s: string, size: number, maxW: number, weight: 400 | 700 | 900 = 700, family = FONT_BODY) {
  ctx.save();
  ctx.font = font(size, weight, family);
  const lines = wrapRich(ctx, s, maxW);
  const space = ctx.measureText(' ').width;
  const w = Math.max(0, ...lines.map((l) => l.reduce((a, x) => a + x.w, 0) + space * (l.length - 1)));
  ctx.restore();
  return { width: w, lines: lines.length };
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function pill(ctx: Ctx, cx: number, cy: number, text: string, size: number, bg: string, fg: string, opts: { padX?: number; stroke?: string; weight?: 400 | 700 | 900 } = {}) {
  ctx.save();
  ctx.font = font(size, opts.weight ?? 700);
  ctx.direction = 'rtl';
  const tw = ctx.measureText(text).width;
  const padX = opts.padX ?? size * 0.8;
  const w = tw + padX * 2, h = size * 1.9;
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fillStyle = bg; ctx.fill();
  if (opts.stroke) { ctx.lineWidth = size * 0.12; ctx.strokeStyle = opts.stroke; ctx.stroke(); }
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + size * 0.05);
  ctx.restore();
  return { w, h };
}
