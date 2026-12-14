// Code-only visual effects: weather, particles, light, lens and grading.
import type { Weather } from './types';
import { hash01, noise1, rgba, clamp } from './util';

type Ctx = CanvasRenderingContext2D;

/** lightning schedule (shared with audio so thunder matches the flash) */
export function lightningTimes(seed: number, start: number, end: number): number[] {
  const out: number[] = [];
  let t = start + 0.8 + hash01(seed, 1) * 1.5;
  let i = 2;
  while (t < end) { out.push(t); t += 3.2 + hash01(seed, i++) * 4.5; }
  return out;
}

export function drawRain(ctx: Ctx, W: number, H: number, t: number, heavy: boolean, seed: number) {
  const n = heavy ? 260 : 150;
  const u = Math.min(W, H) / 1080;
  ctx.save();
  ctx.strokeStyle = rgba('#cfe3ff', heavy ? 0.5 : 0.38);
  ctx.lineWidth = 2.2 * u; ctx.lineCap = 'round';
  const slant = heavy ? 0.28 : 0.15;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const sp = (1.6 + hash01(seed, i) * 1.2) * H;
    const x0 = hash01(seed + 1, i) * (W + H * slant) - H * slant * 0.5;
    const y = ((hash01(seed + 2, i) * H + t * sp) % (H + 120)) - 60;
    const len = (28 + hash01(seed + 3, i) * 34) * u;
    const x = x0 - (y / H) * H * slant * 0.2;
    ctx.moveTo(x, y); ctx.lineTo(x - len * slant, y + len);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawLightning(ctx: Ctx, W: number, H: number, t: number, times: number[], seed: number) {
  for (const lt of times) {
    const d = t - lt;
    if (d < 0 || d > 0.55) continue;
    const flash = d < 0.08 ? 1 : d < 0.16 ? 0.3 : d < 0.22 ? 0.8 : Math.max(0, 1 - (d - 0.22) / 0.33) * 0.4;
    ctx.fillStyle = rgba('#dfe8ff', 0.55 * flash); ctx.fillRect(0, 0, W, H);
    if (d < 0.3) {
      const r = (i: number) => hash01(seed + Math.floor(lt * 100), i);
      ctx.save(); ctx.strokeStyle = rgba('#ffffff', 0.95); ctx.lineWidth = Math.min(W, H) * 0.006; ctx.shadowColor = '#bcd4ff'; ctx.shadowBlur = 25;
      let x = W * (0.2 + r(0) * 0.6), y = 0; ctx.beginPath(); ctx.moveTo(x, y);
      for (let i = 1; i < 9; i++) { x += (r(i) - 0.5) * W * 0.12; y += H * 0.05; ctx.lineTo(x, y); }
      ctx.stroke(); ctx.restore();
    }
  }
}

export function drawSnow(ctx: Ctx, W: number, H: number, t: number, seed: number) {
  const u = Math.min(W, H) / 1080;
  ctx.fillStyle = rgba('#ffffff', 0.85);
  for (let i = 0; i < 160; i++) {
    const sp = 60 + hash01(seed, i) * 90;
    const y = (hash01(seed + 1, i) * H + t * sp * u) % (H + 20) - 10;
    const x = hash01(seed + 2, i) * W + Math.sin(t * 0.8 + i) * 20 * u;
    ctx.beginPath(); ctx.arc(x, y, (2 + hash01(seed + 3, i) * 4) * u, 0, 7); ctx.fill();
  }
}

export function drawFireflies(ctx: Ctx, W: number, H: number, t: number, seed: number, color = '#9dffd8') {
  const u = Math.min(W, H) / 1080;
  for (let i = 0; i < 70; i++) {
    const x = (hash01(seed, i) + (noise1(seed + i, t * 0.15) - 0.5) * 0.15) * W;
    const y = (0.15 + hash01(seed + 1, i) * 0.8 + (noise1(seed + 50 + i, t * 0.12) - 0.5) * 0.1) * H;
    const a = clamp(0.2 + Math.sin(t * (1.5 + hash01(seed + 2, i) * 2) + i) * 0.8);
    const r = (2.5 + hash01(seed + 3, i) * 3.5) * u;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 5);
    g.addColorStop(0, rgba(color, 0.9 * a)); g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g; ctx.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
  }
}

export function drawDust(ctx: Ctx, W: number, H: number, t: number, seed: number, color = '#fff2cc') {
  const u = Math.min(W, H) / 1080;
  for (let i = 0; i < 45; i++) {
    const x = ((hash01(seed, i) + t * 0.008 * (1 + hash01(seed + 5, i))) % 1) * W;
    const y = (hash01(seed + 1, i) + (noise1(seed + i, t * 0.2) - 0.5) * 0.08) * H;
    ctx.fillStyle = rgba(color, 0.12 + 0.25 * hash01(seed + 2, i));
    ctx.beginPath(); ctx.arc(x, y, (1.5 + hash01(seed + 3, i) * 3) * u, 0, 7); ctx.fill();
  }
}

export function drawSparkles(ctx: Ctx, W: number, H: number, t: number, seed: number, color = '#ffe27a') {
  const u = Math.min(W, H) / 1080;
  for (let i = 0; i < 26; i++) {
    const period = 1.6 + hash01(seed, i) * 1.4;
    const ph = ((t + hash01(seed + 1, i) * period) % period) / period;
    const a = Math.sin(ph * Math.PI);
    const x = hash01(seed + 2, i) * W, y = hash01(seed + 3, i) * H * 0.85;
    const r = (6 + hash01(seed + 4, i) * 10) * u * a;
    ctx.fillStyle = rgba(color, a * 0.9);
    ctx.beginPath(); ctx.moveTo(x, y - r * 2); ctx.quadraticCurveTo(x, y, x + r * 2, y); ctx.quadraticCurveTo(x, y, x, y + r * 2); ctx.quadraticCurveTo(x, y, x - r * 2, y); ctx.quadraticCurveTo(x, y, x, y - r * 2); ctx.fill();
  }
}

export function drawWeather(ctx: Ctx, w: Weather, W: number, H: number, t: number, seed: number, lightning: number[]) {
  switch (w) {
    case 'rain': drawRain(ctx, W, H, t, false, seed); break;
    case 'storm': drawRain(ctx, W, H, t, true, seed); drawLightning(ctx, W, H, t, lightning, seed); break;
    case 'snow': drawSnow(ctx, W, H, t, seed); break;
    case 'fireflies': drawFireflies(ctx, W, H, t, seed); break;
    case 'dust': drawDust(ctx, W, H, t, seed); break;
    case 'sparkles': drawSparkles(ctx, W, H, t, seed); break;
    default: break;
  }
}

export function vignette(ctx: Ctx, W: number, H: number, strength = 0.35, color = '#000000') {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.62);
  g.addColorStop(0, rgba(color, 0)); g.addColorStop(1, rgba(color, strength));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

export function flashbackGrade(ctx: Ctx, W: number, H: number, t: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'color';
  ctx.fillStyle = 'rgba(160,140,110,0.75)'; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255,250,235,0.12)'; ctx.fillRect(0, 0, W, H);
  const u = Math.min(W, H) / 1080;
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 3; i++) { const y = ((t * 0.21 + i * 0.37) % 1) * H; ctx.fillRect(0, y, W, 2 * u); }
  ctx.restore();
  vignette(ctx, W, H, 0.45, '#2a2010');
}

export function timeTint(ctx: Ctx, W: number, H: number, tod: string) {
  if (tod === 'sunset') { ctx.fillStyle = 'rgba(255,140,60,0.08)'; ctx.fillRect(0, 0, W, H); }
  if (tod === 'night') { ctx.fillStyle = 'rgba(20,30,80,0.16)'; ctx.fillRect(0, 0, W, H); }
  if (tod === 'dawn') { ctx.fillStyle = 'rgba(255,190,170,0.06)'; ctx.fillRect(0, 0, W, H); }
}

/** stylised confetti burst (explainer outro / celebrations) */
export function drawConfetti(ctx: Ctx, W: number, H: number, t: number, start: number, seed: number, colors: string[]) {
  const lt = t - start; if (lt < 0 || lt > 3.2) return;
  const u = Math.min(W, H) / 1080;
  const cx = W / 2, cy = H * 0.32;
  for (let i = 0; i < 90; i++) {
    const a = hash01(seed, i) * Math.PI * 2;
    const sp = (380 + hash01(seed + 1, i) * 720) * u;
    const x = cx + Math.cos(a) * sp * lt * 0.9;
    const y = cy + Math.sin(a) * sp * lt * 0.9 + 420 * u * lt * lt;
    const alpha = clamp(1 - (lt - 1.8) / 1.4);
    ctx.save(); ctx.translate(x, y); ctx.rotate(lt * (4 + i % 5) + i);
    ctx.fillStyle = rgba(colors[i % colors.length], alpha);
    if (i % 3 === 0) { ctx.beginPath(); ctx.arc(0, 0, 6 * u, 0, 7); ctx.fill(); } else ctx.fillRect(-4 * u, -9 * u, 8 * u, 18 * u);
    ctx.restore();
  }
}

/** subtle animated film grain from a cached tile */
export function grain(ctx: Ctx, W: number, H: number, t: number, tile: CanvasImageSource | null, alpha = 0.05) {
  if (!tile) return;
  ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay';
  const ox = Math.floor(hash01(3, Math.floor(t * 24)) * 256), oy = Math.floor(hash01(4, Math.floor(t * 24)) * 256);
  for (let x = -ox; x < W; x += 256) for (let y = -oy; y < H; y += 256) ctx.drawImage(tile, x, y);
  ctx.restore();
}
