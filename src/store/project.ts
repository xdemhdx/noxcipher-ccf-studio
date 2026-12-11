import { create } from 'zustand';
import type { CcfNodeData, ConfigValue, GraphEdge, GraphNode, NodeKind, Project, ProjectMeta, SchemaRow } from '../model/types';
import { canConnect, nodeDef } from '../registry/ccf';
import { autoWire, makeNode, uid, layout } from '../engine/layout';
import { blankProject } from '../examples';

export type View = 'canvas' | 'playground' | 'oauth' | 'schema';
export type NetMode = 'mock' | 'proxy' | 'direct';
export type BottomTab = 'validation' | 'code' | 'diagnostics';
export interface LogEntry { t: number; level: 'info' | 'warn' | 'error'; message: string }

const HISTORY_LIMIT = 100;

interface State {
  project: Project;
  past: Project[];
  future: Project[];
  lastCoalesce: { key: string; t: number } | null;
  selectedId: string | null;
  view: View;
  /** Request transport shared by the playground and the OAuth tester. Memory only, never persisted. */
  netMode: NetMode;
  proxyToken: string;
  /** Access token passed from the OAuth tester to the playground (consumed once). */
  handoffToken: string | null;
  bottomTab: BottomTab;
  bottomOpen: boolean;
  bottomHeight: number;
  artifactId: string;
  log: LogEntry[];
  /** Events captured in the playground (memory only, never persisted). */
  sampleEvents: unknown[] | null;
  saveState: 'idle' | 'saving' | 'saved' | 'error';

  setProject: (p: Project, label?: string) => void;
  commit: (fn: (p: Project) => Project, coalesceKey?: string) => void;
  updateMeta: (patch: Partial<ProjectMeta>) => void;
  updateConfig: (id: string, patch: Record<string, ConfigValue>, coalesceKey?: string) => void;
  setExtra: (id: string, extra: Record<string, unknown> | undefined) => void;
  setTitle: (id: string, title: string) => void;
  addNode: (kind: NodeKind, position?: { x: number; y: number }, autoConnect?: boolean) => string;
  duplicateNode: (id: string) => void;
  removeNodes: (ids: string[]) => void;
  connect: (source: string, target: string) => string | null;
  removeEdges: (ids: string[]) => void;
  moveNodes: (moves: { id: string; position: { x: number; y: number } }[], record: boolean) => void;
  snapshot: () => void;
  tidy: () => void;
  undo: () => void;
  redo: () => void;
  select: (id: string | null) => void;
  setView: (v: View) => void;
  setNet: (patch: Partial<Pick<State, 'netMode' | 'proxyToken' | 'handoffToken'>>) => void;
  setBottom: (tab: BottomTab | null, open?: boolean) => void;
  setBottomHeight: (h: number) => void;
  setArtifact: (id: string) => void;
  addLog: (level: LogEntry['level'], message: string) => void;
  setSampleEvents: (e: unknown[] | null) => void;
  setSaveState: (s: State['saveState']) => void;
  applySchema: (rows: SchemaRow[], tableName?: string) => void;
  /** Make sure endpoint -> response -> DCR -> table exists and wire nodes that have no connections yet. */
  ensureDataPath: () => void;
  /** Replace the workflow's auth node (or add one) with the given kind and settings. Returns its id. */
  setAuthNode: (kind: NodeKind, config: CcfNodeData['config']) => string;
}

const touch = (p: Project): Project => ({ ...p, updatedAt: new Date().toISOString() });
const mapNode = (p: Project, id: string, fn: (n: GraphNode) => GraphNode): Project => ({ ...p, nodes: p.nodes.map((n) => (n.id === id ? fn(n) : n)) });

export const useStore = create<State>((set, get) => ({
  project: blankProject(),
  past: [],
  future: [],
  lastCoalesce: null,
  selectedId: null,
  view: 'canvas',
  netMode: 'mock',
  proxyToken: '',
  handoffToken: null,
  bottomTab: 'validation',
  bottomOpen: true,
  bottomHeight: 220,
  artifactId: 'standalone',
  log: [],
  sampleEvents: null,
  saveState: 'idle',

  setProject: (p, label) => {
    const prev = get().project;
    set({ project: p, past: [...get().past, prev].slice(-HISTORY_LIMIT), future: [], selectedId: null, lastCoalesce: null });
    if (label) get().addLog('info', label);
  },

  commit: (fn, coalesceKey) => {
    const { project, past, lastCoalesce } = get();
    const next = touch(fn(project));
    const now = Date.now();
    const coalesce = coalesceKey && lastCoalesce && lastCoalesce.key === coalesceKey && now - lastCoalesce.t < 1200;
    set({
      project: next,
      past: coalesce ? past : [...past, project].slice(-HISTORY_LIMIT),
      future: [],
      lastCoalesce: coalesceKey ? { key: coalesceKey, t: now } : null,
    });
  },

  updateMeta: (patch) => get().commit((p) => ({ ...p, meta: { ...p.meta, ...patch } }), 'meta:' + Object.keys(patch).join(',')),

  updateConfig: (id, patch, coalesceKey) =>
    get().commit((p) => mapNode(p, id, (n) => ({ ...n, data: { ...n.data, config: { ...n.data.config, ...patch } } })), coalesceKey ?? `cfg:${id}:${Object.keys(patch).join(',')}`),

  setExtra: (id, extra) => get().commit((p) => mapNode(p, id, (n) => ({ ...n, data: { ...n.data, extra } })), `extra:${id}`),

  setTitle: (id, title) => get().commit((p) => mapNode(p, id, (n) => ({ ...n, data: { ...n.data, title: title || undefined } })), `title:${id}`),

  addNode: (kind, position, autoConnect = true) => {
    const p = get().project;
    const pos = position ?? { x: 120 + (p.nodes.length % 5) * 40, y: 120 + (p.nodes.length % 7) * 30 };
    const node = makeNode(kind, {}, pos);
    get().commit((proj) => {
      const nodes = [...proj.nodes, node];
      let edges = proj.edges;
      if (autoConnect) {
        // Only add edges that involve the new node and respect singleton slots.
        const proposal = autoWire(nodes).filter((e) => e.source === node.id || e.target === node.id);
        edges = [...edges, ...proposal.filter((e) => !edges.some((x) => x.source === e.source && x.target === e.target))];
      }
      return { ...proj, nodes, edges };
    });
    set({ selectedId: node.id });
    get().addLog('info', `Added ${nodeDef(kind).label}`);
    return node.id;
  },

  duplicateNode: (id) => {
    const n = get().project.nodes.find((x) => x.id === id);
    if (!n) return;
    const copy: GraphNode = { ...structuredClone(n), id: uid(), position: { x: n.position.x + 40, y: n.position.y + 40 } };
    get().commit((p) => ({ ...p, nodes: [...p.nodes, copy] }));
    set({ selectedId: copy.id });
  },

  removeNodes: (ids) => {
    if (!ids.length) return;
    get().commit((p) => ({ ...p, nodes: p.nodes.filter((n) => !ids.includes(n.id)), edges: p.edges.filter((e) => !ids.includes(e.source) && !ids.includes(e.target)) }));
    if (ids.includes(get().selectedId ?? '')) set({ selectedId: null });
  },

  connect: (source, target) => {
    const p = get().project;
    const s = p.nodes.find((n) => n.id === source);
    const t = p.nodes.find((n) => n.id === target);
    if (!s || !t) return 'Unknown node';
    if (!canConnect(s.data.kind, t.data.kind)) return `${nodeDef(s.data.kind).short} cannot connect to ${nodeDef(t.data.kind).short}`;
    if (p.edges.some((e) => e.source === source && e.target === target)) return 'Already connected';
    get().commit((proj) => ({ ...proj, edges: [...proj.edges, { id: uid('e'), source, target } as GraphEdge] }));
    return null;
  },

  removeEdges: (ids) => ids.length && get().commit((p) => ({ ...p, edges: p.edges.filter((e) => !ids.includes(e.id)) })),

  snapshot: () => set({ past: [...get().past, get().project].slice(-HISTORY_LIMIT), future: [], lastCoalesce: null }),

  moveNodes: (moves, record) => {
    const update = (p: Project) => ({ ...p, nodes: p.nodes.map((n) => { const m = moves.find((x) => x.id === n.id); return m ? { ...n, position: m.position } : n; }) });
    if (record) get().commit(update);
    else set({ project: update(get().project) });
  },

  tidy: () => get().commit((p) => ({ ...p, nodes: layout(p.nodes) })),

  undo: () => {
    const { past, project, future } = get();
    if (!past.length) return;
    set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future], lastCoalesce: null });
  },
  redo: () => {
    const { past, project, future } = get();
    if (!future.length) return;
    set({ project: future[0], future: future.slice(1), past: [...past, project], lastCoalesce: null });
  },

  select: (id) => set({ selectedId: id }),
  setNet: (patch) => set(patch),
  setView: (view) => set({ view }),
  setBottom: (tab, open = true) => set(tab ? { bottomTab: tab, bottomOpen: open } : { bottomOpen: open }),
  setBottomHeight: (h) => set({ bottomHeight: Math.max(120, Math.min(h, window.innerHeight - 220)) }),
  setArtifact: (artifactId) => set({ artifactId }),
  addLog: (level, message) => set({ log: [...get().log.slice(-299), { t: Date.now(), level, message }] }),
  setSampleEvents: (sampleEvents) => set({ sampleEvents }),
  setSaveState: (saveState) => set({ saveState }),

  setAuthNode: (kind, config) => {
    const existing = get().project.nodes.find((n) => n.data.kind.startsWith('auth.'));
    if (existing) {
      get().commit((p) => mapNode(p, existing.id, (n) => ({ ...n, data: { kind, config: { ...config }, title: undefined } })));
      get().addLog('info', `Authentication set to ${nodeDef(kind).label} from the OAuth tester`);
      return existing.id;
    }
    const id = get().addNode(kind, undefined, true);
    get().commit((p) => mapNode(p, id, (n) => ({ ...n, data: { ...n.data, config: { ...config } } })));
    get().addLog('info', `Added ${nodeDef(kind).label} from the OAuth tester`);
    return id;
  },

  ensureDataPath: () => {
    const added: string[] = [];
    // Orphans are taken before adding anything, so a new hub node cannot hide them.
    const start = get().project;
    const linked = new Set(start.edges.flatMap((e) => [e.source, e.target]));
    const orphans = new Set(start.nodes.filter((n) => !linked.has(n.id)).map((n) => n.id));
    for (const kind of ['data.response', 'az.dcr', 'az.table'] as NodeKind[]) {
      if (!get().project.nodes.some((n) => n.data.kind === kind)) { orphans.add(get().addNode(kind, undefined, false)); added.push(nodeDef(kind).label); }
    }
    const p = get().project;
    const fresh = autoWire(p.nodes).filter((e) => (orphans.has(e.source) || orphans.has(e.target)) && !p.edges.some((x) => x.source === e.source && x.target === e.target));
    if (fresh.length) get().commit((proj) => ({ ...proj, edges: [...proj.edges, ...fresh] }));
    if (added.length || fresh.length) get().addLog('info', `Completed the data path${added.length ? `: added ${added.join(', ')}` : ''}${fresh.length ? ` (${fresh.length} connection${fresh.length > 1 ? 's' : ''})` : ''}`);
  },

  applySchema: (rows, tableName) => {
    get().ensureDataPath();
    let p = get().project;
    let table = p.nodes.find((n) => n.data.kind === 'az.table');
    if (!table) {
      get().addNode('az.table');
      p = get().project;
      table = p.nodes.find((n) => n.data.kind === 'az.table')!;
    }
    const patch: CcfNodeData['config'] = { schema: rows };
    if (tableName) patch.tableName = tableName;
    get().updateConfig(table.id, patch, 'schema-apply');
    get().addLog('info', `Schema applied to ${tableName || 'table'} (${rows.filter((r) => r.include).length} columns)`);
  },
}));
