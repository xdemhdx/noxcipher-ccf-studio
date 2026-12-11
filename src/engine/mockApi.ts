// In-browser mock API used by the playground's mock mode and by the examples.
// All data is synthetic: documentation IP ranges and contoso.example identities.

export interface HttpResult {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  durationMs: number;
  url: string;
}

const USERS = ['alex@contoso.example', 'sam@contoso.example', 'jordan@contoso.example', 'riley@contoso.example', 'svc-backup@contoso.example'];
const IPS = ['192.0.2.14', '198.51.100.23', '203.0.113.7', '192.0.2.88', '198.51.100.140'];
const ACTIONS = ['user.login', 'user.logout', 'file.download', 'policy.update', 'mfa.challenge', 'apikey.create'];
const RESULTS = ['success', 'success', 'success', 'failure'];

function rng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function auditEvent(i: number, base = Date.UTC(2026, 11, 1, 8, 0, 0)) {
  const r = rng(i + 7);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  return {
    id: `evt-${(100000 + i).toString(16)}`,
    published: new Date(base + i * 47_000).toISOString(),
    eventType: pick(ACTIONS),
    outcome: { result: pick(RESULTS), reason: null as string | null },
    actor: { id: `u-${1000 + Math.floor(r() * 50)}`, email: pick(USERS), type: 'User' },
    client: { ipAddress: pick(IPS), userAgent: 'Mozilla/5.0 (synthetic)', geo: { country: 'ZZ' } },
    severity: Math.floor(r() * 5) + 1,
    target: [{ type: 'Application', name: 'contoso-portal' }],
  };
}

export function alertEvent(i: number) {
  const r = rng(i + 31);
  return {
    alert_id: 100 + i,
    created_at: Math.floor(Date.UTC(2026, 11, 2, 0, 0, 0) / 1000) + i * 300,
    title: ['Impossible travel', 'Malware detected', 'Brute force', 'Suspicious OAuth grant'][i % 4],
    severity: ['low', 'medium', 'high'][Math.floor(r() * 3)],
    src_ip: IPS[i % IPS.length],
    user: USERS[i % USERS.length],
    tags: ['synthetic', 'demo'],
  };
}

const TOTAL = 23;

function json(status: number, body: unknown, extraHeaders: Record<string, string> = {}): Omit<HttpResult, 'durationMs' | 'url'> {
  return { status, statusText: status === 200 ? 'OK' : status === 401 ? 'Unauthorized' : status === 404 ? 'Not Found' : 'Error', headers: { 'content-type': 'application/json; charset=utf-8', 'x-mock': 'noxcipher-ccf-studio', ...extraHeaders }, body: JSON.stringify(body, null, 2) };
}

/**
 * Routes (any host):
 *   /v1/audit          token paging   ?pageToken=   -> { data: [...], nextPageToken }
 *   /api/v2/events     page numbers   ?page=&per_page=  -> { results, page, total_pages, total }
 *   /alerts            offset         ?offset=&limit=   -> { alerts: [...] }
 *   /logs              next URL       ?cursor=          -> { items: [...], next: "https://..." }
 *   /oauth2/token      token endpoint -> { access_token: <unsigned demo JWT>, expires_in }
 *   anything else      a single page  -> { value: [...] }
 */
export function mockRequest(_method: string, rawUrl: string, headers: Record<string, string>): HttpResult {
  const start = performance.now();
  let url: URL;
  try { url = new URL(rawUrl); } catch { return { ...json(400, { error: 'invalid URL' }), durationMs: 0, url: rawUrl }; }
  const q = url.searchParams;
  const path = url.pathname.replace(/\/+$/, '');
  const hasAuth = Object.keys(headers).some((h) => ['authorization', 'x-api-key', 'apikey'].includes(h.toLowerCase()));
  let res: Omit<HttpResult, 'durationMs' | 'url'>;

  if (path.endsWith('/oauth2/token') || path.endsWith('/token')) {
    const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' })).replace(/=+$/, '');
    const now = Math.floor(Date.now() / 1000);
    const payload = btoa(JSON.stringify({ iss: 'https://auth.contoso.example', sub: 'demo-client', aud: 'api.contoso.example', scope: 'audit.read', iat: now, exp: now + 3600 })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    res = json(200, { access_token: `${header}.${payload}.synthetic`, token_type: 'Bearer', expires_in: 3600 });
  } else if (!hasAuth && !path.endsWith('/public')) {
    res = json(401, { error: 'unauthorized', message: 'Mock API expects an Authorization or X-Api-Key header (any value).' });
  } else if (path.endsWith('/v1/audit')) {
    const startIdx = q.get('pageToken') ? parseInt(atob(q.get('pageToken')!), 10) || 0 : 0;
    const size = Math.min(parseInt(q.get('limit') ?? '10', 10) || 10, 50);
    const end = Math.min(startIdx + size, TOTAL);
    const data = Array.from({ length: end - startIdx }, (_, i) => auditEvent(startIdx + i));
    res = json(200, { status: 'success', data, nextPageToken: end < TOTAL ? btoa(String(end)) : null });
  } else if (path.endsWith('/api/v2/events')) {
    const per = Math.min(parseInt(q.get('per_page') ?? '10', 10) || 10, 50);
    const pages = Math.ceil(TOTAL / per);
    const page = Math.max(1, parseInt(q.get('page') ?? '1', 10) || 1);
    const from = (page - 1) * per;
    const results = page <= pages ? Array.from({ length: Math.min(per, TOTAL - from) }, (_, i) => auditEvent(from + i)) : [];
    res = json(200, { results, page, total_pages: pages, total: TOTAL, has_more: page < pages });
  } else if (path.endsWith('/alerts')) {
    const offset = parseInt(q.get('offset') ?? '0', 10) || 0;
    const limit = Math.min(parseInt(q.get('limit') ?? '10', 10) || 10, 50);
    const alerts = Array.from({ length: Math.max(0, Math.min(limit, TOTAL - offset)) }, (_, i) => alertEvent(offset + i));
    res = json(200, { alerts, count: alerts.length });
  } else if (path.endsWith('/logs')) {
    const cursor = parseInt(q.get('cursor') ?? '0', 10) || 0;
    const items = Array.from({ length: Math.min(8, TOTAL - cursor) }, (_, i) => auditEvent(cursor + i));
    const next = cursor + 8 < TOTAL ? `${url.origin}${url.pathname}?cursor=${cursor + 8}` : null;
    res = json(200, { items, next }, next ? { link: `<${next}>; rel="next"` } : {});
  } else {
    res = json(200, { value: Array.from({ length: 5 }, (_, i) => auditEvent(i)) });
  }
  return { ...res, durationMs: Math.round((performance.now() - start) * 100) / 100 + 12, url: url.toString() };
}
