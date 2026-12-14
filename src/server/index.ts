// MicroMotion API server (node:http, no framework).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createProject, newEpisode, syncCast, SAMPLE_EXPLAINER, SAMPLE_STORY } from '../core/project';
import { parseScript } from '../core/script/parse';
import { analyzeLocation } from '../core/scenes/locations';
import { createCharacter, designLook, ROLE_FA } from '../core/script/casting';
import { buildPublishPack } from '../core/publish';
import { encodeWav } from '../core/audio/mix';
import { slugify, uid } from '../core/util';
import type { AssetKind, Character, Episode, FormatId, Project } from '../core/types';
import * as store from './store';
import { buildTimeline, exportEpisode, generateBackgrounds, generateVoices, listExports, mixEpisode, renderStill } from './pipeline';
import { ttsPrompt } from './providers';

const PORT = Number(process.env.PORT ?? 5174);

// ------------------------------------------------------------------- jobs ----
interface Job { id: string; kind: string; progress: number; message: string; status: 'running' | 'done' | 'error'; result?: unknown; error?: string; startedAt: number }
const jobs = new Map<string, Job>();
function startJob(kind: string, fn: (p: (v: number, m: string) => void) => Promise<unknown>) {
  const job: Job = { id: 'j_' + uid(), kind, progress: 0, message: 'شروع…', status: 'running', startedAt: Date.now() };
  jobs.set(job.id, job);
  fn((v, m) => { job.progress = v; job.message = m; })
    .then((r) => { job.status = 'done'; job.progress = 1; job.result = r; })
    .catch((e) => { job.status = 'error'; job.error = String(e?.message ?? e); console.error(e); });
  return job;
}

// ---------------------------------------------------------------- helpers ----
type Handler = (req: http.IncomingMessage, res: http.ServerResponse, params: Record<string, string>, body: unknown) => Promise<unknown> | unknown;
const routes: { method: string; re: RegExp; keys: string[]; h: Handler }[] = [];
function route(method: string, pattern: string, h: Handler) {
  const keys: string[] = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, h });
}
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return undefined;
  const raw = Buffer.concat(chunks).toString('utf8');
  try { return JSON.parse(raw); } catch { return raw; }
}
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8' };
function sendFile(res: http.ServerResponse, file: string, download = false) {
  if (!fs.existsSync(file)) throw new HttpError(404, 'not found');
  const stat = fs.statSync(file);
  res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-length': stat.size, ...(download ? { 'content-disposition': `attachment; filename="${encodeURIComponent(path.basename(file))}"` } : {}) });
  fs.createReadStream(file).pipe(res);
  return SENT;
}
const SENT = Symbol('sent');

// ---------------------------------------------------------------- settings ----
route('GET', '/api/settings', () => store.maskSettings(store.getSettings()));
route('PUT', '/api/settings', (_q, _s, _p, body) => {
  const b = body as { addGeminiKey?: string; removeGemini?: number; addCloudflare?: { accountId: string; token: string }; removeCloudflare?: number; geminiTtsModel?: string; cloudflareModel?: string; resetQuota?: boolean };
  const s = store.getSettings();
  if (b.addGeminiKey?.trim()) s.geminiKeys.push(b.addGeminiKey.trim());
  if (b.removeGemini !== undefined) s.geminiKeys.splice(b.removeGemini, 1);
  if (b.addCloudflare?.token?.trim() && b.addCloudflare.accountId?.trim()) s.cloudflare.push({ accountId: b.addCloudflare.accountId.trim(), token: b.addCloudflare.token.trim() });
  if (b.removeCloudflare !== undefined) s.cloudflare.splice(b.removeCloudflare, 1);
  if (b.geminiTtsModel) s.geminiTtsModel = b.geminiTtsModel;
  if (b.cloudflareModel) s.cloudflareModel = b.cloudflareModel;
  if (b.resetQuota) s.exhausted = {};
  store.saveSettings(s);
  return store.maskSettings(s);
});

// ---------------------------------------------------------------- projects ----
route('GET', '/api/projects', () => store.listProjects().map((p) => ({ ...p, episodes: store.listEpisodes(p.id).length })));
route('POST', '/api/projects', (_q, _s, _p, body) => {
  const b = body as Parameters<typeof createProject>[0] & { sample?: boolean };
  if (!b?.name?.trim()) throw new HttpError(400, 'نام پروژه لازم است');
  const p = createProject(b);
  store.saveProject(p);
  if (b.sample) {
    const script = p.kind === 'explainer' ? SAMPLE_EXPLAINER : SAMPLE_STORY;
    syncCast(p, script); store.saveProject(p);
    store.saveEpisode(newEpisode(p, 1, parseScript(script, p.kind).title, script));
  }
  return p;
});
route('GET', '/api/projects/:p', (_q, _s, { p }) => ({ ...store.getProject(p), episodes: store.listEpisodes(p) }));
route('PUT', '/api/projects/:p', (_q, _s, { p }, body) => {
  const cur = store.getProject(p); const b = body as Partial<Project>;
  const next: Project = { ...cur, ...b, id: cur.id, assets: cur.assets, createdAt: cur.createdAt };
  return store.saveProject(next);
});
route('DELETE', '/api/projects/:p', (_q, _s, { p }) => { store.deleteProject(p); return { ok: true }; });

// characters
route('POST', '/api/projects/:p/characters', (_q, _s, { p }, body) => {
  const pr = store.getProject(p); const b = body as { name: string; description?: string };
  if (!b?.name) throw new HttpError(400, 'نام شخصیت لازم است');
  const c = createCharacter(b.name, b.description ?? '', pr.palette, pr.characterStyle, pr.characters);
  pr.characters.push(c); store.saveProject(pr); return c;
});
route('PUT', '/api/projects/:p/characters/:c', (_q, _s, { p, c }, body) => {
  const pr = store.getProject(p); const i = pr.characters.findIndex((x) => x.id === c);
  if (i < 0) throw new HttpError(404, 'character not found');
  pr.characters[i] = { ...pr.characters[i], ...(body as Partial<Character>), id: c };
  store.saveProject(pr); return pr.characters[i];
});
route('POST', '/api/projects/:p/characters/:c/redesign', (_q, _s, { p, c }, body) => {
  // new procedural look (and re-inferred role/voice if the description changed); identity and custom art are kept
  const pr = store.getProject(p); const i = pr.characters.findIndex((x) => x.id === c);
  if (i < 0) throw new HttpError(404, 'character not found');
  const old = pr.characters[i]; const b = (body ?? {}) as { description?: string; seedShift?: number };
  const desc = b.description ?? old.personality;
  const others = pr.characters.filter((x) => x.id !== c);
  const fresh = createCharacter(old.name, desc, pr.palette, pr.characterStyle, others);
  const seed = (old.seed + (b.seedShift ?? 1) * 7919) >>> 0;
  const look = designLook(fresh.role, fresh.gender, old.name, desc, pr.palette, seed);
  const descChanged = desc !== old.personality;
  pr.characters[i] = { ...old, personality: desc, look, seed, ...(descChanged ? { role: fresh.role, age: fresh.age, gender: fresh.gender, voice: fresh.voice } : {}) };
  store.saveProject(pr); return pr.characters[i];
});
route('DELETE', '/api/projects/:p/characters/:c', (_q, _s, { p, c }) => { const pr = store.getProject(p); pr.characters = pr.characters.filter((x) => x.id !== c); store.saveProject(pr); return { ok: true }; });
route('POST', '/api/projects/:p/characters/:c/tts-preview', (_q, _s, { p, c }, body) => {
  const pr = store.getProject(p); const ch = pr.characters.find((x) => x.id === c); if (!ch) throw new HttpError(404, 'character not found');
  const b = body as { text?: string };
  return { prompt: ttsPrompt({ character: ch, text: b?.text || 'سلام! من ' + ch.name + ' هستم.', emotion: 'happy', intensity: 0.5 }) };
});

// assets (JSON upload with base64)
route('POST', '/api/projects/:p/assets', (_q, _s, { p }, body) => {
  const pr = store.getProject(p);
  const b = body as { kind: AssetKind; name: string; mime: string; data: string; role?: string; target?: string; expression?: string; credit?: string };
  if (!b?.data) throw new HttpError(400, 'فایل خالی است');
  const a = store.addAsset(pr, b.kind, b.name || b.kind, b.mime, Buffer.from(b.data.replace(/^data:[^,]+,/, ''), 'base64'), 'upload', { credit: b.credit });
  if (b.kind === 'logo') pr.logoAssetId = a.id;
  if (b.kind === 'background') pr.locations[slugify(b.target || b.name)] = a.id;
  if (b.kind === 'character' && b.target) {
    const c = pr.characters.find((x) => x.id === b.target);
    if (c) {
      const expr = (b.expression || 'neutral').replace(':talk', '');
      c.custom ??= { expressions: {} };
      if ((b.expression || '').endsWith(':talk')) { c.custom.talking ??= {}; (c.custom.talking as Record<string, string>)[expr] = a.id; }
      else (c.custom.expressions as Record<string, string>)[expr] = a.id;
      if (!c.custom.expressions.neutral) c.custom.expressions.neutral = a.id;
    }
  }
  store.saveProject(pr); return a;
});
route('DELETE', '/api/projects/:p/assets/:a', (_q, _s, { p, a }) => { const pr = store.getProject(p); store.removeAsset(pr, a); store.saveProject(pr); return { ok: true }; });
route('GET', '/api/projects/:p/assets/:a', (_q, res, { p, a }) => {
  const pr = store.getProject(p); const as = pr.assets.find((x) => x.id === a); if (!as) throw new HttpError(404, 'asset not found');
  return sendFile(res, store.assetPath(pr, as));
});

// script analysis: parse + cast sync + location report (rule-based, no AI)
route('POST', '/api/projects/:p/analyze', (_q, _s, { p }, body) => {
  const pr = store.getProject(p); const script = (body as { script: string }).script ?? '';
  const parsed = parseScript(script, pr.kind);
  const created = syncCast(pr, script);
  store.saveProject(pr);
  const lines = parsed.scenes.flatMap((s) => s.items.filter((i) => i.kind === 'line'));
  return {
    parsed, created: created.map((c) => ({ id: c.id, name: c.name, role: ROLE_FA[c.role], voice: c.voice.voiceName })),
    cast: pr.characters.map((c) => ({ id: c.id, name: c.name, role: ROLE_FA[c.role], age: c.age, voice: c.voice.voiceName, custom: !!c.custom })),
    locations: parsed.scenes.map((s) => { const info = analyzeLocation(s.location); const key = slugify(s.location); return { name: s.location, key, timeOfDay: s.timeOfDay, preset: info.preset, ambience: s.ambience ?? info.ambience, mood: s.mood ?? info.mood, background: pr.locations[key] ? 'image' : 'code' }; }),
    stats: { scenes: parsed.scenes.length, lines: lines.length, words: lines.reduce((n, l) => n + (l.kind === 'line' ? l.text.split(/\s+/).length : 0), 0) },
  };
});

// episodes
route('GET', '/api/projects/:p/episodes', (_q, _s, { p }) => store.listEpisodes(p));
route('POST', '/api/projects/:p/episodes', (_q, _s, { p }, body) => {
  const pr = store.getProject(p); const b = body as { title?: string; script?: string };
  const n = store.listEpisodes(p).reduce((m, e) => Math.max(m, e.number), 0) + 1;
  const script = b?.script ?? `عنوان: ${b?.title ?? 'قسمت جدید'}\nقسمت: ${n}\n\n## ${pr.kind === 'explainer' ? 'استودیو' : 'اتاق'} | روز\n`;
  const ep = newEpisode(pr, n, b?.title ?? parseScript(script, pr.kind).title, script);
  syncCast(pr, script); store.saveProject(pr);
  return store.saveEpisode(ep);
});
route('GET', '/api/projects/:p/episodes/:e', (_q, _s, { p, e }) => store.getEpisode(p, e));
route('PUT', '/api/projects/:p/episodes/:e', (_q, _s, { p, e }, body) => {
  const cur = store.getEpisode(p, e); const b = body as Partial<Episode>;
  const next = { ...cur, ...b, id: cur.id, projectId: cur.projectId, voices: cur.voices };
  if (b.script !== undefined) { const pr = store.getProject(p); next.title = parseScript(b.script, pr.kind).title || next.title; syncCast(pr, b.script); store.saveProject(pr); }
  return store.saveEpisode(next);
});
route('DELETE', '/api/projects/:p/episodes/:e', (_q, _s, { p, e }) => { store.deleteEpisode(p, e); return { ok: true }; });
route('GET', '/api/projects/:p/episodes/:e/timeline', (_q, _s, { p, e }) => buildTimeline(store.getProject(p), store.getEpisode(p, e)));
route('GET', '/api/projects/:p/episodes/:e/publish', (_q, _s, { p, e }) => { const pr = store.getProject(p); return buildPublishPack(pr, buildTimeline(pr, store.getEpisode(p, e))); });
route('GET', '/api/projects/:p/episodes/:e/audio.wav', (_q, res, { p, e }) => {
  const pr = store.getProject(p); const ep = store.getEpisode(p, e);
  const { mix } = mixEpisode(pr, buildTimeline(pr, ep));
  const wav = encodeWav(mix);
  res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length, 'cache-control': 'no-store' }); res.end(Buffer.from(wav));
  return SENT;
});
route('GET', '/api/projects/:p/episodes/:e/still', async (req, res, { p, e }) => {
  const u = new URL(req.url!, 'http://x'); const pr = store.getProject(p);
  const img = await renderStill(pr, buildTimeline(pr, store.getEpisode(p, e)), (u.searchParams.get('format') ?? 'reel') as FormatId, Number(u.searchParams.get('t') ?? 1));
  res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(img); return SENT;
});
route('POST', '/api/projects/:p/episodes/:e/voices', (_q, _s, { p, e }, body) => startJob('voices', (prog) => generateVoices(p, e, prog, !!(body as { force?: boolean })?.force)));
route('POST', '/api/projects/:p/episodes/:e/backgrounds', (_q, _s, { p, e }, body) => startJob('backgrounds', (prog) => generateBackgrounds(p, e, prog, !!(body as { force?: boolean })?.force)));
route('POST', '/api/projects/:p/episodes/:e/export', (_q, _s, { p, e }, body) => {
  const formats = ((body as { formats?: FormatId[] })?.formats ?? ['youtube', 'reel', 'shorts']).filter((f) => ['youtube', 'reel', 'shorts'].includes(f));
  return startJob('export', (prog) => exportEpisode(p, e, formats, prog));
});
route('GET', '/api/projects/:p/episodes/:e/exports', (_q, _s, { p, e }) => listExports(p, e));
route('GET', '/api/projects/:p/episodes/:e/exports/:file', (req, res, { p, e, file }) => sendFile(res, path.join(store.exportsDir(p, e), path.basename(decodeURIComponent(file))), new URL(req.url!, 'http://x').searchParams.has('download')));
route('GET', '/api/jobs/:id', (_q, _s, { id }) => { const j = jobs.get(id); if (!j) throw new HttpError(404, 'job not found'); return j; });

// ------------------------------------------------------------------ server ----
const DIST = path.resolve('dist');
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
      if (!r) throw new HttpError(404, 'no route');
      const m = url.pathname.match(r.re)!; const params: Record<string, string> = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      const body = req.method === 'GET' ? undefined : await readBody(req);
      const out = await r.h(req, res, params, body);
      if (out === SENT) return;
      const json = JSON.stringify(out ?? null);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }); res.end(json);
      return;
    }
    if (url.pathname.startsWith('/fonts/')) return void sendFile(res, path.resolve('assets/fonts', path.basename(url.pathname)));
    // production: serve built studio
    const file = path.join(DIST, url.pathname === '/' ? 'index.html' : url.pathname);
    if (file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) return void sendFile(res, file);
    if (fs.existsSync(path.join(DIST, 'index.html'))) return void sendFile(res, path.join(DIST, 'index.html'));
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); res.end('MicroMotion API is running. Start the studio with `npm run dev` and open http://localhost:5173');
  } catch (e) {
    const status = (e as HttpError).status ?? 500;
    if (!res.headersSent) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: (e as Error).message })); }
    if (status >= 500) console.error(e);
  }
});
server.requestTimeout = 0;
server.listen(PORT, () => console.log(`MicroMotion server → http://localhost:${PORT}`));
