// Project lifecycle: creation from name/palette/structure, and cast sync —
// characters are designed once per project and reused by every episode.
import type { Character, CharacterStyle, Episode, Palette, Project, ProjectKind, ProjectStructure } from './types';
import { defaultStructure, PALETTES } from './formats';
import { createCharacter, findCharacter } from './script/casting';
import { parseScript, speakersOf } from './script/parse';
import { slugify, uid } from './util';

export interface NewProject {
  name: string;
  kind: ProjectKind;
  palette?: Palette;
  structure?: Partial<ProjectStructure>;
  characterStyle?: CharacterStyle;
  logoText?: string;
  description?: string;
}

export function createProject(p: NewProject): Project {
  const now = new Date().toISOString();
  return {
    id: slugify(p.name) + '-' + uid().slice(-4),
    name: p.name, kind: p.kind, description: p.description ?? '',
    palette: p.palette ?? PALETTES[0],
    structure: { ...defaultStructure(p.kind, p.name), ...(p.structure ?? {}) },
    characterStyle: p.characterStyle ?? 'toon',
    logoText: p.logoText ?? p.name,
    characters: [], assets: [], locations: {},
    createdAt: now, updatedAt: now,
  };
}

/**
 * Ensure every speaker of the script exists as a project character.
 * Existing characters are never redesigned; new ones are cast by rules.
 * Returns the list of newly created characters.
 */
export function syncCast(project: Project, script: string): Character[] {
  const parsed = parseScript(script, project.kind);
  const created: Character[] = [];
  const kids = /کودک|بچه|kids|نیکا|ماجرا/.test(project.description + project.name) || project.characterStyle !== 'stick';
  const decl = new Map(parsed.cast.map((c) => [c.name, c.description]));
  const names = [...new Set([...parsed.cast.map((c) => c.name), ...speakersOf(parsed)])];
  for (const name of names) {
    const existing = findCharacter(project.characters, name);
    if (existing) {
      if (existing.name !== name && !existing.aliases.includes(name) && name.length > 1) existing.aliases.push(name);
      continue;
    }
    if (project.kind === 'explainer' && name === 'راوی') {
      // explainer narrator: a voice only
    }
    const c = createCharacter(name, decl.get(name) ?? '', project.palette, project.characterStyle, project.characters, kids);
    project.characters.push(c); created.push(c);
  }
  if (created.length) project.updatedAt = new Date().toISOString();
  return created;
}

export function newEpisode(project: Project, number: number, title: string, script: string): Episode {
  const now = new Date().toISOString();
  return { id: `ep${number}-${uid().slice(-4)}`, projectId: project.id, number, title, script, voices: {}, createdAt: now, updatedAt: now };
}

export const SAMPLE_STORY = `عنوان: پرونده سکه گمشده
قسمت: 1
@نیکا: دختر ۱۰ ساله، کنجکاو و باهوش، روسری زرد، لباس فیروزه‌ای
@آراد: پسر ۱۱ ساله، شیطون، مو نارنجی، هودی نارنجی
@مادربزرگ: مهربون، با عینک گرد، ژاکت بنفش
@گربه: راوی داستان

## کتابخانه | شب | موسیقی: mystery
مادربزرگ (نگران): نه... امکان نداره! سکه اینجا بود!
نیکا: مادربزرگ، مطمئنی کسی بهش دست نزده؟
مادربزرگ: فقط سه نفر توی کتابخونه بودیم...
گربه: اما یکی از این سه نفر، حقیقت رو پنهان می‌کرد...
[title: پرونده سکه گمشده | دروغی که لو رفت]
آراد: من می‌دونم کار کیه! پشمک سکه رو برداشته!
نیکا (مشکوک): از کجا می‌دونی؟ خودت دیدیش؟
> آراد به قفسه اشاره می‌کنه.
آراد: آره! دیدم که رفت سراغ کتاب مادربزرگ! سکه رو بین صفحه ۳۱ و ۳۲ قایم کرده بود!
نیکا (متعجب): بین صفحه ۳۱ و ۳۲؟!
[quiz: به نظر نیکا چه چیزی فهمیده؟ | 3]
نیکا: صفحه ۳۱ و ۳۲ دو طرف یک برگ هستن. پس چطور ممکنه چیزی رو بین این دوتا صفحه قایم کرده باشی؟
آراد (نگران): من... یعنی... شاید اشتباه یادم مونده!
[sfx: coin]
[sfxtext: جیرینگ!]
آراد (خجالتی): باشه... من برداشتمش! فقط می‌خواستم اول خودم صندوقچه رو باز کنم!
مادربزرگ (خوشحال): آراد جان، کنجکاوی خوبه، اما راستگویی مهم‌تره.
نیکا (خوشحال): و یادت باشه... جزئیات کوچیک، رازهای بزرگ رو لو میدن!
`;

export const SAMPLE_EXPLAINER = `عنوان: بررسی بازی تخیل‌شهر
## استودیو | موسیقی: upbeat
[xlist: بدون مرحله | بدون امتیاز]
یه *بازی* بدون مرحله، بدون *امتیاز*.
[stat: +۱۰۰ میلیون | دانلود در گوگل‌پلی]
که بیشتر از صد میلیون بار *دانلود* شده!
[headline: مرحله نه، *دنیای خودت!*]
[infocard: بررسی بازی | تخیل‌شهر | ساخت یک استودیوی مستقل | اندروید، iOS، مک]
اینجا به‌جای رد کردن مرحله، دنیای خودتو *می‌سازی*.
[headline: نقطه قوت: *آزادی*]
[image: screenshot-1 | تصویر: سازنده بازی]
[chips: تخیل | *نقش‌آفرینی* | قصه‌گویی]
نقش‌آفرینی و *قصه‌گویی* بچه رو تقویت می‌کنه.
[headline: رایگان، *اما نه همه‌اش*]
[compare: رایگان: یک محله، ۳ شخصیت، هدیه هر جمعه || پولی: بقیه محله‌ها، شخصیت‌های بیشتر]
نسخه رایگان فقط *یک محله* داره و بقیه‌ش پولیه.
[headline: برای چند *سالگی*؟]
[badges: App Store 4+ | Google Play 3+]
[rows: ۶ تا ۸ ; گروه هدف اصلی ; برچسب Made for Ages 6-8 | ۳ تا ۵ ; با همراهی والدین ; جابه‌جا کردن وسایل ریز کمی سخته]
اما گروه هدف اصلی *شش تا هشت* ساله‌ست.
[headline: نکته برای *والدین*]
[toggles: فروشگاه بازی ; تنظیمات بزرگترها داخل بازی ; خاموش قفل | خرید درون‌برنامه‌ای ; تنظیمات گوشی ; خاموش قفل]
فروشگاه بازی و خرید *درون‌برنامه‌ای* رو قفل کنید.
[outro: بازی بعدی رو *کدوم* بررسی کنیم؟ | کامنت کن | برای والدین دیگه بفرست]
بازی بعدی رو کدوم بررسی کنیم؟ *کامنت* کنید.
`;
