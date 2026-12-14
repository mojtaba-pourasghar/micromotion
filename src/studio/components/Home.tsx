import React from 'react';
import type { ProjectSummary } from '../api';
import { go } from '../App';
import { PaletteBar, fa } from './ui';

export function Home({ projects }: { projects: ProjectSummary[] }) {
  return (
    <div className="page">
      <div className="head"><h1>پروژه‌ها</h1><div className="grow" /><button className="btn primary" onClick={() => go({ page: 'new' })}>＋ پروژه جدید</button></div>
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="row" style={{ gap: 18 }}>
          {[['۱', 'پروژه', 'نام، نوع، پالت رنگ و لوگو'], ['۲', 'سناریو', 'متن رو می‌نویسی؛ استودیو تحلیلش می‌کنه'], ['۳', 'شخصیت‌ها', 'اگه طرح خودت رو ندادی، استودیو طراحی می‌کنه'], ['۴', 'تولید', 'صدا، پس‌زمینه، دوربین، افکت، موسیقی'], ['۵', 'خروجی', 'یوتیوب، ریلز، شورتس + کاور و کپشن']].map(([n, t, d]) => (
            <div key={n} className="row" style={{ gap: 8, flex: '1 1 160px' }}>
              <div className="swatch" style={{ display: 'grid', placeItems: 'center', background: 'var(--panel2)', fontWeight: 900 }}>{n}</div>
              <div><b>{t}</b><div className="small muted">{d}</div></div>
            </div>
          ))}
        </div>
      </div>
      {projects.length ? (
        <div className="cards">
          {projects.map((p) => (
            <div key={p.id} className="card click" onClick={() => go({ page: 'project', id: p.id })}>
              <div className="row" style={{ marginBottom: 10 }}>
                <h3 style={{ margin: 0 }}>{p.name}</h3><div className="spacer" />
                <span className="chip">{p.kind === 'explainer' ? 'موشن‌گرافیک' : 'داستانی'}</span>
              </div>
              <PaletteBar colors={[p.palette.primary, p.palette.secondary, p.palette.accent, p.palette.bg, p.palette.warm]} />
              <div className="small muted" style={{ marginTop: 10 }}>{fa(p.characters.length)} شخصیت · {fa(p.episodes)} قسمت</div>
            </div>
          ))}
        </div>
      ) : <div className="empty">اولین پروژه‌ات رو بساز تا شروع کنیم.</div>}
    </div>
  );
}
