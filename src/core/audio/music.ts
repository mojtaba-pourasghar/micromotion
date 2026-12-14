// Procedural score: mood → tempo, mode, progression, arrangement. A seeded
// motif generator writes melodies so every episode gets its own theme while
// staying consistent per project seed.
import type { MusicMood } from '../types';
import { SR, Stereo, noise, filt, expDecay, mul, scale, osc, tone, pluck, mtof, reverb, fadeEdges, env } from './dsp';
import { mulberry32 } from '../util';

interface Style {
  bpm: number; root: number; mode: number[]; prog: number[]; // scale degrees (0-based) per bar
  lead: 'bell' | 'pluck' | 'marimba' | 'piano' | 'whistle' | 'none';
  pad: boolean; bass: 'pulse' | 'walk' | 'long' | 'none'; drums: 'none' | 'soft' | 'pop' | 'western' | 'toms';
  arp: boolean; reverb: number; density: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], MIXO = [0, 2, 4, 5, 7, 9, 10];

const STYLES: Record<Exclude<MusicMood, 'none'>, Style> = {
  mystery: { bpm: 84, root: 57, mode: MINOR, prog: [0, 5, 2, 6], lead: 'bell', pad: true, bass: 'pulse', drums: 'none', arp: true, reverb: 0.35, density: 0.45 },
  adventure: { bpm: 112, root: 55, mode: MIXO, prog: [0, 6, 3, 0], lead: 'pluck', pad: true, bass: 'walk', drums: 'pop', arp: false, reverb: 0.2, density: 0.6 },
  western: { bpm: 104, root: 52, mode: DORIAN, prog: [0, 3, 6, 4], lead: 'whistle', pad: false, bass: 'walk', drums: 'western', arp: true, reverb: 0.3, density: 0.5 },
  happy: { bpm: 118, root: 60, mode: MAJOR, prog: [0, 4, 5, 3], lead: 'marimba', pad: false, bass: 'pulse', drums: 'pop', arp: false, reverb: 0.15, density: 0.65 },
  upbeat: { bpm: 124, root: 57, mode: MAJOR, prog: [5, 3, 0, 4], lead: 'pluck', pad: true, bass: 'pulse', drums: 'pop', arp: true, reverb: 0.15, density: 0.55 },
  sad: { bpm: 70, root: 57, mode: MINOR, prog: [0, 5, 3, 4], lead: 'piano', pad: true, bass: 'long', drums: 'none', arp: true, reverb: 0.45, density: 0.35 },
  tense: { bpm: 100, root: 50, mode: MINOR, prog: [0, 0, 5, 6], lead: 'none', pad: true, bass: 'pulse', drums: 'toms', arp: true, reverb: 0.25, density: 0.4 },
  calm: { bpm: 76, root: 60, mode: MAJOR, prog: [0, 3, 5, 4], lead: 'bell', pad: true, bass: 'long', drums: 'none', arp: false, reverb: 0.4, density: 0.3 },
  epic: { bpm: 92, root: 50, mode: MINOR, prog: [0, 5, 2, 6], lead: 'piano', pad: true, bass: 'long', drums: 'toms', arp: true, reverb: 0.4, density: 0.45 },
};

function chord(st: Style, degree: number, octave = 0): number[] {
  const m = st.mode; const at = (d: number) => st.root + 12 * octave + m[d % 7] + 12 * Math.floor(d / 7);
  return [at(degree), at(degree + 2), at(degree + 4)];
}

function instrument(kind: Style['lead'], midi: number, dur: number, seed: number): Float32Array {
  const f = mtof(midi);
  switch (kind) {
    case 'bell': return scale(tone(f, Math.max(0.8, dur * 2), [[1, 0.5, 0.9], [2, 0.18, 0.4], [3.01, 0.08, 0.25], [4.2, 0.04, 0.15]]), 0.55);
    case 'marimba': return scale(tone(f, 0.6, [[1, 0.6, 0.18], [4, 0.2, 0.05], [10, 0.05, 0.02]]), 0.7);
    case 'piano': return scale(tone(f, Math.max(1.2, dur * 1.6), [[1, 0.5, 1.1], [2, 0.25, 0.6], [3, 0.12, 0.35], [4, 0.06, 0.2], [5, 0.03, 0.15]], 0.004), 0.55);
    case 'pluck': return scale(filt(pluck(f, Math.max(0.6, dur * 1.3), seed, 0.6), 'lowpass', 4000), 0.55);
    case 'whistle': {
      const n = Math.ceil(dur * SR * 0.95); const b = osc(n, (t) => f * (1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t * 3)), 'sine');
      mul(b, env(n, 0.04, 0.1, 0.8, 0.12)); const nz = filt(noise(n, seed), 'bandpass', f * 2, 6); for (let i = 0; i < n; i++) b[i] += nz[i] * 0.03;
      return scale(b, 0.32);
    }
    default: return new Float32Array(1);
  }
}

/** seeded motif: 8 eighth-note slots per bar, scale-degree steps */
function motif(seed: number, density: number) {
  const r = mulberry32(seed);
  const slots: (number | null)[] = [];
  let deg = 2 + Math.floor(r() * 3);
  for (let i = 0; i < 8; i++) {
    if (r() > density && i % 2 === 1) { slots.push(null); continue; }
    if (i % 2 === 1 && r() < 0.3) { slots.push(null); continue; }
    deg += Math.round((r() - 0.5) * 3);
    deg = Math.max(0, Math.min(9, deg));
    slots.push(deg);
  }
  return slots;
}

export function renderMusic(mood: MusicMood, dur: number, seed: number): Stereo {
  const out = Stereo.seconds(dur);
  if (mood === 'none') return out;
  const st = STYLES[mood] ?? STYLES.calm;
  const beat = 60 / st.bpm, bar = beat * 4;
  const bars = Math.ceil(dur / bar) + 1;
  const A = motif(seed, st.density), B = motif(seed + 1, st.density);
  const r = mulberry32(seed + 7);
  const dry = Stereo.seconds(dur + 2);
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar; if (t0 > dur) break;
    const deg = st.prog[b % st.prog.length];
    const ch = chord(st, deg, 0);
    const section = Math.floor(b / 4) % 2; // A A B A form-ish
    // pad
    if (st.pad) {
      const n = Math.ceil(bar * SR * 1.05);
      for (const [i, m] of ch.entries()) {
        const v = filt(osc(n, mtof(m) * (1 + (i - 1) * 0.002), 'saw'), 'lowpass', 900 + (section ? 300 : 0));
        const v2 = filt(osc(n, mtof(m + 12) * 0.997, 'tri'), 'lowpass', 1400);
        for (let k = 0; k < n; k++) v[k] = v[k] * 0.5 + v2[k] * 0.3;
        mul(v, env(n, 0.35, 0.2, 0.85, 0.4, bar * 1.05 - 0.95));
        dry.addMono(scale(v, 0.035), t0, 1, i === 0 ? -0.4 : i === 2 ? 0.4 : 0);
      }
    }
    // bass
    if (st.bass !== 'none') {
      const root = ch[0] - 24;
      const notes = st.bass === 'long' ? [[0, 4]] : st.bass === 'pulse' ? [[0, 1], [1, 1], [2, 1], [3, 1]] : [[0, 1], [1, 1], [2, 1], [3, 1]];
      notes.forEach(([at, len], i) => {
        const m = st.bass === 'walk' ? root + [0, 7, 12, 7][i] : root;
        const n = Math.ceil(len * beat * SR * 0.9);
        const v = osc(n, mtof(m), 'tri'); const v2 = osc(n, mtof(m), 'sine'); for (let k = 0; k < n; k++) v[k] = v[k] * 0.4 + v2[k] * 0.6;
        mul(v, st.bass === 'long' ? env(n, 0.05, 0.4, 0.7, 0.3) : expDecay(n, 0.22));
        dry.addMono(scale(v, 0.22), t0 + at * beat, 1, 0);
      });
    }
    // arpeggio
    if (st.arp) {
      for (let i = 0; i < 8; i++) {
        const m = ch[[0, 1, 2, 1, 0, 2, 1, 2][i]] + 12;
        const v = scale(tone(mtof(m), 0.5, [[1, 0.4, 0.2], [2, 0.1, 0.1]]), 0.12);
        dry.addMono(v, t0 + i * beat / 2, 1, i % 2 ? 0.35 : -0.35);
      }
    }
    // lead melody (enters after 2 bars, rests every 4th bar)
    if (st.lead !== 'none' && b >= 2 && b % 4 !== 3) {
      const mot = section ? B : A;
      mot.forEach((d, i) => {
        if (d === null) return;
        const m = st.root + 12 + st.mode[(d + deg) % 7] + 12 * Math.floor((d + deg) / 7);
        dry.addMono(instrument(st.lead, m, beat / 2, seed + b * 8 + i), t0 + i * beat / 2 + (r() - 0.5) * 0.008, 1, 0.1);
      });
    }
    // drums
    if (st.drums !== 'none') {
      for (let q = 0; q < 8; q++) {
        const t = t0 + q * beat / 2;
        if (st.drums === 'pop' || st.drums === 'western') {
          if (q % 4 === 0) { const n = Math.ceil(0.25 * SR); dry.addMono(scale(mul(osc(n, (x) => 110 * Math.exp(-x * 30) + 45, 'sine'), expDecay(n, 0.12)), 0.5), t); }
          if (q % 4 === 2) { const n = Math.ceil(0.2 * SR); dry.addMono(scale(mul(filt(noise(n, b * 8 + q), 'bandpass', st.drums === 'western' ? 2500 : 1800, 0.7), expDecay(n, 0.06)), 0.25), t, 1, 0.1); }
          const n = Math.ceil(0.06 * SR); dry.addMono(scale(mul(filt(noise(n, b * 16 + q), 'highpass', 7000), expDecay(n, 0.015)), st.drums === 'western' ? 0.12 : 0.09), t, 1, -0.25);
        }
        if (st.drums === 'toms' && (q === 0 || q === 3 || q === 6)) { const n = Math.ceil(0.5 * SR); dry.addMono(scale(mul(osc(n, (x) => 90 * Math.exp(-x * 6) + 55, 'sine'), expDecay(n, 0.25)), 0.45), t); }
      }
    }
  }
  const wet = reverb(dry, st.reverb, 1.1);
  out.addStereo(wet, 0, 1);
  return fadeEdges(out, 1.2, 1.8);
}
