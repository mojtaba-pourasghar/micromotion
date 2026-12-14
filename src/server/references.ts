// Reference clips: storage, analysis job, and turning measurements into
// project material (style, palette, subtitle look, backgrounds, characters).
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Character, CharacterLook, ClipAnalysis, Expression, Project } from '../core/types';
import { deriveStyle, scriptSkeleton } from '../core/style';
import { createCharacter, findCharacter } from '../core/script/casting';
import { slugify, uid, shade } from '../core/util';
import { fitLook } from './analyze/fit';
import { addAsset, assertAlive, getEpisode, getProject, projectDir, saveEpisode, saveProject } from './store';
import { analyzeVideo } from './analyze/video';
import { analyzeAudio } from './analyze/audio';
import { cutout } from './analyze/cutout';
import { hex, kmeans, rgbToHsl } from './analyze/dspx';

export const refDir = (pid: string, rid: string) => path.join(projectDir(pid), 'references', rid.replace(/[^\w-]/g, ''));
const refJson = (pid: string, rid: string) => path.join(refDir(pid, rid), 'analysis.json');

export function listReferences(pid: string): ClipAnalysis[] {
  const d = path.join(projectDir(pid), 'references');
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).map((r) => { try { return JSON.parse(fs.readFileSync(refJson(pid, r), 'utf8')) as ClipAnalysis; } catch { return null; } })
    .filter((x): x is ClipAnalysis => !!x).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
export function getReference(pid: string, rid: string): ClipAnalysis {
  const f = refJson(pid, rid); if (!fs.existsSync(f)) throw Object.assign(new Error('reference not found'), { status: 404 });
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}
export function saveReference(pid: string, r: ClipAnalysis) {
  assertAlive(pid);
  fs.mkdirSync(refDir(pid, r.id), { recursive: true });
  const tmp = refJson(pid, r.id) + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(r)); fs.renameSync(tmp, refJson(pid, r.id));
  return r;
}
export function deleteReference(pid: string, rid: string) {
  fs.rmSync(refDir(pid, rid), { recursive: true, force: true });
  const p = getProject(pid); p.references = (p.references ?? []).filter((x) => x !== rid); restyleProject(p); saveProject(p);
}

/** register a video (already on disk at `src`, moved in) as a reference */
export function addReference(pid: string, src: string, name: string, source: ClipAnalysis['source'], episodeId?: string): ClipAnalysis {
  const id = 'r_' + uid();
  const dir = refDir(pid, id); fs.mkdirSync(dir, { recursive: true });
  const file = 'source' + (path.extname(src).toLowerCase() || '.mp4');
  fs.renameSync(src, path.join(dir, file));
  const r: ClipAnalysis = {
    id, name, file, source, status: 'analyzing', createdAt: new Date().toISOString(), episodeId,
    meta: { duration: 0, width: 0, height: 0, fps: 0, aspect: '', hasAudio: false }, shots: [],
    stats: { shotCount: 0, avgShot: 0, medianShot: 0, cutsPerMin: 0, scaleMix: {}, moveMix: {}, transitionMix: {} },
    palette: [], suggestedPalette: getProject(pid).palette, grade: { brightness: 0, saturation: 0, warmth: 0 }, kindGuess: 'story', audio: null, subtitle: null, plates: [], candidates: [],
  };
  saveReference(pid, r);
  const p = getProject(pid);
  if (episodeId) { const e = getEpisode(pid, episodeId); e.referenceIds = [...(e.referenceIds ?? []), id]; saveEpisode(e); }
  else { p.references = [...(p.references ?? []), id]; saveProject(p); }
  return r;
}

export async function runAnalysis(pid: string, rid: string, onProgress: (p: number, m: string) => void) {
  const r = getReference(pid, rid);
  const dir = refDir(pid, rid); const src = path.join(dir, r.file);
  try {
    const v = await analyzeVideo(src, dir, (p, m) => onProgress(p * 0.9, m));
    onProgress(0.92, 'تحلیل صدا: بلندی، ریتم، گفتار و گوینده‌ها');
    const audio = v.meta.hasAudio ? await analyzeAudio(src).catch(() => null) : null;
    const { probe: _p, ...rest } = v; void _p;
    const done: ClipAnalysis = { ...r, ...rest, audio, status: 'ready' };
    saveReference(pid, done);
    // the studio applies what it learned automatically; every part can be changed afterwards
    const p = getProject(pid);
    if (done.episodeId) { const e = getEpisode(pid, done.episodeId); e.style = deriveStyle((e.referenceIds ?? []).map((x) => safeRef(pid, x)).filter(Boolean) as ClipAnalysis[]); saveEpisode(e); }
    else restyleProject(p);
    if (done.subtitle && (!p.subtitle || p.subtitle.detected)) p.subtitle = done.subtitle;
    saveProject(p);
    onProgress(1, 'تحلیل کلیپ تمام شد');
    return { id: rid, shots: done.shots.length, figures: done.candidates.length, plates: done.plates.length };
  } catch (e) {
    saveReference(pid, { ...r, status: 'error', error: String((e as Error).message) });
    throw e;
  }
}
const safeRef = (pid: string, id: string) => { try { return getReference(pid, id); } catch { return null; } };

/** project style = merge of all project-level references (episode refs override per episode) */
export function restyleProject(p: Project) {
  p.style = deriveStyle((p.references ?? []).map((x) => safeRef(p.id, x)).filter(Boolean) as ClipAnalysis[]);
}

// ------------------------------------------------------------------ actions ----
export async function usePlate(pid: string, rid: string, plateId: string, location: string) {
  const r = getReference(pid, rid); const pl = r.plates.find((x) => x.id === plateId) ?? (plateId.startsWith('shot-') ? { file: plateId + '.jpg' } : null);
  if (!pl) throw new Error('plate not found');
  const p = getProject(pid);
  const a = addAsset(p, 'background', location, 'image/jpeg', fs.readFileSync(path.join(refDir(pid, rid), pl.file)), 'reference', { credit: r.name });
  p.locations[slugify(location)] = a.id; saveProject(p);
  return a;
}

/** derive procedural look colours from a cut-out's colours */
export function lookFromColors(colors: string[], base: CharacterLook): CharacterLook {
  const info = colors.map((h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const [hh, s, l] = rgbToHsl(r, g, b); return { h, hh, s, l }; });
  const skin = info.find((c) => c.hh >= 10 && c.hh <= 40 && c.s > 0.2 && c.s < 0.75 && c.l > 0.45 && c.l < 0.9);
  const rest = info.filter((c) => c !== skin && c.l > 0.08 && c.l < 0.95);
  const outfit = rest.sort((a, b) => b.s - a.s)[0];
  const hair = rest.filter((c) => c !== outfit).sort((a, b) => a.l - b.l)[0];
  return { ...base, ...(skin ? { skin: skin.h } : {}), ...(outfit ? { outfitColor: outfit.h, outfitColor2: shade(outfit.h, -0.25) } : {}), ...(hair ? { hair: hair.h } : {}) };
}

export async function useCandidate(pid: string, rid: string, candId: string, o: { characterId?: string; name?: string; description?: string; expression?: Expression; talking?: boolean; mode: 'art' | 'colors' }) {
  const r = getReference(pid, rid); const c = r.candidates.find((x) => x.id === candId); if (!c) throw new Error('figure not found');
  const p = getProject(pid);
  let ch: Character | undefined = o.characterId ? p.characters.find((x) => x.id === o.characterId) : o.name ? findCharacter(p.characters, o.name) : undefined;
  if (!ch) { if (!o.name) throw new Error('نام شخصیت لازم است'); ch = createCharacter(o.name, o.description ?? '', p.palette, p.characterStyle, p.characters); p.characters.push(ch); }
  if (o.mode === 'colors') {
    // redraw by code, fitted to the picture (face, hair/scarf, glasses, eyes, clothes read from pixels)
    try { ch.look = await fitLook(path.join(refDir(pid, rid), c.file), ch.look); } catch { ch.look = lookFromColors(c.colors, ch.look); }
    ch.custom = undefined;
  }
  else {
    const a = addAsset(p, 'character', `${ch.name}-${o.expression ?? 'neutral'}`, 'image/png', fs.readFileSync(path.join(refDir(pid, rid), c.file)), 'reference', { credit: r.name });
    const ex = o.expression ?? 'neutral';
    ch.custom ??= { expressions: {} };
    if (o.talking) { ch.custom.talking ??= {}; ch.custom.talking[ex] = a.id; } else ch.custom.expressions[ex] = a.id;
    if (!ch.custom.expressions.neutral) ch.custom.expressions.neutral = a.id;
  }
  saveProject(p);
  return ch;
}

/** user-drawn box on a keyframe → cut-out (background flood-filled from the box border) */
export async function cropFigure(pid: string, rid: string, shot: number, box: [number, number, number, number]) {
  const r = getReference(pid, rid); const s = r.shots[shot]; if (!s) throw new Error('shot not found');
  const img = await loadImage(path.join(refDir(pid, rid), s.keyframe));
  const cv = createCanvas(img.width, img.height); const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
  const data = cx.getImageData(0, 0, img.width, img.height);
  const bands = r.subtitle ? [{ y0: r.subtitle.y - 0.1 * r.subtitle.size, y1: Math.min(1, r.subtitle.y + 0.07 * r.subtitle.size) }] : [];
  let c = cutout({ data: data.data, width: img.width, height: img.height }, box, bands);
  // fall back to the plain rectangle when no outline separates the figure
  const x = Math.round(box[0] * img.width), y = Math.round(box[1] * img.height), w = Math.max(4, Math.round(box[2] * img.width)), h = Math.max(4, Math.round(box[3] * img.height));
  if (!c) c = { x, y, w, h, alpha: new Uint8Array(w * h).fill(255), fg: 1 };
  const out = createCanvas(c.w, c.h); const ox = out.getContext('2d'); const im = ox.createImageData(c.w, c.h); const rgb: number[] = [];
  for (let yy = 0; yy < c.h; yy++) for (let xx = 0; xx < c.w; xx++) {
    const k = yy * c.w + xx, i = ((c.y + yy) * img.width + c.x + xx) * 4;
    im.data[k * 4] = data.data[i]; im.data[k * 4 + 1] = data.data[i + 1]; im.data[k * 4 + 2] = data.data[i + 2]; im.data[k * 4 + 3] = c.alpha[k];
    if (c.alpha[k] === 255 && (k & 7) === 0) rgb.push(data.data[i], data.data[i + 1], data.data[i + 2]);
  }
  ox.putImageData(im, 0, 0);
  const id = `crop-${uid().slice(-6)}`;
  fs.writeFileSync(path.join(refDir(pid, rid), id + '.png'), await out.encode('png'));
  const cand = { id, file: id + '.png', shot, box: [c.x / img.width, c.y / img.height, c.w / img.width, c.h / img.height] as [number, number, number, number], colors: kmeans(rgb, 4).map((k) => hex(...k.rgb)), heightRatio: +(c.h / img.height).toFixed(3), group: -1, kind: 'figure' as const };
  r.candidates.unshift(cand); saveReference(pid, r);
  return cand;
}

export function correctShot(pid: string, rid: string, i: number, patch: Partial<Pick<ClipAnalysis['shots'][number], 'scale' | 'move' | 'transitionIn'>>) {
  const r = getReference(pid, rid); if (!r.shots[i]) throw new Error('shot not found');
  r.shots[i] = { ...r.shots[i], ...patch, ...(patch.scale ? { scaleConfidence: 1 } : {}) }; saveReference(pid, r);
  const p = getProject(pid);
  if (r.episodeId) { const e = getEpisode(pid, r.episodeId); e.style = deriveStyle((e.referenceIds ?? []).map((x) => safeRef(pid, x)).filter(Boolean) as ClipAnalysis[]); saveEpisode(e); }
  else { restyleProject(p); saveProject(p); }
  return r;
}

export const skeletonOf = (pid: string, rid: string, title?: string) => scriptSkeleton(getReference(pid, rid), title);
