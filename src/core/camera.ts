// Virtual camera. Shots are described in story terms (who, how close, which
// move) and resolved per output aspect ratio, so the same timeline frames
// correctly for 16:9 YouTube and 9:16 Reels/Shorts.
import type { TLShot, TransitionKind } from './types';
import { clamp, ease, lerp, noise1 } from './util';
import { GROUND_Y, EXT } from './scenes/backgrounds';

export interface View { cx: number; cy: number; h: number; rot: number } // world rect centre, height
export interface Subject { id: string; x: number; H: number; headY: number; headR: number }

const TRANS_DUR: Record<TransitionKind, number> = { cut: 0, fade: 0.5, dip: 0.6, whip: 0.35, zoom: 0.4, iris: 0.7, stripes: 0.7, blur: 0.6 };
export const transitionDuration = (k: TransitionKind) => TRANS_DUR[k];

export function frameShot(shot: TLShot, subjects: Subject[], all: Subject[], aspect: number): View {
  const targets = subjects.length ? subjects : all;
  const portrait = aspect < 1;
  if (!targets.length) return { cx: 960, cy: 540, h: portrait ? 1500 : 1080, rot: 0 };
  const xs = targets.map((s) => s.x);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const maxH = Math.max(...targets.map((s) => s.H));
  const main = targets[0];
  let h: number, cx: number, cy: number;
  switch (shot.shot) {
    case 'wide': case 'two': {
      const margin = shot.shot === 'two' ? maxH * 0.45 : maxH * 0.65;
      const needW = maxX - minX + margin * 2;
      h = Math.max(shot.shot === 'two' ? maxH * 1.5 : maxH * 1.85, needW / aspect);
      h = Math.min(h, portrait ? 2700 : 1250);
      if (!portrait) h = Math.max(h, shot.shot === 'two' ? 820 : 1000);
      cx = (minX + maxX) / 2;
      // ground sits at ~80% (landscape) / 70% (portrait) of the frame
      cy = GROUND_Y - h * (portrait ? 0.2 : 0.3) + h * 0 ;
      cy = GROUND_Y + h * (portrait ? 0.2 : 0.17) - h / 2;
      break;
    }
    case 'medium': {
      h = maxH * (portrait ? 1.25 : 1.2);
      cx = (minX + maxX) / 2 + (portrait ? 0 : (main.x < 960 ? 1 : -1) * h * aspect * 0.12);
      const top = main.headY - main.headR * 1.9;
      cy = top + h / 2;
      break;
    }
    case 'closeup': {
      h = Math.max(main.headR * (portrait ? 6.2 : 4.6), maxH * 0.42);
      cx = main.x + (portrait ? 0 : (main.x < 960 ? 1 : -1) * h * aspect * 0.14);
      cy = main.headY + h * (portrait ? 0.16 : 0.12);
      break;
    }
    case 'xcu': {
      h = main.headR * 2.6; cx = main.x; cy = main.headY + main.headR * 0.1; break;
    }
    case 'ots': {
      h = maxH * (portrait ? 1.05 : 0.95);
      cx = main.x + (shot.listener ? (all.find((a) => a.id === shot.listener)?.x ?? main.x) - main.x : 0) * (portrait ? 0.25 : 0.32);
      cy = main.headY + h * 0.18;
      break;
    }
    case 'insert': {
      h = maxH * 0.42; cx = main.x + maxH * 0.08; cy = GROUND_Y - main.H * 0.48; break;
    }
    case 'low': {
      h = maxH * 0.85; cx = main.x; cy = GROUND_Y - h * 0.32; break;
    }
    default: h = 1080; cx = 960; cy = 540;
  }
  // keep inside the painted world
  const w = h * aspect;
  cx = clamp(cx, EXT.x + w / 2, EXT.x + EXT.w - w / 2);
  cy = clamp(cy, EXT.y + h / 2, EXT.y + EXT.h - h / 2);
  return { cx, cy, h, rot: 0 };
}

/** apply the shot's internal move over its local progress */
export function applyMove(v: View, shot: TLShot, t: number, aspect: number): View {
  const dur = Math.max(0.01, shot.end - shot.start);
  const u = clamp((t - shot.start) / dur);
  const lt = t - shot.start;
  const out = { ...v };
  switch (shot.move) {
    case 'push': out.h = v.h / lerp(1, 1.12, ease.inOutSine(u)); break;
    case 'pull': out.h = v.h * lerp(1, 1.12, ease.inOutSine(u)) / 1.12 * 1.0; out.h = v.h / lerp(1.12, 1, ease.inOutSine(u)); break;
    case 'panL': out.cx = v.cx + lerp(0.08, -0.08, ease.inOutSine(u)) * v.h * aspect; break;
    case 'panR': out.cx = v.cx + lerp(-0.08, 0.08, ease.inOutSine(u)) * v.h * aspect; break;
    case 'drift': out.cx = v.cx + Math.sin(lt * 0.35) * v.h * 0.012; out.h = v.h / (1 + u * 0.04); break;
    case 'shake': {
      const k = Math.max(0.25, 1 - lt / 1.2);
      out.cx = v.cx + (noise1(11, lt * 14) - 0.5) * v.h * 0.03 * k;
      out.cy = v.cy + (noise1(23, lt * 14) - 0.5) * v.h * 0.03 * k;
      out.rot = (noise1(37, lt * 9) - 0.5) * 0.02 * k;
      out.h = v.h / 1.04;
      break;
    }
    case 'punch': { const p = clamp(lt / 0.3); out.h = v.h / lerp(1.28, 1.06, ease.outBack(p)); break; }
    case 'tilt': out.rot = lerp(-0.025, 0.02, ease.inOutSine(u)); break;
    default: break;
  }
  return out;
}

/** idle hand-held micro motion so no frame is ever perfectly frozen */
export function breathe(v: View, t: number): View {
  return { ...v, cx: v.cx + (noise1(5, t * 0.4) - 0.5) * v.h * 0.004, cy: v.cy + (noise1(9, t * 0.35) - 0.5) * v.h * 0.004 };
}

export interface TransitionState { kind: TransitionKind; p: number; side: 'out' | 'in' } // p: 0..1 intensity

/** state of the nearest shot boundary for transition effects */
export function transitionAt(shots: TLShot[], t: number): TransitionState | null {
  for (let i = 1; i < shots.length; i++) {
    const s = shots[i]; const d = TRANS_DUR[s.transition];
    if (!d) continue;
    const b = s.start;
    if (t >= b - d / 2 && t < b) return { kind: s.transition, p: 1 - (b - t) / (d / 2), side: 'out' };
    if (t >= b && t < b + d / 2) return { kind: s.transition, p: 1 - (t - b) / (d / 2), side: 'in' };
  }
  const first = shots[0];
  if (first && t < 0.5 && first.transition !== 'cut') return { kind: 'fade', p: 1 - t / 0.5, side: 'in' };
  return null;
}
