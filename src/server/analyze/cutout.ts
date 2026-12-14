// Code-only figure extraction for outlined cartoon art:
//  - sharpBoxes: where the in-focus, outlined figures are (edge density map)
//  - cutout: flood-fill the background in from the box border; it stops at
//    the figure's outline, what is left is the figure (alpha mask)
//  - inpaint: diffusion fill to rebuild the background behind removed figures
export interface RGBA { data: Uint8ClampedArray; width: number; height: number }
export type Band = { y0: number; y1: number }; // normalised rows to ignore (subtitles)

function lumAt(d: Uint8ClampedArray, i: number) { return 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; }

/** candidate figure boxes (normalised x,y,w,h) from the sharp-edge map */
export function sharpBoxes(img: RGBA, bands: Band[] = []): [number, number, number, number][] {
  const S = 4; // work on a 1/4 grid
  const W = Math.floor(img.width / S), H = Math.floor(img.height / S);
  const sharp = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    const ny = y / H; if (bands.some((b) => ny >= b.y0 && ny <= b.y1)) continue;
    for (let x = 1; x < W - 1; x++) {
      const i = (y * S) * img.width + x * S;
      const gx = lumAt(img.data, i + S) - lumAt(img.data, i - S), gy = lumAt(img.data, i + S * img.width) - lumAt(img.data, i - S * img.width);
      if (gx * gx + gy * gy > 60 * 60) sharp[y * W + x] = 1;
    }
  }
  // density blur → threshold → components
  const R = 3; const dens = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = 0; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) c += sharp[Y * W + X]; }
    if (c >= 4) dens[y * W + x] = 1;
  }
  const seen = new Uint8Array(W * H); const boxes: [number, number, number, number, number][] = [];
  for (let i = 0; i < W * H; i++) {
    if (!dens[i] || seen[i]) continue;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, area = 0; const st = [i]; seen[i] = 1;
    while (st.length) {
      const j = st.pop()!; const x = j % W, y = (j / W) | 0; area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const k of [j - 1, j + 1, j - W, j + W]) if (k >= 0 && k < W * H && dens[k] && !seen[k] && Math.abs((k % W) - x) <= 1) { seen[k] = 1; st.push(k); }
    }
    const bw = (x1 - x0 + 1) / W, bh = (y1 - y0 + 1) / H;
    if (area > W * H * 0.02 && bh > 0.18 && bw < 0.95 && bh / Math.max(bw, 0.01) < 7) boxes.push([x0 / W, y0 / H, bw, bh, area]);
  }
  return boxes.sort((a, b) => b[4] - a[4]).slice(0, 3).map(([x, y, w, h]) => {
    const px = w * 0.06, py = h * 0.04;
    const X = Math.max(0, x - px), Y = Math.max(0, y - py);
    return [X, Y, Math.min(1 - X, w + 2 * px), Math.min(1 - Y, h + 2 * py)];
  });
}

/** alpha mask of the figure inside a normalised box, or null if it does not look like one */
export function cutout(img: RGBA, box: [number, number, number, number], bands: Band[] = [], tol = 26): { x: number; y: number; w: number; h: number; alpha: Uint8Array; fg: number } | null {
  const x = Math.round(box[0] * img.width), y = Math.round(box[1] * img.height);
  const w = Math.max(4, Math.min(img.width - x, Math.round(box[2] * img.width))), h = Math.max(4, Math.min(img.height - y, Math.round(box[3] * img.height)));
  const d = img.data; const W = img.width;
  const bg = new Uint8Array(w * h); const q: number[] = [];
  const px = (bx: number, by: number) => ((y + by) * W + x + bx) * 4;
  const push = (bx: number, by: number) => { const k = by * w + bx; if (!bg[k]) { bg[k] = 1; q.push(k); } };
  // subtitle bands are background
  for (let by = 0; by < h; by++) { const ny = (y + by) / img.height; if (bands.some((b) => ny >= b.y0 && ny <= b.y1)) for (let bx = 0; bx < w; bx++) push(bx, by); }
  // seed from top/left/right borders (bottom is usually the frame edge cutting the body)
  const touchesBottom = y + h >= img.height - 2;
  for (let bx = 0; bx < w; bx++) { push(bx, 0); if (!touchesBottom) push(bx, h - 1); }
  for (let by = 0; by < h; by++) { push(0, by); push(w - 1, by); }
  while (q.length) {
    const k = q.pop()!; const bx = k % w, by = (k / w) | 0; const i = px(bx, by);
    for (const [nx, ny] of [[bx - 1, by], [bx + 1, by], [bx, by - 1], [bx, by + 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || bg[ny * w + nx]) continue;
      const j = px(nx, ny);
      if (Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) < tol) push(nx, ny);
    }
  }
  // keep the largest foreground component (plus anything enclosed by it)
  const lab = new Int32Array(w * h).fill(-1); let best = -1, bestA = 0; const st: number[] = [];
  for (let k = 0; k < w * h; k++) {
    if (bg[k] || lab[k] >= 0) continue;
    let a = 0; lab[k] = k; st.push(k);
    while (st.length) { const j = st.pop()!; a++; const jx = j % w; for (const n of [j - 1, j + 1, j - w, j + w]) if (n >= 0 && n < w * h && !bg[n] && lab[n] < 0 && Math.abs((n % w) - jx) <= 1) { lab[n] = k; st.push(n); } }
    if (a > bestA) { bestA = a; best = k; }
  }
  const fg = bestA / (w * h);
  if (best < 0 || fg < 0.1 || fg > 0.88) return null;
  // reject when the "figure" spills over the left/right/top border (background was not separated)
  let edge = 0, edgeN = 0;
  for (let by = 0; by < h; by++) { edgeN += 2; if (lab[by * w] === best) edge++; if (lab[by * w + w - 1] === best) edge++; }
  for (let bx = 0; bx < w; bx++) { edgeN++; if (lab[bx] === best) edge++; }
  if (edge / edgeN > 0.25) return null;
  const alpha = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) if (lab[k] === best) alpha[k] = 255;
  // 1px feather
  const out = Uint8Array.from(alpha);
  for (let by = 1; by < h - 1; by++) for (let bx = 1; bx < w - 1; bx++) {
    const k = by * w + bx; if (!alpha[k]) continue;
    const nb = (alpha[k - 1] + alpha[k + 1] + alpha[k - w] + alpha[k + w]) / 4; if (nb < 255) out[k] = Math.round((255 + nb) / 2);
  }
  return { x, y, w, h, alpha: out, fg: +fg.toFixed(2) };
}

/** fill masked pixels from their surroundings (multi-scale diffusion) */
export function inpaint(img: RGBA, mask: Uint8Array): Uint8ClampedArray {
  const { width: W, height: H } = img;
  const S = 4; const w = Math.ceil(W / S), h = Math.ceil(H / S);
  const c = new Float32Array(w * h * 3), m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, n = 0, mm = 0;
    for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) { const X = x * S + dx, Y = y * S + dy; if (X >= W || Y >= H) continue; const i = Y * W + X; if (mask[i]) { mm++; continue; } r += img.data[i * 4]; g += img.data[i * 4 + 1]; b += img.data[i * 4 + 2]; n++; }
    const k = y * w + x; if (n && mm < S * S / 2) { c[k * 3] = r / n; c[k * 3 + 1] = g / n; c[k * 3 + 2] = b / n; } else m[k] = 1;
  }
  for (let it = 0; it < 400; it++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x; if (!m[k]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; r += c[j * 3]; g += c[j * 3 + 1]; b += c[j * 3 + 2]; n++; }
      c[k * 3] = r / n; c[k * 3 + 1] = g / n; c[k * 3 + 2] = b / n;
    }
  }
  const out = Uint8ClampedArray.from(img.data);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const i = Y * W + X; if (!mask[i]) continue;
    // bilinear sample of the low-res fill + a little grain so it does not look flat
    const fx = Math.min(w - 1.001, X / S), fy = Math.min(h - 1.001, Y / S); const x0 = Math.floor(fx), y0 = Math.floor(fy); const tx = fx - x0, ty = fy - y0;
    for (let ch = 0; ch < 3; ch++) {
      const v = (c[(y0 * w + x0) * 3 + ch] * (1 - tx) + c[(y0 * w + x0 + 1) * 3 + ch] * tx) * (1 - ty) + (c[((y0 + 1) * w + x0) * 3 + ch] * (1 - tx) + c[((y0 + 1) * w + x0 + 1) * 3 + ch] * tx) * ty;
      out[i * 4 + ch] = v + ((((X * 73856093) ^ (Y * 19349663)) & 7) - 3.5);
    }
  }
  return out;
}

/**
 * All figures in a frame: the background is flood-filled from the top/left/right
 * frame edges (figures stand on, or are cut by, the bottom edge) and stops at
 * outlines; every remaining large component is a figure.
 */
export function figures(img: RGBA, bands: Band[] = [], tol = 24, minH = 0.16) {
  const { width: W, height: H, data: d } = img;
  const bg = new Uint8Array(W * H); const q: number[] = [];
  const push = (k: number) => { if (!bg[k]) { bg[k] = 1; q.push(k); } };
  for (let y = 0; y < H; y++) { const ny = y / H; if (bands.some((b) => ny >= b.y0 && ny <= b.y1)) for (let x = 0; x < W; x++) push(y * W + x); }
  for (let x = 0; x < W; x++) push(x);
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (q.length) {
    const k = q.pop()!; const x = k % W; const i = k * 4;
    for (const n of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) {
      if (n < 0 || n >= W * H || bg[n]) continue; const j = n * 4;
      if (Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) < tol) push(n);
    }
  }
  const lab = new Int32Array(W * H).fill(-1); const out: { x: number; y: number; w: number; h: number; alpha: Uint8Array; fg: number }[] = []; const st: number[] = [];
  for (let k = 0; k < W * H; k++) {
    if (bg[k] || lab[k] >= 0) continue;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, a = 0; lab[k] = k; st.push(k);
    while (st.length) { const j = st.pop()!; const jx = j % W, jy = (j / W) | 0; a++; if (jx < x0) x0 = jx; if (jx > x1) x1 = jx; if (jy < y0) y0 = jy; if (jy > y1) y1 = jy; for (const n of [jx > 0 ? j - 1 : -1, jx < W - 1 ? j + 1 : -1, j - W, j + W]) if (n >= 0 && n < W * H && !bg[n] && lab[n] < 0) { lab[n] = k; st.push(n); } }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (h / H < minH || a < W * H * 0.012 || a / (w * h) < 0.15 || w / W > 0.92 && h / H > 0.92) continue;
    const alpha = new Uint8Array(w * h);
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) if (lab[(y0 + yy) * W + x0 + xx] === k) alpha[yy * w + xx] = 255;
    const f = Uint8Array.from(alpha);
    for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) { const m = yy * w + xx; if (!alpha[m]) continue; const nb = (alpha[m - 1] + alpha[m + 1] + alpha[m - w] + alpha[m + w]) / 4; if (nb < 255) f[m] = Math.round((255 + nb) / 2); }
    out.push({ x: x0, y: y0, w, h, alpha: f, fg: +(a / (W * H)).toFixed(3) });
  }
  return out.sort((p, q2) => q2.fg - p.fg).slice(0, 4);
}

/** distance between two small colour sets (for grouping cut-outs of the same character) */
export function paletteDistance(a: string[], b: string[]) {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const A = a.map(rgb), B = b.map(rgb);
  const one = (P: number[][], Q: number[][]) => P.reduce((s, p) => s + Math.min(...Q.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))), 0) / Math.max(1, P.length);
  return (one(A, B) + one(B, A)) / 2;
}

/**
 * Does a cut-out look like a person or animal with a face? Cartoon faces are one warm skin-coloured patch with a
 * few small dark blobs inside it (eyes, brows, mouth). Lamps, books and frames are warm too but have no such blobs.
 */
export function hasFace(rgba: { data: Uint8ClampedArray | Uint8Array; width: number; height: number }, alpha: Uint8Array, box: { x: number; y: number; w: number; h: number }) {
  const { x: X, y: Y, w, h } = box; const n = w * h; const W = rgba.width;
  const skin = new Uint8Array(n), dark = new Uint8Array(n);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const k = yy * w + xx; if (alpha[k] < 128) continue; const i = ((Y + yy) * W + X + xx) * 4;
    const r = rgba.data[i] / 255, g = rgba.data[i + 1] / 255, b = rgba.data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let hh = 0; if (d) { hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360; }
    if (hh >= 8 && hh <= 38 && s >= 0.18 && s <= 0.75 && l >= 0.5 && l <= 0.9) skin[k] = 1;
    else if (l < 0.32) dark[k] = 1;
  }
  // skin patches (a face is split by outlines, glasses and blush): their joint box
  const lab = new Int32Array(n).fill(-1); let skinA = 0; const bb = [w, h, 0, 0]; const st: number[] = [];
  for (let k = 0; k < n; k++) {
    if (!skin[k] || lab[k] >= 0) continue; let a = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; lab[k] = k; st.push(k);
    while (st.length) { const j = st.pop()!; const jx = j % w, jy = (j / w) | 0; a++; if (jx < x0) x0 = jx; if (jx > x1) x1 = jx; if (jy < y0) y0 = jy; if (jy > y1) y1 = jy;
      for (const m of [jx > 0 ? j - 1 : -1, jx < w - 1 ? j + 1 : -1, j - w, j + w]) if (m >= 0 && m < n && skin[m] && lab[m] < 0) { lab[m] = k; st.push(m); } }
    if (a < n * 0.002) continue;
    skinA += a; bb[0] = Math.min(bb[0], x0); bb[1] = Math.min(bb[1], y0); bb[2] = Math.max(bb[2], x1); bb[3] = Math.max(bb[3], y1);
  }
  if (skinA < n * 0.03) return false;
  // dark blobs enclosed by the skin patch's box (eyes etc.)
  const [x0, y0, x1, y1] = bb; const bw = x1 - x0 + 1, bh = y1 - y0 + 1, ba = bw * bh;
  const seen = new Uint8Array(n); let blobs = 0;
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
    const k = yy * w + xx; if (!dark[k] || seen[k]) continue; let a = 0, inside = true; seen[k] = 1; st.push(k);
    while (st.length) { const j = st.pop()!; const jx = j % w, jy = (j / w) | 0; a++; if (jx <= x0 || jx >= x1 || jy <= y0 || jy >= y1) inside = false;
      for (const m of [jx > 0 ? j - 1 : -1, jx < w - 1 ? j + 1 : -1, j - w, j + w]) if (m >= 0 && m < n && dark[m] && !seen[m]) { seen[m] = 1; st.push(m); } }
    if (inside && a >= ba * 0.0008 && a <= ba * 0.06) blobs++;
  }
  return blobs >= 2 && blobs <= 40;
}
