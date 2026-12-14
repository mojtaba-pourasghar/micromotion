// Import a project's material from a repository: scenarios, characters,
// backgrounds, logo, images, audio and reference clips — classified by path
// and name, then synced incrementally (unchanged files are skipped).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Palette, Project } from '../core/types';
import { classifyPath, looksLikeScript, type Classified } from '../core/importer';
import { newEpisode, syncCast } from '../core/project';
import { parseScript } from '../core/script/parse';
import { analyzeLocation } from '../core/scenes/locations';
import { createCharacter, findCharacter } from '../core/script/casting';
import { hashString, slugify, uid } from '../core/util';
import { addAsset, getProject, getSettings, listEpisodes, saveEpisode, saveProject, tmpDir } from './store';
import { addReference, runAnalysis } from './references';
import { toWav } from './analyze/media';

type Progress = (p: number, m: string) => void;
interface RemoteFile { path: string; sha: string; size: number; read: () => Promise<Buffer> }

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', wav: 'audio/wav' };

export function parseRepoUrl(url: string) {
  const u = url.trim().replace(/\.git$/, '').replace(/\/$/, '');
  const short = /^([\w.-]+)\/([\w.-]+)$/.exec(u);
  if (short) return { host: 'github', owner: short[1], repo: short[2] } as const;
  const gh = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*))?)?$/.exec(u);
  if (gh) return { host: 'github', owner: gh[1], repo: gh[2], ref: gh[3], path: gh[4] ? decodeURIComponent(gh[4]) : undefined } as const;
  if (/^(https?:\/\/|git@)/.test(u)) return { host: 'git', url: url.trim() } as const;
  throw new Error('آدرس ریپو معتبر نیست (مثلاً https://github.com/owner/repo)');
}

async function listGithub(owner: string, repo: string, ref: string | undefined, sub: string | undefined) {
  const tok = getSettings().githubToken;
  const headers: Record<string, string> = { accept: 'application/vnd.github+json', 'user-agent': 'micromotion-studio' };
  if (tok) headers.authorization = `Bearer ${tok}`;
  const api = async (p: string) => {
    const r = await fetch(`https://api.github.com${p}`, { headers });
    if (r.status === 404) throw new Error(tok ? 'ریپو پیدا نشد یا توکن به آن دسترسی ندارد' : 'ریپو پیدا نشد؛ اگر خصوصی است توکن گیت‌هاب را در تنظیمات وارد کن');
    if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.json() as Promise<any>;
  };
  const info = await api(`/repos/${owner}/${repo}`);
  const branch = ref ?? info.default_branch;
  const commit = await api(`/repos/${owner}/${repo}/commits/${encodeURIComponent(branch)}`);
  const tree = await api(`/repos/${owner}/${repo}/git/trees/${commit.sha}?recursive=1`);
  const prefix = sub ? sub.replace(/^\/|\/$/g, '') + '/' : '';
  const files: RemoteFile[] = (tree.tree as { path: string; type: string; sha: string; size: number }[])
    .filter((t) => t.type === 'blob' && t.path.startsWith(prefix))
    .map((t) => ({
      path: t.path.slice(prefix.length), sha: t.sha, size: t.size,
      read: async () => {
        const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${t.path.split('/').map(encodeURIComponent).join('/')}?ref=${commit.sha}`, { headers: { ...headers, accept: 'application/vnd.github.raw' } });
        if (!r.ok) throw new Error(`دانلود ${t.path}: ${r.status}`);
        return Buffer.from(await r.arrayBuffer());
      },
    }));
  return { files, commit: commit.sha as string, ref: branch as string };
}

function listGitClone(url: string, ref: string | undefined, sub: string | undefined) {
  const dir = path.join(tmpDir(), 'repo-' + uid());
  const args = ['clone', '--depth', '1', ...(ref ? ['--branch', ref] : []), url, dir];
  const r = spawnSync('git', args, { encoding: 'utf8', timeout: 600_000 });
  if (r.status !== 0) throw new Error('git clone ناموفق بود: ' + (r.stderr || r.error?.message || '').slice(-300));
  const commit = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const root = sub ? path.join(dir, sub) : dir;
  const files: RemoteFile[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === '.git') continue; const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { const st = fs.statSync(f); const rel = path.relative(root, f).split(path.sep).join('/'); files.push({ path: rel, sha: `${st.size}-${hashString(rel + st.mtimeMs)}`, size: st.size, read: async () => fs.readFileSync(f) }); } } };
  walk(root);
  return { files, commit, ref: ref ?? 'HEAD', cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

export async function importRepo(pid: string, input: { url: string; ref?: string; path?: string }, onProgress: Progress) {
  const spec = parseRepoUrl(input.url);
  onProgress(0.02, 'خواندن فهرست فایل‌های ریپو');
  const listing = spec.host === 'github' ? await listGithub(spec.owner, spec.repo, input.ref ?? spec.ref, input.path ?? spec.path) : listGitClone(spec.url, input.ref, input.path);
  let p = getProject(pid);
  const prev = p.repo?.url === input.url ? p.repo.files : {};
  p.repo = { url: input.url, ref: listing.ref, path: input.path ?? (spec.host === 'github' ? spec.path : undefined), commit: listing.commit, lastSync: new Date().toISOString(), files: { ...prev } };
  saveProject(p);

  const report: { path: string; kind: string; result: string }[] = [];
  const changed = listing.files.filter((f) => f.size < 300 * 1024 * 1024 && prev[f.path]?.sha !== f.sha);
  // classify (scripts need their text)
  const items: (RemoteFile & Classified & { text?: string; buf?: Buffer })[] = [];
  for (const f of changed) {
    let c = classifyPath(f.path);
    if (c.kind === 'script' || (/\.(txt|md|fountain)$/i.test(f.path) && c.kind !== 'ignore')) {
      const buf = await f.read(); const text = buf.toString('utf8'); c = looksLikeScript(text) ? c : { kind: 'ignore', name: c.name };
      items.push({ ...f, ...c, text, buf });
    } else items.push({ ...f, ...c });
  }
  const order = ['palette', 'logo', 'script', 'character', 'background', 'image', 'music', 'sfx', 'ambience', 'video'];
  const todo = items.filter((i) => i.kind !== 'ignore').sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const videos: string[] = [];
  for (const [k, it] of todo.entries()) {
    onProgress(0.05 + 0.6 * (k / Math.max(1, todo.length)), `${it.path}`);
    p = getProject(pid);
    try {
      const buf = it.buf ?? await it.read();
      const ext = path.extname(it.path).slice(1).toLowerCase();
      let result = '';
      switch (it.kind) {
        case 'palette': {
          const j = JSON.parse(buf.toString('utf8')) as Partial<Palette>;
          p.palette = { ...p.palette, ...j, name: j.name ?? 'از ریپو' }; result = 'پالت اعمال شد'; break;
        }
        case 'logo': { const a = addAsset(p, 'logo', it.name, MIME[ext] ?? 'image/png', buf, 'repo'); p.logoAssetId = a.id; result = 'لوگو'; break; }
        case 'script': {
          const text = it.text!; const eps = listEpisodes(pid);
          let ep = eps.find((e) => e.sourcePath === it.path);
          syncCast(p, text);
          if (ep) { ep.script = text; ep.title = parseScript(text, p.kind).title || ep.title; result = `قسمت ${ep.number} به‌روز شد`; }
          else { const n = eps.reduce((m, e) => Math.max(m, e.number), 0) + 1; ep = newEpisode(p, parseScript(text, p.kind).episodeNumber ?? n, parseScript(text, p.kind).title || it.name, text); ep.sourcePath = it.path; result = `قسمت جدید: ${ep.title}`; }
          saveEpisode(ep); break;
        }
        case 'character': {
          let ch = findCharacter(p.characters, it.name);
          if (!ch) { ch = createCharacter(it.name, '', p.palette, p.characterStyle, p.characters); p.characters.push(ch); }
          const a = addAsset(p, 'character', `${ch.name}-${it.expression}${it.talking ? '-talk' : ''}`, MIME[ext] ?? 'image/png', buf, 'repo');
          ch.custom ??= { expressions: {} };
          const ex = it.expression ?? 'neutral';
          if (it.talking) { ch.custom.talking ??= {}; ch.custom.talking[ex] = a.id; } else ch.custom.expressions[ex] = a.id;
          if (!ch.custom.expressions.neutral) ch.custom.expressions.neutral = a.id;
          result = `طرح ${ch.name} (${ex}${it.talking ? '، دهان باز' : ''})`; break;
        }
        case 'background': {
          const a = addAsset(p, 'background', it.name, MIME[ext] ?? 'image/png', buf, 'repo');
          const key = slugify(it.name); p.locations[key] = a.id;
          // English file names ("library.png") also serve scenes whose location means the same place
          const preset = analyzeLocation(it.name).preset;
          const scenes = listEpisodes(pid).flatMap((e) => parseScript(e.script, p.kind).scenes.map((s) => s.location));
          for (const loc of scenes) if (!p.locations[slugify(loc)] && analyzeLocation(loc).preset === preset && preset !== 'studio') p.locations[slugify(loc)] = a.id;
          result = `محیط «${it.name}»`; break;
        }
        case 'image': { addAsset(p, 'image', it.name, MIME[ext] ?? 'image/png', buf, 'repo'); result = 'تصویر'; break; }
        case 'music': case 'sfx': case 'ambience': {
          const wav = ext === 'wav' ? buf : await toWav(buf);
          addAsset(p, it.kind, it.name, 'audio/wav', wav, 'repo'); result = 'صدا'; break;
        }
        case 'video': {
          const tmp = path.join(tmpDir(), uid() + '.' + ext); fs.writeFileSync(tmp, buf);
          const r = addReference(pid, tmp, it.name, 'repo'); videos.push(r.id); result = 'کلیپ مرجع'; p = getProject(pid); break;
        }
      }
      p.repo!.files[it.path] = { sha: it.sha, kind: it.kind, target: result };
      saveProject(p);
      report.push({ path: it.path, kind: it.kind, result });
    } catch (e) { report.push({ path: it.path, kind: it.kind, result: 'خطا: ' + (e as Error).message }); }
  }
  // remember ignored files too so re-sync stays fast
  p = getProject(pid);
  for (const it of items) if (it.kind === 'ignore') p.repo!.files[it.path] = { sha: it.sha, kind: 'ignore' };
  saveProject(p);
  for (const [k, rid] of videos.entries()) {
    await runAnalysis(pid, rid, (v, m) => onProgress(0.65 + 0.35 * ((k + v) / videos.length), `تحلیل کلیپ ${k + 1}/${videos.length}: ${m}`)).catch((e) => report.push({ path: rid, kind: 'video', result: 'خطای تحلیل: ' + e.message }));
  }
  if ('cleanup' in listing) (listing.cleanup as () => void)();
  onProgress(1, 'همگام‌سازی ریپو تمام شد');
  const skipped = listing.files.length - changed.length;
  return { commit: listing.commit, imported: report.filter((r) => !r.result.startsWith('خطا')).length, skipped, report, warnings: report.filter((r) => r.result.startsWith('خطا')).map((r) => `${r.path}: ${r.result}`) };
}
