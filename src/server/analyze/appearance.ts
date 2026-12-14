// Code-only reading of a cartoon character's look from a cut-out (no AI service):
// face = the head's skin patch; around it hair / headscarf; inside it eyes, glasses,
// beard, freckles, blush; below it clothes, trousers and shoes. The result is the
// set of options the procedural rig draws (CharacterLook) plus role / gender / age.
import type { CharacterLook, Role } from '../../core/types';

export interface RGBAImg { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
export interface Appearance {
  ok: boolean;
  faceArea: number; bodyFaces: number; // face size in pixels, body height in face heights (0 = head only)
  skin?: string; hair?: string; grey: boolean; hairStyle: CharacterLook['hairStyle'];
  headwear: CharacterLook['headwear']; headwearColor?: string;
  glasses: boolean; beard: boolean; freckles: boolean; blush: boolean; eyes?: string;
  outfitColor?: string; outfitColor2?: string; pants?: string; shoes?: string; dress: boolean; hood: boolean;
}

type Px = { r: number; g: number; b: number; h: number; s: number; l: number; a: number };
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
function hsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)); let h = 0;
  if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return { h, s, l };
}
export const isSkin = (p: Px) => p.h >= 8 && p.h <= 38 && p.s >= 0.18 && p.s <= 0.78 && p.l >= 0.48 && p.l <= 0.9;
const isDark = (p: Px) => p.l < 0.2;
const cdist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** dominant colour of a pixel set (coarse histogram, then the mean of the winning bin) */
function dominant(ps: Px[], min = 6): { hex: string; rgb: number[]; share: number; s: number; l: number; h: number } | undefined {
  if (ps.length < min) return undefined;
  const bins = new Map<number, Px[]>();
  for (const p of ps) { const k = ((p.r >> 5) << 6) | ((p.g >> 5) << 3) | (p.b >> 5); let v = bins.get(k); if (!v) bins.set(k, (v = [])); v.push(p); }
  const best = [...bins.values()].sort((a, b) => b.length - a.length)[0];
  const m = [0, 0, 0]; for (const p of best) { m[0] += p.r; m[1] += p.g; m[2] += p.b; } for (let i = 0; i < 3; i++) m[i] /= best.length;
  const q = hsl(m[0], m[1], m[2]);
  return { hex: hex(m[0], m[1], m[2]), rgb: m, share: best.length / ps.length, ...q };
}

export function readAppearance(img: RGBAImg): Appearance {
  const { width: w, height: h, data } = img; const n = w * h;
  const P: Px[] = new Array(n);
  for (let k = 0; k < n; k++) { const i = k * 4; const r = data[i], g = data[i + 1], b = data[i + 2]; P[k] = { r, g, b, a: data[i + 3], ...hsl(r, g, b) }; }
  const vis = (k: number) => P[k].a >= 128;
  const none: Appearance = { ok: false, faceArea: 0, bodyFaces: 0, grey: false, hairStyle: 'short', headwear: 'none', glasses: false, beard: false, freckles: false, blush: false, dress: false, hood: false };

  // ---- skin components; the face is the biggest one in the upper part (hands are small, lower)
  const lab = new Int32Array(n).fill(-1); const comps: { id: number; a: number; x0: number; y0: number; x1: number; y1: number }[] = []; const st: number[] = [];
  for (let k = 0; k < n; k++) {
    if (lab[k] >= 0 || !vis(k) || !isSkin(P[k])) continue; const c = { id: comps.length, a: 0, x0: w, y0: h, x1: 0, y1: 0 }; lab[k] = c.id; st.push(k);
    while (st.length) { const j = st.pop()!; const x = j % w, y = (j / w) | 0; c.a++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (const m of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) if (m >= 0 && m < n && lab[m] < 0 && vis(m) && isSkin(P[m])) { lab[m] = c.id; st.push(m); } }
    comps.push(c);
  }
  const big = comps.filter((c) => c.a >= n * 0.004);
  if (!big.length) return none;
  const top = big.filter((c) => (c.y0 + c.y1) / 2 < h * 0.62);
  const head = (top.length ? top : big).sort((a, b) => b.a - a.a)[0];
  // pieces of the same face split by outlines/glasses/blush: merge the skin comps overlapping the head box
  let fx0 = head.x0, fy0 = head.y0, fx1 = head.x1, fy1 = head.y1;
  for (const c of big) if (c !== head && c.x0 < fx1 && c.x1 > fx0 && c.y0 < fy1 + (fy1 - fy0) * 0.15 && c.y1 > fy0 && c.a < head.a * 1.2) { fx0 = Math.min(fx0, c.x0); fx1 = Math.max(fx1, c.x1); fy0 = Math.min(fy0, c.y0); fy1 = Math.max(fy1, c.y1); }
  const fw = fx1 - fx0 + 1, fh = fy1 - fy0 + 1, cx = (fx0 + fx1) / 2;
  const region = (x0: number, y0: number, x1: number, y1: number, f: (p: Px, k: number) => boolean) => {
    const out: Px[] = []; for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(h - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(w - 1, Math.ceil(x1)); x++) { const k = y * w + x; if (vis(k) && f(P[k], k)) out.push(P[k]); } return out;
  };
  const area = (x0: number, y0: number, x1: number, y1: number) => region(x0, y0, x1, y1, () => true).length || 1;

  const skinPx = region(fx0, fy0, fx1, fy1, (p) => isSkin(p));
  const skin = dominant(skinPx);
  const skinRgb = skin?.rgb ?? [230, 180, 140];
  const notSkin = (p: Px) => !isSkin(p) && cdist([p.r, p.g, p.b], skinRgb) > 40;

  // ---- what surrounds the face: hair on top, and on the sides down to the chin = headscarf (or long hair)
  // outlines are dark: read colours from the lighter pixels, unless the hair itself is black
  const topBox = [fx0 - fw * 0.25, fy0 - fh * 0.7, fx1 + fw * 0.25, fy0 + fh * 0.18] as const;
  let topPx = region(...topBox, (p) => notSkin(p) && p.l >= 0.27 && p.l < 0.96);
  if (topPx.length < area(...topBox) * 0.12) topPx = region(...topBox, (p) => notSkin(p) && p.l < 0.96 && p.l > 0.03);
  // painted hair has a strong colour; shading/outline pixels must not win the vote
  const satTop = topPx.filter((p) => p.s > 0.3);
  const topC = satTop.length > topPx.length * 0.3 ? dominant(satTop) : dominant(topPx);
  const sideBand = (left: boolean, y0: number, y1: number) => left ? region(fx0 - fw * 0.3, y0, fx0 + fw * 0.04, y1, (p) => notSkin(p) && !isDark(p)) : region(fx1 - fw * 0.04, y0, fx1 + fw * 0.3, y1, (p) => notSkin(p) && !isDark(p));
  // same material = close colour, or the same hue in light/shadow
  const like = (p: Px, c: { rgb: number[]; h: number; s: number; l: number }) => cdist([p.r, p.g, p.b], c.rgb) < 55 || (c.s > 0.3 && p.s > 0.3 && Math.min(Math.abs(p.h - c.h), 360 - Math.abs(p.h - c.h)) < 16 && Math.abs(p.l - c.l) < 0.3);
  const near = (ps: Px[], c?: { rgb: number[]; h: number; s: number; l: number }) => (c ? ps.filter((p) => like(p, c)).length : 0);
  const sideL = sideBand(true, fy0 + fh * 0.45, fy1), sideR = sideBand(false, fy0 + fh * 0.45, fy1);
  const sideArea = (fw * 0.34) * (fh * 0.55);
  const sideFrac = Math.min(near(sideL, topC), near(sideR, topC)) / sideArea;
  const chin = region(cx - fw * 0.3, fy1, cx + fw * 0.3, fy1 + fh * 0.22, (p) => notSkin(p) && !isDark(p));
  const chinFrac = near(chin, topC) / Math.max(1, chin.length);
  const grey = !!topC && topC.s < 0.16 && topC.l > 0.55;
  const hairy = (c?: { h: number; s: number; l: number }) => !!c && (c.l < 0.42 || (c.h <= 40 && c.s < 0.7 && c.l < 0.6) || (c.h <= 22 && c.s >= 0.45) || (c.s < 0.16 && c.l > 0.55));
  let headwear: CharacterLook['headwear'] = 'none'; let headwearColor: string | undefined; let hairC = topC;
  if (topC && sideFrac > 0.18 && chinFrac > 0.2 && !hairy(topC)) {
    headwear = 'headscarf'; headwearColor = topC.hex;
    // fringe under the scarf: non-skin, non-scarf colour on the forehead
    const fringe = region(fx0 + fw * 0.1, fy0 - fh * 0.05, fx1 - fw * 0.1, fy0 + fh * 0.28, (p) => notSkin(p) && cdist([p.r, p.g, p.b], topC.rgb) > 60 && p.l > 0.08 && p.l < 0.7);
    hairC = dominant(fringe, 4);
  } else if (topC && !hairy(topC) && topC.s > 0.35 && topPx.length) {
    // a saturated block on top that is not hair: a cap / beanie
    const brim = region(fx0 - fw * 0.15, fy0 - fh * 0.1, fx1 + fw * 0.15, fy0 + fh * 0.12, (p) => cdist([p.r, p.g, p.b], topC.rgb) < 50).length / area(fx0 - fw * 0.15, fy0 - fh * 0.1, fx1 + fw * 0.15, fy0 + fh * 0.12);
    if (brim > 0.35) { headwear = 'cap'; headwearColor = topC.hex; const under = region(fx0 - fw * 0.15, fy0, fx1 + fw * 0.15, fy0 + fh * 0.4, (p) => notSkin(p) && cdist([p.r, p.g, p.b], topC.rgb) > 60 && !isDark(p)); hairC = dominant(under, 4); }
  }

  // ---- hair style from the shape of the hair mask
  let hairStyle: CharacterLook['hairStyle'] = 'short';
  if (!hairC) hairStyle = headwear === 'none' ? 'bald' : 'none';
  else if (headwear === 'none') {
    const isHair = (p: Px) => like(p, hairC!);
    // top contour: highest hair pixel per column across the head
    const tops: number[] = [];
    for (let x = Math.floor(fx0 - fw * 0.15); x <= fx1 + fw * 0.15; x++) { let t = -1; if (x < 0 || x >= w) continue; for (let y = Math.max(0, Math.floor(fy0 - fh * 0.9)); y < fy0 + fh * 0.3 && y < h; y++) { const k = y * w + x; if (vis(k) && isHair(P[k])) { t = y; break; } } if (t >= 0) tops.push(t); }
    let peaks = 0; const sm = tops.map((_, i) => tops.slice(Math.max(0, i - 1), i + 2).reduce((a, b) => a + b, 0) / Math.min(3, tops.length));
    const step = Math.max(2, Math.floor(sm.length / 40));
    for (let i = step; i < sm.length - step; i++) if (sm[i] < sm[i - step] - fh * 0.03 && sm[i] < sm[i + step] - fh * 0.03 && sm[i] <= Math.min(...sm.slice(i - step, i + step + 1))) peaks++;
    const hairTop = tops.length ? Math.min(...tops) : fy0;
    // width of hair in the topmost part vs the head: a narrow knob above = bun
    const knobRows = region(fx0 - fw * 0.2, hairTop, fx1 + fw * 0.2, hairTop + fh * 0.18, isHair); const knobW = knobRows.length / Math.max(1, fh * 0.18);
    const sideHairL = near(sideL, hairC), sideHairR = near(sideR, hairC);
    const low = region(fx0 - fw * 0.35, fy1 - fh * 0.1, fx1 + fw * 0.35, fy1 + fh * 0.6, isHair).length / (fw * 1.7 * fh * 0.7);
    if (hairTop < fy0 - fh * 0.42 && knobW < fw * 0.55 && grey) hairStyle = 'bun';
    else if (peaks >= 4) hairStyle = 'spiky';
    else if (low > 0.12 || (sideHairL + sideHairR) / (2 * sideArea) > 0.35) hairStyle = 'long';
    else if (hairTop < fy0 - fh * 0.42 && knobW < fw * 0.55) hairStyle = 'bun';
    else if (peaks >= 2 && grey === false && tops.length && (Math.max(...tops) - hairTop) > fh * 0.25) hairStyle = 'curly';
  }

  // ---- inside the face
  const eyeBand = [fy0 + fh * 0.28, fy0 + fh * 0.62] as const;
  const bridge = region(cx - fw * 0.05, eyeBand[0], cx + fw * 0.05, eyeBand[1], (p) => notSkin(p) && p.l < 0.75).length / area(cx - fw * 0.05, eyeBand[0], cx + fw * 0.05, eyeBand[1]);
  const ringCols = [fx0 + fw * 0.12, fx0 + fw * 0.88];
  const rims = ringCols.map((x) => region(x - fw * 0.04, eyeBand[0], x + fw * 0.04, eyeBand[1], (p) => notSkin(p) && ((p.h >= 30 && p.h <= 60 && p.s > 0.3) || p.l < 0.3)).length / area(x - fw * 0.04, eyeBand[0], x + fw * 0.04, eyeBand[1]));
  const glasses = bridge > 0.12 && Math.min(...rims) > 0.04;
  const irisPx = region(fx0 + fw * 0.1, eyeBand[0], fx1 - fw * 0.1, eyeBand[1], (p) => notSkin(p) && p.l > 0.15 && p.l < 0.6 && p.s > 0.2 && !(p.h >= 30 && p.h <= 60 && p.s > 0.45 && glasses));
  const eyes = dominant(irisPx, 4)?.hex;
  const cheeks = [...region(fx0, fy0 + fh * 0.5, fx0 + fw * 0.35, fy0 + fh * 0.8, () => true), ...region(fx1 - fw * 0.35, fy0 + fh * 0.5, fx1, fy0 + fh * 0.8, () => true)];
  const blush = cheeks.filter((p) => (p.h >= 340 || p.h <= 10) && p.s > 0.3 && p.l > 0.55 && p.l < 0.88).length / Math.max(1, cheeks.length) > 0.03;
  const freckles = cheeks.filter((p) => p.h >= 10 && p.h <= 35 && p.s > 0.25 && p.l < skin!.l - 0.12 && p.l > 0.3).length / Math.max(1, cheeks.length) > 0.01 && cheeks.filter((p) => p.l < 0.2).length / Math.max(1, cheeks.length) < 0.08;
  const beard = !!hairC && region(cx - fw * 0.3, fy0 + fh * 0.75, cx + fw * 0.3, fy1 + fh * 0.1, (p) => cdist([p.r, p.g, p.b], hairC!.rgb) < 50).length / area(cx - fw * 0.3, fy0 + fh * 0.75, cx + fw * 0.3, fy1 + fh * 0.1) > 0.3;

  // ---- body below the head
  const bodyTop = fy1 + fh * 0.12; const bodyFaces = Math.max(0, (h - bodyTop) / fh);
  let outfitColor: string | undefined, outfitColor2: string | undefined, pants: string | undefined, shoes: string | undefined; let dress = false, hood = false;
  if (bodyFaces > 0.8) {
    const torso = region(0, bodyTop, w - 1, bodyTop + fh * 1.3, (p) => notSkin(p) && !isDark(p) && p.l < 0.96 && !(headwearColor && headwear === 'headscarf' && cdist([p.r, p.g, p.b], [parseInt(headwearColor.slice(1, 3), 16), parseInt(headwearColor.slice(3, 5), 16), parseInt(headwearColor.slice(5, 7), 16)]) < 45));
    const o1 = dominant(torso); outfitColor = o1?.hex;
    if (o1) { const rest = torso.filter((p) => cdist([p.r, p.g, p.b], o1.rgb) > 50); const o2 = dominant(rest); outfitColor2 = o2 && o2.share > 0.25 && rest.length > torso.length * 0.12 ? o2.hex : undefined;
      // hood/collar: outfit colour wider than the face right under the chin
      const collar = region(fx0 - fw * 0.3, fy1 - fh * 0.05, fx1 + fw * 0.3, fy1 + fh * 0.25, (p) => cdist([p.r, p.g, p.b], o1.rgb) < 45);
      hood = collar.length / ((fw * 1.6) * (fh * 0.3)) > 0.35; }
    if (bodyFaces > 2) {
      const legs = region(0, h - (h - bodyTop) * 0.32, w - 1, h - (h - bodyTop) * 0.08, (p) => notSkin(p) && p.l < 0.96 && p.l > 0.06);
      const lg = dominant(legs); pants = lg?.hex;
      if (lg && o1 && cdist(lg.rgb, o1.rgb) < 45) dress = true;
      const feet = region(0, h - (h - bodyTop) * 0.07, w - 1, h - 1, (p) => notSkin(p) && p.l > 0.05); shoes = dominant(feet, 4)?.hex;
    }
  }
  return {
    ok: true, faceArea: fw * fh, bodyFaces, skin: skin?.hex, hair: hairC?.hex, grey, hairStyle, headwear, headwearColor,
    glasses, beard, freckles, blush, eyes, outfitColor, outfitColor2, pants, shoes, dress, hood,
  };
}

const rgbOf = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h: string) => hsl(rgbOf(h)[0], rgbOf(h)[1], rgbOf(h)[2]).l;
const sat = (h: string) => hsl(rgbOf(h)[0], rgbOf(h)[1], rgbOf(h)[2]).s;

/** a few readings of the same character (close-ups for the face, full shots for the body) → one look + role */
export function mergeAppearance(list: Appearance[]): { role: Role; gender: 'female' | 'male'; age: number; look: Partial<CharacterLook>; desc: string } | null {
  const ok = list.filter((a) => a.ok); if (!ok.length) return null;
  const face = [...ok].sort((a, b) => b.faceArea - a.faceArea)[0];
  const body = [...ok].sort((a, b) => b.bodyFaces - a.bodyFaces)[0];
  const vote = <T,>(f: (a: Appearance) => T) => { const m = new Map<T, number>(); for (const a of ok) m.set(f(a), (m.get(f(a)) ?? 0) + 1 + (a === face ? 1 : 0)); return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]; };
  const headwear = vote((a) => a.headwear); const grey = vote((a) => a.grey); const hairStyle = vote((a) => a.hairStyle);
  const glasses = vote((a) => a.glasses), beard = vote((a) => a.beard);
  const female = (grey && !beard && hairStyle !== 'bald') || headwear === 'headscarf' || hairStyle === 'long' || hairStyle === 'bun' || hairStyle === 'ponytail';
  const adultBody = body.bodyFaces > 3.6; // cartoon kids are ~2.5–3.3 heads tall below the head, adults more
  const role: Role = grey ? (beard || hairStyle === 'bald' ? 'grandpa' : 'grandma') : adultBody ? (female ? 'woman' : 'man') : female ? 'girl' : 'boy';
  const age = role === 'grandma' || role === 'grandpa' ? 70 : role === 'woman' || role === 'man' ? 38 : 10;
  const pickC = (f: (a: Appearance) => string | undefined, from = ok) => from.map(f).find(Boolean);
  const look: Partial<CharacterLook> = {
    // close-ups are often in shadow: the lightest skin reading is the character's real skin; painted hair is the most saturated reading
    skin: [...ok].filter((a) => a.skin).sort((a, b) => lum(b.skin!) - lum(a.skin!))[0]?.skin,
    hair: grey ? face.hair ?? pickC((a) => a.hair) : [...ok].filter((a) => a.hair).sort((a, b) => sat(b.hair!) - sat(a.hair!))[0]?.hair, hairStyle, headwear,
    ...(headwear !== 'none' ? { headwearColor: pickC((a) => a.headwearColor, [face, ...ok]) } : {}),
    glasses, beard, freckles: face.freckles, blush: face.blush, eyes: face.eyes,
    outfit: body.dress ? 'dress' : body.hood ? 'hoodie' : role === 'grandma' ? 'cardigan' : role === 'grandpa' ? 'coat' : 'shirt',
    outfitColor: body.outfitColor, outfitColor2: body.outfitColor2, pants: body.pants, shoes: body.shoes,
    height: age >= 60 ? 0.95 : age >= 30 ? 1 : 0.74, build: role === 'grandma' || role === 'grandpa' ? 1.08 : 0.94,
  };
  for (const k of Object.keys(look)) if ((look as Record<string, unknown>)[k] === undefined) delete (look as Record<string, unknown>)[k];
  const FA: Record<string, string> = { girl: 'دختر ۱۰ ساله', boy: 'پسر ۱۰ ساله', woman: 'زن', man: 'مرد', grandma: 'مادربزرگ', grandpa: 'پدربزرگ' };
  const desc = [FA[role], headwear === 'headscarf' ? 'روسری' : '', glasses ? 'عینکی' : '', hairStyle === 'spiky' ? 'موی سیخ‌سیخی' : hairStyle === 'bun' ? 'موی جمع‌شده' : ''].filter(Boolean).join('، ');
  return { role, gender: female ? 'female' : 'male', age, look, desc };
}
