// Rule-based Persian emotion detection — no AI model involved.
import type { Expression, Pose } from '../types';

const FA_EMOTION_WORDS: [Expression, string[]][] = [
  ['happy', ['خوشحال', 'شاد', 'ذوق', 'هیجان', 'با لبخند', 'لبخند']],
  ['laugh', ['می‌خنده', 'میخنده', 'خندان', 'با خنده', 'خنده']],
  ['sad', ['غمگین', 'ناراحت', 'گریان', 'با بغض', 'بغض', 'دلگیر', 'افسرده']],
  ['angry', ['عصبانی', 'خشمگین', 'با عصبانیت', 'داد می‌زنه', 'فریاد']],
  ['surprised', ['متعجب', 'با تعجب', 'شوکه', 'حیرت', 'تعجب']],
  ['scared', ['ترسیده', 'با ترس', 'وحشت', 'لرزان', 'ترس']],
  ['thinking', ['متفکر', 'فکر', 'در فکر', 'با تردید']],
  ['suspicious', ['مشکوک', 'با شک', 'بدگمان']],
  ['shy', ['خجالتی', 'با خجالت', 'شرمنده', 'خجالت']],
  ['worried', ['نگران', 'مضطرب', 'استرس', 'با نگرانی']],
  ['determined', ['مصمم', 'قاطع', 'جدی', 'با اطمینان']],
  ['sleepy', ['خواب‌آلود', 'خسته', 'خمیازه']],
  ['neutral', ['آروم', 'معمولی', 'زمزمه', 'آهسته']],
];

const EN_EMOTIONS: Expression[] = ['neutral', 'happy', 'laugh', 'sad', 'angry', 'surprised', 'scared', 'thinking', 'suspicious', 'shy', 'worried', 'determined', 'sleepy'];

export function emotionFromNote(note: string): Expression | undefined {
  const n = note.trim().toLowerCase();
  const en = EN_EMOTIONS.find((e) => n === e || n.startsWith(e));
  if (en) return en;
  for (const [e, words] of FA_EMOTION_WORDS) if (words.some((w) => n.includes(w))) return e;
  return undefined;
}

// lexical cues inside the spoken line itself
const CUES: [Expression, RegExp, number][] = [
  ['laugh', /(هه+ه|ها ?ها|قاه|خخخ|😂)/, 0.9],
  ['scared', /(کمک|نجاتم|می‌ترسم|میترسم|ترسیدم|وای نه|نه، نه|نه نه|فرار)/, 0.8],
  ['angry', /(بس کن|ساکت|دیگه بسه|چطور جرئت|دزد|لعنت|عصبانی|بی‌انصاف|برو بیرون)/, 0.75],
  ['sad', /(متاسفم|متأسفم|دلم تنگ|گریه|تنها|از دست دادم|رفت\b|دیگه برنمی‌گرد|آخ|افسوس|حیف)/, 0.65],
  ['surprised', /(وای|واقعاً|واقعا\?|چی\?!|چی؟!|عجب|امکان نداره|باورم نمی‌شه|باورم نمیشه|جدی\?|جدی؟|\?!|؟!)/, 0.7],
  ['happy', /(هورا|آخ جون|عالیه|عالی|چه خوب|خوشحالم|موفق شدیم|آفرین|دوستت دارم|ممنون|مرسی|بالاخره|ایول)/, 0.7],
  ['worried', /(نگرانم|مطمئنی|اگه .*چی|چی کار کنیم|چیکار کنیم|خطر|مواظب|نکنه)/, 0.6],
  ['thinking', /(شاید|یعنی|بذار ببینم|صبر کن|فکر کنم|احتمالاً|احتمالا|هوم+|اممم)/, 0.55],
  ['suspicious', /(از کجا می‌دونی|مطمئنی که|راستشو بگو|دروغ|مشکوک)/, 0.6],
  ['determined', /(باید|حتماً|حتما|قول می‌دم|قول!|من می‌تونم|امروز!|انجامش می‌دم|بریم)/, 0.55],
  ['shy', /(ببخشید|خب\.\.\.|راستش\.\.\.|من\.\.\. )/, 0.45],
];

export function detectEmotion(text: string): { emotion: Expression; intensity: number } {
  let best: Expression = 'neutral'; let score = 0;
  for (const [e, re, w] of CUES) {
    if (re.test(text) && w > score) { best = e; score = w; }
  }
  const excl = (text.match(/[!！]/g) || []).length;
  const q = (text.match(/[?؟]/g) || []).length;
  const ellipsis = /\.\.\.|…/.test(text);
  if (best === 'neutral') {
    if (excl >= 2) { best = 'surprised'; score = 0.6; }
    else if (excl === 1) { best = 'happy'; score = 0.4; }
    else if (q && ellipsis) { best = 'worried'; score = 0.45; }
    else if (q) { best = 'thinking'; score = 0.3; }
    else if (ellipsis) { best = 'thinking'; score = 0.3; }
  }
  const intensity = Math.min(1, score + excl * 0.12 + (text.includes('!!') ? 0.15 : 0));
  return { emotion: best, intensity: intensity || 0.25 };
}

/** gesture that best supports the line */
export function poseFor(text: string, emotion: Expression, idx: number): Pose {
  if (/(اونجا|اینجا|اون|ببین|نگاه کن|این|اینو)/.test(text) && idx % 2 === 0) return 'point';
  if (/(سلام|خداحافظ|بای|هی!)/.test(text)) return 'wave';
  switch (emotion) {
    case 'happy': return idx % 3 === 0 ? 'cheer' : 'talk';
    case 'laugh': return 'cheer';
    case 'sad': return 'sad';
    case 'angry': return idx % 2 ? 'handsHips' : 'point';
    case 'surprised': return 'scared';
    case 'scared': return 'scared';
    case 'thinking': return 'think';
    case 'suspicious': return 'cross';
    case 'worried': return 'think';
    case 'shy': return 'shrug';
    case 'determined': return 'handsHips';
    case 'sleepy': return 'idle';
    default: return idx % 4 === 1 ? 'shrug' : 'talk';
  }
}

export const EMOTION_FA: Record<Expression, string> = {
  neutral: 'معمولی', happy: 'خوشحال', laugh: 'خندان', sad: 'غمگین', angry: 'عصبانی', surprised: 'متعجب',
  scared: 'ترسیده', thinking: 'متفکر', suspicious: 'مشکوک', shy: 'خجالتی', worried: 'نگران', determined: 'مصمم', sleepy: 'خواب‌آلود',
};

/** English delivery instructions handed to the TTS director prompt */
export const EMOTION_DELIVERY: Record<Expression, string> = {
  neutral: 'natural, conversational',
  happy: 'cheerful and bright, smiling while speaking',
  laugh: 'laughing, playful, breathy giggles between words',
  sad: 'sad, soft and slow, a slight tremble, near tears',
  angry: 'angry and sharp, louder, clipped consonants',
  surprised: 'genuinely surprised, rising pitch, quick breath before speaking',
  scared: 'scared, whispered urgency, shaky and fast',
  thinking: 'thoughtful, slower with small hesitations',
  suspicious: 'suspicious, low and measured, slightly teasing',
  shy: 'shy and hesitant, quiet, trailing off',
  worried: 'worried, tense, slightly faster breathing',
  determined: 'determined and confident, firm and steady',
  sleepy: 'sleepy, drowsy, slow with a yawn',
};
