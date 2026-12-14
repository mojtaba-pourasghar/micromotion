// Kinetic-typography / explainer engine (review-style reels): header pill,
// keyword headlines, image cards, tabs, counters, checklists, comparisons,
// badges, stat rows, animated toggles, info cards, carousels and outro.
import type { Directive, Palette, Project, TLOverlay } from './types';
import { drawRich, font, measureRich, pill, roundRect, FONT_BODY } from './text';
import { clamp, ease, hash01, mix, noise1, prog, rgba, shade, toEnDigits, toFaDigits } from './util';
import type { ImageLike } from './characters/draw';
import { drawGamepad } from './overlays';
import { drawConfetti } from './fx';

type Ctx = CanvasRenderingContext2D;

export interface ExplainerEnv {
  ctx: Ctx; W: number; H: number; u: number; pal: Palette; project: Project;
  image: (ref: string) => ImageLike | null;
  logo?: ImageLike | null;
  safeTop: number; safeBottom: number;
}

// ------------------------------------------------------------ background ----
export function drawExplainerBackground(e: ExplainerEnv, t: number, light = false) {
  const { ctx, W, H, u, pal } = e;
  if (light) {
    ctx.fillStyle = '#f6f4ff'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = rgba(pal.primary, 0.85); ctx.lineWidth = 6 * u; roundRect(ctx, 24 * u, 24 * u, W - 48 * u, H - 48 * u, 40 * u); ctx.stroke();
    return;
  }
  const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
  g.addColorStop(0, shade(pal.bg, 0.08)); g.addColorStop(0.55, pal.bg); g.addColorStop(1, mix(pal.bg, pal.primary, 0.35));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // soft colour blobs
  for (let i = 0; i < 3; i++) {
    const x = (0.2 + 0.6 * noise1(40 + i, t * 0.05)) * W, y = (0.2 + 0.6 * noise1(60 + i, t * 0.04)) * H;
    const r = Math.max(W, H) * 0.45;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, rgba([pal.primary, pal.secondary, '#ff6fa8'][i], 0.16)); rg.addColorStop(1, rgba(pal.primary, 0));
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  }
  // floating geometry: hollow circles, squares, stars
  for (let i = 0; i < 34; i++) {
    const kind = i % 3;
    const x = ((hash01(7, i) + t * 0.006 * (0.5 + hash01(8, i))) % 1) * W;
    const y = ((hash01(9, i) - t * 0.012 * (0.5 + hash01(10, i)) % 1 + 1) % 1) * H;
    const s = (8 + hash01(11, i) * 14) * u;
    const a = 0.12 + 0.18 * hash01(12, i);
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.4 * (hash01(13, i) - 0.5) + i);
    if (kind === 0) { ctx.strokeStyle = rgba(pal.secondary, a + 0.1); ctx.lineWidth = 2.5 * u; ctx.beginPath(); ctx.arc(0, 0, s * 1.3, 0, 7); ctx.stroke(); }
    else if (kind === 1) { ctx.fillStyle = rgba('#ffffff', a); ctx.fillRect(-s / 2, -s / 2, s, s); }
    else { ctx.fillStyle = rgba(pal.primary, a + 0.15); star(ctx, 0, 0, s * 0.8); }
    ctx.restore();
  }
}

function star(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath(); ctx.fill();
}

export function drawHeaderPill(e: ExplainerEnv, t: number, startAt: number) {
  const { ctx, W, u, pal, project } = e;
  const a = clamp((t - startAt) / 0.4);
  if (a <= 0) return;
  const tag = project.structure.headerPill || 'بررسی';
  const name = project.structure.seriesTitle || project.name;
  ctx.save(); ctx.globalAlpha = a;
  ctx.font = font(24 * u, 900); const w1 = ctx.measureText(tag).width; const w2 = ctx.measureText(name).width;
  const w = w1 + w2 + 90 * u, h = 50 * u, y = e.safeTop;
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; roundRect(ctx, W / 2 - w / 2, y, w, h, h / 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2 * u; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl'; ctx.textAlign = 'right';
  ctx.fillText(tag, W / 2 + w / 2 - 22 * u, y + h / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(W / 2 + w / 2 - 22 * u - w1 - 22 * u, y + 14 * u, 2 * u, h - 28 * u);
  ctx.fillStyle = '#ffffff'; ctx.fillText(name, W / 2 + w / 2 - 22 * u - w1 - 44 * u, y + h / 2);
  void pal;
  ctx.restore();
}

// ---------------------------------------------------------------- blocks ----
interface Block { o: TLOverlay; d: Directive }

const appear = (t: number, start: number, d = 0.45) => ease.outCubic(clamp((t - start) / d));
const pop = (t: number, start: number, d = 0.5) => ease.outBack(clamp((t - start) / d));

function blockHeight(e: ExplainerEnv, b: Block, maxW: number): number {
  const { ctx, u } = e;
  const d = b.d;
  switch (d.type) {
    case 'headline': return measureRich(ctx, d.text, 76 * u, maxW, 900).lines * 76 * u * 1.35 + 30 * u;
    case 'image': return maxW * 0.62 + 30 * u;
    case 'tabs': case 'chips': case 'badges': return 90 * u;
    case 'stat': return 250 * u;
    case 'checklist': return (d.title ? 90 : 30) * u + d.items.length * 62 * u + 30 * u;
    case 'xlist': return d.items.length * 86 * u + 20 * u;
    case 'compare': return 120 * u + Math.max(d.left.items.length, d.right.items.length) * 62 * u + 60 * u;
    case 'rows': return d.items.length * 160 * u + 20 * u;
    case 'toggles': return d.items.length * 116 * u + 80 * u;
    case 'infocard': return 360 * u;
    case 'carousel': return maxW * 0.3 + 30 * u;
    default: return 0;
  }
}

function card(ctx: Ctx, x: number, y: number, w: number, h: number, u: number, color = '#ffffff') {
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 30 * u; ctx.shadowOffsetY = 10 * u;
  ctx.fillStyle = color; roundRect(ctx, x, y, w, h, 26 * u); ctx.fill(); ctx.restore();
}

function check(ctx: Ctx, x: number, y: number, r: number, color: string, p = 1) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r * p, 0, 7); ctx.fill();
  if (p < 0.6) return;
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.28; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(x - r * 0.45, y); ctx.lineTo(x - r * 0.1, y + r * 0.35); ctx.lineTo(x + r * 0.5, y - r * 0.35); ctx.stroke();
}
function cross(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.28; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - r * 0.38, y - r * 0.38); ctx.lineTo(x + r * 0.38, y + r * 0.38); ctx.moveTo(x + r * 0.38, y - r * 0.38); ctx.lineTo(x - r * 0.38, y + r * 0.38); ctx.stroke();
}
function lockIcon(ctx: Ctx, x: number, y: number, s: number, color: string) {
  ctx.strokeStyle = color; ctx.lineWidth = s * 0.18; ctx.beginPath(); ctx.arc(x, y - s * 0.25, s * 0.35, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = color; roundRect(ctx, x - s * 0.55, y - s * 0.25, s * 1.1, s * 0.85, s * 0.15); ctx.fill();
}

function drawImageCard(e: ExplainerEnv, img: ImageLike | null, x: number, y: number, w: number, h: number, t: number, start: number, credit?: string) {
  const { ctx, u, pal } = e;
  card(ctx, x - 6 * u, y - 6 * u, w + 12 * u, h + 12 * u, u);
  ctx.save(); roundRect(ctx, x, y, w, h, 22 * u); ctx.clip();
  if (img) {
    const z = 1.04 + (t - start) * 0.012; // Ken Burns
    const s = Math.max(w / img.width, h / img.height) * z;
    const iw = img.width * s, ih = img.height * s;
    ctx.drawImage(img, x + (w - iw) / 2 - (t - start) * 3 * u, y + (h - ih) / 2, iw, ih);
  } else {
    const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, mix(pal.primary, '#ffffff', 0.25)); g.addColorStop(1, pal.secondary);
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    drawGamepad(ctx, x + w / 2, y + h / 2, w / 300, rgba('#ffffff', 0.5));
  }
  ctx.restore();
  if (credit) {
    ctx.font = font(18 * u, 700);
    const tw = ctx.measureText(credit).width + 24 * u;
    ctx.fillStyle = 'rgba(20,20,30,0.75)'; roundRect(ctx, x + 14 * u, y + h - 44 * u, tw, 32 * u, 8 * u); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.fillText(credit, x + 14 * u + tw / 2, y + h - 28 * u);
  }
}

function countValue(value: string, p: number) {
  const en = toEnDigits(value);
  const m = en.match(/(\d+(?:\.\d+)?)/);
  if (!m) return value;
  const target = parseFloat(m[1]);
  const cur = target * ease.outCubic(p);
  const str = Number.isInteger(target) ? Math.round(cur).toString() : cur.toFixed(1);
  return toFaDigits(en.replace(m[1], str));
}

function drawBlock(e: ExplainerEnv, b: Block, x: number, y: number, w: number, h: number, t: number) {
  const { ctx, u, pal } = e;
  const d = b.d; const st = b.o.start;
  const a = appear(t, st);
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(0, (1 - a) * 40 * u);
  switch (d.type) {
    case 'headline': {
      const reveal = clamp((t - st) / 0.55);
      drawRich(ctx, d.text, { x: x + w / 2, y: y + 76 * u * 0.75, maxW: w, size: 76 * u, color: '#ffffff', hlColor: pal.accent, weight: 900, lineH: 76 * u * 1.35, reveal: Math.max(0.01, reveal), shadow: 'rgba(0,0,0,0.35)' });
      break;
    }
    case 'image': drawImageCard(e, e.image(d.ref), x, y, w, w * 0.62, t, st, d.credit); break;
    case 'carousel': {
      const th = w * 0.3, tw = th * 1.45, gap = 18 * u;
      ctx.save(); ctx.beginPath(); ctx.rect(x - 200 * u, y, w + 400 * u, th + 20 * u); ctx.clip();
      const off = ((t - st) * 90 * u) % ((tw + gap) * Math.max(1, d.refs.length));
      for (let i = -1; i < d.refs.length * 2 + 2; i++) {
        const ref = d.refs[((i % d.refs.length) + d.refs.length) % d.refs.length];
        drawImageCard(e, e.image(ref), x - 200 * u + i * (tw + gap) - off, y + 8 * u, tw, th, t, st);
      }
      ctx.restore(); break;
    }
    case 'tabs': case 'chips': case 'badges': {
      const items = d.items; const size = (d.type === 'badges' ? 30 : 28) * u;
      ctx.font = font(size, 900);
      const widths = items.map((s) => ctx.measureText(s.replace(/\*/g, '')).width + size * 1.6);
      const gap = 18 * u; const total = widths.reduce((s1, v) => s1 + v, 0) + gap * (items.length - 1);
      let cx = x + w / 2 + total / 2;
      items.forEach((s0, i) => {
        let s = s0;
        const p = pop(t, st + i * 0.12);
        const ww = widths[i]; const mx = cx - ww / 2;
        ctx.save(); ctx.translate(mx, y + 45 * u); ctx.scale(p, p);
        const starred = s.includes('*'); s = s.replace(/\*/g, '');
        const active = d.type === 'tabs' ? i === d.active : starred;
        if (d.type === 'badges') pill(ctx, 0, 0, s, size, 'rgba(10,10,20,0.7)', '#ffffff', { stroke: pal.accent, weight: 900 });
        else if (active) pill(ctx, 0, 0, s, size, pal.accent, '#0d2a2a', { weight: 900 });
        else pill(ctx, 0, 0, s, size, 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0.75)', { stroke: 'rgba(255,255,255,0.2)', weight: 700 });
        ctx.restore();
        cx -= ww + gap;
      });
      break;
    }
    case 'stat': {
      const p = clamp((t - st) / 1.2);
      ctx.save(); ctx.translate(x + w / 2, y + 100 * u); const s = 0.6 + 0.4 * pop(t, st);
      ctx.scale(s, s);
      ctx.font = font(150 * u, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
      ctx.shadowColor = rgba(pal.accent, 0.6); ctx.shadowBlur = 40 * u; ctx.fillStyle = pal.accent;
      ctx.fillText(countValue(d.value, p), 0, 0);
      ctx.restore();
      drawRich(ctx, d.label, { x: x + w / 2, y: y + 210 * u, maxW: w, size: 40 * u, color: '#ffffff', hlColor: pal.accent, weight: 900 });
      break;
    }
    case 'checklist': {
      card(ctx, x, y, w, h - 20 * u, u);
      let ry = y + 40 * u;
      if (d.title) { drawRich(ctx, d.title, { x: x + w / 2, y: ry + 10 * u, maxW: w - 60 * u, size: 46 * u, color: pal.secondary, hlColor: pal.primary, weight: 900 }); ry += 70 * u; }
      d.items.forEach((it, i) => {
        const p = pop(t, st + 0.3 + i * 0.35);
        ctx.save(); ctx.globalAlpha = a * clamp(p);
        check(ctx, x + w - 50 * u, ry + 20 * u, 18 * u, pal.secondary, clamp(p));
        drawRich(ctx, it, { x: x + w - 84 * u, y: ry + 20 * u, maxW: w - 140 * u, size: 32 * u, color: '#1d1b2e', hlColor: pal.primary, weight: 700, align: 'right' });
        ctx.restore(); ry += 62 * u;
      });
      break;
    }
    case 'xlist': {
      d.items.forEach((it, i) => {
        const p = pop(t, st + i * 0.4);
        const ry = y + i * 86 * u + 40 * u;
        ctx.save(); ctx.globalAlpha = a * clamp(p);
        const m = measureRich(ctx, it, 58 * u, w - 120 * u, 900);
        const tx = x + w / 2 + m.width / 2;
        drawRich(ctx, it, { x: tx, y: ry, maxW: w - 120 * u, size: 58 * u, color: '#ffffff', hlColor: pal.accent, weight: 900, align: 'right' });
        cross(ctx, tx + 46 * u, ry, 20 * u * clamp(p), '#ef4b5a');
        ctx.restore();
      });
      break;
    }
    case 'compare': {
      const gap = 30 * u; const cw = (w - gap) / 2; const ch = h - 30 * u;
      [d.left, d.right].forEach((side, si) => {
        const cx = si === 0 ? x + cw + gap : x; // RTL: first column on the right
        const p = pop(t, st + si * 0.25);
        ctx.save(); ctx.translate(cx + cw / 2, y + ch / 2); ctx.scale(p, p); ctx.translate(-(cx + cw / 2), -(y + ch / 2));
        card(ctx, cx, y, cw, ch, u);
        drawRich(ctx, side.title, { x: cx + cw / 2, y: y + 55 * u, maxW: cw - 40 * u, size: 46 * u, color: si === 0 ? pal.secondary : '#f0a030', hlColor: pal.primary, weight: 900 });
        side.items.forEach((it, i) => {
          const ip = pop(t, st + 0.6 + si * 0.2 + i * 0.45);
          ctx.save(); ctx.globalAlpha = clamp(ip);
          const ry = y + 125 * u + i * 62 * u;
          check(ctx, cx + cw - 40 * u, ry, 15 * u, si === 0 ? pal.secondary : '#f0a030', clamp(ip));
          drawRich(ctx, it, { x: cx + cw - 66 * u, y: ry, maxW: cw - 90 * u, size: 28 * u, color: '#1d1b2e', hlColor: pal.primary, weight: 700, align: 'right' });
          ctx.restore();
        });
        ctx.restore();
      });
      break;
    }
    case 'rows': {
      d.items.forEach((r, i) => {
        const p = pop(t, st + i * 0.45);
        const ry = y + i * 160 * u;
        ctx.save(); ctx.globalAlpha = a * clamp(p); ctx.translate(0, (1 - clamp(p)) * 30 * u);
        card(ctx, x, ry, w, 136 * u, u);
        ctx.font = font(76 * u, 900); ctx.fillStyle = pal.primary; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
        ctx.fillText(r.big, x + w - 34 * u, ry + 70 * u);
        const bw = ctx.measureText(r.big).width;
        drawRich(ctx, r.title, { x: x + w - 74 * u - bw, y: ry + (r.sub ? 52 : 68) * u, maxW: w - bw - 120 * u, size: 34 * u, color: '#1d1b2e', hlColor: pal.primary, weight: 900, align: 'right' });
        if (r.sub) drawRich(ctx, r.sub, { x: x + w - 74 * u - bw, y: ry + 94 * u, maxW: w - bw - 120 * u, size: 22 * u, color: '#6a6880', hlColor: pal.primary, weight: 400, align: 'right' });
        ctx.restore();
      });
      break;
    }
    case 'toggles': {
      card(ctx, x, y, w, h - 30 * u, u);
      d.items.forEach((it, i) => {
        const ry = y + 50 * u + i * 116 * u;
        // all start ON, then animate to target state one by one
        const flipAt = st + 0.9 + i * 0.7;
        const p = it.on ? 1 : 1 - ease.inOutCubic(clamp((t - flipAt) / 0.35));
        const tw = 96 * u, th = 52 * u, tx = x + 40 * u, ty = ry;
        ctx.fillStyle = mix('#cfcfd8', '#3ac46a', p); roundRect(ctx, tx, ty, tw, th, th / 2); ctx.fill();
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 6 * u;
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(tx + th / 2 + (tw - th) * p, ty + th / 2, th / 2 - 5 * u, 0, 7); ctx.fill(); ctx.restore();
        if (it.lock && p < 0.5) { const lp = pop(t, flipAt + 0.3); ctx.save(); ctx.translate(tx + tw + 40 * u, ty + th / 2); ctx.scale(lp, lp); lockIcon(ctx, 0, 0, 34 * u, '#ef4b5a'); ctx.restore(); }
        drawRich(ctx, it.title, { x: x + w - 36 * u, y: ry + 12 * u, maxW: w - 260 * u, size: 34 * u, color: '#1d1b2e', hlColor: pal.primary, weight: 900, align: 'right' });
        if (it.sub) drawRich(ctx, it.sub, { x: x + w - 36 * u, y: ry + 52 * u, maxW: w - 260 * u, size: 22 * u, color: '#7a7890', hlColor: pal.primary, weight: 400, align: 'right' });
      });
      ctx.font = font(18 * u, 400); ctx.fillStyle = '#9a98b0'; ctx.textAlign = 'center'; ctx.direction = 'rtl'; ctx.fillText('نمای ساده‌شده', x + w / 2, y + h - 58 * u);
      break;
    }
    case 'infocard': {
      const p = pop(t, st);
      ctx.save(); ctx.translate(x + w / 2, y + 170 * u); ctx.scale(p, p);
      card(ctx, -w / 2, -170 * u, w, 330 * u, u, '#f1efff');
      if (d.tag) pill(ctx, 0, -120 * u, d.tag, 26 * u, pal.accent, '#0d2a2a', { weight: 900 });
      ctx.font = font(76 * u, 900); ctx.fillStyle = shade(pal.primary, -0.2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
      ctx.fillText(d.title, 0, -30 * u, w - 40 * u);
      if (d.sub) { ctx.font = font(28 * u, 700); ctx.fillStyle = '#4a4860'; ctx.fillText(d.sub, 0, 40 * u, w - 60 * u); }
      if (d.chips.length) {
        ctx.font = font(24 * u, 900);
        const ws = d.chips.map((c) => ctx.measureText(c).width + 40 * u);
        let cx = (ws.reduce((s1, v) => s1 + v, 0) + 14 * u * (ws.length - 1)) / 2;
        d.chips.forEach((c, i) => { const cp = pop(t, st + 0.4 + i * 0.12); ctx.save(); ctx.translate(cx - ws[i] / 2, 100 * u); ctx.scale(cp, cp); pill(ctx, 0, 0, c, 24 * u, shade(pal.primary, -0.15), '#ffffff', { weight: 900 }); ctx.restore(); cx -= ws[i] + 14 * u; });
      }
      ctx.restore();
      break;
    }
    default: break;
  }
  ctx.restore();
}

export function drawExplainerOutro(e: ExplainerEnv, o: TLOverlay, t: number) {
  const d = o.directive as { title: string; button?: string; pill?: string };
  const { ctx, W, H, u, pal } = e;
  drawExplainerBackground(e, t, true);
  const st = o.start;
  // logo
  const lp = pop(t, st + 0.1);
  ctx.save(); ctx.translate(W / 2, H * 0.22); ctx.scale(lp, lp);
  if (e.logo) { const lh = 130 * u; const lw = (e.logo.width / e.logo.height) * lh; ctx.drawImage(e.logo, -lw / 2, -lh / 2, lw, lh); }
  else {
    drawGamepad(ctx, 90 * u, 0, 1.9 * u, pal.primary);
    ctx.font = font(52 * u, 900); ctx.fillStyle = pal.primary; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
    ctx.fillText(e.project.logoText || e.project.name, -10 * u, 0);
  }
  ctx.restore();
  // typing title
  const reveal = clamp((t - st - 0.4) / 1.0);
  drawRich(ctx, d.title, { x: W / 2, y: H * 0.38, maxW: W * 0.78, size: 84 * u, color: shade(pal.primary, -0.15), hlColor: pal.secondary, weight: 900, lineH: 84 * u * 1.3, reveal: Math.max(0.01, reveal) });
  if (d.button) {
    const bp = pop(t, st + 1.4);
    ctx.save(); ctx.translate(W / 2, H * 0.55); ctx.scale(bp, bp);
    ctx.shadowColor = rgba(pal.secondary, 0.5); ctx.shadowBlur = 24 * u;
    pill(ctx, 0, 0, d.button, 40 * u, pal.secondary, '#ffffff', { weight: 900, padX: 44 * u });
    ctx.restore();
    // bouncing arrow
    const ay = H * 0.62 + Math.abs(Math.sin((t - st) * 4)) * 14 * u;
    ctx.save(); ctx.globalAlpha = clamp((t - st - 1.6) / 0.3); ctx.strokeStyle = pal.primary; ctx.lineWidth = 8 * u; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(W / 2, ay - 40 * u); ctx.lineTo(W / 2, ay + 30 * u); ctx.moveTo(W / 2 - 26 * u, ay + 6 * u); ctx.lineTo(W / 2, ay + 32 * u); ctx.lineTo(W / 2 + 26 * u, ay + 6 * u); ctx.stroke(); ctx.restore();
  }
  if (d.pill) {
    const pp = pop(t, st + 2.0);
    ctx.save(); ctx.translate(W / 2, H * 0.71); ctx.scale(pp, pp);
    pill(ctx, 0, 0, d.pill, 30 * u, '#ffffff', shade(pal.primary, -0.1), { stroke: pal.primary, weight: 900 });
    ctx.restore();
  }
  ctx.save(); ctx.globalAlpha = clamp((t - st - 2.2) / 0.4);
  ctx.font = font(22 * u, 700); ctx.fillStyle = '#6a6880'; ctx.textAlign = 'center'; ctx.direction = 'rtl';
  ctx.fillText(`${e.project.structure.headerPill ?? ''} · ${e.project.structure.seriesTitle}`, W / 2, H * 0.78);
  ctx.restore();
  drawConfetti(ctx, W, H, t, st + 0.5, 31, [pal.primary, pal.secondary, pal.warm, '#ff6fa8']);
}

/** draws the active explainer panel at time t (returns true if outro took over the frame) */
export function drawExplainerPanel(e: ExplainerEnv, overlays: TLOverlay[], t: number): boolean {
  const live = overlays.filter((o) => o.panel !== undefined && o.start <= t + 1e-6);
  if (!live.length) { drawExplainerBackground(e, t); drawHeaderPill(e, t, 0); return false; }
  const panel = Math.max(...live.map((o) => o.panel!));
  const blocks: Block[] = overlays.filter((o) => o.panel === panel && o.start <= t + 1e-6).map((o) => ({ o, d: o.directive }));
  const outro = blocks.find((b) => b.d.type === 'outro');
  if (outro) { drawExplainerOutro(e, outro.o, t); return true; }
  drawExplainerBackground(e, t);
  drawHeaderPill(e, t, 0);
  const { W, H, u } = e;
  const portrait = H > W;
  const maxW = portrait ? W * 0.84 : Math.min(W * 0.62, 1150 * u);
  const x = (W - maxW) / 2;
  // layout: stack blocks; if too tall, scale gaps
  const gap = 34 * u;
  const heights = blocks.map((b) => blockHeight(e, b, maxW));
  const total = heights.reduce((a, h) => a + h, 0) + gap * Math.max(0, blocks.length - 1);
  const top = e.safeTop + 90 * u;
  const avail = H - e.safeBottom - top - 40 * u;
  let y = top + Math.max(0, (avail - total) * (blocks[0]?.d.type === 'headline' ? 0.0 : 0.35));
  const squeeze = total > avail ? avail / total : 1;
  blocks.forEach((b, i) => {
    drawBlock(e, b, x, y, maxW, heights[i] * squeeze, t);
    y += (heights[i] + gap) * squeeze;
  });
  return false;
}

export { FONT_BODY };
