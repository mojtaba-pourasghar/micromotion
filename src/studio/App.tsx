import React, { useCallback, useEffect, useState } from 'react';
import { api, type ProjectSummary } from './api';
import { ToastProvider } from './components/ui';
import { Wizard } from './components/Wizard';
import { ProjectPage } from './components/ProjectPage';
import { EpisodeEditor } from './components/EpisodeEditor';
import { Settings } from './components/Settings';
import { Home } from './components/Home';

export type Route = { page: 'home' } | { page: 'new' } | { page: 'settings' } | { page: 'project'; id: string; tab?: string } | { page: 'episode'; id: string; eid: string };

function parseHash(): Route {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/');
  if (h[0] === 'new') return { page: 'new' };
  if (h[0] === 'settings') return { page: 'settings' };
  if (h[0] === 'p' && h[1]) return h[2] === 'e' && h[3] ? { page: 'episode', id: h[1], eid: h[3] } : { page: 'project', id: h[1], tab: h[2] };
  return { page: 'home' };
}
export function go(r: Route) {
  const path = r.page === 'home' ? '' : r.page === 'new' ? 'new' : r.page === 'settings' ? 'settings'
    : r.page === 'project' ? `p/${encodeURIComponent(r.id)}${r.tab ? '/' + r.tab : ''}` : `p/${encodeURIComponent(r.id)}/e/${encodeURIComponent(r.eid)}`;
  location.hash = '#/' + path;
}

export function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const refresh = useCallback(() => { api.projects().then(setProjects).catch(() => setProjects([])); }, []);
  useEffect(() => { const f = () => setRoute(parseHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(refresh, [refresh, route.page]);
  const activeId = route.page === 'project' || route.page === 'episode' ? route.id : null;

  return (
    <ToastProvider>
      <div className="app">
        <aside className="side">
          <div className="brand"><div className="mark">M</div><div><b>MicroMotion</b><small>استودیوی انیمیشن با کد</small></div></div>
          <button className={'nav' + (route.page === 'home' ? ' on' : '')} onClick={() => go({ page: 'home' })}>▦ همه پروژه‌ها</button>
          <button className={'nav' + (route.page === 'new' ? ' on' : '')} onClick={() => go({ page: 'new' })}>＋ پروژه جدید</button>
          <div className="sep" />
          <div className="label">پروژه‌ها</div>
          {projects.map((p) => (
            <button key={p.id} className={'nav' + (activeId === p.id ? ' on' : '')} onClick={() => go({ page: 'project', id: p.id })}>
              <span className="dot" style={{ background: p.palette.primary }} />{p.name}
            </button>
          ))}
          {!projects.length && <div className="small dim" style={{ padding: '0 10px' }}>هنوز پروژه‌ای نیست</div>}
          <div className="spacer" />
          <button className={'nav' + (route.page === 'settings' ? ' on' : '')} onClick={() => go({ page: 'settings' })}>⚙ کلیدها و تنظیمات</button>
        </aside>
        <main className="main">
          {route.page === 'home' && <Home projects={projects} onChanged={refresh} />}
          {route.page === 'new' && <Wizard onCreated={(p) => { refresh(); go({ page: 'project', id: p.id }); }} />}
          {route.page === 'settings' && <Settings />}
          {route.page === 'project' && <ProjectPage key={route.id} id={route.id} tab={route.tab} onChanged={refresh} />}
          {route.page === 'episode' && <EpisodeEditor key={route.eid} pid={route.id} eid={route.eid} />}
        </main>
      </div>
    </ToastProvider>
  );
}
