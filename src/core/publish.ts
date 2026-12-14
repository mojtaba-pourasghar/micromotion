// Platform packaging: Instagram caption, YouTube title/description/chapters/
// tags, Shorts metadata and cover images — all template/rule based.
import type { Character, Project, Timeline } from './types';
import { COVER_SIZES } from './formats';
import { drawRich, font, FONT_DISPLAY, pill, roundRect, stripRich, measureRich } from './text';
import { paintBackground, paintImageBackground, EXT, GROUND_Y } from './scenes/backgrounds';
import { analyzeLocation } from './scenes/locations';
import { drawCharacter, charHeight, hasBody, type ImageLike } from './characters/draw';
import { POSES, EXPRESSIONS, animatePose } from './characters/rig';
import { drawLogo, drawGamepad, type OverlayEnv } from './overlays';
import { FORMATS } from './formats';
import { rgba, shade, toFaDigits, mix } from './util';
import { drawExplainerBackground } from './explainer';

const MOOD_EMOJI: Record<string, string> = { mystery: '🕵️‍♀️🔍', adventure: '🗺️⚡', western: '🤠🌵', happy: '😄✨', upbeat: '🎮🔥', sad: '🥺💧', tense: '😰⚡', calm: '🌙✨', epic: '🚀🌟', none: '🎬' };

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function tagify(s: string) { return '#' + stripRich(s).trim().replace(/[\s‌]+/g, '_').replace(/[^\p{L}\p{N}_]/gu, ''); }

function hookLine(tl: Timeline): string {
  const strong = [...tl.lines].sort((a, b) => b.intensity - a.intensity)[0];
  const q = tl.overlays.find((o) => o.directive.type === 'quiz')?.directive as { question: string } | undefined;
  return q?.question ?? (strong ? stripRich(strong.text) : tl.title);
}

export interface PublishPack {
  instagram: { caption: string; hashtags: string[] };
  youtube: { title: string; description: string; tags: string[]; chapters: { t: number; label: string }[] };
  shorts: { title: string; description: string; tags: string[] };
}

export function buildPublishPack(project: Project, tl: Timeline): PublishPack {
  const st = project.structure;
  const mood = tl.scenes[0]?.mood ?? 'none';
  const emoji = MOOD_EMOJI[mood] ?? '🎬';
  const epLabel = st.episodeLabel.replace('{n}', toFaDigits(tl.episodeNumber));
  const cast = project.characters.filter((c) => tl.lines.some((l) => l.speakerId === c.id) && c.role !== 'narrator');
  const hook = hookLine(tl);
  const locations = [...new Set(tl.scenes.map((s) => s.location))].filter((l) => l !== 'استودیو' && l !== 'صحنه');
  const explainer = project.kind === 'explainer';
  const headlines = tl.overlays.filter((o) => o.directive.type === 'headline').map((o) => stripRich((o.directive as { text: string }).text));

  const hashtags = [...new Set([
    ...st.hashtags.map((h) => (h.startsWith('#') ? h : '#' + h)),
    tagify(st.seriesTitle), tagify(tl.title),
    ...cast.slice(0, 3).map((c) => tagify(c.name)),
    ...(explainer ? ['#معرفی', '#پیشنهاد'] : ['#کارتون', '#قصه']),
  ])].slice(0, 15);

  const summary = explainer
    ? headlines.map((h) => `▫️ ${h}`).join('\n')
    : `${cast.map((c) => c.name).join('، ')}${locations.length ? ` در ${locations.join(' و ')}` : ''}… ${tl.lines.length ? 'ببینید چه اتفاقی می‌افته!' : ''}`;

  const question = tl.overlays.find((o) => o.directive.type === 'quiz') ? 'جوابت رو کامنت کن 👇' : explainer ? 'نظرت رو کامنت کن 👇' : 'به نظرت قسمت بعد چی می‌شه؟ کامنت کن 👇';
  const caption = [
    `${emoji} ${hook}`,
    '',
    `${st.seriesTitle} | ${epLabel}: ${tl.title}`,
    summary,
    '',
    question,
    `🔔 ${st.ctaInstagram}`,
    '',
    hashtags.join(' '),
  ].join('\n');

  // chapters (YouTube requires first at 0:00, ≥3 items, ≥10 s apart)
  const chapters: { t: number; label: string }[] = [];
  const marks = explainer
    ? tl.overlays.filter((o) => o.directive.type === 'headline').map((o) => ({ t: o.start, label: stripRich((o.directive as { text: string }).text) }))
    : tl.scenes.map((s) => ({ t: s.start, label: s.location }));
  for (const m of marks) if (!chapters.length || m.t - chapters[chapters.length - 1].t >= 10) chapters.push({ t: chapters.length ? m.t : 0, label: m.label });
  if (chapters.length && chapters[0].t !== 0) chapters.unshift({ t: 0, label: 'شروع' });
  const validChapters = chapters.length >= 3 ? chapters : [];

  const ytTitle = `${tl.title} | ${st.seriesTitle} - ${epLabel}`.slice(0, 100);
  const tags = [...new Set([st.seriesTitle, tl.title, ...cast.map((c) => c.name), ...st.hashtags.map((h) => h.replace(/^#/, '').replace(/_/g, ' ')), explainer ? 'بررسی' : 'انیمیشن فارسی', 'کارتون'])];
  const description = [
    `${emoji} ${hook}`, '',
    `${st.seriesTitle} — ${epLabel}: ${tl.title}`,
    explainer ? summary : `در این قسمت: ${summary}`, '',
    ...(validChapters.length ? ['⏱ فصل‌ها:', ...validChapters.map((c) => `${fmtTime(c.t)} ${c.label}`), ''] : []),
    `🔔 ${st.ctaYoutube}`, '',
    hashtags.slice(0, 3).join(' '),
  ].join('\n');

  return {
    instagram: { caption, hashtags },
    youtube: { title: ytTitle, description, tags: tags.slice(0, 20), chapters: validChapters },
    shorts: { title: `${hook.slice(0, 70)} #shorts`, description: `${st.seriesTitle} | ${epLabel}\n${question}\n${hashtags.slice(0, 5).join(' ')} #shorts`, tags: tags.slice(0, 12) },
  };
}

// ------------------------------------------------------------------ covers ----
export type CoverKind = keyof typeof COVER_SIZES;

export interface CoverEnv {
  createCanvas: (w: number, h: number) => { getContext(t: '2d'): unknown; width: number; height: number };
  images: Map<string, ImageLike>;
}

export function renderCover(project: Project, tl: Timeline, kind: CoverKind, env: CoverEnv, ctx: CanvasRenderingContext2D) {
  const { width: W, height: H } = COVER_SIZES[kind];
  const u = Math.min(W, H) / 1080;
  const pal = project.palette;
  const portrait = H > W;
  const logo = project.logoAssetId ? env.images.get(project.logoAssetId) ?? null : null;
  const oenv: OverlayEnv = { ctx, W, H, u, fmt: FORMATS[portrait ? 'reel' : 'youtube'], pal, project, logo, subtitleStyle: 'box', customArt: () => undefined };
  ctx.save();

  if (project.kind === 'explainer') {
    drawExplainerBackground({ ctx, W, H, u, pal, project, image: () => null, safeTop: 0, safeBottom: 0 }, 3);
    const imgRef = tl.overlays.find((o) => o.directive.type === 'image')?.directive as { ref: string } | undefined;
    const asset = imgRef ? project.assets.find((a) => a.name === imgRef.ref || a.id === imgRef.ref) : undefined;
    const img = asset ? env.images.get(asset.id) : undefined;
    const cw = portrait ? W * 0.82 : W * 0.46, ch = cw * 0.62;
    const cx = portrait ? W / 2 : W * 0.3, cy = portrait ? H * 0.58 : H * 0.55;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.05);
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 40 * u; ctx.fillStyle = '#fff'; roundRect(ctx, -cw / 2 - 8 * u, -ch / 2 - 8 * u, cw + 16 * u, ch + 16 * u, 30 * u); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.save(); roundRect(ctx, -cw / 2, -ch / 2, cw, ch, 24 * u); ctx.clip();
    if (img) { const s = Math.max(cw / img.width, ch / img.height); ctx.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s); }
    else { const g = ctx.createLinearGradient(-cw / 2, 0, cw / 2, 0); g.addColorStop(0, pal.primary); g.addColorStop(1, pal.secondary); ctx.fillStyle = g; ctx.fillRect(-cw / 2, -ch / 2, cw, ch); drawGamepad(ctx, 0, 0, cw / 260, 'rgba(255,255,255,0.5)'); }
    ctx.restore(); ctx.restore();
    const tx = portrait ? W / 2 : W * 0.74;
    pill(ctx, tx, portrait ? H * 0.12 : H * 0.2, project.structure.headerPill || 'بررسی', 34 * u, pal.accent, '#0d2a2a', { weight: 900 });
    drawRich(ctx, tl.title, { x: tx, y: portrait ? H * 0.22 : H * 0.36, maxW: portrait ? W * 0.86 : W * 0.44, size: (portrait ? 110 : 96) * u, color: '#ffffff', hlColor: pal.accent, weight: 900, lineH: (portrait ? 110 : 96) * u * 1.2, shadow: 'rgba(0,0,0,0.5)' });
    drawLogo(oenv, 30 * u, 30 * u, 70 * u, 1);
    ctx.restore(); return;
  }

  // story cover: first scene background + leading characters + bold title
  const scene = tl.scenes[0];
  const bgCanvas = env.createCanvas(Math.round(EXT.w * 0.5), Math.round(EXT.h * 0.5)); const bx = bgCanvas.getContext('2d') as CanvasRenderingContext2D;
  bx.scale(0.5, 0.5); bx.translate(-EXT.x, -EXT.y);
  const bgAsset = scene ? project.locations[scene.locationKey] : undefined;
  const bgImg = bgAsset ? env.images.get(bgAsset) : undefined;
  if (bgImg) paintImageBackground(bx, bgImg); else paintBackground(bx, analyzeLocation(scene?.location ?? '').preset, scene?.timeOfDay ?? 'day', pal, scene?.seed ?? 1);
  // world → cover transform: frame stage region around ground
  const viewH = portrait ? 1500 : 900;
  const sc = H / viewH; const cx = 960, cy = GROUND_Y - viewH * (portrait ? 0.32 : 0.42);
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(sc, sc); ctx.translate(-cx, -cy);
  ctx.filter = `blur(${4}px)`; ctx.drawImage(bgCanvas as unknown as CanvasImageSource, EXT.x, EXT.y, EXT.w, EXT.h); ctx.filter = 'none';
  ctx.restore();
  ctx.fillStyle = rgba('#000000', 0.25); ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, H * 0.6, 0, W / 2, H * 0.6, Math.max(W, H) * 0.6);
  glow.addColorStop(0, rgba(pal.warm, 0.35)); glow.addColorStop(1, rgba(pal.warm, 0)); ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  const speakers: Character[] = [];
  for (const l of tl.lines) { const c = project.characters.find((x) => x.id === l.speakerId); if (c && hasBody(c) && !speakers.includes(c)) speakers.push(c); }
  const lead = speakers.slice(0, portrait ? 2 : 3);
  const exprs = ['surprised', 'happy', 'suspicious'] as const;
  const poses = ['point', 'scared', 'cross'] as const;
  lead.forEach((c, i) => {
    const big = (portrait ? 1.55 : 1.15) * (i === 0 ? 1.12 : 0.92);
    const H0 = charHeight(c) * big * u * (portrait ? 1 : 0.95);
    const x = portrait ? W * (lead.length === 1 ? 0.5 : i === 0 ? 0.36 : 0.7) : W * [0.27, 0.73, 0.5][i];
    const y = portrait ? H * 0.98 : H * 1.08;
    ctx.save(); ctx.translate(x, y); ctx.scale(big * u * (portrait ? 1.35 : 1.0), big * u * (portrait ? 1.35 : 1.0));
    const pose = poses[i]; const expr = exprs[i];
    drawCharacter(ctx, c, { pose: animatePose(POSES[pose], pose, 0.5, 0, c.seed), poseName: pose, expr: EXPRESSIONS[expr], mouth: i === 0 ? 0.5 : 0, blink: 0, facing: x < W / 2 ? 1 : -1, time: 0.5, talking: 0, bob: 0 });
    ctx.restore(); void H0;
  });

  // title block
  const titleSize = (portrait ? 120 : 112) * u;
  const ty = portrait ? H * 0.2 : H * 0.2;
  const tm = measureRich(ctx, tl.title, titleSize, W * (portrait ? 0.86 : 0.7), 400, FONT_DISPLAY);
  ctx.save();
  drawRich(ctx, tl.title, { x: W / 2, y: ty, maxW: W * (portrait ? 0.86 : 0.7), size: titleSize, color: '#ffffff', hlColor: pal.warm, family: FONT_DISPLAY, weight: 400, lineH: titleSize * 1.15, stroke: { color: shade(pal.primary, -0.55), width: titleSize * 0.16 }, shadow: 'rgba(0,0,0,0.6)' });
  ctx.restore();
  const epLabel = project.structure.episodeLabel.replace('{n}', toFaDigits(tl.episodeNumber));
  pill(ctx, W / 2, ty + tm.lines * titleSize * 1.15 - titleSize * 0.15, `${project.structure.seriesTitle} · ${epLabel}`, 36 * u, pal.primary, '#ffffff', { weight: 900, stroke: mix(pal.primary, '#ffffff', 0.5) });
  drawLogo(oenv, 30 * u, 30 * u, 72 * u, 1);
  ctx.restore();
}
