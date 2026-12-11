import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { isBlockedAddress, server } from '../server/proxy.mjs';

describe('dev proxy', () => {
  let base = '';
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('blocks private, loopback, link-local and metadata addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '100.64.0.1'])
      expect(isBlockedAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '203.0.113.5', '2606:4700::1']) expect(isBlockedAddress(ip), ip).toBe(false);
  });

  it('reports health', async () => {
    const r = await fetch(`${base}/api/health`);
    expect(r.status).toBe(200);
  });

  it('requires the CSRF header', async () => {
    const r = await fetch(`${base}/api/proxy`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(r.status).toBe(403);
  });

  it('refuses SSRF targets and URL credentials', async () => {
    const call = (url: string) => fetch(`${base}/api/proxy`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ccf-studio': '1' }, body: JSON.stringify({ method: 'GET', url }) });
    expect((await call('http://169.254.169.254/latest/meta-data')).status).toBe(400);
    expect((await call('http://localhost:22/')).status).toBe(400);
    expect((await call('https://user:pass@api.contoso.example/')).status).toBe(400);
    expect((await call('file:///etc/passwd')).status).toBe(400);
  });
});
