// Procedural ambience beds (rain, storm, wind, night, room, cafe, ocean, forest, city, fire, desert).
import type { AmbienceKind } from '../types';
import { SR, Stereo, noise, brown, filt, sweep, expDecay, mul, scale, osc, addInto, tone } from './dsp';
import { mulberry32, noise1 } from '../util';
import { SFX } from './sfx';

const N = (s: number) => Math.ceil(s * SR);

function lfoGain(buf: Float32Array, seed: number, rate: number, depth: number) {
  for (let i = 0; i < buf.length; i++) buf[i] *= (1 - depth) + depth * noise1(seed, (i / SR) * rate);
  return buf;
}

export function renderAmbience(kind: AmbienceKind, dur: number, seed: number, lightning: number[] = [], startT = 0): Stereo {
  const n = N(dur); const s = new Stereo(n); const r = mulberry32(seed);
  const stereoNoise = (f: (b: Float32Array, k: number) => Float32Array, g: number) => {
    s.addMono(scale(f(noise(n, seed), 0), g), 0, 1, -0.6); s.addMono(scale(f(noise(n, seed + 99), 1), g), 0, 1, 0.6);
  };
  switch (kind) {
    case 'rain': case 'storm': {
      stereoNoise((b) => filt(filt(b, 'highpass', 400), 'lowpass', kind === 'storm' ? 7000 : 5000), kind === 'storm' ? 0.22 : 0.15);
      // droplets
      const drops = Math.floor(dur * (kind === 'storm' ? 40 : 18));
      for (let i = 0; i < drops; i++) { const len = N(0.015); const d = mul(filt(noise(len, seed + i), 'bandpass', 2500 + r() * 4000, 3), expDecay(len, 0.004)); s.addMono(scale(d, 0.25 + r() * 0.3), r() * dur, 1, r() * 2 - 1); }
      if (kind === 'storm') {
        const rumble = filt(brown(n, seed + 7), 'lowpass', 160); lfoGain(rumble, seed, 0.2, 0.5); s.addMono(scale(rumble, 0.6), 0);
        for (const lt of lightning) s.addStereo(SFX.thunder(Math.floor(lt * 10)), lt - startT + 0.25 + r() * 0.5, 0.9);
      }
      break;
    }
    case 'wind': case 'desert': {
      for (const [pan, sd] of [[-0.5, 0], [0.5, 1]] as const) {
        const b = sweep(noise(n, seed + sd), 'bandpass', (u) => 300 + 500 * noise1(seed + sd, u * dur * 0.25), 1.4);
        s.addMono(scale(b, kind === 'desert' ? 0.22 : 0.3), 0, 1, pan);
      }
      if (kind === 'desert') for (let i = 0; i < dur / 6; i++) s.addStereo(SFX.whoosh(seed + i), r() * dur, 0.08);
      break;
    }
    case 'night': {
      s.addMono(scale(filt(brown(n, seed), 'lowpass', 500), 0.25), 0);
      // crickets: AM-modulated 4.5kHz chirps
      for (let c = 0; c < 3; c++) {
        const f = 4200 + c * 380; const rate = 14 + c * 3; const per = 0.9 + c * 0.37;
        const b = osc(n, f, 'sine');
        for (let i = 0; i < n; i++) { const t = i / SR; const ph = (t + c * 0.3) % per; const on = ph < 0.25 ? 1 : 0; b[i] *= on * (0.5 + 0.5 * Math.sin(2 * Math.PI * rate * t)) * 0.025; }
        s.addMono(b, 0, 1, c === 0 ? -0.7 : c === 1 ? 0.7 : 0);
      }
      break;
    }
    case 'room': s.addMono(scale(filt(brown(n, seed), 'lowpass', 300), 0.18), 0); s.addMono(scale(filt(noise(n, seed + 1), 'bandpass', 120, 6), 0.02), 0); break;
    case 'cafe': {
      for (const [pan, sd] of [[-0.6, 0], [0.6, 1]] as const) { const b = filt(filt(noise(n, seed + sd), 'bandpass', 500, 0.8), 'lowpass', 1500); lfoGain(b, seed + sd, 3, 0.6); s.addMono(scale(b, 0.2), 0, 1, pan); }
      for (let i = 0; i < dur / 2.5; i++) { const f = 2500 + r() * 2000; s.addMono(scale(tone(f, 0.4, [[1, 0.5, 0.08], [2.3, 0.2, 0.05]]), 0.08), r() * dur, 1, r() * 2 - 1); }
      break;
    }
    case 'ocean': {
      for (const [pan, sd] of [[-0.5, 0], [0.5, 1]] as const) {
        const b = filt(noise(n, seed + sd), 'lowpass', 900);
        for (let i = 0; i < n; i++) { const t = i / SR; const w = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * t / (6 + sd) + sd), 2); b[i] *= 0.15 + 0.85 * w; }
        s.addMono(scale(b, 0.35), 0, 1, pan);
      }
      break;
    }
    case 'forest': {
      s.addMono(scale(sweep(noise(n, seed), 'bandpass', (u) => 800 + 400 * noise1(seed, u * dur * 0.3), 0.8), 0.08), 0);
      for (let i = 0; i < dur / 1.8; i++) {
        const base = 2200 + r() * 2200; const len = N(0.12 + r() * 0.15); const notes = 2 + Math.floor(r() * 3); const at = r() * dur;
        for (let k = 0; k < notes; k++) { const b = mul(osc(len, (t) => base + Math.sin(t * 60) * 300 + k * 120, 'sine'), expDecay(len, 0.05)); s.addMono(scale(b, 0.07), at + k * 0.13, 1, r() * 1.6 - 0.8); }
      }
      break;
    }
    case 'city': {
      s.addMono(scale(filt(brown(n, seed), 'lowpass', 250), 0.4), 0);
      stereoNoise((b) => filt(b, 'bandpass', 900, 0.5), 0.03);
      for (let i = 0; i < dur / 9; i++) { const len = N(0.5); const b = mul(osc(len, 420, 'square'), expDecay(len, 0.2)); filt(b, 'lowpass', 1500); s.addMono(scale(b, 0.03), r() * dur, 1, r() * 2 - 1); }
      break;
    }
    case 'fire': {
      s.addMono(scale(filt(brown(n, seed), 'lowpass', 400), 0.3), 0);
      for (let i = 0; i < dur * 12; i++) { const len = N(0.01); const b = mul(filt(noise(len, seed + i), 'highpass', 2000), expDecay(len, 0.003)); s.addMono(scale(b, 0.3 + r() * 0.4), r() * dur, 1, r() * 1.4 - 0.7); }
      break;
    }
    default: break;
  }
  void addInto;
  return s;
}
