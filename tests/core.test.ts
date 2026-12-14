import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScript, speakersOf } from '../src/core/script/parse';
import { inferRole, createCharacter } from '../src/core/script/casting';
import { detectEmotion } from '../src/core/script/emotion';
import { createProject, newEpisode, syncCast, SAMPLE_STORY, SAMPLE_EXPLAINER } from '../src/core/project';
import { direct } from '../src/core/director';
import { buildPublishPack } from '../src/core/publish';
import { mixTimeline } from '../src/core/audio/mix';
import { integratedLoudness } from '../src/core/audio/dsp';
import { analyzeLocation } from '../src/core/scenes/locations';
import { PALETTES } from '../src/core/formats';

test('parser reads cast, scenes, lines, notes and directives', () => {
  const p = parseScript(SAMPLE_STORY, 'story');
  assert.equal(p.title, 'پرونده سکه گمشده');
  assert.equal(p.scenes.length, 1);
  assert.equal(p.scenes[0].timeOfDay, 'night');
  assert.ok(speakersOf(p).includes('نیکا'));
  const lines = p.scenes[0].items.filter((i) => i.kind === 'line');
  assert.ok(lines.length >= 10);
  const quiz = p.scenes[0].items.find((i) => i.kind === 'directive' && i.directive.type === 'quiz');
  assert.ok(quiz);
});

test('casting infers role, age and gender from names and descriptions', () => {
  assert.equal(inferRole('مادربزرگ').role, 'grandma');
  assert.equal(inferRole('پدربزرگ').role, 'grandpa');
  assert.equal(inferRole('گربه', 'راوی داستان').role, 'cat');
  assert.equal(inferRole('راوی').role, 'narrator');
  assert.deepEqual(inferRole('نیکا', 'دختر ۱۰ ساله'), { role: 'girl', age: 10, gender: 'female' });
  assert.equal(inferRole('مامان', '۷۰ ساله').role, 'grandma');
  assert.equal(inferRole('آراد', 'پسر ۱۶ ساله').role, 'teenBoy');
});

test('characters get unique voices and keyword-driven looks', () => {
  const a = createCharacter('نیکا', 'دختر ۱۰ ساله، روسری زرد، لباس فیروزه‌ای', PALETTES[0], 'toon', []);
  const b = createCharacter('سارا', 'دختر ۹ ساله', PALETTES[0], 'toon', [a]);
  assert.equal(a.look.headwear, 'headscarf');
  assert.equal(a.look.headwearColor, '#f2c230');
  assert.equal(a.look.outfitColor, '#25b5a8');
  assert.notEqual(a.voice.voiceName, b.voice.voiceName);
  assert.ok(a.voice.pitch > 0, 'child voices are pitched up');
});

test('emotion detection is rule based', () => {
  assert.equal(detectEmotion('وای! باورم نمیشه!؟').emotion, 'surprised');
  assert.equal(detectEmotion('خیلی ممنونم، عالیه!').emotion, 'happy');
});

test('locations map to procedural presets', () => {
  assert.equal(analyzeLocation('کتابخانه').preset, 'library');
  assert.equal(analyzeLocation('ساحل').preset, 'beach');
});

test('director builds a consistent timeline and publish pack', () => {
  const project = createProject({ name: 'تست', kind: 'story' });
  syncCast(project, SAMPLE_STORY);
  assert.ok(project.characters.length >= 4);
  const ep = newEpisode(project, 1, 'پرونده سکه گمشده', SAMPLE_STORY);
  const tl = direct(project, ep, { voices: {} });
  assert.ok(tl.duration > 20);
  assert.ok(tl.shots.length > 5);
  for (let i = 1; i < tl.shots.length; i++) assert.ok(tl.shots[i].start >= tl.shots[i - 1].start);
  for (const l of tl.lines) assert.ok(l.end > l.start && l.end <= tl.duration + 0.01);
  const pack = buildPublishPack(project, tl);
  assert.ok(pack.instagram.caption.includes('#'));
  assert.ok(pack.youtube.title.length > 0 && pack.youtube.title.length <= 100);
  // characters are reused across episodes, never re-cast
  const before = project.characters.map((c) => c.id).join();
  syncCast(project, SAMPLE_STORY);
  assert.equal(project.characters.map((c) => c.id).join(), before);
});

test('explainer timeline has panels', () => {
  const project = createProject({ name: 'بازی', kind: 'explainer' });
  syncCast(project, SAMPLE_EXPLAINER);
  const tl = direct(project, newEpisode(project, 1, 'x', SAMPLE_EXPLAINER), { voices: {} });
  assert.ok(tl.overlays.some((o) => o.panel !== undefined));
  assert.ok(tl.scenes.every((s) => s.explainer));
});

test('audio mix is normalised to about -14 LUFS', () => {
  const project = createProject({ name: 'صدا', kind: 'story' });
  syncCast(project, SAMPLE_STORY);
  const tl = direct(project, newEpisode(project, 1, 'x', SAMPLE_STORY), { voices: {} });
  const { mix } = mixTimeline({ ...tl, duration: Math.min(tl.duration, 20) }, { voice: () => null });
  const l = integratedLoudness(mix);
  assert.ok(Math.abs(l + 14) < 1.5, `loudness ${l}`);
});
