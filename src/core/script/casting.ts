// Rule-based casting: from a name + short description decide role, age, gender,
// visual design and the TTS voice. Runs once per project; characters persist.
import type { Character, CharacterLook, CharacterStyle, Palette, Role, VoiceSpec } from '../types';
import { hashString, mulberry32, hslToHex, shade, mix, toEnDigits } from '../util';

const FEMALE_NAMES = ['نیکا', 'سارا', 'مریم', 'زهرا', 'فاطمه', 'نازنین', 'یاسمن', 'هستی', 'آیدا', 'ترانه', 'رها', 'باران', 'نیلوفر', 'مهسا', 'الهام', 'شیرین', 'پریا', 'آوا', 'ستاره', 'لیلا', 'مینا', 'نرگس', 'ژینا', 'دینا', 'هلیا', 'آنا', 'سوگند', 'ملیکا', 'رویا', 'پری', 'گلی', 'نسیم', 'کیانا', 'تینا', 'سما', 'ساینا', 'نگار', 'مهتاب', 'آسمان', 'خانم', 'دختر', 'ملکه', 'پرنسس', 'جادوگر'];
const MALE_NAMES = ['آراد', 'علی', 'رضا', 'محمد', 'امیر', 'حسین', 'ویکو', 'سامان', 'کیان', 'آرمان', 'پارسا', 'نیما', 'بردیا', 'سهیل', 'کامران', 'بهرام', 'داریوش', 'کوروش', 'آرش', 'سینا', 'مهدی', 'حامد', 'جواد', 'یوسف', 'زاگو', 'سلمانی', 'آقا', 'پسر', 'شاه', 'شاهزاده', 'کاپیتان', 'ناخدا', 'عمو', 'دایی'];

interface RoleRule { re: RegExp; role: Role; age: number; gender: 'female' | 'male' | 'neutral' }
const ROLE_RULES: RoleRule[] = [
  { re: /(مادربزرگ|مامان ?بزرگ|ننه|مادر بزرگ|بی‌بی)/, role: 'grandma', age: 72, gender: 'female' },
  { re: /(پدربزرگ|بابا ?بزرگ|پدر بزرگ|آقاجون)/, role: 'grandpa', age: 75, gender: 'male' },
  { re: /(راوی|گوینده|narrator)/i, role: 'narrator', age: 35, gender: 'neutral' },
  { re: /(گربه|پیشی|cat)/i, role: 'cat', age: 5, gender: 'neutral' },
  { re: /(سگ|هاپو|dog)/i, role: 'dog', age: 5, gender: 'neutral' },
  { re: /(میمون|monkey)/i, role: 'monkey', age: 5, gender: 'neutral' },
  { re: /(خرگوش|rabbit|bunny)/i, role: 'rabbit', age: 5, gender: 'neutral' },
  { re: /(خرس|bear)/i, role: 'bear', age: 8, gender: 'neutral' },
  { re: /(پرنده|گنجشک|طوطی|جوجه|bird|parrot)/i, role: 'bird', age: 3, gender: 'neutral' },
  { re: /(بچه‌ها|مردم|جمعیت|همه|بچه ها)/, role: 'crowd', age: 20, gender: 'neutral' },
  { re: /(نوزاد|کوچولو|نی‌نی|بچه کوچیک)/, role: 'baby', age: 4, gender: 'neutral' },
  { re: /(دختر ?کوچ|دخترک|دختر بچه)/, role: 'girl', age: 8, gender: 'female' },
  { re: /(پسر ?کوچ|پسرک|پسر بچه)/, role: 'boy', age: 8, gender: 'male' },
  { re: /(نوجوان.*دختر|دختر.*نوجوان)/, role: 'teenGirl', age: 15, gender: 'female' },
  { re: /(نوجوان.*پسر|پسر.*نوجوان)/, role: 'teenBoy', age: 15, gender: 'male' },
  { re: /(مادر|مامان|خانم|زن|خاله|عمه|معلم خانم|ملکه)/, role: 'woman', age: 38, gender: 'female' },
  { re: /(پدر|بابا|آقا|مرد|عمو|دایی|ناخدا|کاپیتان|سلمانی|نگهبان|پادشاه|شاه)/, role: 'man', age: 42, gender: 'male' },
  { re: /(هیولا|ربات|موجود|جن|اژدها|روح)/, role: 'creature', age: 30, gender: 'neutral' },
];

function ageFromText(t: string): number | undefined {
  const m = toEnDigits(t).match(/(\d{1,3})\s*(ساله|سال)/);
  return m ? Number(m[1]) : undefined;
}

export function inferRole(name: string, description = '', kidsSeries = true): { role: Role; age: number; gender: 'female' | 'male' | 'neutral' } {
  const both = `${name} ${description}`;
  const explicitAge = ageFromText(description);
  // the name is the strongest signal ("@گربه: راوی داستان" is a cat that narrates), then the description
  const hit = ROLE_RULES.find((r) => r.re.test(name)) ?? ROLE_RULES.find((r) => r.re.test(description));
  for (const r of hit ? [hit] : []) {
    {
      const age = explicitAge ?? r.age;
      return refineByAge({ role: r.role, age, gender: r.gender }, explicitAge);
    }
  }
  let gender: 'female' | 'male' | 'neutral' = 'neutral';
  if (/دختر|خانم|زن/.test(description) || FEMALE_NAMES.some((n) => name.includes(n))) gender = 'female';
  else if (/پسر|آقا|مرد/.test(description) || MALE_NAMES.some((n) => name.includes(n))) gender = 'male';
  else gender = hashString(name) % 2 ? 'female' : 'male';
  const age = explicitAge ?? (kidsSeries ? 10 : 30);
  const role: Role = age < 13 ? (gender === 'female' ? 'girl' : 'boy') : age < 19 ? (gender === 'female' ? 'teenGirl' : 'teenBoy') : age >= 65 ? (gender === 'female' ? 'grandma' : 'grandpa') : gender === 'female' ? 'woman' : 'man';
  void both;
  return { role, age, gender };
}

function refineByAge(r: { role: Role; age: number; gender: 'female' | 'male' | 'neutral' }, explicit?: number) {
  if (explicit === undefined) return r;
  if (r.role === 'woman' || r.role === 'girl' || r.role === 'teenGirl') r.role = explicit < 13 ? 'girl' : explicit < 19 ? 'teenGirl' : explicit >= 65 ? 'grandma' : 'woman';
  if (r.role === 'man' || r.role === 'boy' || r.role === 'teenBoy') r.role = explicit < 13 ? 'boy' : explicit < 19 ? 'teenBoy' : explicit >= 65 ? 'grandpa' : 'man';
  return r;
}

// ---------------------------------------------------------------- voices ----
// Gemini TTS prebuilt voices grouped by perceived timbre.
export const GEMINI_VOICES: Record<string, { gender: 'female' | 'male'; tone: string }> = {
  Zephyr: { gender: 'female', tone: 'bright' }, Puck: { gender: 'male', tone: 'upbeat' }, Charon: { gender: 'male', tone: 'informative' },
  Kore: { gender: 'female', tone: 'firm' }, Fenrir: { gender: 'male', tone: 'excitable' }, Leda: { gender: 'female', tone: 'youthful' },
  Orus: { gender: 'male', tone: 'firm' }, Aoede: { gender: 'female', tone: 'breezy' }, Callirrhoe: { gender: 'female', tone: 'easy-going' },
  Autonoe: { gender: 'female', tone: 'bright' }, Enceladus: { gender: 'male', tone: 'breathy' }, Iapetus: { gender: 'male', tone: 'clear' },
  Umbriel: { gender: 'male', tone: 'easy-going' }, Algieba: { gender: 'male', tone: 'smooth' }, Despina: { gender: 'female', tone: 'smooth' },
  Erinome: { gender: 'female', tone: 'clear' }, Algenib: { gender: 'male', tone: 'gravelly' }, Rasalgethi: { gender: 'male', tone: 'informative' },
  Laomedeia: { gender: 'female', tone: 'upbeat' }, Achernar: { gender: 'female', tone: 'soft' }, Alnilam: { gender: 'male', tone: 'firm' },
  Schedar: { gender: 'male', tone: 'even' }, Gacrux: { gender: 'female', tone: 'mature' }, Pulcherrima: { gender: 'female', tone: 'forward' },
  Achird: { gender: 'male', tone: 'friendly' }, Zubenelgenubi: { gender: 'male', tone: 'casual' }, Vindemiatrix: { gender: 'female', tone: 'gentle' },
  Sadachbia: { gender: 'male', tone: 'lively' }, Sadaltager: { gender: 'male', tone: 'knowledgeable' }, Sulafat: { gender: 'female', tone: 'warm' },
};

const VOICE_POOLS: Record<Role, { voices: string[]; pitch: number; rate: number; persona: string }> = {
  girl: { voices: ['Leda', 'Laomedeia', 'Autonoe', 'Zephyr'], pitch: 3, rate: 1.03, persona: 'a curious 9-year-old Persian girl with a light, clear, high child voice' },
  boy: { voices: ['Puck', 'Fenrir', 'Sadachbia', 'Achird'], pitch: 3.5, rate: 1.04, persona: 'an energetic 10-year-old Persian boy with a high, playful child voice' },
  teenGirl: { voices: ['Zephyr', 'Aoede', 'Laomedeia'], pitch: 1, rate: 1.02, persona: 'a lively 15-year-old Persian teenage girl' },
  teenBoy: { voices: ['Achird', 'Umbriel', 'Sadachbia'], pitch: 1, rate: 1.02, persona: 'a 15-year-old Persian teenage boy, voice just changed' },
  woman: { voices: ['Kore', 'Despina', 'Erinome', 'Sulafat', 'Callirrhoe'], pitch: 0, rate: 1, persona: 'a warm Persian woman in her late thirties' },
  man: { voices: ['Charon', 'Orus', 'Iapetus', 'Alnilam', 'Algieba'], pitch: 0, rate: 1, persona: 'a Persian man in his forties with a steady voice' },
  grandma: { voices: ['Gacrux', 'Vindemiatrix', 'Sulafat'], pitch: -1, rate: 0.9, persona: 'a kind 72-year-old Persian grandmother, warm, slightly shaky elderly voice' },
  grandpa: { voices: ['Algenib', 'Rasalgethi', 'Schedar'], pitch: -1.5, rate: 0.88, persona: 'a wise 75-year-old Persian grandfather, gravelly and slow elderly voice' },
  baby: { voices: ['Leda', 'Autonoe'], pitch: 5, rate: 1.05, persona: 'a 4-year-old toddler with a tiny, cute voice' },
  narrator: { voices: ['Sadaltager', 'Achernar', 'Charon', 'Despina'], pitch: 0, rate: 1, persona: 'a captivating Persian storyteller narrator, intimate and engaging' },
  cat: { voices: ['Puck', 'Laomedeia'], pitch: 2, rate: 1, persona: 'a witty talking cat, sly and charming' },
  dog: { voices: ['Fenrir', 'Sadachbia'], pitch: 1, rate: 1.05, persona: 'an excited friendly talking dog' },
  crowd: { voices: ['Zubenelgenubi', 'Umbriel'], pitch: 0, rate: 1, persona: 'a group of people speaking together, cheerful crowd' },
  creature: { voices: ['Enceladus', 'Algenib'], pitch: -3, rate: 0.95, persona: 'a mysterious creature with a deep breathy voice' },
  monkey: { voices: ['Puck', 'Fenrir', 'Sadachbia'], pitch: 2.5, rate: 1.08, persona: 'a cheeky, excitable cartoon monkey' },
  rabbit: { voices: ['Laomedeia', 'Leda', 'Puck'], pitch: 3, rate: 1.06, persona: 'a quick, jumpy cartoon rabbit' },
  bear: { voices: ['Algenib', 'Charon', 'Orus'], pitch: -2, rate: 0.92, persona: 'a big gentle cartoon bear with a slow low voice' },
  bird: { voices: ['Autonoe', 'Zephyr', 'Puck'], pitch: 4, rate: 1.1, persona: 'a chirpy little cartoon bird' },
};

export function castVoice(role: Role, gender: 'female' | 'male' | 'neutral', used: Set<string>, seed: number): VoiceSpec {
  const pool = VOICE_POOLS[role];
  let candidates = pool.voices;
  if (role === 'narrator' || role === 'cat' || role === 'creature') {
    if (gender !== 'neutral') candidates = candidates.filter((v) => GEMINI_VOICES[v].gender === gender);
  }
  const free = candidates.filter((v) => !used.has(v));
  const list = free.length ? free : candidates.length ? candidates : pool.voices;
  const voiceName = list[seed % list.length];
  used.add(voiceName);
  return { provider: 'gemini', voiceName, persona: pool.persona, pitch: pool.pitch, rate: pool.rate };
}

// ----------------------------------------------------------------- looks ----
const SKINS = ['#f6d3b3', '#eec19b', '#e0a982', '#c98b62', '#a86b45', '#f3cfae'];
const HAIRS = ['#3b2418', '#5a3420', '#c4562a', '#1f1a17', '#8a5a2b', '#d9a441'];

function colorDist(a: string, b: string) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

export function designLook(role: Role, gender: string, name: string, desc: string, palette: Palette, seed: number): CharacterLook {
  const r = mulberry32(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const hue = Math.floor(r() * 360);
  const outfitColor = pick([palette.primary, palette.secondary, hslToHex(hue, 62, 52), hslToHex((hue + 140) % 360, 55, 48)]);
  const kid = role === 'girl' || role === 'boy' || role === 'baby';
  const elder = role === 'grandma' || role === 'grandpa';
  const look: CharacterLook = {
    skin: pick(SKINS),
    hair: elder ? '#dcdcdc' : pick(HAIRS),
    hairStyle: 'short', headwear: 'none', headwearColor: palette.warm,
    outfit: 'shirt', outfitColor, outfitColor2: shade(outfitColor, -0.25),
    pants: pick(['#3c4f7a', '#2f3b55', '#5a4a3a', '#2e2e3a']), shoes: pick(['#e9e9ef', '#7a4a2a', '#2b2b33']),
    eyes: pick(['#5b3a1e', '#3b6e2f', '#2a5a8a', '#3a2a1a']), glasses: false, beard: false,
    freckles: r() < 0.35 && kid, blush: kid || role === 'grandma' || gender === 'female',
    height: 1, build: 1, headColor: pick(['#f2d0b0', '#ef6b5b', '#5aa0e6', '#f1c84b']),
  };
  switch (role) {
    case 'girl': Object.assign(look, { hairStyle: pick(['long', 'ponytail', 'curly']), outfit: pick(['dress', 'hoodie', 'cardigan']), height: 0.74, build: 0.92 }); break;
    case 'boy': Object.assign(look, { hairStyle: pick(['spiky', 'short', 'curly']), outfit: pick(['hoodie', 'shirt', 'stripes']), height: 0.76, build: 0.95 }); break;
    case 'baby': Object.assign(look, { hairStyle: 'short', outfit: 'shirt', height: 0.55, build: 1.05 }); break;
    case 'teenGirl': Object.assign(look, { hairStyle: pick(['long', 'ponytail']), outfit: pick(['hoodie', 'cardigan']), height: 0.92, build: 0.9 }); break;
    case 'teenBoy': Object.assign(look, { hairStyle: pick(['spiky', 'short']), outfit: pick(['hoodie', 'shirt']), height: 0.95, build: 0.95 }); break;
    case 'woman': Object.assign(look, { hairStyle: pick(['long', 'bun', 'ponytail']), outfit: pick(['dress', 'cardigan', 'coat']), height: 0.98, build: 0.95 }); break;
    case 'man': Object.assign(look, { hairStyle: pick(['short', 'curly', 'bald']), outfit: pick(['shirt', 'coat', 'suit', 'apron']), height: 1.05, build: 1.1, beard: r() < 0.45 }); break;
    case 'grandma': Object.assign(look, { hairStyle: 'bun', outfit: 'cardigan', outfitColor: mix(palette.primary, '#6b3fa0', 0.6), height: 0.9, build: 1.05, glasses: true }); break;
    case 'grandpa': Object.assign(look, { hairStyle: 'bald', outfit: 'coat', outfitColor: '#b9a98a', height: 0.95, build: 1, glasses: r() < 0.6, beard: true }); break;
    case 'creature': Object.assign(look, { hairStyle: 'none', outfit: 'coat', outfitColor: '#3b2f55', height: 1.1, build: 1.2, skin: '#8fd18a' }); break;
    default: break;
  }
  // description keywords override
  if (/روسری|حجاب/.test(desc)) look.headwear = 'headscarf';
  if (/کلاه کپ|کپ/.test(desc)) look.headwear = 'cap';
  if (/کلاه حصیری|ماجراجو/.test(desc)) look.headwear = 'strawHat';
  if (/کابوی|کلاه لبه/.test(desc)) look.headwear = 'cowboyHat';
  if (/جادوگر|ساحره/.test(`${name} ${desc}`)) { look.headwear = 'witchHat'; look.headwearColor = '#2a1f3d'; look.outfit = 'dress'; look.outfitColor = '#7a3d8f'; }
  if (/عینک/.test(desc)) look.glasses = true;
  if (/ریش/.test(desc)) look.beard = true;
  if (/پیشبند|آشپز|نانوا/.test(desc)) look.outfit = 'apron';
  if (/هودی|سویشرت/.test(desc)) look.outfit = 'hoodie';
  if (/ژاکت|بافتنی/.test(desc)) look.outfit = 'cardigan';
  if (/کت و شلوار|کراوات/.test(desc)) look.outfit = 'suit';
  else if (/پالتو|\bکت\b/.test(desc)) look.outfit = 'coat';
  if (/دامن|پیراهن بلند|لباس بلند/.test(desc)) look.outfit = 'dress';
  if (/مو ?(فرفری|وزوزی)/.test(desc)) look.hairStyle = 'curly';
  if (/مو ?(سیخ|سیخ‌سیخی)/.test(desc)) look.hairStyle = 'spiky';
  if (/دم ?اسبی/.test(desc)) look.hairStyle = 'ponytail';
  if (/کچل|طاس/.test(desc)) look.hairStyle = 'bald';
  if (/راه ?راه|هندوانه/.test(desc)) look.outfit = 'stripes';
  if (/تاج|ملکه|پادشاه|پرنسس/.test(`${name} ${desc}`)) look.headwear = 'crown';
  if (/مو ?(قرمز|نارنجی)/.test(desc)) look.hair = '#c4562a';
  if (/بور|طلایی/.test(desc)) look.hair = '#d9a441';
  const COLORS: [string, string][] = [['زرد', '#f2c230'], ['قرمز', '#e4473b'], ['آبی', '#3a78d8'], ['سبز', '#3fa66b'], ['بنفش', '#7b4bc4'], ['صورتی', '#ff8fb8'], ['نارنجی', '#f28c28'], ['فیروزه', '#25b5a8'], ['مشکی', '#2b2b33'], ['سفید', '#f2f2f2'], ['قهوه', '#7a4a2a'], ['طوسی', '#8a8a96']];
  const colorAfter = (words: string) => {
    // colour within the next two words: «کلاه حصیری آبی»، «روسری زرد»
    const m = desc.match(new RegExp(`(?:${words})\\s*(?:ی)?\\s*([\\p{L}\u200c]+)(?:\\s+([\\p{L}\u200c]+))?`, 'u'));
    if (!m) return undefined;
    for (const w of [m[1], m[2]]) { const c = w && COLORS.find(([cw]) => w.startsWith(cw))?.[1]; if (c) return c; }
    return undefined;
  };
  const outfitC = colorAfter('لباس|هودی|ژاکت|پیراهن|کت|پیشبند|بدن');
  const hatC = colorAfter('روسری|کلاه');
  const hairC = colorAfter('مو');
  if (outfitC) { look.outfitColor = outfitC; look.outfitColor2 = shade(outfitC, -0.25); }
  else for (const [w, c] of COLORS) if (desc.includes(w) && !(hatC && desc.indexOf(w) === desc.search(/روسری|کلاه/) + 6)) { look.outfitColor = c; look.outfitColor2 = shade(c, -0.25); break; }
  if (hatC) look.headwearColor = hatC;
  if (hairC) look.hair = hairC;
  if (outfitC && hatC && look.outfitColor === hatC && outfitC !== hatC) look.outfitColor = outfitC;
  // keep the face readable: never let skin melt into the outfit (outfit wins — it may be user-specified)
  if (look.skin && colorDist(look.skin, look.outfitColor) < 90) {
    look.skin = SKINS.slice().sort((a, b) => colorDist(b, look.outfitColor) - colorDist(a, look.outfitColor))[Math.floor(r() * 2)];
  }
  return look;
}

const CHIP_COLORS = ['#2ab3a6', '#f28c28', '#8a63e8', '#3a8ee6', '#e5487a', '#4caf50', '#d4a017', '#6d7f99'];

export function createCharacter(
  name: string, description: string, palette: Palette, style: CharacterStyle, existing: Character[], kidsSeries = true,
): Character {
  const seed = hashString(name + description);
  const { role, age, gender } = inferRole(name, description, kidsSeries);
  const used = new Set(existing.map((c) => c.voice.voiceName));
  const voice = castVoice(role, gender, used, seed);
  const look = designLook(role, gender, name, description, palette, seed);
  const group = groupSize(name, description, role);
  return {
    ...(group ? { group } : {}),
    id: 'c_' + seed.toString(36),
    name, aliases: [], role, age, gender,
    personality: description,
    color: role === 'narrator' ? '#d9a11a' : CHIP_COLORS[existing.length % CHIP_COLORS.length],
    style, look, voice, seed,
  };
}

const ANIMALS: Role[] = ['cat', 'dog', 'monkey', 'rabbit', 'bear', 'bird'];
/** «میمون‌ها», «گربه‌ها», «۵ تا میمون» → a group drawn as several members speaking as one */
export function groupSize(name: string, description: string, role: Role): number | undefined {
  if (!ANIMALS.includes(role)) return undefined;
  const n = toEnDigits(`${name} ${description}`).match(/(\d+)\s*(تا|عدد|نفر)?\s*(میمون|گربه|سگ|خرگوش|خرس|پرنده|جوجه)/);
  if (n) return Math.max(2, Math.min(7, +n[1]));
  if (/(‌|\s)?(ها|های|ان)$/.test(name.trim()) && name.trim().length > 3) return 4;
  return undefined;
}

export function findCharacter(chars: Character[], name: string): Character | undefined {
  const n = name.trim();
  return chars.find((c) => c.name === n || c.aliases.includes(n)) ?? chars.find((c) => n.includes(c.name) || c.name.includes(n));
}

export const ROLE_FA: Record<Role, string> = {
  girl: 'دختربچه', boy: 'پسربچه', teenGirl: 'دختر نوجوان', teenBoy: 'پسر نوجوان', woman: 'زن', man: 'مرد',
  grandma: 'مادربزرگ', grandpa: 'پدربزرگ', baby: 'کودک خردسال', narrator: 'راوی', cat: 'گربه', dog: 'سگ', crowd: 'جمعیت', creature: 'موجود',
  monkey: 'میمون', rabbit: 'خرگوش', bear: 'خرس', bird: 'پرنده',
};
