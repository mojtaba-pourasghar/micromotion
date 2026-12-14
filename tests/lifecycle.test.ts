import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MICROMOTION_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-test-'));

test('deleting a project removes every file and blocks late writes; deleting an episode removes its outputs', async () => {
  const store = await import('../src/server/store');
  const { createProject, newEpisode, syncCast, SAMPLE_STORY } = await import('../src/core/project');
  const { voicePlan } = await import('../src/server/pipeline');
  const { saveReference } = await import('../src/server/references');

  const pr = createProject({ name: 'تست حذف', kind: 'story' });
  syncCast(pr, SAMPLE_STORY); store.saveProject(pr);
  const ep = newEpisode(pr, 1, 'قسمت', SAMPLE_STORY);
  // a voice clip owned by the episode
  const a = store.addAsset(pr, 'voice', 'v', 'audio/wav', Buffer.from('RIFF'), 'gemini');
  ep.voices['0:0'] = { assetId: a.id, duration: 1, envelope: [], text: 'x', voiceName: 'Zephyr' } as never;
  store.saveProject(pr); store.saveEpisode(ep);
  fs.mkdirSync(store.exportsDir(pr.id, ep.id), { recursive: true }); fs.writeFileSync(path.join(store.exportsDir(pr.id, ep.id), 'reel.mp4'), 'x');
  saveReference(pr.id, { id: 'r1', name: 'n', file: 'source.mp4', source: 'upload', status: 'ready', createdAt: '', shots: [], candidates: [], plates: [] } as never);

  // stale-voice planning: a stored clip whose text differs is re-planned, a matching one is not
  const plan = voicePlan(store.getProject(pr.id), store.getEpisode(pr.id, ep.id));
  assert.ok(plan.lines > 0 && plan.jobs.length === plan.lines, 'no clip matches the script lines yet');

  // episode delete: voice asset + outputs go
  store.deleteEpisode(pr.id, ep.id);
  assert.ok(!fs.existsSync(store.exportsDir(pr.id, ep.id)));
  assert.ok(!store.getProject(pr.id).assets.some((x) => x.id === a.id));
  assert.ok(!fs.existsSync(path.join(store.assetsDir(pr.id), a.file)));

  // project delete: everything under its folder
  const dir = store.projectDir(pr.id);
  assert.ok(fs.existsSync(path.join(dir, 'references')));
  store.deleteProject(pr.id);
  assert.ok(!fs.existsSync(dir));
  // a job that is still running must not bring the folder back
  assert.throws(() => store.saveProject(pr), /deleted/);
  assert.throws(() => saveReference(pr.id, { id: 'r2' } as never), /deleted/);
  assert.ok(!fs.existsSync(dir));
});
