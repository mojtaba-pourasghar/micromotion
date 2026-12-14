// Make outbound requests (Gemini, Cloudflare, GitHub) work behind a VPN / system proxy.
// Node's fetch ignores HTTP(S)_PROXY by default; honour it (localhost is never proxied).
import { ProxyAgent, setGlobalDispatcher } from 'undici';

const url = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || process.env.ALL_PROXY || process.env.all_proxy;
if (url && /^https?:\/\//i.test(url)) {
  try { setGlobalDispatcher(new ProxyAgent(url)); console.log(`خروجی اینترنت از پراکسی عبور می‌کند: ${url.replace(/\/\/.*@/, '//***@')}`); }
  catch (e) { console.warn('پراکسی تنظیم نشد:', (e as Error).message); }
}
// the studio's own API is on localhost: never send it through a proxy
for (const k of ['NO_PROXY', 'no_proxy']) process.env[k] = [process.env[k], 'localhost', '127.0.0.1', '::1'].filter(Boolean).join(',');
