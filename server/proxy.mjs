#!/usr/bin/env node
// NoxCipher CCF Studio - optional development proxy for the API playground.
//
// Separate from the static frontend and never deployed to Cloudflare Pages.
// - Listens on 127.0.0.1 by default; the Vite dev/preview server forwards /api to it.
// - Forwards one request per call and returns status, headers and body.
// - Never logs or stores request headers, bodies or credentials.
// - Blocks loopback, private, link-local and metadata addresses (SSRF) unless
//   CCF_PROXY_ALLOW_PRIVATE=1.
// - Requires the "X-CCF-Studio: 1" header so other sites cannot drive it from a browser.
//
// Env: CCF_PROXY_HOST (127.0.0.1), CCF_PROXY_PORT (8787), CCF_PROXY_ALLOW_PRIVATE (0),
//      CCF_PROXY_TIMEOUT_MS (30000), CCF_PROXY_MAX_BYTES (5242880)

import http from 'node:http';
import dns from 'node:dns/promises';
import net from 'node:net';

const HOST = process.env.CCF_PROXY_HOST ?? '127.0.0.1';
const PORT = Number(process.env.CCF_PROXY_PORT ?? 8787);
const ALLOW_PRIVATE = process.env.CCF_PROXY_ALLOW_PRIVATE === '1';
const TIMEOUT = Number(process.env.CCF_PROXY_TIMEOUT_MS ?? 30000);
const MAX_BYTES = Number(process.env.CCF_PROXY_MAX_BYTES ?? 5 * 1024 * 1024);
const MAX_REQ = 1024 * 1024;
/** Optional: when set, callers must send it in X-CCF-Proxy-Token. */
const TOKENS = (process.env.CCF_PROXY_TOKEN ?? '').split(',').map((t) => t.trim()).filter(Boolean);
const HOP = new Set(['x-ccf-proxy-token', 'x-ccf-studio', 'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length', 'cookie']);

export function isBlockedAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === '::1' || l === '::' || l.startsWith('fe80') || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('ff')) return true;
    const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l);
    return m ? isBlockedAddress(m[1]) : false;
  }
  return true;
}

async function checkTarget(url) {
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https URLs are allowed');
  if (url.username || url.password) throw new Error('Credentials in the URL are not allowed; use headers');
  if (ALLOW_PRIVATE) return;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (!addrs.length || addrs.some(isBlockedAddress)) throw new Error(`Destination ${host} resolves to a private, loopback or link-local address (set CCF_PROXY_ALLOW_PRIVATE=1 to allow)`);
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_REQ) throw new Error('Request too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handleProxy(req, res) {
  if (req.headers['x-ccf-studio'] !== '1') return send(res, 403, { error: 'Missing X-CCF-Studio header' });
  if (TOKENS.length && !TOKENS.includes(String(req.headers['x-ccf-proxy-token'] ?? '').trim())) return send(res, 401, { error: 'Invalid or missing proxy access token' });
  if (!String(req.headers['content-type'] ?? '').includes('application/json')) return send(res, 415, { error: 'Expected application/json' });
  let input;
  try { input = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { error: `Invalid request: ${e.message}` }); }
  const method = String(input.method ?? 'GET').toUpperCase();
  if (!['GET', 'POST'].includes(method)) return send(res, 400, { error: 'Only GET and POST are supported (as in CCF)' });
  let url;
  try { url = new URL(String(input.url)); await checkTarget(url); } catch (e) { return send(res, 400, { error: e.message }); }
  const headers = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) if (!HOP.has(k.toLowerCase()) && typeof v === 'string') headers[k] = v;

  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    // redirect: manual so a redirect cannot bypass the destination check.
    const upstream = await fetch(url, { method, headers, body: method === 'POST' && typeof input.body === 'string' ? input.body : undefined, redirect: 'manual', signal: ctrl.signal });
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
    const body = Buffer.concat(parts.map((p) => Buffer.from(p))).toString('utf8');
    send(res, 200, { status: upstream.status, statusText: upstream.statusText, headers: out, body, durationMs: Math.round(performance.now() - t0), url: url.toString(), truncated });
    console.log(`${new Date().toISOString()} ${method} ${url.origin}${url.pathname} -> ${upstream.status}`);
  } catch (e) {
    send(res, 502, { error: e.name === 'AbortError' ? `Upstream timeout after ${TIMEOUT} ms` : `Upstream request failed: ${e.message}` });
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer(async (req, res) => {
  const path = (req.url ?? '').split('?')[0];
  try {
    if (req.method === 'GET' && path === '/api/health') return send(res, 200, { ok: true, configured: true, requiresToken: TOKENS.length > 0, allowPrivate: ALLOW_PRIVATE });
    if (req.method === 'POST' && path === '/api/proxy') return await handleProxy(req, res);
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, HOST, () => console.log(`CCF Studio dev proxy listening on http://${HOST}:${PORT} (private targets ${ALLOW_PRIVATE ? 'allowed' : 'blocked'})`));
}

export { server };
