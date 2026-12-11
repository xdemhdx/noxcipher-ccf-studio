import {
  Background, BackgroundVariant, Controls, MiniMap, ReactFlow, useReactFlow,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange, type IsValidConnection,
} from '@xyflow/react';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CcfNodeData, NodeKind } from '../model/types';
import { canConnect, nodeDef } from '../registry/ccf';
import { useDerived } from '../store/derived';
import { useStore } from '../store/project';
import { CcfNode } from './CcfNode';

const nodeTypes = { ccf: CcfNode };

const MISSING: { key: 'auth' | 'endpoint' | 'response' | 'dcr' | 'table'; kind: NodeKind; label: string }[] = [
  { key: 'auth', kind: 'auth.apikey', label: 'Authentication' },
  { key: 'endpoint', kind: 'api.endpoint', label: 'REST API endpoint' },
  { key: 'response', kind: 'data.response', label: 'Response extraction' },
  { key: 'dcr', kind: 'az.dcr', label: 'Data Collection Rule' },
  { key: 'table', kind: 'az.table', label: 'Log Analytics table' },
];

export function Canvas() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const { gen } = useDerived();
  const st = useStore.getState;
  const rf = useReactFlow();
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flash = (m: string) => { setToast(m); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(null), 2600); };

  // Re-fit when a different project is opened (example, import, new).
  useEffect(() => { const t = setTimeout(() => rf.fitView({ padding: 0.06, maxZoom: 1, duration: 200 }), 60); return () => clearTimeout(t); }, [project.id, rf]);

  const nodes: Node<CcfNodeData>[] = useMemo(
    () => project.nodes.map((n) => ({ id: n.id, type: 'ccf', position: n.position, data: n.data, selected: n.id === selectedId })),
    [project.nodes, selectedId],
  );
  const edges: Edge[] = useMemo(() => project.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, animated: false })), [project.edges]);

  const onNodesChange = useCallback((changes: Iterable<NodeChange<Node<CcfNodeData>>>) => {
    const moves: { id: string; position: { x: number; y: number } }[] = [];
    const removed: string[] = [];
    for (const c of changes) {
      if (c.type === 'position' && c.position) moves.push({ id: c.id, position: c.position });
      if (c.type === 'remove') removed.push(c.id);
      if (c.type === 'select' && c.selected) st().select(c.id);
    }
    if (moves.length) st().moveNodes(moves, false);
    if (removed.length) st().removeNodes(removed);
  }, [st]);

  const onEdgesChange = useCallback((changes: Iterable<EdgeChange>) => {
    const removed = [...changes].filter((c) => c.type === 'remove').map((c) => c.id);
    if (removed.length) st().removeEdges(removed);
  }, [st]);

  const onConnect = useCallback((c: Connection) => {
    const err = st().connect(c.source, c.target);
    if (err && err !== 'Already connected') flash(err);
  }, [st]);

  const isValidConnection: IsValidConnection = useCallback((c) => {
    const p = st().project;
    const s = p.nodes.find((n) => n.id === c.source);
    const t = p.nodes.find((n) => n.id === c.target);
    return !!s && !!t && canConnect(s.data.kind, t.data.kind);
  }, [st]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const kind = e.dataTransfer.getData('application/x-ccf-kind') as NodeKind;
    if (!kind) return;
    const pos = rf.screenToFlowPosition({ x: e.clientX - 116, y: e.clientY - 30 });
    st().addNode(kind, pos, true);
  }, [rf, st]);

  const missing = gen ? MISSING.filter((m) => !gen.resolved[m.key]) : [];

  return (
    <div className="relative h-full w-full" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }} onDrop={onDrop}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        onNodeDragStart={() => st().snapshot()}
        onPaneClick={() => st().select(null)}
        onNodeClick={(_, n) => st().select(n.id)}
        deleteKeyCode={['Delete', 'Backspace']}
        fitView
        fitViewOptions={{ padding: 0.06, maxZoom: 1 }}
        minZoom={0.2}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
        defaultEdgeOptions={{ type: 'smoothstep' }}
      >
        <Background variant={BackgroundVariant.Dots} gap={28} size={1} color="rgba(255,255,255,.09)" />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap pannable zoomable position="bottom-right" nodeColor={() => 'rgba(255,255,255,.18)'} maskColor="rgba(8,9,10,.7)" style={{ width: 160, height: 100 }} />
      </ReactFlow>

      {missing.length > 0 && (
        <div className="pointer-events-auto absolute left-3 top-3 max-w-[340px] rounded-[12px] border border-danger/30 bg-surface/95 p-3 backdrop-blur">
          <div className="label mb-2 !text-danger-text">Missing dependencies</div>
          <div className="flex flex-wrap gap-1.5">
            {missing.map((m) => (
              <button key={m.key} className="btn btn-sm" onClick={() => st().addNode(m.kind, undefined, true)} title={`Add ${nodeDef(m.kind).label}`}>
                <Plus size={12} /> {m.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {project.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="text-center text-muted">
            <div className="text-[22px] font-semibold tracking-[-0.03em] text-text">Empty canvas<span className="text-accent">.</span></div>
            <div className="mt-1">Drag components from the left, or open an example.</div>
          </div>
        </div>
      )}
      {toast && <div className="absolute left-1/2 top-3 -translate-x-1/2 rounded-lg border border-danger/40 bg-surface px-3 py-1.5 text-[12.5px] text-danger-text">{toast}</div>}
    </div>
  );
}
