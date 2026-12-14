// Screenplay parser. Persian-first, forgiving syntax:
//
//   عنوان: پرونده سکه گمشده
//   قسمت: 1
//   @نیکا: دختر ۱۰ ساله، کنجکاو، روسری زرد
//   ## کتابخانه | شب | موسیقی: mystery | محیط: room | هوا: rain
//   [title: پرونده سکه گمشده | دروغی که لو رفت]
//   مادربزرگ (نگران): نه... امکان نداره!
//   > آراد به قفسه اشاره می‌کنه.
//   راوی: اما یکی از این سه نفر حقیقت رو پنهان می‌کرد...
import type {
  AmbienceKind, Directive, MusicMood, ParsedScript, Pose, ProjectKind, ScriptItem, ScriptScene, ShotType, CameraMove,
  TimeOfDay, TransitionKind, Weather,
} from '../types';
import { emotionFromNote, detectEmotion } from './emotion';
import { toEnDigits } from '../util';

const DIRECTIVE_ALIASES: Record<string, Directive['type']> = {
  title: 'title', 'عنوان': 'title', card: 'card', 'کارت': 'card', 'تابلو': 'card', day: 'day', 'روز': 'day',
  quiz: 'quiz', 'سوال': 'quiz', 'سؤال': 'quiz', sfx: 'sfx', 'افکت': 'sfx', 'صدا': 'sfx', sfxtext: 'sfxtext', 'متن‌افکت': 'sfxtext', 'نوشته': 'sfxtext',
  pause: 'pause', 'مکث': 'pause', cta: 'cta', 'دعوت': 'cta', hud: 'hud', 'وضعیت': 'hud', note: 'note', 'یادداشت': 'note',
  camera: 'camera', 'دوربین': 'camera', pose: 'pose', 'ژست': 'pose', item: 'item', 'وسیله': 'item', enter: 'enter', 'ورود': 'enter',
  exit: 'exit', 'خروج': 'exit', flashback: 'flashback', 'فلش‌بک': 'flashback', weather: 'weather', 'هوا': 'weather',
  music: 'music', 'موسیقی': 'music', transition: 'transition', 'ترنزیشن': 'transition', 'انتقال': 'transition', highlight: 'highlight', 'هایلایت': 'highlight',
  bigtext: 'bigtext', 'متن‌بزرگ': 'bigtext', headline: 'headline', 'تیتر': 'headline', image: 'image', 'تصویر': 'image', 'عکس': 'image',
  tabs: 'tabs', 'تب': 'tabs', stat: 'stat', 'آمار': 'stat', 'عدد': 'stat', checklist: 'checklist', 'چک‌لیست': 'checklist', 'تیک': 'checklist',
  xlist: 'xlist', 'ضربدر': 'xlist', compare: 'compare', 'مقایسه': 'compare', badges: 'badges', 'نشان': 'badges', rows: 'rows', 'ردیف': 'rows',
  toggles: 'toggles', 'تنظیمات': 'toggles', 'سوییچ': 'toggles', infocard: 'infocard', 'معرفی': 'infocard', carousel: 'carousel', 'گالری': 'carousel',
  chips: 'chips', 'چیپ': 'chips', clear: 'clear', 'پاک': 'clear', outro: 'outro', 'پایان': 'outro',
};

const SHOTS: Record<string, ShotType> = { wide: 'wide', 'باز': 'wide', medium: 'medium', 'مدیوم': 'medium', closeup: 'closeup', 'کلوزآپ': 'closeup', 'نزدیک': 'closeup', xcu: 'xcu', 'خیلی‌نزدیک': 'xcu', ots: 'ots', 'شانه': 'ots', insert: 'insert', 'اینسرت': 'insert', low: 'low', 'پایین': 'low', two: 'two', 'دونفره': 'two' };
const MOVES: Record<string, CameraMove> = { static: 'static', 'ثابت': 'static', push: 'push', 'زوم‌این': 'push', pull: 'pull', 'زوم‌اوت': 'pull', panl: 'panL', panr: 'panR', 'پن‌چپ': 'panL', 'پن‌راست': 'panR', shake: 'shake', 'لرزش': 'shake', punch: 'punch', 'ضربه': 'punch', drift: 'drift', tilt: 'tilt' };
const POSES: Record<string, Pose> = { idle: 'idle', talk: 'talk', wave: 'wave', 'دست‌تکان': 'wave', point: 'point', 'اشاره': 'point', cross: 'cross', 'دست‌به‌سینه': 'cross', think: 'think', 'فکر': 'think', cheer: 'cheer', 'شادی': 'cheer', shrug: 'shrug', hold: 'hold', 'نگه‌داشتن': 'hold', walk: 'walk', 'راه‌رفتن': 'walk', run: 'run', 'دویدن': 'run', scared: 'scared', 'ترس': 'scared', sad: 'sad', 'غم': 'sad', handships: 'handsHips', 'کمر': 'handsHips', facepalm: 'facepalm' };

export const TIME_WORDS: [RegExp, TimeOfDay][] = [[/(شب|نیمه‌شب|night)/i, 'night'], [/(غروب|عصر|sunset)/i, 'sunset'], [/(سحر|طلوع|صبح زود|dawn)/i, 'dawn'], [/(روز|صبح|ظهر|day)/i, 'day']];
const MOODS: Record<string, MusicMood> = { 'معمایی': 'mystery', mystery: 'mystery', 'ماجراجویی': 'adventure', adventure: 'adventure', 'شاد': 'happy', happy: 'happy', 'غمگین': 'sad', sad: 'sad', 'هیجانی': 'tense', tense: 'tense', 'وسترن': 'western', western: 'western', 'آرام': 'calm', calm: 'calm', 'حماسی': 'epic', epic: 'epic', 'پرانرژی': 'upbeat', upbeat: 'upbeat', none: 'none', 'بدون': 'none' };
const AMBS: Record<string, AmbienceKind> = { 'باران': 'rain', rain: 'rain', 'طوفان': 'storm', storm: 'storm', 'باد': 'wind', wind: 'wind', 'شب': 'night', night: 'night', 'اتاق': 'room', room: 'room', 'کافه': 'cafe', cafe: 'cafe', 'دریا': 'ocean', ocean: 'ocean', 'جنگل': 'forest', forest: 'forest', 'شهر': 'city', city: 'city', 'آتش': 'fire', fire: 'fire', 'کویر': 'desert', desert: 'desert', none: 'none', 'بدون': 'none' };
const WEATHERS: Record<string, Weather> = { 'باران': 'rain', rain: 'rain', 'طوفان': 'storm', storm: 'storm', 'برف': 'snow', snow: 'snow', 'کرم‌شب‌تاب': 'fireflies', fireflies: 'fireflies', 'گردوخاک': 'dust', dust: 'dust', 'درخشش': 'sparkles', sparkles: 'sparkles', 'صاف': 'clear', clear: 'clear' };
const TRANS: Record<string, TransitionKind> = { cut: 'cut', 'کات': 'cut', fade: 'fade', 'محو': 'fade', dip: 'dip', 'سیاه': 'dip', whip: 'whip', 'شلاقی': 'whip', zoom: 'zoom', 'زوم': 'zoom', iris: 'iris', 'دایره': 'iris', stripes: 'stripes', 'نواری': 'stripes', blur: 'blur', 'تار': 'blur' };

const splitArgs = (s: string) => s.split('|').map((x) => x.trim()).filter((x) => x.length);
const splitList = (s: string) => s.split(/[|،,]/).map((x) => x.trim()).filter(Boolean);

export function parseDirective(name: string, arg: string): Directive | null {
  const type = DIRECTIVE_ALIASES[name.trim().toLowerCase()] ?? DIRECTIVE_ALIASES[name.trim()];
  if (!type) return null;
  const a = splitArgs(arg);
  switch (type) {
    case 'title': return { type, title: a[0] ?? '', subtitle: a[1] };
    case 'card': return { type, text: a[0] ?? '', sub: a[1] };
    case 'day': {
      const m = toEnDigits(arg).match(/(\d+)\D+(\d+)/);
      return { type, n: m ? +m[1] : +toEnDigits(a[0] ?? '1'), total: m ? +m[2] : 7 };
    }
    case 'quiz': return { type, question: a[0] ?? '', seconds: +(toEnDigits(a[1] ?? '3')) || 3 };
    case 'sfx': return { type, name: a[0] ?? 'pop' };
    case 'sfxtext': return { type, text: a[0] ?? '' };
    case 'pause': return { type, seconds: +(toEnDigits(a[0] ?? '1')) || 1 };
    case 'cta': return { type, text: a[0] ?? '' };
    case 'hud': return { type, items: splitList(arg).map((kv) => { const [l, v] = kv.split('='); return { label: (l ?? '').trim(), value: (v ?? '').trim() }; }) };
    case 'note': return { type, text: a[0] ?? '', signer: a[1] };
    case 'camera': {
      const parts = arg.split(/\s+/).filter(Boolean);
      let shot: ShotType = 'medium'; let move: CameraMove | undefined; const rest: string[] = [];
      for (const p of parts) { const k = p.toLowerCase(); if (SHOTS[k]) shot = SHOTS[k]; else if (MOVES[k]) move = MOVES[k]; else rest.push(p); }
      return { type, shot, move, target: rest.join(' ') || undefined };
    }
    case 'pose': {
      const parts = a.length > 1 ? a : arg.split(/\s+/);
      const p = parts[parts.length - 1]; const who = parts.slice(0, -1).join(' ');
      return { type, who, pose: POSES[p.toLowerCase()] ?? 'talk' };
    }
    case 'item': return { type, who: a[0] ?? '', item: a[1] ?? '' };
    case 'enter': case 'exit': return { type, who: a[0] ?? '', side: /راست|right/.test(a[1] ?? '') ? 'right' : 'left' };
    case 'flashback': return { type, on: !/(off|end|پایان|تمام)/.test(arg) };
    case 'weather': return { type, kind: WEATHERS[a[0]?.toLowerCase() ?? ''] ?? 'clear' };
    case 'music': return { type, mood: a[0] === 'stop' || a[0] === 'قطع' ? 'stop' : MOODS[a[0]?.toLowerCase() ?? ''] ?? 'calm' };
    case 'transition': return { type, kind: TRANS[a[0]?.toLowerCase() ?? ''] ?? 'fade' };
    case 'highlight': return { type, label: a[0] ?? '' };
    case 'bigtext': return { type, text: a[0] ?? '' };
    case 'headline': return { type, text: arg.trim() };
    case 'image': return { type, ref: a[0] ?? '', credit: a[1] };
    case 'tabs': {
      const items = splitArgs(arg);
      const active = Math.max(0, items.findIndex((x) => x.startsWith('*')));
      return { type, items: items.map((x) => x.replace(/\*/g, '')), active };
    }
    case 'stat': return { type, value: a[0] ?? '', label: a[1] ?? '' };
    case 'checklist': {
      let title: string | undefined; const items = [...a];
      if (items[0]?.endsWith(':')) title = items.shift()!.slice(0, -1);
      return { type, title, items };
    }
    case 'xlist': return { type, items: a };
    case 'compare': {
      const [l, r] = arg.split('||');
      const side = (s = '') => { const [t, rest] = s.split(':'); return { title: (t ?? '').trim(), items: splitList(rest ?? '') }; };
      return { type, left: side(l), right: side(r) };
    }
    case 'badges': return { type, items: a };
    case 'chips': return { type, items: a };
    case 'rows': return { type, items: a.map((r) => { const [big, title, sub] = r.split(';').map((x) => x.trim()); return { big: big ?? '', title: title ?? '', sub }; }) };
    case 'toggles': return {
      type, items: a.map((r) => {
        const [title, sub, state] = r.split(';').map((x) => x.trim());
        const st = state ?? '';
        return { title: title ?? '', sub, on: /(on|روشن)/i.test(st) && !/(off|خاموش)/i.test(st), lock: /(lock|قفل)/i.test(st) };
      }),
    };
    case 'infocard': return { type, tag: a[0], title: a[1] ?? '', sub: a[2], chips: splitList(a[3] ?? '') };
    case 'carousel': return { type, refs: splitList(arg) };
    case 'clear': return { type };
    case 'outro': return { type, title: a[0] ?? '', button: a[1], pill: a[2] };
  }
  return null;
}

function parseSceneHeader(h: string): ScriptScene {
  const parts = h.split('|').map((p) => p.trim()).filter(Boolean);
  const scene: ScriptScene = { location: parts[0] ?? 'صحنه', timeOfDay: 'day', items: [] };
  for (const p of parts.slice(1).concat([parts[0] ?? ''])) {
    const [k, v] = p.includes(':') ? p.split(':').map((x) => x.trim()) : ['', p];
    const key = k.toLowerCase();
    if (/موسیقی|music/.test(key)) scene.mood = MOODS[v.toLowerCase()] ?? MOODS[v] ?? scene.mood;
    else if (/محیط|ambience/.test(key)) scene.ambience = AMBS[v.toLowerCase()] ?? scene.ambience;
    else if (/هوا|weather/.test(key)) scene.weather = WEATHERS[v.toLowerCase()] ?? scene.weather;
    else if (!k) {
      for (const [re, t] of TIME_WORDS) if (re.test(v)) { if (p !== parts[0] || scene.timeOfDay === 'day') scene.timeOfDay = t; break; }
    }
  }
  // location may contain time words like "کتابخانه، شب"
  const loc = (parts[0] ?? '').split(/[،,]/)[0].trim();
  scene.location = loc || 'صحنه';
  return scene;
}

const LINE_RE = /^([^\s:：][^:：]{0,40}?)\s*(?:\(([^)]*)\))?\s*[:：]\s*(.+)$/;

export function parseScript(src: string, kind: ProjectKind = 'story'): ParsedScript {
  const out: ParsedScript = { title: '', cast: [], scenes: [] };
  let scene: ScriptScene | null = null;
  const ensureScene = () => { if (!scene) { scene = { location: kind === 'explainer' ? 'استودیو' : 'صحنه', timeOfDay: 'day', items: [] }; out.scenes.push(scene); } return scene; };
  const push = (it: ScriptItem) => ensureScene().items.push(it);

  for (const raw of src.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(عنوان|title)\s*[:：]\s*(.+)$/i))) { out.title = m[2].trim(); continue; }
    if ((m = line.match(/^(قسمت|episode)\s*[:：]\s*(.+)$/i))) { out.episodeNumber = +toEnDigits(m[2]) || undefined; continue; }
    if ((m = line.match(/^@([^:：]+)[:：]\s*(.*)$/))) { out.cast.push({ name: m[1].trim(), description: m[2].trim() }); continue; }
    if ((m = line.match(/^#{1,3}\s*(.+)$/))) {
      const h = m[1].replace(/^(صحنه|scene)\s*\d*\s*[:：-]?\s*/i, '');
      scene = parseSceneHeader(h); out.scenes.push(scene); continue;
    }
    // one or more [directive: args] on a line, with optional trailing text
    if (line.startsWith('[')) {
      const re = /\[\s*(\/?)([^\]:：]+?)\s*(?:[:：]\s*([^\]]*))?\]/g;
      let dm: RegExpExecArray | null; let rest = line;
      while ((dm = re.exec(line))) {
        rest = rest.replace(dm[0], '');
        if (dm[1] === '/' && /flashback|فلش‌بک/i.test(dm[2])) { push({ kind: 'directive', directive: { type: 'flashback', on: false } }); continue; }
        const d = parseDirective(dm[2], dm[3] ?? '');
        if (d) push({ kind: 'directive', directive: d });
      }
      rest = rest.trim();
      if (!rest) continue;
      // fall through with remaining text
      handleText(rest);
      continue;
    }
    handleText(line);
  }

  function handleText(line: string) {
    if (line.startsWith('>') || (line.startsWith('(') && line.endsWith(')'))) {
      push({ kind: 'action', text: line.replace(/^>\s*|^\(|\)$/g, '').trim() });
      return;
    }
    const m = line.match(LINE_RE);
    if (m && m[1].split(/\s+/).length <= 4 && !/[.!؟?]/.test(m[1])) {
      const note = (m[2] ?? '').trim();
      const text = m[3].trim();
      const explicit = note ? emotionFromNote(note) : undefined;
      const det = detectEmotion(text);
      push({ kind: 'line', speaker: m[1].trim(), text, emotion: explicit ?? det.emotion, intensity: explicit ? Math.max(0.6, det.intensity) : det.intensity, delivery: note || undefined });
      return;
    }
    if (kind === 'explainer') {
      const det = detectEmotion(line);
      push({ kind: 'line', speaker: 'راوی', text: line, emotion: det.emotion, intensity: det.intensity });
    } else push({ kind: 'action', text: line });
  }

  if (!out.title) out.title = out.scenes[0]?.items.find((i) => i.kind === 'directive' && i.directive.type === 'title')
    ? ((out.scenes[0].items.find((i) => i.kind === 'directive' && i.directive.type === 'title') as { directive: { title: string } }).directive.title)
    : 'بدون عنوان';
  return out;
}

/** speakers in order of appearance */
export function speakersOf(p: ParsedScript): string[] {
  const s = new Set<string>();
  for (const sc of p.scenes) for (const it of sc.items) if (it.kind === 'line') s.add(it.speaker);
  return [...s];
}

export function lineKey(sceneIdx: number, itemIdx: number) { return `s${sceneIdx}i${itemIdx}`; }
