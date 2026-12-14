import React, { useEffect, useState } from 'react';
import type { AssetKind, CharacterStyle, Project } from '../../core/types';
import { STYLE_LABELS } from '../../core/formats';
import { slugify } from '../../core/util';
import { api, type ProjectFull } from '../api';
import { go } from '../App';
import { Characters } from './Characters';
import { PaletteEditor, StructureEditor, paletteFromImage } from './Wizard';
import { Drop, Seg, fa, useAction } from './ui';

export function ProjectPage({ id, tab = 'episodes', onChanged }: { id: string; tab?: string; onChanged: () => void }) {
  const [p, setP] = useState<ProjectFull | null>(null);
  const { busy, run } = useAction();
  useEffect(() => { api.project(id).then(setP).catch(() => setP(null)); }, [id]);
  if (!p) return <div className="page">…</div>;
  const setProject = (np: Project) => setP({ ...p, ...np, episodes: p.episodes });
  const saveProject = (patch: Partial<Project>) => run('save', async () => { const np = await api.updateProject(p.id, patch); setProject(np); onChanged(); }, 'ذخیره شد');
  const reload = async () => setP(await api.project(id));
  const newEp = () => run('ep', async () => { const e = await api.createEpisode(p.id, { title: `قسمت ${p.episodes.length + 1}` }); go({ page: 'episode', id: p.id, eid: e.id }); });

  const tabs: [string, string][] = [['episodes', 'قسمت‌ها'], ['characters', `شخصیت‌ها (${fa(p.characters.length)})`], ['brand', 'برند و ساختار'], ['assets', 'فایل‌ها و محیط‌ها']];
  return (
    <div className="page">
      <div className="head">
        {p.logoAssetId ? <img src={api.assetUrl(p.id, p.logoAssetId)} style={{ height: 40, maxWidth: 120, objectFit: 'contain' }} /> : <div className="swatch" style={{ width: 40, height: 40, background: p.palette.primary }} />}
        <div><h1>{p.name}</h1><div className="small muted">{p.kind === 'explainer' ? 'موشن‌گرافیک' : 'داستانی · ' + STYLE_LABELS[p.characterStyle]}</div></div>
        <div className="grow" />
        <button className="btn primary" disabled={!!busy} onClick={newEp}>＋ قسمت جدید</button>
      </div>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => go({ page: 'project', id, tab: k })}>{l}</button>)}</div>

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
