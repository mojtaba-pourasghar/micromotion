import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Episode, FormatId, Timeline } from '../../core/types';
import { FORMATS } from '../../core/formats';
import { api, waitJob, type Analysis, type Job, type ProjectFull } from '../api';
import { go } from '../App';
import { Player } from './Player';
import { ScriptHelp } from './ScriptHelp';
import { Progress, Seg, fa, fmtSize, useAction, useToast } from './ui';

export function EpisodeEditor({ pid, eid }: { pid: string; eid: string }) {
  const [project, setProject] = useState<ProjectFull | null>(null);
  const [ep, setEp] = useState<Episode | null>(null);
  const [script, setScript] = useState('');
  const [dirty, setDirty] = useState(false);
  const [tl, setTl] = useState<Timeline | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [format, setFormat] = useState<FormatId>('reel');
  const [audioUrl, setAudioUrl] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [outFormats, setOutFormats] = useState<FormatId[]>(['youtube', 'reel', 'shorts']);
  const [exportsList, setExports] = useState<{ name: string; size: number }[]>([]);
  const [tlError, setTlError] = useState<string | null>(null);
  const toast = useToast();
  const { busy, run } = useAction();

  const refreshAll = useCallback(async () => {
    const [p, e] = await Promise.all([api.project(pid), api.episode(pid, eid)]);
    setProject(p); setEp(e);
    try { setTl(await api.timeline(pid, eid)); setTlError(null); } catch (err) { setTlError((err as Error).message); }
    setAudioUrl(api.audioUrl(pid, eid));
    setExports(await api.exports(pid, eid).catch(() => []));
    return e;
  }, [pid, eid]);

  useEffect(() => { refreshAll().then((e) => { setScript(e.script); if (e.script.trim()) void api.analyze(pid, e.script).then(setAnalysis).catch(() => {}); }).catch((e) => toast(e.message, true)); }, [refreshAll]); // eslint-disable-line
  useEffect(() => { if (project?.kind === 'explainer') setFormat('reel'); }, [project?.kind]);

  // debounced autosave + analysis
  const timer = useRef<number>();
  const onScript = (v: string) => {
    setScript(v); setDirty(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(v), 1200);
  };
  const save = async (v = script) => {
    clearTimeout(timer.current);
    await api.updateEpisode(pid, eid, { script: v });
    const a = await api.analyze(pid, v).catch(() => null);
    if (a) { setAnalysis(a); if (a.created.length) toast(`شخصیت جدید طراحی شد: ${a.created.map((c) => c.name).join('، ')}`); }
    setDirty(false);
    await refreshAll();
  };

  const runJob = (name: string, start: () => Promise<Job>, ok: string) => run(name, async () => {
    if (dirty) await save();
    const j = await start(); setJob(j);
    try {
      const done = await waitJob(j, setJob);
      const r = done.result as { errors?: string[]; warnings?: string[] } | undefined;
      const issues = [...(r?.errors ?? []), ...(r?.warnings ?? [])];
      if (issues.length) toast(issues.slice(0, 3).join(' · '), !!r?.errors?.length);
      return done;
    } finally { setJob(null); await refreshAll(); }
  }, ok);

  if (!project || !ep) return <div className="page">…</div>;
  const voicesDone = Object.keys(ep.voices).length;
  const lineCount = analysis?.stats.lines ?? 0;
  const videos = exportsList.filter((f) => f.name.endsWith('.mp4'));
  const covers = exportsList.filter((f) => f.name.startsWith('cover-'));

  return (
    <div className="page">
      <div className="head">
        <button className="btn ghost" onClick={() => go({ page: 'project', id: pid })}>→ {project.name}</button>
        <span className="chip">قسمت {fa(ep.number)}</span><h1>{ep.title}</h1>
        <div className="grow" />
        <span className={'chip ' + (dirty ? 'warn' : 'ok')}>{dirty ? 'ذخیره نشده' : 'ذخیره شد'}</span>
        <button className="btn" disabled={!dirty} onClick={() => run('save', () => save())}>ذخیره و تحلیل</button>
      </div>

      <div className="editor">
        <div className="col">
          <div className="row"><b>سناریو</b><div className="spacer" /><button className="btn sm ghost" onClick={() => setShowHelp(!showHelp)}>{showHelp ? 'بستن راهنما' : 'راهنمای نوشتن'}</button></div>
          {showHelp && <div className="card"><ScriptHelp kind={project.kind} /></div>}
          <textarea className="input script" value={script} onChange={(e) => onScript(e.target.value)} spellCheck={false}
            onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); void run('save', () => save()); } }} />
          {analysis && (
            <div className="card">
              <div className="row" style={{ marginBottom: 8 }}><h3>تحلیل استودیو</h3><div className="spacer" />
                <span className="small muted">{fa(analysis.stats.scenes)} صحنه · {fa(analysis.stats.lines)} دیالوگ · {fa(analysis.stats.words)} کلمه</span></div>
              <div className="list">
                {analysis.cast.map((c) => (
                  <div key={c.id} className="item small"><b>{c.name}</b><span className="muted">{c.role}، {fa(c.age)} ساله</span>
                    <div className="spacer" /><span className="mono">{c.voice}</span>{c.custom && <span className="chip ok">طرح شما</span>}</div>
                ))}
              </div>
              <div className="list" style={{ marginTop: 8 }}>
                {analysis.locations.map((l, i) => (
                  <div key={i} className="item small"><b>{l.name}</b><span className="muted">{l.timeOfDay} · موسیقی {l.mood} · محیط {l.ambience}</span>
                    <div className="spacer" /><span className={'chip ' + (l.background === 'image' ? 'ok' : '')}>{l.background === 'image' ? 'تصویر' : 'کد'}</span></div>
                ))}
              </div>
              <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => go({ page: 'project', id: pid, tab: 'characters' })}>ویرایش شخصیت‌ها ←</button>
            </div>
          )}
        </div>

        <div className="col" style={{ gap: 14 }}>
          <div className="row">
            <Seg value={format} onChange={setFormat} options={(['youtube', 'reel', 'shorts'] as FormatId[]).map((f) => [f, FORMATS[f].label.split(' · ')[0]])} />
            <div className="spacer" />{tl && <span className="small muted">{fa(tl.shots.length)} نما · {fa(tl.duration.toFixed(1))} ثانیه</span>}
          </div>
          {tlError && <div className="card small" style={{ borderColor: 'var(--err)' }}>{tlError}</div>}
          {tl ? <Player project={project} tl={tl} audioUrl={audioUrl} format={format} /> : <div className="empty">سناریو رو بنویس</div>}
          {tl && format !== 'youtube' && tl.duration > FORMATS[format].maxDuration && <div className="small" style={{ color: 'var(--warn)' }}>این قسمت از {fa(FORMATS[format].maxDuration)} ثانیه بلندتره؛ خروجی {FORMATS[format].label} کوتاه می‌شه.</div>}

          <div className="card col">
            <h3>تولید</h3>
            {job && <Progress value={job.progress} label={job.message} />}
            <div className="grid g2">
              <div className="col" style={{ gap: 6 }}>
                <b className="small">۱. صداگذاری (Google AI Studio)</b>
                <span className="small muted">{fa(voicesDone)} از {fa(lineCount)} دیالوگ صدا داره. صدای هر شخصیت و احساس هر جمله خودکار تعیین می‌شه.</span>
                <div className="row">
                  <button className="btn" disabled={!!busy} onClick={() => runJob('v', () => api.voices(pid, eid), 'صداگذاری تمام شد')}>ساخت صداها</button>
                  {voicesDone > 0 && <button className="btn sm ghost" disabled={!!busy} onClick={() => confirm('همه صداها از نو ساخته بشن؟') && runJob('v', () => api.voices(pid, eid, true), 'صداها دوباره ساخته شد')}>از نو</button>}
                </div>
              </div>
              <div className="col" style={{ gap: 6 }}>
                <b className="small">۲. پس‌زمینه‌ها (Cloudflare یا کد)</b>
                <span className="small muted">محیط‌هایی که تصویر ندارن ساخته می‌شن؛ اگه توکن نباشه یا تموم بشه، با کد نقاشی می‌شن.</span>
                <div className="row"><button className="btn" disabled={!!busy} onClick={() => runJob('b', () => api.backgrounds(pid, eid), 'پس‌زمینه‌ها آماده شد')}>ساخت پس‌زمینه‌ها</button></div>
              </div>
            </div>
            <div className="col" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
              <b className="small">۳. خروجی نهایی</b>
              <div className="row">
                {(['youtube', 'reel', 'shorts'] as FormatId[]).map((f) => (
                  <label key={f} className="row small"><input type="checkbox" checked={outFormats.includes(f)} onChange={(e) => setOutFormats(e.target.checked ? [...outFormats, f] : outFormats.filter((x) => x !== f))} />{FORMATS[f].label}</label>
                ))}
                <div className="spacer" />
                <button className="btn primary" disabled={!!busy || !outFormats.length} onClick={() => runJob('x', () => api.export(pid, eid, outFormats), 'خروجی آماده شد')}>رندر ویدیو + کاور + کپشن</button>
              </div>
              <span className="small dim">ویدیو H.264 با صدای AAC، بلندی صدا استاندارد ‎-14 LUFS. کاور یوتیوب، کاور ریلز و پست، و کپشن اینستاگرام هم ساخته می‌شن.</span>
            </div>
          </div>

          {exportsList.length > 0 && <Outputs pid={pid} eid={eid} videos={videos} covers={covers} files={exportsList} />}
        </div>
      </div>
    </div>
  );
}

function Outputs({ pid, eid, videos, covers, files }: { pid: string; eid: string; videos: { name: string; size: number }[]; covers: { name: string; size: number }[]; files: { name: string; size: number }[] }) {
  const [texts, setTexts] = useState<Record<string, string>>({});
  const toast = useToast();
  useEffect(() => {
    for (const f of ['instagram-caption.txt', 'youtube.txt', 'shorts.txt']) if (files.some((x) => x.name === f)) void fetch(api.exportUrl(pid, eid, f)).then((r) => r.text()).then((t) => setTexts((s) => ({ ...s, [f]: t })));
  }, [files, pid, eid]);
  const label: Record<string, string> = { 'instagram-caption.txt': 'کپشن اینستاگرام', 'youtube.txt': 'یوتیوب (عنوان، توضیحات، تگ)', 'shorts.txt': 'یوتیوب شورتس' };
  return (
    <div className="card col">
      <h3>خروجی‌ها</h3>
      <div className="grid g2">
        {videos.map((v) => (
          <div key={v.name} className="col" style={{ gap: 6 }}>
            <video className="out" src={api.exportUrl(pid, eid, v.name)} controls preload="metadata" />
            <div className="row small"><b>{v.name}</b><span className="muted">{fmtSize(v.size)}</span><div className="spacer" /><a className="btn sm" href={api.exportUrl(pid, eid, v.name, true)}>دانلود</a></div>
          </div>
        ))}
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {covers.map((c) => (
          <a key={c.name} href={api.exportUrl(pid, eid, c.name, true)} title={c.name} style={{ flex: '0 0 auto' }}>
            <img src={api.exportUrl(pid, eid, c.name)} style={{ height: 150, borderRadius: 8, border: '1px solid var(--line)' }} />
            <div className="small muted" style={{ textAlign: 'center' }}>{c.name.replace('cover-', '').replace('.jpg', '')}</div>
          </a>
        ))}
      </div>
      {Object.entries(texts).map(([f, t]) => (
        <div key={f} className="col" style={{ gap: 4 }}>
          <div className="row"><b className="small">{label[f] ?? f}</b><div className="spacer" /><button className="btn sm" onClick={() => { void navigator.clipboard.writeText(t); toast('کپی شد'); }}>کپی</button></div>
          <pre className="cap">{t}</pre>
        </div>
      ))}
      <div className="row small">{files.filter((f) => !f.name.endsWith('.mp4') && !f.name.startsWith('cover-')).map((f) => <a key={f.name} className="chip" href={api.exportUrl(pid, eid, f.name, true)}>{f.name}</a>)}</div>
    </div>
  );
}
