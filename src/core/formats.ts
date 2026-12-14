import type { FormatId, FormatSpec, Palette, ProjectStructure, ProjectKind, CharacterStyle } from './types';

export const FORMATS: Record<FormatId, FormatSpec> = {
  youtube: {
    id: 'youtube', label: 'YouTube · 16:9', width: 1920, height: 1080, fps: 30, maxDuration: 3600,
    safe: { top: 0.05, bottom: 0.06, left: 0.04, right: 0.04 }, cta: 'youtube',
  },
  reel: {
    // Instagram UI covers ~ bottom 20% (caption/buttons) and the right rail.
    id: 'reel', label: 'Instagram Reel · 9:16', width: 1080, height: 1920, fps: 30, maxDuration: 180,
    safe: { top: 0.11, bottom: 0.2, left: 0.06, right: 0.12 }, cta: 'instagram',
  },
  shorts: {
    id: 'shorts', label: 'YouTube Shorts · 9:16', width: 1080, height: 1920, fps: 30, maxDuration: 180,
    safe: { top: 0.1, bottom: 0.18, left: 0.06, right: 0.14 }, cta: 'youtube',
  },
};

export const COVER_SIZES = {
  youtube: { width: 1280, height: 720 },
  instagram: { width: 1080, height: 1920 },
  instagramGrid: { width: 1080, height: 1350 },
  shorts: { width: 1080, height: 1920 },
} as const;

export const PALETTES: Palette[] = [
  { name: 'میکرو بنفش', primary: '#7b5cff', secondary: '#2ad4d9', accent: '#2ad4d9', bg: '#1d1b2e', surface: '#f4f2ff', text: '#ffffff', warm: '#ffc94a' },
  { name: 'غرب وحشی', primary: '#e0a83a', secondary: '#2f5f9e', accent: '#ffcf3f', bg: '#2b1d12', surface: '#f6e7c8', text: '#fff8ea', warm: '#ffb347' },
  { name: 'کتابخانه شب', primary: '#6c4ad6', secondary: '#f2a93b', accent: '#ffd25a', bg: '#1a1530', surface: '#efe6ff', text: '#ffffff', warm: '#ffcf6b' },
  { name: 'جزیره طوفانی', primary: '#e8483b', secondary: '#2a7fff', accent: '#ffd23f', bg: '#0c1a2b', surface: '#f3e8c9', text: '#ffffff', warm: '#ffb04a' },
  { name: 'پاستیلی', primary: '#ff7aa8', secondary: '#7ed6c4', accent: '#ffb547', bg: '#2a2340', surface: '#fff6fb', text: '#ffffff', warm: '#ffd27a' },
  { name: 'جنگل', primary: '#3fa66b', secondary: '#f28c38', accent: '#ffe066', bg: '#10241a', surface: '#eef7e9', text: '#ffffff', warm: '#ffcc66' },
];

export function defaultStructure(kind: ProjectKind, seriesTitle: string): ProjectStructure {
  if (kind === 'explainer') {
    return {
      seriesTitle, episodeLabel: 'قسمت {n}', intro: 'hook', outro: 'question',
      ctaInstagram: 'نظرت رو کامنت کن!', ctaYoutube: 'برای ویدیوهای بعدی سابسکرایب کن!',
      hashtags: ['بررسی_بازی', 'بازی_کودک', 'والدین'], headerPill: 'بررسی',
    };
  }
  return {
    seriesTitle, episodeLabel: 'قسمت {n}', intro: 'titleCard', outro: 'brandCard',
    ctaInstagram: 'برای دیدن بخش بعدی، فالو کنید!', ctaYoutube: 'برای دیدن قسمت بعدی، سابسکرایب کنید!',
    hashtags: ['انیمیشن', 'انیمیشن_فارسی', 'داستان_کودک'],
  };
}

export const STYLE_LABELS: Record<CharacterStyle, string> = {
  toon: 'کارتونی کامل (مثل نیکا)',
  bean: 'لوبیایی/ساده (مثل ویکو)',
  stick: 'آدمک خطی (مثل ریل ۷ روز)',
};
