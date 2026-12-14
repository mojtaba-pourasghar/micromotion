import React, { useEffect, useState } from 'react';
import { api, type MaskedSettings } from '../api';
import { useAction } from './ui';

export function Settings() {
  const [s, setS] = useState<MaskedSettings | null>(null);
  const [gk, setGk] = useState('');
  const [acc, setAcc] = useState('');
  const [tok, setTok] = useState('');
  const [gh, setGh] = useState('');
  const { busy, run } = useAction();
  useEffect(() => { api.settings().then(setS).catch(() => {}); }, []);
  const upd = (b: Record<string, unknown>, ok?: string) => run('s', async () => setS(await api.updateSettings(b)), ok);
  if (!s) return <div className="page">…</div>;
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <div className="head"><h1>کلیدها و تنظیمات</h1></div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="small muted">
          استودیو فقط از دو سرویس بیرونی استفاده می‌کنه: <b>Google AI Studio</b> برای صدا و <b>Cloudflare Workers AI</b> برای تصویر پس‌زمینه.
          تحلیل سناریو، تشخیص نقش و احساس، انتخاب صدا، کارگردانی، دوربین، افکت، موسیقی، صدای محیط، کاور و کپشن همه با کد انجام می‌شن.
          کلیدها فقط روی سرور (پوشه <span className="mono">data/</span>) ذخیره می‌شن و این‌جا فقط چند کاراکتر اول و آخرشون نمایش داده می‌شه.
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ marginBottom: 10 }}><h2>Google AI Studio — صدا</h2><div className="spacer" /><span className="chip">{s.gemini.length} کلید</span></div>
        <div className="list" style={{ marginBottom: 10 }}>
          {s.gemini.map((k) => (
            <div key={k.index} className="item"><span className="mono">{k.fingerprint}</span>
              {k.exhausted ? <span className="chip warn">سهمیه امروز تمام شده</span> : <span className="chip ok">فعال</span>}
              <div className="spacer" /><button className="btn sm danger" onClick={() => upd({ removeGemini: k.index })}>حذف</button></div>
          ))}
        </div>
        <div className="row">
          <input className="input mono" style={{ flex: 1 }} placeholder="AIza…" value={gk} onChange={(e) => setGk(e.target.value)} />
          <button className="btn primary" disabled={!gk.trim() || !!busy} onClick={() => { void upd({ addGeminiKey: gk }, 'کلید اضافه شد'); setGk(''); }}>افزودن کلید</button>
        </div>
        <label className="f" style={{ marginTop: 12 }}>مدل TTS
          <select className="input mono" value={s.geminiTtsModel} onChange={(e) => upd({ geminiTtsModel: e.target.value })}>
            {['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'].concat(s.geminiTtsModel).filter((v, i, a) => a.indexOf(v) === i).map((m) => <option key={m}>{m}</option>)}
          </select></label>
        <div className="small dim" style={{ marginTop: 6 }}>چند کلید بده تا وقتی سهمیه یکی تموم شد خودکار سراغ بعدی بره.</div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ marginBottom: 10 }}><h2>Cloudflare Workers AI — پس‌زمینه</h2><div className="spacer" /><span className="chip">{s.cloudflare.length} توکن</span></div>
        <div className="list" style={{ marginBottom: 10 }}>
          {s.cloudflare.map((k) => (
            <div key={k.index} className="item"><span className="mono">{k.accountId}</span><span className="mono">{k.fingerprint}</span>
              {k.exhausted ? <span className="chip warn">تمام شده ← ساخت با کد</span> : <span className="chip ok">فعال</span>}
              <div className="spacer" /><button className="btn sm danger" onClick={() => upd({ removeCloudflare: k.index })}>حذف</button></div>
          ))}
        </div>
        <div className="row">
          <input className="input mono" style={{ flex: 1 }} placeholder="Account ID" value={acc} onChange={(e) => setAcc(e.target.value)} />
          <input className="input mono" style={{ flex: 1.4 }} placeholder="API Token" value={tok} onChange={(e) => setTok(e.target.value)} />
          <button className="btn primary" disabled={!acc.trim() || !tok.trim() || !!busy} onClick={() => { void upd({ addCloudflare: { accountId: acc, token: tok } }, 'توکن اضافه شد'); setTok(''); }}>افزودن</button>
        </div>
        <label className="f" style={{ marginTop: 12 }}>مدل تصویر
          <input className="input mono" defaultValue={s.cloudflareModel} onBlur={(e) => e.target.value !== s.cloudflareModel && upd({ cloudflareModel: e.target.value })} /></label>
        <div className="small dim" style={{ marginTop: 6 }}>اگه توکنی نباشه یا سهمیه همه تموم بشه، پس‌زمینه‌ها خودکار با کد نقاشی می‌شن.</div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ marginBottom: 10 }}><h2>GitHub — خواندن ریپوهای خصوصی</h2><div className="spacer" />{s.github ? <span className="chip ok mono">{s.github}</span> : <span className="chip">ندارد</span>}</div>
        <div className="small muted" style={{ marginBottom: 10 }}>فقط برای ریپوی خصوصی لازمه (توکن fine-grained با دسترسی فقط-خواندنی Contents). ریپوی عمومی بدون توکن هم خونده می‌شه. این هوش مصنوعی نیست؛ فقط فایل‌ها رو دانلود می‌کنه.</div>
        <div className="row">
          <input className="input mono" style={{ flex: 1 }} placeholder="github_pat_…" value={gh} onChange={(e) => setGh(e.target.value)} />
          <button className="btn primary" disabled={!gh.trim() || !!busy} onClick={() => { void upd({ githubToken: gh.trim() }, 'توکن ذخیره شد'); setGh(''); }}>ذخیره</button>
          {s.github && <button className="btn danger" onClick={() => upd({ githubToken: '' }, 'توکن حذف شد')}>حذف</button>}
        </div>
      </div>
      <button className="btn" onClick={() => upd({ resetQuota: true }, 'وضعیت سهمیه‌ها پاک شد')}>بازنشانی وضعیت سهمیه‌ها</button>
    </div>
  );
}
