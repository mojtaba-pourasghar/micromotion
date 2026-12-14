// MicroMotion CLI — render an episode from a screenplay file without the studio UI.
//   npm run render -- story.txt --project "نیکا" --kind story --formats reel,youtube [--voices] [--backgrounds] [--style toon]
import '../server/proxy';
import fs from 'node:fs';
import path from 'node:path';
import { createProject, newEpisode, syncCast } from '../core/project';
import { parseScript } from '../core/script/parse';
import type { CharacterStyle, FormatId, ProjectKind } from '../core/types';
import * as store from '../server/store';
import { exportEpisode, generateBackgrounds, generateVoices } from '../server/pipeline';

function arg(name: string, def?: string) { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; }
const flag = (name: string) => process.argv.includes('--' + name);

async function main() {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) {
    console.log('usage: npm run render -- <script.txt> --project <name> [--kind story|explainer] [--style toon|bean|stick] [--formats youtube,reel,shorts] [--voices] [--backgrounds]');
    process.exit(1);
  }
  const script = fs.readFileSync(file, 'utf8');
  const kind = (arg('kind', 'story') as ProjectKind);
  const name = arg('project', path.basename(file, path.extname(file)))!;
  let project = store.listProjects().find((p) => p.name === name);
  if (!project) { project = createProject({ name, kind, characterStyle: arg('style', 'toon') as CharacterStyle }); store.saveProject(project); console.log('پروژه ساخته شد:', project.id); }
  const created = syncCast(project, script); store.saveProject(project);
  for (const c of created) console.log(`  + ${c.name} (${c.role}, ${c.age}) → voice ${c.voice.voiceName}`);
  const title = parseScript(script, project.kind).title;
  let ep = store.listEpisodes(project.id).find((e) => e.title === title);
  if (!ep) { ep = newEpisode(project, store.listEpisodes(project.id).length + 1, title, script); }
  ep.script = script; store.saveEpisode(ep);
  const log = (p: number, m: string) => process.stdout.write(`\r[${Math.round(p * 100).toString().padStart(3)}%] ${m.padEnd(60)}`);
  if (flag('voices')) { await generateVoices(project.id, ep.id, log); console.log(); }
  if (flag('backgrounds')) { const r = await generateBackgrounds(project.id, ep.id, log); console.log(); for (const x of r.report) console.log(`  ${x.location}: ${x.source}`); }
  const formats = (arg('formats', 'youtube,reel,shorts')!.split(',') as FormatId[]);
  const t0 = Date.now();
  const res = await exportEpisode(project.id, ep.id, formats, log);
  console.log(`\nخروجی در ${store.exportsDir(project.id, ep.id)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  for (const f of res.files) console.log('  ', f.name);
  for (const w of res.warnings) console.log('  ⚠', w);
}
main().catch((e) => { console.error(e); process.exit(1); });
