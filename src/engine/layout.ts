// Auto-layout and auto-wiring for generated graphs (examples, imports, "tidy" action).

import type { CcfNodeData, GraphEdge, GraphNode, NodeKind } from '../model/types';
import { NODE_TYPE_MAP, canConnect } from '../registry/ccf';

export const uid = (p = 'n') => `${p}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;

const COLUMN: Partial<Record<NodeKind, number>> = {
  'api.endpoint': 1,
  'data.response': 3,
  'data.jsonpath': 3,
  'data.events': 3,
  'data.kql': 4,
  'data.fieldmap': 4,
  'data.timestamp': 4,
  'az.dcr': 5,
  'az.dce': 5,
  'az.table': 6,
  'az.instance': 6,
  'az.definition': 5,
  'az.ui': 4,
};

export function columnOf(kind: NodeKind): number {
  if (COLUMN[kind] !== undefined) return COLUMN[kind]!;
  if (kind.startsWith('auth.') || kind.startsWith('api.')) return 0;
  if (kind.startsWith('paging.')) return 2;
  return 3;
}

/** Main flow nodes sit on the top row; options stack below their target. */
const MAIN: NodeKind[] = ['api.endpoint', 'data.response', 'data.kql', 'az.dcr', 'az.table'];

export function layout(nodes: GraphNode[]): GraphNode[] {
  const colX = (c: number) => 40 + c * 300;
  const rows = new Map<number, number>();
  const sorted = [...nodes].sort((a, b) => rank(a.data.kind) - rank(b.data.kind));
  return sorted.map((n) => {
    const c = columnOf(n.data.kind);
    const r = rows.get(c) ?? 0;
    rows.set(c, r + 1);
    return { ...n, position: { x: colX(c), y: 60 + r * 150 + (MAIN.includes(n.data.kind) || n.data.kind.startsWith('auth.') || n.data.kind.startsWith('paging.') ? 0 : 20) } };
  });
}

function rank(k: NodeKind): number {
  if (k.startsWith('auth.')) return 0;
  if (MAIN.includes(k) || k.startsWith('paging.')) return 1;
  if (k === 'az.instance') return 3;
  return 2;
}

/** Connect nodes following the standard ingestion workflow. */
export function autoWire(nodes: GraphNode[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const find = (pred: (k: NodeKind) => boolean) => nodes.find((n) => pred(n.data.kind));
  const link = (a?: GraphNode, b?: GraphNode) => {
    if (a && b && canConnect(a.data.kind, b.data.kind) && !edges.some((e) => e.source === a.id && e.target === b.id)) edges.push({ id: uid('e'), source: a.id, target: b.id });
  };
  const auth = find((k) => k.startsWith('auth.'));
  const endpoint = find((k) => k === 'api.endpoint');
  const paging = find((k) => k.startsWith('paging.'));
  const response = find((k) => k === 'data.response');
  const kql = find((k) => k === 'data.kql');
  const dcr = find((k) => k === 'az.dcr');
  const dce = find((k) => k === 'az.dce');
  const table = find((k) => k === 'az.table');
  const ui = find((k) => k === 'az.ui');
  const def = find((k) => k === 'az.definition');
  const inst = find((k) => k === 'az.instance');
  link(auth, endpoint);
  for (const n of nodes) if (NODE_TYPE_MAP[n.data.kind].out === 'reqopt') link(n, endpoint);
  if (paging) { link(endpoint, paging); link(paging, response); } else link(endpoint, response);
  for (const n of nodes) if (NODE_TYPE_MAP[n.data.kind].out === 'respopt') link(n, response);
  for (const n of nodes) if (NODE_TYPE_MAP[n.data.kind].out === 'xformopt') link(n, kql);
  if (kql) { link(response, kql); link(kql, dcr); } else link(response, dcr);
  link(dce, dcr);
  link(dcr, table);
  link(dcr, inst);
  link(def, inst);
  link(ui, def);
  return edges;
}

export interface NodeSpec {
  kind: NodeKind;
  config?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  title?: string;
  /** Use the config exactly as given (no registry defaults). Used by the importer. */
  raw?: boolean;
}

export function makeNode(kind: NodeKind, config: Record<string, unknown> = {}, position = { x: 0, y: 0 }, raw = false): GraphNode {
  const def = NODE_TYPE_MAP[kind];
  const merged = raw ? { ...config } : { ...def.defaults, ...config };
  for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k];
  const data: CcfNodeData = { kind, config: structuredClone(merged) as CcfNodeData['config'] };
  return { id: uid(), type: 'ccf', position, data };
}

export function buildGraph(specs: NodeSpec[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes = specs.map((s) => {
    const n = makeNode(s.kind, s.config, undefined, s.raw);
    if (s.extra && Object.keys(s.extra).length) n.data.extra = s.extra;
    if (s.title) n.data.title = s.title;
    return n;
  });
  const laid = layout(nodes);
  return { nodes: laid, edges: autoWire(laid) };
}
