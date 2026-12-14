// File-system project store: data/projects/<id>/{project.json, episodes/, assets/, exports/}
import fs from 'node:fs';
import path from 'node:path';
import type { Asset, AssetKind, Episode, Project } from '../core/types';
import { uid } from '../core/util';

export const DATA_DIR = path.resolve(process.env.MICROMOTION_DATA ?? 'data');
const PROJECTS = path.join(DATA_DIR, 'projects');
fs.mkdirSync(PROJECTS, { recursive: true });

const safe = (id: string) => { if (!/^[\p{L}\p{N}_.-]+$/u.test(id)) throw new Error('invalid id'); return id; };
export const projectDir = (id: string) => path.join(PROJECTS, safe(id));
export const assetsDir = (id: string) => path.join(projectDir(id), 'assets');
export const tmpDir = () => { const d = path.join(DATA_DIR, 'tmp'); fs.mkdirSync(d, { recursive: true }); return d; };
export const exportsDir = (pid: string, eid: string) => path.join(projectDir(pid), 'exports', safe(eid));

function readJson<T>(f: string): T { return JSON.parse(fs.readFileSync(f, 'utf8')) as T; }
function writeJson(f: string, v: unknown) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v, null, 2)); fs.renameSync(tmp, f); }

export function listProjects(): Project[] {
  return fs.readdirSync(PROJECTS).filter((d) => fs.existsSync(path.join(PROJECTS, d, 'project.json')))
    .map((d) => readJson<Project>(path.join(PROJECTS, d, 'project.json')))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export function getProject(id: string): Project {
  const f = path.join(projectDir(id), 'project.json');
  if (!fs.existsSync(f)) throw Object.assign(new Error('project not found'), { status: 404 });
  return readJson<Project>(f);
}
/** ids of deleted projects: a still-running job must not re-create their files */
const removed = new Set<string>();
export function assertAlive(pid: string) { if (removed.has(pid)) throw Object.assign(new Error('project deleted'), { status: 404 }); }
export function saveProject(p: Project) { assertAlive(p.id); p.updatedAt = new Date().toISOString(); writeJson(path.join(projectDir(p.id), 'project.json'), p); return p; }
export function deleteProject(id: string) { removed.add(id); fs.rmSync(projectDir(id), { recursive: true, force: true }); }

export function listEpisodes(pid: string): Episode[] {
  const d = path.join(projectDir(pid), 'episodes');
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => readJson<Episode>(path.join(d, f))).sort((a, b) => a.number - b.number);
}
export function getEpisode(pid: string, eid: string): Episode {
  const f = path.join(projectDir(pid), 'episodes', safe(eid) + '.json');
  if (!fs.existsSync(f)) throw Object.assign(new Error('episode not found'), { status: 404 });
  return readJson<Episode>(f);
}
export function saveEpisode(e: Episode) { assertAlive(e.projectId); e.updatedAt = new Date().toISOString(); writeJson(path.join(projectDir(e.projectId), 'episodes', e.id + '.json'), e); return e; }
/** removes the episode with everything it owns: voice clips, rendered outputs (its reference clips are removed by the caller) */
export function deleteEpisode(pid: string, eid: string) {
  try {
    const ep = getEpisode(pid, eid); const pr = getProject(pid);
    for (const v of Object.values(ep.voices ?? {})) removeAsset(pr, v.assetId);
    saveProject(pr);
  } catch { /* already gone */ }
  fs.rmSync(path.join(projectDir(pid), 'episodes', safe(eid) + '.json'), { force: true });
  fs.rmSync(exportsDir(pid, eid), { recursive: true, force: true });
}

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg' };

export function addAsset(p: Project, kind: AssetKind, name: string, mime: string, data: Buffer, source: Asset['source'], extra: Partial<Asset> = {}): Asset {
  assertAlive(p.id);
  const id = 'a_' + uid();
  const ext = EXT[mime] ?? (mime.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '');
  const file = `${kind}/${id}.${ext}`;
  const full = path.join(assetsDir(p.id), file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, data);
  const a: Asset = { id, kind, file, name, mime, source, createdAt: new Date().toISOString(), ...extra };
  p.assets.push(a);
  return a;
}
export function removeAsset(p: Project, id: string) {
  const a = p.assets.find((x) => x.id === id); if (!a) return;
  fs.rmSync(path.join(assetsDir(p.id), a.file), { force: true });
  p.assets = p.assets.filter((x) => x.id !== id);
  if (p.logoAssetId === id) p.logoAssetId = undefined;
  for (const k of Object.keys(p.locations)) if (p.locations[k] === id) delete p.locations[k];
  for (const c of p.characters) if (c.custom) {
    for (const m of [c.custom.expressions, c.custom.talking ?? {}]) for (const k of Object.keys(m)) if ((m as Record<string, string>)[k] === id) delete (m as Record<string, string>)[k];
    if (!c.custom.expressions.neutral) c.custom = undefined;
  }
}
export const assetPath = (p: Project, a: Asset) => path.join(assetsDir(p.id), a.file);

// ---------------------------------------------------------------- settings ----
export interface Settings {
  geminiKeys: string[];
  /** optional, only for importing private repositories */
  githubToken?: string;
  geminiTtsModel: string;
  cloudflare: { accountId: string; token: string }[];
  cloudflareModel: string;
  exhausted: Record<string, string>; // key fingerprint -> ISO date exhausted
}
const SETTINGS = path.join(DATA_DIR, 'settings.json');
export function getSettings(): Settings {
  const base: Settings = { geminiKeys: [], geminiTtsModel: 'gemini-2.5-flash-preview-tts', cloudflare: [], cloudflareModel: '@cf/black-forest-labs/flux-1-schnell', exhausted: {} };
  const s = fs.existsSync(SETTINGS) ? { ...base, ...readJson<Partial<Settings>>(SETTINGS) } : base;
  // env overrides (comma separated)
  if (process.env.GEMINI_API_KEYS) s.geminiKeys = process.env.GEMINI_API_KEYS.split(',').map((x) => x.trim()).filter(Boolean);
  if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKENS) s.cloudflare = process.env.CLOUDFLARE_API_TOKENS.split(',').map((t) => ({ accountId: process.env.CLOUDFLARE_ACCOUNT_ID!, token: t.trim() }));
  return s;
}
export function saveSettings(s: Settings) { writeJson(SETTINGS, s); }
export const fingerprint = (k: string) => k.slice(0, 4) + '…' + k.slice(-4);
/** never send raw keys to the browser: only fingerprints + quota state */
export function maskSettings(s: Settings) {
  const today = new Date().toISOString().slice(0, 10);
  const ex = (k: string) => s.exhausted[fingerprint(k)] === today;
  return {
    gemini: s.geminiKeys.map((k, index) => ({ index, fingerprint: fingerprint(k), exhausted: ex(k) })),
    cloudflare: s.cloudflare.map((c, index) => ({ index, accountId: c.accountId.slice(0, 6) + '…', fingerprint: fingerprint(c.token), exhausted: ex(c.token) })),
    geminiTtsModel: s.geminiTtsModel, cloudflareModel: s.cloudflareModel,
    github: s.githubToken ? fingerprint(s.githubToken) : null,
    fromEnv: { gemini: !!process.env.GEMINI_API_KEYS, cloudflare: !!(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKENS) },
  };
}
