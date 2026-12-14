// The only two AI services used by MicroMotion:
//   • Google AI Studio (Gemini TTS) — voices
//   • Cloudflare Workers AI — optional background images (falls back to code)
// Both rotate through multiple keys and skip keys whose quota is exhausted.
import type { Character, Expression } from '../core/types';
import { EMOTION_DELIVERY } from '../core/script/emotion';
import { fingerprint, getSettings, saveSettings, type Settings } from './store';
import { pcm16ToWav } from '../core/audio/mix';

const today = () => new Date().toISOString().slice(0, 10);

function isExhausted(s: Settings, key: string) { return s.exhausted[fingerprint(key)] === today(); }
function markExhausted(key: string) { const s = getSettings(); s.exhausted[fingerprint(key)] = today(); saveSettings(s); }

export class ProviderError extends Error { constructor(msg: string, public quota = false) { super(msg); } }

// ------------------------------------------------------------------ Gemini ----
export interface TtsRequest { character: Character; text: string; emotion: Expression; intensity: number; delivery?: string; scene?: string }

export function ttsPrompt(r: TtsRequest) {
  const c = r.character;
  const pace = c.voice.rate < 0.95 ? 'slightly slow, unhurried' : c.voice.rate > 1.02 ? 'lively, a little quick' : 'natural';
  const level = r.intensity > 0.75 ? 'strong' : r.intensity > 0.45 ? 'clear' : 'subtle';
  return [
    `# AUDIO PROFILE: ${c.name}`,
    `${c.voice.persona}. ${c.personality ? `Personality: ${c.personality}.` : ''}`,
    `## THE SCENE`,
    `${r.scene ?? 'An animated story for kids and families.'}`,
    `### DIRECTOR'S NOTES`,
    `Language: Persian (Farsi), natural colloquial Tehrani accent, clear diction for animation.`,
    `Emotion: ${EMOTION_DELIVERY[r.emotion]} (${level} intensity).${r.delivery ? ` Extra direction: ${r.delivery}.` : ''}`,
    `Pace: ${pace}. Do not add words. Read only the transcript.`,
    `#### TRANSCRIPT`,
    r.text.replace(/\*/g, ''),
  ].join('\n');
}

/** returns WAV bytes (24 kHz mono PCM16) */
export async function geminiTts(r: TtsRequest): Promise<Uint8Array> {
  const s = getSettings();
  const keys = s.geminiKeys.filter((k) => !isExhausted(s, k));
  if (!s.geminiKeys.length) throw new ProviderError('کلید Google AI Studio تنظیم نشده است');
  if (!keys.length) throw new ProviderError('سهمیه‌ی همه‌ی کلیدهای Google AI Studio امروز تمام شده', true);
  let lastErr = '';
  for (const key of keys) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${s.geminiTtsModel}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: ttsPrompt(r) }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: r.character.voice.voiceName } } } },
      }),
    });
    if (res.status === 429 || res.status === 403) { lastErr = `${res.status} ${(await res.text()).slice(0, 200)}`; if (res.status === 429) markExhausted(key); continue; }
    if (!res.ok) { lastErr = `${res.status} ${(await res.text()).slice(0, 300)}`; continue; }
    const j = await res.json() as { candidates?: { content?: { parts?: { inlineData?: { data: string; mimeType: string } }[] } }[] };
    const part = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
    if (!part) { lastErr = 'پاسخ صوتی خالی بود'; continue; }
    const pcm = Buffer.from(part.data, 'base64');
    const rate = Number(/rate=(\d+)/.exec(part.mimeType)?.[1] ?? 24000);
    return trimPcm16(pcm16ToWav(new Uint8Array(pcm), rate, 1), rate);
  }
  throw new ProviderError(`Gemini TTS ناموفق: ${lastErr}`, /429/.test(lastErr));
}

/** trims leading/trailing silence, keeps 60 ms padding */
function trimPcm16(wav: Uint8Array, rate: number): Uint8Array {
  const pcm = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.byteLength));
  const thr = 400; const pad = Math.round(rate * 0.06);
  let a = 0, b = pcm.length - 1;
  while (a < pcm.length && Math.abs(pcm[a]) < thr) a++;
  while (b > a && Math.abs(pcm[b]) < thr) b--;
  a = Math.max(0, a - pad); b = Math.min(pcm.length - 1, b + pad);
  const cut = pcm.slice(a, b + 1);
  return pcm16ToWav(new Uint8Array(cut.buffer), rate, 1);
}

// -------------------------------------------------------------- Cloudflare ----
export async function cloudflareImage(prompt: string): Promise<{ data: Buffer; mime: string } | null> {
  const s = getSettings();
  const accounts = s.cloudflare.filter((c) => !isExhausted(s, c.token));
  for (const acc of accounts) {
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc.accountId}/ai/run/${s.cloudflareModel}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${acc.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ prompt, steps: 8, width: 1344, height: 768, num_steps: 20 }),
      });
      const ct = res.headers.get('content-type') ?? '';
      if (!res.ok) {
        const body = await res.text();
        // 4006 = daily free allocation used up; 429 rate limit
        if (res.status === 429 || /4006|allocation|quota|neurons/i.test(body)) markExhausted(acc.token);
        continue;
      }
      if (ct.startsWith('image/')) return { data: Buffer.from(await res.arrayBuffer()), mime: ct };
      const j = await res.json() as { result?: { image?: string } };
      if (j.result?.image) return { data: Buffer.from(j.result.image, 'base64'), mime: 'image/jpeg' };
    } catch { /* network error: try next */ }
  }
  return null; // caller falls back to procedural background
}

/** Gemini vision: look at a few frames and answer as JSON (used to read the cast of a reference clip) */
export async function geminiVision(prompt: string, images: { mime: string; data: Buffer }[], model = 'gemini-2.5-flash'): Promise<string> {
  const s = getSettings();
  const keys = s.geminiKeys.filter((k) => !isExhausted(s, k));
  if (!s.geminiKeys.length) throw new ProviderError('کلید Google AI Studio تنظیم نشده است');
  if (!keys.length) throw new ProviderError('سهمیه‌ی همه‌ی کلیدهای Google AI Studio امروز تمام شده', true);
  let lastErr = '';
  for (const key of keys) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [...images.map((im) => ({ inlineData: { mimeType: im.mime, data: im.data.toString('base64') } })), { text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      }),
    });
    if (res.status === 429 || res.status === 403) { lastErr = `${res.status}`; if (res.status === 429) markExhausted(key); continue; }
    if (!res.ok) { lastErr = `${res.status} ${(await res.text()).slice(0, 300)}`; continue; }
    const j = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const t = j.candidates?.[0]?.content?.parts?.map((x) => x.text ?? '').join('') ?? '';
    if (t) return t; lastErr = 'پاسخ خالی';
  }
  throw new ProviderError('خواندن تصویر با Gemini نشد: ' + lastErr);
}
