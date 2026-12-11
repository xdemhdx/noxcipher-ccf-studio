// OAuth 2.0 / JwtToken test helpers for the OAuth tester. Pure functions: no network, no storage.
// Only flows CCF can use are modelled: client_credentials, authorization_code (+ refresh) and JwtToken.

import type { ConfigValue, KV, NodeKind } from '../model/types';
import { OAUTH_REDIRECT_URI } from '../registry/ccf';
import { decodeJwt } from './jwt';
import { evaluateJsonPath } from './jsonpath';

export type TestFlow = 'client_credentials' | 'authorization_code' | 'jwt';
export type Grant = 'client_credentials' | 'authorization_code' | 'refresh_token' | 'jwt';
/** Where the client id/secret (or username/password) travel: RFC 6749 allows both. */
export type CredStyle = 'body' | 'basic';

export interface TokenInput {
  grant: Grant;
  tokenEndpoint: string;
  clientId?: string;
  clientSecret?: string;
  scope?: string;
  code?: string;
  redirectUri?: string;
  refreshToken?: string;
  username?: string;
  password?: string;
  userNameKey?: string;
  passwordKey?: string;
  isJsonRequest?: boolean;
  jwtMethod?: 'GET' | 'POST';
  headers?: KV[];
  query?: KV[];
  style: CredStyle;
}

export interface TokenRequest { method: 'GET' | 'POST'; url: string; headers: Record<string, string>; body?: string }

const basic = (user: string, pass: string) => 'Basic ' + btoa(unescape(encodeURIComponent(`${user}:${pass}`)));
const hasHeader = (h: Record<string, string>, name: string) => Object.keys(h).some((k) => k.toLowerCase() === name.toLowerCase());

/** Build the token request the way CCF describes it (form-encoded OAuth2; JwtToken per its flags). */
export function buildTokenRequest(i: TokenInput): TokenRequest {
  const u = new URL(i.tokenEndpoint);
  for (const q of i.query ?? []) if (q.key) u.searchParams.set(q.key, q.value);
  const headers: Record<string, string> = {};
  for (const h of i.headers ?? []) if (h.key) headers[h.key] = h.value;

  if (i.grant === 'jwt') {
    const method = i.jwtMethod ?? 'POST';
    const userKey = i.userNameKey || 'username';
    const passKey = i.passwordKey || 'password';
    if (i.style === 'basic') {
      headers.Authorization = basic(i.username ?? '', i.password ?? '');
      return { method, url: u.toString(), headers };
    }
    const fields = { [userKey]: i.username ?? '', [passKey]: i.password ?? '' };
    if (!hasHeader(headers, 'Content-Type')) headers['Content-Type'] = i.isJsonRequest ? 'application/json' : 'application/x-www-form-urlencoded';
    const body = i.isJsonRequest ? JSON.stringify(fields) : new URLSearchParams(fields).toString();
    return { method, url: u.toString(), headers, body: method === 'GET' ? undefined : body };
  }

  const form = new URLSearchParams({ grant_type: i.grant });
  if (i.grant === 'authorization_code') {
    form.set('code', i.code ?? '');
    form.set('redirect_uri', i.redirectUri ?? '');
  }
  if (i.grant === 'refresh_token') form.set('refresh_token', i.refreshToken ?? '');
  if (i.scope && i.grant !== 'authorization_code') form.set('scope', i.scope);
  if (i.style === 'basic') headers.Authorization = basic(i.clientId ?? '', i.clientSecret ?? '');
  else { form.set('client_id', i.clientId ?? ''); form.set('client_secret', i.clientSecret ?? ''); }
  if (!hasHeader(headers, 'Content-Type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (!hasHeader(headers, 'Accept')) headers.Accept = 'application/json';
  return { method: 'POST', url: u.toString(), headers, body: form.toString() };
}

/** Same request with secrets masked, for display. */
export function maskRequest(r: TokenRequest, secrets: string[]): TokenRequest {
  const vals = secrets.filter((s) => s && s.length >= 2);
  const mask = (s: string) => vals.reduce((acc, v) => acc.split(v).join('•••').split(encodeURIComponent(v)).join('•••'), s);
  const headers = Object.fromEntries(Object.entries(r.headers).map(([k, v]) => [k, /^authorization$/i.test(k) ? v.replace(/^(\w+)\s+.*/, '$1 •••') : mask(v)]));
  return { ...r, url: mask(r.url), headers, body: r.body === undefined ? undefined : mask(r.body) };
}

export type CheckLevel = 'pass' | 'warn' | 'fail' | 'info';
export interface Check { id: string; level: CheckLevel; title: string; detail?: string }

const OAUTH_ERRORS: Record<string, string> = {
  invalid_client: 'The client ID or secret is wrong, or the provider expects them in a different place (body vs Basic header).',
  invalid_grant: 'The authorization code or refresh token is invalid, expired, already used, or the redirect URI does not match the one used at sign-in.',
  invalid_scope: 'One or more requested scopes are unknown or not allowed for this client. Check the scope spelling and the app permissions.',
  unauthorized_client: 'This client is not allowed to use this grant type. Enable it in the app registration at the provider.',
  unsupported_grant_type: 'The token endpoint does not support this grant type.',
  invalid_request: 'The request is missing a parameter or is malformed. Check the token endpoint headers and query parameters.',
  access_denied: 'The user or administrator refused consent.',
  consent_required: 'Admin or user consent is required for the requested scopes.',
};

/** A plain-language reason for a failed token response. */
export function explainOAuthError(status: number, body: unknown): string | undefined {
  const o = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const code = typeof o.error === 'string' ? o.error : undefined;
  const desc = typeof o.error_description === 'string' ? o.error_description : typeof o.message === 'string' ? o.message : undefined;
  const known = code ? OAUTH_ERRORS[code] : undefined;
  const parts = [code && `${code}${desc ? `: ${desc}` : ''}`, known].filter(Boolean);
  if (parts.length) return parts.join(' ');
  if (status === 401) return 'Unauthorized: the provider rejected the client credentials.';
  if (status === 403) return 'Forbidden: the client is known but not allowed to get a token here.';
  if (status === 404) return 'Not found: check the token endpoint URL.';
  if (status === 405) return 'Method not allowed: the endpoint may expect a different HTTP method.';
  if (status >= 500) return 'The token server had an error. Try again later.';
  return undefined;
}

export interface TokenAnalysis {
  ok: boolean;
  checks: Check[];
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  grantedScope?: string;
  json?: unknown;
}

/** Check a token response against what CCF needs. */
export function analyzeTokenResponse(
  grant: Grant,
  status: number,
  bodyText: string,
  headers: Record<string, string>,
  opts: { requestedScope?: string; tokenPath?: string; tokenInHeader?: string; tokenEndpoint?: string } = {},
): TokenAnalysis {
  const checks: Check[] = [];
  const add = (id: string, level: CheckLevel, title: string, detail?: string) => checks.push({ id, level, title, detail });
  let json: unknown;
  try { json = JSON.parse(bodyText); } catch { /* not JSON */ }

  if (opts.tokenEndpoint) {
    if (/^https:\/\//i.test(opts.tokenEndpoint)) add('https', 'pass', 'Token endpoint uses HTTPS');
    else add('https', 'fail', 'Token endpoint is not HTTPS', 'Sentinel only calls HTTPS endpoints.');
  }

  if (status < 200 || status >= 300) {
    add('status', 'fail', `Token request failed (HTTP ${status})`, explainOAuthError(status, json));
    return { ok: false, checks, json };
  }
  add('status', 'pass', `Token endpoint answered HTTP ${status}`);

  let token: unknown;
  if (opts.tokenInHeader) {
    const h = Object.entries(headers).find(([k]) => k.toLowerCase() === opts.tokenInHeader!.toLowerCase())?.[1];
    token = h?.replace(/^bearer\s+/i, '');
    if (token) add('token', 'pass', `Token found in response header ${opts.tokenInHeader}`);
    else add('token', 'fail', `No token in response header ${opts.tokenInHeader}`);
  } else {
    if (json === undefined) { add('json', 'fail', 'Response is not JSON', 'CCF reads the token from a JSON response.'); return { ok: false, checks }; }
    const path = opts.tokenPath || '$.access_token';
    token = evaluateJsonPath(json, path)[0];
    if (typeof token === 'string' && token) add('token', 'pass', `Access token found at ${path}`);
    else add('token', 'fail', `No access token at ${path}`, grant === 'jwt' ? 'Set the token JSON path to where the token is in this response.' : 'An OAuth 2.0 token response must contain access_token.');
  }
  const accessToken = typeof token === 'string' && token ? token : undefined;
  const o = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;

  if (grant !== 'jwt') {
    const tt = typeof o.token_type === 'string' ? o.token_type : undefined;
    if (!tt) add('token_type', 'warn', 'No token_type in the response', 'CCF sends the token as a Bearer token; most providers accept that.');
    else if (tt.toLowerCase() === 'bearer') add('token_type', 'pass', 'token_type is Bearer');
    else add('token_type', 'fail', `token_type is ${tt}`, 'CCF sends tokens in an "Authorization: Bearer" header. Other token types will not work.');
  }

  const exp = typeof o.expires_in === 'number' ? o.expires_in : typeof o.expires_in === 'string' && /^\d+$/.test(o.expires_in) ? Number(o.expires_in) : undefined;
  if (exp !== undefined) add('expires_in', exp >= 300 ? 'pass' : 'warn', `Token is valid for ${exp >= 120 ? Math.round(exp / 60) + ' min' : exp + ' s'}`, exp < 300 ? 'Very short-lived tokens mean frequent renewals.' : undefined);
  else if (grant !== 'jwt') add('expires_in', 'warn', 'No expires_in in the response', 'The token lifetime is unknown. How CCF renews such tokens is not documented.');

  const granted = typeof o.scope === 'string' ? o.scope : undefined;
  if (opts.requestedScope && grant !== 'jwt') {
    const want = opts.requestedScope.split(/\s+/).filter(Boolean);
    if (granted === undefined) add('scope', 'info', 'Provider did not echo the granted scope', 'That usually means all requested scopes were granted.');
    else {
      const have = new Set(granted.split(/\s+/));
      const missing = want.filter((s) => !have.has(s));
      if (missing.length) add('scope', 'warn', `Not granted: ${missing.join(' ')}`, `Granted: ${granted || '(none)'}`);
      else add('scope', 'pass', 'All requested scopes were granted');
    }
  }

  const refreshToken = typeof o.refresh_token === 'string' ? o.refresh_token : undefined;
  if (grant === 'authorization_code' || grant === 'refresh_token') {
    if (refreshToken) add('refresh', 'pass', 'Refresh token issued', 'CCF uses it to keep polling after the access token expires.');
    else add('refresh', 'fail', 'No refresh token issued', 'Without one, CCF stops polling when the first access token expires. Add offline_access (or the provider\'s equivalent) to the scope.');
  }

  if (accessToken && accessToken.split('.').length === 3) {
    try {
      const d = decodeJwt(accessToken);
      const p = d.payload as Record<string, unknown>;
      const now = Date.now() / 1000;
      if (typeof p.exp === 'number') add('jwt_exp', p.exp > now ? 'pass' : 'fail', p.exp > now ? 'JWT is not expired' : 'JWT is already expired');
      if (typeof p.nbf === 'number' && p.nbf > now + 60) add('jwt_nbf', 'warn', 'JWT is not valid yet (nbf in the future)', 'Check the clock of the token server.');
      if (p.aud !== undefined) add('jwt_aud', 'info', `Audience: ${Array.isArray(p.aud) ? p.aud.join(', ') : String(p.aud)}`, 'It should match the API you will poll.');
    } catch { add('jwt', 'info', 'Token looks like a JWT but could not be decoded'); }
  } else if (accessToken) add('jwt', 'info', 'Opaque token (not a JWT)', 'Normal for many providers; it cannot be inspected locally.');

  const ok = !checks.some((c) => c.level === 'fail');
  return { ok, checks, accessToken, refreshToken, expiresIn: exp, grantedScope: granted, json };
}

/** Status codes that may mean "credentials in the wrong place", worth retrying the other style. */
export const isCredentialFailure = (status: number, body: string) => {
  if (status === 401) return true;
  if (status !== 400) return false;
  try { const e = (JSON.parse(body) as { error?: string }).error; return e === 'invalid_client' || e === 'invalid_request' || e === 'unauthorized_client'; } catch { return false; }
};

export function buildAuthorizeUrl(i: { authorizationEndpoint: string; clientId: string; redirectUri: string; scope: string; state: string; query?: KV[] }): string {
  const u = new URL(i.authorizationEndpoint);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', i.clientId);
  u.searchParams.set('redirect_uri', i.redirectUri);
  if (i.scope) u.searchParams.set('scope', i.scope);
  u.searchParams.set('state', i.state);
  for (const q of i.query ?? []) if (q.key) u.searchParams.set(q.key, q.value);
  return u.toString();
}

export interface OAuthForm {
  flow: TestFlow;
  tokenEndpoint: string;
  authorizationEndpoint: string;
  scope: string;
  tokenHeaders: KV[];
  tokenQuery: KV[];
  authorizeQuery: KV[];
  userNameKey: string;
  passwordKey: string;
  isJsonRequest: boolean;
  jwtMethod: 'GET' | 'POST';
  tokenPath: string;
  style: CredStyle;
}

/**
 * Settings for the workflow auth node. Only parameter names are stored, never the values typed in
 * the tester. Basic-header client authentication has no documented OAuth2 property in CCF, so a
 * client_credentials test that only works with a Basic header maps to JwtToken with
 * IsCredentialsInHeaders, which Microsoft documents with client_id / client_secret.
 */
export function nodeFromTest(f: OAuthForm): { kind: NodeKind; config: Record<string, ConfigValue>; note?: string } {
  if (f.flow === 'client_credentials' && f.style === 'basic') {
    return {
      kind: 'auth.jwt',
      config: {
        tokenEndpoint: f.tokenEndpoint, userNameParam: 'clientId', passwordParam: 'clientSecret', userNameKey: 'client_id', passwordKey: 'client_secret',
        tokenEndpointHttpMethod: 'Post', isCredentialsInHeaders: true, isJsonRequest: false, jwtTokenJsonPath: '$.access_token', jwtTokenInResponseHeader: false,
        headers: f.tokenHeaders,
      },
      note: 'The provider only accepted the client secret in a Basic header. CCF OAuth2 documents no option for that, so this is saved as JwtToken with credentials in headers. CCF does not document sending grant_type in that mode: test the connector in Sentinel.',
    };
  }
  if (f.flow === 'client_credentials') {
    return { kind: 'auth.oauth2_cc', config: { tokenEndpoint: f.tokenEndpoint, clientIdParam: 'clientId', clientSecretParam: 'clientSecret', scope: f.scope, tokenEndpointHeaders: f.tokenHeaders, tokenEndpointQueryParameters: f.tokenQuery } };
  }
  if (f.flow === 'authorization_code') {
    return {
      kind: 'auth.oauth2_code',
      config: {
        authorizationEndpoint: f.authorizationEndpoint, tokenEndpoint: f.tokenEndpoint, clientIdParam: 'clientId', clientSecretParam: 'clientSecret',
        authorizationCodeParam: 'authorizationCode', scope: f.scope, redirectUri: OAUTH_REDIRECT_URI, tokenEndpointHeaders: f.tokenHeaders,
        tokenEndpointQueryParameters: f.tokenQuery, authorizationEndpointHeaders: [], authorizationEndpointQueryParameters: f.authorizeQuery,
      },
      note: f.style === 'basic' ? 'The provider only accepted client credentials in a Basic header. CCF does not document how it sends them for authorization_code: test the connector in Sentinel.' : undefined,
    };
  }
  return {
    kind: 'auth.jwt',
    config: {
      tokenEndpoint: f.tokenEndpoint, userNameParam: 'username', passwordParam: 'password', userNameKey: f.userNameKey || 'username', passwordKey: f.passwordKey || 'password',
      tokenEndpointHttpMethod: f.jwtMethod === 'GET' ? 'Get' : 'Post', isCredentialsInHeaders: f.style === 'basic', isJsonRequest: f.isJsonRequest,
      jwtTokenJsonPath: f.tokenPath || '$.access_token', jwtTokenInResponseHeader: false, headers: f.tokenHeaders,
    },
  };
}
