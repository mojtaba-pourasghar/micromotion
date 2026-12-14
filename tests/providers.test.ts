import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let providers: typeof import('../src/server/providers');
let store: typeof import('../src/server/store');
let character: import('../src/core/types').Character;

before(async () => {
  process.env.MICROMOTION_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-'));
  delete process.env.GEMINI_API_KEYS; delete process.env.CLOUDFLARE_API_TOKENS;
  store = await import('../src/server/store');
  providers = await import('../src/server/providers');
  const { createCharacter } = await import('../src/core/script/casting');
  const { PALETTES } = await import('../src/core/formats');
  character = createCharacter('نیکا', 'دختر ۱۰ ساله', PALETTES[0], 'toon', []);
});

const realFetch = globalThis.fetch;
function mockFetch(fn: (url: string, init: RequestInit) => Response) { globalThis.fetch = (async (u: string, i: RequestInit) => fn(String(u), i)) as typeof fetch; }

test('gemini tts: rotates keys on 429 and returns trimmed wav', async () => {
  store.saveSettings({ ...store.getSettings(), geminiKeys: ['key-one-aaaa', 'key-two-bbbb'], exhausted: {} });
  const pcm = new Int16Array(24000); for (let i = 4000; i < 20000; i++) pcm[i] = Math.round(Math.sin(i / 10) * 8000);
  const seen: string[] = [];
  mockFetch((url, init) => {
    const key = (init.headers as Record<string, string>)['x-goog-api-key']; seen.push(key);
    assert.match(url, /:generateContent$/);
    const body = JSON.parse(String(init.body));
    assert.deepEqual(body.generationConfig.responseModalities, ['AUDIO']);
    assert.equal(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, character.voice.voiceName);
    if (key === 'key-one-aaaa') return new Response('quota', { status: 429 });
    return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: Buffer.from(pcm.buffer).toString('base64') } }] } }] });
  });
  const wav = await providers.geminiTts({ character, text: 'سلام', emotion: 'happy', intensity: 0.5 });
  assert.deepEqual(seen, ['key-one-aaaa', 'key-two-bbbb']);
  assert.equal(Buffer.from(wav.slice(0, 4)).toString(), 'RIFF');
  const samples = (wav.length - 44) / 2;
  assert.ok(samples < 24000 && samples > 16000, 'silence trimmed');
  assert.equal(Object.keys(store.getSettings().exhausted).length, 1, 'first key marked exhausted for today');
  globalThis.fetch = realFetch;
});

test('cloudflare: json or binary image; null when all tokens are exhausted (→ code fallback)', async () => {
  store.saveSettings({ ...store.getSettings(), cloudflare: [{ accountId: 'acc', token: 'tok-1111' }, { accountId: 'acc', token: 'tok-2222' }], exhausted: {} });
  mockFetch((_u, init) => {
    const tok = (init.headers as Record<string, string>).authorization;
    if (tok.endsWith('tok-1111')) return Response.json({ errors: [{ code: 4006, message: 'daily free allocation' }] }, { status: 400 });
    return Response.json({ result: { image: Buffer.from('jpegbytes').toString('base64') } });
  });
  const img = await providers.cloudflareImage('a library');
  assert.equal(img?.data.toString(), 'jpegbytes');
  mockFetch(() => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }));
  assert.equal((await providers.cloudflareImage('x'))?.mime, 'image/png');
  mockFetch(() => new Response('rate', { status: 429 }));
  assert.equal(await providers.cloudflareImage('x'), null);
  assert.equal(await providers.cloudflareImage('x'), null, 'no tokens left → caller paints by code');
  globalThis.fetch = realFetch;
});

test('settings are masked before reaching the browser', () => {
  const m = store.maskSettings(store.getSettings());
  const json = JSON.stringify(m);
  assert.ok(!json.includes('key-one-aaaa') && !json.includes('tok-2222'));
});
