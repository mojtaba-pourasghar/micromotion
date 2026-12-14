// The Director: turns a parsed screenplay into a timed Timeline. All shot
// choices, gestures, reactions, transitions, music and SFX placement are
// rule-based and deterministic (same script → same film).
import type {
  CameraMove, Character, CharKey, Directive, Episode, Expression, ParsedScript, Pose, Project, ShotType,
  Timeline, TLAudioCue, TLLine, TLOverlay, TLScene, TLShot, TransitionKind, Weather, MusicMood, StyleProfile,
} from './types';
import { parseScript, lineKey } from './script/parse';
import { poseFor } from './script/emotion';
import { findCharacter } from './script/casting';
import { analyzeLocation, defaultWeather } from './scenes/locations';
import { hasBody } from './characters/draw';
import { hashString, slugify, toFaDigits } from './util';
import { pickWeighted } from './style';
import { stripRich as stripRichSafe } from './text';

export const GAP = 0.22;

/** reading-speed estimate used when no TTS clip exists yet */
export function estimateDuration(text: string, rate = 1) {
  const clean = stripRichSafe(text);
  const words = clean.split(/\s+/).filter(Boolean).length;
  const pauses = (clean.match(/[.!?؟،,…]/g) || []).length;
  return Math.max(1.1, (words * 0.36 + pauses * 0.18 + 0.35) / rate);
}

function wordTimings(text: string, start: number, end: number) {
  const words: { text: string; hl: boolean }[] = [];
  const re = /\*([^*]+)\*|([^*\s]+)/g; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[1]) for (const w of m[1].split(/\s+/).filter(Boolean)) words.push({ text: w, hl: true });
    else words.push({ text: m[2], hl: false });
  }
  const total = words.reduce((a, w) => a + w.text.length + 2, 0) || 1;
  let t = start; const span = end - start;
  return words.map((w) => { const d = span * (w.text.length + 2) / total; const r = { ...w, start: t, end: t + d }; t += d; return r; });
}

const ACTION_POSES: [RegExp, Pose][] = [
  [/(اشاره|نشون می‌ده|نشون میده)/, 'point'], [/(دست تکون|سلام می‌کنه)/, 'wave'], [/(می‌دوه|میدوه|فرار)/, 'run'],
  [/(راه می‌ره|راه میره|قدم می‌زنه|میره سمت|می‌ره سمت|نزدیک می‌شه)/, 'walk'], [/(فکر می‌کنه|متفکر)/, 'think'],
  [/(دست به سینه)/, 'cross'], [/(می‌پره بالا|شادی|هورا)/, 'cheer'], [/(می‌ترسه|جیغ)/, 'scared'], [/(برمی‌داره|نگه می‌داره|دستشه|بغل)/, 'hold'],
];
const ACTION_EXPR: [RegExp, Expression][] = [
  [/(می‌خنده|میخنده|لبخند)/, 'happy'], [/(گریه|غمگین|ناراحت)/, 'sad'], [/(عصبانی)/, 'angry'], [/(تعجب|شوکه)/, 'surprised'], [/(می‌ترسه|ترسیده)/, 'scared'],
];
const ITEMS = ['سکه', 'کتاب', 'نقشه', 'کاغذ', 'نامه', 'چراغ', 'فانوس', 'کلید', 'گوشی', 'لیوان', 'فنجان', 'سبد', 'قیچی', 'یادداشت'];

interface Ctx {
  project: Project;
  chars: Character[];
  t: number;
  tl: Timeline;
  scene: TLScene | null;
  sceneIdx: number;
  pendingCam: { shot: ShotType; target?: string; move?: CameraMove } | null;
  pendingTransition: TransitionKind | null;
  lastShot: ShotType | null;
  repeat: number;
  lineIdx: number;
  flashback: boolean;
  hudOpen: TLOverlay | null;
  panel: number;
  lastMood: MusicMood | null;
  style?: StyleProfile;
}

function key(ctx: Ctx, id: string, k: CharKey) {
  (ctx.tl.charKeys[id] ??= []).push(k);
}

function cue(ctx: Ctx, c: TLAudioCue) { ctx.tl.audio.push(c); }

function addShot(ctx: Ctx, s: Omit<TLShot, 'end'>) {
  const shots = ctx.tl.shots;
  const prev = shots[shots.length - 1];
  if (prev) {
    if (Math.abs(prev.start - s.start) < 0.05) { shots.pop(); }
    else prev.end = s.start;
  }
  shots.push({ ...s, end: s.start + 999 });
  if (ctx.lastShot === s.shot) ctx.repeat++; else { ctx.repeat = 0; ctx.lastShot = s.shot; }
}

function placeCast(ids: string[], chars: Character[]): TLScene['cast'] {
  // groups («میمون‌ها») take more room than one character
  const wts = ids.map((id) => { const c = chars.find((ch) => ch.id === id); return c?.group ? 0.55 * c.group : 1; });
  const total = wts.reduce((a, b) => a + b, 0);
  const n = ids.length;
  const unit = n <= 1 ? 0 : Math.min(n <= 2 ? 420 : 380, 1500 / Math.max(1, total - wts[0] / 2 - wts[n - 1] / 2));
  let acc = 0; const xs = wts.map((w, i) => { const x = acc + (i ? w / 2 : 0); acc = x + w / 2; return x; });
  const mid = (xs[0] + xs[n - 1]) / 2;
  return ids.map((id, i) => {
    const x = 960 + (xs[i] - mid) * unit;
    return { id, x, depth: 0, facing: (x < 960 ? 1 : -1) as 1 | -1 };
  });
}

function speakerOf(ctx: Ctx, name: string) { return findCharacter(ctx.chars, name); }

function chooseShot(ctx: Ctx, line: TLLine, speaker: Character | undefined, listeners: string[], firstInScene: boolean): { shot: ShotType; move: CameraMove; targets: string[]; listener?: string } {
  if (ctx.pendingCam) {
    const pc = ctx.pendingCam; ctx.pendingCam = null;
    const target = pc.target ? findCharacter(ctx.chars, pc.target)?.id : speaker?.id;
    return { shot: pc.shot, move: pc.move ?? 'drift', targets: target ? [target] : ctx.scene!.cast.map((c) => c.id), listener: listeners[0] };
  }
  const all = ctx.scene!.cast.map((c) => c.id);
  if (!speaker || !hasBody(speaker) || !all.includes(speaker.id)) {
    // narration: wide or slow push over the scene
    return { shot: firstInScene ? 'wide' : ctx.lineIdx % 3 === 2 ? 'medium' : 'wide', move: ctx.lineIdx % 2 ? 'push' : 'drift', targets: all.length ? all : [], listener: undefined };
  }
  const seed = hashString(line.key);
  const hot = line.intensity >= 0.7;
  if (firstInScene && all.length > 1) return { shot: 'wide', move: 'push', targets: all };
  if (line.emotion === 'scared' || (line.emotion === 'angry' && hot)) return { shot: 'closeup', move: 'shake', targets: [speaker.id] };
  if (hot && (line.emotion === 'surprised' || line.emotion === 'determined')) return { shot: 'closeup', move: 'punch', targets: [speaker.id] };
  const options: ShotType[] = listeners.length ? ['closeup', 'medium', 'ots', 'closeup', 'two', 'medium'] : ['medium', 'closeup', 'medium', 'low'];
  const dur = line.end - line.start;
  let shot: ShotType; let move: CameraMove;
  if (ctx.style) {
    // learned from reference clips: same shot-size mix and camera habits
    const allowed: ShotType[] = listeners.length ? ['wide', 'two', 'medium', 'ots', 'closeup', 'xcu', 'low'] : ['wide', 'medium', 'closeup', 'xcu', 'low'];
    shot = pickWeighted(ctx.style.scaleWeights, allowed, seed, 'medium');
    if (shot === ctx.lastShot && ctx.repeat >= 1) shot = pickWeighted(ctx.style.scaleWeights, allowed.filter((x) => x !== shot), seed + 7, 'closeup');
    move = pickWeighted(ctx.style.moveWeights, ['static', 'push', 'pull', 'drift', 'panL', 'panR', 'shake'] as const, seed + 3, 'static');
    if (move === 'shake' && line.intensity < 0.6) move = 'drift';
  } else {
    shot = options[seed % options.length];
    if (shot === ctx.lastShot && ctx.repeat >= 1) shot = options[(seed + 1) % options.length];
    move = dur > 4 ? 'push' : seed % 3 === 0 ? 'drift' : 'static';
  }
  if (shot === 'two') return { shot, move, targets: [speaker.id, listeners[0]] };
  if (shot === 'wide') return { shot, move, targets: all };
  return { shot, move, targets: [speaker.id], listener: listeners[0] };
}

function startScene(ctx: Ctx, sc: ParsedScript['scenes'][number], idx: number) {
  const info = analyzeLocation(sc.location);
  const explainer = ctx.project.kind === 'explainer';
  // cast: speakers + enter directives + characters named in actions
  const ids: string[] = [];
  const addId = (name: string) => { const c = speakerOf(ctx, name); if (c && hasBody(c) && !ids.includes(c.id)) ids.push(c.id); };
  for (const it of sc.items) {
    if (it.kind === 'line') addId(it.speaker);
    if (it.kind === 'directive' && (it.directive.type === 'enter' || it.directive.type === 'pose' || it.directive.type === 'item')) addId((it.directive as { who: string }).who);
    if (it.kind === 'action') for (const c of ctx.chars) if (it.text.includes(c.name)) addId(c.name);
  }
  const tod = sc.timeOfDay;
  const scene: TLScene = {
    seed: hashString(sc.location + idx),
    start: ctx.t, end: ctx.t,
    location: sc.location, locationKey: slugify(sc.location),
    timeOfDay: tod,
    weather: sc.weather ?? defaultWeather(info.preset, tod),
    ambience: sc.ambience ?? (explainer ? 'none' : info.ambience),
    mood: sc.mood ?? ctx.style?.mood ?? (explainer ? 'upbeat' : info.mood),
    flashback: ctx.flashback, explainer,
    cast: explainer ? [] : placeCast(ids, ctx.chars),
  };
  if (scene.weather === 'rain' && scene.ambience === 'room') scene.ambience = 'rain';
  if (scene.weather === 'storm') scene.ambience = 'storm';
  ctx.tl.scenes.push(scene);
  ctx.scene = scene; ctx.sceneIdx = idx;
  for (const p of scene.cast) {
    key(ctx, p.id, { t: ctx.t, x: p.x, facing: p.facing, pose: 'idle', expression: 'neutral', visible: true, item: null });
  }
  // hide characters not in this scene
  for (const c of ctx.chars) if (!scene.cast.find((p) => p.id === c.id)) key(ctx, c.id, { t: ctx.t, visible: false });
  const styled = ctx.style && idx > 0 && !ctx.flashback ? pickWeighted(ctx.style.transitionWeights, ['dip', 'fade', 'blur', 'whip', 'zoom', 'cut'] as const, scene.seed, 'dip') : null;
  const transition: TransitionKind = ctx.pendingTransition ?? (idx === 0 ? 'fade' : styled ?? (explainer ? 'stripes' : ctx.flashback ? 'blur' : scene.mood === 'adventure' || scene.mood === 'upbeat' ? 'whip' : 'dip'));
  ctx.pendingTransition = null;
  if (!explainer) addShot(ctx, { start: ctx.t, shot: 'wide', targets: scene.cast.map((c) => c.id), move: 'push', transition });
  else addShot(ctx, { start: ctx.t, shot: 'wide', targets: [], move: 'static', transition });
  if (idx > 0 && transition !== 'cut') cue(ctx, { start: Math.max(0, ctx.t - 0.25), kind: 'sfx', name: 'whoosh', gain: 0.55 });
  if (scene.mood !== ctx.lastMood) { cue(ctx, { start: ctx.t, kind: 'music', name: scene.mood, gain: 0.32 }); ctx.lastMood = scene.mood; }
  cue(ctx, { start: ctx.t, kind: 'ambience', name: scene.ambience, gain: 0.5 });
  if (!explainer) ctx.t += idx === 0 ? 1.0 : 0.6; // establishing beat
}

function applyAction(ctx: Ctx, text: string) {
  const who = ctx.chars.filter((c) => text.includes(c.name));
  if (!who.length) { ctx.t += 0.8; return; }
  const pose = ACTION_POSES.find(([re]) => re.test(text))?.[1];
  const expr = ACTION_EXPR.find(([re]) => re.test(text))?.[1];
  const item = ITEMS.find((i) => text.includes(i));
  const main = who[0];
  const k: CharKey = { t: ctx.t };
  if (pose) k.pose = pose;
  if (expr) k.expression = expr;
  if (item && (pose === 'hold' || /(برمی‌داره|درمیاره|نشون|دستشه|میاره)/.test(text))) k.item = item;
  if (pose === 'walk' || pose === 'run') {
    const p = ctx.scene!.cast.find((c) => c.id === main.id);
    if (p) {
      const dir = /(چپ|left)/.test(text) ? -1 : /(راست|right)/.test(text) ? 1 : p.x < 960 ? 1 : -1;
      key(ctx, main.id, { ...k, facing: dir as 1 | -1, x: p.x });
      const nx = p.x + dir * (pose === 'run' ? 520 : 300);
      key(ctx, main.id, { t: ctx.t + 1.5, x: nx, pose: 'idle' });
      p.x = nx;
      if (pose === 'walk') cue(ctx, { start: ctx.t, kind: 'sfx', name: 'footsteps', gain: 0.35, end: ctx.t + 1.5 });
      addShot(ctx, { start: ctx.t, shot: 'medium', targets: [main.id], move: dir > 0 ? 'panR' : 'panL', transition: 'cut' });
      ctx.t += 1.6; return;
    }
  }
  key(ctx, main.id, k);
  const shot: ShotType = item ? 'insert' : 'medium';
  addShot(ctx, { start: ctx.t, shot, targets: [main.id], move: 'push', transition: 'cut', insert: item });
  if (item && /سکه/.test(item)) cue(ctx, { start: ctx.t + 0.2, kind: 'sfx', name: 'coin', gain: 0.7 });
  ctx.t += 1.4;
}

function applyDirective(ctx: Ctx, d: Directive) {
  const ov = (dur: number, advance: number, extra: Partial<TLOverlay> = {}) => {
    const o: TLOverlay = { start: ctx.t, end: ctx.t + dur, directive: d, ...extra };
    ctx.tl.overlays.push(o); ctx.t += advance; return o;
  };
  const explainer = ctx.project.kind === 'explainer';
  switch (d.type) {
    case 'title': cue(ctx, { start: ctx.t, kind: 'sfx', name: 'sting', gain: 0.6 }); ov(2.8, explainer ? 0.4 : 1.4); break;
    case 'card': cue(ctx, { start: ctx.t, kind: 'sfx', name: 'paper', gain: 0.6 }); ov(2.2, 1.6); break;
    case 'day': cue(ctx, { start: ctx.t, kind: 'sfx', name: 'boom', gain: 0.6 }); ov(2.2, 2.2); break;
    case 'quiz': {
      cue(ctx, { start: ctx.t, kind: 'sfx', name: 'ding', gain: 0.7 });
      for (let i = 0; i < d.seconds; i++) cue(ctx, { start: ctx.t + 0.8 + i, kind: 'sfx', name: 'tick', gain: 0.5 });
      ov(d.seconds + 1.2, d.seconds + 1.2); break;
    }
    case 'sfx': cue(ctx, { start: ctx.t, kind: 'sfx', name: d.name, gain: 0.8 }); break;
    case 'sfxtext': cue(ctx, { start: ctx.t, kind: 'sfx', name: 'pop', gain: 0.6 }); ov(1.4, 0.4); break;
    case 'pause': ctx.t += d.seconds; break;
    case 'cta': cue(ctx, { start: ctx.t, kind: 'sfx', name: 'pop', gain: 0.6 }); ov(3, 2.6); break;
    case 'hud': {
      if (ctx.hudOpen) ctx.hudOpen.end = ctx.t;
      ctx.hudOpen = { start: ctx.t, end: 1e9, directive: d }; ctx.tl.overlays.push(ctx.hudOpen); break;
    }
    case 'note': cue(ctx, { start: ctx.t, kind: 'sfx', name: 'paper', gain: 0.6 }); ov(3.2, 2.6); break;
    case 'camera': ctx.pendingCam = { shot: d.shot, target: d.target, move: d.move }; break;
    case 'pose': { const c = findCharacter(ctx.chars, d.who); if (c) key(ctx, c.id, { t: ctx.t, pose: d.pose }); break; }
    case 'item': { const c = findCharacter(ctx.chars, d.who); if (c) key(ctx, c.id, { t: ctx.t, item: d.item || null }); break; }
    case 'enter': case 'exit': {
      const c = findCharacter(ctx.chars, d.who); if (!c || !ctx.scene) break;
      const p = ctx.scene.cast.find((x) => x.id === c.id); if (!p) break;
      const off = d.side === 'right' ? 2500 : -600;
      if (d.type === 'enter') { key(ctx, c.id, { t: ctx.t, x: off, visible: true, pose: 'walk', facing: off > 960 ? -1 : 1 }); key(ctx, c.id, { t: ctx.t + 1.6, x: p.x, pose: 'idle', facing: p.facing }); }
      else { key(ctx, c.id, { t: ctx.t, pose: 'walk', facing: off > 960 ? 1 : -1 }); key(ctx, c.id, { t: ctx.t + 1.8, x: off, pose: 'idle' }); key(ctx, c.id, { t: ctx.t + 1.85, visible: false }); }
      cue(ctx, { start: ctx.t, kind: 'sfx', name: 'footsteps', gain: 0.35, end: ctx.t + 1.6 });
      addShot(ctx, { start: ctx.t, shot: 'wide', targets: ctx.scene.cast.map((x) => x.id), move: 'drift', transition: 'cut' });
      ctx.t += 1.4; break;
    }
    case 'flashback': ctx.flashback = d.on; ctx.pendingTransition = 'blur'; if (ctx.scene) { ctx.scene.flashback = d.on; } cue(ctx, { start: ctx.t, kind: 'sfx', name: 'shimmer', gain: 0.6 }); break;
    case 'weather': if (ctx.scene) ctx.scene.weather = d.kind as Weather; break;
    case 'music': cue(ctx, { start: ctx.t, kind: 'music', name: d.mood === 'stop' ? 'none' : d.mood, gain: 0.32 }); ctx.lastMood = d.mood === 'stop' ? 'none' : d.mood; break;
    case 'transition': ctx.pendingTransition = d.kind; break;
    case 'highlight': cue(ctx, { start: ctx.t, kind: 'sfx', name: 'ding', gain: 0.5 }); ov(1.8, 0.2); break;
    case 'bigtext': cue(ctx, { start: ctx.t, kind: 'sfx', name: 'boom', gain: 0.6 }); ov(2.4, 1.8); break;
    // ------- explainer blocks
    case 'headline': {
      if (explainer) {
        ctx.panel++;
        if (ctx.tl.overlays.length) { addShot(ctx, { start: ctx.t, shot: 'wide', targets: [], move: 'static', transition: ctx.pendingTransition ?? 'blur' }); ctx.pendingTransition = null; cue(ctx, { start: Math.max(0, ctx.t - 0.2), kind: 'sfx', name: 'whoosh', gain: 0.5 }); }
        ov(1e9, 0.35, { panel: ctx.panel }); break;
      }
      ov(2.5, 1.5); break;
    }
    case 'clear': if (explainer) { ctx.panel++; } break;
    case 'outro': {
      ctx.panel++;
      addShot(ctx, { start: ctx.t, shot: 'wide', targets: [], move: 'static', transition: 'stripes' });
      cue(ctx, { start: ctx.t, kind: 'sfx', name: 'whoosh', gain: 0.5 });
      cue(ctx, { start: ctx.t + 0.9, kind: 'sfx', name: 'confetti', gain: 0.7 });
      ov(1e9, 0.4, { panel: ctx.panel }); break;
    }
    default: {
      // image, tabs, stat, checklist, xlist, compare, badges, rows, toggles, infocard, carousel, chips
      cue(ctx, { start: ctx.t, kind: 'sfx', name: d.type === 'stat' ? 'count' : 'pop', gain: 0.5 });
      ov(1e9, 0.25, { panel: ctx.panel });
    }
  }
}

export interface DirectOptions { voices?: Episode['voices']; style?: StyleProfile }

export function direct(project: Project, episode: Episode, opts: DirectOptions = {}): Timeline {
  const parsed = episode.parsed ?? parseScript(episode.script, project.kind);
  const tl: Timeline = { duration: 0, fps: 30, scenes: [], shots: [], lines: [], overlays: [], charKeys: {}, audio: [], title: parsed.title || episode.title, episodeNumber: parsed.episodeNumber ?? episode.number };
  const ctx: Ctx = { project, chars: project.characters, t: 0, tl, scene: null, sceneIdx: 0, pendingCam: null, pendingTransition: null, lastShot: null, repeat: 0, lineIdx: 0, flashback: false, hudOpen: null, panel: 0, lastMood: null, style: opts.style ?? episode.style ?? project.style };
  const voices = opts.voices ?? episode.voices ?? {};
  const explainer = project.kind === 'explainer';

  parsed.scenes.forEach((sc, si) => {
    startScene(ctx, sc, si);
    const hasTitle = sc.items.some((it) => it.kind === 'directive' && it.directive.type === 'title');
    if (si === 0 && !hasTitle && project.structure.intro === 'titleCard' && !explainer) {
      applyDirective(ctx, { type: 'title', title: project.structure.seriesTitle, subtitle: `${project.structure.episodeLabel.replace('{n}', toFaDigits(tl.episodeNumber))}: ${tl.title}` });
    }
    let firstLine = true;
    sc.items.forEach((it, ii) => {
      if (it.kind === 'directive') return applyDirective(ctx, it.directive);
      if (it.kind === 'action') return applyAction(ctx, it.text);
      // ---- spoken line
      const k = lineKey(si, ii);
      const sp = speakerOf(ctx, it.speaker);
      const v0 = voices[k];
      const v = v0 && (!v0.text || v0.text === it.text) ? v0 : undefined;
      const dur = v?.duration ?? estimateDuration(it.text, sp?.voice.rate ?? 1);
      const start = ctx.t + GAP;
      const line: TLLine = {
        key: k, start, end: start + dur, speakerId: sp?.id ?? null, speakerName: sp?.name ?? it.speaker, text: it.text,
        emotion: it.emotion ?? 'neutral', intensity: it.intensity ?? 0.3, envelope: v?.envelope, voiceAssetId: v?.assetId,
        words: wordTimings(it.text, start, start + dur), narration: !sp || !hasBody(sp) || explainer,
      };
      tl.lines.push(line);
      if (v) cue(ctx, { start, kind: 'voice', name: k, assetId: v.assetId, gain: 1, pitch: sp?.voice.pitch ?? 0 });
      if (!explainer && ctx.scene) {
        const onStage = ctx.scene.cast.map((c) => c.id);
        const listeners = onStage.filter((id) => id !== sp?.id);
        if (sp && onStage.includes(sp.id)) {
          const pose = poseFor(it.text, line.emotion, ctx.lineIdx);
          key(ctx, sp.id, { t: start - 0.15, pose, expression: line.emotion });
          // listeners look at the speaker and react
          const spX = ctx.scene.cast.find((c) => c.id === sp.id)!.x;
          for (const id of listeners) {
            const lx = ctx.scene.cast.find((c) => c.id === id)!.x;
            const react: Expression = line.emotion === 'surprised' || line.emotion === 'scared' ? 'surprised' : line.emotion === 'sad' ? 'sad' : line.emotion === 'laugh' || line.emotion === 'happy' ? 'happy' : line.emotion === 'angry' ? 'worried' : 'neutral';
            key(ctx, id, { t: start + Math.min(0.6, dur * 0.3), facing: spX > lx ? 1 : -1, expression: react, pose: 'idle' });
          }
          // speaker settles after line
          key(ctx, sp.id, { t: start + dur + 0.1, pose: pose === 'cross' || pose === 'think' || pose === 'handsHips' ? pose : 'idle' });
        }
        const choice = chooseShot(ctx, line, sp, listeners, firstLine);
        addShot(ctx, { start: Math.max(ctx.scene.start, start - 0.12), shot: choice.shot, targets: choice.targets, move: choice.move, transition: 'cut', listener: choice.listener });
        if (ctx.style && dur > ctx.style.avgShot * 1.7) {
          // the reference cuts faster than this line is long: cover it with extra angles
          const n = Math.min(4, Math.floor(dur / ctx.style.avgShot));
          for (let j = 1; j < n; j++) {
            const at = start + (dur * j) / n;
            const alt = j % 2 && listeners.length ? { shot: 'closeup' as ShotType, targets: [listeners[(ctx.lineIdx + j) % listeners.length]] } : { shot: (choice.shot === 'closeup' ? 'medium' : 'closeup') as ShotType, targets: sp && onStage.includes(sp.id) ? [sp.id] : choice.targets };
            addShot(ctx, { start: at, shot: alt.shot, targets: alt.targets, move: pickWeighted(ctx.style.moveWeights, ['static', 'push', 'drift'] as const, hashString(k) + j, 'static'), transition: 'cut' });
          }
        }
        if (choice.move === 'punch' || (line.emotion === 'surprised' && line.intensity > 0.7)) cue(ctx, { start: start - 0.05, kind: 'sfx', name: 'hit', gain: 0.45 });
        // reaction shot after strong lines
        if (line.intensity >= 0.75 && listeners.length && ctx.lineIdx % 2 === 0) {
          const r = listeners[ctx.lineIdx % listeners.length];
          addShot(ctx, { start: start + dur + 0.05, shot: 'closeup', targets: [r], move: 'push', transition: 'cut' });
          ctx.t = start + dur + 0.75; ctx.lineIdx++; firstLine = false; return;
        }
      }
      ctx.t = start + dur;
      ctx.lineIdx++; firstLine = false;
    });
    ctx.t += explainer ? 0.2 : 0.5;
    if (ctx.scene) ctx.scene.end = ctx.t;
  });

  // ---------- outro by project structure
  const st = project.structure;
  const hasOutro = tl.overlays.some((o) => o.directive.type === 'outro' || o.directive.type === 'cta');
  if (!hasOutro) {
    if (explainer) applyDirective(ctx, { type: 'outro', title: 'نظرت چیه؟', button: 'کامنت کن' });
    else if (st.outro === 'brandCard') { addShot(ctx, { start: ctx.t, shot: 'wide', targets: ctx.scene?.cast.map((c) => c.id) ?? [], move: 'pull', transition: 'dip' }); cue(ctx, { start: ctx.t, kind: 'sfx', name: 'sting', gain: 0.6 }); tl.overlays.push({ start: ctx.t, end: ctx.t + 4.2, directive: { type: 'outro', title: st.seriesTitle } }); ctx.t += 4.2; }
    else if (st.outro === 'nextPart') { applyDirective(ctx, { type: 'card', text: 'بخش بعدی' }); applyDirective(ctx, { type: 'cta', text: '' }); }
    else applyDirective(ctx, { type: 'cta', text: '' });
  }
  const end = Math.max(ctx.t + (explainer ? 3.5 : 0.4), ...tl.overlays.filter((o) => o.end < 1e8).map((o) => o.end));
  tl.duration = Math.ceil(end * 30) / 30;
  for (const o of tl.overlays) if (o.end > tl.duration) o.end = tl.duration;
  for (const s of tl.scenes) if (s.end <= s.start || s === tl.scenes[tl.scenes.length - 1]) s.end = tl.duration;
  for (let i = 0; i < tl.scenes.length - 1; i++) tl.scenes[i].end = tl.scenes[i + 1].start;
  if (tl.shots.length) tl.shots[tl.shots.length - 1].end = tl.duration;
  for (const k of Object.keys(tl.charKeys)) tl.charKeys[k].sort((a, b) => a.t - b.t);
  tl.audio.sort((a, b) => a.start - b.start);
  return tl;
}
