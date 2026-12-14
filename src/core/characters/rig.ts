// Pose & expression definitions shared by every character style.
import type { Expression, Pose } from '../types';
import { lerp } from '../util';

/** limb = [upper, lower] absolute angles (radians) measured from straight down; positive = outward */
export type Limb = [number, number];
export interface PoseDef { la: Limb; ra: Limb; ll: Limb; rl: Limb; lean: number; head: number; shoulders: number; squat: number }

const base: PoseDef = { la: [0.12, 0.08], ra: [0.12, 0.08], ll: [0.05, 0.02], rl: [0.05, 0.02], lean: 0, head: 0, shoulders: 0, squat: 0 };

export const POSES: Record<Pose, PoseDef> = {
  idle: base,
  talk: { ...base, la: [0.22, 0.75], ra: [0.38, 1.35] },
  wave: { ...base, ra: [2.45, 3.0], head: 0.06 },
  point: { ...base, ra: [1.42, 1.52], lean: 0.03 },
  cross: { ...base, la: [0.32, -1.62], ra: [0.3, -1.55], head: -0.05 },
  think: { ...base, ra: [0.28, -2.75], la: [0.34, -1.45], head: 0.12 },
  cheer: { ...base, la: [2.6, 2.95], ra: [2.6, 2.95], squat: -0.02 },
  shrug: { ...base, la: [0.55, 1.95], ra: [0.55, 1.95], shoulders: 0.05, head: 0.1 },
  hold: { ...base, la: [0.3, -1.25], ra: [0.3, -1.25] },
  walk: base,
  run: { ...base, lean: 0.12 },
  scared: { ...base, la: [0.55, -2.45], ra: [0.55, -2.45], shoulders: 0.06, squat: 0.04 },
  sad: { ...base, la: [0.04, 0.0], ra: [0.04, 0.0], lean: 0.06, head: 0.22, shoulders: -0.04 },
  handsHips: { ...base, la: [0.75, -0.85], ra: [0.75, -0.85] },
  facepalm: { ...base, ra: [0.3, -2.95], head: 0.18, lean: 0.04 },
};

export function blendPose(a: PoseDef, b: PoseDef, t: number): PoseDef {
  const L = (x: Limb, y: Limb): Limb => [lerp(x[0], y[0], t), lerp(x[1], y[1], t)];
  return {
    la: L(a.la, b.la), ra: L(a.ra, b.ra), ll: L(a.ll, b.ll), rl: L(a.rl, b.rl),
    lean: lerp(a.lean, b.lean, t), head: lerp(a.head, b.head, t), shoulders: lerp(a.shoulders, b.shoulders, t), squat: lerp(a.squat, b.squat, t),
  };
}

/** procedural secondary motion: breathing, talk gestures, walk cycle */
export function animatePose(p: PoseDef, pose: Pose, time: number, talking: number, seed: number): PoseDef {
  const q: PoseDef = { ...p, la: [...p.la] as Limb, ra: [...p.ra] as Limb, ll: [...p.ll] as Limb, rl: [...p.rl] as Limb };
  const ph = (seed % 100) / 13;
  const breathe = Math.sin(time * 2.1 + ph);
  q.la[1] += breathe * 0.03; q.ra[1] -= breathe * 0.03;
  if (pose === 'wave') q.ra[1] += Math.sin(time * 9) * 0.38;
  if (pose === 'walk' || pose === 'run') {
    const sp = pose === 'run' ? 11 : 7.5, amp = pose === 'run' ? 0.75 : 0.42;
    const s = Math.sin(time * sp + ph);
    q.ll = [-s * amp, -s * amp + Math.max(0, s) * 0.9];
    q.rl = [s * amp, s * amp + Math.max(0, -s) * 0.9];
    q.la = [s * amp * 0.9 + 0.1, s * amp * 0.9 + 0.35];
    q.ra = [-s * amp * 0.9 + 0.1, -s * amp * 0.9 + 0.35];
    // note: legs use signed swing (negative = forward for left); renderer mirrors
  }
  if (talking > 0 && (pose === 'talk' || pose === 'idle' || pose === 'shrug')) {
    const g = Math.sin(time * 3.3 + ph) * 0.22 * talking;
    q.ra[0] += g; q.ra[1] += g * 1.6;
    q.la[1] += Math.sin(time * 2.6 + ph + 1) * 0.15 * talking;
    q.head += Math.sin(time * 2.2 + ph) * 0.03 * talking;
  }
  return q;
}

export interface ExprDef {
  brow: number;        // inner brow raise (+ = worried/sad, - = angry)
  browY: number;       // brow height offset (+ = raised)
  eyeOpen: number;     // 0..1.3
  pupil: number;       // pupil scale
  lookX: number; lookY: number;
  mouth: 'smile' | 'grin' | 'frown' | 'o' | 'flat' | 'smirk' | 'wavy' | 'open';
  mouthW: number;      // relative width
  blush: number;
  extra?: 'sweat' | 'tear' | 'anger' | 'question' | 'sparkle' | 'zzz';
}

export const EXPRESSIONS: Record<Expression, ExprDef> = {
  neutral: { brow: 0, browY: 0, eyeOpen: 1, pupil: 1, lookX: 0, lookY: 0, mouth: 'smile', mouthW: 0.7, blush: 0.25 },
  happy: { brow: 0.1, browY: 0.12, eyeOpen: 0.95, pupil: 1.05, lookX: 0, lookY: 0, mouth: 'grin', mouthW: 1, blush: 0.6 },
  laugh: { brow: 0.15, browY: 0.15, eyeOpen: 0.15, pupil: 1, lookX: 0, lookY: 0, mouth: 'open', mouthW: 1.1, blush: 0.8 },
  sad: { brow: 0.55, browY: 0.02, eyeOpen: 0.75, pupil: 1.1, lookX: 0, lookY: 0.25, mouth: 'frown', mouthW: 0.7, blush: 0.2, extra: 'tear' },
  angry: { brow: -0.6, browY: -0.1, eyeOpen: 0.8, pupil: 0.85, lookX: 0, lookY: 0, mouth: 'frown', mouthW: 0.9, blush: 0.4, extra: 'anger' },
  surprised: { brow: 0.25, browY: 0.35, eyeOpen: 1.3, pupil: 0.8, lookX: 0, lookY: 0, mouth: 'o', mouthW: 0.55, blush: 0.2 },
  scared: { brow: 0.6, browY: 0.3, eyeOpen: 1.25, pupil: 0.65, lookX: 0.15, lookY: 0, mouth: 'wavy', mouthW: 0.8, blush: 0, extra: 'sweat' },
  thinking: { brow: 0.2, browY: 0.08, eyeOpen: 0.85, pupil: 1, lookX: 0.35, lookY: -0.35, mouth: 'smirk', mouthW: 0.55, blush: 0.2, extra: 'question' },
  suspicious: { brow: -0.3, browY: -0.05, eyeOpen: 0.55, pupil: 1, lookX: 0.4, lookY: 0, mouth: 'smirk', mouthW: 0.6, blush: 0.1 },
  shy: { brow: 0.35, browY: 0.05, eyeOpen: 0.8, pupil: 1.1, lookX: -0.3, lookY: 0.35, mouth: 'smile', mouthW: 0.45, blush: 1 },
  worried: { brow: 0.5, browY: 0.12, eyeOpen: 1, pupil: 0.95, lookX: 0.15, lookY: 0, mouth: 'wavy', mouthW: 0.65, blush: 0.2, extra: 'sweat' },
  determined: { brow: -0.35, browY: -0.02, eyeOpen: 0.9, pupil: 1, lookX: 0, lookY: 0, mouth: 'smirk', mouthW: 0.75, blush: 0.3, extra: 'sparkle' },
  sleepy: { brow: 0.1, browY: -0.05, eyeOpen: 0.3, pupil: 1, lookX: 0, lookY: 0.2, mouth: 'flat', mouthW: 0.5, blush: 0.2, extra: 'zzz' },
};

/** deterministic blink amount 0..1 */
export function blinkAt(time: number, seed: number): number {
  const period = 3.2 + (seed % 7) * 0.31;
  const ph = (seed % 97) / 97 * period;
  const local = (time + ph) % period;
  if (local < 0.13) return Math.sin((local / 0.13) * Math.PI);
  // occasional double blink
  if ((seed % 3 === 0) && local > 0.2 && local < 0.33) return Math.sin(((local - 0.2) / 0.13) * Math.PI);
  return 0;
}
