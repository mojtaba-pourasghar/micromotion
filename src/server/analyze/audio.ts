// Reference-clip audio analysis with plain DSP: loudness (BS.1770), tempo
// (onset autocorrelation), speech segments (voicing + speech band) and the
// voice type of each speaker from pitch (child / female / male). No STT.
import type { ClipAnalysis, MusicMood, SpeechSegment } from '../../core/types';
import { integratedLoudness, SR, Stereo } from '../../core/audio/dsp';
import { decodeAudio } from './media';
import { fft, mean, median, pct } from './dspx';

export async function analyzeAudio(file: string): Promise<NonNullable<ClipAnalysis['audio']>> {
  // loudness at 48 kHz stereo
  const st = await decodeAudio(file, SR, 2);
  const len = st.length / 2; const s = new Stereo(Math.max(1, len));
  for (let i = 0; i < len; i++) { s.L[i] = st[i * 2]; s.R[i] = st[i * 2 + 1]; }
  const lufs = len > SR ? integratedLoudness(s) : -70;

  // mono 16 kHz for the rest
  const R = 16000; const x = new Float32Array(Math.floor(len / 3));
  for (let i = 0; i < x.length; i++) x[i] = (s.L[i * 3] + s.R[i * 3] + s.L[i * 3 + 1] + s.R[i * 3 + 1] + s.L[i * 3 + 2] + s.R[i * 3 + 2]) / 6;
  const N = 512, hop = 256, frames = Math.max(0, Math.floor((x.length - N) / hop));
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const energy = new Float32Array(frames), flux = new Float32Array(frames), speechBand = new Float32Array(frames), centroid = new Float32Array(frames);
  let prevMag = new Float32Array(N / 2);
  const re = new Float32Array(N), im = new Float32Array(N);
  for (let f = 0; f < frames; f++) {
    re.fill(0); im.fill(0);
    let e = 0; for (let i = 0; i < N; i++) { const v = x[f * hop + i]; re[i] = v * win[i]; e += v * v; }
    energy[f] = Math.sqrt(e / N);
    fft(re, im);
    const mag = new Float32Array(N / 2); let tot = 0, band = 0, cw = 0, fl = 0;
    for (let k = 1; k < N / 2; k++) {
      const m = Math.hypot(re[k], im[k]); mag[k] = m; tot += m; cw += m * k;
      const hz = (k * R) / N; if (hz >= 300 && hz <= 3400) band += m;
      const d = m - prevMag[k]; if (d > 0) fl += d;
    }
    flux[f] = fl; speechBand[f] = tot ? band / tot : 0; centroid[f] = tot ? ((cw / tot) * R) / N : 0; prevMag = mag;
  }

  // ---- tempo: autocorrelation of the onset envelope (62.5 Hz)
  const fr = R / hop; const on = Array.from(flux); const m0 = mean(on); const env = on.map((v) => Math.max(0, v - m0));
  let bpm = 0, beatStrength = 0;
  if (env.length > fr * 4) {
    let z = 0; for (const v of env) z += v * v;
    let best = 0, bestLag = 0;
    for (let lag = Math.round((fr * 60) / 180); lag <= Math.round((fr * 60) / 60); lag++) {
      let c = 0; for (let i = 0; i + lag < env.length; i++) c += env[i] * env[i + lag];
      const b = (fr * 60) / lag; const w = Math.exp(-0.5 * (Math.log2(b / 115) / 0.9) ** 2);
      if (c * w > best) { best = c * w; bestLag = lag; beatStrength = z ? c / z : 0; }
    }
    bpm = bestLag ? Math.round((fr * 60) / bestLag) : 0;
  }

  // ---- voicing + pitch on an 8 kHz copy (fast autocorrelation)
  const thr = Math.max(0.004, pct(Array.from(energy), 0.35) * 1.6);
  const f0 = new Float32Array(frames); const R8 = 8000, W8 = 256;
  for (let f = 0; f < frames; f++) {
    if (energy[f] < thr || speechBand[f] < 0.45) continue;
    const base = (f * hop) / 2; const seg = new Float32Array(W8);
    for (let i = 0; i < W8; i++) { const j = Math.floor(base + i) * 2; seg[i] = j + 1 < x.length ? (x[j] + x[j + 1]) / 2 : 0; }
    let e0 = 0; for (const v of seg) e0 += v * v; if (!e0) continue;
    let bestC = 0, bestL = 0;
    for (let lag = Math.floor(R8 / 500); lag <= Math.ceil(R8 / 70); lag++) {
      let c = 0, e1 = 0, e2 = 0; for (let i = 0; i + lag < W8; i++) { c += seg[i] * seg[i + lag]; e1 += seg[i] * seg[i]; e2 += seg[i + lag] * seg[i + lag]; }
      const nc = c / Math.sqrt(e1 * e2 + 1e-12); if (nc > bestC) { bestC = nc; bestL = lag; }
    }
    if (bestC > 0.55 && bestL) f0[f] = R8 / bestL;
  }

  // ---- speech segments: runs of voiced speech-band frames, gaps < 0.25 s merged
  const segs: SpeechSegment[] = [];
  let a = -1, last = -1; const maxGap = Math.round(0.25 * fr);
  const close = () => {
    if (a < 0) return;
    const s0 = a / fr, s1 = (last + 1) / fr;
    if (s1 - s0 >= 0.3) {
      const ps = Array.from(f0.slice(a, last + 1)).filter((v) => v > 0);
      if (ps.length >= 4) { const p = median(ps); segs.push({ start: +s0.toFixed(2), end: +s1.toFixed(2), f0: Math.round(p), voice: p >= 255 ? 'child' : p >= 165 ? 'female' : p > 0 ? 'male' : 'unknown', speaker: -1 }); }
    }
    a = -1;
  };
  for (let f = 0; f < frames; f++) { if (f0[f] > 0) { if (a < 0) a = f; else if (f - last > maxGap) { close(); a = f; } last = f; } }
  close();

  // ---- speakers: greedy clustering of segment pitch (±3 semitones), tiny clusters folded into their nearest
  const clusters: { f0: number; seconds: number; voice: SpeechSegment['voice'] }[] = [];
  for (const sg of [...segs].sort((p, q) => q.end - q.start - (p.end - p.start))) {
    let ci = clusters.findIndex((c) => Math.abs(12 * Math.log2(sg.f0 / c.f0)) < 3);
    if (ci < 0) { if (clusters.length < 6) { clusters.push({ f0: sg.f0, seconds: 0, voice: sg.voice }); ci = clusters.length - 1; } else ci = clusters.reduce((b, c, i) => (Math.abs(Math.log(c.f0 / sg.f0)) < Math.abs(Math.log(clusters[b].f0 / sg.f0)) ? i : b), 0); }
    const c = clusters[ci]; c.f0 = (c.f0 * c.seconds + sg.f0 * (sg.end - sg.start)) / (c.seconds + sg.end - sg.start); c.seconds += sg.end - sg.start;
  }
  for (let k = clusters.length - 1; k >= 0 && clusters.length > 1; k--) {
    const c = clusters[k]; if (c.seconds >= 1.5) continue;
    clusters.splice(k, 1);
    const n = clusters.reduce((b, d, i) => (Math.abs(Math.log(d.f0 / c.f0)) < Math.abs(Math.log(clusters[b].f0 / c.f0)) ? i : b), 0);
    clusters[n].f0 = (clusters[n].f0 * clusters[n].seconds + c.f0 * c.seconds) / (clusters[n].seconds + c.seconds); clusters[n].seconds += c.seconds;
  }
  const order = clusters.map((c, i) => ({ c, i })).sort((p, q) => q.c.seconds - p.c.seconds);
  for (const sg of segs) {
    const ci = clusters.reduce((b, c, i) => (Math.abs(Math.log(c.f0 / sg.f0)) < Math.abs(Math.log(clusters[b].f0 / sg.f0)) ? i : b), 0);
    sg.speaker = order.findIndex((o) => o.i === ci);
  }
  // one sentence = consecutive voiced parts of the same speaker; drop crumbs
  for (let k = segs.length - 1; k > 0; k--) {
    const a2 = segs[k - 1], b2 = segs[k];
    if (a2.speaker === b2.speaker && b2.start - a2.end < 0.45) { a2.f0 = Math.round((a2.f0 + b2.f0) / 2); a2.end = b2.end; segs.splice(k, 1); }
  }
  for (let k = segs.length - 1; k >= 0; k--) if (segs[k].end - segs[k].start < 0.35) segs.splice(k, 1);
  const speakers = order.map((o, id) => ({ id, f0: Math.round(o.c.f0), seconds: +o.c.seconds.toFixed(1), voice: (o.c.f0 >= 255 ? 'child' : o.c.f0 >= 165 ? 'female' : 'male') as SpeechSegment['voice'] }));
  const dur = x.length / R;
  const speechRatio = dur ? segs.reduce((t, g) => t + g.end - g.start, 0) / dur : 0;

  // ---- music mood from tempo, beat strength and brightness of the non-speech parts
  const bright = median(Array.from(centroid).filter((_, i) => f0[i] === 0 && energy[i] > thr * 0.5)) || 1500;
  const strong = beatStrength > 0.22;
  let mood: MusicMood;
  if (!strong) mood = bright < 1400 ? 'mystery' : 'calm';
  else if (bpm >= 132) mood = bright > 1900 ? 'upbeat' : 'tense';
  else if (bpm >= 100) mood = bright > 1800 ? 'happy' : 'adventure';
  else mood = bright > 1700 ? 'calm' : 'sad';

  return { lufs: +lufs.toFixed(1), bpm, beatStrength: +beatStrength.toFixed(2), speechRatio: +speechRatio.toFixed(2), mood, segments: segs, speakers };
}
