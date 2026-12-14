// Screen-space graphics: logo, subtitles with speaker chips, title/paper cards,
// day counter, HUD, quiz countdown, SFX words, notes, CTA and brand outro.
import type { Character, FormatSpec, Palette, Project, SubtitleStyle, TLLine, TLOverlay } from './types';
import { drawRich, font, FONT_DISPLAY, pill, roundRect, measureRich } from './text';
import { clamp, ease, inOut, prog, rgba, shade, toFaDigits, readableOn, hash01 } from './util';
import { drawCharacter, type ImageLike } from './characters/draw';
import { POSES, EXPRESSIONS, animatePose, blinkAt } from './characters/rig';
import { drawConfetti } from './fx';

type Ctx = CanvasRenderingContext2D;

export interface OverlayEnv {
  ctx: Ctx; W: number; H: number; u: number; fmt: FormatSpec; pal: Palette; project: Project;
  logo?: ImageLike | null;
  subtitleStyle: 'box' | 'shadow' | 'karaoke';
  /** full subtitle look (position, colours, chip) */
  sub?: SubtitleStyle;
  customArt: (c: Character, talking: boolean) => { base?: ImageLike; talk?: ImageLike } | undefined;
}

const safeRect = (e: OverlayEnv) => ({
  x: e.W * e.fmt.safe.left, y: e.H * e.fmt.safe.top,
  w: e.W * (1 - e.fmt.safe.left - e.fmt.safe.right), h: e.H * (1 - e.fmt.safe.top - e.fmt.safe.bottom),
});

// ----------------------------------------------------------------- logo ----
export function drawGamepad(ctx: Ctx, cx: number, cy: number, s: number, color: string) {
  ctx.save(); ctx.translate(cx, cy);
  ctx.fillStyle = color; roundRect(ctx, -46 * s, -24 * s, 92 * s, 48 * s, 24 * s); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-30 * s, -4 * s, 22 * s, 8 * s); ctx.fillRect(-23 * s, -11 * s, 8 * s, 22 * s);
  ctx.beginPath(); ctx.arc(20 * s, -6 * s, 5 * s, 0, 7); ctx.arc(32 * s, 4 * s, 5 * s, 0, 7); ctx.fill();
  ctx.restore();
}

export function drawLogo(e: OverlayEnv, x: number, y: number, h: number, alpha = 1, variant: 'badge' | 'plain' = 'badge') {
  const { ctx } = e;
  ctx.save(); ctx.globalAlpha = alpha;
  if (e.logo) {
    const w = (e.logo.width / e.logo.height) * h;
    if (variant === 'badge') { ctx.fillStyle = 'rgba(255,255,255,0.92)'; roundRect(ctx, x - h * 0.12, y - h * 0.12, w + h * 0.24, h * 1.24, h * 0.25); ctx.fill(); }
    ctx.drawImage(e.logo, x, y, w, h);
    ctx.restore(); return w;
  }
  ctx.font = font(h * 0.34, 900);
  const name = e.project.logoText || e.project.name;
  const tw = ctx.measureText(name).width;
  const w = h * 1.25 + tw + h * 0.3;
  if (variant === 'badge') { ctx.fillStyle = 'rgba(255,255,255,0.92)'; roundRect(ctx, x, y, w, h, h * 0.25); ctx.fill(); }
  drawGamepad(ctx, x + h * 0.62, y + h / 2, h / 75, e.pal.primary);
  ctx.fillStyle = variant === 'badge' ? '#1d1b2e' : '#ffffff'; ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText(name, x + w - h * 0.2, y + h * 0.42);
  ctx.font = font(h * 0.14, 700); ctx.fillStyle = rgba(variant === 'badge' ? '#1d1b2e' : '#ffffff', 0.6); ctx.direction = 'ltr'; ctx.textAlign = 'right';
  ctx.fillText(e.project.name.toUpperCase().slice(0, 24), x + w - h * 0.2, y + h * 0.76);
  ctx.restore();
  return w;
}

// ------------------------------------------------------------- subtitles ----
export function drawSubtitle(e: OverlayEnv, line: TLLine, t: number, chipColor: string) {
  const { ctx, W, H, u } = e;
  const a = inOut(t, line.start - 0.05, line.end + 0.15, 0.18, 0.18);
  if (a <= 0) return;
  const sr = safeRect(e);
  const portrait = H > W;
  const st = e.sub;
  const size = (portrait ? 46 : 40) * u * (st?.size ?? 1);
  const maxW = Math.min(sr.w * 0.86, (portrait ? 860 : 1100) * u);
  // a learned/set position is honoured, but never outside the platform safe area
  const bottom = st?.y ? Math.min(sr.y + sr.h - 10 * u, H * st.y + size * 1.1) : sr.y + sr.h - (portrait ? 30 : 10) * u;
  ctx.save(); ctx.globalAlpha = a;
  if (e.subtitleStyle === 'shadow') {
    const m = measureRich(ctx, line.text, size * 1.05, maxW, 900);
    const lh = size * 1.05 * 1.45;
    const y0 = bottom - m.lines * lh + lh / 2 - 80 * u;
    const hl = line.emotion === 'scared' || line.emotion === 'angry' ? '#ff5a4a' : line.narration ? '#ffd23f' : '#ffd23f';
    const text = line.narration ? line.text : `«${line.text}»`;
    drawRich(ctx, text, { x: W / 2, y: y0, maxW, size: size * 1.05, color: line.narration ? '#ffffff' : '#ffe27a', hlColor: hl, weight: 900, shadow: 'rgba(0,0,0,0.85)', stroke: { color: 'rgba(0,0,0,0.55)', width: size * 0.14 } });
    ctx.restore(); return;
  }
  if (e.subtitleStyle === 'karaoke') {
    const m = measureRich(ctx, line.text, size, maxW, 900);
    const lh = size * 1.45;
    const boxH = m.lines * lh + 34 * u, boxW = Math.min(sr.w, maxW + 60 * u);
    const by = bottom - boxH;
    ctx.fillStyle = rgba(st?.boxColor ?? '#1c1a2c', st?.boxAlpha ?? 0.88); roundRect(ctx, W / 2 - boxW / 2, by, boxW, boxH, 20 * u); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 2 * u; ctx.stroke();
    // word-by-word: past words bright, upcoming dim, keywords accent
    const reveal = line.words.filter((w) => w.start <= t).length / Math.max(1, line.words.length);
    drawRich(ctx, line.text, { x: W / 2, y: by + 17 * u + lh / 2, maxW, size, color: 'rgba(255,255,255,0.35)', hlColor: rgba(e.pal.accent, 0.35), weight: 900 });
    drawRich(ctx, line.text, { x: W / 2, y: by + 17 * u + lh / 2, maxW, size, color: '#ffffff', hlColor: e.pal.accent, weight: 900, reveal: Math.max(reveal, 0.0001) });
    ctx.restore(); return;
  }
  // box with speaker chip
  const m = measureRich(ctx, line.text, size, maxW, 700);
  const lh = size * 1.5;
  const boxW = m.width + 70 * u, boxH = m.lines * lh + 36 * u;
  const bx = W / 2 - boxW / 2, by = bottom - boxH;
  const lift = (1 - ease.outCubic(clamp((t - line.start + 0.05) / 0.25))) * 18 * u;
  ctx.translate(0, lift);
  ctx.fillStyle = rgba(st?.boxColor ?? '#262028', st?.boxAlpha ?? 0.86); roundRect(ctx, bx, by, boxW, boxH, 16 * u); ctx.fill();
  drawRich(ctx, line.text, { x: W / 2, y: by + 18 * u + lh / 2, maxW, size, color: st?.textColor ?? '#ffffff', hlColor: e.pal.warm, weight: 700, lineH: lh });
  chipColor = st?.chipColor && !line.speakerId ? st.chipColor : chipColor;
  if ((st?.chip ?? true) && line.speakerName && !(line.narration && line.speakerName === 'راوی' && e.project.kind === 'explainer')) {
    ctx.font = font(size * 0.5, 900);
    const cw = ctx.measureText(line.speakerName).width + 26 * u;
    pill(ctx, bx + boxW - cw / 2 - 8 * u, by - 2 * u, line.speakerName, size * 0.48, chipColor, readableOn(chipColor), { padX: 13 * u, weight: 900 });
  }
  ctx.restore();
}

// ------------------------------------------------------------ paper card ----
function paperCard(ctx: Ctx, cx: number, cy: number, w: number, h: number, rot: number, u: number, pins = false) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 24 * u; ctx.shadowOffsetY = 10 * u;
  ctx.fillStyle = '#f5ead0'; roundRect(ctx, -w / 2, -h / 2, w, h, 10 * u); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 4 * u; roundRect(ctx, -w / 2 + 10 * u, -h / 2 + 10 * u, w - 20 * u, h - 20 * u, 6 * u); ctx.stroke();
  if (pins) for (const sx of [-1, 1]) { ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.arc(sx * (w / 2 - 22 * u), -h / 2 + 22 * u, 9 * u, 0, 7); ctx.fill(); }
  ctx.restore();
}

function drawTitle(e: OverlayEnv, o: TLOverlay, t: number) {
  const d = o.directive as { type: 'title'; title: string; subtitle?: string };
  const { ctx, W, H, u } = e;
  const a = inOut(t, o.start, o.end, 0.5, 0.4);
  if (a <= 0) return;
  const drop = (1 - ease.outBack(prog(t, o.start, 0.7, ease.linear))) * -H * 0.4;
  const swing = Math.sin((t - o.start) * 3) * 0.04 * Math.max(0, 1 - (t - o.start) / 2);
  const portrait = H > W;
  const w = (portrait ? 760 : 820) * u, h = (d.subtitle ? 260 : 190) * u;
  const cy = H * (portrait ? 0.3 : 0.32) + drop;
  ctx.save(); ctx.globalAlpha = a;
  ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(W / 2 - w * 0.3, -10); ctx.lineTo(W / 2 - w * 0.3, cy - h / 2); ctx.moveTo(W / 2 + w * 0.3, -10); ctx.lineTo(W / 2 + w * 0.3, cy - h / 2); ctx.stroke();
  paperCard(ctx, W / 2, cy, w, h, swing, u);
  ctx.translate(W / 2, cy); ctx.rotate(swing);
  drawRich(ctx, d.title, { x: 0, y: d.subtitle ? -44 * u : 0, maxW: w - 80 * u, size: 70 * u, color: '#2a1d12', hlColor: e.pal.primary, family: FONT_DISPLAY, weight: 400 });
  if (d.subtitle) drawRich(ctx, d.subtitle, { x: 0, y: 58 * u, maxW: w - 80 * u, size: 38 * u, color: '#5a4630', hlColor: e.pal.primary, weight: 700 });
  ctx.restore();
}

function drawCard(e: OverlayEnv, o: TLOverlay, t: number) {
  const d = o.directive as { text: string; sub?: string };
  const { ctx, W, H, u } = e;
  const a = inOut(t, o.start, o.end, 0.35, 0.35);
  if (a <= 0) return;
  const pop = ease.outBack(prog(t, o.start, 0.45, ease.linear));
  ctx.save(); ctx.globalAlpha = a;
  const portrait = H > W;
  const cx = W / 2, cy = H * (portrait ? 0.22 : 0.2);
  ctx.translate(cx, cy); ctx.scale(pop, pop);
  const m = measureRich(ctx, d.text, 54 * u, 700 * u, 400, FONT_DISPLAY);
  const w = Math.max(360 * u, m.width + 110 * u), h = (d.sub ? 170 : 120) * u;
  paperCard(ctx, 0, 0, w, h, -0.035, u);
  ctx.rotate(-0.035);
  drawRich(ctx, d.text, { x: 0, y: d.sub ? -22 * u : 0, maxW: w - 60 * u, size: 54 * u, color: '#2a1d12', hlColor: e.pal.primary, family: FONT_DISPLAY, weight: 400 });
  if (d.sub) drawRich(ctx, d.sub, { x: 0, y: 40 * u, maxW: w - 60 * u, size: 32 * u, color: '#5a4630', hlColor: e.pal.primary });
  ctx.restore();
}

function drawDay(e: OverlayEnv, o: TLOverlay, t: number) {
  const d = o.directive as { n: number; total: number };
  const { ctx, W, H, u } = e;
  const a = inOut(t, o.start, o.end, 0.3, 0.45);
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a * 0.72; ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, W, H); ctx.restore();
  ctx.save(); ctx.globalAlpha = a;
  const s = 1 + (1 - ease.outCubic(prog(t, o.start, 0.6))) * 0.4;
  ctx.translate(W / 2, H * 0.42); ctx.scale(s, s);
  ctx.font = font(150 * u, 900); ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
  ctx.fillText(`روز ${toFaDigits(d.n)}`, 0, 0);
  const lw = 140 * u * ease.outCubic(prog(t, o.start + 0.3, 0.5));
  ctx.fillStyle = '#e53935'; ctx.fillRect(-lw / 2, 95 * u, lw, 8 * u);
  ctx.font = font(56 * u, 700); ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillText(`از ${toFaDigits(d.total)}`, 0, 165 * u);
  ctx.restore();
}

function drawHud(e: OverlayEnv, o: TLOverlay, t: number, dayLabel?: string) {
  const d = o.directive as { items: { label: string; value: string }[] };
  const { ctx, u } = e;
  const a = clamp((t - o.start) / 0.4) * clamp((o.end - t) / 0.3);
  if (a <= 0) return;
  const sr = safeRect(e);
  const x = sr.x, y = sr.y + 70 * u;
  const rowH = 40 * u;
  const w = 250 * u, h = (d.items.length + (dayLabel ? 1 : 0)) * rowH + 24 * u;
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(10,12,20,0.62)'; roundRect(ctx, x, y, w, h, 12 * u); ctx.fill();
  ctx.direction = 'rtl'; ctx.textBaseline = 'middle';
  let ry = y + 12 * u + rowH / 2;
  if (dayLabel) { ctx.font = font(28 * u, 900); ctx.fillStyle = '#fff'; ctx.textAlign = 'right'; ctx.fillText(dayLabel, x + w - 18 * u, ry); ry += rowH; }
  const dots = ['#4aa8ff', '#d9a35a', '#ffd23f', '#7ad67a', '#ff7a7a'];
  d.items.forEach((it, i) => {
    ctx.fillStyle = dots[i % dots.length]; ctx.beginPath(); ctx.arc(x + w - 22 * u, ry, 7 * u, 0, 7); ctx.fill();
    ctx.font = font(26 * u, 700); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.textAlign = 'right'; ctx.fillText(it.label, x + w - 40 * u, ry);
    ctx.font = font(26 * u, 900); ctx.fillStyle = /^[0۰]|٪?\s*[0-9۰-۹]{1}٪/.test(it.value) && /^(۰|0|۱ |1 )/.test(it.value) ? '#ff5a4a' : '#ffffff'; ctx.textAlign = 'left'; ctx.fillText(it.value, x + 18 * u, ry);
    ry += rowH;
  });
  ctx.restore();
}

function drawQuiz(e: OverlayEnv, o: TLOverlay, t: number) {
  const d = o.directive as { question: string; seconds: number };
  const { ctx, W, H, u } = e;
  const a = inOut(t, o.start, o.end, 0.35, 0.35);
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a * 0.45; ctx.fillStyle = '#0b0820'; ctx.fillRect(0, 0, W, H); ctx.restore();
  ctx.save(); ctx.globalAlpha = a;
  const portrait = H > W;
  const pop = ease.outBack(prog(t, o.start, 0.5, ease.linear));
  const bw = (portrait ? 820 : 900) * u;
  const m = measureRich(ctx, d.question, 50 * u, bw - 80 * u, 900);
  const bh = m.lines * 50 * u * 1.45 + 60 * u;
  const by = H * (portrait ? 0.3 : 0.26);
  ctx.translate(W / 2, by); ctx.scale(pop, pop);
  ctx.fillStyle = e.pal.primary; roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 26 * u); ctx.fill();
  ctx.strokeStyle = rgba('#ffffff', 0.85); ctx.lineWidth = 5 * u; ctx.stroke();
  drawRich(ctx, d.question, { x: 0, y: -bh / 2 + 30 * u + 50 * u * 0.72, maxW: bw - 80 * u, size: 50 * u, color: '#ffffff', hlColor: e.pal.warm, weight: 900 });
  ctx.restore();
  // countdown ring
  const lt = t - o.start - 0.8;
  const remain = Math.max(0, d.seconds - Math.max(0, lt));
  const n = Math.ceil(remain);
  const frac = remain - Math.floor(remain);
  const cx = W / 2, cy = by + bh / 2 + (portrait ? 260 : 200) * u, R = (portrait ? 120 : 100) * u;
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
  ctx.strokeStyle = rgba(e.pal.primary, 0.25); ctx.lineWidth = 16 * u; ctx.beginPath(); ctx.arc(cx, cy, R - 14 * u, 0, 7); ctx.stroke();
  ctx.strokeStyle = e.pal.warm; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, R - 14 * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (remain / d.seconds)); ctx.stroke();
  const beat = 1 + (frac > 0.85 ? (frac - 0.85) * 1.2 : 0);
  ctx.font = font(R * 0.95 * beat, 900); ctx.fillStyle = '#1d1b2e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(toFaDigits(n || 0), cx, cy + R * 0.05);
  ctx.restore();
}

function drawSfxText(e: OverlayEnv, o: TLOverlay, t: number) {
  const d = o.directive as { text: string };
  const { ctx, W, H, u } = e;
  const a = inOut(t, o.start, o.end, 0.08, 0.3);
  if (a <= 0) return;
  const s = ease.outElastic(prog(t, o.start, 0.7, ease.linear));
  ctx.save(); ctx.globalAlpha = a;
  ctx.translate(W * 0.5, H * (H > W ? 0.58 : 0.55)); ctx.rotate(-0.08); ctx.scale(s, s);
  ctx.font = font(110 * u, 400, FONT_DISPLAY); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
  ctx.lineJoin = 'round'; ctx.strokeStyle = '#2a1a08'; ctx.lineWidth = 16 * u; ctx.strokeText(d.text, 0, 0);
  ctx.fillStyle = e.pal.warm; ctx.fillText(d.text, 0, 0);
  ctx.restore();
}

function drawNote(e: OverlayEnv, o: TLOverlay, t: number) {
  const d = o.directive as { text: string; signer?: string };
  const { ctx, W, H, u } = e;
  const a = inOut(t, o.start, o.end, 0.4, 0.4);
  if (a <= 0) return;
  const portrait = H > W;
  const w = (portrait ? 760 : 700) * u;
  const m = measureRich(ctx, d.text, 60 * u, w - 120 * u, 900);
  const h = m.lines * 60 * u * 1.45 + (d.signer ? 150 : 100) * u;
  const s = 0.85 + 0.15 * ease.outBack(prog(t, o.start, 0.5, ease.linear));
  ctx.save(); ctx.globalAlpha = a; ctx.translate(W / 2, H * 0.36); ctx.scale(s, s); ctx.rotate(-0.025);
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 30 * u; ctx.shadowOffsetY = 14 * u;
  ctx.fillStyle = '#f3e6c4'; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.shadowColor = 'transparent';
  for (const sx of [-1, 1]) { ctx.fillStyle = '#a3262a'; ctx.beginPath(); ctx.arc(sx * (w / 2 - 28 * u), -h / 2 + 28 * u, 10 * u, 0, 7); ctx.fill(); }
  // first line dark, keyword line red (like reference)
  drawRich(ctx, d.text, { x: 0, y: -h / 2 + 70 * u, maxW: w - 120 * u, size: 60 * u, color: '#2a1d12', hlColor: '#b3261e', weight: 900 });
  if (d.signer) { ctx.font = font(32 * u, 700); ctx.fillStyle = '#6a5a40'; ctx.textAlign = 'right'; ctx.direction = 'rtl'; ctx.fillText(d.signer, w / 2 - 60 * u, h / 2 - 50 * u); }
  ctx.restore();
}

function drawBigText(e: OverlayEnv, o: TLOverlay, t: number) {
  const d = o.directive as { text: string };
  const { ctx, W, H, u } = e;
  const a = inOut(t, o.start, o.end, 0.25, 0.4);
  if (a <= 0) return;
  // dot-matrix reveal: draw text to dots
  ctx.save(); ctx.globalAlpha = a;
  const size = (H > W ? 220 : 200) * u;
  ctx.font = font(size, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
  ctx.shadowColor = rgba('#ffffff', 0.6); ctx.shadowBlur = 30 * u;
  ctx.fillStyle = '#f5f0e0';
  const reveal = prog(t, o.start, 0.8);
  ctx.beginPath(); ctx.rect(0, 0, W * reveal + 1, H); ctx.clip();
  ctx.fillText(d.text, W / 2, H * 0.68);
  ctx.restore();
}

function drawCta(e: OverlayEnv, o: TLOverlay, t: number) {
  const d = o.directive as { text: string };
  const { ctx, W, H, u } = e;
  const a = inOut(t, o.start, o.end, 0.3, 0.3);
  if (a <= 0) return;
  const text = d.text || (e.fmt.cta === 'instagram' ? e.project.structure.ctaInstagram : e.project.structure.ctaYoutube);
  const sr = safeRect(e);
  const pop = ease.outBack(prog(t, o.start, 0.5, ease.linear));
  ctx.save(); ctx.globalAlpha = a;
  const portrait = H > W;
  ctx.translate(W / 2, portrait ? sr.y + sr.h * 0.62 : H * 0.42); ctx.scale(pop, pop);
  const m = measureRich(ctx, text, 56 * u, sr.w * 0.85, 900);
  const bw = m.width + 90 * u, bh = m.lines * 56 * u * 1.45 + 50 * u;
  ctx.fillStyle = 'rgba(30,22,30,0.88)'; roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 24 * u); ctx.fill();
  drawRich(ctx, text, { x: 0, y: -bh / 2 + 25 * u + 56 * u * 0.72, maxW: sr.w * 0.85, size: 56 * u, color: '#ffffff', hlColor: e.pal.warm, weight: 900 });
  // platform icon bounce
  const by = bh / 2 + 70 * u + Math.abs(Math.sin((t - o.start) * 5)) * -16 * u;
  ctx.fillStyle = e.fmt.cta === 'instagram' ? '#e1306c' : '#ff0000';
  roundRect(ctx, -110 * u, by - 34 * u, 220 * u, 68 * u, 34 * u); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = font(30 * u, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
  ctx.fillText(e.fmt.cta === 'instagram' ? 'فالو +' : 'سابسکرایب', 0, by + 2 * u);
  ctx.restore();
}

function drawHighlight(e: OverlayEnv, o: TLOverlay, t: number, pos?: { x: number; y: number; r: number }) {
  if (!pos) return;
  const { ctx, u } = e;
  const a = inOut(t, o.start, o.end, 0.2, 0.3);
  if (a <= 0) return;
  const p = ease.outCubic(prog(t, o.start, 0.5));
  ctx.save(); ctx.globalAlpha = a;
  ctx.strokeStyle = e.pal.warm; ctx.lineWidth = 7 * u; ctx.shadowColor = rgba(e.pal.warm, 0.8); ctx.shadowBlur = 18 * u;
  ctx.beginPath(); ctx.ellipse(pos.x, pos.y, pos.r * 1.25, pos.r * 0.9, -0.1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); ctx.stroke();
  ctx.restore();
}

// ------------------------------------------------------------ brand outro ----
export function drawBrandOutro(e: OverlayEnv, o: TLOverlay, t: number, episodeTitle: string, episodeNumber: number) {
  const { ctx, W, H, u, pal, project } = e;
  const a = clamp((t - o.start) / 0.5);
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, shade(pal.primary, -0.35)); g.addColorStop(1, shade(pal.primary, -0.65));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) { ctx.fillStyle = rgba('#ffffff', 0.05 + hash01(9, i) * 0.12); ctx.beginPath(); ctx.arc(hash01(1, i) * W, hash01(2, i) * H, (2 + hash01(3, i) * 4) * u, 0, 7); ctx.fill(); }
  const portrait = H > W;
  const lp = ease.outBack(prog(t, o.start + 0.1, 0.6, ease.linear));
  ctx.save(); ctx.translate(W / 2, H * (portrait ? 0.3 : 0.24)); ctx.scale(lp, lp);
  const lh = 150 * u;
  ctx.font = font(lh * 0.34, 900);
  const lw = e.logo ? (e.logo.width / e.logo.height) * lh : lh * 1.55 + ctx.measureText(project.logoText || project.name).width;
  drawLogo(e, -lw / 2, -lh / 2, lh, 1, 'plain');
  ctx.restore();
  const tp = prog(t, o.start + 0.5, 0.5);
  ctx.globalAlpha = a * tp;
  drawRich(ctx, project.structure.seriesTitle, { x: W / 2, y: H * (portrait ? 0.43 : 0.43), maxW: W * 0.8, size: 82 * u, color: pal.warm, hlColor: '#ffffff', family: FONT_DISPLAY, weight: 400 });
  drawRich(ctx, `${project.structure.episodeLabel.replace('{n}', toFaDigits(episodeNumber))}: ${episodeTitle}`, { x: W / 2, y: H * (portrait ? 0.43 : 0.43) + 90 * u, maxW: W * 0.8, size: 40 * u, color: '#ffffff', hlColor: pal.warm });
  // character lineup
  const cast = project.characters.filter((c) => c.role !== 'narrator' && c.role !== 'crowd').slice(0, 5);
  const n = cast.length;
  cast.forEach((c, i) => {
    const appear = ease.outBack(prog(t, o.start + 0.8 + i * 0.15, 0.5, ease.linear));
    if (appear <= 0) return;
    const scale = (portrait ? 0.5 : 0.45) * u;
    const x = W / 2 + (i - (n - 1) / 2) * 230 * u;
    const y = H * (portrait ? 0.78 : 0.88);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y); ctx.scale(scale * appear, scale * appear);
    const time = t;
    const pose = i % 2 ? 'wave' : 'cheer';
    drawCharacter(ctx, c, { pose: animatePose(POSES[pose], pose, time, 0, c.seed), poseName: pose, expr: EXPRESSIONS.happy, mouth: 0, blink: blinkAt(time, c.seed), facing: 1, time, talking: 0, bob: -Math.abs(Math.sin(time * 4 + i)) * 12 }, e.customArt(c, false));
    ctx.restore();
  });
  drawConfetti(ctx, W, H, t, o.start + 0.6, 77, [pal.primary, pal.secondary, pal.warm, '#ffffff']);
  ctx.restore();
}

export function drawStoryOverlay(e: OverlayEnv, o: TLOverlay, t: number, extra: { highlight?: { x: number; y: number; r: number }; dayLabel?: string; title: string; ep: number }) {
  switch (o.directive.type) {
    case 'title': return drawTitle(e, o, t);
    case 'card': return drawCard(e, o, t);
    case 'day': return drawDay(e, o, t);
    case 'hud': return drawHud(e, o, t, extra.dayLabel);
    case 'quiz': return drawQuiz(e, o, t);
    case 'sfxtext': return drawSfxText(e, o, t);
    case 'note': return drawNote(e, o, t);
    case 'bigtext': return drawBigText(e, o, t);
    case 'cta': return drawCta(e, o, t);
    case 'highlight': return drawHighlight(e, o, t, extra.highlight);
    case 'outro': return drawBrandOutro(e, o, t, extra.title, extra.ep);
    case 'headline': return drawCard(e, { ...o, directive: { type: 'card', text: o.directive.text } }, t);
    default: return;
  }
}

/** the project's subtitle look: set by the user, learned from a reference clip, or the default for its style */
export function subtitleOf(project: Project): SubtitleStyle {
  const def: SubtitleStyle = {
    style: project.kind === 'explainer' ? 'karaoke' : 'box',
    burn: true, y: 0, size: 1, boxColor: project.kind === 'explainer' ? '#1c1a2c' : '#262028', boxAlpha: 0.86, textColor: '#ffffff', chip: true,
  };
  return { ...def, ...(project.subtitle ?? {}) };
}
