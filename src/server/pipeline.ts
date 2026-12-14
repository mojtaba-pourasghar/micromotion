// Production pipeline: voices → backgrounds → mix → per-platform video render
// (Skia canvas → ffmpeg H.264/AAC) → covers → captions.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import type { Episode, FormatId, Project, Timeline } from '../core/types';
import { FORMATS, COVER_SIZES } from '../core/formats';
import { direct } from '../core/director';
import { parseScript, lineKey } from '../core/script/parse';
import { findCharacter } from '../core/script/casting';
import { analyzeLocation, backgroundPrompt } from '../core/scenes/locations';
import { createRenderContext, renderFrame, requiredImages, type RenderEnv } from '../core/render';
import { mixTimeline, encodeWav, decodeWavMono } from '../core/audio/mix';
import { amplitudeEnvelope, SR } from '../core/audio/dsp';
import { buildPublishPack, renderCover, type CoverKind } from '../core/publish';
import { cuesOf, toSrt, toVtt } from '../core/subtitles';
import type { ImageLike } from '../core/characters/draw';
import { slugify } from '../core/util';
import { addAsset, assetPath, exportsDir, getEpisode, getProject, getSettings, saveEpisode, saveProject } from './store';
import { geminiTts, cloudflareImage } from './providers';

const require = createRequire(import.meta.url);
export const FFMPEG: string = process.env.FFMPEG_PATH || (() => { try { return require('ffmpeg-static') as string; } catch { return 'ffmpeg'; } })();

let fontsReady = false;
export function registerFonts() {
  if (fontsReady) return;
  const dir = path.resolve('assets/fonts');
  for (const [f, fam] of [['Vazirmatn-Regular', 'Vazirmatn'], ['Vazirmatn-Bold', 'Vazirmatn'], ['Vazirmatn-Black', 'Vazirmatn'], ['Lalezar', 'Lalezar']]) {
    const p = path.join(dir, f + '.ttf'); if (fs.existsSync(p)) GlobalFonts.registerFromPath(p, fam);
  }
  fontsReady = true;
}

export async function nodeEnv(project: Project, ids: string[]): Promise<RenderEnv> {
  registerFonts();
  const images = new Map<string, ImageLike>();
  for (const id of ids) {
    const a = project.assets.find((x) => x.id === id); if (!a || !a.mime.startsWith('image/')) continue;
    try { images.set(id, (await loadImage(assetPath(project, a))) as unknown as ImageLike); } catch { /* skip broken */ }
  }
  return { createCanvas: (w, h) => createCanvas(w, h) as never, images };
}

export interface Progress { (p: number, msg: string): void }

// ------------------------------------------------------------------ voices ----
interface VoiceJob { key: string; text: string; speaker: string; emotion: string; intensity: number; delivery?: string; scene: string }
/** lines whose voice is missing or out of date (text or the character's voice changed) + the keys still in use */
export function voicePlan(project: Project, ep: Episode, force = false) {
  const parsed = parseScript(ep.script, project.kind);
  const jobs: VoiceJob[] = []; const live = new Set<string>(); let lines = 0;
  parsed.scenes.forEach((sc, si) => sc.items.forEach((it, ii) => {
    if (it.kind !== 'line') return;
    lines++;
    const k = lineKey(si, ii); live.add(k);
    const c = findCharacter(project.characters, it.speaker);
    const cur = ep.voices[k];
    if (!force && cur && cur.text === it.text && (!c || cur.voiceName === c.voice.voiceName)) return;
    jobs.push({ key: k, text: it.text, speaker: it.speaker, emotion: it.emotion ?? 'neutral', intensity: it.intensity ?? 0.4, delivery: it.delivery, scene: `${sc.location}، ${sc.timeOfDay}` });
  }));
  return { jobs, live, lines };
}

export async function generateVoices(pid: string, eid: string, onProgress: Progress, force = false) {
  const project = getProject(pid); const ep = getEpisode(pid, eid);
  const { jobs, live } = voicePlan(project, ep, force);
  // clips of lines that no longer exist in the script
  for (const k of Object.keys(ep.voices)) if (!live.has(k)) { const old = ep.voices[k].assetId; project.assets = project.assets.filter((a) => a.id !== old || (fs.rmSync(assetPath(project, a), { force: true }), false)); delete ep.voices[k]; }
  const errors: string[] = [];
  let done = 0, ok = 0;
  if (jobs.length && !getSettings().geminiKeys.length) throw new Error('برای صداگذاری اول کلید Google AI Studio رو در «کلیدها و تنظیمات» وارد کن. (تا اون موقع پیش‌نمایش و خروجی با زمان‌بندی تخمینی و بدون دیالوگ ساخته می‌شه.)');
  for (const j of jobs) {
    const c = findCharacter(project.characters, j.speaker);
    if (!c) { errors.push(`شخصیت «${j.speaker}» پیدا نشد`); continue; }
    onProgress(done / Math.max(1, jobs.length), `صدای ${c.name}: ${j.text.slice(0, 40)}`);
    try {
      const wav = await geminiTts({ character: c, text: j.text, emotion: j.emotion as never, intensity: j.intensity, delivery: j.delivery, scene: j.scene });
      const mono = decodeWavMono(wav);
      const asset = addAsset(project, 'voice', `${c.name} · ${j.key}`, 'audio/wav', Buffer.from(wav), 'gemini', { duration: mono.length / SR });
      const old = ep.voices[j.key]?.assetId; if (old) project.assets = project.assets.filter((a) => a.id !== old || (fs.rmSync(assetPath(project, a), { force: true }), false));
      ep.voices[j.key] = { assetId: asset.id, duration: mono.length / SR, envelope: amplitudeEnvelope(mono), text: j.text, voiceName: c.voice.voiceName };
      saveProject(project); saveEpisode(ep); ok++;
    } catch (e) {
      errors.push(String((e as Error).message));
      if ((e as { quota?: boolean }).quota) break;
    }
    done++;
  }
  if (jobs.length && !ok && errors.length) throw new Error(errors[0]);
  onProgress(1, errors.length ? `پایان با ${errors.length} خطا` : 'همه‌ی صداها ساخته شد');
  return { generated: ok, total: jobs.length, errors: [...new Set(errors)] };
}

// ------------------------------------------------------------------ status ----
/** what is out of date for an episode: used by the UI to offer "refresh only what changed" */
export function episodeStatus(pid: string, eid: string) {
  const project = getProject(pid); const ep = getEpisode(pid, eid);
  const { jobs, lines } = voicePlan(project, ep);
  const parsed = parseScript(ep.script, project.kind);
  const places = new Map<string, string>();
  for (const sc of parsed.scenes) places.set(slugify(sc.location), sc.location);
  const canGenerate = getSettings().cloudflare.length > 0; // without a token backgrounds are drawn by code at render time
  const bgMissing = [...places].filter(([k, name]) => canGenerate && !project.locations[k] && analyzeLocation(name).preset !== 'studio').map(([, n]) => n);
  const exps = listExports(pid, eid);
  const dir = exportsDir(pid, eid);
  const lastExport = exps.filter((f) => f.name.endsWith('.mp4')).reduce((m, f) => Math.max(m, fs.statSync(path.join(dir, f.name)).mtimeMs), 0);
  const changedAt = Math.max(Date.parse(ep.updatedAt), Date.parse(project.updatedAt));
  return { lines, voicesDone: lines - jobs.length, voicesStale: jobs.length, backgroundsMissing: bgMissing, hasKeys: { gemini: getSettings().geminiKeys.length > 0 }, lastExport: lastExport || null, exportStale: !!lastExport && changedAt > lastExport, exported: exps.filter((f) => f.name.endsWith('.mp4')).map((f) => f.name) };
}

// ------------------------------------------------------------- backgrounds ----
export async function generateBackgrounds(pid: string, eid: string, onProgress: Progress, force = false) {
  const project = getProject(pid); const ep = getEpisode(pid, eid);
  const parsed = parseScript(ep.script, project.kind);
  const locs = new Map<string, { name: string; tod: string }>();
  for (const s of parsed.scenes) if (!locs.has(slugify(s.location))) locs.set(slugify(s.location), { name: s.location, tod: s.timeOfDay });
  const report: { location: string; source: 'upload' | 'cloudflare' | 'code' }[] = [];
  let i = 0;
  for (const [key, l] of locs) {
    onProgress(i++ / locs.size, `پس‌زمینه: ${l.name}`);
    const existing = project.locations[key] ? project.assets.find((a) => a.id === project.locations[key]) : undefined;
    if (existing && (!force || existing.source === 'upload')) { report.push({ location: l.name, source: existing.source === 'upload' ? 'upload' : 'cloudflare' }); continue; }
    const info = analyzeLocation(l.name);
    if (info.preset === 'studio') { report.push({ location: l.name, source: 'code' }); continue; }
    const pal = project.palette;
    const img = await cloudflareImage(backgroundPrompt(info, l.name, l.tod as never, `${pal.primary}, ${pal.secondary}, ${pal.warm}`));
    if (img) {
      const a = addAsset(project, 'background', l.name, img.mime, img.data, 'cloudflare');
      project.locations[key] = a.id; report.push({ location: l.name, source: 'cloudflare' });
      saveProject(project);
    } else report.push({ location: l.name, source: 'code' });
  }
  onProgress(1, 'پس‌زمینه‌ها آماده شد');
  const coded = report.filter((r) => r.source === 'code').map((r) => r.location);
  return { report, warnings: coded.length ? [`با کد نقاشی شد: ${coded.join('، ')}`] : [] };
}

// ---------------------------------------------------------------- timeline ----
export function buildTimeline(project: Project, ep: Episode): Timeline {
  return direct(project, ep, { voices: ep.voices, style: ep.style ?? project.style });
}

export function mixEpisode(project: Project, tl: Timeline) {
  const cache = new Map<string, Float32Array>();
  const voice = (id: string) => {
    if (cache.has(id)) return cache.get(id)!;
    const a = project.assets.find((x) => x.id === id); if (!a) return null;
    try { const m = decodeWavMono(new Uint8Array(fs.readFileSync(assetPath(project, a)))); cache.set(id, m); return m; } catch { return null; }
  };
  const userAudio = (kind: 'music' | 'ambience' | 'sfx', name: string) => {
    const a = project.assets.find((x) => x.kind === kind && x.name === name && x.mime.includes('wav'));
    if (!a) return null;
    const m = decodeWavMono(new Uint8Array(fs.readFileSync(assetPath(project, a))));
    const s = { L: m, R: m, length: m.length, duration: m.length / SR } as never;
    return s;
  };
  return mixTimeline(tl, { voice, userAudio, targetLufs: project.style?.targetLufs ?? -14 });
}

// ------------------------------------------------------------------ export ----
export interface ExportResult { files: { name: string; kind: string; format?: string }[]; warnings: string[] }

export async function exportEpisode(pid: string, eid: string, formats: FormatId[], onProgress: Progress): Promise<ExportResult> {
  const project = getProject(pid); const ep = getEpisode(pid, eid);
  const tl = buildTimeline(project, ep);
  const out = exportsDir(pid, eid); fs.mkdirSync(out, { recursive: true });
  const warnings: string[] = [];
  const files: ExportResult['files'] = [];
  if (!Object.keys(ep.voices).length) warnings.push('هنوز صداگذاری انجام نشده؛ خروجی بدون دیالوگ ساخته شد (زمان‌بندی تخمینی).');

  onProgress(0.02, 'میکس صدا (موسیقی، محیط، افکت، دیالوگ)');
  const { mix, loudness } = mixEpisode(project, tl);
  const wavPath = path.join(out, 'mix.wav');
  fs.writeFileSync(wavPath, encodeWav(mix));
  files.push({ name: 'mix.wav', kind: 'audio' });
  void loudness;

  const env = await nodeEnv(project, requiredImages(project, tl));
  const share = 0.85 / formats.length;
  for (const [fi, fid] of formats.entries()) {
    const fmt = FORMATS[fid];
    const dur = Math.min(tl.duration, fmt.maxDuration);
    if (tl.duration > fmt.maxDuration) warnings.push(`${fmt.label}: مدت ویدیو به ${fmt.maxDuration} ثانیه محدود شد.`);
    const rc = createRenderContext(project, tl, fmt, env);
    const canvas = createCanvas(fmt.width, fmt.height); const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    const file = `${fid}.mp4`;
    // subtitle files for every platform (YouTube accepts the .srt as captions)
    const cues = cuesOf(project, tl, dur);
    fs.writeFileSync(path.join(out, `${fid}.srt`), toSrt(cues)); fs.writeFileSync(path.join(out, `${fid}.vtt`), toVtt(cues));
    files.push({ name: `${fid}.srt`, kind: 'subtitle', format: fid }, { name: `${fid}.vtt`, kind: 'subtitle', format: fid });
    const soft = !rc.subtitles && cues.length > 0;
    const args = ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${fmt.width}x${fmt.height}`, '-r', String(fmt.fps), '-i', 'pipe:0',
      '-i', wavPath, ...(soft ? ['-i', path.join(out, `${fid}.srt`)] : []), '-t', dur.toFixed(3), '-map', '0:v', '-map', '1:a', ...(soft ? ['-map', '2:s', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=per'] : []),
      '-c:v', 'libx264', '-preset', process.env.MM_PRESET ?? 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-r', String(fmt.fps),
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', path.join(out, file)];
    const ff = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffErr = ''; ff.stderr.on('data', (d) => { ffErr += d; });
    const done = new Promise<void>((res, rej) => ff.on('close', (code) => (code === 0 ? res() : rej(new Error('ffmpeg: ' + ffErr.slice(-400))))));
    const frames = Math.ceil(dur * fmt.fps);
    for (let f = 0; f < frames; f++) {
      renderFrame(rc, ctx, f / fmt.fps);
      const data = ctx.getImageData(0, 0, fmt.width, fmt.height).data;
      if (!ff.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))) await new Promise((r) => ff.stdin.once('drain', r));
      if (f % 15 === 0) onProgress(0.05 + share * fi + share * (f / frames), `رندر ${fmt.label}: فریم ${f}/${frames}`);
    }
    ff.stdin.end();
    await done;
    files.push({ name: file, kind: 'video', format: fid });
  }

  onProgress(0.92, 'ساخت کاورها');
  const coverEnv = { createCanvas: (w: number, h: number) => createCanvas(w, h) as never, images: env.images };
  for (const kind of Object.keys(COVER_SIZES) as CoverKind[]) {
    const { width, height } = COVER_SIZES[kind];
    const cv = createCanvas(width, height); const cx = cv.getContext('2d') as unknown as CanvasRenderingContext2D;
    renderCover(project, tl, kind, coverEnv, cx);
    const name = `cover-${kind}.jpg`;
    fs.writeFileSync(path.join(out, name), await cv.encode('jpeg', 92));
    files.push({ name, kind: 'cover', format: kind });
  }

  onProgress(0.97, 'نوشتن کپشن‌ها');
  const pack = buildPublishPack(project, tl);
  fs.writeFileSync(path.join(out, 'instagram-caption.txt'), pack.instagram.caption);
  fs.writeFileSync(path.join(out, 'youtube.txt'), `${pack.youtube.title}\n\n${pack.youtube.description}\n\nTags: ${pack.youtube.tags.join(', ')}`);
  fs.writeFileSync(path.join(out, 'shorts.txt'), `${pack.shorts.title}\n\n${pack.shorts.description}`);
  fs.writeFileSync(path.join(out, 'publish.json'), JSON.stringify(pack, null, 2));
  files.push({ name: 'instagram-caption.txt', kind: 'text' }, { name: 'youtube.txt', kind: 'text' }, { name: 'shorts.txt', kind: 'text' }, { name: 'publish.json', kind: 'json' });
  onProgress(1, 'خروجی آماده شد');
  return { files, warnings };
}

export function listExports(pid: string, eid: string) {
  const d = exportsDir(pid, eid);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).map((name) => ({ name, size: fs.statSync(path.join(d, name)).size }));
}

export async function renderStill(project: Project, tl: Timeline, fid: FormatId, t: number): Promise<Buffer> {
  const env = await nodeEnv(project, requiredImages(project, tl));
  const fmt = FORMATS[fid];
  const rc = createRenderContext(project, tl, fmt, env);
  const cv = createCanvas(fmt.width, fmt.height);
  renderFrame(rc, cv.getContext('2d') as unknown as CanvasRenderingContext2D, t);
  return cv.encode('jpeg', 88);
}
