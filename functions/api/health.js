import { json } from '../../server/pagesProxy.js';

export const onRequestGet = ({ env }) =>
  json(200, { ok: !!env.CCF_PROXY_TOKEN, configured: !!env.CCF_PROXY_TOKEN, requiresToken: true, host: 'cloudflare-pages' });
