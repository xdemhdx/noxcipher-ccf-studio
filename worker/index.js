// Cloudflare Workers entry (Workers Builds / static assets).
// /api/* is handled here; everything else is served from dist/ as a single-page app.
import { handleProxy, json, parseTokens } from '../server/edgeProxy.js';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/health') {
      if (request.method !== 'GET') return json(405, { error: 'Use GET' });
      const on = parseTokens(env.CCF_PROXY_TOKEN).length > 0;
      return json(200, { ok: on, configured: on, requiresToken: true, host: 'cloudflare-workers' });
    }
    if (pathname === '/api/proxy') {
      if (request.method !== 'POST') return json(405, { error: 'Use POST' });
      return handleProxy(request, env);
    }
    if (pathname.startsWith('/api/')) return json(404, { error: 'Not found' });
    return env.ASSETS.fetch(request);
  },
};
