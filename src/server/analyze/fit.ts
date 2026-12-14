// Fit a procedural character (CharacterLook) to a cut-out picture — pure pixel analysis, no AI.
// Works on RGBA cut-outs (transparent background): finds the face by skin tone, then reads hair / scarf,
// glasses, eyes, freckles and the clothing colours from the regions around it.
import { loadImage, createCanvas } from '@napi-rs/canvas';
import type { CharacterLook } from '../../core/types';
import { shade } from '../../core/util';
import { hex, rgbToHsl } from './dspx';

type Px = { x: number; y: number; r: number; g: number; b: number; h: number; s: number; l: number };

const isSkin = (p: { h: number; s: number; l: number }) => p.h >= 8 && p.h <= 40 && p.s >= 0.2 && p.s <= 0.8 && p.l >= 0.45 && p.l <= 0.95;

/** most frequent colour (quantised) among pixels; also returns the runner-up that differs clearly */
function dominant(px: Px[], step = 28): { a?: string; b?: string; share: number } {
  if (!px.length) return { share: 0 };
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (const p of px) { const k = ((p.r / step) | 0) * 10000 + ((p.g / step) | 0) * 100 + ((p.b / step) | 0); const e = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += p.r; e.g += p.g; e.b += p.b; bins.set(k, e); }
  const arr = [...bins.values()].sort((x, y) => y.n - x.n).map((e) => ({ n: e.n, c: [e.r / e.n, e.g / e.n, e.b / e.n] as [number, number, number] }));
  const far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 70;
  const second = arr.slice(1).find((e) => far(e.c, arr[0].c) && e.n > arr[0].n * 0.12);
  return { a: hex(...arr[0].c), b: second ? hex(...second.c) : undefined, share: arr[0].n / px.length };
}

/** clothes and hair are usually more saturated than the backdrop remnants around a cut-out: prefer them when they are a real share */
function dominantVivid(px: Px[], step = 28) {
  const vivid = px.filter((p) => p.s >= 0.25);
  return vivid.length >= px.length * 0.2 && vivid.length > 40 ? dominant(vivid, step) : dominant(px, step);
}

export async function fitLook(file: string, base: CharacterLook): Promise<CharacterLook> {
  const img = await loadImage(file);
  const W = img.width, H = img.height;
  const cv = createCanvas(W, H); const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
  const d = cx.getImageData(0, 0, W, H).data;
  const all: Px[] = [];
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4; if (d[i + 3] < 200) continue;
    const [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
    all.push({ x, y, r: d[i], g: d[i + 1], b: d[i + 2], h, s, l });
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (all.length < 200) return base;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const tall = bh / bw >= 1.5; // full body vs head-and-shoulders
  const look: CharacterLook = { ...base };

  // ---- face: skin pixels in the head zone
  const zone = (p: Px) => p.y < y0 + (tall ? 0.4 : 0.9) * bh;
  const skinPx = all.filter((p) => isSkin(p) && zone(p));
  if (skinPx.length < 60) return base;
  const pct = (v: number[], q: number) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };
  const fx0 = pct(skinPx.map((p) => p.x), 0.03), fx1 = pct(skinPx.map((p) => p.x), 0.97);
  const fy0 = pct(skinPx.map((p) => p.y), 0.02), fy1 = Math.min(pct(skinPx.map((p) => p.y), 0.97), fy0 + (fx1 - fx0) * 1.25);
  const fw = fx1 - fx0 + 1, fh = fy1 - fy0 + 1;
  // anything far to the sides of the face is backdrop (panels, windows), not this character
  const cxF = (fx0 + fx1) / 2, wF = fx1 - fx0 + 1;
  for (let i = all.length - 1; i >= 0; i--) if (Math.abs(all[i].x - cxF) > 1.9 * wF) all.splice(i, 1);
  const sk = dominant(skinPx.filter((p) => p.y <= fy1), 20).a; if (sk) { look.skin = sk; look.headColor = sk; }

  const inFace = (p: Px, mx = 0) => p.x >= fx0 + mx * fw && p.x <= fx1 - mx * fw;
  const notOutline = (p: Px) => p.l > 0.14 && !(p.l > 0.96);

  // ---- hair / scarf: coloured, non-skin pixels around the upper face
  const hairPx = all.filter((p) => !isSkin(p) && notOutline(p) && p.x >= fx0 - 0.3 * fw && p.x <= fx1 + 0.3 * fw && p.y < fy0 + 0.5 * fh && p.y >= fy0 - 0.9 * fh);
  const sideAll = all.filter((p) => !isSkin(p) && notOutline(p) && p.y >= fy0 + 0.3 * fh && p.y <= fy0 + 0.8 * fh && (p.x < fx0 + 0.03 * fw && p.x >= fx0 - 0.4 * fw || p.x > fx1 - 0.03 * fw && p.x <= fx1 + 0.4 * fw));
  const hairDom = dominantVivid(hairPx);
  const hairC = hairDom.a;
  const near = (p: Px, c: string) => Math.hypot(p.r - parseInt(c.slice(1, 3), 16), p.g - parseInt(c.slice(3, 5), 16), p.b - parseInt(c.slice(5, 7), 16)) < 75;
  const sidePx = hairC ? sideAll.filter((p) => near(p, hairC)) : []; const [, hs, hl] = hairC ? rgbToHsl(...([1, 3, 5].map((i) => parseInt(hairC.slice(i, i + 2), 16)) as [number, number, number])) : [0, 0, 0];

  // silhouette of the head top: spikes, bun
  const top: number[] = [];
  const hairMask = new Uint8Array(W * H); if (hairC) for (const p of all) if (near(p, hairC)) hairMask[p.y * W + p.x] = 1;
  for (let x = Math.max(x0, fx0 - Math.round(0.3 * fw)); x <= Math.min(x1, fx1 + Math.round(0.3 * fw)); x++) { let t = -1; for (let y = y0; y < fy0 + fh * 0.5; y++) { if (hairMask[y * W + x]) { t = y; break; } } top.push(t < 0 ? fy0 + fh : t); }
  // spiky hair has a ragged outline: solidity = hair pixels / area of their convex hull
  const hp: [number, number][] = []; let hairN = 0;
  if (hairC) for (let y = Math.max(y0, fy0 - Math.round(0.9 * fh)); y < fy0 + 0.35 * fh; y++) for (let x = Math.max(x0, fx0 - Math.round(0.3 * fw)); x <= Math.min(x1, fx1 + Math.round(0.3 * fw)); x++) if (hairMask[y * W + x]) { hairN++; hp.push([x, y]); }
  const hull = (pts: [number, number][]) => {
    const q = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo: [number, number][] = [], up: [number, number][] = [];
    for (const p of q) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of [...q].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  };
  let solidity = 1;
  if (hp.length > 80) { const h = hull(hp.filter((_, i) => i % 2 === 0)); let A = 0; for (let i = 0; i < h.length; i++) { const [xa, ya] = h[i], [xb, yb] = h[(i + 1) % h.length]; A += xa * yb - xb * ya; } A = Math.abs(A) / 2; solidity = Math.min(1, hairN / Math.max(1, A)); }
  const topY = Math.min(...top);
  if (process.env.FIT_DEBUG) console.log('solidity', solidity.toFixed(2), 'hair', hairC);
  const narrowTop = (() => { let n = 0, tot = 0; for (let x = Math.max(x0, fx0 - Math.round(0.3 * fw)); x <= Math.min(x1, fx1 + Math.round(0.3 * fw)); x++) { tot++; if (hairMask[(topY + Math.round(0.06 * fh)) * W + x]) n++; } return n / tot < 0.4 && topY < fy0 - 0.12 * fh; })();
  const sides = sidePx.length / (fw * fh * 0.35) > 0.12;

  const darkHair = dominant(all.filter((p) => !isSkin(p) && p.l >= 0.1 && p.l <= 0.36 && p.s > 0.1 && inFace(p, 0.1) && p.y >= fy0 - 0.1 * fh && p.y < fy0 + 0.3 * fh));
  if (hairC) {
    const greyHair = hs < 0.2 && hl > 0.7;
    if (greyHair) { look.hairStyle = narrowTop ? 'bun' : 'short'; look.hair = hairC; look.headwear = 'none'; }
    else if (sides && hs > 0.45 && hl > 0.4) { look.headwear = 'headscarf'; look.headwearColor = hairC; look.hairStyle = 'short'; look.hair = darkHair.a ?? '#3b2a22'; }
    else if (solidity < 0.6) { look.hairStyle = 'spiky'; look.hair = hairC; look.headwear = 'none'; }
    else { look.hairStyle = sides ? 'long' : narrowTop ? 'bun' : 'short'; look.hair = hairC; look.headwear = 'none'; }
  }

  // ---- eye band: glasses, iris colour, freckles, blush
  const eyeBand = all.filter((p) => p.y >= fy0 + 0.28 * fh && p.y <= fy0 + 0.62 * fh && inFace(p, 0.06));
  const gold = eyeBand.filter((p) => p.h >= 36 && p.h <= 62 && p.s > 0.35 && p.l > 0.3 && p.l < 0.75);
  look.glasses = gold.length / Math.max(1, fw * fh * 0.34) > 0.02;
  // iris: green / blue, or a dark brown; never skin, blush or glasses rims
  const iris = dominant(eyeBand.filter((p) => !isSkin(p) && p.l > 0.12 && p.l < 0.88 && p.s > 0.28 && ((p.h >= 70 && p.h <= 260) || (p.h >= 8 && p.h <= 40 && p.l < 0.4))), 32);
  if (iris.a && iris.share > 0.25) look.eyes = iris.a;
  const cheeks = all.filter((p) => p.y >= fy0 + 0.5 * fh && p.y <= fy0 + 0.8 * fh && inFace(p, 0.04));
  const cheekN = Math.max(1, fw * fh * 0.3);
  look.blush = cheeks.filter((p) => (p.h < 16 || p.h > 335) && p.s > 0.25 && p.l > 0.6).length / cheekN > 0.02;
  const skinL = rgbToHsl(...([1, 3, 5].map((i) => parseInt(look.skin.slice(i, i + 2), 16)) as [number, number, number]))[2];
  look.freckles = cheeks.filter((p) => p.h >= 8 && p.h <= 35 && p.s > 0.3 && p.l < skinL - 0.07 && p.l > 0.3).length / cheekN > 0.02;

  // ---- clothes
  const band = (a: number, b: number) => all.filter((p) => !isSkin(p) && p.l > 0.12 && p.l < 0.97 && p.y >= y0 + a * bh && p.y <= y0 + b * bh);
  const torso = tall ? band(0.42, 0.6) : all.filter((p) => !isSkin(p) && p.l > 0.12 && p.l < 0.97 && p.y > fy1 + 0.15 * fh && p.y <= fy1 + 1.2 * fh && p.x >= fx0 - 0.4 * fw && p.x <= fx1 + 0.4 * fw);
  const outf = dominantVivid(torso);
  if (outf.a) { look.outfitColor = outf.a; look.outfitColor2 = outf.b ?? shade(outf.a, -0.25); }
  if (tall) {
    const pants = dominantVivid(band(0.66, 0.88)); if (pants.a) look.pants = pants.a;
    const shoes = dominant(band(0.93, 1)); if (shoes.a) look.shoes = shoes.a;
  }
  return look;
}
