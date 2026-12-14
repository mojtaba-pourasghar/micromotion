import React, { useEffect, useState } from 'react';
import type { FormatId } from '../../core/types';
import { FORMATS } from '../../core/formats';
import { api, waitJob, type EpisodeStatus, type Job } from '../api';
import { Progress, fa, useToast } from './ui';

export interface BuildParts { voices: boolean; forceVoices: boolean; backgrounds: boolean; render: boolean; formats: FormatId[] }
export const defaultParts = (st?: EpisodeStatus): BuildParts => ({
  voices: !!st && st.voicesStale > 0 && st.hasKeys.gemini, forceVoices: false,
  backgrounds: !!st && st.backgroundsMissing.length > 0, render: true, formats: ['youtube', 'reel', 'shorts'],
});

/** run the selected stages one after another; returns warnings */
export async function buildEpisode(pid: string, eid: string, parts: BuildParts, onJob: (j: Job | null, stage: string) => void): Promise<string[]> {
  const warnings: string[] = [];
  const stage = async (name: string, start: () => Promise<Job>) => {
    const done = await waitJob(await start(), (j) => onJob(j, name));
    const r = done.result as { errors?: string[]; warnings?: string[] } | undefined;
    warnings.push(...(r?.errors ?? []), ...(r?.warnings ?? []));
  };
  try {
    if (parts.voices) await stage('صداگذاری', () => api.voices(pid, eid, parts.forceVoices));
    if (parts.backgrounds) await stage('پس‌زمینه‌ها', () => api.backgrounds(pid, eid));
    if (parts.render && parts.formats.length) await stage('رندر', () => api.export(pid, eid, parts.formats));
  } finally { onJob(null, ''); }
  return warnings;
}

/** "what is out of date" checklist: refresh only the parts that changed */
export function RefreshPanel({ pid, eid, status, parts, setParts, busy, onRun, label = 'به‌روزرسانی انتخاب‌شده‌ها' }: {
  pid: string; eid: string; status: EpisodeStatus | null; parts: BuildParts; setParts: (p: BuildParts) => void; busy: boolean; onRun: () => void; label?: string;
}) {
  if (!status) return null;
  const set = (patch: Partial<BuildParts>) => setParts({ ...parts, ...patch });
  const fmts = (['youtube', 'reel', 'shorts'] as FormatId[]);
  return (
    <div className="col" style={{ gap: 8 }}>
      <label className="row small"><input type="checkbox" checked={parts.voices} disabled={!status.hasKeys.gemini} onChange={(e) => set({ voices: e.target.checked })} />
        صداگذاری — {status.lines === 0 ? 'دیالوگی نیست' : status.voicesStale ? <b style={{ color: 'var(--warn)' }}>{fa(status.voicesStale)} از {fa(status.lines)} دیالوگ صدای تازه لازم دارن (جدید، تغییرکرده یا صدای شخصیت عوض شده)</b> : 'همه به‌روزه'}
        {!status.hasKeys.gemini && <span className="chip warn">کلید Google AI Studio نیست</span>}</label>
      {parts.voices && status.voicesDone > 0 && <label className="row small" style={{ marginInlineStart: 24 }}><input type="checkbox" checked={parts.forceVoices} onChange={(e) => set({ forceVoices: e.target.checked })} /> همه صداها از نو ساخته بشن</label>}
      <label className="row small"><input type="checkbox" checked={parts.backgrounds} onChange={(e) => set({ backgrounds: e.target.checked })} />
        پس‌زمینه‌ها — {status.backgroundsMissing.length ? <b style={{ color: 'var(--warn)' }}>تصویر ندارن: {status.backgroundsMissing.join('، ')}</b> : 'همه محیط‌ها تصویر دارن یا با کد نقاشی می‌شن'}</label>
      <label className="row small"><input type="checkbox" checked={parts.render} onChange={(e) => set({ render: e.target.checked })} />
        ویدیو، کاور، کپشن و زیرنویس — {status.lastExport ? (status.exportStale ? <b style={{ color: 'var(--warn)' }}>بعد از آخرین خروجی چیزی تغییر کرده</b> : 'خروجی به‌روزه') : 'هنوز خروجی نگرفتی'}</label>
      {parts.render && <div className="row small" style={{ marginInlineStart: 24 }}>{fmts.map((f) => (
        <label key={f} className="row"><input type="checkbox" checked={parts.formats.includes(f)} onChange={(e) => set({ formats: e.target.checked ? [...parts.formats, f] : parts.formats.filter((x) => x !== f) })} />{FORMATS[f].label}</label>))}</div>}
      <div><button className="btn primary" disabled={busy || !(parts.voices || parts.backgrounds || (parts.render && parts.formats.length))} onClick={onRun}>{label}</button></div>
    </div>
  );
}

export function useEpisodeStatus(pid: string, eid: string, dep: unknown) {
  const [st, setSt] = useState<EpisodeStatus | null>(null);
  const toast = useToast();
  useEffect(() => { let on = true; api.episodeStatus(pid, eid).then((s) => on && setSt(s)).catch(() => {}); return () => { on = false; }; }, [pid, eid, dep, toast]);
  return [st, setSt] as const;
}

export function StageProgress({ job, stage }: { job: Job | null; stage: string }) {
  return job ? <Progress value={job.progress} label={`${stage}: ${job.message}`} /> : null;
}
