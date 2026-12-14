// Classify files of a project repository / folder by path and name (no AI).
import type { AssetKind, Expression } from './types';

export type ImportKind = 'logo' | 'character' | 'background' | 'image' | 'video' | 'script' | 'music' | 'sfx' | 'ambience' | 'palette' | 'ignore';
export interface Classified { kind: ImportKind; name: string; expression?: Expression; talking?: boolean }

const EXPR_WORDS: [RegExp, Expression][] = [
  [/(happy|خوشحال|شاد)/i, 'happy'], [/(laugh|خنده)/i, 'laugh'], [/(sad|غمگین|ناراحت)/i, 'sad'], [/(angry|عصبانی)/i, 'angry'],
  [/(surpris|متعجب|تعجب)/i, 'surprised'], [/(scared|fear|ترس)/i, 'scared'], [/(think|فکر)/i, 'thinking'], [/(suspici|مشکوک)/i, 'suspicious'],
  [/(shy|خجالت)/i, 'shy'], [/(worr|نگران)/i, 'worried'], [/(determin|مصمم)/i, 'determined'], [/(sleep|خواب)/i, 'sleepy'], [/(neutral|normal|عادی|idle)/i, 'neutral'],
];
const IMG = /\.(png|jpe?g|webp|gif)$/i, VID = /\.(mp4|mov|webm|mkv|m4v|avi)$/i, AUD = /\.(wav|mp3|ogg|m4a|aac|flac)$/i, TXT = /\.(txt|md|fountain|fa)$/i;

const base = (p: string) => p.split('/').pop()!.replace(/\.[^.]+$/, '');
const dirs = (p: string) => p.split('/').slice(0, -1).join('/').toLowerCase();

export function classifyPath(path: string, text?: string): Classified {
  const b = base(path); const d = dirs(path); const low = b.toLowerCase();
  if (/(^|\/)(node_modules|\.git|dist|build)(\/|$)/.test(d) || b.startsWith('.')) return { kind: 'ignore', name: b };
  if (/palette|پالت/.test(low) && /\.json$/i.test(path)) return { kind: 'palette', name: b };
  if (IMG.test(path)) {
    if (/(^|[-_ ])(logo|لوگو)/i.test(low) || /logo|لوگو|brand/.test(d)) return { kind: 'logo', name: b };
    if (/(char|شخصیت|cast|actor)/.test(d) || /(^char|شخصیت)/.test(low)) {
      // characters/نیکا/happy.png  or  characters/نیکا-happy-talk.png
      const parts = path.split('/'); const inFolder = parts.length >= 3 && !/(char|شخصیت|cast|actor)/i.test(parts[parts.length - 2]);
      const name = inFolder ? parts[parts.length - 2] : b.split(/[-_]/)[0].replace(/^char(acter)?/i, '') || b;
      const talking = /(talk|open|حرف|دهان)/i.test(low);
      const expression = EXPR_WORDS.find(([re]) => re.test(inFolder ? b : b.slice(name.length)))?.[1] ?? 'neutral';
      return { kind: 'character', name: name.trim(), expression, talking };
    }
    if (/(bg|background|backgrounds|location|locations|env|scene|پس‌زمینه|پس زمینه|محیط|مکان)/.test(d) || /^(bg|background)[-_]/i.test(low)) return { kind: 'background', name: b.replace(/^(bg|background)[-_]/i, '') };
    return { kind: 'image', name: b };
  }
  if (VID.test(path)) return { kind: 'video', name: b };
  if (AUD.test(path)) {
    if (/(sfx|effect|افکت)/.test(d + low)) return { kind: 'sfx', name: b };
    if (/(amb|محیط)/.test(d + low)) return { kind: 'ambience', name: b };
    if (/(music|موسیقی|song)/.test(d + low)) return { kind: 'music', name: b };
    return { kind: 'ignore', name: b };
  }
  if (TXT.test(path)) {
    if (/^(readme|license|changelog)/i.test(low)) return { kind: 'ignore', name: b };
    if (text !== undefined && !looksLikeScript(text)) return { kind: 'ignore', name: b };
    return { kind: 'script', name: b };
  }
  return { kind: 'ignore', name: b };
}

/** a scenario file has dialogue lines, scene headers or cast lines */
export function looksLikeScript(t: string) {
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return false;
  const hits = lines.filter((l) => /^(##|@|عنوان\s*:|\[|>)/.test(l) || /^[^\s:：]{1,24}(\s*\([^)]*\))?\s*[:：]\s*\S/.test(l)).length;
  return hits / lines.length > 0.3;
}

export const IMPORT_FA: Record<ImportKind, string> = { logo: 'لوگو', character: 'شخصیت', background: 'محیط', image: 'تصویر', video: 'کلیپ مرجع', script: 'سناریو', music: 'موسیقی', sfx: 'افکت', ambience: 'صدای محیط', palette: 'پالت', ignore: 'نادیده' };
export const assetKindOf = (k: ImportKind): AssetKind | null => (['logo', 'character', 'background', 'image', 'music', 'sfx', 'ambience'].includes(k) ? (k as AssetKind) : null);
