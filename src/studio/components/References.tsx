import { isPerson } from '../../core/people';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { CameraMove, ClipAnalysis, ClipTransition, Expression, Project, ShotScale } from '../../core/types';
import { IMPORT_FA, type ImportKind } from '../../core/importer';
import { EMOTION_FA } from '../../core/script/emotion';
import { api, uploadReference, type Job } from '../api';
import { CharacterCanvas } from './CharacterCanvas';
import { lookFromColors } from '../../core/characters/lookFromColors';
import { Drop, PaletteBar, Progress, Seg, fa, useAction, useToast } from './ui';

export const SCALE_FA: Record<ShotScale, string> = { wide: 'باز', medium: 'مدیوم', closeup: 'نزدیک', xcu: 'خیلی نزدیک', unknown: '؟' };
export const MOVE_FA: Partial<Record<CameraMove, string>> = { static: 'ثابت', push: 'زوم‌این', pull: 'زوم‌اوت', panL: 'پن چپ', panR: 'پن راست', shake: 'لرزش', drift: 'حرکت آرام', tilt: 'تیلت', punch: 'ضربه' };
export const TRANS_FA: Record<ClipTransition, string> = { cut: 'کات', fade: 'محو', dip: 'سیاهی', flash: 'فلش', dissolve: 'دیزالو' };
const VOICE_FA = { child: 'بچه', female: 'زن', male: 'مرد', unknown: '؟' } as const;
const EXPRS: Expression[] = ['neutral', 'happy', 'laugh', 'sad', 'angry', 'surprised', 'scared', 'thinking', 'suspicious', 'shy', 'worried', 'determined', 'sleepy'];
const sec = (n: number) => `${fa(n.toFixed(1))} ث`;

/** live progress of the project's background jobs (analysis, repo sync) */
export function JobsPanel({ pid, onDone }: { pid: string; onDone: () => void }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    let alive = true; let timer = 0;
    const tick = async () => {
      const js = await api.projectJobs(pid).catch(() => []);
      if (!alive) return;
      setJobs(js);
      let finished = false;
      for (const j of js) if (j.status !== 'running' && !seen.current.has(j.id)) { seen.current.add(j.id); finished = true; }
      if (finished) onDone();
      timer = window.setTimeout(tick, js.some((j) => j.status === 'running') ? 1200 : 4000);
    };
    void tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [pid, onDone]);
  const running = jobs.filter((j) => j.status === 'running' || j.status === 'error');
  if (!running.length) return null;
  return (
    <div className="card col" style={{ marginBottom: 14 }}>
      {running.map((j) => (
        <div key={j.id} className="col" style={{ gap: 2 }}>
          <div className="row small"><b>{j.kind === 'repo' ? 'همگام‌سازی ریپو' : j.kind === 'analyze' ? 'تحلیل کلیپ' : j.kind}</b>{j.status === 'error' && <span className="chip err">{j.error}</span>}</div>
          {j.status === 'running' && <Progress value={j.progress} label={j.message} />}
        </div>
      ))}
    </div>
  );
}

export function RepoCard({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const [url, setUrl] = useState(project.repo?.url ?? '');
  const [ref, setRef] = useState(project.repo?.ref ?? '');
  const [sub, setSub] = useState(project.repo?.path ?? '');
  const { busy, run } = useAction();
  const files = Object.entries(project.repo?.files ?? {}).filter(([, f]) => f.kind !== 'ignore');
  const counts = files.reduce<Record<string, number>>((m, [, f]) => { m[f.kind] = (m[f.kind] ?? 0) + 1; return m; }, {});
  return (
    <div className="card col">
      <div className="row"><h3>ریپوی فایل‌ها</h3><div className="spacer" />{project.repo?.lastSync && <span className="small muted">آخرین همگام‌سازی: {new Date(project.repo.lastSync).toLocaleString('fa-IR')} · <span className="mono">{project.repo.commit?.slice(0, 7)}</span></span>}</div>
      <div className="small muted">آدرس ریپو رو بده؛ سناریوها (txt/md)، تصویر شخصیت‌ها، محیط‌ها، لوگو، صداها و کلیپ‌های مرجع از روی پوشه و نام فایل شناخته و وارد پروژه می‌شن. کلیپ‌ها خودکار تحلیل می‌شن. همگام‌سازی بعدی فقط فایل‌های تغییرکرده رو می‌خونه.</div>
      <div className="grid" style={{ gridTemplateColumns: '2fr 1fr 1fr auto', alignItems: 'end' }}>
        <label className="f">آدرس<input className="input mono" placeholder="https://github.com/owner/repo" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <label className="f">شاخه (اختیاری)<input className="input mono" value={ref} onChange={(e) => setRef(e.target.value)} /></label>
        <label className="f">زیرپوشه (اختیاری)<input className="input mono" value={sub} onChange={(e) => setSub(e.target.value)} /></label>
        <button className="btn primary" disabled={!url.trim() || !!busy} onClick={() => run('repo', async () => { await api.importRepo(project.id, { url, ref: ref || undefined, path: sub || undefined }); onChanged(); }, 'همگام‌سازی شروع شد')}>{project.repo ? 'همگام‌سازی' : 'خواندن ریپو'}</button>
      </div>
      {files.length > 0 && (
        <details>
          <summary className="small">{Object.entries(counts).map(([k, n]) => `${fa(n)} ${IMPORT_FA[k as ImportKind] ?? k}`).join(' · ')}</summary>
          <div className="list" style={{ marginTop: 8, maxHeight: 260, overflow: 'auto' }}>
            {files.map(([p, f]) => <div key={p} className="item small"><span className="mono">{p}</span><div className="spacer" /><span className="chip">{IMPORT_FA[f.kind as ImportKind] ?? f.kind}</span><span className="muted">{f.target}</span></div>)}
          </div>
        </details>
      )}
      <details className="small muted">
        <summary>ساختار پیشنهادی ریپو</summary>
        <pre className="cap mono" style={{ direction: 'ltr', textAlign: 'left' }}>{`logo.png
palette.json            {"primary":"#7b5cff", ...}
scripts/ep01.txt        screenplay (same syntax as the editor)
characters/نیکا/neutral.png  happy.png  happy-talk.png
characters/آراد.png
backgrounds/کتابخانه.png   bg-park.jpg
images/screenshot-1.png
music/theme.mp3   sfx/coin.wav
references/clip-01.mp4  (analysed as reference clips)`}</pre>
      </details>
    </div>
  );
}

export function ReferenceList({ project, episodeId, refs, onOpen, onChanged }: { project: Project; episodeId?: string; refs: ClipAnalysis[]; onOpen: (id: string) => void; onChanged: () => void }) {
  const [up, setUp] = useState<{ name: string; p: number } | null>(null);
  const toast = useToast();
  const delRef = async (r: ClipAnalysis) => {
    if (!confirm(`کلیپ «${r.name}» و همهٔ چیزهایی که ازش درآمده حذف بشه؟\n\n• فایل کلیپ، نماها، فیگورها و پس‌زمینه‌های بریده‌شده\n• شخصیت‌هایی که از این کلیپ ساخته شدن (بقیه به ظاهر قبلی برمی‌گردن)\n• سبک و زیرنویس یادگرفته‌شده\n\nبرگشت ندارد.`)) return;
    try { await api.deleteReference(project.id, r.id, confirm('همهٔ شخصیت‌های پروژه هم حذف بشن؟\n(تأیید = همه حذف شن؛ انصراف = فقط شخصیت‌هایی که از همین کلیپ ساخته شدن)')); toast('کلیپ و داده‌هاش حذف شد'); } catch (e) { toast((e as Error).message, true); }
    onChanged();
  };
  const upload = async (files: File[]) => {
    for (const f of files) {
      try { setUp({ name: f.name, p: 0 }); await uploadReference(project.id, f, (p) => setUp({ name: f.name, p }), episodeId); }
      catch (e) { toast((e as Error).message, true); }
    }
    setUp(null); onChanged();
  };
  return (
    <div className="col">
      <Drop accept="video/*" multiple onFiles={(fs) => void upload(fs.map((x) => x.file))}>
        {up ? <Progress value={up.p} label={`آپلود ${up.name}`} /> : <>کلیپ مرجع رو اینجا بنداز (mp4, mov, webm)<div className="small dim">روند کلیپ، کات‌ها، زاویه و حرکت دوربین، رنگ، زیرنویس، موسیقی و گوینده‌ها با کد اندازه‌گیری می‌شن و شخصیت‌ها و پس‌زمینه‌ها بیرون کشیده می‌شن</div></>}
      </Drop>
      {refs.length > 0 && (
        <div className="cards">
          {refs.map((r) => (
            <div key={r.id} className="card click" style={{ padding: 10 }} onClick={() => r.status === 'ready' && onOpen(r.id)}>
              {r.shots[0] ? <img className="thumb" src={api.refFile(project.id, r.id, r.shots[Math.min(1, r.shots.length - 1)].thumb)} /> : <div className="thumb" style={{ display: 'grid', placeItems: 'center' }} />}
              <div className="row" style={{ marginTop: 6 }}><b className="small">{r.name}</b><div className="spacer" />
                {r.status === 'analyzing' ? <span className="chip warn">در حال تحلیل</span> : r.status === 'error' ? <span className="chip err" title={r.error}>خطا</span> : <span className="chip ok">{fa(r.shots.length)} نما</span>}</div>
              {r.status === 'ready' && <div className="small muted">{r.meta.aspect} · {sec(r.meta.duration)} · میانگین نما {sec(r.stats.avgShot)} · {fa(r.candidates.filter((c) => c.kind === 'figure').length)} فیگور</div>}
              {r.status === 'error' && <div className="small" style={{ color: 'var(--err)' }}>{r.error}</div>}
              <button className="btn sm danger" style={{ marginTop: 6 }} onClick={(e) => { e.stopPropagation(); void delRef(r); }}>حذف کلیپ و همهٔ داده‌هایش</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReferenceView({ project, rid, onBack, onProject, onNewEpisode }: { project: Project; rid: string; onBack: () => void; onProject: () => void; onNewEpisode?: (script: string) => void }) {
  const [r, setR] = useState<ClipAnalysis | null>(null);
  const [crop, setCrop] = useState<number | null>(null);
  const [assign, setAssign] = useState<string | null>(null);
  const { busy, run } = useAction();
  const toast = useToast();
  const load = useCallback(() => api.reference(project.id, rid).then(setR), [project.id, rid]);
  useEffect(() => { void load(); }, [load]);
  if (!r) return <div>…</div>;
  const f = (name: string) => api.refFile(project.id, r.id, name);
  const groups = [...new Set(r.candidates.map((c) => c.group))];
  const order = (k: string) => (k === 'figure' ? 0 : k === 'face' ? 1 : 2);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row"><button className="btn ghost" onClick={onBack}>→ کلیپ‌ها</button><h2>{r.name}</h2><div className="spacer" />
        <button className="btn sm" disabled={!!busy} onClick={() => run('re', async () => { await api.reanalyze(project.id, r.id); onBack(); }, 'تحلیل دوباره شروع شد')}>تحلیل دوباره</button>
        <button className="btn sm danger" onClick={() => confirm('این کلیپ و همهٔ داده‌های استخراج‌شده ازش (فیگورها، پس‌زمینه‌ها، شخصیت‌های ساخته‌شده از اون، سبک) حذف بشه؟') && run('d', async () => { await api.deleteReference(project.id, r.id, confirm('همهٔ شخصیت‌های پروژه هم حذف بشن؟\n(تأیید = همه حذف شن؛ انصراف = فقط شخصیت‌هایی که از همین کلیپ ساخته شدن)')); onProject(); onBack(); })}>حذف</button></div>

      <div className="grid g3">
        <div className="card col">
          <h3>روند و تدوین</h3>
          <dl className="kv">
            <dt>قاب</dt><dd>{r.meta.aspect} · {fa(r.meta.width)}×{fa(r.meta.height)} · {sec(r.meta.duration)}</dd>
            <dt>نماها</dt><dd>{fa(r.stats.shotCount)} نما · میانگین {sec(r.stats.avgShot)} · {fa(r.stats.cutsPerMin)} کات در دقیقه</dd>
            <dt>اندازه نما</dt><dd>{Object.entries(r.stats.scaleMix).map(([k, n]) => `${SCALE_FA[k as ShotScale]} ${fa(n!)}`).join('، ')}</dd>
            <dt>دوربین</dt><dd>{Object.entries(r.stats.moveMix).map(([k, n]) => `${MOVE_FA[k as CameraMove] ?? k} ${fa(n!)}`).join('، ')}</dd>
            <dt>ترنزیشن</dt><dd>{Object.entries(r.stats.transitionMix).map(([k, n]) => `${TRANS_FA[k as ClipTransition]} ${fa(n!)}`).join('، ')}</dd>
            <dt>نوع</dt><dd>{r.kindGuess === 'explainer' ? 'موشن‌گرافیک (حدس)' : 'داستانی (حدس)'}</dd>
          </dl>
          <div className="small dim">این سبک روی {r.episodeId ? 'همین قسمت' : 'همه قسمت‌های پروژه'} اعمال شده: ریتم کات، اندازه نماها، حرکت دوربین و ترنزیشن‌ها.</div>
        </div>
        <div className="card col">
          <h3>رنگ و زیرنویس</h3>
          <PaletteBar colors={r.palette} />
          <div className="row small"><span className="muted">پالت پیشنهادی:</span><PaletteBar colors={[r.suggestedPalette.primary, r.suggestedPalette.secondary, r.suggestedPalette.accent, r.suggestedPalette.bg, r.suggestedPalette.warm]} />
            <button className="btn sm" onClick={() => run('pal', async () => { await api.applyRef(project.id, r.id, { palette: true }); onProject(); }, 'پالت اعمال شد')}>اعمال</button></div>
          {r.subtitle ? (
            <div className="row small">
              <span className="muted">زیرنویس:</span> جعبه در {fa(Math.round(r.subtitle.y * 100))}٪ ارتفاع
              <span className="swatch" style={{ width: 18, height: 18, background: r.subtitle.boxColor }} />
              {r.subtitle.chip && <><span>با برچسب نام</span><span className="swatch" style={{ width: 18, height: 18, background: r.subtitle.chipColor }} /></>}
              <button className="btn sm" onClick={() => run('sub', async () => { await api.applyRef(project.id, r.id, { subtitle: true }); onProject(); }, 'سبک زیرنویس اعمال شد')}>اعمال</button>
            </div>
          ) : <div className="small muted">زیرنویس سوخته در کلیپ پیدا نشد.</div>}
          <div className="small muted">نور {fa(Math.round(r.grade.brightness * 100))}٪ · اشباع {fa(Math.round(r.grade.saturation * 100))}٪ · {r.grade.warmth > 0.05 ? 'گرم' : r.grade.warmth < -0.03 ? 'سرد' : 'خنثی'}</div>
        </div>
        <div className="card col">
          <h3>صدا</h3>
          {r.audio ? <>
            <dl className="kv">
              <dt>بلندی</dt><dd><bdi dir="ltr">{fa(r.audio.lufs)} LUFS</bdi></dd>
              <dt>ریتم</dt><dd>{r.audio.bpm ? `${fa(r.audio.bpm)} BPM` : '—'} · موسیقی: {r.audio.mood}</dd>
              <dt>گفتار</dt><dd>{fa(Math.round(r.audio.speechRatio * 100))}٪ از کلیپ · {fa(r.audio.segments.length)} جمله</dd>
            </dl>
            <div className="row small">{r.audio.speakers.map((s) => <span key={s.id} className="chip">گوینده {fa(s.id + 1)}: {VOICE_FA[s.voice]} ({fa(s.f0)}Hz، {sec(s.seconds)})</span>)}</div>
            <div className="small dim">متن دیالوگ‌ها خونده نمی‌شه (بدون مدل گفتار)؛ زمان جمله‌ها و نوع صدای گوینده‌ها با کد اندازه‌گیری شده.</div>
          </> : <div className="small muted">کلیپ صدا ندارد.</div>}
        </div>
      </div>

      <div className="card col">
        <div className="row"><h3>نماها</h3><div className="spacer" /><span className="small muted">اگه اندازه یا حرکت نمایی اشتباه تشخیص داده شده، درستش کن؛ سبک دوباره محاسبه می‌شه. برای بریدن دستی شخصیت روی «برش» بزن.</span></div>
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 6 }}>
          {r.shots.map((s, i) => (
            <div key={i} style={{ flex: '0 0 150px' }} className="col">
              <img src={f(s.thumb)} style={{ width: 150, height: r.meta.width >= r.meta.height ? 84 : 200, objectFit: 'cover', borderRadius: 8 }} />
              <div className="small muted">{fa(i + 1)} · {sec(s.end - s.start)} · {TRANS_FA[s.transitionIn]}</div>
              <select className="input" style={{ padding: '2px 6px', fontSize: 12 }} value={s.scale} onChange={(e) => run('s', async () => setR(await api.correctShot(project.id, r.id, i, { scale: e.target.value as ShotScale })))}>
                {(Object.keys(SCALE_FA) as ShotScale[]).map((k) => <option key={k} value={k}>{SCALE_FA[k]}{k === s.scale && s.scaleConfidence < 0.5 ? ' (؟)' : ''}</option>)}</select>
              <select className="input" style={{ padding: '2px 6px', fontSize: 12 }} value={s.move} onChange={(e) => run('s', async () => setR(await api.correctShot(project.id, r.id, i, { move: e.target.value as CameraMove })))}>
                {Object.entries(MOVE_FA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <button className="btn sm ghost" onClick={() => setCrop(i)}>✂ برش</button>
            </div>
          ))}
        </div>
      </div>

      {crop !== null && <CropTool src={f(r.shots[crop].keyframe)} onCancel={() => setCrop(null)} onCrop={(box) => run('crop', async () => { await api.crop(project.id, r.id, crop, box); setCrop(null); await load(); }, 'برش ذخیره شد')} />}

      <CharacterKit project={project} r={r} onDone={onProject} />

      <div className="card col">
        <h3>شخصیت‌ها و اشیای پیدا شده</h3>
        <div className="small muted">با کد از فریم‌ها بریده شدن (پس‌زمینه از لبه‌ها پر می‌شه و پشت خط دور شخصیت می‌ایسته). هر ردیف احتمالاً یک شخصیت است. می‌تونی تصویر رو به‌عنوان طرح شخصیت (برای یک حالت چهره) استفاده کنی، یا فقط رنگ‌هاش رو برای طراحی شخصیت با کد.</div>
        {groups.map((g) => {
          const items = r.candidates.filter((c) => c.group === g).sort((a, b) => order(a.kind) - order(b.kind));
          return (
            <div key={g} className="row" style={{ alignItems: 'flex-end', borderTop: '1px solid var(--line)', paddingTop: 8 }}>
              {items.map((c) => (
                <div key={c.id} className="col" style={{ gap: 4, alignItems: 'center' }}>
                  <img src={f(c.file)} style={{ height: c.kind === 'figure' ? 150 : 90, maxWidth: 140, objectFit: 'contain', background: 'repeating-conic-gradient(#2a2540 0 25%, #1c1829 0 50%) 0 0/16px 16px', borderRadius: 8 }} />
                  <div className="row" style={{ gap: 4 }}><span className="chip">{c.kind === 'figure' ? 'کامل' : c.kind === 'face' ? 'چهره' : 'شیء'}</span><PaletteBar colors={c.colors.slice(0, 3)} /></div>
                  <button className="btn sm" onClick={() => setAssign(c.id)}>استفاده…</button>
                </div>
              ))}
            </div>
          );
        })}
        {!r.candidates.length && <div className="small dim">چیزی پیدا نشد؛ با «برش» روی نماها دستی جدا کن.</div>}
      </div>
      {assign && <AssignFigure project={project} r={r} candId={assign} onClose={() => setAssign(null)} onDone={() => { setAssign(null); onProject(); toast('شخصیت به‌روز شد'); }} />}

      <div className="card col">
        <h3>پس‌زمینه‌ها</h3>
        <div className="small muted">از نماهای باز ساخته شدن: شخصیت‌ها و زیرنویس پاک و جاشون با اطراف پر شده. اسم محیط رو مثل سرصحنه سناریو بنویس.</div>
        <div className="cards">
          {r.plates.map((pl) => <PlateCard key={pl.id} src={f(pl.file)} onUse={(loc) => run('pl', async () => { await api.usePlate(project.id, r.id, pl.id, loc); onProject(); }, `محیط «${loc}» ثبت شد`)} />)}
          {r.shots.filter((s) => s.scale === 'wide').slice(0, 4).map((s) => <PlateCard key={s.keyframe} src={f(s.keyframe)} label="فریم خام" onUse={(loc) => run('pl', async () => { await api.usePlate(project.id, r.id, s.keyframe.replace('.jpg', ''), loc); onProject(); }, `محیط «${loc}» ثبت شد`)} />)}
        </div>
      </div>

      <div className="card col">
        <h3>سناریوی تازه با همین روند</h3>
        <div className="small muted">یک اسکلت سناریو ساخته می‌شه که نماها، حرکت دوربین، صحنه‌ها و جای دیالوگ گوینده‌ها رو مثل همین کلیپ داره؛ متن تازه رو جای پرانتزها بنویس.</div>
        <div className="row">
          <button className="btn" onClick={() => run('sk', async () => { const { script } = await api.skeleton(project.id, r.id); await navigator.clipboard.writeText(script).catch(() => {}); toast('اسکلت کپی شد'); })}>کپی اسکلت</button>
          {onNewEpisode && <button className="btn primary" onClick={() => run('sk', async () => { const { script } = await api.skeleton(project.id, r.id, `قسمت تازه به سبک ${r.name}`); onNewEpisode(script); })}>قسمت جدید از روی این کلیپ</button>}
        </div>
      </div>
    </div>
  );
}

function PlateCard({ src, label, onUse }: { src: string; label?: string; onUse: (loc: string) => void }) {
  const [loc, setLoc] = useState('');
  return (
    <div className="card col" style={{ padding: 8, gap: 6 }}>
      <img className="thumb" src={src} />
      {label && <span className="small dim">{label}</span>}
      <div className="row" style={{ gap: 4 }}><input className="input" style={{ padding: '3px 8px' }} placeholder="نام محیط" value={loc} onChange={(e) => setLoc(e.target.value)} /><button className="btn sm" disabled={!loc.trim()} onClick={() => onUse(loc.trim())}>ثبت</button></div>
    </div>
  );
}

function AssignFigure({ project, r, candId, onClose, onDone }: { project: Project; r: ClipAnalysis; candId: string; onClose: () => void; onDone: () => void }) {
  const c = r.candidates.find((x) => x.id === candId)!;
  const [target, setTarget] = useState<string>(project.characters[0]?.id ?? '__new');
  const [name, setName] = useState(''); const [desc, setDesc] = useState('');
  const [expr, setExpr] = useState<Expression>('neutral'); const [talking, setTalking] = useState(false);
  const { busy, run } = useAction();
  const go = (mode: 'art' | 'colors') => run('as', async () => {
    await api.useFigure(project.id, r.id, candId, { ...(target === '__new' ? { name, description: desc } : { characterId: target }), expression: expr, talking, mode });
    onDone();
  });
  return (
    <div className="card col" style={{ borderColor: 'var(--brand)' }}>
      <div className="row"><h3>استفاده از این تصویر</h3><div className="spacer" /><button className="btn sm ghost" onClick={onClose}>بستن</button></div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <img src={api.refFile(project.id, r.id, c.file)} style={{ height: 160, background: 'repeating-conic-gradient(#2a2540 0 25%, #1c1829 0 50%) 0 0/16px 16px', borderRadius: 8 }} />
        <div className="col" style={{ flex: 1 }}>
          <label className="f">برای شخصیت
            <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
              {project.characters.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
              <option value="__new">＋ شخصیت جدید…</option>
            </select></label>
          {target === '__new' && <div className="row"><input className="input" style={{ maxWidth: 160 }} placeholder="نام" value={name} onChange={(e) => setName(e.target.value)} /><input className="input" style={{ flex: 1 }} placeholder="توضیح (سن، نقش…)" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>}
          <div className="row">
            <select className="input" style={{ maxWidth: 180 }} value={expr} onChange={(e) => setExpr(e.target.value as Expression)}>{EXPRS.map((x) => <option key={x} value={x}>{EMOTION_FA[x] ?? x}</option>)}</select>
            <label className="row small"><input type="checkbox" checked={talking} onChange={(e) => setTalking(e.target.checked)} /> نسخه دهان باز</label>
          </div>
          <div className="row">
            <button className="btn primary" disabled={!!busy || (target === '__new' && !name.trim())} onClick={() => go('art')}>به‌عنوان طرح شخصیت</button>
            <button className="btn" disabled={!!busy || (target === '__new' && !name.trim())} onClick={() => go('colors')}>فقط رنگ‌ها (طراحی با کد)</button>
          </div>
          {c.kind !== 'figure' && <div className="small" style={{ color: 'var(--warn)' }}>این تصویر تمام‌قد نیست؛ برای طرح شخصیت بهتره یک فیگور کامل یا برش دستی از نمای باز استفاده کنی.</div>}
        </div>
      </div>
    </div>
  );
}

function CropTool({ src, onCancel, onCrop }: { src: string; onCancel: () => void; onCrop: (box: [number, number, number, number]) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<[number, number, number, number] | null>(null);
  const start = useRef<[number, number] | null>(null);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))] as [number, number]; };
  return (
    <div className="card col" style={{ borderColor: 'var(--brand)' }}>
      <div className="row"><h3>برش دستی</h3><span className="small muted">دور شخصیت یک کادر بکش؛ پس‌زمینه با کد حذف می‌شه.</span><div className="spacer" />
        <button className="btn sm ghost" onClick={onCancel}>انصراف</button><button className="btn sm primary" disabled={!box || box[2] < 0.02} onClick={() => box && onCrop(box)}>برش</button></div>
      <div ref={ref} style={{ position: 'relative', alignSelf: 'center', cursor: 'crosshair', userSelect: 'none', touchAction: 'none' }}
        onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); start.current = pos(e); setBox([...start.current, 0, 0]); }}
        onPointerMove={(e) => { if (!start.current) return; const [x, y] = pos(e); const [sx, sy] = start.current; setBox([Math.min(x, sx), Math.min(y, sy), Math.abs(x - sx), Math.abs(y - sy)]); }}
        onPointerUp={() => { start.current = null; }}>
        <img src={src} draggable={false} style={{ display: 'block', maxHeight: '60vh', maxWidth: '100%' }} />
        {box && <div style={{ position: 'absolute', left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${box[2] * 100}%`, height: `${box[3] * 100}%`, border: '2px dashed #fff', boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)' }} />}
      </div>
    </div>
  );
}

/** one click: turn the best full-body cutout of each detected figure into a project character */
export function CharacterKit({ project, r, onDone }: { project: Project; r: ClipAnalysis; onDone: () => void }) {
  // people: groups with a skin-tone colour; ranked by how often they appear, best = tallest full figure, else a face
  const people = r.candidates.filter((c) => isPerson(c));
  const best = [...new Set(people.map((c) => c.group))].map((g) => people.filter((c) => c.group === g)).sort((a, b) => b.length - a.length)
    .map((items) => [...items].sort((a, b) => (b.kind === 'figure' ? 1 : 0) - (a.kind === 'figure' ? 1 : 0) || b.heightRatio - a.heightRatio)[0]).slice(0, 8);
  const [names, setNames] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<'art' | 'colors'>('colors');
  const { busy, run } = useAction();
  const toast = useToast();
  if (!best.length) return null;
  const chosen = best.filter((c) => names[c.id]?.trim());
  return (
    <div className="card col" style={{ borderColor: 'var(--brand)' }}>
      <h3>شخصیت‌های پروژه از روی این کلیپ</h3>
      <div className="row"><button className="btn primary" disabled={!!busy} onClick={() => run('auto', async () => { const o = await api.cast(project.id, r.id); onDone(); toast(o.applied.length ? `${fa(o.applied.length)} شخصیت با کد ساخته/به‌روز شد: ${o.applied.map((x) => x.character).join('، ')}${o.via === 'colors' ? ' (بدون کلید Gemini فقط رنگ‌ها)' : ''}` : 'شخصیتی پیدا نشد', !o.applied.length || o.via === 'colors'); })}>⚡ ساخت همهٔ شخصیت‌ها با کد از روی کلیپ</button><span className="small muted">فریم‌ها خونده می‌شن، هر شخصیت (ظاهر، مو، روسری، عینک، لباس، سن، دختر/پسر/مادربزرگ…) با کد کشیده و متحرک می‌شه و صدای مناسب می‌گیره. برای همهٔ قسمت‌های پروژه استفاده می‌شه.</span></div>
      <div className="small muted">اسم هر شخصیتی که می‌خوای تو پروژه باشه رو زیرش بنویس؛ بقیه رو خالی بذار. «همین تصویر» دقیقاً همین طرح رو استفاده می‌کنه، «فقط رنگ‌ها» شخصیت رو با کد و با رنگ‌های همین کلیپ می‌کشه (متحرک‌تر). اسم‌ها باید با اسم‌های سناریو یکی باشن.</div>
      <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        {best.map((c) => (
          <div key={c.id} className="col" style={{ alignItems: 'center', gap: 6, width: 150 }}>
            <img src={api.refFile(project.id, r.id, c.file)} style={{ height: 150, maxWidth: 140, objectFit: 'contain', background: 'repeating-conic-gradient(#2a2540 0 25%, #1c1829 0 50%) 0 0/16px 16px', borderRadius: 8 }} />
            <input className="input" style={{ padding: '4px 8px', width: '100%' }} placeholder="نام شخصیت" value={names[c.id] ?? ''} onChange={(e) => setNames({ ...names, [c.id]: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="row">
        <Seg value={mode} onChange={setMode} options={[['art', 'همین تصویر'], ['colors', 'فقط رنگ‌ها (طراحی با کد)']]} />
        <button className="btn primary" disabled={!chosen.length || !!busy} onClick={() => run('kit', async () => {
          for (const c of chosen) {
            const nm = names[c.id].trim();
            const ex = project.characters.find((x) => x.name === nm);
            await api.useFigure(project.id, r.id, c.id, { ...(ex ? { characterId: ex.id } : { name: nm, description: '' }), expression: 'neutral', talking: false, mode });
          }
          onDone();
        }, 'شخصیت‌ها ثبت شدن؛ در تب «شخصیت‌ها» ببین')}>ثبت {fa(chosen.length)} شخصیت</button>
      </div>
    </div>
  );
}

/** pick a person from the reference clips for ONE character (its look is replaced by that cutout, or recoloured) */
export function RefPicker({ project, character, onDone }: { project: Project; character: { id: string; name: string }; onDone: () => void }) {
  const [refs, setRefs] = useState<ClipAnalysis[]>([]);
  const [pick, setPick] = useState<{ rid: string; cid: string } | null>(null);
  const [expr, setExpr] = useState<Expression>('neutral');
  const [mode, setMode] = useState<'art' | 'colors'>('art');
  const { busy, run } = useAction();
  useEffect(() => { void api.references(project.id).then((rs) => setRefs(rs.filter((r) => r.status === 'ready'))).catch(() => {}); }, [project.id]);
  const people = refs.flatMap((r) => r.candidates.filter((c) => isPerson(c)).map((c) => ({ r, c })));
  if (!refs.length) return <div className="small muted">هنوز کلیپ مرجعی نداری؛ در مرحلهٔ «۱. منابع» یک کلیپ یا ریپو بده تا شخصیت‌ها از روی اون استخراج بشن.</div>;
  if (!people.length) return <div className="small muted">در کلیپ‌های مرجع آدمی پیدا نشد. می‌تونی در صفحهٔ کلیپ با «✂ برش» دستی جدا کنی.</div>;
  return (
    <div className="col">
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {people.map(({ r, c }) => {
          const on = pick?.cid === c.id && pick.rid === r.id;
          return <img key={r.id + c.id} onClick={() => setPick({ rid: r.id, cid: c.id })} src={api.refFile(project.id, r.id, c.file)} title={r.name}
            style={{ height: 110, maxWidth: 110, objectFit: 'contain', cursor: 'pointer', borderRadius: 8, outline: on ? '3px solid var(--brand)' : '1px solid var(--line)', background: 'repeating-conic-gradient(#2a2540 0 25%, #1c1829 0 50%) 0 0/16px 16px' }} />;
        })}
      </div>
      {pick && (() => { const ch = project.characters.find((x) => x.id === character.id); const cand = refs.find((x) => x.id === pick.rid)?.candidates.find((x) => x.id === pick.cid); if (!ch || !cand) return null;
        const shown = mode === 'colors' ? { ...ch, look: lookFromColors(cand.colors, ch.look) } : ch;
        return <div className="row" style={{ alignItems: 'center' }}><CharacterCanvas project={project} c={shown} expression={expr} height={220} overrideImage={mode === 'art' ? api.refFile(project.id, pick.rid, cand.file) : undefined} /><span className="small muted">پیش‌نمایش زنده: همین‌طور که حالت و روش رو عوض می‌کنی روی شخصیت دیده می‌شه؛ تا «ثبت» نزنی چیزی ذخیره نمی‌شه.</span></div>; })()}
      {pick && (
        <div className="row">
          <select className="input" style={{ maxWidth: 160 }} value={expr} onChange={(e) => setExpr(e.target.value as Expression)}>{EXPRS.map((x) => <option key={x} value={x}>{EMOTION_FA[x] ?? x}</option>)}</select>
          <Seg value={mode} onChange={setMode} options={[['art', 'همین تصویر'], ['colors', 'فقط رنگ‌ها']]} />
          <button className="btn primary" disabled={!!busy} onClick={() => run('pk', async () => { await api.useFigure(project.id, pick.rid, pick.cid, { characterId: character.id, expression: expr, talking: false, mode }); setPick(null); onDone(); }, `ظاهر «${character.name}» از کلیپ ساخته شد`)}>اعمال روی {character.name}</button>
        </div>
      )}
    </div>
  );
}
