import { ArrowRight, CircleCheck, CircleExclamationPoint, Copy, Info, KeyRound, LogIn, Plus, RefreshCw, Save, Send, TriangleExclamationPoint, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { decodeJwt } from '../engine/jwt';
import { MOCK_CODE_PREFIX, type HttpResult } from '../engine/mockApi';
import { analyzeTokenResponse, buildAuthorizeUrl, buildTokenRequest, isCredentialFailure, maskRequest, nodeFromTest, type Check, type CredStyle, type Grant, type OAuthForm, type TestFlow, type TokenAnalysis, type TokenInput, type TokenRequest } from '../engine/oauth';
import { kvs, str } from '../engine/resolve';
import type { KV } from '../model/types';
import { nodeDef } from '../registry/ccf';
import { useStore } from '../store/project';
import { ChecksSkeleton } from './Skeleton';
import { execute, isMockHost, type Mode, useProxyInfo } from './transport';

const CALLBACK_PATH = '/oauth/callback';
const CHANNEL = 'ccf-oauth';

type StyleChoice = 'auto' | CredStyle;
interface Secrets { clientId: string; clientSecret: string; username: string; password: string }
interface Attempt { style: CredStyle; status: number; request: TokenRequest }
interface Run { grant: Grant; attempts: Attempt[]; usedStyle: CredStyle; result: HttpResult; analysis: TokenAnalysis }

const FLOWS: { id: TestFlow; label: string; note: string }[] = [
  { id: 'client_credentials', label: 'Client credentials', note: 'App-only access with a client ID and secret. Maps to CCF OAuth2 client_credentials.' },
  { id: 'authorization_code', label: 'Authorization code', note: 'A user signs in and consents; CCF keeps polling with the refresh token. Maps to CCF OAuth2 authorization_code.' },
  { id: 'jwt', label: 'Username / password (JWT)', note: 'A custom token endpoint that returns a token for a username and password. Maps to CCF JwtToken.' },
];

const DEMO: OAuthForm = {
  flow: 'client_credentials',
  tokenEndpoint: 'https://auth.contoso.example/oauth2/token',
  authorizationEndpoint: 'https://auth.contoso.example/oauth2/authorize',
  scope: 'audit.read',
  tokenHeaders: [],
  tokenQuery: [],
  authorizeQuery: [{ key: 'prompt', value: 'consent' }],
  userNameKey: 'username',
  passwordKey: 'password',
  isJsonRequest: true,
  jwtMethod: 'POST',
  tokenPath: '$.access_token',
  style: 'body',
};

const randomState = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
const callbackUrl = () => `${window.location.origin}${CALLBACK_PATH}`;

function KvRows({ rows, onChange, keyPh = 'Name', valPh = 'Value' }: { rows: KV[]; onChange: (r: KV[]) => void; keyPh?: string; valPh?: string }) {
  return (
    <div className="space-y-1">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-1">
          <input className="input mono" placeholder={keyPh} value={r.key} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} spellCheck={false} />
          <input className="input mono" placeholder={valPh} value={r.value} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} spellCheck={false} />
          <button className="btn btn-sm shrink-0" aria-label="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))}><X size={12} /></button>
        </div>
      ))}
      <button className="btn btn-sm" onClick={() => onChange([...rows, { key: '', value: '' }])}><Plus size={12} /> Add</button>
    </div>
  );
}

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) => (
  <label className="block">
    <span className="label mb-1 block">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-[11.5px] leading-[1.45] text-faint">{hint}</span>}
  </label>
);

const ICON: Record<Check['level'], React.ReactNode> = {
  pass: <CircleCheck size={14} className="text-accent" />,
  warn: <TriangleExclamationPoint size={14} className="text-warn" />,
  fail: <CircleExclamationPoint size={14} className="text-danger-text" />,
  info: <Info size={14} className="text-info" />,
};

export function OAuthTester() {
  const st = useStore.getState;
  const project = useStore((s) => s.project);
  const mode = useStore((s) => s.netMode);
  const proxyToken = useStore((s) => s.proxyToken);
  const proxy = useProxyInfo();
  const proxyOk = proxy ? proxy.ok : null;

  const [form, setForm] = useState<OAuthForm>(DEMO);
  const [styleChoice, setStyleChoice] = useState<StyleChoice>('auto');
  const [secrets, setSecrets] = useState<Secrets>({ clientId: '', clientSecret: '', username: '', password: '' });
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const stateRef = useRef<string | null>(null);
  const popupRef = useRef<Window | null>(null);

  const up = (patch: Partial<OAuthForm>) => setForm((f) => ({ ...f, ...patch }));
  const setMode = (m: Mode) => st().setNet({ netMode: m });
  const last = runs[runs.length - 1];
  const authNode = project.nodes.find((n) => n.data.kind.startsWith('auth.'));
  const flowMeta = FLOWS.find((f) => f.id === form.flow)!;
  const secretValues = [secrets.clientSecret, secrets.password];

  // Prefill from the workflow's auth node (settings only; secrets are never stored there).
  const loadFromWorkflow = () => {
    if (!authNode) return;
    const c = authNode.data.config;
    const k = authNode.data.kind;
    const flow: TestFlow | null = k === 'auth.oauth2_cc' ? 'client_credentials' : k === 'auth.oauth2_code' || k === 'auth.oauth2_refresh' ? 'authorization_code' : k === 'auth.jwt' ? 'jwt' : null;
    if (!flow) { setNotice(`${nodeDef(k).label} has no token endpoint to test.`); return; }
    setForm({
      ...form,
      flow,
      tokenEndpoint: str(c.tokenEndpoint),
      authorizationEndpoint: str(c.authorizationEndpoint),
      scope: str(c.scope),
      tokenHeaders: kvs(flow === 'jwt' ? c.headers : c.tokenEndpointHeaders),
      tokenQuery: kvs(c.tokenEndpointQueryParameters),
      authorizeQuery: kvs(c.authorizationEndpointQueryParameters),
      userNameKey: str(c.userNameKey) || 'username',
      passwordKey: str(c.passwordKey) || 'password',
      isJsonRequest: c.isJsonRequest === true,
      jwtMethod: str(c.tokenEndpointHttpMethod) === 'Get' ? 'GET' : 'POST',
      tokenPath: str(c.jwtTokenJsonPath) || '$.access_token',
    });
    if (flow === 'jwt') setStyleChoice(c.isCredentialsInHeaders ? 'basic' : 'body');
    setNotice(`Loaded settings from ${nodeDef(k).label}. Enter the credentials to test.`);
  };

  /** One token request; in auto mode retry with the other credential placement on a credential failure. */
  const runGrant = async (grant: Grant, extra: Partial<TokenInput> = {}): Promise<Run | null> => {
    setBusy(true); setErr(null); setNotice(null);
    try {
      if (!form.tokenEndpoint) throw new Error('Enter the token endpoint.');
      const base: Omit<TokenInput, 'style'> = {
        grant, tokenEndpoint: form.tokenEndpoint, clientId: secrets.clientId, clientSecret: secrets.clientSecret, scope: form.scope,
        username: secrets.username, password: secrets.password, userNameKey: form.userNameKey, passwordKey: form.passwordKey,
        isJsonRequest: form.isJsonRequest, jwtMethod: form.jwtMethod, headers: form.tokenHeaders, query: form.flow === 'jwt' ? [] : form.tokenQuery, ...extra,
      };
      const order: CredStyle[] = styleChoice === 'auto' ? ['body', 'basic'] : [styleChoice];
      const attempts: Attempt[] = [];
      let result: HttpResult | null = null;
      let usedStyle: CredStyle = order[0];
      for (const style of order) {
        const req = buildTokenRequest({ ...base, style });
        const out = await execute(mode, req.method, req.url, req.headers, req.body, proxyToken);
        attempts.push({ style, status: out.status, request: maskRequest(req, secretValues) });
        result = out; usedStyle = style;
        if (!(styleChoice === 'auto' && isCredentialFailure(out.status, out.body))) break;
      }
      const analysis = analyzeTokenResponse(grant, result!.status, result!.body, result!.headers, {
        requestedScope: grant === 'jwt' ? undefined : form.scope, tokenPath: grant === 'jwt' ? form.tokenPath : undefined, tokenEndpoint: form.tokenEndpoint,
      });
      if (attempts.length > 1 && analysis.ok) {
        analysis.checks.unshift({ id: 'style', level: 'warn', title: 'Accepted only with the secret in a Basic header', detail: 'Sending it in the body failed. For client credentials, "Save to workflow" uses JwtToken with credentials in headers, the documented CCF option for this.' });
      } else if (analysis.ok) {
        analysis.checks.unshift({ id: 'style', level: 'pass', title: usedStyle === 'body' ? 'Credentials accepted in the request body' : 'Credentials accepted in a Basic header' });
      }
      const run: Run = { grant, attempts, usedStyle, result: result!, analysis };
      setRuns((r) => [...r.slice(-4), run]);
      up({ style: usedStyle });
      st().addLog(analysis.ok ? 'info' : 'warn', `OAuth tester: ${grant} ${analysis.ok ? 'passed' : 'failed'} (HTTP ${result!.status})`);
      return run;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    } finally { setBusy(false); }
  };

  // Authorization code: receive the code from the popup (postMessage, or BroadcastChannel when the provider cut window.opener).
  useEffect(() => {
    const handle = (d: unknown) => {
      const m = d as { type?: string; code?: string; state?: string; error?: string; error_description?: string };
      if (m?.type !== 'ccf-oauth-callback' || !stateRef.current) return;
      if (m.state !== stateRef.current) { setErr('Sign-in returned an unexpected state value; ignored.'); return; }
      stateRef.current = null; setPending(null);
      if (m.error) { setErr(`Sign-in failed: ${m.error}${m.error_description ? ` (${m.error_description})` : ''}`); return; }
      if (m.code) void runGrant('authorization_code', { code: m.code, redirectUri: callbackUrl() });
    };
    const onMsg = (e: MessageEvent) => { if (e.origin === window.location.origin) handle(e.data); };
    window.addEventListener('message', onMsg);
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    if (bc) bc.onmessage = (e) => handle(e.data);
    return () => { window.removeEventListener('message', onMsg); bc?.close(); };
  });

  const signIn = async () => {
    setErr(null); setNotice(null);
    if (!form.authorizationEndpoint) { setErr('Enter the authorization endpoint.'); return; }
    if (mode === 'mock' || isMockHost(form.authorizationEndpoint)) {
      // Simulated consent screen for the demo provider.
      setNotice('Simulated sign-in on the demo provider (no popup).');
      await runGrant('authorization_code', { code: MOCK_CODE_PREFIX + btoa(form.scope || 'audit.read'), redirectUri: callbackUrl() });
      return;
    }
    const state = randomState();
    stateRef.current = state;
    const url = buildAuthorizeUrl({ authorizationEndpoint: form.authorizationEndpoint, clientId: secrets.clientId, redirectUri: callbackUrl(), scope: form.scope, state, query: form.authorizeQuery });
    const w = window.open(url, 'ccf-oauth', 'popup,width=520,height=700');
    if (!w) { stateRef.current = null; setErr('The browser blocked the sign-in popup. Allow popups for this site and try again.'); return; }
    popupRef.current = w;
    setPending('Waiting for sign-in in the popup window…');
  };

  const refresh = () => { const rt = runs.slice().reverse().find((r) => r.analysis.refreshToken)?.analysis.refreshToken; if (rt) void runGrant('refresh_token', { refreshToken: rt }); };
  const latestToken = last?.analysis.accessToken;
  const latestRefresh = runs.slice().reverse().find((r) => r.analysis.refreshToken)?.analysis.refreshToken;

  const useInPlayground = () => { if (!latestToken) return; st().setNet({ handoffToken: latestToken }); st().setView('playground'); };
  const saveToWorkflow = () => {
    const m = nodeFromTest(form);
    st().setAuthNode(m.kind, m.config);
    setNotice(`Saved as ${nodeDef(m.kind).label}. Only parameter names were stored (clientId, clientSecret…); the values you typed stay in this tab.${m.note ? ' ' + m.note : ''}`);
  };

  const claims = useMemo(() => { try { return latestToken && latestToken.split('.').length === 3 ? decodeJwt(latestToken) : null; } catch { return null; } }, [latestToken]);
  const copy = (t: string) => void navigator.clipboard?.writeText(t);

  return (
    <div className="flex h-full min-h-0">
      {/* Left: configuration */}
      <div className="flex w-[460px] shrink-0 flex-col border-r border-line bg-surface">
        <div className="border-b border-line p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="label">Grant type</span>
            <button className="btn btn-sm" disabled={!authNode} onClick={loadFromWorkflow} title={authNode ? 'Copy the token settings from the workflow auth node' : 'The workflow has no auth node'}><RefreshCw size={12} /> Load from workflow</button>
          </div>
          <div className="flex flex-wrap gap-1">
            {FLOWS.map((f) => (
              <button key={f.id} className="tab !text-[12px]" aria-selected={form.flow === f.id} onClick={() => { up({ flow: f.id, scope: f.id === 'authorization_code' && !/offline_access/.test(form.scope) ? `${form.scope} offline_access`.trim() : form.scope }); setRuns([]); }}>{f.label}</button>
            ))}
          </div>
          <p className="mt-2 text-[11.5px] leading-[1.5] text-faint">{flowMeta.note} Password grant, device code, PKCE-only and certificate logins are not testable here because CCF cannot use them.</p>
        </div>

        <div className="border-b border-line p-3">
          <div className="label mb-2">Execution mode</div>
          <div className="flex gap-1">
            {([['mock', 'Mock (demo provider)'], ['proxy', 'Proxy'], ['direct', 'Direct']] as const).map(([m, label]) => (
              <button key={m} className="tab !text-[12px]" aria-selected={mode === m} onClick={() => setMode(m)} disabled={m === 'proxy' && proxyOk === false}>{label}</button>
            ))}
          </div>
          {mode === 'proxy' && proxy?.requiresToken && (
            <input className="input mono mt-2" type="password" autoComplete="off" placeholder="Proxy access token" value={proxyToken} onChange={(e) => st().setNet({ proxyToken: e.target.value })} />
          )}
          <p className="mt-2 text-[11.5px] leading-[1.5] text-faint">
            {mode === 'mock' && 'Uses a simulated provider at auth.contoso.example. Any client ID and secret work.'}
            {mode === 'proxy' && 'Token requests go through this site\'s proxy, which most token endpoints need (they block browser calls).'}
            {mode === 'direct' && 'Calls the token endpoint from your browser. Most providers block this with CORS; use Proxy if it fails.'}
          </p>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {form.flow === 'authorization_code' && (
            <Field label="Authorization endpoint">
              <input className="input mono" value={form.authorizationEndpoint} onChange={(e) => up({ authorizationEndpoint: e.target.value })} placeholder="https://login.contoso.example/oauth2/authorize" spellCheck={false} />
            </Field>
          )}
          <Field label="Token endpoint">
            <input className="input mono" value={form.tokenEndpoint} onChange={(e) => up({ tokenEndpoint: e.target.value })} placeholder="https://login.contoso.example/oauth2/token" spellCheck={false} />
          </Field>
          {form.flow !== 'jwt' && (
            <Field label="Scope" hint={form.flow === 'authorization_code' ? 'Space-separated. Include offline_access (or the provider\'s equivalent) so a refresh token is issued.' : 'Space-separated. Optional for client credentials.'}>
              <input className="input mono" value={form.scope} onChange={(e) => up({ scope: e.target.value })} spellCheck={false} />
            </Field>
          )}

          <div className="rounded-lg border border-line p-2.5">
            <div className="mb-2 flex items-center gap-1.5"><KeyRound size={13} className="text-muted" /><span className="label">Credentials (this tab only)</span></div>
            <div className="space-y-1.5">
              {form.flow === 'jwt' ? (
                <>
                  <input className="input mono" placeholder="Username" autoComplete="off" value={secrets.username} onChange={(e) => setSecrets({ ...secrets, username: e.target.value })} />
                  <input className="input mono" type="password" placeholder="Password" autoComplete="off" value={secrets.password} onChange={(e) => setSecrets({ ...secrets, password: e.target.value })} />
                </>
              ) : (
                <>
                  <input className="input mono" placeholder="Client ID" autoComplete="off" value={secrets.clientId} onChange={(e) => setSecrets({ ...secrets, clientId: e.target.value })} />
                  <input className="input mono" type="password" placeholder="Client secret" autoComplete="off" value={secrets.clientSecret} onChange={(e) => setSecrets({ ...secrets, clientSecret: e.target.value })} />
                </>
              )}
            </div>
            <p className="mt-2 text-[11.5px] text-faint">Never saved, exported or written to the workflow.</p>
          </div>

          <Field label="Send credentials" hint="Auto tries the request body first, then a Basic header, and reports which one the provider accepts.">
            <select className="input" value={styleChoice} onChange={(e) => setStyleChoice(e.target.value as StyleChoice)}>
              <option value="auto">Auto (try both)</option>
              <option value="body">In the request body</option>
              <option value="basic">Basic authorization header</option>
            </select>
          </Field>

          {form.flow === 'jwt' && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Username key"><input className="input mono" value={form.userNameKey} onChange={(e) => up({ userNameKey: e.target.value })} /></Field>
              <Field label="Password key"><input className="input mono" value={form.passwordKey} onChange={(e) => up({ passwordKey: e.target.value })} /></Field>
              <Field label="Method">
                <select className="input" value={form.jwtMethod} onChange={(e) => up({ jwtMethod: e.target.value as 'GET' | 'POST' })}><option>POST</option><option>GET</option></select>
              </Field>
              <Field label="Body format">
                <select className="input" value={form.isJsonRequest ? 'json' : 'form'} onChange={(e) => up({ isJsonRequest: e.target.value === 'json' })}><option value="json">JSON</option><option value="form">Form-encoded</option></select>
              </Field>
              <div className="col-span-2"><Field label="Token JSON path"><input className="input mono" value={form.tokenPath} onChange={(e) => up({ tokenPath: e.target.value })} /></Field></div>
            </div>
          )}

          <Field label={form.flow === 'jwt' ? 'Token request headers' : 'Token endpoint headers'}><KvRows rows={form.tokenHeaders} onChange={(r) => up({ tokenHeaders: r })} /></Field>
          {form.flow !== 'jwt' && <Field label="Token endpoint query parameters"><KvRows rows={form.tokenQuery} onChange={(r) => up({ tokenQuery: r })} /></Field>}

          {form.flow === 'authorization_code' && (
            <>
              <Field label="Authorization query parameters"><KvRows rows={form.authorizeQuery} onChange={(r) => up({ authorizeQuery: r })} /></Field>
              <div className="rounded-lg border border-warn/30 p-2.5 text-[11.5px] leading-[1.5] text-muted">
                <div className="mb-1 font-medium text-text">One-time setup at the provider</div>
                Add this redirect URI to the app registration for testing. Sentinel itself uses its own fixed portal URI, which the export sets for you.
                <div className="mt-1.5 flex items-center gap-1">
                  <code className="mono min-w-0 flex-1 truncate rounded bg-surface-2 px-1.5 py-1 text-[11px] text-text">{callbackUrl()}</code>
                  <button className="btn btn-sm shrink-0" onClick={() => copy(callbackUrl())}><Copy size={12} /> Copy</button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="border-t border-line p-3">
          {form.flow === 'authorization_code' ? (
            <button className="btn btn-solid w-full justify-center" disabled={busy || !!pending} onClick={signIn}><LogIn size={14} /> Sign in and get token</button>
          ) : (
            <button className="btn btn-solid w-full justify-center" disabled={busy} onClick={() => runGrant(form.flow === 'jwt' ? 'jwt' : 'client_credentials')}><Send size={14} /> {busy ? 'Requesting…' : 'Request token'}</button>
          )}
        </div>
      </div>

      {/* Right: results */}
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        {err && <div className="border-b border-danger/30 bg-danger/5 px-4 py-2 text-[12.5px] text-danger-text">{err}</div>}
        {notice && <div className="border-b border-line bg-surface-2 px-4 py-2 text-[12.5px] text-muted">{notice}</div>}
        {pending && (
          <div className="flex items-center gap-3 border-b border-line px-4 py-2 text-[12.5px] text-muted">
            <span className="flex-1">{pending}</span>
            <button className="btn btn-sm" onClick={() => { stateRef.current = null; setPending(null); popupRef.current?.close(); }}>Cancel</button>
          </div>
        )}

        {busy ? (
          <ChecksSkeleton label="Requesting a token" />
        ) : !last ? (
          <div className="m-auto max-w-[440px] p-8 text-center text-[13px] text-muted">
            <div className="mb-1 text-[15px] font-medium text-text">Test the login before building the connector</div>
            Fill in the provider details on the left and request a token. The result is checked against what Microsoft Sentinel's codeless connectors need, and a working setup can be saved to the workflow.
          </div>
        ) : (
          <div className="space-y-4 p-4">
            <section>
              <div className="mb-2 flex items-center gap-2">
                <span className={`tag ${last.analysis.ok ? 'on' : 'danger'}`}>{last.analysis.ok ? 'PASS' : 'FAIL'}</span>
                <span className="text-[13px] text-text">{last.grant.replace('_', ' ')} · HTTP {last.result.status} · {last.result.durationMs} ms</span>
              </div>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {last.analysis.checks.map((c) => (
                  <li key={c.id} className="flex gap-2.5 px-3 py-2">
                    <span className="mt-[2px] shrink-0">{ICON[c.level]}</span>
                    <div className="min-w-0">
                      <div className="text-[12.5px] text-text">{c.title}</div>
                      {c.detail && <div className="text-[11.5px] leading-[1.45] text-muted">{c.detail}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            {last.analysis.ok && (
              <section className="flex flex-wrap gap-2">
                <button className="btn btn-sm btn-solid" onClick={saveToWorkflow}><Save size={12} /> Save to workflow</button>
                <button className="btn btn-sm" onClick={useInPlayground} disabled={!latestToken}><ArrowRight size={12} /> Use token in Playground</button>
                {latestRefresh && <button className="btn btn-sm" disabled={busy} onClick={refresh}><RefreshCw size={12} /> Test refresh</button>}
              </section>
            )}

            {claims && (
              <section>
                <div className="label mb-2">Token claims</div>
                <div className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-1 rounded-lg border border-line p-3 font-mono text-[11.5px]">
                  {claims.claims.map((c) => (
                    <div key={c.name} className="contents"><span className="text-faint">{c.name}</span><span className="truncate text-text" title={c.note}>{String(c.value)}{c.note ? <span className="text-faint">  {c.note}</span> : null}</span></div>
                  ))}
                </div>
              </section>
            )}

            <section>
              <div className="label mb-2">Request{last.attempts.length > 1 ? 's' : ''} sent (secrets masked)</div>
              {last.attempts.map((a, i) => (
                <pre key={i} className="mb-2 overflow-x-auto rounded-lg border border-line bg-[#060707] p-3 font-mono text-[11.5px] leading-[1.6] text-[#c9cdc9]">
{`${a.request.method} ${a.request.url}
${Object.entries(a.request.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}${a.request.body ? `\n\n${a.request.body}` : ''}

→ HTTP ${a.status} (${a.style === 'body' ? 'credentials in body' : 'Basic header'})`}
                </pre>
              ))}
            </section>

            <section>
              <div className="label mb-2">Response (tokens masked)</div>
              <pre className="max-h-[260px] overflow-auto rounded-lg border border-line bg-[#060707] p-3 font-mono text-[11.5px] leading-[1.6] text-[#c9cdc9]">
                {maskTokens(last.result.body)}
              </pre>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

/** Show token shape without the full value. */
function maskTokens(body: string): string {
  try {
    const o = JSON.parse(body);
    const walk = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /token|secret|password/i.test(k) && typeof x === 'string' && x.length > 12 ? `${x.slice(0, 8)}…(${x.length} chars)` : walk(x)]));
      return v;
    };
    return JSON.stringify(walk(o), null, 2);
  } catch { return body.slice(0, 4000); }
}
