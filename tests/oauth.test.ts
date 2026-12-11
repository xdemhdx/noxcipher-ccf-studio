import { describe, expect, it } from 'vitest';
import { mockRequest, MOCK_CODE_PREFIX } from '../src/engine/mockApi';
import { analyzeTokenResponse, buildAuthorizeUrl, buildTokenRequest, explainOAuthError, isCredentialFailure, maskRequest, nodeFromTest, type OAuthForm, type TokenInput } from '../src/engine/oauth';
import { OAUTH_REDIRECT_URI } from '../src/registry/ccf';

const EP = 'https://auth.contoso.example/oauth2/token';
const send = (i: TokenInput) => { const r = buildTokenRequest(i); return mockRequest(r.method, r.url, r.headers, r.body); };
const baseForm: OAuthForm = { flow: 'client_credentials', tokenEndpoint: EP, authorizationEndpoint: '', scope: 'audit.read', tokenHeaders: [], tokenQuery: [], authorizeQuery: [], userNameKey: 'username', passwordKey: 'password', isJsonRequest: true, jwtMethod: 'POST', tokenPath: '$.access_token', style: 'body' };

describe('OAuth tester engine', () => {
  it('builds a client_credentials request with credentials in the body', () => {
    const r = buildTokenRequest({ grant: 'client_credentials', tokenEndpoint: EP, clientId: 'id1', clientSecret: 's3cret', scope: 'a b', style: 'body', query: [{ key: 'tenant', value: 'x' }] });
    expect(r.method).toBe('POST');
    expect(r.url).toBe(EP + '?tenant=x');
    const f = new URLSearchParams(r.body);
    expect(f.get('grant_type')).toBe('client_credentials');
    expect(f.get('client_id')).toBe('id1');
    expect(f.get('scope')).toBe('a b');
    expect(r.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(r.headers.Authorization).toBeUndefined();
  });

  it('builds a Basic-header request without the secret in the body', () => {
    const r = buildTokenRequest({ grant: 'client_credentials', tokenEndpoint: EP, clientId: 'id1', clientSecret: 's3cret', style: 'basic' });
    expect(r.headers.Authorization).toBe('Basic ' + btoa('id1:s3cret'));
    expect(r.body).not.toContain('s3cret');
  });

  it('masks secrets for display', () => {
    const r = maskRequest(buildTokenRequest({ grant: 'client_credentials', tokenEndpoint: EP, clientId: 'id1', clientSecret: 's3cret', style: 'body' }), ['s3cret']);
    expect(r.body).not.toContain('s3cret');
    const b = maskRequest(buildTokenRequest({ grant: 'client_credentials', tokenEndpoint: EP, clientId: 'id1', clientSecret: 's3cret', style: 'basic' }), ['s3cret']);
    expect(b.headers.Authorization).toBe('Basic •••');
  });

  it('passes a good client_credentials response', () => {
    const res = send({ grant: 'client_credentials', tokenEndpoint: EP, clientId: 'demo', clientSecret: 'x', scope: 'audit.read', style: 'body' });
    const a = analyzeTokenResponse('client_credentials', res.status, res.body, res.headers, { requestedScope: 'audit.read', tokenEndpoint: EP });
    expect(a.ok).toBe(true);
    expect(a.accessToken).toBeTruthy();
    expect(a.checks.find((c) => c.id === 'expires_in')?.level).toBe('pass');
    expect(a.checks.find((c) => c.id === 'jwt_exp')?.level).toBe('pass');
  });

  it('explains invalid_client and flags it as a credential-placement failure', () => {
    const res = send({ grant: 'client_credentials', tokenEndpoint: EP, style: 'body' });
    expect(res.status).toBe(401);
    expect(isCredentialFailure(res.status, res.body)).toBe(true);
    const a = analyzeTokenResponse('client_credentials', res.status, res.body, res.headers);
    expect(a.ok).toBe(false);
    expect(a.checks[0].detail).toMatch(/invalid_client/);
  });

  it('runs authorization_code then refresh with offline_access', () => {
    const code = MOCK_CODE_PREFIX + btoa('audit.read offline_access');
    const res = send({ grant: 'authorization_code', tokenEndpoint: EP, clientId: 'demo', clientSecret: 'x', code, redirectUri: 'https://ccf.noxcipher.site/oauth/callback', style: 'body' });
    const a = analyzeTokenResponse('authorization_code', res.status, res.body, res.headers, { requestedScope: 'audit.read offline_access' });
    expect(a.ok).toBe(true);
    expect(a.refreshToken).toBeTruthy();
    const r2 = send({ grant: 'refresh_token', tokenEndpoint: EP, clientId: 'demo', clientSecret: 'x', refreshToken: a.refreshToken, style: 'body' });
    expect(analyzeTokenResponse('refresh_token', r2.status, r2.body, r2.headers).ok).toBe(true);
  });

  it('fails authorization_code without a refresh token', () => {
    const code = MOCK_CODE_PREFIX + btoa('audit.read');
    const res = send({ grant: 'authorization_code', tokenEndpoint: EP, clientId: 'demo', clientSecret: 'x', code, redirectUri: 'x', style: 'basic' });
    const a = analyzeTokenResponse('authorization_code', res.status, res.body, res.headers);
    expect(a.checks.find((c) => c.id === 'refresh')?.level).toBe('fail');
  });

  it('handles JwtToken requests in JSON body and Basic header', () => {
    for (const style of ['body', 'basic'] as const) {
      const res = send({ grant: 'jwt', tokenEndpoint: EP, username: 'svc', password: 'pw', isJsonRequest: true, style });
      const a = analyzeTokenResponse('jwt', res.status, res.body, res.headers, { tokenPath: '$.access_token' });
      expect(a.ok, style).toBe(true);
    }
    const bad = analyzeTokenResponse('jwt', 200, '{"token":"abc"}', {}, { tokenPath: '$.access_token' });
    expect(bad.ok).toBe(false);
  });

  it('flags non-Bearer token types and non-HTTPS endpoints', () => {
    const a = analyzeTokenResponse('client_credentials', 200, '{"access_token":"x","token_type":"mac","expires_in":3600}', {}, { tokenEndpoint: 'http://auth.contoso.example/token' });
    expect(a.checks.find((c) => c.id === 'token_type')?.level).toBe('fail');
    expect(a.checks.find((c) => c.id === 'https')?.level).toBe('fail');
  });

  it('builds the authorize URL', () => {
    const u = new URL(buildAuthorizeUrl({ authorizationEndpoint: 'https://auth.contoso.example/authorize', clientId: 'c', redirectUri: 'https://ccf.noxcipher.site/oauth/callback', scope: 'a offline_access', state: 's1', query: [{ key: 'prompt', value: 'consent' }] }));
    expect(u.searchParams.get('response_type')).toBe('code');
    expect(u.searchParams.get('state')).toBe('s1');
    expect(u.searchParams.get('prompt')).toBe('consent');
  });

  it('explains common errors', () => {
    expect(explainOAuthError(400, { error: 'invalid_scope' })).toMatch(/scope/);
    expect(explainOAuthError(404, 'x')).toMatch(/token endpoint/);
  });

  it('maps tests to workflow nodes with parameter names only', () => {
    const cc = nodeFromTest(baseForm);
    expect(cc.kind).toBe('auth.oauth2_cc');
    expect(cc.config.clientSecretParam).toBe('clientSecret');
    const ccBasic = nodeFromTest({ ...baseForm, style: 'basic' });
    expect(ccBasic.kind).toBe('auth.jwt');
    expect(ccBasic.config.isCredentialsInHeaders).toBe(true);
    expect(ccBasic.note).toBeTruthy();
    const code = nodeFromTest({ ...baseForm, flow: 'authorization_code', authorizationEndpoint: 'https://auth.contoso.example/authorize' });
    expect(code.kind).toBe('auth.oauth2_code');
    expect(code.config.redirectUri).toBe(OAUTH_REDIRECT_URI);
    expect(JSON.stringify([cc, ccBasic, code])).not.toMatch(/s3cret/);
  });
});
