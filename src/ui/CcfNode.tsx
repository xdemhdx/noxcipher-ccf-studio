import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { Copy, Trash } from 'lucide-react';
import { memo } from 'react';
import type { CcfNodeData } from '../model/types';
import { NODE_TYPES, SUPPORT_LABEL, nodeDef } from '../registry/ccf';
import { useDerived } from '../store/derived';
import { useStore } from '../store/project';
import { NodeIcon } from './icons';
import { nodeSummary } from './nodePreview';

const CONSUMED = new Set(NODE_TYPES.flatMap((t) => t.accepts));

function CcfNodeImpl({ id, data, selected }: NodeProps<Node<CcfNodeData>>) {
  const def = nodeDef(data.kind);
  const { byNode, gen } = useDerived();
  const issues = byNode.get(id) ?? [];
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const inactive = gen ? !gen.resolved.active.has(id) : false;
  const duplicate = useStore((s) => s.duplicateNode);
  const remove = useStore((s) => s.removeNodes);
  const status = errors ? 'error' : warnings ? 'warn' : 'ok';
  const dot = status === 'error' ? 'bg-danger' : status === 'warn' ? 'bg-warn' : 'bg-accent';
  const summary = nodeSummary({ id, type: 'ccf', position: { x: 0, y: 0 }, data });
  const supportTag = def.support === 'unsupported' ? 'danger' : def.support === 'conceptual' ? 'warn' : def.support === 'azure' ? 'info' : '';

  return (
    <div
      className={`group w-[232px] rounded-[12px] border bg-surface transition-colors ${selected ? 'border-accent/55' : errors ? 'border-danger/40' : 'border-line-2'} ${inactive ? 'opacity-55' : ''}`}
      title={inactive ? 'Not connected to the workflow' : undefined}
    >
      {def.accepts.length > 0 && <Handle type="target" position={Position.Left} />}
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="grid h-6 w-6 place-items-center rounded-md border border-line bg-surface-2 text-muted"><NodeIcon name={def.icon} size={13} /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-medium leading-tight">{data.title || def.label}</div>
          <div className="font-mono text-[10px] uppercase tracking-[.08em] text-faint">{def.category}</div>
        </div>
        <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${dot}`} title={`${errors} errors, ${warnings} warnings`} />
      </div>
      <div className="space-y-0.5 px-3 py-2 font-mono text-[11px] leading-[1.5] text-muted">
        {summary.length ? summary.map((l, i) => <div key={i} className="truncate">{l}</div>) : <div className="text-faint">no configuration</div>}
      </div>
      <div className="flex items-center gap-1.5 border-t border-line px-2 py-1.5">
        {supportTag ? <span className={`tag ${supportTag}`}>{SUPPORT_LABEL[def.support]}</span> : <span className="tag">{def.short}</span>}
        {inactive && <span className="tag warn">unconnected</span>}
        <div className="ml-auto flex opacity-0 transition-opacity group-hover:opacity-100">
          <button className="btn btn-ghost btn-sm !px-1.5 nodrag" title="Duplicate" onClick={(e) => { e.stopPropagation(); duplicate(id); }}><Copy size={12} /></button>
          <button className="btn btn-ghost btn-sm !px-1.5 nodrag hover:!text-danger" title="Delete" onClick={(e) => { e.stopPropagation(); remove([id]); }}><Trash size={12} /></button>
        </div>
      </div>
      {CONSUMED.has(def.out) && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

export const CcfNode = memo(CcfNodeImpl);
