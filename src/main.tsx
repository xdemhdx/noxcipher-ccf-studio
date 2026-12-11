import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { EXAMPLES } from './examples';
import { loadSaved, startAutosave } from './store/persist';
import { useStore } from './store/project';
import { App } from './ui/App';

/**
 * OAuth sign-in popup lands here. Hand the code to the tester tab (same origin only) and close.
 * Nothing is stored; the URL with the code is replaced straight away.
 */
function oauthCallback(): boolean {
  if (window.location.pathname !== '/oauth/callback') return false;
  const p = new URLSearchParams(window.location.search);
  const msg = { type: 'ccf-oauth-callback', code: p.get('code') ?? undefined, state: p.get('state') ?? undefined, error: p.get('error') ?? undefined, error_description: p.get('error_description') ?? undefined };
  window.history.replaceState(null, '', '/oauth/callback');
  try { window.opener?.postMessage(msg, window.location.origin); } catch { /* opener gone */ }
  try { const bc = new BroadcastChannel('ccf-oauth'); bc.postMessage(msg); bc.close(); } catch { /* unsupported */ }
  document.getElementById('root')!.innerHTML = `<div style="display:grid;place-items:center;height:100%;font:14px Geist,system-ui,sans-serif;color:#8b9094">${msg.error ? 'Sign-in failed. You can close this window.' : 'Signed in. You can close this window.'}</div>`;
  setTimeout(() => window.close(), 400);
  return true;
}

async function boot() {
  if (oauthCallback()) return;
  const saved = await loadSaved();
  const st = useStore.getState();
  if (saved) {
    useStore.setState({ project: saved, past: [], future: [] });
    st.addLog('info', 'Restored the last project from this browser.');
  } else {
    useStore.setState({ project: EXAMPLES[0].build(), past: [], future: [] });
    st.addLog('info', 'Loaded the API key demonstration. Use New to start from scratch.');
  }
  startAutosave();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
boot();
