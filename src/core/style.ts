// Turn measured reference clips into a directing style, and back into a
// script skeleton. Pure code: statistics in, weights out.
import type { CameraMove, ClipAnalysis, ClipTransition, MusicMood, ShotScale, ShotType, StyleProfile, TransitionKind } from './types';
import { clamp, mulberry32, toFaDigits } from './util';

const SCALE_TO_SHOTS: Record<ShotScale, [ShotType, number][]> = {
  wide: [['wide', 0.75], ['two', 0.25]],
  medium: [['medium', 0.7], ['ots', 0.3]],
  closeup: [['closeup', 0.85], ['low', 0.15]],
  xcu: [['xcu', 1]],
  unknown: [],
};
const TRANS_MAP: Record<ClipTransition, TransitionKind> = { cut: 'cut', fade: 'fade', dip: 'dip', flash: 'blur', dissolve: 'fade' };

const norm = <K extends string>(w: Partial<Record<K, number>>) => {
  const sum = Object.values<number>(w as Record<K, number>).reduce((a, b) => a + b, 0) || 1;
  const out: Partial<Record<K, number>> = {};
  for (const k in w) out[k] = +((w[k] ?? 0) / sum).toFixed(3);
  return out;
};

/** merge one or more analysed clips into a directing style */
export function deriveStyle(clips: ClipAnalysis[]): StyleProfile | undefined {
  const ready = clips.filter((c) => c.status === 'ready' && c.shots.length);
  if (!ready.length) return undefined;
  const scale: Partial<Record<ShotType, number>> = {}, move: Partial<Record<CameraMove, number>> = {}, trans: Partial<Record<TransitionKind, number>> = {};
  let shotTime = 0, shots = 0; const lufs: number[] = []; const moods = new Map<MusicMood, number>();
  for (const c of ready) {
    for (const s of c.shots) {
      const d = s.end - s.start; shotTime += d; shots++;
      for (const [t, w] of SCALE_TO_SHOTS[s.scale]) scale[t] = (scale[t] ?? 0) + w * d * (0.4 + 0.6 * s.scaleConfidence);
      move[s.move] = (move[s.move] ?? 0) + d;
      const tk = TRANS_MAP[s.transitionIn]; trans[tk] = (trans[tk] ?? 0) + 1;
    }
    if (c.audio) { if (Number.isFinite(c.audio.lufs)) lufs.push(c.audio.lufs); moods.set(c.audio.mood, (moods.get(c.audio.mood) ?? 0) + c.meta.duration); }
  }
  if (!Object.keys(scale).length) Object.assign(scale, { wide: 0.25, medium: 0.4, closeup: 0.35 });
  const mood = [...moods.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    sourceIds: ready.map((c) => c.id),
    label: ready.map((c) => c.name).join(' + '),
    avgShot: +clamp(shotTime / Math.max(1, shots), 0.8, 12).toFixed(2),
    scaleWeights: norm(scale), moveWeights: norm(move), transitionWeights: norm(trans),
    mood, targetLufs: lufs.length ? +clamp(lufs.reduce((a, b) => a + b, 0) / lufs.length, -16, -11).toFixed(1) : -14,
    aspect: ready[0].meta.aspect,
  };
}

/** seeded weighted pick limited to the allowed keys */
export function pickWeighted<K extends string>(w: Partial<Record<K, number>>, allowed: readonly K[], seed: number, fallback: K): K {
  const opts = allowed.filter((k) => (w[k] ?? 0) > 0);
  if (!opts.length) return fallback;
  const total = opts.reduce((a, k) => a + (w[k] ?? 0), 0);
  let r = mulberry32(seed)() * total;
  for (const k of opts) { r -= w[k] ?? 0; if (r <= 0) return k; }
  return opts[opts.length - 1];
}

const SCALE_FA: Record<ShotScale, string> = { wide: 'باز', medium: 'مدیوم', closeup: 'کلوزآپ', xcu: 'خیلی‌نزدیک', unknown: 'مدیوم' };
const MOVE_FA: Partial<Record<CameraMove, string>> = { push: 'زوم‌این', pull: 'زوم‌اوت', panL: 'پن‌چپ', panR: 'پن‌راست', shake: 'لرزش' };
const VOICE_FA = { child: 'بچه', female: 'زن', male: 'مرد', unknown: 'نامشخص' } as const;

/**
 * A screenplay skeleton that keeps the reference clip's rhythm: one beat per
 * measured shot, speaker slots from the voice analysis, and placeholders for
 * the new story's words. The user replaces the placeholders with the new scenario.
 */
export function scriptSkeleton(c: ClipAnalysis, title = 'قسمت جدید'): string {
  const out: string[] = [`عنوان: ${title}`, `قسمت: 1`];
  const speakers = c.audio?.speakers ?? [];
  for (const sp of speakers) out.push(`@گوینده${toFaDigits(sp.id + 1)}: صدای ${VOICE_FA[sp.voice]}${sp.voice === 'child' ? '، ۱۰ ساله' : ''} — نام و توضیح شخصیت رو اینجا بنویس`);
  out.push('', `## مکان | روز | موسیقی: ${c.audio?.mood ?? 'calm'}`);
  const segs = c.audio?.segments ?? [];
  c.shots.forEach((s, i) => {
    if (i > 0 && (s.transitionIn === 'dip' || s.transitionIn === 'fade')) out.push('', `## مکان بعدی | روز`, `[انتقال: ${s.transitionIn === 'dip' ? 'سیاه' : 'محو'}]`);
    const mv = MOVE_FA[s.move];
    out.push(`[دوربین: ${SCALE_FA[s.scale]}${mv ? ' ' + mv : ''}]`);
    const inShot = segs.filter((g) => g.start >= s.start - 0.2 && g.start < s.end);
    if (!inShot.length) out.push(`> (کنش یا مکث — ${toFaDigits((s.end - s.start).toFixed(1))} ثانیه)`);
    for (const g of inShot) out.push(`گوینده${toFaDigits(g.speaker + 1)}: (دیالوگ تازه، حدود ${toFaDigits((g.end - g.start).toFixed(1))} ثانیه)`);
  });
  return out.join('\n') + '\n';
}
