import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { EXAMPLES } from './examples';
import { loadSaved, startAutosave } from './store/persist';
import { useStore } from './store/project';
import { App } from './ui/App';

async function boot() {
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
