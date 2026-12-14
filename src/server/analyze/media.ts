// ffmpeg helpers for analysis: probe, raw frame/audio decode, single-frame grab, audio conversion.
import { spawn } from 'node:child_process';
import { FFMPEG } from '../pipeline';

export interface Probe { duration: number; width: number; height: number; fps: number; hasAudio: boolean; hasVideo: boolean }

function run(args: string[], input?: Buffer): Promise<{ out: Buffer; err: string; code: number }> {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, args, { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = []; let err = '';
    p.stdout!.on('data', (d: Buffer) => out.push(d));
    p.stderr!.on('data', (d) => { err += d; if (err.length > 200_000) err = err.slice(-100_000); });
    p.on('error', reject);
    p.on('close', (code) => resolve({ out: Buffer.concat(out), err, code: code ?? 1 }));
    if (input) { p.stdin!.end(input); }
  });
}

export async function probe(file: string): Promise<Probe> {
  const { err } = await run(['-hide_banner', '-i', file]);
  const d = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(err);
  const duration = d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
  const v = /Stream[^\n]*Video:[^\n]*?(\d{2,5})x(\d{2,5})[^\n]*?(?:([\d.]+) fps|([\d.]+) tbr)/.exec(err);
  const rot = /rotate\s*:\s*(-?\d+)|rotation of (-?[\d.]+)/.exec(err);
  let width = v ? +v[1] : 0, height = v ? +v[2] : 0;
  if (rot && Math.abs(Math.round(+(rot[1] ?? rot[2]))) % 180 === 90) [width, height] = [height, width];
  return { duration, width, height, fps: v ? +(v[3] ?? v[4]) : 0, hasAudio: /Stream[^\n]*Audio:/.test(err), hasVideo: !!v };
}

/** decode the whole clip to small RGB frames at a fixed rate */
export async function decodeFrames(file: string, w: number, h: number, fps: number, start?: number, dur?: number): Promise<Uint8Array[]> {
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (start !== undefined) args.push('-ss', start.toFixed(3));
  args.push('-i', file);
  if (dur !== undefined) args.push('-t', dur.toFixed(3));
  args.push('-an', '-vf', `fps=${fps},scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');
  const { out, code, err } = await run(args);
  if (code !== 0 && !out.length) throw new Error('ffmpeg decode: ' + err.slice(-300));
  const size = w * h * 3; const frames: Uint8Array[] = [];
  for (let o = 0; o + size <= out.length; o += size) frames.push(new Uint8Array(out.buffer, out.byteOffset + o, size));
  return frames;
}

/** one frame as PNG bytes (long side capped) */
export async function grabFrame(file: string, t: number, longSide = 1280): Promise<Buffer> {
  const { out } = await run(['-hide_banner', '-loglevel', 'error', '-ss', Math.max(0, t).toFixed(3), '-i', file, '-frames:v', '1',
    '-vf', `scale='if(gt(iw,ih),min(${longSide},iw),-2)':'if(gt(iw,ih),-2,min(${longSide},ih))'`, '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1']);
  return out;
}

/** decode audio as interleaved float32 */
export async function decodeAudio(file: string, rate: number, channels: 1 | 2): Promise<Float32Array> {
  const { out } = await run(['-hide_banner', '-loglevel', 'error', '-i', file, '-vn', '-ac', String(channels), '-ar', String(rate), '-f', 'f32le', 'pipe:1']);
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + (out.length - (out.length % 4))));
}

/** any audio (mp3, m4a, ogg…) → 48 kHz stereo 16-bit WAV */
export async function toWav(input: Buffer): Promise<Buffer> {
  const { out, code, err } = await run(['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'], input);
  if (code !== 0) throw new Error('تبدیل صدا ناموفق بود: ' + err.slice(-200));
  // ffmpeg writes an unknown size into piped wav headers; patch RIFF/data sizes
  const b = Buffer.from(out);
  b.writeUInt32LE(b.length - 8, 4);
  const di = b.indexOf('data', 12, 'latin1'); if (di > 0) b.writeUInt32LE(b.length - di - 8, di + 4);
  return b;
}
