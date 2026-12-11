// Monaco is bundled locally (no CDN). A KQL tokenizer is registered below.
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import { loader } from '@monaco-editor/react';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    return label === 'json' ? new JsonWorker() : new EditorWorker();
  },
};

monaco.languages.register({ id: 'kql' });
monaco.languages.setMonarchTokensProvider('kql', {
  ignoreCase: false,
  keywords: ['where', 'extend', 'project', 'project-away', 'project-rename', 'project-keep', 'project-reorder', 'parse', 'let', 'print', 'datatable', 'and', 'or', 'not', 'in', 'has', 'contains', 'startswith', 'endswith', 'matches', 'regex', 'between', 'summarize', 'by', 'take', 'limit', 'sort', 'order', 'asc', 'desc', 'join', 'union', 'mv-expand', 'iff', 'case', 'isnotempty', 'isempty', 'isnull', 'isnotnull'],
  tokenizer: {
    root: [
      [/\/\/.*$/, 'comment'],
      [/\bsource\b/, 'type'],
      [/\b(to(string|int|long|real|bool|datetime|dynamic|guid|double)|todatetime|unixtime_\w+|now|ago|parse_json|bag_unpack|coalesce|strcat|split|tolower|toupper|trim|extract|format_datetime)\b/, 'predefined'],
      [/[a-zA-Z_][\w-]*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }],
      [/"([^"\\]|\\.)*"/, 'string'],
      [/'([^'\\]|\\.)*'/, 'string'],
      [/\d+(\.\d+)?/, 'number'],
      [/[|=<>!~+\-*/]/, 'operator'],
    ],
  },
});

monaco.editor.defineTheme('nox', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'type', foreground: '3DFFA2' },
    { token: 'keyword', foreground: '7FB8FF' },
    { token: 'predefined', foreground: '7FB8FF' },
    { token: 'operator', foreground: '7FB8FF' },
    { token: 'string', foreground: 'E6C07B' },
    { token: 'string.key.json', foreground: 'C9CDC9' },
    { token: 'string.value.json', foreground: 'E6C07B' },
    { token: 'number', foreground: 'F78C6C' },
    { token: 'comment', foreground: '5B6064' },
    { token: 'identifier', foreground: 'C9CDC9' },
  ],
  colors: {
    'editor.background': '#060707',
    'editor.foreground': '#C9CDC9',
    'editorLineNumber.foreground': '#3a3e41',
    'editorLineNumber.activeForeground': '#8b9094',
    'editor.selectionBackground': '#3dffa233',
    'editor.lineHighlightBackground': '#0e1011',
    'editorCursor.foreground': '#3dffa2',
    'editorIndentGuide.background1': '#1a1d1f',
    'editorWidget.background': '#0e1011',
    'editorWidget.border': '#ffffff24',
    'scrollbarSlider.background': '#ffffff14',
    'focusBorder': '#3dffa255',
  },
});

loader.config({ monaco });
export { monaco };
