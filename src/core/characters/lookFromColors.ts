import type { CharacterLook } from '../types';
import { rgbToHsl } from '../../server/analyze/dspx';
import { shade } from '../util';

/** derive procedural look colours from a cut-out's colours (used by the server and by the live preview) */
export function lookFromColors(colors: string[], base: CharacterLook): CharacterLook {
  const info = colors.map((h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const [hh, s, l] = rgbToHsl(r, g, b); return { h, hh, s, l }; });
  const skin = info.find((c) => c.hh >= 10 && c.hh <= 40 && c.s > 0.2 && c.s < 0.75 && c.l > 0.45 && c.l < 0.9);
  const rest = info.filter((c) => c !== skin && c.l > 0.08 && c.l < 0.95);
  const outfit = rest.sort((a, b) => b.s - a.s)[0];
  const hair = rest.filter((c) => c !== outfit).sort((a, b) => a.l - b.l)[0];
  return { ...base, ...(skin ? { skin: skin.h } : {}), ...(outfit ? { outfitColor: outfit.h, outfitColor2: shade(outfit.h, -0.25) } : {}), ...(hair ? { hair: hair.h } : {}) };
}
