import { ArrowDown, ArrowUp, Check, Plus, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { findEventArrays, selectEvents } from '../engine/jsonpath';
import { computeSchema, resolve, splitPath, str } from '../engine/resolve';
import { inferSchema } from '../engine/schemaInfer';
import type { ColumnType, SchemaRow } from '../model/types';
import { COLUMN_TYPES, RESERVED_COLUMNS } from '../registry/ccf';
import { useStore } from '../store/project';
import { CodeEditor } from './CodeEditor';

const getPath = (obj: unknown, path: string): unknown => {
  let cur: unknown = obj;
  for (const seg of splitPath(path)) { if (cur && typeof cur === 'object') cur = (cur as Record<string, unknown>)[seg]; else return undefined; }
  return cur;
};

function coerce(v: unknown, t: ColumnType): string {
  if (v === undefined || v === null) return '';
  if (t === 'dynamic' || typeof v === 'object') return JSON.stringify(v);
  if (t === 'datetime') { const d = new Date(typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : String(v)); return isNaN(d.getTime()) ? '(invalid)' : d.toISOString(); }
  return String(v);
}

export function SchemaDesigner() {
  const project = useStore((s) => s.project);
  const sampleEvents = useStore((s) => s.sampleEvents);
  const st = useStore.getState;
  const tableNode = project.nodes.find((n) => n.data.kind === 'az.table');
  const kqlNode = project.nodes.find((n) => n.data.kind === 'data.kql');
  const tsNode = project.nodes.find((n) => n.data.kind === 'data.timestamp');
  const saved = (Array.isArray(tableNode?.data.config.schema) ? tableNode!.data.config.schema : []) as SchemaRow[];

  const [rows, setRows] = useState<SchemaRow[]>(saved);
  const [tableName, setTableName] = useState(str(tableNode?.data.config.tableName) || `${project.meta.name}_CL`);
  const [paste, setPaste] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [eventsPath, setEventsPath] = useState('$');
  const [flatten, setFlatten] = useState(1);
  const [tsFormat, setTsFormat] = useState<string>(str(tsNode?.data.config.format) || 'iso8601');
  const [events, setEvents] = useState<unknown[]>(sampleEvents ?? []);

  useEffect(() => { if (sampleEvents?.length) { setEvents(sampleEvents); setRows(inferSchema(sampleEvents, { flattenDepth: flatten })); } }, [sampleEvents]); // eslint-disable-line

  const dirty = JSON.stringify(rows) !== JSON.stringify(saved) || tableName !== str(tableNode?.data.config.tableName);
  const tgRow = rows.find((r) => r.name === 'TimeGenerated');
  const dataRows = rows.filter((r) => r.name !== 'TimeGenerated');

  const loadPaste = () => {
    setPasteError(null);
    try {
      const data = JSON.parse(paste);
      let evs: unknown[];
      if (eventsPath !== '$') evs = selectEvents(data, eventsPath);
      else if (Array.isArray(data)) evs = data;
      else { const c = findEventArrays(data)[0]; evs = c ? selectEvents(data, c.path) : [data]; if (c) setEventsPath(c.path); }
      if (!evs.length) throw new Error(`No events at ${eventsPath}`);
      setEvents(evs);
      setRows(inferSchema(evs, { flattenDepth: flatten }));
    } catch (e) { setPasteError((e as Error).message); }
  };

  const preview = useMemo(() => {
    const draft = { ...project, nodes: project.nodes.map((n) => (n.id === tableNode?.id ? { ...n, data: { ...n.data, config: { ...n.data.config, schema: rows, tableName } } } : n.data.kind === 'data.timestamp' ? { ...n, data: { ...n.data, config: { ...n.data.config, sourceField: tgRow?.source ?? '', format: tsFormat } } } : n)) };
    return computeSchema(resolve(draft));
  }, [project, rows, tableName, tgRow, tsFormat, tableNode]);

  const upd = (i: number, patch: Partial<SchemaRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= rows.length) return; const c = [...rows]; [c[i], c[j]] = [c[j], c[i]]; setRows(c); };
  const sources = [...new Set(rows.map((r) => r.source).filter(Boolean))];

  const setTimeGenerated = (source: string) => {
    const rest = rows.filter((r) => r.name !== 'TimeGenerated');
    setRows(source ? [{ source, sourceType: tsFormat === 'iso8601' ? 'string' : 'long', name: 'TimeGenerated', type: 'datetime', include: true, description: 'Mapped from ' + source }, ...rest] : rest);
  };

  const apply = () => {
    st().applySchema(rows, tableName);
    const source = tgRow?.source ?? '';
    if (source && (tsFormat !== 'iso8601' || tsNode)) {
      const id = tsNode?.id ?? st().addNode('data.timestamp', undefined, true);
      st().updateConfig(id, { sourceField: source, format: tsFormat });
    }
  };

  const nameIssue = (r: SchemaRow, i: number) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(r.name)) return 'invalid name';
    if (RESERVED_COLUMNS.some((x) => x.toLowerCase() === r.name.toLowerCase())) return 'reserved';
    if (rows.some((x, j) => j !== i && x.include && x.name.toLowerCase() === r.name.toLowerCase())) return 'duplicate';
    return null;
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {dirty && (
        <div className="flex shrink-0 items-center gap-3 border-b border-warn/30 bg-warn/5 px-3 py-2 text-[12.5px] text-warn">
          <span className="flex-1">Changes here are a draft. The table and generated files update only after you apply them.</span>
          <button className="btn btn-sm btn-solid" onClick={apply}><Check size={12} /> Apply to table</button>
        </div>
      )}
    <div className="flex min-h-0 flex-1">
      <div className="flex w-[340px] shrink-0 flex-col border-r border-line bg-surface">
        <div className="border-b border-line p-3">
          <div className="label mb-2">Sample data</div>
          {sampleEvents?.length ? <div className="mb-2 text-[12px] text-muted">{sampleEvents.length} events captured from the API playground.</div> : <div className="mb-2 text-[12px] text-faint">Capture events in the API playground, or paste a sample response.</div>}
          <textarea className="input mono" rows={8} placeholder='{ "data": [ { "id": 1, "published": "2026-12-01T08:00:00Z" } ] }' value={paste} onChange={(e) => setPaste(e.target.value)} spellCheck={false} />
          <div className="mt-2 flex items-center gap-2">
            <input className="input mono" value={eventsPath} onChange={(e) => setEventsPath(e.target.value)} title="Event JSON path" />
            <select className="input !w-[130px]" value={flatten} onChange={(e) => setFlatten(Number(e.target.value))} title="Flatten nested objects">
              <option value={0}>keep nested</option><option value={1}>flatten 1 level</option><option value={2}>flatten 2 levels</option>
            </select>
          </div>
          <div className="mt-2 flex gap-2">
            <button className="btn btn-sm" disabled={!paste.trim()} onClick={loadPaste}><Sparkles size={12} /> Infer from paste</button>
            <button className="btn btn-sm" disabled={!events.length} onClick={() => setRows(inferSchema(events, { flattenDepth: flatten }))}>Re-infer</button>
          </div>
          {pasteError && <div className="mt-2 text-[12px] text-danger-text">{pasteError}</div>}
          <p className="mt-2 text-[11.5px] text-faint">Samples stay in memory and are not saved.</p>
        </div>
        <div className="border-b border-line p-3">
          <div className="label mb-2">Table</div>
          <input className="input mono" value={tableName} onChange={(e) => setTableName(e.target.value)} />
          {!/^[A-Za-z][A-Za-z0-9_]*_CL$/.test(tableName) && <div className="mt-1 text-[11.5px] text-danger-text">Must end with _CL and contain only letters, digits and underscores.</div>}
          <div className="label mb-2 mt-3">TimeGenerated</div>
          <div className="flex gap-2">
            <select className="input mono" value={tgRow?.source ?? ''} onChange={(e) => setTimeGenerated(e.target.value)}>
              <option value="">ingestion time (now())</option>
              {sources.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select className="input !w-[120px]" value={tsFormat} onChange={(e) => setTsFormat(e.target.value)}>
              <option value="iso8601">ISO 8601</option><option value="unixSeconds">Unix (s)</option><option value="unixMillis">Unix (ms)</option>
            </select>
          </div>
        </div>
        <div className="mt-auto border-t border-line p-3">
          <button className="btn btn-solid w-full justify-center" disabled={!dirty} onClick={apply}><Check size={14} /> {dirty ? 'Apply to table' : 'Applied'}</button>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="label">Source → destination mapping ({dataRows.filter((r) => r.include).length + 1} columns)</span>
            <button className="btn btn-sm" onClick={() => setRows([...rows, { source: '', sourceType: 'string', name: 'NewColumn', type: 'string', include: true }])}><Plus size={12} /> Column</button>
          </div>
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-bg">
              <tr className="text-left font-mono text-[11px] text-faint">
                <th className="w-8 px-2 py-1.5"></th><th className="px-2 py-1.5">Source path</th><th className="w-[96px] px-2 py-1.5">Source type</th><th className="px-2 py-1.5">Column</th><th className="w-[104px] px-2 py-1.5">Type</th><th className="px-2 py-1.5">Sample</th><th className="w-[84px]"></th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-y border-line bg-accent-dim/40">
                <td className="px-2 py-1"><input type="checkbox" checked disabled className="accent-[#3dffa2]" /></td>
                <td className="px-2 py-1 font-mono text-muted">{tgRow?.source || 'now()'}</td><td className="px-2 py-1 font-mono text-faint">{tsFormat}</td>
                <td className="px-2 py-1 font-mono text-accent">TimeGenerated</td><td className="px-2 py-1 font-mono text-faint">datetime</td>
                <td className="truncate px-2 py-1 font-mono text-faint">{events[0] && tgRow ? coerce(getPath(events[0], tgRow.source), 'datetime') : ''}</td><td />
              </tr>
              {rows.map((r, i) => r.name === 'TimeGenerated' ? null : (
                <tr key={i} className={`border-b border-line ${r.include ? '' : 'opacity-45'}`}>
                  <td className="px-2 py-1"><input type="checkbox" className="accent-[#3dffa2]" checked={r.include} onChange={(e) => upd(i, { include: e.target.checked })} /></td>
                  <td className="px-1 py-1"><input className="input mono !h-7" value={r.source} onChange={(e) => upd(i, { source: e.target.value })} placeholder="(computed)" /></td>
                  <td className="px-1 py-1"><select className="input mono !h-7" value={r.sourceType} onChange={(e) => upd(i, { sourceType: e.target.value as ColumnType })}>{COLUMN_TYPES.map((t) => <option key={t}>{t}</option>)}</select></td>
                  <td className="px-1 py-1">
                    <input className={`input mono !h-7 ${r.include && nameIssue(r, i) ? 'invalid' : ''}`} value={r.name} onChange={(e) => upd(i, { name: e.target.value })} title={nameIssue(r, i) ?? ''} />
                  </td>
                  <td className="px-1 py-1"><select className="input mono !h-7" value={r.type} onChange={(e) => upd(i, { type: e.target.value as ColumnType })}>{COLUMN_TYPES.map((t) => <option key={t}>{t}</option>)}</select></td>
                  <td className="max-w-[220px] truncate px-2 py-1 font-mono text-[11px] text-faint" title={events[0] ? coerce(getPath(events[0], r.source), r.type) : ''}>{events[0] && r.source ? coerce(getPath(events[0], r.source), r.type) : ''}</td>
                  <td className="whitespace-nowrap px-1 py-1 text-right">
                    <button className="btn btn-ghost btn-icon !h-6 !w-6" onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp size={12} /></button>
                    <button className="btn btn-ghost btn-icon !h-6 !w-6" onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown size={12} /></button>
                    <button className="btn btn-ghost btn-icon !h-6 !w-6" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove"><X size={12} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {events.length > 0 && (
            <div className="p-3">
              <div className="label mb-2">Sample data preview (first 5 events, after mapping)</div>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="font-mono text-[11px]">
                  <thead><tr>{preview.tableColumns.map((c) => <th key={c.name} className="whitespace-nowrap border-b border-line px-2 py-1 text-left font-medium text-faint">{c.name}</th>)}</tr></thead>
                  <tbody>
                    {events.slice(0, 5).map((ev, k) => (
                      <tr key={k} className="border-b border-line last:border-0">
                        {preview.tableColumns.map((c) => {
                          const row = c.name === 'TimeGenerated' ? tgRow : rows.find((r) => r.name === c.name);
                          const v = row?.source ? coerce(getPath(ev, row.source), c.type) : c.name === 'TimeGenerated' ? '(now)' : '';
                          return <td key={c.name} className="max-w-[220px] truncate whitespace-nowrap px-2 py-1 text-[#c3c7c5]" title={v}>{v}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-1 text-[11px] text-faint">Preview of the mapping; values are coerced locally and may differ slightly from DCR results. Event path {eventsPath} · {events.length} events.</div>
            </div>
          )}
        </div>
        <div className="flex h-[260px] shrink-0 flex-col border-t border-line">
          <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
            <span className="label">KQL transformation</span>
            {kqlNode ? (
              <div className="ml-2 flex gap-1">
                <button className="tab !py-0.5 !text-[12px]" aria-selected={kqlNode.data.config.mode !== 'custom'} onClick={() => st().updateConfig(kqlNode.id, { mode: 'auto' })}>Auto</button>
                <button className="tab !py-0.5 !text-[12px]" aria-selected={kqlNode.data.config.mode === 'custom'} onClick={() => st().updateConfig(kqlNode.id, { mode: 'custom', query: str(kqlNode.data.config.query) && kqlNode.data.config.mode === 'custom' ? str(kqlNode.data.config.query) : preview.kql })}>Custom</button>
              </div>
            ) : (
              <button className="btn btn-sm ml-2" onClick={() => st().addNode('data.kql', undefined, true)}><Plus size={12} /> Add KQL node to customize</button>
            )}
            <span className="ml-auto text-[11.5px] text-faint">Stream columns: {preview.streamColumns.map((c) => c.name).join(', ') || 'none'}</span>
          </div>
          <div className="min-h-0 flex-1">
            {kqlNode?.data.config.mode === 'custom' ? (
              <CodeEditor value={str(kqlNode.data.config.query)} language="kql" onChange={(v) => st().updateConfig(kqlNode.id, { query: v })} />
            ) : (
              <CodeEditor value={preview.kql} language="kql" readOnly />
            )}
          </div>
        </div>
      </div>
    </div>
    </div>
  );
}
