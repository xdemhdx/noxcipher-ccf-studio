import { ChevronDown, ChevronRight, CircleCheck, CircleExclamationPoint, Copy, Download, Info, TriangleExclamationPoint } from 'lucide-react';
import { useState } from 'react';
import type { Severity } from '../model/types';
import { nodeDef } from '../registry/ccf';
import { useDerived } from '../store/derived';
import { useStore, type BottomTab } from '../store/project';
import { CodeEditor } from './CodeEditor';
import { downloadText } from './download';

const SEV_ICON = { error: CircleExclamationPoint, warning: TriangleExclamationPoint, info: Info } as const;
const SEV_CLASS = { error: 'text-danger-text', warning: 'text-warn', info: 'text-info' } as const;

export function BottomPanel() {
  const open = useStore((s) => s.bottomOpen);
  const tab = useStore((s) => s.bottomTab);
  const height = useStore((s) => s.bottomHeight);
  const setBottom = useStore((s) => s.setBottom);
  const setHeight = useStore((s) => s.setBottomHeight);
  const { issues } = useDerived();
  const counts = { error: issues.filter((i) => i.severity === 'error').length, warning: issues.filter((i) => i.severity === 'warning').length, info: issues.filter((i) => i.severity === 'info').length };

  const startDrag = (e: React.MouseEvent) => {
    const y0 = e.clientY, h0 = height;
    const move = (ev: MouseEvent) => setHeight(h0 - (ev.clientY - y0));
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const tabs: { id: BottomTab; label: React.ReactNode }[] = [
    { id: 'validation', label: <span className="flex items-center gap-2">Validation {counts.error > 0 && <span className="tag danger">{counts.error}</span>}{counts.warning > 0 && <span className="tag warn">{counts.warning}</span>}{counts.error + counts.warning === 0 && <span className="tag on">ok</span>}</span> },
    { id: 'code', label: 'Generated code' },
    { id: 'diagnostics', label: 'Diagnostics' },
  ];

  return (
    <div className="flex shrink-0 flex-col border-t border-line bg-surface" style={{ height: open ? height : 38 }}>
      {open && <div className="h-1 cursor-row-resize hover:bg-accent/30" onMouseDown={startDrag} />}
      <div className="flex h-[36px] shrink-0 items-center gap-1 px-2">
        {tabs.map((t) => (
          <button key={t.id} className="tab" aria-selected={open && tab === t.id} onClick={() => setBottom(t.id, !(open && tab === t.id))}>{t.label}</button>
        ))}
        <button className="btn btn-ghost btn-icon ml-auto" onClick={() => setBottom(null, !open)} aria-label={open ? 'Collapse panel' : 'Expand panel'}>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} className="-rotate-90" />}</button>
      </div>
      {open && <div className="min-h-0 flex-1 border-t border-line">{tab === 'validation' ? <ValidationList /> : tab === 'code' ? <GeneratedCode /> : <Diagnostics />}</div>}
    </div>
  );
}

function ValidationList() {
  const { issues, error } = useDerived();
  const project = useStore((s) => s.project);
  const select = useStore((s) => s.select);
  const setView = useStore((s) => s.setView);
  const [filter, setFilter] = useState<Severity | 'all'>('all');
  if (error) return <div className="p-3 text-danger-text">Generation failed: {error}</div>;
  const shown = issues.filter((i) => filter === 'all' || i.severity === filter);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-line px-3 py-1.5">
        {(['all', 'error', 'warning', 'info'] as const).map((f) => (
          <button key={f} className="tab !py-0.5 !text-[12px]" aria-selected={filter === f} onClick={() => setFilter(f)}>
            {f === 'all' ? `All (${issues.length})` : `${f[0].toUpperCase() + f.slice(1)}s (${issues.filter((i) => i.severity === f).length})`}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown.length === 0 ? (
          <div className="flex items-center gap-2 p-3 text-muted"><CircleCheck size={15} className="text-accent" /> No {filter === 'all' ? 'issues' : filter + 's'}.</div>
        ) : (
          <table className="w-full text-[12.5px]">
            <tbody>
              {shown.map((i) => {
                const Icon = SEV_ICON[i.severity];
                const node = i.nodeId ? project.nodes.find((n) => n.id === i.nodeId) : undefined;
                return (
                  <tr key={i.id} className={`border-b border-line ${node ? 'cursor-pointer hover:bg-surface-2' : ''}`} onClick={() => { if (node) { setView('canvas'); select(node.id); } }}>
                    <td className="w-7 py-1.5 pl-3 align-top"><Icon size={14} className={SEV_CLASS[i.severity]} /></td>
                    <td className="py-1.5 pr-3 align-top text-text">{i.message}</td>
                    <td className="w-[180px] py-1.5 pr-3 align-top font-mono text-[11px] text-faint">{node ? node.data.title || nodeDef(node.data.kind).short : 'project'}</td>
                    <td className="w-[150px] py-1.5 pr-3 align-top font-mono text-[11px] text-faint">{i.code}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function GeneratedCode() {
  const { gen } = useDerived();
  const artifactId = useStore((s) => s.artifactId);
  const setArtifact = useStore((s) => s.setArtifact);
  const addLog = useStore((s) => s.addLog);
  const [copied, setCopied] = useState(false);
  if (!gen) return null;
  const a = gen.artifacts.find((x) => x.id === artifactId) ?? gen.artifacts[0];
  return (
    <div className="flex h-full">
      <div className="w-[220px] shrink-0 overflow-y-auto border-r border-line py-1">
        {gen.artifacts.map((x) => (
          <button key={x.id} onClick={() => setArtifact(x.id)} className={`block w-full px-3 py-1.5 text-left text-[12.5px] ${x.id === a.id ? 'bg-surface-2 text-text' : 'text-muted hover:text-text'}`} title={x.path}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
          <span className="truncate font-mono text-[11.5px] text-muted">{a.path}</span>
          <span className="hidden truncate text-[11.5px] text-faint xl:inline">· {a.description}</span>
          <button className="btn btn-sm ml-auto" onClick={async () => { await navigator.clipboard.writeText(a.content); setCopied(true); setTimeout(() => setCopied(false), 1200); addLog('info', `Copied ${a.label}`); }}><Copy size={12} /> {copied ? 'Copied' : 'Copy'}</button>
          <button className="btn btn-sm" onClick={() => { downloadText(a.path.split('/').pop()!, a.content); addLog('info', `Downloaded ${a.path}`); }}><Download size={12} /> Download</button>
        </div>
        <div className="min-h-0 flex-1"><CodeEditor value={a.content} language={a.language} readOnly /></div>
      </div>
    </div>
  );
}

function Diagnostics() {
  const log = useStore((s) => s.log);
  return (
    <div className="h-full overflow-y-auto bg-code px-3 py-2 font-mono text-[12px] leading-[1.8]">
      {log.length === 0 && <div className="text-faint">No events yet.</div>}
      {[...log].reverse().map((l, i) => (
        <div key={i}>
          <span className="text-faint">{new Date(l.t).toLocaleTimeString()}</span>{' '}
          <span className={l.level === 'error' ? 'text-danger-text' : l.level === 'warn' ? 'text-warn' : 'text-accent'}>{l.level.toUpperCase().padEnd(5)}</span>{' '}
          <span className="text-[#a7acaa]">{l.message}</span>
        </div>
      ))}
    </div>
  );
}
