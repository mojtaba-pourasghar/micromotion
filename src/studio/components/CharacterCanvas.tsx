import React, { useEffect, useMemo, useRef } from 'react';
import type { Character, Expression, Project } from '../../core/types';
import { drawCharacter, charHeight, hasBody, type ImageLike } from '../../core/characters/draw';
import { POSES, EXPRESSIONS, animatePose, blinkAt } from '../../core/characters/rig';
import { api } from '../api';

const imgs = new Map<string, HTMLImageElement>();
function img(url: string) { let i = imgs.get(url); if (!i) { i = new Image(); i.src = url; imgs.set(url, i); } return i.complete && i.naturalWidth ? (i as unknown as ImageLike) : undefined; }

/** live preview of a project character, drawn by the same rig as the renderer */
export function CharacterCanvas({ project, c, expression = 'neutral', pose = 'idle', talking = false, height = 360, overrideImage }: { project: Project; c: Character; expression?: Expression; pose?: keyof typeof POSES; talking?: boolean; height?: number; overrideImage?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const shown = useMemo(() => (overrideImage ? { ...c, custom: { expressions: { neutral: 'preview' } } } as Character : c),[c, overrideImage]); // live preview of a picked cut-out before it is applied
  useEffect(() => {
    const c = shown;
    const cv = ref.current!; const ctx = cv.getContext('2d')!;
    const W = Math.round(height * 0.8), H = height, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    let raf = 0; const t0 = performance.now();
    const frame = () => {
      const time = (performance.now() - t0) / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const ch = charHeight(c); const s = (H * 0.86) / Math.max(ch, 420);
      ctx.save(); ctx.translate(W / 2, H * 0.95); ctx.scale(s, s);
      if (hasBody(c)) {
        const talk = talking ? 1 : 0;
        const expr = c.custom?.expressions[expression] ?? c.custom?.expressions.neutral;
        const tk = c.custom?.talking?.[expression] ?? c.custom?.talking?.neutral;
        const custom = overrideImage ? { base: img(overrideImage), talk: undefined } : c.custom ? { base: expr ? img(api.assetUrl(project.id, expr)) : undefined, talk: tk ? img(api.assetUrl(project.id, tk)) : undefined } : undefined;
        drawCharacter(ctx, c, {
          pose: animatePose(POSES[pose], pose, time, talk, c.seed), poseName: pose, expr: EXPRESSIONS[expression],
          mouth: talking ? 0.5 + 0.5 * Math.sin(time * 17) * Math.sin(time * 5.3) : 0, blink: blinkAt(time, c.seed), facing: 1, item: null, time, talking: talk, bob: 0,
        }, custom);
      } else {
        ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(0, -260, 70, 0, 7); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillRect(-16, -310, 32, 70); ctx.beginPath(); ctx.arc(0, -240, 16, 0, 7); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(0, -255, 34, 0.2, Math.PI - 0.2); ctx.stroke();
        ctx.fillStyle = '#9a93b5'; ctx.font = '700 44px Vazirmatn'; ctx.textAlign = 'center'; ctx.fillText('فقط صدا (راوی)', 0, -120);
      }
      ctx.restore();
      raf = requestAnimationFrame(frame);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  }, [project.id, shown, expression, pose, talking, height, overrideImage]);
  return <canvas ref={ref} className="charcv" style={{ height, width: 'auto', maxWidth: '100%' }} />;
}
