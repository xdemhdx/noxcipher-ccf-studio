import Editor from '@monaco-editor/react';
import './monaco';
import { CodeSkeleton } from './Skeleton';

export interface CodeEditorProps {
  value: string;
  language: 'json' | 'kql' | 'markdown' | 'plaintext';
  onChange?: (v: string) => void;
  readOnly?: boolean;
  height?: number | string;
  minimap?: boolean;
}

export default function CodeEditorImpl({ value, language, onChange, readOnly, height = '100%', minimap = false }: CodeEditorProps) {
  return (
    <Editor
      value={value}
      language={language}
      theme="nox"
      height={height}
      onChange={(v) => onChange?.(v ?? '')}
      loading={<CodeSkeleton label="Loading the code editor" />}
      options={{
        readOnly,
        minimap: { enabled: minimap },
        fontFamily: "'Geist Mono', ui-monospace, monospace",
        fontSize: 12,
        lineHeight: 19,
        scrollBeyondLastLine: false,
        wordWrap: language === 'kql' || language === 'markdown' ? 'on' : 'off',
        renderLineHighlight: readOnly ? 'none' : 'line',
        tabSize: 2,
        automaticLayout: true,
        padding: { top: 8, bottom: 8 },
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
        overviewRulerLanes: 0,
        folding: true,
        stickyScroll: { enabled: false },
        bracketPairColorization: { enabled: false },
        matchBrackets: 'never',
        guides: { bracketPairs: false, indentation: true },
      }}
    />
  );
}
