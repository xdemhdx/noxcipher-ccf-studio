import { handleProxy, json } from '../../server/pagesProxy.js';

export const onRequestPost = ({ request, env }) => handleProxy(request, env);
export const onRequest = () => json(405, { error: 'Use POST' });
