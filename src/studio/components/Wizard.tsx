import React, { useMemo, useState } from 'react';
import type { CharacterStyle, Palette, Project, ProjectKind, ProjectStructure } from '../../core/types';
import { PALETTES, STYLE_LABELS, defaultStructure } from '../../core/formats';
import { mix, shade } from '../../core/util';
import { api, uploadReference } from '../api';
import { go } from '../App';
import { Drop, PaletteBar, Progress, Seg, fa, fmtSize, useAction, type Picked } from './ui';

/** pure-code palette extraction from a logo (colour quantisation, no AI) */
export async function paletteFromImage(dataUrl: string): Promise<Palette | null> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const c = document.createElement('canvas'); c.width = c.height = 72;
  const x = c.getContext('2d')!; x.drawImage(img, 0, 0, 72, 72);
  const d = x.getImageData(0, 0, 72, 72).data;
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx < 40 || mn > 225 || mx - mn < 28) continue; // skip near black/white/grey
    const k = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5);
    const e = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += r; e.g += g; e.b += b; buckets.set(k, e);
  }
  const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const cols = [...buckets.values()].sort((a, b) => b.n - a.n).map((e) => ({ hex: hex(e.r / e.n, e.g / e.n, e.b / e.n), rgb: [e.r / e.n, e.g / e.n, e.b / e.n] }));
  const picked: typeof cols = [];
  for (const c2 of cols) if (picked.every((p) => Math.hypot(p.rgb[0] - c2.rgb[0], p.rgb[1] - c2.rgb[1], p.rgb[2] - c2.rgb[2]) > 70)) picked.push(c2);
  if (!picked.length) return null;
  const primary = picked[0].hex, secondary = picked[1]?.hex ?? mix(primary, '#2ad4d9', 0.6), accent = picked[2]?.hex ?? secondary;
  return { name: 'از روی لوگو', primary, secondary, accent, bg: mix(shade(primary, -0.75), '#12101c', 0.5), surface: mix(primary, '#ffffff', 0.92), text: '#ffffff', warm: '#ffc94a' };
}

export function PaletteEditor({ value, onChange }: { value: Palette; onChange: (p: Palette) => void }) {
  const keys: [keyof Palette, string][] = [['primary', 'اصلی'], ['secondary', 'دوم'], ['accent', 'تاکید'], ['bg', 'پس‌زمینه تیره'], ['surface', 'کارت روشن'], ['text', 'متن'], ['warm', 'نور گرم']];
  return (
    <div className="col">
      <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
        {PALETTES.map((p) => (
          <button key={p.name} className={'palopt' + (p.name === value.name ? ' on' : '')} onClick={() => onChange(p)}>
            <PaletteBar colors={[p.primary, p.secondary, p.accent, p.bg, p.warm]} /><div className="small" style={{ marginTop: 6 }}>{p.name}</div>
          </button>
        ))}
      </div>
      <div className="row" style={{ gap: 14 }}>
        {keys.map(([k, l]) => (
          <label key={k} className="f" style={{ alignItems: 'center' }}>{l}
            <input type="color" value={value[k]} onChange={(e) => onChange({ ...value, name: value.name.startsWith('سفارشی') ? value.name : 'سفارشی', [k]: e.target.value })} />
          </label>
        ))}
      </div>
    </div>
  );
}

export function StructureEditor({ kind, value, onChange }: { kind: ProjectKind; value: ProjectStructure; onChange: (s: ProjectStructure) => void }) {
  const set = <K extends keyof ProjectStructure>(k: K, v: ProjectStructure[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="grid g2">
      <label className="f">عنوان سری<input className="input" value={value.seriesTitle} onChange={(e) => set('seriesTitle', e.target.value)} /></label>
      <label className="f">برچسب قسمت (‎{'{n}'}‎ = شماره)<input className="input" value={value.episodeLabel} onChange={(e) => set('episodeLabel', e.target.value)} /></label>
      <label className="f">شروع
        <select className="input" value={value.intro} onChange={(e) => set('intro', e.target.value as ProjectStructure['intro'])}>
          <option value="titleCard">تابلوی عنوان</option><option value="hook">هوک (جمله اول)</option><option value="none">بدون مقدمه</option>
        </select></label>
      <label className="f">پایان
        <select className="input" value={value.outro} onChange={(e) => set('outro', e.target.value as ProjectStructure['outro'])}>
          <option value="brandCard">کارت برند با شخصیت‌ها</option><option value="cta">دعوت به فالو/سابسکرایب</option><option value="question">سوال از مخاطب</option><option value="nextPart">ادامه دارد…</option>
        </select></label>
      <label className="f">دعوت به اقدام اینستاگرام<input className="input" value={value.ctaInstagram} onChange={(e) => set('ctaInstagram', e.target.value)} /></label>
      <label className="f">دعوت به اقدام یوتیوب<input className="input" value={value.ctaYoutube} onChange={(e) => set('ctaYoutube', e.target.value)} /></label>
      <label className="f">هشتگ‌ها (با فاصله)<input className="input" value={value.hashtags.join(' ')} onChange={(e) => set('hashtags', e.target.value.split(/[\s,،]+/).map((h) => h.replace(/^#/, '')).filter(Boolean))} /></label>
      {kind === 'explainer'
        ? <label className="f">برچسب بالای قاب<input className="input" value={value.headerPill ?? ''} onChange={(e) => set('headerPill', e.target.value)} /></label>
        : <label className="f">شمارنده (اختیاری، مثل «روز {'{n}'} از ۷»)
          <input className="input" value={value.dayCounter?.label ?? ''} placeholder="روز {n}" onChange={(e) => set('dayCounter', e.target.value ? { label: e.target.value, total: value.dayCounter?.total ?? 7 } : undefined)} /></label>}
    </div>
  );
}

export function Wizard({ onCreated }: { onCreated: (p: Project) => void }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ProjectKind>('story');
  const [description, setDescription] = useState('');
  const [palette, setPalette] = useState<Palette>(PALETTES[0]);
  const [logo, setLogo] = useState<Picked | null>(null);
  const [logoText, setLogoText] = useState('');
  const [style, setStyle] = useState<CharacterStyle>('toon');
  const [structure, setStructure] = useState<ProjectStructure | null>(null);
  const [sample, setSample] = useState(true);
  const [clips, setClips] = useState<File[]>([]);
  const [repo, setRepo] = useState({ url: '', ref: '', path: '' });
  const [prog, setProg] = useState<{ v: number; label: string } | null>(null);
  const { busy, run } = useAction();
  const st = useMemo(() => structure ?? defaultStructure(kind, name || 'سری من'), [structure, kind, name]);

  const onLogo = async (f: Picked[]) => {
    setLogo(f[0]);
    const p = await paletteFromImage(f[0].data).catch(() => null);
    if (p) setPalette(p);
  };
  const create = () => run('create', async () => {
    const p = await api.createProject({ name: name.trim(), kind, description, palette, structure: st, characterStyle: style, logoText: logoText || name, sample });
    if (logo) await api.upload(p.id, { kind: 'logo', name: 'logo', mime: logo.mime, data: logo.data });
    for (const [i, f] of clips.entries()) {
      try { await uploadReference(p.id, f, (v) => setProg({ v, label: `آپلود کلیپ ${fa(i + 1)} از ${fa(clips.length)}: ${f.name}` })); }
      catch (e) { alert(`آپلود ${f.name} ناموفق بود: ${(e as Error).message}`); }
    }
    if (repo.url.trim()) {
      setProg({ v: 1, label: 'شروع خواندن ریپو…' });
      await api.importRepo(p.id, { url: repo.url.trim(), ref: repo.ref.trim() || undefined, path: repo.path.trim() || undefined }).catch((e: Error) => alert(`ریپو: ${e.message}`));
    }
    setProg(null);
    onCreated(p);
    if (clips.length || repo.url.trim()) go({ page: 'project', id: p.id, tab: 'references' });
  }, 'پروژه ساخته شد');

  const steps = ['نام و نوع', 'پالت و لوگو', 'کلیپ‌های مرجع و ریپو', 'ساختار و سبک'];
  const last = steps.length - 1;
  return (
    <div className="page" style={{ maxWidth: 980 }}>
      <div className="head"><h1>پروژه جدید</h1></div>
      <div className="steps">{steps.map((s, i) => <div key={s} className={'step' + (i === step ? ' on' : i < step ? ' done' : '')}>{i < step ? '✓ ' : ''}{s}</div>)}</div>
      <div className="card">
        {step === 0 && (
          <div className="col" style={{ gap: 16 }}>
            <label className="f">نام پروژه<input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: پرونده‌های نیکا" /></label>
            <div className="col" style={{ gap: 6 }}>
              <span className="small muted">نوع کلیپ</span>
              <div className="grid g2">
                {([['story', 'داستانی / کارتونی', 'شخصیت‌ها، دیالوگ، دوربین سینمایی، صداگذاری احساسی'], ['explainer', 'موشن‌گرافیک / معرفی', 'تایپوگرافی متحرک، کارت، آمار، لیست، تصویر — مثل ریل معرفی بازی']] as const).map(([k, t, d]) => (
                  <button key={k} className={'palopt' + (kind === k ? ' on' : '')} style={{ padding: 14 }} onClick={() => { setKind(k); setStructure(null); }}><b>{t}</b><div className="small muted">{d}</div></button>
                ))}
              </div>
            </div>
            <label className="f">توضیح کوتاه (اختیاری، برای کپشن‌ها)<textarea className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          </div>
        )}
        {step === 1 && (
          <div className="col" style={{ gap: 18 }}>
            <div className="grid g2">
              <div className="col">
                <b>لوگو</b>
                <Drop accept="image/*" onFiles={onLogo}>
                  {logo ? <img src={logo.data} style={{ maxHeight: 90, maxWidth: '100%' }} /> : <>فایل لوگو رو اینجا بنداز (PNG شفاف بهتره)<div className="small dim">پالت رنگ از روی لوگو ساخته می‌شه</div></>}
                </Drop>
                {logo && <button className="btn sm ghost" onClick={() => setLogo(null)}>حذف لوگو</button>}
              </div>
              <label className="f">یا متن لوگو (اگه فایل نداری)<input className="input" value={logoText} placeholder={name} onChange={(e) => setLogoText(e.target.value)} /></label>
            </div>
            <div className="col"><b>پالت رنگ</b><PaletteEditor value={palette} onChange={setPalette} /></div>
          </div>
        )}
        {step === 2 && (
          <div className="col" style={{ gap: 18 }}>
            <div className="col"><b>کلیپ‌های مرجع (اختیاری)</b>
              <span className="small muted">اگه کلیپی داری که می‌خوای قسمت‌های جدید شبیهش باشن، اینجا بده. بعد از ساخت پروژه با کد تحلیل می‌شه: ریتم کات‌ها، اندازه و حرکت دوربین، ترنزیشن‌ها، رنگ، سبک زیرنویس، موسیقی و گوینده‌ها؛ و شخصیت‌ها و پس‌زمینه‌هاش برای استفاده جدا می‌شن.</span>
              <Drop accept="video/*" multiple onFiles={(f) => setClips([...clips, ...f.map((x) => x.file)])}>کلیپ‌ها رو اینجا بنداز (mp4, mov, webm)</Drop>
              {clips.map((f, i) => <div key={i} className="item small"><span className="mono">{f.name}</span><span className="muted">{fmtSize(f.size)}</span><div className="spacer" /><button className="btn sm ghost" onClick={() => setClips(clips.filter((_, j) => j !== i))}>حذف</button></div>)}
            </div>
            <div className="col"><b>ریپوی فایل‌ها (اختیاری)</b>
              <span className="small muted">اگه تصویر شخصیت‌ها، محیط‌ها، لوگو، سناریوها یا کلیپ‌هات تو یک ریپوی گیت هستن، آدرسش رو بده تا خونده و وارد پروژه بشن. برای ریپوی خصوصی GitHub توکن رو در تنظیمات بذار.</span>
              <div className="grid" style={{ gridTemplateColumns: '2fr 1fr 1fr' }}>
                <input className="input mono" placeholder="https://github.com/owner/repo" value={repo.url} onChange={(e) => setRepo({ ...repo, url: e.target.value })} />
                <input className="input mono" placeholder="شاخه (اختیاری)" value={repo.ref} onChange={(e) => setRepo({ ...repo, ref: e.target.value })} />
                <input className="input mono" placeholder="زیرپوشه (اختیاری)" value={repo.path} onChange={(e) => setRepo({ ...repo, path: e.target.value })} />
              </div>
            </div>
          </div>
        )}
        {step === 3 && (
          <div className="col" style={{ gap: 18 }}>
            {kind === 'story' && (
              <div className="col"><b>سبک طراحی شخصیت‌ها</b>
                <Seg value={style} onChange={setStyle} options={Object.entries(STYLE_LABELS) as [CharacterStyle, string][]} />
                <span className="small muted">شخصیت‌ها یک بار در این پروژه طراحی می‌شن و در همه قسمت‌ها ثابت می‌مونن. هر وقت خواستی می‌تونی طرح خودت رو جایگزین کنی.</span>
              </div>
            )}
            <StructureEditor kind={kind} value={st} onChange={setStructure} />
            <label className="row small"><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} /> یک قسمت نمونه با سناریوی آماده هم بساز</label>
          </div>
        )}
        {prog && <div style={{ marginTop: 14 }}><Progress value={prog.v} label={prog.label} /></div>}
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>قبلی</button>}
        <div className="spacer" />
        {step < last
          ? <button className="btn primary" disabled={!name.trim()} onClick={() => setStep(step + 1)}>بعدی</button>
          : <button className="btn primary" disabled={!!busy} onClick={create}>{busy ? 'در حال ساخت…' : 'ساخت پروژه'}</button>}
      </div>
    </div>
  );
}
