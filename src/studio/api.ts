// Thin typed client for the MicroMotion server API.
import type { Asset, AssetKind, Character, ClipAnalysis, ClipShot, Episode, Expression, FormatId, Project, SubtitleStyle, Timeline } from '../core/types';
import type { PublishPack } from '../core/publish';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch('/api' + url, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  const txt = await r.text();
  const data = txt ? JSON.parse(txt) : null;
  if (!r.ok) throw new Error(data?.error ?? r.statusText);
  return data as T;
}

export interface Job { id: string; kind: string; projectId?: string; episodeId?: string; ref?: string; progress: number; message: string; status: 'running' | 'done' | 'error'; result?: unknown; error?: string }
export interface MaskedSettings { github: string | null; gemini: { index: number; fingerprint: string; exhausted: boolean }[]; cloudflare: { index: number; accountId: string; fingerprint: string; exhausted: boolean }[]; geminiTtsModel: string; cloudflareModel: string }
export interface Analysis {
  created: { id: string; name: string; role: string; voice: string }[];
  cast: { id: string; name: string; role: string; age: number; voice: string; custom: boolean }[];
  locations: { name: string; key: string; timeOfDay: string; preset: string; ambience: string; mood: string; background: 'image' | 'code' }[];
  stats: { scenes: number; lines: number; words: number };
}
export type ProjectSummary = Project & { episodes: number };
export type ProjectFull = Project & { episodes: Episode[] };

const P = (p: string) => `/projects/${encodeURIComponent(p)}`;
const E = (p: string, e: string) => `${P(p)}/episodes/${encodeURIComponent(e)}`;

export const api = {
  settings: () => req<MaskedSettings>('GET', '/settings'),
  updateSettings: (b: Record<string, unknown>) => req<MaskedSettings>('PUT', '/settings', b),
  projects: () => req<ProjectSummary[]>('GET', '/projects'),
  createProject: (b: Record<string, unknown>) => req<Project>('POST', '/projects', b),
  project: (p: string) => req<ProjectFull>('GET', P(p)),
  updateProject: (p: string, b: Partial<Project>) => req<Project>('PUT', P(p), b),
  deleteProject: (p: string) => req('DELETE', P(p)),
  addCharacter: (p: string, name: string, description: string) => req<Character>('POST', `${P(p)}/characters`, { name, description }),
  updateCharacter: (p: string, c: string, b: Partial<Character>) => req<Character>('PUT', `${P(p)}/characters/${c}`, b),
  redesignCharacter: (p: string, c: string, description?: string, seedShift?: number) => req<Character>('POST', `${P(p)}/characters/${c}/redesign`, { description, seedShift }),
  deleteCharacter: (p: string, c: string) => req('DELETE', `${P(p)}/characters/${c}`),
  upload: (p: string, b: { kind: AssetKind; name: string; mime: string; data: string; target?: string; expression?: string }) => req<Asset>('POST', `${P(p)}/assets`, b),
  deleteAsset: (p: string, a: string) => req('DELETE', `${P(p)}/assets/${a}`),
  assetUrl: (p: string, a: string) => `/api${P(p)}/assets/${a}`,
  analyze: (p: string, script: string) => req<Analysis>('POST', `${P(p)}/analyze`, { script }),
  createEpisode: (p: string, b: { title?: string; script?: string }) => req<Episode>('POST', `${P(p)}/episodes`, b),
  episode: (p: string, e: string) => req<Episode>('GET', E(p, e)),
  updateEpisode: (p: string, e: string, b: Partial<Episode>) => req<Episode>('PUT', E(p, e), b),
  deleteEpisode: (p: string, e: string) => req('DELETE', E(p, e)),
  timeline: (p: string, e: string) => req<Timeline>('GET', `${E(p, e)}/timeline`),
  publish: (p: string, e: string) => req<PublishPack>('GET', `${E(p, e)}/publish`),
  audioUrl: (p: string, e: string) => `/api${E(p, e)}/audio.wav?t=${Date.now()}`,
  voices: (p: string, e: string, force = false) => req<Job>('POST', `${E(p, e)}/voices`, { force }),
  backgrounds: (p: string, e: string, force = false) => req<Job>('POST', `${E(p, e)}/backgrounds`, { force }),
  export: (p: string, e: string, formats: FormatId[]) => req<Job>('POST', `${E(p, e)}/export`, { formats }),
  episodeStatus: (p: string, e: string) => req<EpisodeStatus>('GET', `${E(p, e)}/status`),
  exports: (p: string, e: string) => req<{ name: string; size: number }[]>('GET', `${E(p, e)}/exports`),
  exportUrl: (p: string, e: string, f: string, download = false) => `/api${E(p, e)}/exports/${encodeURIComponent(f)}${download ? '?download=1' : `?v=${Date.now()}`}`,
  job: (id: string) => req<Job>('GET', `/jobs/${id}`),
  projectJobs: (p: string) => req<Job[]>('GET', `${P(p)}/jobs`),
  references: (p: string) => req<ClipAnalysis[]>('GET', `${P(p)}/references`),
  reference: (p: string, r: string) => req<ClipAnalysis>('GET', `${P(p)}/references/${r}`),
  deleteReference: (p: string, r: string, allCharacters = false) => req('DELETE', `${P(p)}/references/${r}${allCharacters ? '?characters=all' : ''}`),
  reanalyze: (p: string, r: string) => req<Job>('POST', `${P(p)}/references/${r}/reanalyze`),
  refFile: (p: string, r: string, f: string) => `/api${P(p)}/references/${r}/files/${encodeURIComponent(f)}`,
  correctShot: (p: string, r: string, i: number, b: Partial<Pick<ClipShot, 'scale' | 'move' | 'transitionIn'>>) => req<ClipAnalysis>('PUT', `${P(p)}/references/${r}/shots/${i}`, b),
  usePlate: (p: string, r: string, id: string, location: string) => req<Asset>('POST', `${P(p)}/references/${r}/plates/${id}/use`, { location }),
  useFigure: (p: string, r: string, id: string, b: { characterId?: string; name?: string; description?: string; expression?: Expression; talking?: boolean; mode: 'art' | 'colors' }) => req<Character>('POST', `${P(p)}/references/${r}/figures/${id}/use`, b),
  autoAssign: (p: string, r: string) => req<{ applied: { character: string; figure: string; distance: number }[]; unmatchedFigures: number }>('POST', `${P(p)}/references/${r}/auto-assign`),
  cast: (p: string, r: string) => req<{ applied: { character: string; role: string; created: boolean }[]; via: 'gemini' | 'colors' }>('POST', `${P(p)}/references/${r}/cast`),
  crop: (p: string, r: string, shot: number, box: [number, number, number, number]) => req<ClipAnalysis['candidates'][number]>('POST', `${P(p)}/references/${r}/crop`, { shot, box }),
  skeleton: (p: string, r: string, title?: string) => req<{ script: string }>('GET', `${P(p)}/references/${r}/skeleton${title ? `?title=${encodeURIComponent(title)}` : ''}`),
  applyRef: (p: string, r: string, b: { palette?: boolean; subtitle?: boolean }) => req<Project>('POST', `${P(p)}/references/${r}/apply`, b),
  setSubtitle: (p: string, b: Partial<SubtitleStyle>) => req<Project>('PUT', `${P(p)}/subtitle`, b),
  importRepo: (p: string, b: { url?: string; ref?: string; path?: string }) => req<Job>('POST', `${P(p)}/repo`, b),
  unlinkRepo: (p: string) => req<Project>('DELETE', `${P(p)}/repo`),
};

export interface EpisodeStatus { lines: number; voicesDone: number; voicesStale: number; backgroundsMissing: string[]; hasKeys: { gemini: boolean }; lastExport: number | null; exportStale: boolean; exported: string[] }

export async function waitJob(job: Job, onUpdate: (j: Job) => void): Promise<Job> {
  let j = job;
  while (j.status === 'running') {
    await new Promise((r) => setTimeout(r, 700));
    j = await api.job(j.id); onUpdate(j);
  }
  if (j.status === 'error') throw new Error(j.error);
  return j;
}

export function fileToBase64(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
}

/** streaming upload of a big file (video) with progress */
export function uploadReference(p: string, file: File, onProgress: (f: number) => void, episodeId?: string): Promise<{ reference: ClipAnalysis; job: Job }> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
    const q = new URLSearchParams({ name: file.name.replace(/\.[^.]+$/, ''), ext, ...(episodeId ? { episode: episodeId } : {}) });
    x.open('POST', `/api/projects/${encodeURIComponent(p)}/references/upload?${q}`);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => { try { const d = JSON.parse(x.responseText); if (x.status >= 400) reject(new Error(d.error)); else resolve(d); } catch (e) { reject(e); } };
    x.onerror = () => reject(new Error('آپلود ناموفق بود'));
    x.send(file);
  });
}
