import { Search } from 'lucide-react';
import { useState } from 'react';
import { CATEGORIES, NODE_TYPES, SUPPORT_LABEL } from '../registry/ccf';
import { useStore } from '../store/project';
import { NodeIcon } from './icons';

export function Palette() {
  const [q, setQ] = useState('');
  const addNode = useStore((s) => s.addNode);
  const setView = useStore((s) => s.setView);
  const filtered = NODE_TYPES.filter((n) => !q || (n.label + n.short + n.category).toLowerCase().includes(q.toLowerCase()));
  return (
    <aside className="flex h-full w-[236px] shrink-0 flex-col border-r border-line bg-surface">
      <div className="border-b border-line p-2.5">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input !pl-7" placeholder="Search components" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {CATEGORIES.map((cat) => {
          const items = filtered.filter((n) => n.category === cat);
          if (!items.length) return null;
          return (
            <div key={cat} className="mt-3">
              <div className="label px-1.5 pb-1.5">{cat}</div>
              {items.map((n) => (
                <div
                  key={n.kind}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData('application/x-ccf-kind', n.kind); e.dataTransfer.effectAllowed = 'move'; }}
                  onDoubleClick={() => { setView('canvas'); addNode(n.kind, undefined, true); }}
                  title={`${n.docs}\n\nDrag onto the canvas or double-click to add.`}
                  className="group flex cursor-grab items-center gap-2 rounded-lg border border-transparent px-1.5 py-[5px] hover:border-line hover:bg-surface-2 active:cursor-grabbing"
                >
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-line bg-panel text-muted group-hover:text-text"><NodeIcon name={n.icon} size={13} /></span>
                  <span className="min-w-0 flex-1 truncate text-[12.5px]">{n.label}</span>
                  {n.support === 'conceptual' && <span className="tag warn !px-1 !py-0" title={SUPPORT_LABEL.conceptual}>C</span>}
                  {n.support === 'unsupported' && <span className="tag danger !px-1 !py-0" title={SUPPORT_LABEL.unsupported}>N/A</span>}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="border-t border-line px-3 py-2 text-[11px] leading-[1.5] text-faint">
        <span className="tag warn !px-1 !py-0">C</span> conceptual, mapped to a native CCF setting · <span className="tag danger !px-1 !py-0">N/A</span> not supported by CCF
      </div>
    </aside>
  );
}
