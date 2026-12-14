// Reference-clip video analysis — measured, not guessed by a model:
// cuts & transitions (histogram/luma), camera motion (projection matching),
// shot size (motion spread + detail), colour/grade (k-means), background plates
// (temporal median) and figure cut-outs (plate difference), subtitle style.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { CameraMove, ClipAnalysis, ClipShot, ClipTransition, Palette, ProjectKind, ShotScale, SubtitleStyle } from '../../core/types';
import { mix, shade } from '../../core/util';
import { decodeFrames, grabFrame, probe, type Probe } from './media';
import { hex, kmeans, mean, median, pct, rgbToHsl } from './dspx';
import { figures, hasFace, inpaint, paletteDistance, type Band } from './cutout';

type Progress = (p: number, msg: string) => void;
export type VideoResult = Omit<ClipAnalysis, 'id' | 'name' | 'file' | 'source' | 'status' | 'createdAt' | 'audio'> & { subtitle: SubtitleStyle | null };

interface Feat { lum: number; sat: number; warm: number; hist: Float32Array; gray: Float32Array; edge: number; white: number }

function features(f: Uint8Array, W: number, H: number): Feat {
  const n = W * H; const gray = new Float32Array(n); const hist = new Float32Array(64);
  let lum = 0, sat = 0, warm = 0, white = 0;
  for (let i = 0; i < n; i++) {
    const r = f[i * 3], g = f[i * 3 + 1], b = f[i * 3 + 2];
    const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255; gray[i] = y; lum += y;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const s = mx ? (mx - mn) / mx : 0; sat += s;
    warm += (r - b) / 255;
    if (y > 0.9 && s < 0.12) white++;
    hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]++;
  }
  for (let i = 0; i < 64; i++) hist[i] /= n;
  let edges = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; const gx = gray[i + 1] - gray[i - 1], gy = gray[i + W] - gray[i - W];
    if (gx * gx + gy * gy > 0.012) edges++;
  }
  return { lum: lum / n, sat: sat / n, warm: warm / n, hist, gray, edge: edges / ((W - 2) * (H - 2)), white: white / n };
}
const histDist = (a: Float32Array, b: Float32Array) => { let d = 0; for (let i = 0; i < 64; i++) d += Math.abs(a[i] - b[i]); return d / 2; };
const grayDiff = (a: Float32Array, b: Float32Array) => { let d = 0; for (let i = 0; i < a.length; i += 2) d += Math.abs(a[i] - b[i]); return d / (a.length / 2); };

// ---- camera motion: 1-D projection matching for scale + translation
function profiles(g: Float32Array, W: number, H: number) {
  const px = new Float32Array(W), py = new Float32Array(H);
  const y0 = Math.floor(H * 0.1), y1 = Math.ceil(H * 0.9), x0 = Math.floor(W * 0.1), x1 = Math.ceil(W * 0.9);
  for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) px[x] += g[y * W + x];
  for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) py[y] += g[y * W + x];
  const nz = (p: Float32Array) => { const m = mean(p); let v = 0; for (const x of p) v += (x - m) ** 2; const sd = Math.sqrt(v / p.length) || 1; for (let i = 0; i < p.length; i++) p[i] = (p[i] - m) / sd; return p; };
  return { px: nz(px), py: nz(py) };
}
function matchErr(p0: Float32Array, p1: Float32Array, s: number, d: number) {
  const n = p0.length, c = (n - 1) / 2; let e = 0, k = 0;
  for (let x = Math.floor(n * 0.15); x < n * 0.85; x++) {
    const u = (x - d - c) / s + c; const i = Math.floor(u); if (i < 0 || i >= n - 1) continue;
    const v = p0[i] + (p0[i + 1] - p0[i]) * (u - i); e += Math.abs(p1[x] - v); k++;
  }
  return k ? e / k : 9;
}
function estimate(a: ReturnType<typeof profiles>, b: ReturnType<typeof profiles>, scales: number[], range: number, step: number) {
  let best = { s: 1, dx: 0, dy: 0, e: Infinity };
  for (const s of scales) {
    let bx = Infinity, dx = 0, by = Infinity, dy = 0;
    for (let d = -range; d <= range + 1e-9; d += step) {
      const ex = matchErr(a.px, b.px, s, d); if (ex < bx) { bx = ex; dx = d; }
      const ey = matchErr(a.py, b.py, s, d * 0.75); if (ey < by) { by = ey; dy = d * 0.75; }
    }
    if (bx + by < best.e) best = { s, dx, dy, e: bx + by };
  }
  return best;
}
const SCALES = Array.from({ length: 25 }, (_, i) => 0.94 + i * 0.005);

function connected(mask: Uint8Array, W: number, H: number) {
  const lab = new Int32Array(W * H).fill(-1); const comps: { area: number; x0: number; y0: number; x1: number; y1: number; id: number }[] = [];
  const st: number[] = [];
  for (let i = 0; i < W * H; i++) {
    if (!mask[i] || lab[i] >= 0) continue;
    const c = { area: 0, x0: W, y0: H, x1: 0, y1: 0, id: comps.length }; lab[i] = c.id; st.push(i);
    while (st.length) {
      const j = st.pop()!; const x = j % W, y = (j / W) | 0; c.area++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (const k of [j - 1, j + 1, j - W, j + W]) { if (k < 0 || k >= W * H || (k === j - 1 && x === 0) || (k === j + 1 && x === W - 1)) continue; if (mask[k] && lab[k] < 0) { lab[k] = c.id; st.push(k); } }
    }
    comps.push(c);
  }
  return { lab, comps };
}
function dilate(m: Uint8Array, W: number, H: number, r: number) {
  const o = new Uint8Array(m.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!m[y * W + x]) continue;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) o[Y * W + X] = 1; }
  }
  return o;
}

function colorsOf(rgb: Uint8Array, n: number, k = 4, mask?: Uint8Array) {
  const s: number[] = [];
  const step = Math.max(1, Math.floor(n / 2500));
  for (let i = 0; i < n; i += step) if (!mask || mask[i]) s.push(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
  return kmeans(s, k).map((c) => hex(...c.rgb));
}

export function paletteFrom(colors: { rgb: [number, number, number]; n: number }[]): Palette {
  const info = colors.map((c) => { const [h, s, l] = rgbToHsl(...c.rgb); return { hex: hex(...c.rgb), h, s, l, n: c.n }; });
  const vivid = info.filter((c) => c.s > 0.3 && c.l > 0.22 && c.l < 0.8);
  const primary = vivid[0]?.hex ?? info[0]?.hex ?? '#7b5cff';
  const ph = vivid[0]?.h ?? 0;
  const second = vivid.find((c) => Math.min(Math.abs(c.h - ph), 360 - Math.abs(c.h - ph)) > 40);
  const accent = [...vivid].sort((a, b) => b.s * b.l - a.s * a.l).find((c) => c.hex !== primary && c.hex !== second?.hex);
  const dark = [...info].sort((a, b) => a.l - b.l)[0];
  const light = [...info].sort((a, b) => b.l - a.l)[0];
  const warm = info.find((c) => c.h >= 28 && c.h <= 60 && c.s > 0.4 && c.l > 0.45);
  return {
    name: 'از روی کلیپ مرجع', primary, secondary: second?.hex ?? mix(primary, '#2ad4d9', 0.6), accent: accent?.hex ?? second?.hex ?? '#ffd23f',
    bg: dark && dark.l < 0.25 ? dark.hex : mix(shade(primary, -0.75), '#12101c', 0.5), surface: light && light.l > 0.85 ? light.hex : mix(primary, '#ffffff', 0.92),
    text: '#ffffff', warm: warm?.hex ?? '#ffc94a',
  };
}

/**
 * Subtitle style: a band in the lower part of the frame whose dark/low-saturation
 * box appears and disappears with speech. Measured from small frames.
 */
function detectSubtitle(frames: Uint8Array[], W: number, H: number): SubtitleStyle | null {
  const rows = new Float32Array(H); const step = Math.max(1, Math.floor(frames.length / 120)); let used = 0;
  const boxCol: number[] = []; const chipCol: number[] = []; const textLight: number[] = [];
  for (let f = 0; f < frames.length; f += step) {
    const fr = frames[f]; used++;
    for (let y = Math.floor(H * 0.45); y < H; y++) {
      let dark = 0; let run = 0, bestRun = 0;
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 3; const r = fr[i], g = fr[i + 1], b = fr[i + 2];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const isDark = mx < 95 && mx - mn < 40;
        if (isDark) { dark++; run++; if (run > bestRun) bestRun = run; } else run = 0;
      }
      if (bestRun > W * 0.3) rows[y]++;
      void dark;
    }
  }
  // the band = contiguous rows frequently dark across many frames
  let best = { y0: 0, y1: 0, score: 0 };
  for (let y = 0; y < H; y++) {
    if (rows[y] / used < 0.18) continue;
    let y1 = y; let sc = 0; while (y1 < H && rows[y1] / used >= 0.18) { sc += rows[y1]; y1++; }
    if (sc > best.score && (y1 - y) / H < 0.3) best = { y0: y, y1, score: sc };
    y = y1;
  }
  if (!best.score || (best.y1 - best.y0) / H < 0.03) return null;
  // sample colours inside the band (box), its bright pixels (text) and a saturated strip just above (speaker chip)
  for (let f = 0; f < frames.length; f += step) {
    const fr = frames[f];
    for (let y = best.y0; y < best.y1; y++) for (let x = Math.floor(W * 0.2); x < W * 0.8; x++) {
      const i = (y * W + x) * 3; const mx = Math.max(fr[i], fr[i + 1], fr[i + 2]), mn = Math.min(fr[i], fr[i + 1], fr[i + 2]);
      if (mx < 95 && mx - mn < 40) boxCol.push(fr[i], fr[i + 1], fr[i + 2]); else if (mn > 200) textLight.push(1);
    }
    const yc = Math.max(0, best.y0 - Math.round(H * 0.025));
    for (let x = 0; x < W; x++) { const i = (yc * W + x) * 3; const [, s, l] = rgbToHsl(fr[i], fr[i + 1], fr[i + 2]); if (s > 0.45 && l > 0.3 && l < 0.75) chipCol.push(fr[i], fr[i + 1], fr[i + 2]); }
  }
  const box = kmeans(boxCol, 1)[0]; const chip = chipCol.length > 30 ? kmeans(chipCol, 2)[0] : undefined;
  return {
    style: 'box', burn: true, y: +(((best.y0 + best.y1) / 2) / H).toFixed(3), size: +Math.min(1.4, Math.max(0.7, ((best.y1 - best.y0) / H) / 0.1)).toFixed(2),
    boxColor: box ? hex(...box.rgb) : '#2a2420', boxAlpha: 0.85, textColor: '#ffffff', chip: !!chip, chipColor: chip ? hex(...chip.rgb) : undefined, detected: true,
  };
}

export async function analyzeVideo(file: string, outDir: string, onProgress: Progress): Promise<VideoResult & { probe: Probe }> {
  const pr = await probe(file);
  if (!pr.hasVideo || !pr.width) throw new Error('فایل ویدیو قابل خواندن نیست');
  const land = pr.width >= pr.height;
  const W = land ? 160 : Math.max(2, Math.round((160 * pr.width) / pr.height / 2) * 2), H = land ? Math.max(2, Math.round((160 * pr.height) / pr.width / 2) * 2) : 160;
  const fps = Math.min(10, Math.max(2, 2400 / Math.max(1, pr.duration)));
  onProgress(0.05, 'خواندن فریم‌ها');
  const frames = await decodeFrames(file, W, H, fps);
  if (frames.length < 2) throw new Error('فریم کافی در ویدیو نیست');
  const duration = pr.duration || frames.length / fps;
  onProgress(0.2, 'تشخیص کات‌ها و ترنزیشن‌ها');
  const F = frames.map((f) => features(f, W, H));

  // ---------- boundaries
  const step = F.map((f, i) => (i ? 0.6 * histDist(f.hist, F[i - 1].hist) + 0.4 * Math.min(1, grayDiff(f.gray, F[i - 1].gray) * 4) : 0));
  const black = F.map((f) => f.lum < 0.06), white = F.map((f) => f.lum > 0.93 && f.sat < 0.1);
  const bounds: { i: number; kind: ClipTransition }[] = [];
  const minGap = Math.max(2, Math.round(fps * 0.35));
  for (let i = 1; i < F.length; i++) {
    const win = step.slice(Math.max(1, i - 6), Math.min(F.length, i + 7)).filter((_, k, a) => a[k] !== step[i]);
    if (step[i] > Math.max(0.28, 3.5 * median(win)) && !black[i] && !black[i - 1]) bounds.push({ i, kind: white[i] || white[i - 1] ? 'flash' : 'cut' });
  }
  // black runs → dip (or fade at the very start)
  const gaps: [number, number][] = [];
  for (let i = 0; i < F.length; i++) if (black[i]) { let j = i; while (j + 1 < F.length && black[j + 1]) j++; gaps.push([i, j]); if (j + 1 < F.length) bounds.push({ i: j + 1, kind: i === 0 ? 'fade' : 'dip' }); i = j; }
  // dissolves: large change over a window without a single big step
  for (let i = 3; i < F.length - 3; i++) {
    const D = histDist(F[i - 3].hist, F[i + 3].hist);
    if (D > 0.45 && Math.max(...step.slice(i - 3, i + 4)) < 0.2 && !bounds.some((b) => Math.abs(b.i - i) < minGap * 2)) {
      let k = i; while (k + 1 < F.length - 3 && histDist(F[k - 2].hist, F[k + 4].hist) > D) k++;
      bounds.push({ i: k, kind: 'dissolve' }); i = k + minGap;
    }
  }
  bounds.sort((a, b) => a.i - b.i);
  const clean: typeof bounds = [];
  for (const b of bounds) { const last = clean[clean.length - 1]; if (last && b.i - last.i < minGap) { if (b.kind === 'dip' || b.kind === 'fade') clean[clean.length - 1] = b; continue; } clean.push(b); }
  const inGap = (i: number) => gaps.some(([a, b]) => i >= a && i <= b);
  const segs: { a: number; b: number; kind: ClipTransition }[] = [];
  let a = 0, kind: ClipTransition = black[0] ? 'fade' : 'cut';
  for (const b of [...clean, { i: F.length, kind: 'cut' as ClipTransition }]) {
    let s = a, e = b.i - 1; while (s <= e && inGap(s)) s++; while (e >= s && inGap(e)) e--;
    if (e - s + 1 >= Math.max(1, Math.round(minGap / 2))) segs.push({ a: s, b: e, kind });
    a = b.i; kind = b.kind;
  }
  if (!segs.length) segs.push({ a: 0, b: F.length - 1, kind: 'cut' });

  // ---------- per shot measurements
  const shots: ClipShot[] = [];
  const K = Math.max(1, Math.round(fps * 0.5));
  const n = W * H;
  for (const [si, sg] of segs.entries()) {
    onProgress(0.25 + 0.4 * (si / segs.length), `نمای ${si + 1} از ${segs.length}`);
    const idx = Array.from({ length: sg.b - sg.a + 1 }, (_, k) => sg.a + k);
    const prof = idx.map((i) => profiles(F[i].gray, W, H));
    let logZ = 0, px = 0, py = 0;
    for (let k = 0; k + 1 < prof.length; k += K) {
      const j = Math.min(prof.length - 1, k + K);
      const m = estimate(prof[k], prof[j], SCALES, 10, 0.5); logZ += Math.log(m.s); px += m.dx; py += m.dy;
    }
    const jit: number[] = []; let prev: { dx: number; dy: number } | null = null;
    for (let k = 0; k + 1 < prof.length && k < 60; k++) {
      const m = estimate(prof[k], prof[k + 1], [1], 6, 0.5);
      if (prev) jit.push(Math.abs(m.dx - prev.dx) + Math.abs(m.dy - prev.dy)); prev = m;
    }
    const shake = jit.length > 3 ? median(jit) : 0;
    const panX = px / W, panY = py / H;
    let move: CameraMove = 'static';
    if (shake > 0.9) move = 'shake';
    else if (Math.abs(logZ) >= 0.04) move = logZ > 0 ? 'push' : 'pull';
    else if (Math.abs(panX) >= 0.06) move = panX > 0 ? 'panL' : 'panR';
    else if (Math.abs(panY) >= 0.08) move = 'tilt';
    else if (Math.abs(logZ) >= 0.015 || Math.abs(panX) >= 0.025) move = 'drift';

    // motion spread (subject size) — only meaningful when the camera is still-ish
    const fs2 = idx.map((i) => F[i].gray);
    const motion = new Uint8Array(n); let mcount = 0;
    if (fs2.length >= 3 && (move === 'static' || move === 'drift')) {
      for (let p = 0; p < n; p++) { let s1 = 0, s2 = 0; for (const g of fs2) { s1 += g[p]; s2 += g[p] * g[p]; } const v = s2 / fs2.length - (s1 / fs2.length) ** 2; if (v > 0.0012) { motion[p] = 1; mcount++; } }
    }
    let spread = 0, subjects = 0;
    if (mcount > n * 0.004) {
      const ys: number[] = [], xs: number[] = []; for (let p = 0; p < n; p++) if (motion[p]) { ys.push((p / W) | 0); xs.push(p % W); }
      spread = Math.max((pct(ys, 0.95) - pct(ys, 0.05)) / H, 0.7 * (pct(xs, 0.95) - pct(xs, 0.05)) / W);
      subjects = Math.min(5, connected(dilate(motion, W, H, 2), W, H).comps.filter((c) => c.area > n * 0.015).length);
    }
    const edge = mean(idx.map((i) => F[i].edge));
    const detail = Math.min(1, edge / 0.22);       // busy frames read as wide
    const score = spread ? 0.6 * Math.min(1, spread / 0.8) + 0.4 * (1 - detail) : 1 - detail;
    let scale: ShotScale = score > 0.82 ? 'xcu' : score > 0.6 ? 'closeup' : score > 0.36 ? 'medium' : 'wide';
    const edgesToThr = Math.min(...[0.36, 0.6, 0.82].map((t) => Math.abs(score - t)));
    const conf = +Math.min(1, (spread ? 0.35 : 0.15) + edgesToThr * 2.5).toFixed(2);
    if (!spread && edge === 0) scale = 'unknown';
    const mid = idx[Math.floor(idx.length / 2)];
    const t0 = sg.a / fps, t1 = si === segs.length - 1 ? duration : (sg.b + 1) / fps;
    shots.push({
      start: +t0.toFixed(2), end: +t1.toFixed(2), scale, scaleConfidence: conf, move,
      zoom: +Math.exp(logZ).toFixed(3), panX: +panX.toFixed(3), panY: +panY.toFixed(3), shake: +shake.toFixed(2),
      transitionIn: si === 0 && sg.kind === 'cut' ? 'cut' : sg.kind,
      brightness: +mean(idx.map((i) => F[i].lum)).toFixed(3), saturation: +mean(idx.map((i) => F[i].sat)).toFixed(3), warmth: +mean(idx.map((i) => F[i].warm)).toFixed(3),
      colors: colorsOf(frames[mid], n, 4), subjects, keyframe: `shot-${si}.jpg`, thumb: `shot-${si}-t.jpg`,
    });
  }

  onProgress(0.64, 'تشخیص سبک زیرنویس');
  const subtitle = detectSubtitle(frames, W, H);
  const bands: Band[] = subtitle ? [{ y0: subtitle.y - 0.1 * subtitle.size, y1: Math.min(1, subtitle.y + 0.07 * subtitle.size) }] : [];

  // ---------- keyframes + figure cut-outs (flood fill from the box border, stops at outlines)
  fs.mkdirSync(outDir, { recursive: true });
  const plates: VideoResult['plates'] = []; const candidates: VideoResult['candidates'] = [];
  const figMasks = new Map<number, { x: number; y: number; w: number; h: number; alpha: Uint8Array }[]>();
  const keyHist: Float32Array[] = [];
  for (const [si, s] of shots.entries()) {
    onProgress(0.66 + 0.22 * (si / shots.length), `فریم کلیدی و فیگورهای نمای ${si + 1}`);
    const png = await grabFrame(file, (s.start + s.end) / 2, 1280);
    if (!png.length) { keyHist.push(new Float32Array(64)); continue; }
    const img = await loadImage(png);
    const big = createCanvas(img.width, img.height); const bx = big.getContext('2d'); bx.drawImage(img, 0, 0);
    fs.writeFileSync(path.join(outDir, s.keyframe), await big.encode('jpeg', 88));
    const tw = 320, th = Math.round((img.height / img.width) * tw);
    const sm = createCanvas(tw, th); sm.getContext('2d').drawImage(img, 0, 0, tw, th);
    fs.writeFileSync(path.join(outDir, s.thumb), await sm.encode('jpeg', 80));
    const smData = sm.getContext('2d').getImageData(0, 0, tw, th).data;
    const h64 = new Float32Array(64); for (let p = 0; p < tw * th; p++) h64[(smData[p * 4] >> 6) * 16 + (smData[p * 4 + 1] >> 6) * 4 + (smData[p * 4 + 2] >> 6)] += 1 / (tw * th);
    keyHist.push(h64);
    // extra frames of the same shot (22% / 78%): a person hidden or cut off in the middle frame shows up whole in another one
    const sources: { data: Uint8ClampedArray; width: number; height: number }[] = [];
    { const d0 = bx.getImageData(0, 0, img.width, img.height); sources.push({ data: d0.data, width: img.width, height: img.height }); }
    if (s.end - s.start > 0.8) for (const q of [0.22, 0.78]) {
      const p2 = await grabFrame(file, s.start + (s.end - s.start) * q, 1280); if (!p2.length) continue;
      const im2 = await loadImage(p2); const c2 = createCanvas(im2.width, im2.height); const x2 = c2.getContext('2d'); x2.drawImage(im2, 0, 0);
      const d2 = x2.getImageData(0, 0, im2.width, im2.height); sources.push({ data: d2.data, width: im2.width, height: im2.height });
    }
    const masks: { x: number; y: number; w: number; h: number; alpha: Uint8Array }[] = [];
    for (const src of sources) {
      const data = src;
      let found = figures(src, bands);
      if (!found.length) found = figures(src, bands, 40, 0.12); // soft/antialiased outlines: looser background fill
      for (const c of found) {
        masks.push(c);
        if (candidates.length >= 90) continue;
        const cv = createCanvas(c.w, c.h); const cx = cv.getContext('2d'); const im = cx.createImageData(c.w, c.h);
        const rgb: number[] = [];
        for (let yy = 0; yy < c.h; yy++) for (let xx = 0; xx < c.w; xx++) {
          const k = yy * c.w + xx, i = ((c.y + yy) * src.width + c.x + xx) * 4;
          im.data[k * 4] = data.data[i]; im.data[k * 4 + 1] = data.data[i + 1]; im.data[k * 4 + 2] = data.data[i + 2]; im.data[k * 4 + 3] = c.alpha[k];
          if (c.alpha[k] === 255 && (k & 7) === 0) rgb.push(data.data[i], data.data[i + 1], data.data[i + 2]);
        }
        cx.putImageData(im, 0, 0);
        const id = `fig-${candidates.length}`;
        fs.writeFileSync(path.join(outDir, id + '.png'), await cv.encode('png'));
        // people have skin-tone pixels (cartoon skin: warm hue, medium saturation); panels, doors and signs don't
        let skinN = 0; for (let q = 0; q < rgb.length; q += 3) { const [h, sa, l] = rgbToHsl(rgb[q], rgb[q + 1], rgb[q + 2]); if (h >= 8 && h <= 50 && sa >= 0.2 && sa <= 0.75 && l >= 0.45 && l <= 0.88) skinN++; }
        const skinFrac = rgb.length ? skinN / (rgb.length / 3) : 0;
        const kc = kmeans(rgb, 4).map((k) => k.rgb); let spread = 0; for (const a1 of kc) for (const b1 of kc) spread = Math.max(spread, Math.hypot(a1[0] - b1[0], a1[1] - b1[1], a1[2] - b1[2]));
        const persony = skinFrac >= 0.05 && spread > 80 && hasFace(src, c.alpha, c); // a flat beige wall is skin-coloured but has no detail
        candidates.push({ id, file: id + '.png', shot: si, box: [c.x / src.width, c.y / src.height, c.w / src.width, c.h / src.height], colors: kc.map((k) => hex(...k)), skin: +skinFrac.toFixed(2), person: persony, heightRatio: +(c.h / src.height).toFixed(3), group: -1,
          kind: persony ? (c.h / c.w >= 1.5 && c.h / src.height >= 0.2 ? 'figure' : c.h / c.w > 0.5 && c.h / c.w < 1.8 ? 'face' : 'prop') : c.h / c.w >= 1.25 && c.h / src.height >= 0.2 && (c.y + c.h >= src.height * 0.82 || s.scale === 'wide') ? 'figure' : c.h / c.w > 0.7 && c.h / c.w < 1.45 && (s.scale === 'closeup' || s.scale === 'xcu') ? 'face' : 'prop' });
      }
    }
    figMasks.set(si, masks);
  }
  // group cut-outs that are probably the same character (similar colour sets)
  const groups: string[][] = [];
  for (const c of [...candidates].sort((p, q) => q.heightRatio - p.heightRatio)) {
    const g = groups.findIndex((cols) => paletteDistance(cols, c.colors) < 52);
    if (g >= 0) c.group = g; else { groups.push(c.colors); c.group = groups.length - 1; }
  }

  // ---------- clean background per place: widest shot of each look, figures + subtitles inpainted
  onProgress(0.9, 'بازسازی پس‌زمینه‌ها');
  const places: number[][] = [];
  for (let i = 0; i < shots.length; i++) {
    const g = places.findIndex((pl) => histDist(keyHist[pl[0]], keyHist[i]) < 0.22);
    if (g >= 0) places[g].push(i); else places.push([i]);
  }
  const rank = (i: number) => ({ wide: 3, medium: 2, closeup: 1, xcu: 0, unknown: 1 }[shots[i].scale] * 10 + (shots[i].end - shots[i].start));
  for (const pl of places.sort((p, q) => q.length - p.length).slice(0, 8)) {
    const best = [...pl].sort((p, q) => rank(q) - rank(p))[0];
    if (shots[best].scale !== 'wide') continue;
    const img = await loadImage(path.join(outDir, shots[best].keyframe));
    const cv = createCanvas(img.width, img.height); const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
    const data = cx.getImageData(0, 0, img.width, img.height);
    const mask = new Uint8Array(img.width * img.height);
    for (const b of bands) for (let y = Math.floor(b.y0 * img.height); y < Math.min(img.height, b.y1 * img.height); y++) mask.fill(1, y * img.width, (y + 1) * img.width);
    for (const m of figMasks.get(best) ?? []) for (let yy = 0; yy < m.h; yy++) for (let xx = 0; xx < m.w; xx++) if (m.alpha[yy * m.w + xx]) {
      // grow the hole a little so outlines go too
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const X = m.x + xx + dx, Y = m.y + yy + dy; if (X >= 0 && Y >= 0 && X < img.width && Y < img.height) mask[Y * img.width + X] = 1; }
    }
    let holes = 0; for (const v of mask) holes += v;
    if (holes / mask.length > 0.4) continue; // too much missing to rebuild honestly
    const filled = inpaint({ data: data.data, width: img.width, height: img.height }, mask);
    const out = cx.createImageData(img.width, img.height); out.data.set(filled); cx.putImageData(out, 0, 0);
    const id = `plate-${plates.length}`;
    fs.writeFileSync(path.join(outDir, id + '.jpg'), await cv.encode('jpeg', 90));
    plates.push({ id, file: id + '.jpg', shots: pl, width: img.width, height: img.height });
  }

  // ---------- palette & grade
  const samples: number[] = [];
  for (let f = 0; f < frames.length; f += Math.max(1, Math.floor(frames.length / 60))) { if (black[f]) continue; for (let p = 0; p < n; p += 7) { const y = Math.floor(p / W) / H; if (bands.some((b) => y >= b.y0 && y <= b.y1)) continue; samples.push(frames[f][p * 3], frames[f][p * 3 + 1], frames[f][p * 3 + 2]); } }
  const clusters = kmeans(samples, 8);
  const grade = { brightness: +mean(F.map((f) => f.lum)).toFixed(3), saturation: +mean(F.map((f) => f.sat)).toFixed(3), warmth: +mean(F.map((f) => f.warm)).toFixed(3) };

  // ---------- stats
  const lens = shots.map((s) => s.end - s.start);
  const tally = <K extends string>(get: (s: ClipShot) => K) => { const o: Partial<Record<K, number>> = {}; for (const s of shots) o[get(s)] = (o[get(s)] ?? 0) + 1; return o; };
  const whiteRatio = mean(F.map((f) => f.white));
  const kindGuess: ProjectKind = whiteRatio > 0.1 && mean(shots.map((s) => s.subjects)) < 1 ? 'explainer' : 'story';
  const g = (a: number, b: number) => { const r = a / b; const known: [number, string][] = [[16 / 9, '16:9'], [9 / 16, '9:16'], [1, '1:1'], [4 / 5, '4:5'], [4 / 3, '4:3']]; return known.reduce((best, k) => (Math.abs(k[0] - r) < Math.abs(best[0] - r) ? k : best))[1]; };
  return {
    probe: pr,
    meta: { duration: +duration.toFixed(2), width: pr.width, height: pr.height, fps: pr.fps, aspect: g(pr.width, pr.height), hasAudio: pr.hasAudio },
    shots,
    stats: {
      shotCount: shots.length, avgShot: +mean(lens).toFixed(2), medianShot: +median(lens).toFixed(2), cutsPerMin: +((shots.length - 1) / (duration / 60)).toFixed(1),
      scaleMix: tally((s) => s.scale), moveMix: tally((s) => s.move), transitionMix: tally((s) => s.transitionIn),
    },
    palette: clusters.map((c) => hex(...c.rgb)), suggestedPalette: paletteFrom(clusters), grade, kindGuess,
    plates, candidates, subtitle,
  };
}

