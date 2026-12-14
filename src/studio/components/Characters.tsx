import { isPerson } from '../../core/people';
import React, { useEffect, useState } from 'react';
import type { Character, CharacterLook, Expression, Project, Role } from '../../core/types';
import { GEMINI_VOICES, ROLE_FA } from '../../core/script/casting';
import { EMOTION_FA } from '../../core/script/emotion';
import { api } from '../api';
import { go } from '../App';
import { CharacterCanvas } from './CharacterCanvas';
import type { ClipAnalysis } from '../../core/types';
import { CharacterKit, RefPicker } from './References';
import { Drop, fa, useAction } from './ui';

const EXPRS: Expression[] = ['neutral', 'happy', 'laugh', 'sad', 'angry', 'surprised', 'scared', 'thinking', 'suspicious', 'shy', 'worried', 'determined', 'sleepy'];

export function Characters({ project, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const [sel, setSel] = useState<string | null>(null);
  const [name, setName] = useState(''); const [desc, setDesc] = useState('');
  const { busy, run } = useAction();
  const cur = project.characters.find((c) => c.id === sel);
  const replace = (c: Character) => onChange({ ...project, characters: project.characters.map((x) => (x.id === c.id ? c : x)) });
  const add = () => run('add', async () => { const c = await api.addCharacter(project.id, name.trim(), desc); onChange({ ...project, characters: [...project.characters, c] }); setName(''); setDesc(''); setSel(c.id); }, 'شخصیت طراحی شد');

  const [refs, setRefs] = useState<ClipAnalysis[]>([]);
  useEffect(() => { void api.references(project.id).then((rs) => setRefs(rs.filter((r) => r.status === 'ready'))).catch(() => {}); }, [project.id]);
  const reloadProject = async () => onChange(await api.project(project.id));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setPicked((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const removeChars = (ids: string[]) => {
    if (!ids.length) return;
    const names = project.characters.filter((c) => ids.includes(c.id)).map((c) => c.name).join('، ');
    if (!confirm(`${fa(ids.length)} شخصیت حذف بشه؟\n${names}\n\nطرح و تصویرهاشون هم پاک می‌شه و برگشت ندارد.`)) return;
    void run('delc', async () => { for (const id of ids) await api.deleteCharacter(project.id, id); setPicked(new Set()); await reloadProject(); }, 'حذف شد');
  };
  if (cur) return <CharacterEditor project={project} c={cur} onBack={() => setSel(null)} onChange={replace} onProject={onChange} />;
  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="card">
        <div className="small muted" style={{ marginBottom: 10 }}>
          شخصیت‌ها خودکار از سناریو ساخته می‌شن (نقش، سن، ظاهر و صدا از روی اسم و توضیح تشخیص داده می‌شه). این‌جا می‌تونی از قبل تعریفشون کنی یا طرح خودت رو آپلود کنی.
        </div>
        <div className="row">
          <input className="input" style={{ maxWidth: 200 }} placeholder="نام" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input" style={{ flex: 1 }} placeholder="توضیح: مثلاً «دختر ۹ ساله، کنجکاو، روسری صورتی، هودی آبی»" value={desc} onChange={(e) => setDesc(e.target.value)} />
          <button className="btn primary" disabled={!name.trim() || !!busy} onClick={add}>طراحی شخصیت</button>
        </div>
      </div>
      <div className="card col">
        <h3>از کجا شخصیت‌ها رو بسازیم؟</h3>
        <div className="small muted">
          سه راه داری و می‌تونی ترکیبشون کنی: ۱) از روی <b>سناریو</b> (خودکار، با اسم و توضیح)، ۲) از روی <b>کلیپ مرجع یا ریپو</b> (پایین)، ۳) روی هر شخصیت کلیک کن و <b>توضیحش رو عوض کن</b>، <b>تصویر خودت رو بده</b> یا <b>«از کلیپ مرجع»</b> دوباره بگیر.
        </div>
        {refs.length ? refs.map((r) => (
          <details key={r.id}>
            <summary className="small"><b>{r.name}</b> — استخراج شخصیت‌ها از این کلیپ ({fa(r.candidates.filter((x) => isPerson(x)).length)} تصویر آدم)</summary>
            <div style={{ marginTop: 10 }}>
              <CharacterKit project={project} r={r} onDone={() => void reloadProject()} />
              <button className="btn sm primary" style={{ marginTop: 8, marginInlineEnd: 8 }} disabled={!!busy} onClick={() => run('au', async () => { const o = await api.cast(project.id, r.id); await reloadProject(); if (!o.applied.length) throw new Error('شخصیتی در فریم‌ها پیدا نشد'); if (o.via === 'colors') throw new Error('بدون کلید Google AI Studio فقط رنگ‌ها خوانده شد؛ برای تشخیص دقیق (مو، روسری، عینک، سن، جنسیت) کلید رو در «کلیدها و تنظیمات» بده'); }, 'شخصیت‌ها با کد ساخته شدن؛ پایین ببین')}>⚡ ساخت شخصیت‌ها با کد از روی کلیپ</button>
              <button className="btn sm danger" style={{ marginTop: 8, marginInlineEnd: 8 }} onClick={() => { if (confirm(`کلیپ «${r.name}» و همهٔ داده‌های استخراج‌شده ازش (فیگورها، پس‌زمینه‌ها، شخصیت‌های ساخته‌شده از اون، سبک) حذف بشه؟`)) void run('dr', async () => { await api.deleteReference(project.id, r.id, confirm('همهٔ شخصیت‌های پروژه هم حذف بشن؟\n(تأیید = همه حذف شن؛ انصراف = فقط شخصیت‌هایی که از همین کلیپ ساخته شدن)')); setRefs((x) => x.filter((y) => y.id !== r.id)); await reloadProject(); }, 'کلیپ و داده‌هاش حذف شد'); }}>حذف کلیپ و همهٔ داده‌هایش</button>
              <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => run('ra', async () => { await api.reanalyze(project.id, r.id); go({ page: 'project', id: project.id, tab: 'sources' }); }, 'تحلیل دوباره شروع شد؛ بعدش برگرد اینجا')}>تحلیل دوبارهٔ این کلیپ</button>
            </div>
          </details>
        )) : <div className="small dim">کلیپ مرجعی نیست. در مرحلهٔ «۱. منابع» اضافه‌ش کن.</div>}
      </div>
      {project.characters.length ? (<>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" onClick={() => setPicked(picked.size === project.characters.length ? new Set() : new Set(project.characters.map((c) => c.id)))}>{picked.size === project.characters.length ? 'لغو انتخاب' : 'انتخاب همه'}</button>
          <button className="btn sm danger" disabled={!picked.size || !!busy} onClick={() => removeChars([...picked])}>🗑 حذف {fa(picked.size)} انتخاب‌شده</button>
        </div>
        <div className="cards">
          {project.characters.map((c) => (
            <div key={c.id} className="card click" onClick={() => setSel(c.id)} style={{ padding: 10, position: 'relative', outline: picked.has(c.id) ? '2px solid var(--brand)' : undefined }}>
              <div className="row" style={{ position: 'absolute', top: 8, insetInlineStart: 8, insetInlineEnd: 8, zIndex: 1 }} onClick={(e) => e.stopPropagation()}>
                <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} title="انتخاب" />
                <div className="spacer" />
                <button className="btn sm danger" title="حذف این شخصیت" onClick={() => removeChars([c.id])}>🗑</button>
              </div>
              <CharacterCanvas project={project} c={c} height={250} />
              <div className="row" style={{ marginTop: 8 }}>
                <span className="dot" style={{ width: 10, height: 10, borderRadius: 5, background: c.color }} />
                <b>{c.name}</b><div className="spacer" />{c.custom && <span className="chip ok">طرح شما</span>}
              </div>
              <div className="small muted">{ROLE_FA[c.role]} · {fa(c.age)} ساله · صدا: <span className="mono">{c.voice.voiceName}</span></div>
            </div>
          ))}
        </div>
      </>) : <div className="empty">هنوز شخصیتی نیست. یک سناریو بنویس و «تحلیل» رو بزن، یا این‌جا اضافه کن.</div>}
    </div>
  );
}

function CharacterEditor({ project, c, onBack, onChange, onProject }: { project: Project; c: Character; onBack: () => void; onChange: (c: Character) => void; onProject: (p: Project) => void }) {
  const [expr, setExpr] = useState<Expression>('happy');
  const [talking, setTalking] = useState(false);
  const [uploadExpr, setUploadExpr] = useState<Expression>('neutral');
  const { busy, run } = useAction();
  const save = (patch: Partial<Character>) => { const next = { ...c, ...patch }; onChange(next); void run('save', () => api.updateCharacter(project.id, c.id, patch)); };
  const look = (patch: Partial<CharacterLook>) => save({ look: { ...c.look, ...patch } });
  const color = (k: keyof CharacterLook, l: string) => <label className="f" style={{ alignItems: 'center' }}>{l}<input type="color" value={String(c.look[k])} onChange={(e) => look({ [k]: e.target.value } as Partial<CharacterLook>)} /></label>;
  const upload = (talk: boolean) => async (files: { name: string; mime: string; data: string }[]) => {
    await run('up', async () => {
      const a = await api.upload(project.id, { kind: 'character', name: `${c.name}-${uploadExpr}${talk ? '-talk' : ''}`, mime: files[0].mime, data: files[0].data, target: c.id, expression: uploadExpr + (talk ? ':talk' : '') });
      const p = await api.project(project.id); onProject(p); void a;
    }, 'تصویر شخصیت ثبت شد');
  };
  const clearCustom = () => save({ custom: undefined });

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row"><button className="btn ghost" onClick={onBack}>→ همه شخصیت‌ها</button><h2>{c.name}</h2><div className="spacer" />
        <button className="btn danger" onClick={() => { if (confirm('حذف این شخصیت؟')) void run('del', async () => { await api.deleteCharacter(project.id, c.id); onProject({ ...project, characters: project.characters.filter((x) => x.id !== c.id) }); onBack(); }); }}>حذف</button></div>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(260px, 360px) 1fr', alignItems: 'start' }}>
        <div className="card col">
          <CharacterCanvas project={project} c={c} expression={expr} talking={talking} height={400} />
          <select className="input" value={expr} onChange={(e) => setExpr(e.target.value as Expression)}>{EXPRS.map((x) => <option key={x} value={x}>{EMOTION_FA[x] ?? x}</option>)}</select>
          <label className="row small"><input type="checkbox" checked={talking} onChange={(e) => setTalking(e.target.checked)} /> پیش‌نمایش حرف زدن</label>
          {!c.custom && <button className="btn" disabled={!!busy} onClick={() => run('re', async () => onChange(await api.redesignCharacter(project.id, c.id, undefined, Math.floor(Math.random() * 1000) + 1)))}>🎲 طراحی دوباره ظاهر</button>}
        </div>
        <div className="col" style={{ gap: 16 }}>
          <div className="card grid g2">
            <label className="f">نام<input className="input" value={c.name} onChange={(e) => save({ name: e.target.value })} /></label>
            <label className="f">نام‌های دیگر در سناریو (با ،)<input className="input" value={c.aliases.join('، ')} onChange={(e) => save({ aliases: e.target.value.split(/[,،]\s*/).filter(Boolean) })} /></label>
            <label className="f">نقش
              <select className="input" value={c.role} onChange={(e) => save({ role: e.target.value as Role })}>{Object.entries(ROLE_FA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="f">سن<input className="input" type="number" value={c.age} onChange={(e) => save({ age: +e.target.value })} /></label>
            <label className="f">تعداد اعضا (گروه، مثل «میمون‌ها»)<input className="input" type="number" min={1} max={8} value={c.group ?? 1} onChange={(e) => save({ group: Math.max(1, Math.min(8, +e.target.value || 1)) })} /></label>
            <label className="f" style={{ gridColumn: '1 / -1' }}>شخصیت و توضیح
              <div className="row"><input className="input" style={{ flex: 1 }} defaultValue={c.personality} id="pers" />
                <button className="btn" onClick={() => { const v = (document.getElementById('pers') as HTMLInputElement).value; void run('re', async () => onChange(await api.redesignCharacter(project.id, c.id, v, 0)), 'دوباره تحلیل و طراحی شد'); }}>تحلیل دوباره</button></div></label>
          </div>
          <div className="card">
            <h3>صدا (Google AI Studio)</h3>
            <div className="grid g3" style={{ marginTop: 10 }}>
              <label className="f">صدای پایه
                <select className="input mono" value={c.voice.voiceName} onChange={(e) => save({ voice: { ...c.voice, voiceName: e.target.value } })}>
                  {Object.entries(GEMINI_VOICES).map(([k, v]) => <option key={k} value={k}>{k} — {v.gender === 'female' ? 'زن' : 'مرد'}، {v.tone}</option>)}</select></label>
              <label className="f">زیر و بمی (نیم‌پرده): {c.voice.pitch}<input type="range" min={-5} max={6} step={0.5} value={c.voice.pitch} onChange={(e) => save({ voice: { ...c.voice, pitch: +e.target.value } })} /></label>
              <label className="f">سرعت: {c.voice.rate}<input type="range" min={0.7} max={1.3} step={0.05} value={c.voice.rate} onChange={(e) => save({ voice: { ...c.voice, rate: +e.target.value } })} /></label>
              <label className="f" style={{ gridColumn: '1 / -1' }}>پرسونای صدا (دستور کارگردان برای TTS)<input className="input" value={c.voice.persona} onChange={(e) => save({ voice: { ...c.voice, persona: e.target.value } })} /></label>
            </div>
          </div>
          {!c.custom && (
            <div className="card">
              <h3>ظاهر</h3>
              <div className="row" style={{ gap: 14, marginTop: 10 }}>
                {color('skin', 'پوست')}{color('hair', 'مو')}{color('outfitColor', 'لباس')}{color('outfitColor2', 'لباس ۲')}{color('pants', 'شلوار')}{color('headwearColor', 'کلاه/روسری')}{color('shoes', 'کفش')}
              </div>
              <div className="grid g3" style={{ marginTop: 12 }}>
                <label className="f">مو<select className="input" value={c.look.hairStyle} onChange={(e) => look({ hairStyle: e.target.value as CharacterLook['hairStyle'] })}>
                  {[['short', 'کوتاه'], ['spiky', 'سیخ'], ['long', 'بلند'], ['bun', 'گوجه‌ای'], ['ponytail', 'دم‌اسبی'], ['curly', 'فرفری'], ['bald', 'کچل'], ['none', 'بدون']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label className="f">سرپوش<select className="input" value={c.look.headwear} onChange={(e) => look({ headwear: e.target.value as CharacterLook['headwear'] })}>
                  {[['none', 'هیچ'], ['headscarf', 'روسری'], ['cap', 'کپ'], ['beanie', 'کلاه بافتنی'], ['strawHat', 'حصیری'], ['cowboyHat', 'کابوی'], ['witchHat', 'جادوگر'], ['crown', 'تاج']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label className="f">لباس<select className="input" value={c.look.outfit} onChange={(e) => look({ outfit: e.target.value as CharacterLook['outfit'] })}>
                  {[['shirt', 'پیراهن'], ['hoodie', 'هودی'], ['dress', 'لباس بلند'], ['coat', 'کت'], ['cardigan', 'ژاکت'], ['apron', 'پیش‌بند'], ['suit', 'کت‌وشلوار'], ['stripes', 'راه‌راه']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label className="f">قد: {c.look.height}<input type="range" min={0.5} max={1.2} step={0.02} value={c.look.height} onChange={(e) => look({ height: +e.target.value })} /></label>
                <label className="f">هیکل: {c.look.build}<input type="range" min={0.8} max={1.3} step={0.02} value={c.look.build} onChange={(e) => look({ build: +e.target.value })} /></label>
                <div className="col small">
                  <label className="row"><input type="checkbox" checked={c.look.glasses} onChange={(e) => look({ glasses: e.target.checked })} /> عینک</label>
                  <label className="row"><input type="checkbox" checked={c.look.beard} onChange={(e) => look({ beard: e.target.checked })} /> ریش</label>
                </div>
              </div>
            </div>
          )}
          <div className="card col">
            <h3>از کلیپ مرجع</h3>
            <div className="small muted">یکی از آدم‌های کلیپ‌های مرجع رو انتخاب کن تا همین شخصیت از روی اون ساخته بشه (تصویر مستقیم، یا فقط رنگ‌ها با طراحی کد).</div>
            <RefPicker project={project} character={c} onDone={() => void api.project(project.id).then(onProject)} />
          </div>
          <div className="card">
            <div className="row"><h3>طرح خودت</h3><div className="spacer" />{c.custom && <button className="btn sm danger" onClick={clearCustom}>برگشت به طراحی خودکار</button>}</div>
            <div className="small muted" style={{ margin: '6px 0 10px' }}>یک PNG با پس‌زمینه شفاف، تمام‌قد و رو به جلو. برای هر حالت چهره می‌تونی تصویر جدا بدی؛ نسخه «دهان باز» برای لب‌خوانی استفاده می‌شه. اگر برای حالتی تصویر نباشه، حالت عادی استفاده می‌شه.</div>
            <div className="row" style={{ marginBottom: 10 }}>
              <select className="input" style={{ maxWidth: 200 }} value={uploadExpr} onChange={(e) => setUploadExpr(e.target.value as Expression)}>{EXPRS.map((x) => <option key={x} value={x}>{EMOTION_FA[x] ?? x}{c.custom?.expressions[x] ? ' ✓' : ''}</option>)}</select>
            </div>
            <div className="grid g2">
              <Drop accept="image/png,image/webp,image/*" onFiles={upload(false)}>تصویر حالت «{EMOTION_FA[uploadExpr] ?? uploadExpr}»</Drop>
              <Drop accept="image/png,image/webp,image/*" onFiles={upload(true)}>نسخه دهان باز (اختیاری)</Drop>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
