// Thin typed client for the MicroMotion server API.
import type { Asset, AssetKind, Character, Episode, FormatId, Project, Timeline } from '../core/types';
import type { PublishPack } from '../core/publish';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch('/api' + url, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  const txt = await r.text();
  const data = txt ? JSON.parse(txt) : null;
  if (!r.ok) throw new Error(data?.error ?? r.statusText);
  return data as T;
}

export interface Job { id: string; kind: string; progress: number; message: string; status: 'running' | 'done' | 'error'; result?: unknown; error?: string }
export interface MaskedSettings { gemini: { index: number; fingerprint: string; exhausted: boolean }[]; cloudflare: { index: number; accountId: string; fingerprint: string; exhausted: boolean }[]; geminiTtsModel: string; cloudflareModel: string }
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
  exports: (p: string, e: string) => req<{ name: string; size: number }[]>('GET', `${E(p, e)}/exports`),
  exportUrl: (p: string, e: string, f: string, download = false) => `/api${E(p, e)}/exports/${encodeURIComponent(f)}${download ? '?download=1' : `?v=${Date.now()}`}`,
  job: (id: string) => req<Job>('GET', `/jobs/${id}`),
};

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
