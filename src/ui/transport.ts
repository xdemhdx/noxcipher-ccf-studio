import { useEffect, useState } from 'react';
import { mockRequest, type HttpResult } from '../engine/mockApi';

export type Mode = 'mock' | 'proxy' | 'direct';
export interface ProxyInfo { ok: boolean; requiresToken: boolean; configured: boolean }

/** Mock mode only simulates the demo hosts; anything else must go over the network. */
export const isMockHost = (url: string) => { try { return /(^|\.)contoso\.example$/i.test(new URL(url).hostname); } catch { return false; } };

export class NotMockedError extends Error {}

/** Send one HTTP request through the chosen transport. Credentials are never stored here. */
export async function execute(mode: Mode, method: string, url: string, headers: Record<string, string>, body?: string, proxyToken = ''): Promise<HttpResult> {
  if (mode === 'mock') {
    if (!isMockHost(url)) {
      let host = url;
      try { host = new URL(url).hostname; } catch { /* keep raw */ }
      throw new NotMockedError(`Mock mode only simulates the demo APIs on *.contoso.example and never contacts ${host}. Switch to Direct or Proxy to call the real API.`);
    }
    await new Promise((r) => setTimeout(r, 120));
    return mockRequest(method, url, headers, method === 'GET' ? undefined : body);
  }
  const t0 = performance.now();
  if (mode === 'proxy') {
    const res = await fetch('/api/proxy', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ccf-studio': '1', ...(proxyToken ? { 'x-ccf-proxy-token': proxyToken } : {}) }, body: JSON.stringify({ method, url, headers, body: method === 'GET' ? undefined : body }) });
    let data: { status?: number; error?: string };
    try { data = await res.json(); } catch { throw new Error(`No proxy is available at /api/proxy (HTTP ${res.status})`); }
    if (!res.ok && !data.status) throw new Error(data.error ?? `Proxy error ${res.status}`);
    return data as HttpResult;
  }
  const res = await fetch(url, { method, headers, body: method === 'GET' ? undefined : body, credentials: 'omit', mode: 'cors' });
  const h: Record<string, string> = {};
  res.headers.forEach((v, k) => (h[k] = v));
  return { status: res.status, statusText: res.statusText, headers: h, body: await res.text(), durationMs: Math.round(performance.now() - t0), url };
}

let cached: Promise<ProxyInfo> | null = null;
/** Static hosts answer /api/health with index.html, so only a JSON reply counts as a proxy. */
function probe(): Promise<ProxyInfo> {
  cached ??= fetch('/api/health', { headers: { accept: 'application/json' } })
    .then(async (r) => {
      if (!(r.headers.get('content-type') ?? '').includes('application/json')) return { ok: false, requiresToken: false, configured: false };
      const d = await r.json();
      return { ok: d?.ok === true, requiresToken: d?.requiresToken === true, configured: d?.configured !== false };
    })
    .catch(() => ({ ok: false, requiresToken: false, configured: false }));
  return cached;
}

export function useProxyInfo(): ProxyInfo | null {
  const [info, setInfo] = useState<ProxyInfo | null>(null);
  useEffect(() => { let live = true; probe().then((i) => live && setInfo(i)); return () => { live = false; }; }, []);
  return info;
}
