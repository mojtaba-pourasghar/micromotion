// Small analysis maths: FFT, k-means colours, colour conversions, stats.
export function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ur = re[i + j], ui = im[i + j];
        const vr = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, vi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ur + vr; im[i + j] = ui + vi; re[i + j + len / 2] = ur - vr; im[i + j + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const mean = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
export const pct = (a: number[], p: number) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]; };

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** k-means on RGB samples (flat array of r,g,b) → clusters sorted by size */
export function kmeans(samples: number[], k: number, iters = 12): { rgb: [number, number, number]; n: number }[] {
  const n = samples.length / 3; if (!n) return [];
  const cents: number[][] = [];
  // k-means++ style deterministic seeding: spread over luminance order
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => (samples[a * 3] + samples[a * 3 + 1] + samples[a * 3 + 2]) - (samples[b * 3] + samples[b * 3 + 1] + samples[b * 3 + 2]));
  for (let c = 0; c < k; c++) { const i = idx[Math.floor(((c + 0.5) / k) * n)]; cents.push([samples[i * 3], samples[i * 3 + 1], samples[i * 3 + 2]]); }
  const asg = new Int32Array(n);
  for (let it = 0; it < iters; it++) {
    const sum = cents.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) { const dr = samples[i * 3] - cents[c][0], dg = samples[i * 3 + 1] - cents[c][1], db = samples[i * 3 + 2] - cents[c][2]; const d = dr * dr + dg * dg + db * db; if (d < bd) { bd = d; best = c; } }
      asg[i] = best; const s = sum[best]; s[0] += samples[i * 3]; s[1] += samples[i * 3 + 1]; s[2] += samples[i * 3 + 2]; s[3]++;
    }
    sum.forEach((s, c) => { if (s[3]) cents[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const counts = new Array(k).fill(0); for (let i = 0; i < n; i++) counts[asg[i]]++;
  return cents.map((c, i) => ({ rgb: c as [number, number, number], n: counts[i] })).filter((c) => c.n > 0).sort((a, b) => b.n - a.n);
}
