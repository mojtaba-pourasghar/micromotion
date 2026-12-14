// Timeline → final stereo mix: dialogue bus, music with side-chain ducking,
// ambience beds, SFX, then BS.1770 loudness normalisation to -14 LUFS.
import type { Timeline } from '../types';
import { SR, Stereo, pitchShift, normalizeLoudness, linearResample } from './dsp';
import { renderMusic } from './music';
import { renderAmbience } from './ambience';
import { renderSfx } from './sfx';
import { lightningTimes } from '../fx';
import { hashString } from '../util';

export interface MixOptions {
  /** returns mono PCM at 48 kHz for a voice asset */
  voice?: (assetId: string) => Float32Array | null;
  /** optional user-supplied music/ambience/sfx assets by name, mono 48 kHz */
  userAudio?: (kind: 'music' | 'ambience' | 'sfx', name: string) => Stereo | null;
  seed?: number;
  targetLufs?: number;
  stems?: boolean;
}

export interface MixResult { mix: Stereo; stems?: Record<'dialog' | 'music' | 'ambience' | 'sfx', Stereo>; loudness: number }

export function mixTimeline(tl: Timeline, o: MixOptions = {}): MixResult {
  const dur = tl.duration + 0.05;
  const dialog = Stereo.seconds(dur), music = Stereo.seconds(dur), amb = Stereo.seconds(dur), sfx = Stereo.seconds(dur);
  const seed = o.seed ?? hashString(tl.title);

  // --- dialogue
  for (const c of tl.audio.filter((a) => a.kind === 'voice')) {
    const raw = c.assetId && o.voice ? o.voice(c.assetId) : null;
    if (!raw) continue;
    const pcm = c.pitch ? pitchShift(raw, c.pitch) : raw;
    dialog.addMono(pcm, c.start, c.gain, 0);
  }

  // --- music (segments between music cues, with 1.5 s crossfades)
  const mcues = tl.audio.filter((a) => a.kind === 'music');
  mcues.forEach((c, i) => {
    const end = i + 1 < mcues.length ? mcues[i + 1].start : dur;
    if (c.name === 'none' || end - c.start < 0.5) return;
    const user = o.userAudio?.('music', c.name);
    const seg = user ?? renderMusic(c.name as never, end - c.start + 1.5, seed + i * 31);
    music.addStereo(seg, c.start, c.gain);
  });

  // --- ambience per scene
  const acues = tl.audio.filter((a) => a.kind === 'ambience');
  acues.forEach((c, i) => {
    const end = i + 1 < acues.length ? acues[i + 1].start : dur;
    if (c.name === 'none' || end - c.start < 0.3) return;
    const scene = tl.scenes.find((s) => Math.abs(s.start - c.start) < 0.01);
    const lt = scene && scene.weather === 'storm' ? lightningTimes(scene.seed, scene.start, scene.end) : [];
    const user = o.userAudio?.('ambience', c.name);
    const bed = user ?? renderAmbience(c.name as never, end - c.start + 0.6, seed + i * 17, lt, c.start);
    // crossfade edges
    const f = Math.min(bed.length, Math.round(0.6 * SR));
    for (let k = 0; k < f; k++) { const g = k / f; bed.L[k] *= g; bed.R[k] *= g; bed.L[bed.length - 1 - k] *= g; bed.R[bed.length - 1 - k] *= g; }
    amb.addStereo(bed, c.start, c.gain);
  });

  // --- sfx
  tl.audio.filter((a) => a.kind === 'sfx').forEach((c, i) => {
    const s = o.userAudio?.('sfx', c.name) ?? renderSfx(c.name, seed + i);
    sfx.addStereo(s, c.start, c.gain);
  });

  // --- side-chain ducking driven by dialogue envelope
  const win = Math.round(0.02 * SR);
  const atk = Math.exp(-1 / (0.05 * SR / win)), rel = Math.exp(-1 / (0.45 * SR / win));
  let envv = 0;
  for (let i = 0; i < dialog.length; i += win) {
    let p = 0; const e = Math.min(dialog.length, i + win);
    for (let j = i; j < e; j++) p += Math.abs(dialog.L[j]) + Math.abs(dialog.R[j]);
    const lvl = Math.min(1, (p / (e - i)) * 12);
    envv = lvl > envv ? atk * envv + (1 - atk) * lvl : rel * envv + (1 - rel) * lvl;
    const gm = 1 - 0.62 * envv, ga = 1 - 0.45 * envv;
    for (let j = i; j < e; j++) { music.L[j] *= gm; music.R[j] *= gm; amb.L[j] *= ga; amb.R[j] *= ga; }
  }

  const mix = Stereo.seconds(dur);
  for (const [s, g] of [[dialog, 1], [music, 1], [amb, 1], [sfx, 0.9]] as const) mix.addStereo(s, 0, g);
  const { before } = normalizeLoudness(mix, o.targetLufs ?? -14);
  return { mix, loudness: before, stems: o.stems ? { dialog, music, ambience: amb, sfx } : undefined };
}

// ---------------------------------------------------------------- WAV I/O ----
export function encodeWav(s: Stereo): Uint8Array {
  const n = s.length, bytes = 44 + n * 4; const buf = new ArrayBuffer(bytes); const v = new DataView(buf);
  const w = (o: number, str: string) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, bytes - 8, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(s.L[i] * 32767))), true);
    v.setInt16(o + 2, Math.max(-32768, Math.min(32767, Math.round(s.R[i] * 32767))), true); o += 4;
  }
  return new Uint8Array(buf);
}

export function pcm16ToWav(pcm: Uint8Array, sampleRate: number, channels = 1): Uint8Array {
  const out = new Uint8Array(44 + pcm.length); const v = new DataView(out.buffer);
  const w = (o: number, str: string) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2 * channels, true); v.setUint16(32, 2 * channels, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length, true);
  out.set(pcm, 44); return out;
}

/** decode PCM16 WAV → mono float at 48 kHz */
export function decodeWavMono(bytes: Uint8Array): Float32Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 12; let ch = 1, rate = 24000, bits = 16; let dataOff = 44, dataLen = bytes.length - 44;
  while (off + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]); const len = v.getUint32(off + 4, true);
    if (id === 'fmt ') { ch = v.getUint16(off + 10, true); rate = v.getUint32(off + 12, true); bits = v.getUint16(off + 22, true); }
    if (id === 'data') { dataOff = off + 8; dataLen = Math.min(len, bytes.length - dataOff); break; }
    off += 8 + len + (len % 2);
  }
  if (bits !== 16) throw new Error('only PCM16 WAV supported');
  const frames = Math.floor(dataLen / (2 * ch)); const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) { let s = 0; for (let c = 0; c < ch; c++) s += v.getInt16(dataOff + (i * ch + c) * 2, true); mono[i] = s / ch / 32768; }
  return linearResample(mono, rate, SR);
}
