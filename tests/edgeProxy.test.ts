import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleProxy, isBlockedHost } from '../server/edgeProxy.js';

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://ccf.noxcipher.site/api/proxy', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ccf-studio': '1', ...headers }, body: JSON.stringify(body) });
const env = { CCF_PROXY_TOKEN: 'test-token-123' };
const ok = { 'x-ccf-proxy-token': 'test-token-123' };

describe('Cloudflare edge proxy', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is disabled without CCF_PROXY_TOKEN', async () => {
    expect((await handleProxy(req({ url: 'https://api.contoso.example' }, ok), {})).status).toBe(503);
  });
  it('rejects a missing or wrong token', async () => {
    expect((await handleProxy(req({ url: 'https://api.contoso.example' }), env)).status).toBe(401);
    expect((await handleProxy(req({ url: 'https://api.contoso.example' }, { 'x-ccf-proxy-token': 'nope' }), env)).status).toBe(401);
  });
  it('accepts any token from a comma-separated list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok')));
    const multi = { CCF_PROXY_TOKEN: 'aaa111, bbb222 ,ccc333' };
    for (const t of ['aaa111', 'bbb222', 'ccc333']) expect((await handleProxy(req({ url: 'https://api.contoso.example' }, { 'x-ccf-proxy-token': t }), multi)).status, t).toBe(200);
    expect((await handleProxy(req({ url: 'https://api.contoso.example' }, { 'x-ccf-proxy-token': 'aaa111,bbb222' }), multi)).status).toBe(401);
    expect((await handleProxy(req({ url: 'https://api.contoso.example' }, { 'x-ccf-proxy-token': '' }), { CCF_PROXY_TOKEN: ' , ' })).status).toBe(503);
  });
  it('blocks private hosts, URL credentials and other schemes', async () => {
    for (const url of ['http://169.254.169.254/', 'http://localhost/', 'http://10.0.0.1/', 'http://[::1]/', 'https://u:p@api.contoso.example/', 'ftp://api.contoso.example/'])
      expect((await handleProxy(req({ url }, ok), env)).status, url).toBe(400);
    expect(isBlockedHost('api.aethercomputee.com')).toBe(false);
  });
  it('forwards allowed requests without the proxy headers', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('{"data":[1]}', { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'x=1' } }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleProxy(req({ method: 'GET', url: 'https://api.contoso.example/v1/models', headers: { Authorization: 'Bearer x', 'X-CCF-Proxy-Token': 'leak' } }, ok), env);
    const out = await res.json();
    expect(out.status).toBe(200);
    expect(out.body).toBe('{"data":[1]}');
    expect(out.headers['set-cookie']).toBeUndefined();
    const sent = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(sent.Authorization).toBe('Bearer x');
    expect(Object.keys(sent).map((k) => k.toLowerCase())).not.toContain('x-ccf-proxy-token');
    expect(fetchMock.mock.calls[0][1].redirect).toBe('manual');
  });
});
