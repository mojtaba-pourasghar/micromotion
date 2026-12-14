// Subtitle files (SRT / WebVTT) from the timeline — same text and timing as the burned-in captions.
import type { Project, Timeline } from './types';
import { stripRich } from './text';

const ts = (t: number, sep: ',' | '.') => {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(r).padStart(3, '0')}`;
};

export interface Cue { start: number; end: number; text: string; speaker?: string }

/** cues limited to `maxDur`; long lines are split at sentence/comma breaks (≤ 2 rows of ~42 chars) */
export function cuesOf(project: Project, tl: Timeline, maxDur = Infinity): Cue[] {
  const cues: Cue[] = [];
  for (const l of tl.lines) {
    if (l.start >= maxDur) break;
    const text = stripRich(l.text).trim(); if (!text) continue;
    const speaker = l.narration && project.kind === 'explainer' ? undefined : l.speakerName;
    const parts = text.length > 84 ? text.split(/(?<=[.!?؟،,…])\s+/).reduce<string[]>((acc, p) => { const last = acc[acc.length - 1]; if (last && (last + ' ' + p).length <= 84) acc[acc.length - 1] = last + ' ' + p; else acc.push(p); return acc; }, []) : [text];
    const total = parts.reduce((n, p) => n + p.length, 0);
    let t = l.start;
    for (const p of parts) {
      const d = ((l.end - l.start) * p.length) / total;
      cues.push({ start: t, end: Math.min(maxDur, t + d), text: p, speaker }); t += d;
    }
  }
  return cues;
}

export function toSrt(cues: Cue[]) {
  return cues.map((c, i) => `${i + 1}\n${ts(c.start, ',')} --> ${ts(c.end, ',')}\n${c.speaker ? `${c.speaker}: ` : ''}${c.text}\n`).join('\n');
}
export function toVtt(cues: Cue[]) {
  return 'WEBVTT\n\n' + cues.map((c) => `${ts(c.start, '.')} --> ${ts(c.end, '.')}\n${c.speaker ? `<v ${c.speaker}>` : ''}${c.text}\n`).join('\n');
}
