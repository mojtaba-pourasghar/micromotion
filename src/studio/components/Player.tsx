import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { FormatId, Project, Timeline } from '../../core/types';
import { FORMATS } from '../../core/formats';
import { createRenderContext, renderFrame, requiredImages, type RenderContext } from '../../core/render';
import { browserEnv } from '../env';
import { fmtTime } from './ui';

/** Canvas preview: the exact renderer used for export, with the server mix as audio. */
export function Player({ project, tl, audioUrl, format }: { project: Project; tl: Timeline; audioUrl: string; format: FormatId }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [rc, setRc] = useState<RenderContext | null>(null);
  const [t, setT] = useState(Math.min(1.2, tl.duration));
  const [playing, setPlaying] = useState(false);
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const tRef = useRef(Math.min(1.2, tl.duration));
  const fmt = FORMATS[format];
  const scale = 0.5;

  useEffect(() => {
    let alive = true;
    browserEnv(project, requiredImages(project, tl)).then((env) => {
      if (!alive) return;
      const r = createRenderContext(project, tl, fmt, env, 0.6); r.scale = scale; setRc(r);
    });
    return () => { alive = false; };
  }, [project, tl, fmt, scale]);

  // reset audio when the mix changes
  useEffect(() => { setAudioState('idle'); setPlaying(false); if (audio.current) { audio.current.pause(); audio.current.removeAttribute('src'); } }, [audioUrl]);

  const draw = (time: number) => {
    if (!rc || !cv.current) return;
    const ctx = cv.current.getContext('2d')!;
    renderFrame(rc, ctx as unknown as CanvasRenderingContext2D, time);
  };
  useEffect(() => { if (cv.current) { cv.current.width = Math.round(fmt.width * scale); cv.current.height = Math.round(fmt.height * scale); } draw(tRef.current); }, [rc]); // eslint-disable-line

  useEffect(() => {
    if (!playing) return;
    let raf = 0; let last = performance.now();
    const loop = (now: number) => {
      const a = audio.current;
      let time = a && audioState === 'ready' && !a.paused ? a.currentTime : tRef.current + (now - last) / 1000;
      last = now;
      if (time >= tl.duration) { time = tl.duration; setPlaying(false); a?.pause(); }
      tRef.current = time; setT(time); draw(time);
      if (time < tl.duration) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, rc, audioState]); // eslint-disable-line

  const seek = (time: number) => {
    tRef.current = Math.max(0, Math.min(tl.duration, time)); setT(tRef.current); draw(tRef.current);
    if (audio.current && audioState === 'ready') audio.current.currentTime = tRef.current;
  };
  const toggle = async () => {
    if (playing) { setPlaying(false); audio.current?.pause(); return; }
    if (tRef.current >= tl.duration - 0.05) seek(0);
    const a = audio.current!;
    if (audioState === 'idle') {
      setAudioState('loading'); a.src = audioUrl;
      await new Promise<void>((res) => { a.oncanplay = () => res(); a.onerror = () => res(); });
      setAudioState('ready');
    }
    a.currentTime = tRef.current;
    await a.play().catch(() => {});
    setPlaying(true);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'INPUT') return; if (e.code === 'Space') { e.preventDefault(); void toggle(); } if (e.code === 'ArrowLeft') seek(tRef.current + 1); if (e.code === 'ArrowRight') seek(tRef.current - 1); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  const pct = (x: number) => `${(x / tl.duration) * 100}%`;
  const charColor = useMemo(() => new Map(project.characters.map((c) => [c.id, c.color])), [project.characters]);
  const scrubRef = useRef<HTMLDivElement>(null);
  const onScrub = (e: React.PointerEvent) => {
    const r = scrubRef.current!.getBoundingClientRect();
    const f = (x: number) => seek(((x - r.left) / r.width) * tl.duration);
    f(e.clientX);
    const move = (ev: PointerEvent) => f(ev.clientX);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  return (
    <div>
      <div className="player" style={{ aspectRatio: `${fmt.width}/${fmt.height}`, maxHeight: '70vh', margin: '0 auto' }}>
        <canvas ref={cv} onClick={toggle} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        {!rc && <div className="muted" style={{ position: 'absolute' }}>در حال آماده‌سازی…</div>}
      </div>
      <div className="transport">
        <button className="btn sm" onClick={toggle} style={{ minWidth: 70 }}>{audioState === 'loading' ? 'میکس…' : playing ? '❚❚ توقف' : '▶ پخش'}</button>
        <div className="scrub" ref={scrubRef} onPointerDown={onScrub}>
          <div className="track" />
          {tl.scenes.map((s, i) => <div key={i} className="sc" style={{ left: pct(s.start), width: pct(s.end - s.start), background: i % 2 ? 'var(--brand2)' : 'var(--brand)' }} title={s.location} />)}
          {tl.shots.map((s, i) => <div key={i} className="shot" style={{ left: pct(s.start) }} title={s.shot} />)}
          {tl.lines.map((l, i) => <div key={i} className="ln" style={{ left: pct(l.start), width: pct(l.end - l.start), background: charColor.get(l.speakerId ?? '') ?? '#888' }} title={l.text} />)}
          <div className="head" style={{ left: pct(t) }} />
        </div>
        <span className="tc">{fmtTime(t)} / {fmtTime(tl.duration)}</span>
      </div>
      <audio ref={audio} preload="none" />
    </div>
  );
}
