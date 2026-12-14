// Location understanding by keyword rules (no AI): picks the procedural
// background preset, ambience, music mood, lighting and an image prompt
// for the optional Cloudflare background generator.
import type { AmbienceKind, MusicMood, TimeOfDay, Weather } from '../types';

export type BgPreset =
  | 'library' | 'room' | 'tavern' | 'desert' | 'town' | 'city' | 'beach' | 'jungle' | 'sea' | 'cave'
  | 'school' | 'kitchen' | 'park' | 'space' | 'studio' | 'mountain';

interface LocRule { re: RegExp; preset: BgPreset; ambience: AmbienceKind; mood: MusicMood; prompt: string; interior: boolean }

const RULES: LocRule[] = [
  { re: /(کتابخانه|کتابخونه|library)/i, preset: 'library', ambience: 'room', mood: 'mystery', interior: true, prompt: 'cozy old library interior, tall wooden bookshelves full of colorful books, reading desk with green banker lamp, warm rug' },
  { re: /(کافه|رستوران|قهوه‌خانه|بار|میخانه|tavern|cafe|سلمانی)/i, preset: 'tavern', ambience: 'cafe', mood: 'western', interior: true, prompt: 'rustic wooden saloon cafe interior, bar counter with shelves of bottles, round wooden tables and chairs, hanging lamps' },
  { re: /(آشپزخانه|آشپزخونه|kitchen)/i, preset: 'kitchen', ambience: 'room', mood: 'happy', interior: true, prompt: 'bright cartoon kitchen interior, tiled wall, wooden cabinets, stove and counter, window with plants' },
  { re: /(کلاس|مدرسه|school|class)/i, preset: 'school', ambience: 'room', mood: 'happy', interior: true, prompt: 'cartoon classroom interior, green chalkboard, wooden desks, colorful posters, big windows' },
  { re: /(اتاق|خانه|خونه|هال|پذیرایی|room|home|house)/i, preset: 'room', ambience: 'room', mood: 'calm', interior: true, prompt: 'cozy cartoon living room interior, window with curtains, sofa, framed pictures, wooden floor with rug' },
  { re: /(غار|گنج|صندوق|cave|treasure)/i, preset: 'cave', ambience: 'wind', mood: 'mystery', interior: true, prompt: 'mysterious dark cave with red-orange glow, hanging vines, old treasure chest glowing in the center' },
  { re: /(کویر|بیابان|صحرا|desert)/i, preset: 'desert', ambience: 'desert', mood: 'western', interior: false, prompt: 'warm cartoon desert landscape, sand dunes, cacti, old wooden ranch gate, big sun' },
  { re: /(روستا|شهرک|میدان|town|village|غرب)/i, preset: 'town', ambience: 'wind', mood: 'western', interior: false, prompt: 'charming cartoon wild-west town square, wooden saloon buildings, small church with tower, mountains behind, dirt ground' },
  { re: /(شهر|خیابان|کوچه|city|street)/i, preset: 'city', ambience: 'city', mood: 'upbeat', interior: false, prompt: 'cartoon city street, colorful buildings with windows, sidewalk, trees, soft sky' },
  { re: /(ساحل|جزیره|beach|island)/i, preset: 'beach', ambience: 'ocean', mood: 'adventure', interior: false, prompt: 'cartoon tropical island beach at sunset, palm tree silhouettes, calm sea with sun reflection, soft sand' },
  { re: /(دریا|اقیانوس|قایق|کشتی|sea|ship|boat)/i, preset: 'sea', ambience: 'storm', mood: 'tense', interior: false, prompt: 'stormy ocean at night seen from a wooden boat deck, big waves, lightning, rain, dramatic sky' },
  { re: /(جنگل|درخت|forest|jungle)/i, preset: 'jungle', ambience: 'forest', mood: 'adventure', interior: false, prompt: 'lush cartoon jungle path, layered tropical trees and big leaves, light rays through canopy' },
  { re: /(پارک|باغ|حیاط|park|garden)/i, preset: 'park', ambience: 'forest', mood: 'happy', interior: false, prompt: 'sunny cartoon park, green grass, round trees, wooden bench, flowers, blue sky with clouds' },
  { re: /(کوه|دره|mountain)/i, preset: 'mountain', ambience: 'wind', mood: 'epic', interior: false, prompt: 'cartoon mountain valley, layered peaks, pine trees, winding path' },
  { re: /(فضا|ستاره|سیاره|space|planet)/i, preset: 'space', ambience: 'none', mood: 'epic', interior: false, prompt: 'cartoon outer space, colorful planets, nebula, stars' },
  { re: /(استودیو|studio|توضیح|بررسی)/i, preset: 'studio', ambience: 'none', mood: 'upbeat', interior: true, prompt: '' },
];

export interface LocationInfo { preset: BgPreset; ambience: AmbienceKind; mood: MusicMood; prompt: string; interior: boolean }

export function analyzeLocation(location: string): LocationInfo {
  const r = RULES.find((x) => x.re.test(location));
  if (r) return { preset: r.preset, ambience: r.ambience, mood: r.mood, prompt: r.prompt, interior: r.interior };
  return { preset: 'room', ambience: 'room', mood: 'calm', prompt: `cartoon scene: ${location}`, interior: true };
}

export function defaultWeather(preset: BgPreset, tod: TimeOfDay): Weather {
  if (preset === 'sea') return 'storm';
  if (preset === 'jungle' && tod === 'night') return 'fireflies';
  if (preset === 'desert') return 'dust';
  if (preset === 'cave') return 'dust';
  return 'clear';
}

export function backgroundPrompt(info: LocationInfo, location: string, tod: TimeOfDay, paletteHint: string) {
  const time = { day: 'daytime', sunset: 'golden sunset light', night: 'night, moonlight and warm lamps', dawn: 'soft dawn light' }[tod];
  return `${info.prompt || location}, ${time}. Flat 2D cartoon animation background, clean vector shapes, soft gradients, children's animated series style, color palette ${paletteHint}, empty scene with no people, no characters, no text, no watermark, wide establishing shot, 16:9`;
}
