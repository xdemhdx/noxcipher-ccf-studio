import { ArrowRight, KeyRound, RefreshCw, Send, ShieldCheck, Table2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { evaluateJsonPath, findEventArrays, selectEvents } from '../engine/jsonpath';
import { decodeJwt } from '../engine/jwt';
import { mockRequest, type HttpResult } from '../engine/mockApi';
import { inferSchema } from '../engine/schemaInfer';
import { kvs, list, num, str } from '../engine/resolve';
import type { GraphNode, KV, UiParam } from '../model/types';
import { useDerived } from '../store/derived';
import { useStore } from '../store/project';
import { CodeEditor } from './CodeEditor';

type Mode = 'mock' | 'proxy' | 'direct';
interface Req { method: 'GET' | 'POST'; url: string; headers: KV[]; query: KV[]; body: string }
interface Creds { apiKey: string; username: string; password: string; clientId: string; clientSecret: string; bearer: string }
const emptyCreds: Creds = { apiKey: '', username: '', password: '', clientId: '', clientSecret: '', bearer: '' };

// ---------------------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------------------

/** Mock mode only simulates the demo hosts; anything else must go over the network. */
export const isMockHost = (url: string) => { try { return /(^|\.)contoso\.example$/i.test(new URL(url).hostname); } catch { return false; } };

class NotMockedError extends Error {}

async function execute(mode: Mode, method: string, url: string, headers: Record<string, string>, body?: string, proxyToken = ''): Promise<HttpResult> {
  if (mode === 'mock') {
    if (!isMockHost(url)) {
      let host = url;
      try { host = new URL(url).hostname; } catch { /* keep raw */ }
      throw new NotMockedError(`Mock mode only simulates the demo APIs on *.contoso.example and never contacts ${host}. Switch to Direct or Proxy to call the real API.`);
    }
    await new Promise((r) => setTimeout(r, 120));
    return mockRequest(method, url, headers);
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

const fmtTime = (d: Date, format: string) => {
  if (format === 'UnixTimestamp') return String(Math.floor(d.getTime() / 1000));
  if (format === 'UnixTimestampInMills') return String(d.getTime());
  return d.toISOString();
};

function buildFromWorkflow(nodes: GraphNode[], active: Set<string>, testParams: Record<string, string>): Req {
  const pick = (k: string) => nodes.find((n) => active.has(n.id) && n.data.kind === k);
  const all = (k: string) => nodes.filter((n) => active.has(n.id) && n.data.kind === k);
  const sub = (s: string) => s.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, p) => testParams[p] || `{{${p}}}`);
  const tw = pick('api.timewindow')?.data.config;
  const poll = pick('api.polling')?.data.config;
  const end = new Date();
  const start = new Date(end.getTime() - (num(poll?.queryWindowInMin) ?? 5) * 60000);
  const fmt = str(tw?.queryTimeFormat);
  const vars = (s: string) => s.replace(/\{_QueryWindowStartTime\}/g, fmtTime(start, fmt)).replace(/\{_QueryWindowEndTime\}/g, fmtTime(end, fmt));
  const query: KV[] = all('api.query').flatMap((n) => kvs(n.data.config.queryParameters)).map((q) => ({ key: q.key, value: vars(sub(q.value)) }));
  if (tw) {
    if (tw.mode === 'interval') query.push({ key: str(tw.queryTimeIntervalAttributeName), value: `${str(tw.queryTimeIntervalPrepend)}${fmtTime(start, fmt)}${str(tw.queryTimeIntervalDelimiter)}${fmtTime(end, fmt)}` });
    else {
      if (str(tw.startTimeAttributeName)) query.push({ key: str(tw.startTimeAttributeName), value: fmtTime(start, fmt) });
      if (tw.mode === 'startEnd' && str(tw.endTimeAttributeName)) query.push({ key: str(tw.endTimeAttributeName), value: fmtTime(end, fmt) });
    }
  }
  const paging = nodes.find((n) => active.has(n.id) && n.data.kind.startsWith('paging.'));
  if (paging) {
    const c = paging.data.config;
    if (num(c.pageSize) && str(c.pageSizeParameterName)) query.push({ key: str(c.pageSizeParameterName), value: String(num(c.pageSize)) });
    if (paging.data.kind === 'paging.page') query.push({ key: str(c.pageNumberParaName), value: c.zeroBasedIndexing ? '0' : '1' });
    if (paging.data.kind === 'paging.offset') query.push({ key: str(c.offsetParaName), value: '0' });
  }
  const method = (str(pick('api.method')?.data.config.httpMethod, 'GET') || 'GET') as 'GET' | 'POST';
  const body = pick('api.body') ? vars(sub(str(pick('api.body')!.data.config.queryParametersTemplate))) : '';
  return {
    method,
    url: sub(str(pick('api.endpoint')?.data.config.apiEndpoint)),
    headers: all('api.headers').flatMap((n) => kvs(n.data.config.headers)).map((h) => ({ key: h.key, value: sub(h.value) })),
    query: query.filter((q) => q.key),
    body,
  };
}

const fullUrl = (r: Req) => {
  try {
    const u = new URL(r.url);
    for (const q of r.query) if (q.key) u.searchParams.set(q.key, q.value);
    return u.toString();
  } catch { return r.url; }
};

// ---------------------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------------------

export function Playground() {
  const project = useStore((s) => s.project);
  const { gen } = useDerived();
  const st = useStore.getState;
  const active = gen?.resolved.active ?? new Set<string>();
  const auth = gen?.resolved.auth;
  const paging = gen?.resolved.paging;
  const dynamicParams: UiParam[] = (gen?.resolved.dynamic ?? []).flatMap((d) => (Array.isArray(d.data.config.params) ? (d.data.config.params as UiParam[]) : []));

  const [mode, setMode] = useState<Mode>('mock');
  const [proxyInfo, setProxyInfo] = useState<{ ok: boolean; requiresToken: boolean; configured: boolean } | null>(null);
  const proxyOk = proxyInfo ? proxyInfo.ok : null;
  const [proxyToken, setProxyToken] = useState('');
  const [testParams, setTestParams] = useState<Record<string, string>>({});
  const [creds, setCreds] = useState<Creds>(emptyCreds);
  const [req, setReq] = useState<Req>(() => buildFromWorkflow(project.nodes, active, {}));
  const [res, setRes] = useState<HttpResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'body' | 'headers' | 'events' | 'paging' | 'jwt'>('body');
  const [pages, setPages] = useState<{ url: string; status: number; events: number }[]>([]);
  const [allEvents, setAllEvents] = useState<unknown[]>([]);
  const [jwtInput, setJwtInput] = useState('');

  // Static hosts (Cloudflare Pages) answer /api/health with index.html, so require the JSON reply.
  useEffect(() => {
    fetch('/api/health', { headers: { accept: 'application/json' } })
      .then(async (r) => {
        if (!(r.headers.get('content-type') ?? '').includes('application/json')) return setProxyInfo({ ok: false, requiresToken: false, configured: false });
        const d = await r.json();
        setProxyInfo({ ok: d?.ok === true, requiresToken: d?.requiresToken === true, configured: d?.configured !== false });
      })
      .catch(() => setProxyInfo({ ok: false, requiresToken: false, configured: false }));
  }, []);
  const realMode: Mode = proxyOk ? 'proxy' : 'direct';

  const json = useMemo(() => { if (!res) return undefined; try { return JSON.parse(res.body); } catch { return undefined; } }, [res]);
  const eventsPaths = list(gen?.resolved.events?.data.config.eventsJsonPaths);
  const eventsPath = eventsPaths[0] ?? '$';
  const events = useMemo(() => (json === undefined ? [] : selectEvents(json, eventsPath)), [json, eventsPath]);

  const authHeaders = (): Record<string, string> => {
    const h: Record<string, string> = {};
    if (!auth) return h;
    const c = auth.data.config;
    switch (auth.data.kind) {
      case 'auth.apikey':
        if (creds.apiKey) h[str(c.apiKeyName) || 'Authorization'] = `${typeof c.apiKeyIdentifier === 'string' ? c.apiKeyIdentifier : 'token'} ${creds.apiKey}`.trim();
        break;
      case 'auth.basic':
        if (creds.username || creds.password) h.Authorization = 'Basic ' + btoa(`${creds.username}:${creds.password}`);
        break;
      default:
        if (creds.bearer) h.Authorization = `Bearer ${creds.bearer}`;
    }
    return h;
  };

  const send = async (r: Req = req, append = false) => {
    setBusy(true); setErr(null);
    const url = fullUrl(r);
    try {
      const headers = { ...Object.fromEntries(r.headers.filter((h) => h.key).map((h) => [h.key, h.value])), ...authHeaders() };
      if (r.method === 'POST' && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
      const out = await execute(mode, r.method, url, headers, r.body, proxyToken);
      setRes(out);
      let parsed: unknown;
      try { parsed = JSON.parse(out.body); } catch { parsed = undefined; }
      const evs = parsed === undefined ? [] : selectEvents(parsed, eventsPath);
      setPages((p) => (append ? [...p, { url, status: out.status, events: evs.length }] : [{ url, status: out.status, events: evs.length }]));
      setAllEvents((a) => (append ? [...a, ...evs] : evs));
      st().addLog(out.status < 400 ? 'info' : 'warn', `Playground ${mode}: ${r.method} ${url.split('?')[0]} -> ${out.status} (${out.durationMs} ms)`);
    } catch (e) {
      const msg = (e as Error).message;
      setErr(mode === 'direct' ? `${msg}. The browser blocked the request, usually because the API does not allow CORS. Use Proxy mode where available.` : msg);
      st().addLog('error', `Playground ${mode}: ${msg}`);
    } finally { setBusy(false); }
  };

  const fetchToken = async () => {
    if (!auth) return;
    const c = auth.data.config;
    setBusy(true); setErr(null);
    try {
      let out: HttpResult;
      if (auth.data.kind === 'auth.jwt') {
        const body = c.isJsonRequest ? JSON.stringify({ [str(c.userNameKey, 'username') || 'username']: creds.username, [str(c.passwordKey, 'password') || 'password']: creds.password }) : new URLSearchParams({ [str(c.userNameKey, 'username') || 'username']: creds.username, [str(c.passwordKey, 'password') || 'password']: creds.password }).toString();
        const headers: Record<string, string> = { 'Content-Type': c.isJsonRequest ? 'application/json' : 'application/x-www-form-urlencoded', ...Object.fromEntries(kvs(c.headers).map((h) => [h.key, h.value])) };
        if (c.isCredentialsInHeaders) headers.Authorization = 'Basic ' + btoa(`${creds.username}:${creds.password}`);
        out = await execute(mode, str(c.tokenEndpointHttpMethod) === 'Get' ? 'GET' : 'POST', str(c.tokenEndpoint), headers, c.isCredentialsInHeaders ? undefined : body, proxyToken);
      } else {
        const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: creds.clientId, client_secret: creds.clientSecret });
        if (str(c.scope)) form.set('scope', str(c.scope));
        const u = new URL(str(c.tokenEndpoint));
        for (const q of kvs(c.tokenEndpointQueryParameters)) u.searchParams.set(q.key, q.value);
        out = await execute(mode, 'POST', u.toString(), { 'Content-Type': 'application/x-www-form-urlencoded', ...Object.fromEntries(kvs(c.tokenEndpointHeaders).map((h) => [h.key, h.value])) }, form.toString(), proxyToken);
      }
      const data = JSON.parse(out.body);
      const path = auth.data.kind === 'auth.jwt' ? str(c.jwtTokenJsonPath) || '$.access_token' : '$.access_token';
      const token = evaluateJsonPath(data, path)[0];
      if (typeof token !== 'string') throw new Error(`No token at ${path} (HTTP ${out.status})`);
      setCreds((x) => ({ ...x, bearer: token }));
      setJwtInput(token);
      st().addLog('info', `Playground: obtained access token (HTTP ${out.status})`);
    } catch (e) {
      setErr(`Token request failed: ${(e as Error).message}`);
    } finally { setBusy(false); }
  };

  const nextRequest = (): Req | null => {
    if (!paging || !res) return null;
    const c = paging.data.config;
    const hasNext = str(c.hasNextFlagJsonPath);
    if (hasNext && json !== undefined && evaluateJsonPath(json, hasNext)[0] === false) return null;
    const q = [...req.query];
    const setQ = (k: string, v: string) => { const i = q.findIndex((x) => x.key === k); if (i >= 0) q[i] = { key: k, value: v }; else q.push({ key: k, value: v }); };
    switch (paging.data.kind) {
      case 'paging.token':
      case 'paging.cursor': {
        const tok = str(c.nextPageTokenJsonPath) ? evaluateJsonPath(json, str(c.nextPageTokenJsonPath))[0] : res.headers[str(c.nextPageTokenResponseHeader).toLowerCase()];
        if (tok === undefined || tok === null || tok === '') return null;
        if (str(c.nextPageRequestHeader)) return { ...req, headers: [...req.headers.filter((h) => h.key !== str(c.nextPageRequestHeader)), { key: str(c.nextPageRequestHeader), value: String(tok) }] };
        setQ(str(c.nextPageParaName), String(tok));
        return { ...req, query: q };
      }
      case 'paging.nextUrl': {
        const next = evaluateJsonPath(json, str(c.nextPageTokenJsonPath))[0];
        return typeof next === 'string' && next ? { ...req, url: next, query: [] } : null;
      }
      case 'paging.link': {
        const link = res.headers.link ?? res.headers.Link;
        const m = link && /<([^>]+)>\s*;\s*rel="?next"?/.exec(link);
        return m ? { ...req, url: m[1], query: [] } : null;
      }
      case 'paging.offset':
        if (!events.length) return null;
        setQ(str(c.offsetParaName), String(allEvents.length));
        return { ...req, query: q };
      case 'paging.page': {
        if (!events.length) return null;
        const k = str(c.pageNumberParaName);
        const cur = Number(q.find((x) => x.key === k)?.value ?? (c.zeroBasedIndexing ? 0 : 1));
        setQ(k, String(cur + 1));
        return { ...req, query: q };
      }
    }
    return null;
  };

  const applyEventsPath = (path: string) => {
    const node = gen?.resolved.events;
    if (node) st().updateConfig(node.id, { eventsJsonPaths: [path] });
    else { const id = st().addNode('data.events', undefined, true); st().updateConfig(id, { eventsJsonPaths: [path] }); }
    st().addLog('info', `eventsJsonPaths set to ${path}`);
  };

  const generateSchema = () => {
    let evs = allEvents.length ? allEvents : events;
    // "$" on a wrapper object ({ data: [...] }) would make the wrapper one event; use the detected event array instead.
    if (eventsPath === '$' && json && typeof json === 'object' && !Array.isArray(json)) {
      const best = findEventArrays(json)[0];
      if (best) {
        applyEventsPath(best.path);
        // With "$" each captured page is a wrapper object; pull the events out of every page.
        const pagesData = allEvents.length ? allEvents : [json];
        evs = pagesData.flatMap((pg) => selectEvents(pg, best.path));
        setAllEvents(evs);
      }
    }
    if (!evs.length) { setErr('No events selected. Check the event JSON path.'); return; }
    const sample = evs.slice(0, 200);
    // Apply straight to the table so generated files update now; the designer is for refining (undo reverts).
    const proj = st().project;
    const existing = str(proj.nodes.find((n) => n.data.kind === 'az.table')?.data.config.tableName);
    st().applySchema(inferSchema(sample, { flattenDepth: 1 }), existing || `${proj.meta.name}_CL`);
    st().setSampleEvents(sample);
    st().addLog('info', `Generated table schema from ${evs.length} sample events`);
    st().setView('schema');
  };

  const kvRows = (rows: KV[], set: (r: KV[]) => void) => (
    <div className="space-y-1">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-1">
          <input className="input mono !h-7" value={r.key} placeholder="key" onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} />
          <input className="input mono !h-7" value={r.value} placeholder="value" onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
          <button className="btn btn-ghost btn-icon !h-7 shrink-0" onClick={() => set(rows.filter((_, j) => j !== i))}><X size={12} /></button>
        </div>
      ))}
      <button className="btn btn-ghost btn-sm !px-1" onClick={() => set([...rows, { key: '', value: '' }])}>+ Add</button>
    </div>
  );

  const authKind = auth?.data.kind;
  const candidates = json !== undefined ? findEventArrays(json).slice(0, 6) : [];
  const jwt = useMemo(() => { if (!jwtInput.trim()) return null; try { return decodeJwt(jwtInput); } catch (e) { return { error: (e as Error).message }; } }, [jwtInput]);
  const next = nextRequest();

  return (
    <div className="flex h-full min-h-0">
      {/* Request side */}
      <div className="flex w-[440px] shrink-0 flex-col border-r border-line bg-surface">
        <div className="border-b border-line p-3">
          <div className="label mb-2">Execution mode</div>
          <div className="flex gap-1">
            {([['mock', 'Mock (in browser)'], ['proxy', 'Proxy'], ['direct', 'Direct']] as const).map(([m, label]) => (
              <button key={m} className="tab !text-[12px]" aria-selected={mode === m} onClick={() => setMode(m)} disabled={m === 'proxy' && proxyOk === false} title={m === 'proxy' && proxyOk === false ? (proxyInfo?.configured === false ? 'Proxy is deployed but not enabled (set CCF_PROXY_TOKEN)' : 'No proxy on this host') : undefined}>{label}</button>
            ))}
          </div>
          <p className="mt-2 text-[11.5px] leading-[1.5] text-faint">
            {mode === 'mock' && 'Synthetic API that runs entirely in the browser. Routes: /v1/audit, /api/v2/events, /alerts, /logs, /oauth2/token.'}
            {mode === 'proxy' && 'Sends the request through this site\'s own proxy (local dev server or the Cloudflare Worker). Credentials go only to that proxy and the target API; nothing is logged or stored.'}
            {mode === 'direct' && 'Calls the API from your browser. Works when the API allows CORS; otherwise the browser blocks the response.'}
            {proxyOk === false && mode !== 'mock' && (proxyInfo?.configured === false ? ' Proxy: deployed but not enabled.' : ' Proxy: not available on this host.')}
          </p>
          {mode === 'proxy' && proxyInfo?.requiresToken && (
            <input className="input mono mt-2" type="password" autoComplete="off" placeholder="Proxy access token" value={proxyToken} onChange={(e) => setProxyToken(e.target.value.trim())} title="Value of CCF_PROXY_TOKEN. Kept in memory only." />
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="border-b border-line p-3">
            <div className="mb-2 flex items-center justify-between"><span className="label">Request</span><button className="btn btn-sm" onClick={() => { const r = buildFromWorkflow(project.nodes, active, testParams); setReq(r); if (mode === 'mock' && r.url && !isMockHost(r.url)) setMode(realMode); }}><RefreshCw size={12} /> Load from workflow</button></div>
            <div className="flex gap-1">
              <select className="input mono !w-[84px]" value={req.method} onChange={(e) => setReq({ ...req, method: e.target.value as Req['method'] })}><option>GET</option><option>POST</option></select>
              <input className="input mono" value={req.url} onChange={(e) => setReq({ ...req, url: e.target.value })} placeholder="https://api.contoso.example/v1/audit" spellCheck={false} />
            </div>
            {mode === 'mock' && req.url && !isMockHost(req.url) && (
              <div className="mt-2 flex items-center gap-2 rounded-lg border border-warn/30 px-2.5 py-1.5 text-[11.5px] text-warn">
                <span className="flex-1">Mock mode does not call this host.</span>
                <button className="btn btn-sm" onClick={() => setMode(realMode)}>Use {realMode === 'proxy' ? 'Proxy' : 'Direct'}</button>
              </div>
            )}
            <div className="label mb-1 mt-3">Query</div>
            {kvRows(req.query, (query) => setReq({ ...req, query }))}
            <div className="label mb-1 mt-3">Headers</div>
            {kvRows(req.headers, (headers) => setReq({ ...req, headers }))}
            {req.method === 'POST' && (<><div className="label mb-1 mt-3">Body</div><textarea className="input mono" rows={5} value={req.body} onChange={(e) => setReq({ ...req, body: e.target.value })} /></>)}
          </div>
          {dynamicParams.length > 0 && (
            <div className="border-b border-line p-3">
              <div className="label mb-2">Test values for connector parameters</div>
              {dynamicParams.map((p) => (
                <div key={p.name} className="mb-1.5 flex items-center gap-2">
                  <span className="w-[110px] truncate font-mono text-[11.5px] text-muted">{`{{${p.name}}}`}</span>
                  <input className="input mono !h-7" type={p.kind === 'password' ? 'password' : 'text'} placeholder={p.placeholder} value={testParams[p.name] ?? ''} onChange={(e) => setTestParams({ ...testParams, [p.name]: e.target.value })} />
                </div>
              ))}
            </div>
          )}
          <div className="border-b border-line p-3">
            <div className="label mb-2 flex items-center gap-1.5"><KeyRound size={12} /> Temporary credentials</div>
            <p className="mb-2 text-[11.5px] text-faint">Optional. Fields follow the workflow's authentication node; leave them empty if the API needs no credentials and no auth header is sent. Kept in memory for this tab only, never saved or exported.</p>
            {!auth && <div className="text-[12px] text-faint">No authentication node in the workflow.</div>}
            {authKind === 'auth.apikey' && <input className="input mono" type="password" autoComplete="off" placeholder="API key" value={creds.apiKey} onChange={(e) => setCreds({ ...creds, apiKey: e.target.value })} />}
            {(authKind === 'auth.basic' || authKind === 'auth.jwt') && (
              <div className="space-y-1.5">
                <input className="input" autoComplete="off" placeholder="Username" value={creds.username} onChange={(e) => setCreds({ ...creds, username: e.target.value })} />
                <input className="input" type="password" autoComplete="off" placeholder="Password" value={creds.password} onChange={(e) => setCreds({ ...creds, password: e.target.value })} />
              </div>
            )}
            {authKind === 'auth.oauth2_cc' && (
              <div className="space-y-1.5">
                <input className="input mono" autoComplete="off" placeholder="Client ID" value={creds.clientId} onChange={(e) => setCreds({ ...creds, clientId: e.target.value })} />
                <input className="input mono" type="password" autoComplete="off" placeholder="Client secret" value={creds.clientSecret} onChange={(e) => setCreds({ ...creds, clientSecret: e.target.value })} />
              </div>
            )}
            {(authKind === 'auth.oauth2_cc' || authKind === 'auth.jwt') && <button className="btn btn-sm mt-2" disabled={busy} onClick={fetchToken}><ShieldCheck size={12} /> Request token</button>}
            {(authKind === 'auth.oauth2_cc' || authKind === 'auth.jwt' || authKind === 'auth.oauth2_code' || authKind === 'auth.oauth2_refresh') && (
              <div className="mt-2">
                <input className="input mono" type="password" autoComplete="off" placeholder={authKind?.startsWith('auth.oauth2_code') || authKind === 'auth.oauth2_refresh' ? 'Paste an access token (authorization code flow runs in Sentinel)' : 'Access token'} value={creds.bearer} onChange={(e) => setCreds({ ...creds, bearer: e.target.value })} />
              </div>
            )}
            {creds !== emptyCreds && <button className="btn btn-ghost btn-sm mt-2 !px-1" onClick={() => setCreds(emptyCreds)}>Clear credentials</button>}
          </div>
        </div>
        <div className="border-t border-line p-3">
          <button className="btn btn-solid w-full justify-center" disabled={busy || !req.url} onClick={() => send()}>{busy ? 'Sending…' : <><Send size={14} /> Send request</>}</button>
        </div>
      </div>

      {/* Response side */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-line px-3 py-2">
          {res ? (
            <>
              <span className={`tag ${res.status < 300 ? 'on' : res.status < 400 ? 'info' : 'danger'}`}>{res.status} {res.statusText}</span>
              <span className="font-mono text-[11.5px] text-faint">{res.durationMs} ms · {(res.body.length / 1024).toFixed(1)} KB</span>
              <span className="truncate font-mono text-[11.5px] text-faint" title={res.url}>{res.url}</span>
            </>
          ) : <span className="text-muted">No response yet. Load the request from the workflow and send it.</span>}
        </div>
        {err && (
          <div className="flex items-center gap-3 border-b border-danger/30 bg-danger/5 px-3 py-2 text-[12.5px] text-danger-text">
            <span className="min-w-0 flex-1">{err}</span>
            {mode === 'mock' && !isMockHost(req.url) && <button className="btn btn-sm shrink-0" onClick={() => { setMode(realMode); setErr(null); }}>Switch to {realMode === 'proxy' ? 'Proxy' : 'Direct'}</button>}
          </div>
        )}
        <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
          {(['body', 'headers', 'events', 'paging', 'jwt'] as const).map((t) => (
            <button key={t} className="tab !text-[12px]" aria-selected={tab === t} onClick={() => setTab(t)}>
              {t === 'body' ? 'Body' : t === 'headers' ? 'Headers' : t === 'events' ? `Events (${events.length})` : t === 'paging' ? `Pagination (${pages.length})` : 'JWT'}
            </button>
          ))}
          <button className="btn btn-sm ml-auto" disabled={!events.length && !allEvents.length} onClick={generateSchema}><Table2 size={12} /> Generate table schema</button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {tab === 'body' && (res ? <CodeEditor value={json !== undefined ? JSON.stringify(json, null, 2) : res.body} language={json !== undefined ? 'json' : 'plaintext'} readOnly /> : null)}
          {tab === 'headers' && res && (
            <table className="w-full font-mono text-[12px]"><tbody>{Object.entries(res.headers).map(([k, v]) => <tr key={k} className="border-b border-line"><td className="w-[240px] px-3 py-1.5 text-muted">{k}</td><td className="break-all px-3 py-1.5">{v}</td></tr>)}</tbody></table>
          )}
          {tab === 'events' && (
            <div className="p-3">
              <div className="label mb-2">Event array candidates</div>
              {!candidates.length && <div className="text-faint">Send a request with a JSON response first.</div>}
              <div className="space-y-1">
                {candidates.map((c) => (
                  <div key={c.path} className="flex items-center gap-3 rounded-lg border border-line px-3 py-1.5">
                    <code className="font-mono text-[12px] text-text">{c.path}</code>
                    <span className="text-[11.5px] text-faint">{c.length} items</span>
                    {eventsPaths.includes(c.path) ? <span className="tag on ml-auto">in use</span> : <button className="btn btn-sm ml-auto" onClick={() => applyEventsPath(c.path)}>Use as eventsJsonPaths</button>}
                  </div>
                ))}
              </div>
              <div className="label mb-2 mt-4">Selected with {eventsPath} ({events.length})</div>
              {events.length > 0 && <pre className="max-h-[320px] overflow-auto rounded-lg border border-line bg-code p-3 font-mono text-[11.5px] text-[#c9cdc9]">{JSON.stringify(events.slice(0, 3), null, 2)}{events.length > 3 ? `\n… ${events.length - 3} more` : ''}</pre>}
            </div>
          )}
          {tab === 'paging' && (
            <div className="p-3">
              {!paging && <div className="text-faint">No pagination node in the workflow.</div>}
              {paging && (
                <>
                  <div className="mb-3 flex items-center gap-2">
                    <span className="tag">{paging.data.kind.replace('paging.', '')}</span>
                    <button className="btn btn-sm" disabled={!next || busy} onClick={() => next && (setReq(next), send(next, true))}><ArrowRight size={12} /> Fetch next page</button>
                    {!next && res && <span className="text-[12px] text-muted">No further page (end of data or flag false).</span>}
                  </div>
                  <table className="w-full font-mono text-[12px]">
                    <thead><tr className="text-left text-faint"><th className="px-2 py-1">#</th><th className="px-2 py-1">Status</th><th className="px-2 py-1">Events</th><th className="px-2 py-1">URL</th></tr></thead>
                    <tbody>{pages.map((p, i) => <tr key={i} className="border-t border-line"><td className="px-2 py-1 text-faint">{i + 1}</td><td className="px-2 py-1">{p.status}</td><td className="px-2 py-1">{p.events}</td><td className="truncate px-2 py-1 text-muted" title={p.url}>{p.url}</td></tr>)}</tbody>
                  </table>
                  <div className="mt-2 text-[12px] text-muted">Total events collected: {allEvents.length}</div>
                </>
              )}
            </div>
          )}
          {tab === 'jwt' && (
            <div className="p-3">
              <p className="mb-2 text-[12px] text-faint">Decoded locally in the browser. The signature is not verified.</p>
              <textarea className="input mono" rows={3} placeholder="eyJ…" value={jwtInput} onChange={(e) => setJwtInput(e.target.value)} spellCheck={false} />
              {jwt && 'error' in jwt && <div className="mt-2 text-[12.5px] text-danger-text">{jwt.error}</div>}
              {jwt && 'claims' in jwt && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <pre className="rounded-lg border border-line bg-code p-3 font-mono text-[11.5px] text-[#c9cdc9]">{JSON.stringify(jwt.header, null, 2)}</pre>
                  <table className="font-mono text-[11.5px]"><tbody>{jwt.claims.map((c) => <tr key={c.name} className="border-b border-line"><td className="px-2 py-1 text-muted">{c.name}</td><td className="break-all px-2 py-1">{c.value}{c.note && <div className="text-faint">{c.note}</div>}</td></tr>)}</tbody></table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
