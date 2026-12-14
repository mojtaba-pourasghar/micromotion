// Frame compositor. Pure function of (timeline, time, format) → pixels, used
// identically by the Studio preview (browser canvas) and the exporter (Node).
import type { Character, CharKey, Expression, FormatSpec, Pose, Project, SubtitleStyle, Timeline, TLLine, TLScene, TLShot } from './types';
import { FORMATS } from './formats';
import { POSES, EXPRESSIONS, blendPose, animatePose, blinkAt } from './characters/rig';
import { drawCharacter, charHeight, headAnchor, hasBody, type ImageLike } from './characters/draw';
import { paintBackground, paintImageBackground, EXT, GROUND_Y } from './scenes/backgrounds';
import { analyzeLocation } from './scenes/locations';
import { frameShot, applyMove, breathe, transitionAt, type Subject, type View } from './camera';
import { drawWeather, lightningTimes, vignette, flashbackGrade, timeTint, grain } from './fx';
import { drawLogo, drawSubtitle, drawStoryOverlay, subtitleOf, type OverlayEnv } from './overlays';
import { drawExplainerPanel } from './explainer';
import { clamp, ease, hash01, lerp, rgba, shade, toFaDigits, noise1 } from './util';

type Ctx = CanvasRenderingContext2D;
export type AnyCanvas = { width: number; height: number; getContext(type: '2d'): unknown };

export interface RenderEnv {
  createCanvas: (w: number, h: number) => AnyCanvas;
  /** asset id → decoded image */
  images: Map<string, ImageLike>;
}

export interface RenderContext {
  project: Project;
  tl: Timeline;
  fmt: FormatSpec;
  env: RenderEnv;
  /** background cache: key → { sharp, soft, blur } */
  bgCache: Map<string, { sharp: AnyCanvas; soft: AnyCanvas; blur: AnyCanvas }>;
  grainTile: AnyCanvas | null;
  chars: Map<string, Character>;
  lightning: Map<TLScene, number[]>;
  quality: number; // 1 = full, <1 for fast preview
  /** output pixel scale (preview canvases smaller than the format) */
  scale: number;
  sub: SubtitleStyle;
  /** draw subtitles into the picture */
  subtitles: boolean;
}

const BG_SCALE = 0.5;

export function createRenderContext(project: Project, tl: Timeline, fmt: FormatSpec | keyof typeof FORMATS, env: RenderEnv, quality = 1): RenderContext {
  const f = typeof fmt === 'string' ? FORMATS[fmt] : fmt;
  const rc: RenderContext = {
    project, tl, fmt: f, env, bgCache: new Map(), grainTile: null, chars: new Map(project.characters.map((c) => [c.id, c])),
    lightning: new Map(), quality, scale: 1, sub: subtitleOf(project), subtitles: subtitleOf(project).burn,
  };
  for (const s of tl.scenes) rc.lightning.set(s, s.weather === 'storm' ? lightningTimes(s.seed, s.start, s.end) : []);
  // grain tile
  const g = env.createCanvas(256, 256); const gx = g.getContext('2d') as Ctx;
  const img = gx.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i++) { const v = Math.floor(hash01(42, i) * 255); img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  gx.putImageData(img, 0, 0); rc.grainTile = g;
  return rc;
}

// ------------------------------------------------------------ backgrounds ----
function bgFor(rc: RenderContext, scene: TLScene) {
  const assetId = rc.project.locations[scene.locationKey];
  const k = `${scene.locationKey}|${scene.timeOfDay}|${assetId ?? ''}`;
  let c = rc.bgCache.get(k);
  if (c) return c;
  const w = Math.round(EXT.w * BG_SCALE * rc.quality), h = Math.round(EXT.h * BG_SCALE * rc.quality);
  const sharp = rc.env.createCanvas(w, h); const sx = sharp.getContext('2d') as Ctx;
  sx.scale(w / EXT.w, h / EXT.h); sx.translate(-EXT.x, -EXT.y);
  const img = assetId ? rc.env.images.get(assetId) : undefined;
  if (img) paintImageBackground(sx, img);
  else paintBackground(sx, analyzeLocation(scene.location).preset, scene.timeOfDay, rc.project.palette, scene.seed);
  const mk = (px: number) => {
    const cv = rc.env.createCanvas(w, h); const cx = cv.getContext('2d') as Ctx;
    cx.filter = `blur(${px * rc.quality}px)`; cx.drawImage(sharp as unknown as CanvasImageSource, 0, 0); cx.filter = 'none';
    return cv;
  };
  c = { sharp, soft: mk(3), blur: mk(9) };
  rc.bgCache.set(k, c);
  return c;
}

// ------------------------------------------------------------- characters ----
export interface CharFrame { visible: boolean; x: number; facing: 1 | -1; pose: Pose; prevPose: Pose; poseT: number; expression: Expression; item: string | null }

export function charStateAt(keys: CharKey[] | undefined, t: number): CharFrame {
  const st: CharFrame = { visible: false, x: 960, facing: 1, pose: 'idle', prevPose: 'idle', poseT: 1, expression: 'neutral', item: null };
  if (!keys) return st;
  let poseKeyT = -1e9; let lastXKey: CharKey | null = null; let lastXPose: Pose = 'idle';
  for (const k of keys) {
    if (k.t > t) break;
    if (k.visible !== undefined) st.visible = k.visible;
    if (k.x !== undefined) { st.x = k.x; lastXKey = k; lastXPose = k.pose ?? st.pose; }
    if (k.facing !== undefined) st.facing = k.facing;
    if (k.pose !== undefined && k.pose !== st.pose) { st.prevPose = st.pose; st.pose = k.pose; poseKeyT = k.t; }
    if (k.expression !== undefined) st.expression = k.expression;
    if (k.item !== undefined) st.item = k.item;
  }
  st.poseT = clamp((t - poseKeyT) / 0.28);
  // walking: interpolate x towards the next x key
  if (lastXKey && (lastXPose === 'walk' || lastXPose === 'run')) {
    const next = keys.find((k) => k.t > t && k.x !== undefined);
    if (next) st.x = lerp(lastXKey.x!, next.x!, clamp((t - lastXKey.t) / (next.t - lastXKey.t)));
  }
  return st;
}

function mouthAt(line: TLLine | undefined, t: number, seed: number): number {
  if (!line || t < line.start || t > line.end) return 0;
  if (line.envelope?.length) {
    const i = Math.floor((t - line.start) * 50);
    const v = line.envelope[Math.min(line.envelope.length - 1, Math.max(0, i))] ?? 0;
    return clamp(v * 1.6);
  }
  // synthetic syllables when no audio
  const lt = t - line.start;
  const syl = Math.abs(Math.sin(lt * 11 + seed)) * (0.55 + 0.45 * noise1(seed, lt * 4));
  const edge = clamp(lt / 0.08) * clamp((line.end - t) / 0.08);
  return clamp(syl * edge);
}

function subjectsAt(rc: RenderContext, scene: TLScene, t: number): Subject[] {
  return scene.cast.map((p) => {
    const c = rc.chars.get(p.id)!; const st = charStateAt(rc.tl.charKeys[p.id], t); const ha = headAnchor(c);
    return { id: p.id, x: st.x, H: charHeight(c), headY: GROUND_Y + ha.y, headR: ha.r };
  }).filter((s) => charStateAt(rc.tl.charKeys[s.id], t).visible);
}

export function sceneAt(tl: Timeline, t: number): TLScene | undefined {
  let s = tl.scenes[0];
  for (const sc of tl.scenes) if (sc.start <= t + 1e-6) s = sc;
  return s;
}
export function shotAt(tl: Timeline, t: number): TLShot | undefined {
  let s = tl.shots[0];
  for (const sh of tl.shots) if (sh.start <= t + 1e-6) s = sh;
  return s;
}
export const activeLine = (tl: Timeline, t: number) => tl.lines.find((l) => t >= l.start - 0.05 && t <= l.end + 0.15);

export function viewAt(rc: RenderContext, t: number): View {
  const scene = sceneAt(rc.tl, t)!; const shot = shotAt(rc.tl, t)!;
  const aspect = rc.fmt.width / rc.fmt.height;
  const all = subjectsAt(rc, scene, Math.max(shot.start, t));
  const subj = all.filter((s) => shot.targets.includes(s.id));
  let v = frameShot(shot, subj.sort((a, b) => shot.targets.indexOf(a.id) - shot.targets.indexOf(b.id)), all, aspect);
  v = applyMove(v, shot, t, aspect);
  v = breathe(v, t);
  const tr = transitionAt(rc.tl.shots, t);
  if (tr) {
    if (tr.kind === 'whip') v.cx += (tr.side === 'out' ? 1 : -1) * ease.inQuad(tr.p) * v.h * aspect * 0.6;
    if (tr.kind === 'zoom') v.h /= 1 + ease.inQuad(tr.p) * (tr.side === 'out' ? 0.6 : 0.4);
  }
  return v;
}

// ---------------------------------------------------------------- frame ----
export function renderFrame(rc: RenderContext, ctx: Ctx, t: number) {
  const { fmt, tl, project } = rc;
  const W = fmt.width, H = fmt.height; const u = Math.min(W, H) / 1080;
  ctx.save();
  ctx.setTransform(rc.scale, 0, 0, rc.scale, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const scene = sceneAt(tl, t);
  const shot = shotAt(tl, t);
  const logo = project.logoAssetId ? rc.env.images.get(project.logoAssetId) ?? null : null;
  const oenv: OverlayEnv = {
    ctx, W, H, u, fmt, pal: project.palette, project, logo,
    subtitleStyle: rc.sub.style, sub: rc.sub,
    customArt: (c) => customFor(rc, c, false),
  };
  const line = activeLine(tl, t);

  if (!scene || !shot) { ctx.restore(); return; }

  if (scene.explainer) {
    const safeTop = H * fmt.safe.top * 0.75, safeBottom = H * fmt.safe.bottom;
    const outro = drawExplainerPanel({ ctx, W, H, u, pal: project.palette, project, image: (ref) => imageByRef(rc, ref), logo, safeTop, safeBottom }, tl.overlays, t);
    applyTransition(rc, ctx, t, W, H);
    if (line && !outro && rc.subtitles) drawSubtitle(oenv, line, t, project.palette.accent);
    for (const o of tl.overlays) if (o.panel === undefined && t >= o.start && t <= o.end) drawStoryOverlay(oenv, o, t, { title: tl.title, ep: tl.episodeNumber });
    ctx.restore(); return;
  }

  // ---------- world
  const view = viewAt(rc, t);
  const scale = H / view.h;
  const bg = bgFor(rc, scene);
  const blurLevel = shot.shot === 'wide' ? 0 : shot.shot === 'medium' || shot.shot === 'two' || shot.shot === 'low' ? 1 : 2;
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.rotate(view.rot); ctx.scale(scale, scale);
  // background with parallax
  ctx.save();
  const par = 0.88;
  ctx.translate(-(960 + (view.cx - 960) * par), -(540 + (view.cy - 540) * par));
  ctx.translate(960, 540); ctx.scale(1.06, 1.06); ctx.translate(-960, -540);
  const src = blurLevel === 0 ? bg.sharp : blurLevel === 1 ? bg.soft : bg.blur;
  ctx.drawImage(src as unknown as CanvasImageSource, EXT.x, EXT.y, EXT.w, EXT.h);
  ctx.restore();
  ctx.translate(-view.cx, -view.cy);
  // characters
  const order = [...scene.cast].sort((a, b) => a.depth - b.depth);
  for (const p of order) {
    const c = rc.chars.get(p.id); if (!c || !hasBody(c)) continue;
    const st = charStateAt(tl.charKeys[p.id], t);
    if (!st.visible) continue;
    const speaking = line && line.speakerId === c.id && t >= line.start && t <= line.end;
    const mouth = speaking ? mouthAt(line, t, c.seed) : 0;
    let pose = blendPose(POSES[st.prevPose], POSES[st.pose], ease.inOutCubic(st.poseT));
    pose = animatePose(pose, st.pose, t, speaking ? 1 : 0, c.seed);
    const expr = EXPRESSIONS[st.expression];
    const walkBob = st.pose === 'walk' || st.pose === 'run' ? -Math.abs(Math.sin(t * (st.pose === 'run' ? 11 : 7.5))) * 10 : 0;
    const talkBob = speaking ? -Math.abs(Math.sin(t * 6 + c.seed)) * 3 * mouth : 0;
    const dof = shot.shot !== 'wide' && !shot.targets.includes(c.id) && (shot.shot === 'closeup' || shot.shot === 'ots' || shot.shot === 'xcu' || shot.shot === 'medium');
    ctx.save();
    ctx.translate(st.x, GROUND_Y);
    if (dof) { ctx.filter = `blur(${Math.max(1, 6 * scale * rc.quality)}px)`; ctx.globalAlpha = 0.92; }
    drawCharacter(ctx, c, { pose, poseName: st.pose, expr, mouth, blink: blinkAt(t, c.seed), facing: st.facing, item: st.item, time: t, talking: speaking ? 1 : 0, bob: walkBob + talkBob }, customFor(rc, c, mouth > 0.3, st.expression));
    ctx.filter = 'none';
    ctx.restore();
  }
  ctx.restore();

  // ---------- atmosphere & grade
  drawWeather(ctx, scene.weather, W, H, t, scene.seed, rc.lightning.get(scene) ?? []);
  timeTint(ctx, W, H, scene.timeOfDay);
  if (scene.flashback) flashbackGrade(ctx, W, H, t);
  vignette(ctx, W, H, scene.timeOfDay === 'night' ? 0.45 : 0.28);
  grain(ctx, W, H, t, rc.grainTile as unknown as CanvasImageSource, 0.04);
  applyTransition(rc, ctx, t, W, H);

  // ---------- overlays
  const sr = { x: W * fmt.safe.left, y: H * fmt.safe.top };
  const hasOutro = tl.overlays.some((o) => o.directive.type === 'outro' && t >= o.start);
  if (!hasOutro) drawLogo(oenv, sr.x, H > W ? sr.y - 40 * u : sr.y, 64 * u, 0.95);
  const day = [...tl.overlays].reverse().find((o) => o.directive.type === 'day' && o.start <= t)?.directive as { n: number; total: number } | undefined;
  const dayLabel = day ? `روز ${toFaDigits(day.n)} از ${toFaDigits(day.total)}` : undefined;
  for (const o of tl.overlays) {
    if (t < o.start || t > o.end) continue;
    let hl: { x: number; y: number; r: number } | undefined;
    if (o.directive.type === 'highlight') hl = highlightPos(rc, o.directive.label, t, view, W, H);
    drawStoryOverlay(oenv, o, t, { highlight: hl, dayLabel, title: tl.title, ep: tl.episodeNumber });
  }
  if (line && !hasOutro && rc.subtitles) {
    const sp = line.speakerId ? rc.chars.get(line.speakerId) : undefined;
    drawSubtitle(oenv, line, t, sp?.color ?? '#d9a11a');
  }
  ctx.restore();
}

function highlightPos(rc: RenderContext, label: string, t: number, view: View, W: number, H: number) {
  const scene = sceneAt(rc.tl, t)!;
  const c = rc.project.characters.find((ch) => label.includes(ch.name));
  const scale = H / view.h;
  const toScreen = (x: number, y: number) => ({ x: W / 2 + (x - view.cx) * scale, y: H / 2 + (y - view.cy) * scale });
  if (c) {
    const st = charStateAt(rc.tl.charKeys[c.id], t); const ha = headAnchor(c);
    const p = toScreen(st.x, GROUND_Y + ha.y);
    return { ...p, r: ha.r * scale * 1.6 };
  }
  const first = scene.cast[0];
  if (first) { const st = charStateAt(rc.tl.charKeys[first.id], t); const p = toScreen(st.x + 60, GROUND_Y - 250); return { ...p, r: 90 * scale }; }
  return { x: W / 2, y: H / 2, r: 150 };
}

function applyTransition(rc: RenderContext, ctx: Ctx, t: number, W: number, H: number) {
  const tr = transitionAt(rc.tl.shots, t);
  if (!tr) return;
  const p = clamp(tr.p);
  const pal = rc.project.palette;
  switch (tr.kind) {
    case 'fade': case 'dip': ctx.fillStyle = rgba(tr.kind === 'dip' ? '#000000' : '#0a0a12', ease.inOutQuad(p)); ctx.fillRect(0, 0, W, H); break;
    case 'blur': ctx.fillStyle = rgba('#ffffff', 0.55 * ease.inOutQuad(p)); ctx.fillRect(0, 0, W, H); break;
    case 'whip': case 'zoom': {
      ctx.fillStyle = rgba('#ffffff', 0.18 * p); ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = rgba('#ffffff', 0.35 * p); ctx.lineWidth = 3;
      for (let i = 0; i < 26; i++) { const y = hash01(5, i) * H; const len = W * (0.2 + hash01(6, i) * 0.5); const x = hash01(7, i) * W; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.stroke(); }
      break;
    }
    case 'iris': {
      const r = Math.hypot(W, H) * 0.55 * (1 - ease.inOutCubic(p));
      ctx.save(); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(W / 2, H / 2, Math.max(0, r), 0, Math.PI * 2, true); ctx.fill('evenodd'); ctx.restore(); break;
    }
    case 'stripes': {
      const cols = [pal.primary, pal.secondary, '#f4f2ff', shade(pal.primary, -0.3)];
      const k = tr.side === 'out' ? p * p * p : p;
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.5);
      const D = Math.hypot(W, H); const bw = D / 6;
      for (let i = 0; i < 8; i++) {
        const off = (tr.side === 'out' ? (1 - k) : -(1 - k)) * D * (1 + i * 0.08);
        ctx.fillStyle = cols[i % cols.length]; ctx.fillRect(-D / 2 + i * bw - D * 0.1 + off * 0.0, -D / 2 + off, bw + 2, D);
      }
      ctx.restore(); break;
    }
    default: break;
  }
}

// ------------------------------------------------------------------ assets ----
function customFor(rc: RenderContext, c: Character, _talking: boolean, expr: Expression = 'neutral') {
  return customArtFor(rc, c, expr);
}

/** expression-aware custom art lookup */
export function customArtFor(rc: RenderContext, c: Character, expr: Expression) {
  if (!c.custom) return undefined;
  const id = c.custom.expressions[expr] ?? c.custom.expressions.neutral;
  const talk = c.custom.talking?.[expr] ?? c.custom.talking?.neutral;
  return { base: id ? rc.env.images.get(id) : undefined, talk: talk ? rc.env.images.get(talk) : undefined };
}

export function imageByRef(rc: RenderContext, ref: string): ImageLike | null {
  const a = rc.project.assets.find((x) => x.id === ref || x.name === ref || x.file === ref || x.file.endsWith('/' + ref));
  return a ? rc.env.images.get(a.id) ?? null : null;
}

/** asset ids a timeline needs decoded before rendering */
export function requiredImages(project: Project, tl: Timeline): string[] {
  const ids = new Set<string>();
  if (project.logoAssetId) ids.add(project.logoAssetId);
  for (const s of tl.scenes) { const id = project.locations[s.locationKey]; if (id) ids.add(id); }
  for (const c of project.characters) if (c.custom) { Object.values(c.custom.expressions).forEach((v) => v && ids.add(v)); Object.values(c.custom.talking ?? {}).forEach((v) => v && ids.add(v)); }
  for (const o of tl.overlays) {
    const d = o.directive;
    const refs = d.type === 'image' ? [d.ref] : d.type === 'carousel' ? d.refs : [];
    for (const r of refs) { const a = project.assets.find((x) => x.id === r || x.name === r || x.file.endsWith(r)); if (a) ids.add(a.id); }
  }
  return [...ids];
}
