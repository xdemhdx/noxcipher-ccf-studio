import { ReactFlowProvider } from '@xyflow/react';
import { useEffect } from 'react';
import { DerivedContext, useComputeDerived } from '../store/derived';
import { useStore } from '../store/project';
import { BottomPanel } from './BottomPanel';
import { Canvas } from './Canvas';
import { Inspector } from './Inspector';
import { OAuthTester } from './OAuthTester';
import { Palette } from './Palette';
import { Playground } from './Playground';
import { SchemaDesigner } from './SchemaDesigner';
import { Toolbar } from './Toolbar';

export function App() {
  const derived = useComputeDerived();
  const view = useStore((s) => s.view);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, .monaco-editor')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); useStore.getState().undo(); }
      else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); useStore.getState().redo(); }
      else if (mod && e.key.toLowerCase() === 'd') { const id = useStore.getState().selectedId; if (id) { e.preventDefault(); useStore.getState().duplicateNode(id); } }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <DerivedContext.Provider value={derived}>
      <ReactFlowProvider>
        <div className="flex h-full min-w-[1100px] flex-col">
          <Toolbar />
          <div className="flex min-h-0 flex-1">
            {view === 'canvas' && <Palette />}
            <main className="flex min-w-0 flex-1 flex-col">
              <div className="min-h-0 flex-1">
                {view === 'canvas' && <Canvas />}
                {view === 'playground' && <Playground />}
                {view === 'oauth' && <OAuthTester />}
                {view === 'schema' && <SchemaDesigner />}
              </div>
              <BottomPanel />
            </main>
            {view === 'canvas' && <Inspector />}
          </div>
        </div>
      </ReactFlowProvider>
    </DerivedContext.Provider>
  );
}
