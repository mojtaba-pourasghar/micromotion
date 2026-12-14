import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPath, looksLikeScript } from '../src/core/importer';
import { deriveStyle, pickWeighted, scriptSkeleton } from '../src/core/style';
import { cuesOf, toSrt, toVtt } from '../src/core/subtitles';
import { groupSize, inferRole } from '../src/core/script/casting';
import { parseScript } from '../src/core/script/parse';
import { createProject, newEpisode, syncCast, SAMPLE_STORY } from '../src/core/project';
import { direct } from '../src/core/director';
import { parseRepoUrl } from '../src/server/repo';
import type { ClipAnalysis, ClipShot } from '../src/core/types';

test('repo files are classified by folder and name', () => {
  assert.deepEqual(classifyPath('characters/نیکا/happy-talk.png'), { kind: 'character', name: 'نیکا', expression: 'happy', talking: true });
  assert.equal(classifyPath('characters/آراد.png').name, 'آراد');
  assert.equal(classifyPath('characters/آراد.png').expression, 'neutral');
  assert.deepEqual(classifyPath('backgrounds/کتابخانه.jpg'), { kind: 'background', name: 'کتابخانه' });
  assert.equal(classifyPath('bg-park.png').kind, 'background');
  assert.equal(classifyPath('assets/logo.png').kind, 'logo');
  assert.equal(classifyPath('references/clip.mp4').kind, 'video');
  assert.equal(classifyPath('sfx/coin.mp3').kind, 'sfx');
  assert.equal(classifyPath('palette.json').kind, 'palette');
  assert.equal(classifyPath('README.md').kind, 'ignore');
  assert.equal(classifyPath('node_modules/x/a.png').kind, 'ignore');
  assert.equal(classifyPath('scripts/ep1.txt', SAMPLE_STORY).kind, 'script');
  assert.equal(classifyPath('notes.txt', 'just some notes\nabout nothing in particular\nreally').kind, 'ignore');
  assert.ok(looksLikeScript(SAMPLE_STORY));
});

test('repo urls are parsed', () => {
  assert.deepEqual(parseRepoUrl('owner/repo'), { host: 'github', owner: 'owner', repo: 'repo' });
  const t = parseRepoUrl('https://github.com/o/r/tree/dev/assets/ep1');
  assert.equal(t.host, 'github');
  if (t.host === 'github') { assert.equal(t.ref, 'dev'); assert.equal(t.path, 'assets/ep1'); }
  assert.equal(parseRepoUrl('https://gitlab.com/a/b.git').host, 'git');
  assert.throws(() => parseRepoUrl('not a url'));
});

const shot = (start: number, end: number, scale: ClipShot['scale'], move: ClipShot['move'], transitionIn: ClipShot['transitionIn'] = 'cut'): ClipShot =>
  ({ start, end, scale, scaleConfidence: 0.8, move, zoom: 1, panX: 0, panY: 0, shake: 0, transitionIn, brightness: 0.5, saturation: 0.5, warmth: 0, colors: [], subjects: 1, keyframe: 'k.jpg', thumb: 't.jpg' });
const clip: ClipAnalysis = {
  id: 'r1', name: 'نمونه', file: 'source.mp4', source: 'upload', status: 'ready', createdAt: '', meta: { duration: 12, width: 1080, height: 1920, fps: 30, aspect: '9:16', hasAudio: true },
  shots: [shot(0, 3, 'wide', 'push'), shot(3, 5, 'closeup', 'static'), shot(5, 8, 'medium', 'push', 'dip'), shot(8, 12, 'closeup', 'push')],
  stats: { shotCount: 4, avgShot: 3, medianShot: 3, cutsPerMin: 15, scaleMix: { wide: 1, closeup: 2, medium: 1 }, moveMix: { push: 3, static: 1 }, transitionMix: { cut: 3, dip: 1 } },
  palette: ['#223344'], suggestedPalette: { name: 'x', primary: '#123456', secondary: '#654321', accent: '#ff0000', bg: '#000000', surface: '#ffffff', text: '#ffffff', warm: '#ffcc00' },
  grade: { brightness: 0.5, saturation: 0.5, warmth: 0 }, kindGuess: 'story',
  audio: { lufs: -14, bpm: 100, beatStrength: 0.3, speechRatio: 0.6, mood: 'mystery', segments: [{ start: 0.5, end: 2.5, speaker: 0 }, { start: 3.2, end: 4.6, speaker: 1 }, { start: 8.2, end: 11, speaker: 0 }], speakers: [{ id: 0, f0: 280, voice: 'child', seconds: 4.8 }, { id: 1, f0: 120, voice: 'male', seconds: 1.4 }] },
  subtitle: null, plates: [], candidates: [],
} as unknown as ClipAnalysis;

test('style profile follows the reference clip', () => {
  const s = deriveStyle([clip])!;
  assert.ok(Math.abs(s.avgShot - 3) < 0.6, `avgShot ${s.avgShot}`);
  assert.ok((s.moveWeights.push ?? 0) > (s.moveWeights.static ?? 0));
  assert.ok((s.scaleWeights.closeup ?? 0) > (s.scaleWeights.wide ?? 0));
  assert.equal(pickWeighted({ a: 0, b: 1 }, ['a', 'b'] as const, 7, 'a'), 'b');
  assert.equal(deriveStyle([]), undefined);
});

test('skeleton from a reference clip is a valid screenplay', () => {
  const sk = scriptSkeleton(clip, 'تست');
  const p = parseScript(sk, 'story');
  assert.equal(p.title, 'تست');
  assert.ok(p.scenes.length >= 2, 'dip starts a new scene');
  const lines = p.scenes.flatMap((s) => s.items).filter((i) => i.kind === 'line');
  assert.equal(lines.length, 3);
  // and the director accepts it with the clip's style
  const pr = createProject({ name: 'x', kind: 'story' });
  syncCast(pr, sk);
  const tl = direct(pr, newEpisode(pr, 1, 'تست', sk), { style: deriveStyle([clip]) });
  assert.ok(tl.shots.length >= 3);
});

test('group animals and subtitle files', () => {
  assert.equal(inferRole('میمون‌ها', '').role, 'monkey');
  assert.ok((groupSize('میمون‌ها', '', 'monkey') ?? 0) >= 3);
  assert.equal(groupSize('خرگوش', '', 'rabbit'), undefined);
  assert.equal(groupSize('گروه', '۴ تا میمون بازیگوش', 'monkey'), 4);
  const pr = createProject({ name: 'x', kind: 'story' });
  syncCast(pr, SAMPLE_STORY);
  const tl = direct(pr, newEpisode(pr, 1, 't', SAMPLE_STORY));
  const cues = cuesOf(pr, tl);
  assert.ok(cues.length >= tl.lines.length);
  for (const c of cues) assert.ok(c.end > c.start && c.text.length <= 120);
  const srt = toSrt(cues);
  assert.match(srt, /^1\n\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}\n/);
  assert.match(toVtt(cues), /^WEBVTT\n\n\d\d:\d\d:\d\d\.\d{3} --> /);
});
