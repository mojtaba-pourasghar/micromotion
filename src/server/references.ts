// Reference clips: storage, analysis job, and turning measurements into
// project material (style, palette, subtitle look, backgrounds, characters).
import { isPerson } from '../core/people';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Character, CharacterLook, ClipAnalysis, Expression, Project } from '../core/types';
import { deriveStyle, scriptSkeleton } from '../core/style';
import { createCharacter, findCharacter } from '../core/script/casting';
import { slugify, uid } from '../core/util';
import { addAsset, assertAlive, getEpisode, getProject, projectDir, saveEpisode, saveProject } from './store';
import { analyzeVideo } from './analyze/video';
import { analyzeAudio } from './analyze/audio';
import { cutout } from './analyze/cutout';
import { hex, kmeans } from './analyze/dspx';
import { lookFromColors } from '../core/characters/lookFromColors';
import { paletteDistance } from './analyze/cutout';
import { removeAsset } from './store';
import { readAppearance, mergeAppearance, type Appearance } from './analyze/appearance';
import { detectCast } from './analyze/pycast';
import { castVoice } from '../core/script/casting';
import type { Role } from '../core/types';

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
export function deleteReference(pid: string, rid: string, opts: { allCharacters?: boolean } = {}) {
  const r = (() => { try { return getReference(pid, rid); } catch { return null; } })();
  const p = getProject(pid);
  // everything taken from this clip goes with it: cut-out art, backgrounds, characters made from it, learned subtitle look
  const mine = (a: { source: string; ref?: string; credit?: string }) => a.source === 'reference' && (a.ref === rid || (!a.ref && !!r && a.credit === r.name));
  for (const a of p.assets.filter(mine)) removeAsset(p, a.id);
  const gone = opts.allCharacters ? p.characters : p.characters.filter((c) => c.fromRef?.ref === rid && c.fromRef.created);
  for (const c of gone) for (const id of new Set([...Object.values(c.custom?.expressions ?? {}), ...Object.values(c.custom?.talking ?? {})])) removeAsset(p, id as string);
  p.characters = p.characters.filter((c) => !gone.includes(c));
  for (const c of p.characters) if (c.fromRef?.ref === rid) { if (c.fromRef.lookBefore) c.look = c.fromRef.lookBefore; delete c.fromRef; }
  if (r?.subtitle && p.subtitle?.detected && JSON.stringify(p.subtitle) === JSON.stringify(r.subtitle)) p.subtitle = undefined;
  fs.rmSync(refDir(pid, rid), { recursive: true, force: true });
  p.references = (p.references ?? []).filter((x) => x !== rid); restyleProject(p); saveProject(p);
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
    onProgress(0.95, 'شناسایی شخصیت‌ها و ساختن نسخهٔ کدی‌شان');
    const cast = await castFromClip(pid, rid).catch((e) => ({ applied: [], via: 'error', error: String((e as Error).message) }));
    onProgress(1, cast.applied.length ? `تحلیل تمام شد؛ ${cast.applied.length} شخصیت از کلیپ با کد ساخته/به‌روز شد` : 'تحلیل کلیپ تمام شد');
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
  const a = addAsset(p, 'background', location, 'image/jpeg', fs.readFileSync(path.join(refDir(pid, rid), pl.file)), 'reference', { credit: r.name, ref: rid });
  p.locations[slugify(location)] = a.id; saveProject(p);
  return a;
}

export { lookFromColors };

export async function useCandidate(pid: string, rid: string, candId: string, o: { characterId?: string; name?: string; description?: string; expression?: Expression; talking?: boolean; mode: 'art' | 'colors' }) {
  const r = getReference(pid, rid); const c = r.candidates.find((x) => x.id === candId); if (!c) throw new Error('figure not found');
  const p = getProject(pid);
  let ch: Character | undefined = o.characterId ? p.characters.find((x) => x.id === o.characterId) : o.name ? findCharacter(p.characters, o.name) : undefined;
  let created = false;
  if (!ch) { if (!o.name) throw new Error('نام شخصیت لازم است'); ch = createCharacter(o.name, o.description ?? '', p.palette, p.characterStyle, p.characters); p.characters.push(ch); created = true; }
  ch.fromRef = ch.fromRef?.ref === rid ? ch.fromRef : { ref: rid, created, lookBefore: created ? undefined : structuredClone(ch.look) };
  if (o.mode === 'colors') {
    // redraw by code, fitted to this picture (skin, hair/scarf, glasses, eyes, clothes read from its pixels)
    const lk = await lookOfCutout(path.join(refDir(pid, rid), c.file)).catch(() => undefined);
    ch.look = lk && Object.keys(lk).length ? { ...ch.look, ...lk } : lookFromColors(c.colors, ch.look);
  }
  else {
    const a = addAsset(p, 'character', `${ch.name}-${o.expression ?? 'neutral'}`, 'image/png', fs.readFileSync(path.join(refDir(pid, rid), c.file)), 'reference', { credit: r.name, ref: rid });
    const ex = o.expression ?? 'neutral';
    ch.custom ??= { expressions: {} };
    const prev = o.talking ? ch.custom.talking?.[ex] : ch.custom.expressions[ex];
    if (o.talking) { ch.custom.talking ??= {}; ch.custom.talking[ex] = a.id; } else ch.custom.expressions[ex] = a.id;
    const old = prev && p.assets.find((x) => x.id === prev); if (old && old.source === 'reference') removeAsset(p, old.id); // art from an earlier analysis is replaced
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

/**
 * Match the clip's people to the project's characters by colour (skin, hair, clothes, scarf) and apply the exact
 * cut-out automatically. People of the clip that match no character become new characters (rename them later).
 */
export async function autoAssign(pid: string, rid: string, maxDist = 110) {
  const r = getReference(pid, rid); const p = getProject(pid);
  const people = r.candidates.filter((c) => isPerson(c));
  const rank = (c: typeof people[number]) => (c.kind === 'figure' ? 2 : c.kind === 'face' ? 1 : 0) * 10 + c.heightRatio;
  // one entry per distinct person: groups whose colours are close are the same person seen in other shots
  const persons: { best: typeof people[number]; n: number }[] = [];
  for (const g of [...new Set(people.map((c) => c.group))]) {
    const items = people.filter((c) => c.group === g); const best = [...items].sort((x, y) => rank(y) - rank(x))[0];
    const same = persons.find((q) => paletteDistance(q.best.colors, best.colors) < 70);
    if (same) { same.n += items.length; if (rank(best) > rank(same.best)) same.best = best; } else persons.push({ best, n: items.length });
  }
  persons.sort((x, y) => y.n - x.n);
  const pairs: { ci: number; gi: number; d: number }[] = [];
  p.characters.forEach((ch, ci) => {
    if (ch.custom && !ch.fromRef) return; // the owner's own art is never replaced
    const l = ch.look; const mine = [l.skin, l.hair, l.outfitColor, l.outfitColor2, l.headwearColor].filter((x): x is string => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x));
    persons.forEach((g, gi) => pairs.push({ ci, gi, d: paletteDistance(mine, g.best.colors) }));
  });
  pairs.sort((a2, b2) => a2.d - b2.d);
  const doneC = new Set<number>(), doneG = new Set<number>(); const applied: { character: string; figure: string; distance: number; created?: boolean }[] = [];
  for (const x of pairs) {
    if (x.d > maxDist || doneC.has(x.ci) || doneG.has(x.gi)) continue;
    doneC.add(x.ci); doneG.add(x.gi);
    const ch = await useCandidate(pid, rid, persons[x.gi].best.id, { characterId: p.characters[x.ci].id, expression: 'neutral', talking: false, mode: 'art' });
    applied.push({ character: ch.name, figure: persons[x.gi].best.id, distance: Math.round(x.d) });
  }
  // the rest of the clip's people become characters of their own (at most 8, most frequent first)
  let k = getProject(pid).characters.length;
  for (const [gi, g] of persons.entries()) {
    if (doneG.has(gi) || applied.length >= 8) continue;
    let name = `شخصیت ${++k}`; while (getProject(pid).characters.some((c) => c.name === name)) name = `شخصیت ${++k}`;
    const ch = await useCandidate(pid, rid, g.best.id, { name, description: '', expression: 'neutral', talking: false, mode: 'art' });
    applied.push({ character: ch.name, figure: g.best.id, distance: 0, created: true });
  }
  return { applied, unmatchedFigures: 0 };
}

// ---------------------------------------------------------------- cast from clip ----
const ROLES: Role[] = ['girl', 'boy', 'teenGirl', 'teenBoy', 'woman', 'man', 'grandma', 'grandpa', 'baby', 'cat', 'dog', 'monkey', 'rabbit', 'bear', 'bird', 'creature'];
const ROLE_NAME: Partial<Record<Role, string>> = { girl: 'دختر', boy: 'پسر', teenGirl: 'دختر نوجوان', teenBoy: 'پسر نوجوان', woman: 'مادر', man: 'پدر', grandma: 'مادربزرگ', grandpa: 'پدربزرگ', baby: 'نی‌نی', cat: 'گربه', dog: 'سگ', monkey: 'میمون', rabbit: 'خرگوش', bear: 'خرس', bird: 'پرنده', creature: 'موجود' };
const ENUMS = {
  hairStyle: ['short', 'spiky', 'long', 'bun', 'ponytail', 'bald', 'curly', 'none'],
  headwear: ['none', 'headscarf', 'cap', 'strawHat', 'cowboyHat', 'witchHat', 'beanie', 'crown'],
  outfit: ['hoodie', 'shirt', 'dress', 'coat', 'cardigan', 'apron', 'suit', 'stripes'],
} as const;
interface SeenCharacter {
  role: Role; age: number; gender: 'female' | 'male' | 'neutral'; personality?: string; nameGuess?: string;
  look: Partial<CharacterLook>;
}
const isHex = (x: unknown): x is string => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);

/**
 * Read the cast of a clip with code only: every person cut-out is measured (face, hair, headscarf, glasses,
 * clothes…), readings of the same character are merged, and each character gets a role, age and gender.
 */
/** keep only values the rig understands (enums, booleans, numbers, #rrggbb) */
function sanitizeLook(look: Partial<CharacterLook> | undefined): Partial<CharacterLook> {
  const lk: Partial<CharacterLook> = {};
  for (const [k, v] of Object.entries(look ?? {})) {
    if (k in ENUMS) { if ((ENUMS as Record<string, readonly string[]>)[k].includes(v as string)) (lk as Record<string, unknown>)[k] = v; }
    else if (typeof v === 'boolean' || (typeof v === 'number' && isFinite(v))) (lk as Record<string, unknown>)[k] = v;
    else if (isHex(v)) (lk as Record<string, unknown>)[k] = v.toLowerCase();
  }
  if (lk.height) lk.height = Math.max(0.5, Math.min(1.2, lk.height)); if (lk.build) lk.build = Math.max(0.8, Math.min(1.3, lk.build));
  return lk;
}

/** one cut-out → the look the rig should draw (same reader as the automatic cast) */
async function lookOfCutout(file: string): Promise<Partial<CharacterLook> | undefined> {
  const im = await loadImage(file); const cv = createCanvas(im.width, im.height); const cx = cv.getContext('2d'); cx.drawImage(im, 0, 0);
  const a = readAppearance({ data: cx.getImageData(0, 0, im.width, im.height).data, width: im.width, height: im.height });
  if (!a.ok) return undefined;
  return sanitizeLook(mergeAppearance([a])?.look);
}

/** run the Python detector (OpenCV): one identity per character over the whole clip; false when unavailable */
export async function pyDetect(pid: string, rid: string): Promise<boolean> {
  const r = getReference(pid, rid); const dir = refDir(pid, rid);
  const res = await detectCast(path.join(dir, r.file), path.join(dir, 'cast')).catch(() => null);
  if (!res?.ok || !res.characters.length) return false;
  const cands = r.candidates.filter((c) => c.by !== 'py' && !(isPerson(c) && c.kind !== 'prop'));
  res.characters.forEach((c, i) => c.shots.forEach((s, j) => {
    cands.push({ traits: c.traits, id: `pc-${i}-${j}`, file: `cast/${s.file}`, shot: Math.max(0, r.shots.findIndex((q) => q.start <= s.t && s.t < q.end)), box: s.box, colors: c.colors, heightRatio: s.heightRatio, skin: 0.3, person: true, by: 'py', group: 1000 + i, kind: 'figure' });
  }));
  saveReference(pid, { ...r, candidates: cands });
  return true;
}

/** identity traits measured by the Python detector over the whole clip → role, gender, age and look */
function fromTraits(tr: NonNullable<ClipAnalysis['candidates'][number]['traits']>, m: NonNullable<ReturnType<typeof mergeAppearance>>) {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [hr, hg, hb] = rgb(tr.hair); const mx = Math.max(hr, hg, hb), mn = Math.min(hr, hg, hb);
  const greyHair = mn > 150 && mx - mn < 40; const glasses = tr.glasses > 0.5;
  const scarf = !greyHair && tr.bangs > 0.5;
  let role: Role, gender: 'female' | 'male', age: number, desc: string; const look: Partial<CharacterLook> = { skin: tr.skin, outfitColor: tr.outfit, glasses };
  if (greyHair) {
    role = 'grandma'; gender = 'female'; age = 70; desc = glasses ? 'مادربزرگ، عینکی، موی جمع‌شده' : 'مادربزرگ';
    Object.assign(look, { hair: tr.hair, hairStyle: 'bun', headwear: 'none', outfit: 'cardigan', height: 0.95, build: 1.08 });
  } else if (scarf) {
    role = 'girl'; gender = 'female'; age = 10; desc = 'دختر، روسری';
    Object.assign(look, { headwear: 'headscarf', headwearColor: tr.hair, hair: '#2a1a14', hairStyle: 'short', outfit: 'shirt', height: 0.74 });
  } else {
    role = 'boy'; gender = 'male'; age = 10; desc = 'پسر';
    Object.assign(look, { hair: tr.hair, hairStyle: m.look.hairStyle === 'long' || m.look.hairStyle === 'bun' ? 'spiky' : m.look.hairStyle ?? 'spiky', headwear: 'none', outfit: 'hoodie', height: 0.74 });
  }
  return { role, gender, age, desc, look };
}

async function readCast(pid: string, rid: string): Promise<{ list: SeenCharacter[]; via: 'code' }> {
  const r = getReference(pid, rid); const dir = refDir(pid, rid);
  const read: { a: Appearance; key: number[]; glasses: boolean; grp: number }[] = [];
  const py = r.candidates.some((x) => x.by === 'py');
  for (const c of r.candidates.filter((x) => (py ? x.by === 'py' : isPerson(x))).slice(0, 60)) {
    const f = path.join(dir, c.file); if (!fs.existsSync(f)) continue;
    const im = await loadImage(f); const cv = createCanvas(im.width, im.height); const cx = cv.getContext('2d'); cx.drawImage(im, 0, 0);
    const a = readAppearance({ data: cx.getImageData(0, 0, im.width, im.height).data, width: im.width, height: im.height });
    if (!a.ok || !a.skin) continue;
    const rgb = (h?: string) => (h ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : [0, 0, 0]);
    read.push({ a, grp: c.group, key: [...rgb(a.skin), ...rgb(a.headwear === 'headscarf' ? a.headwearColor : a.hair)], glasses: a.glasses });
  }
  // same character = similar skin and similar hair/scarf colour
  const clusters: { items: typeof read }[] = [];
  for (const x of read.sort((p, q) => q.a.faceArea - p.a.faceArea)) {
    const d = (c: typeof clusters[number]) => { const k = c.items[0].key; return Math.hypot(...k.slice(0, 3).map((v, i) => v - x.key[i])) * 0.6 + Math.hypot(...k.slice(3).map((v, i) => v - x.key[i + 3])); };
    const best = clusters.map((c) => ({ c, d: d(c) })).sort((p, q) => p.d - q.d)[0];
    const same = py ? clusters.find((c) => c.items[0].grp === x.grp) : undefined; // the detector already decided who is who
    if (same) same.items.push(x); else if (!py && best && best.d < 85) best.c.items.push(x); else clusters.push({ items: [x] });
  }
  const list: SeenCharacter[] = [];
  for (const c of clusters.sort((p, q) => q.items.length - p.items.length).slice(0, 8)) {
    const m = mergeAppearance(c.items.map((x) => x.a)); if (!m) continue;
    const tr = r.candidates.find((x) => x.by === 'py' && x.group === c.items[0].grp)?.traits;
    if (tr) { const f = fromTraits(tr, m); list.push({ role: f.role, gender: f.gender, age: f.age, personality: f.desc, look: { ...m.look, ...f.look } }); continue; }
    list.push({ role: m.role, gender: m.gender, age: m.age, personality: m.desc, look: m.look });
  }
  return { list, via: 'code' };
}

/**
 * Build the project's cast from a clip: every character seen is drawn by code (rig: poses, expressions, blinking,
 * lip-sync) with the look read from the frames, and gets a voice for its role/gender/age. Existing characters of
 * the same role are updated instead of duplicated; the owner's own uploaded art is never touched.
 */
export async function castFromClip(pid: string, rid: string) {
  await pyDetect(pid, rid).catch(() => false);
  const { list, via } = await readCast(pid, rid);
  const p = getProject(pid); const applied: { character: string; role: Role; created: boolean }[] = [];
  const used = new Set(p.characters.map((c) => c.voice.voiceName));
  const taken = new Set<string>();
  for (const s of list) {
    let ch = p.characters.find((c) => !taken.has(c.id) && (s.nameGuess && (c.name === s.nameGuess || c.aliases.includes(s.nameGuess)))) ??
      p.characters.find((c) => !taken.has(c.id) && c.role === s.role && !(c.custom && !c.fromRef));
    let created = false;
    if (!ch) {
      let name = s.nameGuess?.trim() || ROLE_NAME[s.role] || 'شخصیت'; let n = 2; const base = name;
      while (p.characters.some((c) => c.name === name)) name = `${base} ${n++}`;
      ch = createCharacter(name, s.personality ?? '', p.palette, p.characterStyle, p.characters); p.characters.push(ch); created = true;
    }
    taken.add(ch.id);
    if (!ch.fromRef) ch.fromRef = { ref: rid, created, lookBefore: created ? undefined : structuredClone(ch.look) };
    // code-drawn: drop clip cut-outs that were used as art before
    if (ch.custom) { const ids = [...Object.values(ch.custom.expressions), ...Object.values(ch.custom.talking ?? {})]; const fromClip = ids.every((id) => p.assets.find((a) => a.id === id)?.source === 'reference'); if (fromClip) { for (const id of new Set(ids)) removeAsset(p, id as string); ch.custom = undefined; } }
    const lk = sanitizeLook(s.look);
    ch.look = { ...ch.look, ...lk };
    if (s.role !== ch.role || s.gender !== ch.gender) { used.delete(ch.voice.voiceName); ch.voice = castVoice(s.role, s.gender, used, ch.seed); }
    ch.role = s.role; ch.gender = s.gender; if (s.age) ch.age = Math.round(s.age); if (s.personality && created) ch.personality = s.personality;
    applied.push({ character: ch.name, role: s.role, created });
  }
  saveProject(p);
  return { applied, via };
}
