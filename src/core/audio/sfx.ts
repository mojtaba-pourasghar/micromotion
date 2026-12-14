// Procedural sound effects library (all synthesized, no samples).
import { SR, Stereo, noise, brown, filt, sweep, env, expDecay, mul, scale, osc, tone, addInto, mtof, pluck } from './dsp';
import { mulberry32 } from '../util';

const N = (s: number) => Math.ceil(s * SR);
const mono = (buf: Float32Array, pan = 0) => { const s = new Stereo(buf.length); s.addMono(buf, 0, 1, pan); return s; };

const bell = (f: number, d = 1.2, bright = 1) => tone(f, d, [[1, 0.6, d * 0.45], [2.76, 0.25 * bright, d * 0.2], [5.4, 0.12 * bright, d * 0.1], [8.93, 0.05 * bright, d * 0.06]]);

export const SFX: Record<string, (seed: number) => Stereo> = {
  pop: () => { const n = N(0.14); const b = osc(n, (t) => 900 - t * 4000, 'sine'); return mono(scale(mul(b, expDecay(n, 0.03)), 0.7)); },
  blip: () => { const n = N(0.1); return mono(scale(mul(osc(n, 1500, 'sine'), expDecay(n, 0.025)), 0.5)); },
  ding: () => mono(scale(bell(mtof(88), 1.4), 0.6)),
  tick: () => { const n = N(0.05); const b = filt(noise(n, 3), 'bandpass', 3500, 4); return mono(scale(mul(b, expDecay(n, 0.008)), 1.6)); },
  tock: () => { const n = N(0.08); return mono(scale(mul(osc(n, 820, 'sine'), expDecay(n, 0.02)), 0.6)); },
  coin: () => {
    const s = new Stereo(N(1.1));
    s.addMono(scale(bell(mtof(96), 0.9), 0.5), 0, 1, -0.2);
    s.addMono(scale(bell(mtof(100), 0.9), 0.45), 0.08, 1, 0.2);
    s.addMono(scale(bell(mtof(103), 0.7), 0.3), 0.16, 1, 0);
    return s;
  },
  whoosh: (seed) => { const n = N(0.55); const b = sweep(noise(n, seed), 'bandpass', (u) => 300 + Math.sin(u * Math.PI) * 2600, 1.2); return mono(scale(mul(b, env(n, 0.25, 0.3)), 1.2)); },
  swoosh: (seed) => { const n = N(0.35); const b = sweep(noise(n, seed), 'bandpass', (u) => 600 + u * 5000, 1.5); return mono(scale(mul(b, env(n, 0.05, 0.3)), 1.1)); },
  boom: () => {
    const n = N(1.4); const s = osc(n, (t) => 70 * Math.exp(-t * 2) + 32, 'sine'); mul(s, expDecay(n, 0.45, 0.005));
    const nz = mul(filt(brown(n, 5), 'lowpass', 300), expDecay(n, 0.3)); addInto(s, nz, 0, 0.8);
    return mono(scale(s, 0.9));
  },
  hit: () => {
    const n = N(0.35); const s = mul(osc(n, (t) => 140 * Math.exp(-t * 18) + 50, 'sine'), expDecay(n, 0.12));
    addInto(s, mul(filt(noise(n, 8), 'bandpass', 1800, 0.8), expDecay(n, 0.04)), 0, 0.6);
    return mono(scale(s, 0.9));
  },
  sting: () => {
    const st = new Stereo(N(2.2));
    for (const [m, p] of [[45, -0.3], [52, 0.3], [57, -0.1], [60, 0.1], [64, 0]] as const) {
      const n = N(2.2); const b = filt(osc(n, mtof(m) * 1.003, 'saw'), 'lowpass', 2400); addInto(b, filt(osc(n, mtof(m) * 0.997, 'saw'), 'lowpass', 2200));
      st.addMono(scale(mul(b, expDecay(n, 0.6, 0.004)), 0.08), 0, 1, p);
    }
    st.addStereo(SFX.boom(1), 0, 0.6);
    return st;
  },
  paper: (seed) => {
    const n = N(0.45); const r = mulberry32(seed); const o = new Float32Array(n);
    for (let k = 0; k < 12; k++) { const at = Math.floor(r() * n * 0.8); const len = N(0.02 + r() * 0.04); const b = mul(filt(noise(len, seed + k), 'bandpass', 2000 + r() * 3000, 1.5), expDecay(len, 0.012)); addInto(o, b, at, 0.6 + r()); }
    return mono(scale(o, 0.8));
  },
  footsteps: (seed) => {
    const n = N(1.6); const o = new Float32Array(n);
    for (let k = 0; k < 4; k++) { const len = N(0.12); const b = mul(filt(noise(len, seed + k), 'lowpass', 700), expDecay(len, 0.03)); addInto(b, mul(osc(len, 90, 'sine'), expDecay(len, 0.04)), 0, 0.5); addInto(o, b, N(k * 0.4), 0.9); }
    return mono(o);
  },
  knock: (seed) => { const n = N(1); const o = new Float32Array(n); for (let k = 0; k < 3; k++) { const len = N(0.1); const b = mul(filt(noise(len, seed + k), 'bandpass', 400, 2), expDecay(len, 0.03)); addInto(o, b, N(k * 0.22), 2); } return mono(o); },
  shimmer: () => { const s = new Stereo(N(1.8)); [84, 88, 91, 96, 100, 103].forEach((m, i) => s.addMono(scale(bell(mtof(m), 1.1), 0.18), i * 0.09, 1, (i % 2 ? 0.4 : -0.4))); return s; },
  sparkle: () => { const s = new Stereo(N(1.2)); [96, 99, 103, 108].forEach((m, i) => s.addMono(scale(bell(mtof(m), 0.6), 0.15), i * 0.06, 1, i % 2 ? 0.5 : -0.5)); return s; },
  confetti: (seed) => { const s = new Stereo(N(1.6)); s.addStereo(SFX.pop(seed), 0, 1.2); s.addStereo(SFX.sparkle(seed), 0.1, 1); const n = N(1.2); s.addMono(scale(mul(filt(noise(n, seed), 'highpass', 4000), expDecay(n, 0.35)), 0.15), 0.05); return s; },
  count: () => { const s = new Stereo(N(1.4)); for (let i = 0; i < 12; i++) { const n = N(0.05); s.addMono(scale(mul(osc(n, 700 + i * 90, 'square'), expDecay(n, 0.012)), 0.12), i * 0.09); } s.addStereo(SFX.ding(1), 1.1, 0.7); return s; },
  boing: () => { const n = N(0.6); const b = osc(n, (t) => 180 + Math.sin(t * 40) * 80 * Math.exp(-t * 4) + t * 120, 'sine'); return mono(scale(mul(b, expDecay(n, 0.2)), 0.6)); },
  magic: () => { const s = SFX.shimmer(1); const n = N(1.8); s.addMono(scale(mul(sweep(noise(n, 9), 'bandpass', (u) => 1000 + u * 6000, 3), env(n, 0.4, 1.2)), 0.25), 0); return s; },
  thunder: (seed) => {
    const n = N(3.5); const b = filt(brown(n, seed), 'lowpass', 400); mul(b, expDecay(n, 0.9, 0.01));
    const crack = mul(filt(noise(N(0.4), seed + 1), 'highpass', 1500), expDecay(N(0.4), 0.06)); addInto(b, crack, 0, 0.5);
    return mono(scale(b, 1.4));
  },
  door: (seed) => { const n = N(1.2); const b = sweep(osc(n, (t) => 300 + Math.sin(t * 13) * 60, 'saw'), 'bandpass', (u) => 600 + u * 400, 4); mul(b, env(n, 0.1, 0.9)); const s = mono(scale(b, 0.25)); s.addStereo(SFX.knock(seed), 1.0, 0.5); return s; },
  gasp: (seed) => { const n = N(0.5); return mono(scale(mul(sweep(noise(n, seed), 'bandpass', (u) => 1200 + u * 1500, 2), env(n, 0.15, 0.3)), 0.6)); },
  strum: (seed) => { const s = new Stereo(N(2)); [52, 57, 62, 66, 69].forEach((m, i) => s.addMono(scale(pluck(mtof(m), 1.8, seed + i, 0.7), 0.25), i * 0.025)); return s; },
  laugh: (seed) => { const s = new Stereo(N(1.2)); for (let i = 0; i < 5; i++) { const n = N(0.12); s.addMono(scale(mul(filt(osc(n, 320 - i * 12, 'saw'), 'bandpass', 900, 2), env(n, 0.02, 0.1)), 0.4), i * 0.16); } void seed; return s; },
};

export const SFX_NAMES = Object.keys(SFX);
export const SFX_FA: Record<string, string> = {
  'سکه': 'coin', 'زنگ': 'ding', 'پاپ': 'pop', 'تیک': 'tick', 'تق': 'tock', 'ووش': 'whoosh', 'انفجار': 'boom', 'ضربه': 'hit', 'کاغذ': 'paper',
  'قدم': 'footsteps', 'در': 'door', 'در زدن': 'knock', 'جادو': 'magic', 'درخشش': 'sparkle', 'رعد': 'thunder', 'کانفتی': 'confetti', 'فنر': 'boing', 'خنده': 'laugh', 'گیتار': 'strum', 'نفس': 'gasp',
};

export function renderSfx(name: string, seed = 1): Stereo {
  const key = SFX[name] ? name : SFX_FA[name] ?? 'pop';
  return SFX[key](seed);
}
