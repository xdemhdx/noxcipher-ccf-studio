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
 *   /oauth2/token      token endpoint: client_credentials, authorization_code, refresh_token and
 *                      username/password (JwtToken). Client credentials may be in the body or a
 *                      Basic header; a missing client id gives 401 invalid_client. Codes from the
 *                      mock sign-in look like "mock-code.<base64 scope>"; offline_access adds a refresh token.
 *   anything else      a single page  -> { value: [...] }
 */
export function mockRequest(_method: string, rawUrl: string, headers: Record<string, string>, body?: string): HttpResult {
  const start = performance.now();
  let url: URL;
  try { url = new URL(rawUrl); } catch { return { ...json(400, { error: 'invalid URL' }), durationMs: 0, url: rawUrl }; }
  const q = url.searchParams;
  const path = url.pathname.replace(/\/+$/, '');
  const hasAuth = Object.keys(headers).some((h) => ['authorization', 'x-api-key', 'apikey'].includes(h.toLowerCase()));
  let res: Omit<HttpResult, 'durationMs' | 'url'>;

  if (path.endsWith('/oauth2/token') || path.endsWith('/token')) {
    res = mockToken(headers, body);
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

// ---------------------------------------------------------------------------------------
// Mock OAuth 2.0 / JWT token server
// ---------------------------------------------------------------------------------------

const b64url = (s: string) => btoa(s).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function mockJwt(sub: string, scope: string, ttl: number): string {
  const now = Math.floor(Date.now() / 1000);
  return `${b64url(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: 'https://auth.contoso.example', sub, aud: 'api.contoso.example', scope, iat: now, exp: now + ttl }))}.synthetic`;
}

function parseBody(headers: Record<string, string>, body?: string): Record<string, string> {
  if (!body) return {};
  const ct = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  if (ct.includes('json') || body.trim().startsWith('{')) {
    try { const o = JSON.parse(body); return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])); } catch { return {}; }
  }
  return Object.fromEntries(new URLSearchParams(body));
}

export const MOCK_CODE_PREFIX = 'mock-code.';

function mockToken(headers: Record<string, string>, body?: string): Omit<HttpResult, 'durationMs' | 'url'> {
  const form = parseBody(headers, body);
  const authz = Object.entries(headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1] ?? '';
  let basicUser = '';
  if (/^basic\s+/i.test(authz)) { try { basicUser = atob(authz.replace(/^basic\s+/i, '')).split(':')[0]; } catch { /* ignore */ } }
  const grant = form.grant_type;
  const err = (status: number, error: string, description: string) => json(status, { error, error_description: description });

  if (!grant) {
    // JwtToken style: username/password in the body or a Basic header.
    const user = basicUser || form.username || form.user || form.client_id || Object.values(form)[0];
    if (!user) return err(400, 'invalid_request', 'Send credentials in the body or a Basic authorization header.');
    return json(200, { access_token: mockJwt(user, 'audit.read', 3600), token_type: 'Bearer', expires_in: 3600 });
  }
  const clientId = basicUser || form.client_id;
  if (!clientId) return err(401, 'invalid_client', 'Client authentication failed: no client_id in the body or Basic header.');
  const scope = form.scope ?? '';
  switch (grant) {
    case 'client_credentials':
      return json(200, { access_token: mockJwt(clientId, scope || 'audit.read', 3600), token_type: 'Bearer', expires_in: 3600, scope: scope || 'audit.read' });
    case 'authorization_code': {
      if (!form.code) return err(400, 'invalid_request', 'Missing code.');
      if (!form.code.startsWith(MOCK_CODE_PREFIX)) return err(400, 'invalid_grant', 'The authorization code is invalid or expired.');
      let granted = 'audit.read';
      try { granted = atob(form.code.slice(MOCK_CODE_PREFIX.length)) || granted; } catch { /* default */ }
      const out: Record<string, unknown> = { access_token: mockJwt('user@contoso.example', granted, 3600), token_type: 'Bearer', expires_in: 3600, scope: granted };
      if (/\boffline_access\b/.test(granted)) out.refresh_token = 'mock-refresh.' + b64url(granted);
      return json(200, out);
    }
    case 'refresh_token': {
      if (!form.refresh_token?.startsWith('mock-refresh.')) return err(400, 'invalid_grant', 'The refresh token is invalid or expired.');
      let granted = 'audit.read';
      try { granted = atob(form.refresh_token.slice('mock-refresh.'.length).replace(/-/g, '+').replace(/_/g, '/')) || granted; } catch { /* default */ }
      return json(200, { access_token: mockJwt('user@contoso.example', granted, 3600), token_type: 'Bearer', expires_in: 3600, scope: granted, refresh_token: form.refresh_token });
    }
    default:
      return err(400, 'unsupported_grant_type', `Grant type ${grant} is not supported.`);
  }
}
