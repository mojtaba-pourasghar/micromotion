// Minimal, dependency-free DSP toolkit (runs in browser and Node).
import { mulberry32 } from '../util';

export const SR = 48000;

export class Stereo {
  L: Float32Array; R: Float32Array;
  constructor(public length: number) { this.L = new Float32Array(length); this.R = new Float32Array(length); }
  static seconds(s: number) { return new Stereo(Math.max(1, Math.ceil(s * SR))); }
  get duration() { return this.length / SR; }
  /** add mono buffer at time t (s) with gain & pan (-1..1) */
  addMono(src: Float32Array, t: number, gain = 1, pan = 0) {
    const off = Math.round(t * SR);
    const gl = gain * Math.cos((pan + 1) * Math.PI / 4), gr = gain * Math.sin((pan + 1) * Math.PI / 4);
    for (let i = 0; i < src.length; i++) { const j = off + i; if (j < 0) continue; if (j >= this.length) break; this.L[j] += src[i] * gl; this.R[j] += src[i] * gr; }
  }
  addStereo(src: Stereo, t: number, gain = 1) {
    const off = Math.round(t * SR);
    for (let i = 0; i < src.length; i++) { const j = off + i; if (j < 0) continue; if (j >= this.length) break; this.L[j] += src.L[i] * gain; this.R[j] += src.R[i] * gain; }
  }
}

export const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export function noise(n: number, seed = 1): Float32Array {
  const r = mulberry32(seed); const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = r() * 2 - 1;
  return o;
}
export function brown(n: number, seed = 1): Float32Array {
  const r = mulberry32(seed); const o = new Float32Array(n); let last = 0;
  for (let i = 0; i < n; i++) { last = (last + 0.02 * (r() * 2 - 1)) / 1.02; o[i] = last * 3.5; }
  return o;
}

// RBJ biquad
export type FilterType = 'lowpass' | 'highpass' | 'bandpass' | 'peak' | 'highshelf' | 'lowshelf';
export class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0; x1 = 0; x2 = 0; y1 = 0; y2 = 0;
  constructor(public type: FilterType, f: number, q = 0.707, gainDb = 0, sr = SR) { this.set(f, q, gainDb, sr); }
  set(f: number, q = 0.707, gainDb = 0, sr = SR) {
    const w = 2 * Math.PI * Math.min(f, sr * 0.49) / sr, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q), A = Math.pow(10, gainDb / 40);
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    switch (this.type) {
      case 'lowpass': b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
      case 'highpass': b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
      case 'bandpass': b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
      case 'peak': b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; break;
      case 'highshelf': { const s = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) + (A - 1) * cs + s); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - s); a0 = (A + 1) - (A - 1) * cs + s; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - s; break; }
      case 'lowshelf': { const s = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) - (A - 1) * cs + s); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - s); a0 = (A + 1) + (A - 1) * cs + s; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - s; break; }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  tick(x: number) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y;
  }
  run(buf: Float32Array) { for (let i = 0; i < buf.length; i++) buf[i] = this.tick(buf[i]); return buf; }
}

export const filt = (buf: Float32Array, type: FilterType, f: number, q = 0.707) => new Biquad(type, f, q).run(buf);

/** time-varying filter: freq(t) evaluated every 64 samples */
export function sweep(buf: Float32Array, type: FilterType, freq: (u: number) => number, q = 0.9) {
  const b = new Biquad(type, freq(0), q);
  for (let i = 0; i < buf.length; i++) { if ((i & 63) === 0) b.set(freq(i / buf.length), q); buf[i] = b.tick(buf[i]); }
  return buf;
}

export function env(n: number, a: number, d: number, s = 0, r = 0, sustainLen?: number): Float32Array {
  const o = new Float32Array(n); const A = a * SR, D = d * SR, R = r * SR; const S = sustainLen !== undefined ? sustainLen * SR : n - A - D - R;
  for (let i = 0; i < n; i++) {
    let v: number;
    if (i < A) v = i / A;
    else if (i < A + D) v = 1 - (1 - s) * ((i - A) / D);
    else if (i < A + D + S) v = s;
    else v = s * Math.max(0, 1 - (i - A - D - S) / Math.max(1, R));
    o[i] = v;
  }
  return o;
}
export function expDecay(n: number, tau: number, attack = 0.002) {
  const o = new Float32Array(n); const A = attack * SR;
  for (let i = 0; i < n; i++) o[i] = (i < A ? i / A : 1) * Math.exp(-(i / SR) / tau);
  return o;
}
export function mul(a: Float32Array, b: Float32Array) { for (let i = 0; i < a.length; i++) a[i] *= b[i] ?? 0; return a; }
export function scale(a: Float32Array, g: number) { for (let i = 0; i < a.length; i++) a[i] *= g; return a; }
export function addInto(dst: Float32Array, src: Float32Array, off = 0, g = 1) { for (let i = 0; i < src.length; i++) { const j = i + off; if (j >= 0 && j < dst.length) dst[j] += src[i] * g; } return dst; }

export type Wave = 'sine' | 'tri' | 'saw' | 'square';
export function osc(n: number, freq: number | ((t: number) => number), wave: Wave = 'sine', phase0 = 0): Float32Array {
  const o = new Float32Array(n); let ph = phase0;
  const f = typeof freq === 'number' ? () => freq : freq;
  for (let i = 0; i < n; i++) {
    ph += f(i / SR) / SR; ph -= Math.floor(ph);
    switch (wave) {
      case 'sine': o[i] = Math.sin(2 * Math.PI * ph); break;
      case 'tri': o[i] = 1 - 4 * Math.abs(ph - 0.5); break;
      case 'saw': o[i] = 2 * ph - 1; break;
      case 'square': o[i] = ph < 0.5 ? 1 : -1; break;
    }
  }
  return o;
}

/** Karplus–Strong plucked string */
export function pluck(freq: number, dur: number, seed = 1, bright = 0.5): Float32Array {
  const n = Math.ceil(dur * SR); const o = new Float32Array(n);
  const p = Math.max(2, Math.round(SR / freq)); const r = mulberry32(seed);
  const buf = new Float32Array(p); for (let i = 0; i < p; i++) buf[i] = r() * 2 - 1;
  let idx = 0; const damp = 0.996 - (1 - bright) * 0.006;
  for (let i = 0; i < n; i++) { const a = buf[idx], b = buf[(idx + 1) % p]; const v = (a + b) * 0.5 * damp; buf[idx] = v; o[i] = a; idx = (idx + 1) % p; }
  return o;
}

/** additive bell/marimba/piano-ish tone */
export function tone(freq: number, dur: number, partials: [number, number, number][], attack = 0.003): Float32Array {
  // partials: [ratio, amp, decayTau]
  const n = Math.ceil(dur * SR); const o = new Float32Array(n);
  for (const [ratio, amp, tau] of partials) {
    const f = freq * ratio; if (f > SR / 2) continue;
    const w = 2 * Math.PI * f / SR;
    for (let i = 0; i < n; i++) o[i] += Math.sin(w * i) * amp * Math.exp(-(i / SR) / tau);
  }
  const A = attack * SR; for (let i = 0; i < Math.min(n, A); i++) o[i] *= i / A;
  const R = Math.min(n, 0.02 * SR); for (let i = 0; i < R; i++) o[n - 1 - i] *= i / R;
  return o;
}

/** Schroeder-style stereo reverb */
export function reverb(src: Stereo, mixAmt = 0.25, size = 1): Stereo {
  const out = new Stereo(src.length);
  const combs = [1557, 1617, 1491, 1422, 1277, 1356].map((d) => Math.round(d * size));
  const aps = [225, 556, 441].map((d) => Math.round(d * size));
  for (const ch of ['L', 'R'] as const) {
    const x = src[ch]; const y = out[ch]; const spread = ch === 'R' ? 23 : 0;
    const acc = new Float32Array(src.length);
    for (const d0 of combs) {
      const d = d0 + spread; const buf = new Float32Array(d); let idx = 0; let lp = 0;
      for (let i = 0; i < x.length; i++) { const v = buf[idx]; lp = v * 0.8 + lp * 0.2; buf[idx] = x[i] * 0.015 + lp * 0.84; acc[i] += v; idx = (idx + 1) % d; }
    }
    for (const d0 of aps) {
      const d = d0 + spread; const buf = new Float32Array(d); let idx = 0;
      for (let i = 0; i < acc.length; i++) { const b = buf[idx]; const v = -acc[i] + b; buf[idx] = acc[i] + b * 0.5; acc[i] = v; idx = (idx + 1) % d; }
    }
    for (let i = 0; i < x.length; i++) y[i] = x[i] * (1 - mixAmt) + acc[i] * mixAmt;
  }
  return out;
}

export function fadeEdges(s: Stereo, fin = 0.5, fout = 0.8) {
  const a = Math.min(s.length, fin * SR), b = Math.min(s.length, fout * SR);
  for (let i = 0; i < a; i++) { const g = i / a; s.L[i] *= g; s.R[i] *= g; }
  for (let i = 0; i < b; i++) { const g = i / b; s.L[s.length - 1 - i] *= g; s.R[s.length - 1 - i] *= g; }
  return s;
}

export function linearResample(src: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return src;
  const n = Math.floor(src.length * to / from); const o = new Float32Array(n); const r = from / to;
  for (let i = 0; i < n; i++) { const x = i * r; const j = Math.floor(x); const f = x - j; o[i] = (src[j] ?? 0) * (1 - f) + (src[j + 1] ?? 0) * f; }
  return o;
}

/** duration-preserving pitch shift (granular OLA). semitones in [-6, 6] */
export function pitchShift(src: Float32Array, semitones: number): Float32Array {
  if (!semitones) return src;
  const ratio = Math.pow(2, semitones / 12);
  const grain = Math.round(0.04 * SR), hop = grain >> 1;
  const out = new Float32Array(src.length);
  const win = new Float32Array(grain); for (let i = 0; i < grain; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / grain);
  for (let pos = 0; pos + grain < src.length; pos += hop) {
    for (let i = 0; i < grain; i++) {
      const x = pos + i * ratio; const j = Math.floor(x); const f = x - j;
      const v = (src[j] ?? 0) * (1 - f) + (src[j + 1] ?? 0) * f;
      out[pos + i] += v * win[i];
    }
  }
  return out;
}

/** 50 Hz amplitude envelope for lip-sync (0..1) */
export function amplitudeEnvelope(src: Float32Array, sr = SR, rate = 50): number[] {
  const step = Math.round(sr / rate); const out: number[] = [];
  let peak = 1e-6;
  for (let i = 0; i < src.length; i += step) {
    let s = 0; const end = Math.min(src.length, i + step);
    for (let j = i; j < end; j++) s += src[j] * src[j];
    const v = Math.sqrt(s / Math.max(1, end - i)); out.push(v); if (v > peak) peak = v;
  }
  return out.map((v) => Math.round(Math.min(1, Math.pow(v / peak, 0.7)) * 100) / 100);
}

// ------------------------------------------------------------- loudness ----
/** ITU-R BS.1770 integrated loudness (LUFS) */
export function integratedLoudness(s: Stereo): number {
  const kw = (x: Float32Array) => { const y = Float32Array.from(x); new Biquad('highshelf', 1681, 0.707, 4).run(y); new Biquad('highpass', 38, 0.5).run(y); return y; };
  const l = kw(s.L), r = kw(s.R);
  const block = Math.round(0.4 * SR), hop = Math.round(0.1 * SR);
  const powers: number[] = [];
  for (let i = 0; i + block <= s.length; i += hop) { let p = 0; for (let j = i; j < i + block; j++) p += l[j] * l[j] + r[j] * r[j]; powers.push(p / block); }
  const lufs = (p: number) => -0.691 + 10 * Math.log10(p + 1e-12);
  const abs = powers.filter((p) => lufs(p) > -70);
  if (!abs.length) return -70;
  const rel = lufs(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const gated = abs.filter((p) => lufs(p) > rel);
  return lufs(gated.reduce((a, b) => a + b, 0) / Math.max(1, gated.length));
}

export function normalizeLoudness(s: Stereo, target = -14, ceiling = 0.95) {
  const cur = integratedLoudness(s);
  const g = Math.pow(10, (target - cur) / 20);
  for (const ch of [s.L, s.R]) for (let i = 0; i < ch.length; i++) {
    let v = ch[i] * g;
    // soft knee limiter
    const a = Math.abs(v);
    if (a > ceiling * 0.8) { const k = ceiling * 0.8; v = Math.sign(v) * (k + (ceiling - k) * Math.tanh((a - k) / (ceiling - k))); }
    ch[i] = v;
  }
  return { before: cur, gain: g };
}
