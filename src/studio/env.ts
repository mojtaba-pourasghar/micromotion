// Browser RenderEnv: the same core renderer as the exporter, on HTML canvases.
import type { Project } from '../core/types';
import type { RenderEnv } from '../core/render';
import type { ImageLike } from '../core/characters/draw';
import { api } from './api';

let fontsPromise: Promise<void> | null = null;
export function loadFonts() {
  if (!fontsPromise) {
    const faces: [string, string, string][] = [['Vazirmatn', 'Vazirmatn-Regular', '400'], ['Vazirmatn', 'Vazirmatn-Bold', '700'], ['Vazirmatn', 'Vazirmatn-Black', '900'], ['Lalezar', 'Lalezar', '400']];
    fontsPromise = Promise.all(faces.map(async ([fam, file, weight]) => {
      const f = new FontFace(fam, `url(/fonts/${file}.ttf)`, { weight });
      await f.load(); document.fonts.add(f);
    })).then(() => undefined).catch(() => undefined);
  }
  return fontsPromise;
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
function loadImage(url: string) {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
    imageCache.set(url, p);
  }
  return p;
}

export async function browserEnv(project: Project, ids?: string[]): Promise<RenderEnv> {
  await loadFonts();
  const images = new Map<string, ImageLike>();
  const want = ids ?? project.assets.filter((a) => a.mime.startsWith('image/')).map((a) => a.id);
  await Promise.all(want.map(async (id) => {
    const a = project.assets.find((x) => x.id === id); if (!a || !a.mime.startsWith('image/')) return;
    const img = await loadImage(api.assetUrl(project.id, id));
    if (img) images.set(id, img as unknown as ImageLike);
  }));
  return { createCanvas: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, images };
}
