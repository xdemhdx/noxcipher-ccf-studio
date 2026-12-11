import { CircleCheck, Download, KeyRound, FilePlus, FlaskConical, FolderOpen, LayoutGrid, Package, Redo2, Save, Table2, Undo2, Upload, Workflow } from 'lucide-react';
import { useRef, useState } from 'react';
import { importText } from '../engine/import';
import { sanitizeProject } from '../engine/secrets';
import { buildZip } from '../engine/zip';
import { EXAMPLES, blankProject } from '../examples';
import { useDerived } from '../store/derived';
import { useStore, type View } from '../store/project';
import { downloadBlob, downloadText } from './download';
import { Logo } from './icons';
import { Modal } from './Modal';

export function Toolbar() {
  const st = useStore.getState;
  const view = useStore((s) => s.view);
  const meta = useStore((s) => s.project.meta);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const saveState = useStore((s) => s.saveState);
  const { gen, issues } = useDerived();
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const [dialog, setDialog] = useState<null | 'examples' | 'import' | 'new' | 'export'>(null);

  const exportZip = async () => {
    if (!gen) return;
    const blob = await buildZip(gen);
    downloadBlob(`${gen.resolved.names.base}-ccf.zip`, blob);
    st().addLog('info', `Exported ZIP package (${gen.artifacts.length} files, ${errors} validation errors)`);
    setDialog(null);
  };
  const saveProject = () => {
    const { project, removed } = sanitizeProject(st().project);
    downloadText(`${project.meta.name || 'project'}.ccfstudio.json`, JSON.stringify(project, null, 2) + '\n');
    st().addLog('info', `Saved project file${removed ? ` (${removed} credential-like values removed)` : ''}`);
  };

  const views: { id: View; label: string; icon: React.ReactNode }[] = [
    { id: 'canvas', label: 'Workflow', icon: <Workflow size={13} /> },
    { id: 'playground', label: 'Playground', icon: <FlaskConical size={13} /> },
    { id: 'oauth', label: 'OAuth', icon: <KeyRound size={13} /> },
    { id: 'schema', label: 'Schema', icon: <Table2 size={13} /> },
  ];

  return (
    <header className="flex h-[50px] shrink-0 items-center gap-2 border-b border-line bg-[rgba(8,9,10,.85)] px-3">
      <Logo />
      <span className="mx-1 h-5 w-px bg-line-2" />
      <span className="label hidden whitespace-nowrap !text-muted 2xl:inline">CCF Studio</span>
      <span className="mx-1 h-5 w-px bg-line-2" />
      <button className="max-w-[200px] truncate whitespace-nowrap text-[13px] font-medium hover:text-accent" onClick={() => st().select(null)} title="Project settings">{meta.displayName || meta.name}</button>
      {meta.demo && <span className="tag warn">demo</span>}
      <span className={`hidden whitespace-nowrap font-mono text-[11px] xl:inline ${saveState === 'error' ? 'text-danger-text' : 'text-faint'}`} title="Autosaved to this browser (IndexedDB). Secrets are never stored.">
        {saveState === 'saving' ? 'saving…' : saveState === 'saved' ? 'saved locally' : saveState === 'error' ? 'autosave failed' : ''}
      </span>

      <div className="ml-4 flex items-center gap-1 rounded-[9px] border border-line p-0.5">
        {views.map((v) => (
          <button key={v.id} className="tab flex items-center gap-1.5 !py-1" aria-selected={view === v.id} onClick={() => st().setView(v.id)}>{v.icon}{v.label}</button>
        ))}
      </div>

      <div className="ml-auto flex items-center gap-1">
        <button className="btn btn-ghost btn-icon" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => st().undo()}><Undo2 size={15} /></button>
        <button className="btn btn-ghost btn-icon" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => st().redo()}><Redo2 size={15} /></button>
        <button className="btn btn-ghost btn-icon" title="Tidy layout" onClick={() => st().tidy()}><LayoutGrid size={15} /></button>
        <span className="mx-1 h-5 w-px bg-line-2" />
        <button className="btn btn-ghost" onClick={() => setDialog('new')}><FilePlus size={14} /> New</button>
        <button className="btn btn-ghost" onClick={() => setDialog('examples')}><FolderOpen size={14} /> Examples</button>
        <button className="btn btn-ghost" onClick={() => setDialog('import')}><Upload size={14} /> Import</button>
        <button className="btn btn-ghost" onClick={saveProject} title="Download the project file (no secrets)"><Save size={14} /> Save</button>
        <button className="btn" onClick={() => st().setBottom('validation', true)} title="Show validation results">
          <CircleCheck size={14} className={errors ? 'text-danger' : warnings ? 'text-warn' : 'text-accent'} /> Validate
          <span className="font-mono text-[11px] text-faint">{errors}/{warnings}</span>
        </button>
        <button className="btn btn-solid" onClick={() => (errors ? setDialog('export') : exportZip())}><Package size={14} /> Export ZIP</button>
      </div>

      {dialog === 'examples' && <ExamplesDialog onClose={() => setDialog(null)} />}
      {dialog === 'import' && <ImportDialog onClose={() => setDialog(null)} />}
      {dialog === 'new' && (
        <Modal title="New project" onClose={() => setDialog(null)} width={440} footer={<><button className="btn" onClick={() => setDialog(null)}>Cancel</button><button className="btn btn-solid" onClick={() => { st().setProject(blankProject(), 'New project'); setDialog(null); }}>Create</button></>}>
          <p className="text-muted">Start a new connector with the minimum workflow. The current project stays in undo history until you reload; save it first if you need a file.</p>
        </Modal>
      )}
      {dialog === 'export' && (
        <Modal title="Export with validation errors?" onClose={() => setDialog(null)} width={480} footer={<><button className="btn" onClick={() => { setDialog(null); st().setBottom('validation', true); }}>Review errors</button><button className="btn btn-solid" onClick={exportZip}><Download size={14} /> Export anyway</button></>}>
          <p className="text-muted">The project has <span className="text-danger-text">{errors} error(s)</span>. The generated templates are likely to fail deployment until they are fixed.</p>
        </Modal>
      )}
    </header>
  );
}

function ExamplesDialog({ onClose }: { onClose: () => void }) {
  const st = useStore.getState;
  return (
    <Modal title="Connector examples" onClose={onClose} width={720}>
      <p className="mb-3 text-muted">Demonstration templates with synthetic <span className="font-mono text-text">contoso.example</span> endpoints. Each opens as an editable project and works with the playground's mock API.</p>
      <div className="grid grid-cols-2 gap-2.5">
        {EXAMPLES.map((ex) => (
          <button key={ex.id} className="rounded-[12px] border border-line bg-panel p-3.5 text-left transition-colors hover:border-accent/35" onClick={() => { st().setProject(ex.build(), `Opened example: ${ex.title}`); st().setView('canvas'); onClose(); }}>
            <div className="flex items-center gap-2"><span className="text-[13.5px] font-medium">{ex.title}</span><span className="tag warn ml-auto">demo</span></div>
            <p className="mt-1 text-[12.5px] leading-[1.5] text-muted">{ex.summary}</p>
            <div className="mt-2 flex flex-wrap gap-1">{ex.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const st = useStore.getState;
  const [text, setText] = useState('');
  const [files, setFiles] = useState<{ name: string; text: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<{ severity: string; message: string }[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = () => {
    setError(null);
    try {
      const inputs = [...files.map((f) => f.text), ...(text.trim() ? [text] : [])];
      if (!inputs.length) { setError('Choose files or paste JSON.'); return; }
      const rep = importText(inputs);
      st().setProject(rep.project, `Imported ${files.map((f) => f.name).join(', ') || 'pasted JSON'}`);
      rep.notes.forEach((n) => st().addLog(n.severity === 'info' ? 'info' : n.severity === 'warning' ? 'warn' : 'error', `Import: ${n.message}`));
      st().setView('canvas');
      setNotes(rep.notes);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (notes) {
    return (
      <Modal title="Import complete" onClose={onClose} width={620} footer={<button className="btn btn-solid" onClick={onClose}>Open workflow</button>}>
        <ul className="space-y-1.5">
          {notes.map((n, i) => <li key={i} className={`text-[12.5px] ${n.severity === 'warning' ? 'text-warn' : n.severity === 'error' ? 'text-danger-text' : 'text-muted'}`}>• {n.message}</li>)}
        </ul>
      </Modal>
    );
  }
  return (
    <Modal title="Import connector" onClose={onClose} width={680} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-solid" onClick={run}><Upload size={14} /> Import</button></>}>
      <p className="mb-3 text-muted">Accepts ARM templates, Content Hub <span className="font-mono">mainTemplate.json</span>, Azure-Sentinel <span className="font-mono">*_ccp</span> files (definition, polling config, DCR, table), bare RestApiPoller JSON and CCF Studio project files. Select several files to import a connector split across them. Literal credentials are removed during import.</p>
      <input ref={fileRef} type="file" accept=".json,application/json" multiple className="hidden" onChange={async (e) => {
        const list = await Promise.all([...(e.target.files ?? [])].map(async (f) => ({ name: f.name, text: await f.text() })));
        setFiles(list);
      }} />
      <div className="flex items-center gap-2">
        <button className="btn" onClick={() => fileRef.current?.click()}><FolderOpen size={14} /> Choose files</button>
        <span className="truncate text-[12px] text-faint">{files.length ? files.map((f) => f.name).join(', ') : 'No files selected'}</span>
      </div>
      <div className="label mb-1.5 mt-4">Or paste JSON</div>
      <textarea className="input mono" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder='{ "$schema": "https://schema.management.azure.com/...", "resources": [ ... ] }' spellCheck={false} />
      {error && <div className="mt-2 text-[12.5px] text-danger-text">{error}</div>}
    </Modal>
  );
}
