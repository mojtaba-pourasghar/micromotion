import React, { useCallback, useEffect, useState } from 'react';
import type { AssetKind, CharacterStyle, ClipAnalysis, Project, SubtitleStyle } from '../../core/types';
import { subtitleOf } from '../../core/overlays';
import { JobsPanel, ReferenceList, ReferenceView, RepoCard } from './References';
import { STYLE_LABELS } from '../../core/formats';
import { slugify } from '../../core/util';
import { api, type ProjectFull } from '../api';
import { go } from '../App';
import { Characters } from './Characters';
import { PaletteEditor, StructureEditor, paletteFromImage } from './Wizard';
import { Drop, Seg, fa, useAction } from './ui';

function NewClip({ project, onDone }: { project: ProjectFull; onDone: (script: string) => void }) {
  const [text, setText] = useState('');
  return (
    <div className="card col" style={{ borderColor: 'var(--brand)', marginBottom: 16 }}>
      <h3>کلیپ جدید از سناریو</h3>
      <div className="small muted">سناریو رو اینجا بنویس یا بچسبون (یا فایل txt بنداز). شخصیت‌ها و محیط‌ها از متنش ساخته می‌شن و سبک کلیپ مرجع پروژه روش اعمال می‌شه. بعدش در صفحهٔ قسمت دکمهٔ «ساخت کلیپ» همه‌چیز رو تا ویدیوی نهایی می‌سازه.</div>
      <textarea className="input script" style={{ minHeight: 180 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={'عنوان: پرونده آسانسور\n\n@نیکا: دختر ۱۰ ساله، روسری زرد\n\n## آسانسور | شب\nنیکا (نگران): آسانسور گیر کرده!\nآراد: نترس، الان درستش می‌کنم.'} />
      <div className="row">
        <Drop accept=".txt,.md,text/plain" onFiles={(f) => void f[0].file.text().then((t) => setText(t.replace(/^\uFEFF/, '')))}>یا فایل سناریو (txt / md)</Drop>
        <div className="spacer" />
        <button className="btn primary" disabled={!text.trim()} onClick={() => onDone(text)}>ایجاد کلیپ ←</button>
      </div>
    </div>
  );
}

export function ProjectPage({ id, tab = 'episodes', onChanged }: { id: string; tab?: string; onChanged: () => void }) {
  const [p, setP] = useState<ProjectFull | null>(null);
  const [refs, setRefs] = useState<ClipAnalysis[]>([]);
  const [openRef, setOpenRef] = useState<string | null>(null);
  const loadRefs = useCallback(() => { void api.references(id).then(setRefs).catch(() => {}); void api.project(id).then(setP).catch(() => {}); }, [id]);
  useEffect(() => { void api.references(id).then(setRefs).catch(() => setRefs([])); }, [id]);
  const { busy, run } = useAction();
  useEffect(() => { api.project(id).then(setP).catch(() => setP(null)); }, [id]);
  if (!p) return <div className="page">…</div>;
  const setProject = (np: Project) => setP({ ...p, ...np, episodes: p.episodes });
  const saveProject = (patch: Partial<Project>) => run('save', async () => { const np = await api.updateProject(p.id, patch); setProject(np); onChanged(); }, 'ذخیره شد');
  const reload = async () => setP(await api.project(id));
  const newEp = () => run('ep', async () => { const e = await api.createEpisode(p.id, { title: `قسمت ${p.episodes.length + 1}` }); go({ page: 'episode', id: p.id, eid: e.id }); });

  const tabs: [string, string][] = [['episodes', 'قسمت‌ها'], ['characters', `شخصیت‌ها (${fa(p.characters.length)})`], ['brand', 'برند و ساختار'], ['references', `کلیپ‌های مرجع و ریپو${refs.length ? ` (${fa(refs.length)})` : ''}`], ['assets', 'فایل‌ها و محیط‌ها']];
  const newEpFrom = (script: string) => run('ep', async () => { const e = await api.createEpisode(p.id, { title: `قسمت ${p.episodes.length + 1}`, script }); go({ page: 'episode', id: p.id, eid: e.id }); });
  return (
    <div className="page">
      <div className="head">
        {p.logoAssetId ? <img src={api.assetUrl(p.id, p.logoAssetId)} style={{ height: 40, maxWidth: 120, objectFit: 'contain' }} /> : <div className="swatch" style={{ width: 40, height: 40, background: p.palette.primary }} />}
        <div><h1>{p.name}</h1><div className="small muted">{p.kind === 'explainer' ? 'موشن‌گرافیک' : 'داستانی · ' + STYLE_LABELS[p.characterStyle]}</div></div>
        <div className="grow" />
        <button className="btn primary" disabled={!!busy} onClick={newEp}>＋ قسمت جدید</button>
      </div>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => go({ page: 'project', id, tab: k })}>{l}</button>)}</div>

      {tab === 'episodes' && <NewClip project={p} onDone={newEpFrom} />}
      {tab === 'episodes' && (p.episodes.length ? (
        <div className="list">
          {p.episodes.sort((a, b) => a.number - b.number).map((e) => (
            <div key={e.id} className="item" style={{ cursor: 'pointer', padding: 14 }} onClick={() => go({ page: 'episode', id: p.id, eid: e.id })}>
              <span className="chip">قسمت {fa(e.number)}</span><b>{e.title}</b>
              <span className="small muted">{fa(Object.keys(e.voices).length)} صدا</span>
              <div className="spacer" /><span className="small dim">{new Date(e.updatedAt).toLocaleDateString('fa-IR')}</span>
              <button className="btn sm danger" onClick={(ev) => { ev.stopPropagation(); if (confirm('حذف این قسمت؟')) void run('d', async () => { await api.deleteEpisode(p.id, e.id); await reload(); }); }}>حذف</button>
            </div>
          ))}
        </div>
      ) : <div className="empty">هنوز قسمتی نساختی. «قسمت جدید» رو بزن و سناریو رو بنویس.</div>)}

      {tab === 'characters' && <Characters project={p} onChange={setProject} />}

      {tab === 'brand' && (
        <div className="col" style={{ gap: 16 }}>
          <div className="card grid g2">
            <div className="col"><b>لوگو</b>
              <Drop accept="image/*" onFiles={(f) => run('logo', async () => { await api.upload(p.id, { kind: 'logo', name: 'logo', mime: f[0].mime, data: f[0].data }); const pal = await paletteFromImage(f[0].data).catch(() => null); await reload(); onChanged(); if (pal && confirm('پالت رنگ از روی لوگوی جدید ساخته بشه؟')) await saveProject({ palette: pal }); }, 'لوگو ثبت شد')}>
                {p.logoAssetId ? <img src={api.assetUrl(p.id, p.logoAssetId)} style={{ maxHeight: 80, maxWidth: '100%' }} /> : 'فایل لوگو رو اینجا بنداز'}
              </Drop>
              {p.logoAssetId && <button className="btn sm ghost" onClick={() => run('rm', async () => { await api.deleteAsset(p.id, p.logoAssetId!); await reload(); })}>حذف لوگو</button>}
            </div>
            <div className="col">
              <label className="f">متن لوگو<input className="input" defaultValue={p.logoText} onBlur={(e) => e.target.value !== p.logoText && saveProject({ logoText: e.target.value })} /></label>
              <label className="f">توضیح پروژه<textarea className="input" rows={3} defaultValue={p.description} onBlur={(e) => e.target.value !== p.description && saveProject({ description: e.target.value })} /></label>
            </div>
          </div>
          <div className="card col"><b>پالت رنگ</b><PaletteEditor value={p.palette} onChange={(palette) => setProject({ ...p, palette })} />
            <div><button className="btn primary" disabled={!!busy} onClick={() => saveProject({ palette: p.palette })}>ذخیره پالت</button></div></div>
          {p.kind === 'story' && <div className="card col"><b>سبک شخصیت‌ها</b>
            <Seg value={p.characterStyle} onChange={(v: CharacterStyle) => { if (confirm('سبک همه شخصیت‌های طراحی‌شده با کد عوض بشه؟')) void saveProject({ characterStyle: v, characters: p.characters.map((c) => ({ ...c, style: v })) }); }} options={Object.entries(STYLE_LABELS) as [CharacterStyle, string][]} /></div>}
          <div className="card col"><b>ساختار کلیپ‌ها</b>
            <StructureEditor kind={p.kind} value={p.structure} onChange={(structure) => setProject({ ...p, structure })} />
            <div><button className="btn primary" disabled={!!busy} onClick={() => saveProject({ structure: p.structure })}>ذخیره ساختار</button></div></div>
          <SubtitleEditor project={p} onSaved={setProject} />
        </div>
      )}

      {tab === 'references' && (
        <div className="col" style={{ gap: 16 }}>
          <JobsPanel pid={p.id} onDone={loadRefs} />
          {!openRef && <NewClip project={p} onDone={newEpFrom} />}
          {openRef ? <ReferenceView project={p} rid={openRef} onBack={() => { setOpenRef(null); loadRefs(); }} onProject={() => void reload()} onNewEpisode={newEpFrom} /> : <>
            <div className="card col">
              <h3>کلیپ‌های مرجع</h3>
              <div className="small muted">هر کلیپی که بدی با کد تحلیل می‌شه و سبکش (ریتم کات، زاویه و حرکت دوربین، ترنزیشن، رنگ، زیرنویس، بلندی صدا) روی قسمت‌های جدید اعمال می‌شه. شخصیت‌ها و پس‌زمینه‌هاش رو هم می‌تونی برداری.</div>
              {p.style && <div className="small">سبک فعال پروژه: <b>{p.style.label}</b> · میانگین نما {fa(p.style.avgShot.toFixed(1))} ثانیه</div>}
              <ReferenceList project={p} refs={refs.filter((r) => !r.episodeId)} onOpen={setOpenRef} onChanged={loadRefs} />
            </div>
            {refs.some((r) => r.episodeId) && <div className="card col"><h3>کلیپ‌های مرجعِ قسمت‌ها</h3>
              <ReferenceList project={p} refs={refs.filter((r) => r.episodeId)} onOpen={setOpenRef} onChanged={loadRefs} /></div>}
            <RepoCard project={p} onChanged={loadRefs} />
            {p.repo && <div><button className="btn sm danger" onClick={() => confirm('اتصال ریپو قطع بشه؟ (فایل‌های واردشده می‌مونن)') && run('un', async () => { await api.unlinkRepo(p.id); await reload(); })}>قطع اتصال ریپو</button></div>}
          </>}
        </div>
      )}

      {tab === 'assets' && <Assets p={p} reload={reload} />}
    </div>
  );
}

function Assets({ p, reload }: { p: ProjectFull; reload: () => Promise<void> }) {
  const { run } = useAction();
  const [loc, setLoc] = useState('');
  const up = (kind: AssetKind, extra: { target?: string } = {}) => (f: { name: string; mime: string; data: string }[]) =>
    run('up', async () => { for (const x of f) await api.upload(p.id, { kind, name: extra.target ?? x.name, mime: x.mime, data: x.data, ...extra }); await reload(); }, 'آپلود شد');
  const del = (aid: string) => run('del', async () => { await api.deleteAsset(p.id, aid); await reload(); });
  const locNames = Object.fromEntries(p.assets.filter((a) => a.kind === 'background').map((a) => [a.id, a.name]));
  const group = (kinds: AssetKind[]) => p.assets.filter((a) => kinds.includes(a.kind));
  const AssetList = ({ kinds }: { kinds: AssetKind[] }) => (
    <div className="list">{group(kinds).map((a) => (
      <div key={a.id} className="item">
        {a.mime.startsWith('image/') && <img src={api.assetUrl(p.id, a.id)} style={{ width: 54, height: 34, objectFit: 'cover', borderRadius: 6 }} />}
        <span className="mono small">{a.name}</span><span className="chip">{a.source === 'cloudflare' ? 'Cloudflare' : a.source === 'upload' ? 'آپلود' : a.source}</span>
        <div className="spacer" /><button className="btn sm danger" onClick={() => del(a.id)}>حذف</button>
      </div>))}
      {!group(kinds).length && <div className="small dim">چیزی نیست</div>}
    </div>
  );
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card">
        <h3>محیط‌ها (پس‌زمینه)</h3>
        <div className="small muted" style={{ margin: '6px 0 12px' }}>اسم محیط باید با سرصحنه سناریو یکی باشه (مثلاً «کتابخانه»). محیطی که تصویر نداره، یا با Cloudflare ساخته می‌شه یا با کد نقاشی می‌شه.</div>
        <div className="cards" style={{ marginBottom: 12 }}>
          {Object.entries(p.locations).map(([key, aid]) => (
            <div key={key} className="card" style={{ padding: 8 }}>
              <img className="thumb" src={api.assetUrl(p.id, aid)} />
              <div className="row" style={{ marginTop: 6 }}><b className="small">{locNames[aid] ?? key}</b><div className="spacer" /><button className="btn sm danger" onClick={() => del(aid)}>حذف</button></div>
            </div>
          ))}
        </div>
        <div className="row">
          <input className="input" style={{ maxWidth: 260 }} placeholder="نام محیط، مثلاً کتابخانه" value={loc} onChange={(e) => setLoc(e.target.value)} />
          <div style={{ flex: 1 }}><Drop accept="image/*" onFiles={(f) => { if (!loc.trim()) { alert('اول نام محیط رو بنویس'); return; } void up('background', { target: loc.trim() })(f); setLoc(''); }}>تصویر محیط «{loc || '…'}» (افقی، حداقل ۱۹۲۰×۱۰۸۰)</Drop></div>
        </div>
        <div className="small dim" style={{ marginTop: 6 }}>کلید: <span className="mono">{slugify(loc || 'نام')}</span></div>
      </div>
      <div className="grid g2">
        <div className="card col"><h3>تصاویر (برای موشن‌گرافیک)</h3>
          <div className="small muted">در سناریو با نام فایل صداشون کن: <span className="mono">[image: نام]</span> یا <span className="mono">[carousel: الف | ب]</span></div>
          <Drop accept="image/*" multiple onFiles={up('image')}>چند تصویر رو اینجا بنداز</Drop>
          <AssetList kinds={['image']} />
        </div>
        <div className="card col"><h3>صدا (اختیاری)</h3>
          <div className="small muted">موسیقی و افکت‌ها با کد ساخته می‌شن. اگه بخوای فایل خودت (WAV) رو بدی، با همون اسم در سناریو صداش کن: <span className="mono">[music: نام]</span> یا <span className="mono">[sfx: نام]</span></div>
          <div className="grid g3">
            <Drop accept="audio/wav,.wav" onFiles={up('music')}>موسیقی</Drop>
            <Drop accept="audio/wav,.wav" onFiles={up('sfx')}>افکت</Drop>
            <Drop accept="audio/wav,.wav" onFiles={up('ambience')}>محیط</Drop>
          </div>
          <AssetList kinds={['music', 'sfx', 'ambience']} />
        </div>
      </div>
    </div>
  );
}

const SUB_FA: [SubtitleStyle['style'], string][] = [['box', 'جعبه با برچسب نام'], ['shadow', 'متن با سایه'], ['karaoke', 'کلمه‌به‌کلمه']];
export function SubtitleEditor({ project, onSaved }: { project: Project; onSaved: (p: Project) => void }) {
  const [s, setS] = useState<SubtitleStyle>(subtitleOf(project));
  const { busy, run } = useAction();
  const set = (patch: Partial<SubtitleStyle>) => setS({ ...s, ...patch });
  return (
    <div className="card col"><b>زیرنویس</b>
      {s.detected && <div className="small muted">از روی کلیپ مرجع تشخیص داده شده؛ می‌تونی عوضش کنی.</div>}
      <Seg value={s.style} onChange={(style) => set({ style })} options={SUB_FA} />
      <div className="grid g3">
        <label className="row small"><input type="checkbox" checked={s.burn} onChange={(e) => set({ burn: e.target.checked })} /> روی تصویر بسوزه (اگه نه، فقط فایل SRT/VTT و ترک زیرنویس)</label>
        <label className="row small"><input type="checkbox" checked={s.chip} onChange={(e) => set({ chip: e.target.checked })} /> برچسب نام گوینده</label>
        <label className="f small">اندازه ({fa(Math.round(s.size * 100))}٪)<input type="range" min={0.6} max={1.6} step={0.05} value={s.size} onChange={(e) => set({ size: +e.target.value })} /></label>
        <label className="f small">ارتفاع ({s.y ? fa(Math.round(s.y * 100)) + '٪' : 'خودکار'})<input type="range" min={0} max={0.95} step={0.01} value={s.y} onChange={(e) => set({ y: +e.target.value < 0.5 ? 0 : +e.target.value })} /></label>
        <label className="f small">رنگ جعبه<input type="color" value={s.boxColor} onChange={(e) => set({ boxColor: e.target.value })} /></label>
        <label className="f small">شفافیت جعبه ({fa(Math.round(s.boxAlpha * 100))}٪)<input type="range" min={0} max={1} step={0.02} value={s.boxAlpha} onChange={(e) => set({ boxAlpha: +e.target.value })} /></label>
        <label className="f small">رنگ متن<input type="color" value={s.textColor} onChange={(e) => set({ textColor: e.target.value })} /></label>
        <label className="f small">رنگ برچسب (خالی = رنگ شخصیت)<div className="row"><input type="color" value={s.chipColor ?? project.palette.accent} onChange={(e) => set({ chipColor: e.target.value })} />{s.chipColor && <button className="btn sm ghost" onClick={() => set({ chipColor: undefined })}>رنگ شخصیت</button>}</div></label>
      </div>
      <div className="row">
        <div style={{ background: '#6a8f5a', padding: '28px 20px 14px', borderRadius: 10, flex: 1, display: 'flex', justifyContent: 'center' }}>
          <div style={{ position: 'relative', background: s.style === 'box' ? hexA(s.boxColor, s.boxAlpha) : 'transparent', color: s.textColor, padding: '10px 22px', borderRadius: 14, fontSize: 18 * s.size, textShadow: s.style !== 'box' ? '0 2px 4px #000' : undefined }}>
            {s.chip && <span style={{ position: 'absolute', top: -14, right: 16, background: s.chipColor ?? project.palette.accent, color: '#fff', borderRadius: 999, padding: '1px 12px', fontSize: 13 }}>زاگو</span>}
            این یک نمونه زیرنویس است
          </div>
        </div>
      </div>
      <div><button className="btn primary" disabled={!!busy} onClick={() => run('sub', async () => { const np = await api.setSubtitle(project.id, { ...s, detected: false }); onSaved(np); setS(subtitleOf(np)); }, 'زیرنویس ذخیره شد')}>ذخیره زیرنویس</button></div>
    </div>
  );
}
const hexA = (h: string, a: number) => h + Math.round(a * 255).toString(16).padStart(2, '0');
