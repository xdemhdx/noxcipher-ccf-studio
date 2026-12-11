import { lazy, Suspense } from 'react';
import type { CodeEditorProps } from './CodeEditorImpl';
import { CodeSkeleton } from './Skeleton';

// Monaco is large; load it on first use so the workflow canvas paints immediately.
const Impl = lazy(() => import('./CodeEditorImpl'));

export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense fallback={<CodeSkeleton label="Loading the code editor" />}>
      <Impl {...props} />
    </Suspense>
  );
}
