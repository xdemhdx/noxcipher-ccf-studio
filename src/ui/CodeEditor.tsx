import { lazy, Suspense } from 'react';
import type { CodeEditorProps } from './CodeEditorImpl';

// Monaco is large; load it on first use so the workflow canvas paints immediately.
const Impl = lazy(() => import('./CodeEditorImpl'));

export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense fallback={<div className="p-3 font-mono text-xs text-faint">Loading editor…</div>}>
      <Impl {...props} />
    </Suspense>
  );
}
