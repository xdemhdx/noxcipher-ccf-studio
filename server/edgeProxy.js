// Cloudflare Worker proxy logic for the playground, imported by worker/index.js.
// Disabled unless the CCF_PROXY_TOKEN secret is set on the Worker. It may hold several
// comma-separated tokens (one per person/device) so each can be revoked on its own.
// Callers must send that value in X-CCF-Proxy-Token, so the public site is not an open relay.

export const MAX_BYTES = 5 * 1024 * 1024;
export const TIMEOUT_MS = 30000;
const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length', 'cookie', 'x-ccf-proxy-token', 'x-ccf-studio']);

export const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

export function isBlockedHost(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h === 'metadata.google.internal') return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (h.includes(':')) return h === '::1' || h === '::' || h.startsWith('fe80') || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('ff') || h.startsWith('::ffff:');
  return false;
}

export const parseTokens = (value) => String(value ?? '').split(',').map((t) => t.trim()).filter(Boolean);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function handleProxy(request, env) {
  const tokens = parseTokens(env.CCF_PROXY_TOKEN);
  if (!tokens.length) return json(503, { error: 'Proxy is not enabled on this deployment (CCF_PROXY_TOKEN is not set).' });
  if (request.headers.get('x-ccf-studio') !== '1') return json(403, { error: 'Missing X-CCF-Studio header' });
  const given = (request.headers.get('x-ccf-proxy-token') ?? '').trim();
  // Check every token (no early exit) so timing does not reveal which one matched.
  let match = false;
  for (const t of tokens) match = safeEqual(given, t) || match;
  if (!match) return json(401, { error: 'Invalid or missing proxy access token' });
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) return json(415, { error: 'Expected application/json' });
  const raw = await request.text();
  if (raw.length > 1024 * 1024) return json(413, { error: 'Request too large' });
  let input;
  try { input = JSON.parse(raw); } catch { return json(400, { error: 'Invalid JSON' }); }
  const method = String(input.method ?? 'GET').toUpperCase();
  if (!['GET', 'POST'].includes(method)) return json(400, { error: 'Only GET and POST are supported (as in CCF)' });
  let url;
  try { url = new URL(String(input.url)); } catch { return json(400, { error: 'Invalid URL' }); }
  if (!['http:', 'https:'].includes(url.protocol)) return json(400, { error: 'Only http and https URLs are allowed' });
  if (url.username || url.password) return json(400, { error: 'Credentials in the URL are not allowed; use headers' });
  if (isBlockedHost(url.hostname)) return json(400, { error: `Destination ${url.hostname} is a private, loopback or link-local address` });

  const headers = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) if (!HOP.has(k.toLowerCase()) && typeof v === 'string') headers[k] = v;
  const t0 = Date.now();
  try {
    const upstream = await fetch(url.toString(), { method, headers, body: method === 'POST' && typeof input.body === 'string' ? input.body : undefined, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const out = {};
    upstream.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
    const reader = upstream.body?.getReader();
    const parts = [];
    let total = 0;
    let truncated = false;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_BYTES) { truncated = true; await reader.cancel(); break; }
        parts.push(value);
      }
    }
    const buf = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { buf.set(p, o); o += p.length; }
    return json(200, { status: upstream.status, statusText: upstream.statusText, headers: out, body: new TextDecoder().decode(buf), durationMs: Date.now() - t0, url: url.toString(), truncated });
  } catch (e) {
    return json(502, { error: e?.name === 'TimeoutError' ? `Upstream timeout after ${TIMEOUT_MS} ms` : `Upstream request failed: ${e?.message ?? e}` });
  }
}
