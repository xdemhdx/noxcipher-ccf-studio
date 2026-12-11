import { BookOpen, Copy, ExternalLink, Lock, Plus, Table2, Trash, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { ColumnType, ConfigValue, GraphNode, KV, SchemaRow, UiParam } from '../model/types';
import { BUILTIN_VARIABLES, COLUMN_TYPES, SUPPORT_LABEL, nodeDef, type FieldDef } from '../registry/ccf';
import { useDerived } from '../store/derived';
import { useStore } from '../store/project';
import { CodeEditor } from './CodeEditor';
import { NodeIcon } from './icons';
import { nodePreview } from './nodePreview';

export function Inspector() {
  const selectedId = useStore((s) => s.selectedId);
  const node = useStore((s) => s.project.nodes.find((n) => n.id === s.selectedId));
  return (
    <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-line bg-surface">
      {node ? <NodeInspector key={selectedId!} node={node} /> : <ProjectInspector />}
    </aside>
  );
}

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3">
      <div className="mb-2 flex items-center justify-between"><span className="label">{title}</span>{right}</div>
      {children}
    </section>
  );
}

function ProjectInspector() {
  const meta = useStore((s) => s.project.meta);
  const updateMeta = useStore((s) => s.updateMeta);
  const { issues, gen } = useDerived();
  const errors = issues.filter((i) => i.severity === 'error').length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="border-b border-line px-4 py-3">
        <div className="label">Project</div>
        <div className="mt-1 text-[15px] font-semibold tracking-[-0.02em]">{meta.displayName || meta.name}</div>
        {meta.demo && <span className="tag warn mt-2 inline-block">Demonstration template</span>}
      </div>
      <Section title="Settings">
        <div className="space-y-2.5">
          <Labeled label="Name (resource prefix)"><input className="input mono" value={meta.name} onChange={(e) => updateMeta({ name: e.target.value })} /></Labeled>
          <Labeled label="Display name"><input className="input" value={meta.displayName} onChange={(e) => updateMeta({ displayName: e.target.value })} /></Labeled>
          <Labeled label="Author / publisher"><input className="input" value={meta.author} onChange={(e) => updateMeta({ author: e.target.value })} /></Labeled>
          <Labeled label="Solution version"><input className="input mono" value={meta.version} onChange={(e) => updateMeta({ version: e.target.value })} /></Labeled>
          <Labeled label="Description"><textarea className="input" rows={3} value={meta.description} onChange={(e) => updateMeta({ description: e.target.value })} /></Labeled>
        </div>
      </Section>
      {gen && (
        <Section title="Derived resource names">
          <dl className="grid grid-cols-[110px_1fr] gap-x-2 gap-y-1 font-mono text-[11.5px]">
            {Object.entries({ Definition: gen.resolved.names.definition, Connector: gen.resolved.names.instance, DCR: gen.resolved.names.dcr, Stream: gen.resolved.names.stream, Table: gen.resolved.names.table }).map(([k, v]) => (
              <div key={k} className="contents"><dt className="text-faint">{k}</dt><dd className="truncate text-muted" title={v}>{v}</dd></div>
            ))}
          </dl>
        </Section>
      )}
      <Section title="Deployment parameters">
        {gen?.resolved.params.length ? (
          <ul className="space-y-1">
            {gen.resolved.params.map((p) => (
              <li key={p.name} className="flex items-center gap-2 font-mono text-[11.5px]">
                {p.secure ? <Lock size={11} className="text-accent" /> : <span className="w-[11px]" />}
                <span className="text-text">{p.name}</span>
                <span className="text-faint">{p.secure ? 'securestring' : 'string'}</span>
              </li>
            ))}
          </ul>
        ) : <div className="text-faint">None yet.</div>}
        <p className="mt-2 text-[11.5px] text-faint">Values are entered at deployment or on the Sentinel connector page. They are never stored in this project.</p>
      </Section>
      <div className="px-4 py-3 text-[12px] text-muted">Select a node to edit it. {errors > 0 && <span className="text-danger-text">{errors} error(s) to fix.</span>}</div>
    </div>
  );
}

function Labeled({ label, children, help, required, error }: { label: string; children: ReactNode; help?: string; required?: boolean; error?: string }) {
  return (
    <label className="block">
      <div className="mb-1 flex items-center gap-1 text-[12px] text-muted">{label}{required && <span className="text-accent">*</span>}</div>
      {children}
      {error ? <div className="mt-1 text-[11.5px] text-danger-text">{error}</div> : help ? <div className="mt-1 text-[11.5px] leading-[1.45] text-faint">{help}</div> : null}
    </label>
  );
}

function NodeInspector({ node }: { node: GraphNode }) {
  const def = nodeDef(node.data.kind);
  const { gen, byNode } = useDerived();
  const st = useStore.getState;
  const issues = byNode.get(node.id) ?? [];
  const c = node.data.config;
  const set = (key: string, v: ConfigValue) => st().updateConfig(node.id, { [key]: v });
  const preview = gen ? nodePreview(gen, node) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start gap-2.5 border-b border-line px-4 py-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-text"><NodeIcon name={def.icon} size={15} /></span>
        <div className="min-w-0 flex-1">
          <input className="w-full bg-transparent text-[14px] font-semibold tracking-[-0.01em] outline-none" value={node.data.title ?? def.label} onChange={(e) => st().setTitle(node.id, e.target.value === def.label ? '' : e.target.value)} />
          <div className="mt-1 flex flex-wrap gap-1">
            <span className={`tag ${def.support === 'native' ? 'on' : def.support === 'azure' ? 'info' : def.support === 'conceptual' ? 'warn' : 'danger'}`}>{SUPPORT_LABEL[def.support]}</span>
            <span className="tag">{def.category}</span>
          </div>
        </div>
        <button className="btn btn-ghost btn-icon" title="Duplicate" onClick={() => st().duplicateNode(node.id)}><Copy size={14} /></button>
        <button className="btn btn-ghost btn-icon hover:!text-danger" title="Delete" onClick={() => st().removeNodes([node.id])}><Trash size={14} /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {def.supportNote && <div className={`mx-4 mt-3 rounded-lg border px-3 py-2 text-[12px] ${def.support === 'unsupported' ? 'border-danger/30 text-danger-text' : def.support === 'conceptual' ? 'border-warn/30 text-warn' : 'border-line text-muted'}`}>{def.supportNote}</div>}
        {issues.length > 0 && (
          <Section title={`Validation (${issues.length})`}>
            <ul className="space-y-1">
              {issues.map((i) => (
                <li key={i.id} className={`text-[12px] leading-[1.45] ${i.severity === 'error' ? 'text-danger-text' : i.severity === 'warning' ? 'text-warn' : 'text-info'}`}>• {i.message}</li>
              ))}
            </ul>
          </Section>
        )}
        <Section title="Configuration">
          {def.fields.length === 0 && <div className="text-faint">No settings.</div>}
          <div className="space-y-3">
            {def.fields.filter((f) => !f.showIf || f.showIf(c)).map((f) => (
              <FieldEditor key={f.key} field={f} value={c[f.key]} onChange={(v) => set(f.key, v)} error={issues.find((i) => i.field === f.key && i.severity === 'error')?.message} nodeId={node.id} />
            ))}
          </div>
          {node.data.kind === 'api.dynamic' && (
            <div className="mt-3 rounded-lg border border-line p-2.5 text-[11.5px] text-faint">
              <div className="label mb-1">Built-in variables</div>
              {BUILTIN_VARIABLES.map((b) => <div key={b.name} className="font-mono"><span className="text-muted">{`{${b.name}}`}</span> <span>· {b.scope}</span></div>)}
            </div>
          )}
        </Section>
        <ExtraEditor node={node} />
        {preview && (
          <Section title={`Preview · ${preview.label}`}>
            <div className="h-[220px] overflow-hidden rounded-lg border border-line"><CodeEditor value={preview.text} language={preview.language} readOnly /></div>
          </Section>
        )}
        <Section title="Documentation" right={<a className="inline-flex items-center gap-1 text-[11.5px] text-muted hover:text-text" href={def.docUrl} target="_blank" rel="noreferrer">Microsoft Learn <ExternalLink size={11} /></a>}>
          <p className="flex gap-2 text-[12.5px] leading-[1.55] text-muted"><BookOpen size={14} className="mt-0.5 shrink-0 text-faint" />{def.docs}</p>
        </Section>
      </div>
    </div>
  );
}

function ExtraEditor({ node }: { node: GraphNode }) {
  const setExtra = useStore((s) => s.setExtra);
  const [text, setText] = useState(() => (node.data.extra ? JSON.stringify(node.data.extra, null, 2) : ''));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setText(node.data.extra ? JSON.stringify(node.data.extra, null, 2) : ''), [node.id]); // eslint-disable-line
  if (!node.data.extra && !text) return null;
  return (
    <Section title="Preserved imported properties" right={<button className="btn btn-ghost btn-sm" onClick={() => { setExtra(node.id, undefined); setText(''); }}><X size={12} /> Discard</button>}>
      <p className="mb-2 text-[11.5px] text-faint">Imported properties the builder cannot represent visually. They are merged into the export unchanged.</p>
      <div className="h-[140px] overflow-hidden rounded-lg border border-line">
        <CodeEditor value={text} language="json" onChange={(v) => {
          setText(v);
          try { const parsed = v.trim() ? JSON.parse(v) : undefined; setErr(null); setExtra(node.id, parsed); } catch (e) { setErr((e as Error).message); }
        }} />
      </div>
      {err && <div className="mt-1 text-[11.5px] text-danger-text">{err}</div>}
    </Section>
  );
}

function FieldEditor({ field: f, value, onChange, error, nodeId }: { field: FieldDef; value: ConfigValue; onChange: (v: ConfigValue) => void; error?: string; nodeId: string }) {
  const required = typeof f.required === 'function' ? undefined : f.required;
  const s = typeof value === 'string' ? value : value == null ? '' : String(value);
  switch (f.type) {
    case 'boolean':
      return (
        <label className="flex cursor-pointer items-start gap-2.5">
          <input type="checkbox" className="mt-0.5 accent-[#3dffa2]" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
          <span><span className="text-[12.5px]">{f.label}</span>{f.help && <span className="block text-[11.5px] text-faint">{f.help}</span>}</span>
        </label>
      );
    case 'select':
      return (
        <Labeled label={f.label} help={f.help} required={required} error={error}>
          <select className="input" value={s} onChange={(e) => onChange(e.target.value)}>
            {f.options!.map((o) => <option key={o} value={o}>{o || '(default)'}</option>)}
          </select>
        </Labeled>
      );
    case 'number':
      return (
        <Labeled label={f.label} help={f.help} required={required} error={error}>
          <input className={`input mono ${error ? 'invalid' : ''}`} type="number" min={f.min} max={f.max} value={s} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
        </Labeled>
      );
    case 'textarea':
      return <Labeled label={f.label} help={f.help} required={required} error={error}><textarea className="input" rows={4} value={s} onChange={(e) => onChange(e.target.value)} /></Labeled>;
    case 'code':
      return (
        <Labeled label={f.label} help={f.help} required={required} error={error}>
          <div className="h-[180px] overflow-hidden rounded-lg border border-line-2"><CodeEditor value={s} language={f.language ?? 'json'} onChange={(v) => onChange(v)} /></div>
        </Labeled>
      );
    case 'param':
      return (
        <Labeled label={f.label} required={required} error={error} help={f.help ?? 'Deployment parameter name. The value is entered on the Sentinel connector page.'}>
          <div className="relative">
            <Lock size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-accent" />
            <input className={`input mono !pl-7 ${error ? 'invalid' : ''}`} value={s} onChange={(e) => onChange(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))} />
          </div>
        </Labeled>
      );
    case 'kv':
      return <Labeled label={f.label} help={f.help} error={error}><KvEditor value={Array.isArray(value) ? (value as KV[]) : []} onChange={onChange} /></Labeled>;
    case 'list':
      return <Labeled label={f.label} help={f.help} required={required} error={error}><ListEditor value={Array.isArray(value) ? (value as string[]) : []} onChange={onChange} mono={f.jsonPath} /></Labeled>;
    case 'uiparams':
      return <Labeled label={f.label} help={f.help}><UiParamsEditor value={Array.isArray(value) ? (value as UiParam[]) : []} onChange={onChange} /></Labeled>;
    case 'mapping':
      return <Labeled label={f.label} help="source path → column name, with destination type"><MappingEditor value={Array.isArray(value) ? (value as SchemaRow[]) : []} onChange={onChange} /></Labeled>;
    case 'schema':
      return <SchemaSummary rows={Array.isArray(value) ? (value as SchemaRow[]) : []} nodeId={nodeId} />;
    default:
      return (
        <Labeled label={f.label} help={f.help} required={required} error={error}>
          <input className={`input ${f.jsonPath || /endpoint|url|uri|name|path/i.test(f.key) ? 'mono' : ''} ${error ? 'invalid' : ''}`} placeholder={f.placeholder} value={s} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
        </Labeled>
      );
  }
}

function RowButtons({ onAdd, label }: { onAdd: () => void; label: string }) {
  return <button type="button" className="btn btn-ghost btn-sm mt-1 !px-1.5" onClick={onAdd}><Plus size={12} /> {label}</button>;
}

function KvEditor({ value, onChange }: { value: KV[]; onChange: (v: KV[]) => void }) {
  const upd = (i: number, patch: Partial<KV>) => onChange(value.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-1.5">
      {value.map((row, i) => (
        <div key={i} className="flex gap-1.5">
          <input className="input mono" placeholder="key" value={row.key} onChange={(e) => upd(i, { key: e.target.value })} />
          <input className="input mono" placeholder="value" value={row.value} onChange={(e) => upd(i, { value: e.target.value })} />
          <button type="button" className="btn btn-ghost btn-icon shrink-0" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove"><X size={13} /></button>
        </div>
      ))}
      <RowButtons label="Add" onAdd={() => onChange([...value, { key: '', value: '' }])} />
    </div>
  );
}

function ListEditor({ value, onChange, mono }: { value: string[]; onChange: (v: string[]) => void; mono?: boolean }) {
  return (
    <div className="space-y-1.5">
      {value.map((row, i) => (
        <div key={i} className="flex gap-1.5">
          <input className={`input ${mono ? 'mono' : ''}`} value={row} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))} />
          <button type="button" className="btn btn-ghost btn-icon shrink-0" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove"><X size={13} /></button>
        </div>
      ))}
      <RowButtons label="Add" onAdd={() => onChange([...value, mono ? '$.' : ''])} />
    </div>
  );
}

function UiParamsEditor({ value, onChange }: { value: UiParam[]; onChange: (v: UiParam[]) => void }) {
  const upd = (i: number, patch: Partial<UiParam>) => onChange(value.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-2">
      {value.map((p, i) => (
        <div key={i} className="rounded-lg border border-line p-2">
          <div className="flex gap-1.5">
            <input className="input mono" placeholder="name" value={p.name} onChange={(e) => upd(i, { name: e.target.value.replace(/[^A-Za-z0-9_]/g, '') })} />
            <select className="input !w-[110px]" value={p.kind} onChange={(e) => upd(i, { kind: e.target.value as UiParam['kind'] })}>
              {['text', 'password', 'number', 'email'].map((k) => <option key={k}>{k}</option>)}
            </select>
            <button type="button" className="btn btn-ghost btn-icon shrink-0" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove"><X size={13} /></button>
          </div>
          <div className="mt-1.5 flex gap-1.5">
            <input className="input" placeholder="label" value={p.label} onChange={(e) => upd(i, { label: e.target.value })} />
            <input className="input" placeholder="placeholder" value={p.placeholder ?? ''} onChange={(e) => upd(i, { placeholder: e.target.value })} />
          </div>
          <label className="mt-1.5 flex items-center gap-2 text-[12px] text-muted"><input type="checkbox" className="accent-[#3dffa2]" checked={p.required} onChange={(e) => upd(i, { required: e.target.checked })} /> required · use as <code className="font-mono text-text">{`{{${p.name || 'name'}}}`}</code></label>
        </div>
      ))}
      <RowButtons label="Add parameter" onAdd={() => onChange([...value, { name: '', label: '', kind: 'text', required: true }])} />
    </div>
  );
}

function MappingEditor({ value, onChange }: { value: SchemaRow[]; onChange: (v: SchemaRow[]) => void }) {
  const upd = (i: number, patch: Partial<SchemaRow>) => onChange(value.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-1.5">
      {value.map((m, i) => (
        <div key={i} className="flex gap-1.5">
          <input className="input mono" placeholder="source.path" value={m.source} onChange={(e) => upd(i, { source: e.target.value })} />
          <input className="input mono" placeholder="Column" value={m.name} onChange={(e) => upd(i, { name: e.target.value })} />
          <select className="input mono !w-[86px] shrink-0" value={m.type} onChange={(e) => upd(i, { type: e.target.value as ColumnType })}>{COLUMN_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <button type="button" className="btn btn-ghost btn-icon shrink-0" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove"><X size={13} /></button>
        </div>
      ))}
      <RowButtons label="Add mapping" onAdd={() => onChange([...value, { source: '', sourceType: 'string', name: '', type: 'string', include: true }])} />
    </div>
  );
}

function SchemaSummary({ rows }: { rows: SchemaRow[]; nodeId: string }) {
  const setView = useStore((s) => s.setView);
  const inc = rows.filter((r) => r.include !== false);
  return (
    <div>
      <div className="mb-1 text-[12px] text-muted">Columns ({inc.length})</div>
      <div className="max-h-[180px] overflow-y-auto rounded-lg border border-line">
        {inc.length ? (
          <table className="w-full font-mono text-[11px]">
            <tbody>
              {inc.map((r, i) => (
                <tr key={i} className="border-b border-line last:border-0"><td className="px-2 py-1 text-text">{r.name}</td><td className="px-2 py-1 text-faint">{r.type}</td><td className="truncate px-2 py-1 text-faint">{r.source}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <div className="p-2 text-[12px] text-faint">No columns. TimeGenerated is added automatically.</div>}
      </div>
      <button className="btn btn-sm mt-2" onClick={() => setView('schema')}><Table2 size={12} /> Open schema designer</button>
    </div>
  );
}
