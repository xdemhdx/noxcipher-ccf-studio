// Turns the visual graph into a resolved connector model: which nodes are active,
// which node fills each role, and the derived resource names.

import type { ColumnType, GraphNode, KV, NodeKind, Project, SchemaRow, UiParam } from '../model/types';
import { nodeDef } from '../registry/ccf';

export interface SecretParam {
  name: string;
  label: string;
  secure: boolean;
  /** UI control that collects it. */
  control: 'text' | 'password' | 'number' | 'email' | 'oauth';
}

export interface Resolved {
  project: Project;
  active: Set<string>;
  inactive: GraphNode[];
  /** Nodes per singleton group that appear more than once among active nodes. */
  duplicates: { group: string; nodes: GraphNode[] }[];
  auth?: GraphNode;
  endpoint?: GraphNode;
  method?: GraphNode;
  polling?: GraphNode;
  timewindow?: GraphNode;
  body?: GraphNode;
  headers: GraphNode[];
  query: GraphNode[];
  dynamic: GraphNode[];
  paging?: GraphNode;
  response?: GraphNode;
  status?: GraphNode;
  events?: GraphNode;
  fieldmaps: GraphNode[];
  timestamp?: GraphNode;
  kql?: GraphNode;
  dcr?: GraphNode;
  dce?: GraphNode;
  table?: GraphNode;
  ui?: GraphNode;
  definition?: GraphNode;
  instance?: GraphNode;
  names: {
    base: string;
    definition: string;
    instance: string;
    dcr: string;
    stream: string;
    table: string;
    dce: string;
    destination: string;
    title: string;
    publisher: string;
  };
  /** Every deployment parameter collected on the connector page. */
  params: SecretParam[];
  declaredParams: Set<string>;
}

export const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : v == null ? d : String(v));
export const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
export const kvs = (v: unknown): KV[] => (Array.isArray(v) ? (v as KV[]).filter((x) => x && typeof x === 'object' && 'key' in x && str(x.key).trim() !== '') : []);
export const list = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]).map((x) => str(x).trim()).filter(Boolean) : []);
export const kvObject = (v: unknown): Record<string, string> | undefined => {
  const items = kvs(v);
  if (!items.length) return undefined;
  return Object.fromEntries(items.map((x) => [x.key.trim(), str(x.value)]));
};

export function sanitizeBase(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9]/g, '');
  return cleaned || 'CustomConnector';
}

export function connectedComponents(nodes: GraphNode[], edges: { source: string; target: string }[]): Map<string, number> {
  const adj = new Map<string, string[]>();
  nodes.forEach((n) => adj.set(n.id, []));
  edges.forEach((e) => {
    adj.get(e.source)?.push(e.target);
    adj.get(e.target)?.push(e.source);
  });
  const comp = new Map<string, number>();
  let c = 0;
  for (const n of nodes) {
    if (comp.has(n.id)) continue;
    const stack = [n.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (comp.has(id)) continue;
      comp.set(id, c);
      for (const x of adj.get(id) ?? []) if (!comp.has(x)) stack.push(x);
    }
    c++;
  }
  return comp;
}

const ANCHORS: NodeKind[] = ['api.endpoint', 'az.dcr', 'az.instance'];

export function resolve(project: Project): Resolved {
  const { nodes, edges } = project;
  const comp = connectedComponents(nodes, edges);
  const anchorComps = new Set(nodes.filter((n) => ANCHORS.includes(n.data.kind)).map((n) => comp.get(n.id)!));
  // Active = every node in a connected component that contains an anchor (endpoint, DCR or connector).
  const active = new Set(nodes.filter((n) => anchorComps.has(comp.get(n.id)!)).map((n) => n.id));
  const act = nodes.filter((n) => active.has(n.id));
  const inactive = nodes.filter((n) => !active.has(n.id));

  const groups = new Map<string, GraphNode[]>();
  for (const n of act) {
    const g = nodeDef(n.data.kind).singletonGroup;
    if (!g) continue;
    groups.set(g, [...(groups.get(g) ?? []), n]);
  }
  const duplicates = [...groups.entries()].filter(([, v]) => v.length > 1).map(([group, v]) => ({ group, nodes: v }));
  const one = (g: string) => groups.get(g)?.[0];
  const many = (k: NodeKind) => act.filter((n) => n.data.kind === k);

  const meta = project.meta;
  const base = sanitizeBase(meta.name);
  const table = one('table');
  const dcr = one('dcr');
  const dce = one('dce');
  const definition = one('definition');
  const instance = one('instance');

  const tableNameRaw = str(table?.data.config.tableName).trim();
  const tableName = tableNameRaw || `${base}_CL`;
  const tableBase = tableName.replace(/_CL$/, '');

  const names = {
    base,
    table: tableName,
    definition: str(definition?.data.config.name).trim() || `${base}CCFDefinition`,
    instance: str(instance?.data.config.name).trim() || `${base}CCFPolling`,
    dcr: str(dcr?.data.config.name).trim() || `${base}DCR`,
    stream: str(dcr?.data.config.streamName).trim() || `Custom-${tableBase}`,
    dce: str(dce?.data.config.name).trim() || `${base}DCE`,
    destination: str(dcr?.data.config.destinationName).trim() || 'clv2ws1',
    title: str(definition?.data.config.title).trim() || meta.displayName || base,
    publisher: str(definition?.data.config.publisher).trim() || meta.author || 'Custom',
  };

  const auth = one('auth');
  const dynamic = many('api.dynamic');
  const params: SecretParam[] = [];
  const pushParam = (p: SecretParam) => {
    if (p.name && !params.some((x) => x.name === p.name)) params.push(p);
  };
  for (const d of dynamic) {
    for (const u of (Array.isArray(d.data.config.params) ? (d.data.config.params as UiParam[]) : [])) {
      if (!u?.name) continue;
      pushParam({ name: u.name, label: u.label || u.name, secure: u.kind === 'password', control: u.kind });
    }
  }
  if (auth) {
    const c = auth.data.config;
    switch (auth.data.kind) {
      case 'auth.basic':
      case 'auth.jwt':
        pushParam({ name: str(c.userNameParam), label: 'Username', secure: false, control: 'text' });
        pushParam({ name: str(c.passwordParam), label: 'Password', secure: true, control: 'password' });
        break;
      case 'auth.apikey':
        pushParam({ name: str(c.apiKeyParam), label: 'API key', secure: true, control: 'password' });
        break;
      case 'auth.oauth2_cc':
        pushParam({ name: str(c.clientIdParam), label: 'Client ID', secure: false, control: 'text' });
        pushParam({ name: str(c.clientSecretParam), label: 'Client secret', secure: true, control: 'password' });
        break;
      case 'auth.oauth2_code':
      case 'auth.oauth2_refresh':
        pushParam({ name: str(c.clientIdParam), label: 'Client ID', secure: false, control: 'oauth' });
        pushParam({ name: str(c.clientSecretParam), label: 'Client secret', secure: true, control: 'oauth' });
        pushParam({ name: str(c.authorizationCodeParam), label: 'Authorization code', secure: true, control: 'oauth' });
        break;
    }
  }

  return {
    project,
    active,
    inactive,
    duplicates,
    auth,
    endpoint: one('endpoint'),
    method: one('method'),
    polling: one('polling'),
    timewindow: one('timewindow'),
    body: one('template'),
    headers: many('api.headers'),
    query: many('api.query'),
    dynamic,
    paging: one('paging'),
    response: one('response'),
    status: one('status'),
    events: one('events'),
    fieldmaps: many('data.fieldmap'),
    timestamp: one('timestamp'),
    kql: one('kql'),
    dcr,
    dce,
    table,
    ui: one('ui'),
    definition,
    instance,
    names,
    params,
    declaredParams: new Set(params.map((p) => p.name)),
  };
}

// ---------------------------------------------------------------------------------------
// Schema: stream declaration, table columns and the transformation query
// ---------------------------------------------------------------------------------------

export interface ComputedSchema {
  rows: SchemaRow[];
  streamColumns: { name: string; type: ColumnType }[];
  tableColumns: { name: string; type: ColumnType; description?: string }[];
  timestamp: { source: string; format: string } | null;
  kql: string;
  custom: boolean;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const kqlName = (n: string) => (IDENT.test(n) ? n : `['${n.replace(/'/g, "\\'")}']`);
export const kqlPath = (path: string) => {
  const segs = splitPath(path);
  return segs.map((s, i) => (IDENT.test(s) ? (i === 0 ? s : `.${s}`) : `['${s.replace(/'/g, "\\'")}']`)).join('');
};

export function splitPath(path: string): string[] {
  // Supports a.b.c and a['b-c'] forms.
  const out: string[] = [];
  const re = /([^.[\]]+)|\['((?:[^'\\]|\\.)*)'\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(path))) out.push(m[1] ?? m[2]);
  return out;
}

const CONVERT: Record<ColumnType, string> = {
  string: 'tostring', int: 'toint', long: 'tolong', real: 'toreal', boolean: 'tobool',
  datetime: 'todatetime', dynamic: 'todynamic', guid: 'toguid',
};

export function computeSchema(r: Resolved): ComputedSchema {
  const base = (Array.isArray(r.table?.data.config.schema) ? (r.table!.data.config.schema as SchemaRow[]) : []).filter((x) => x && x.include !== false && x.name);
  const rows: SchemaRow[] = base.map((x) => ({ ...x }));
  for (const fm of r.fieldmaps) {
    const maps = Array.isArray(fm.data.config.mappings) ? (fm.data.config.mappings as SchemaRow[]) : [];
    for (const m of maps) {
      if (!m?.name || !m.source) continue;
      const idx = rows.findIndex((x) => x.name === m.name);
      const row: SchemaRow = { source: m.source, sourceType: m.sourceType ?? 'string', name: m.name, type: m.type ?? 'string', include: true };
      if (idx >= 0) rows[idx] = row; else rows.push(row);
    }
  }

  let timestamp: { source: string; format: string } | null = null;
  if (r.timestamp && str(r.timestamp.data.config.sourceField).trim()) {
    timestamp = { source: str(r.timestamp.data.config.sourceField).trim(), format: str(r.timestamp.data.config.format, 'iso8601') };
  } else {
    const tg = rows.find((x) => x.name === 'TimeGenerated' && x.source);
    if (tg) timestamp = { source: tg.source, format: tg.sourceType === 'long' || tg.sourceType === 'int' ? 'unixSeconds' : 'iso8601' };
  }
  const dataRows = rows.filter((x) => x.name !== 'TimeGenerated');

  // Stream declaration: top-level source fields.
  const stream = new Map<string, ColumnType>();
  const addStream = (path: string, type: ColumnType) => {
    const segs = splitPath(path);
    if (!segs.length) return;
    const top = segs[0];
    const t: ColumnType = segs.length > 1 ? 'dynamic' : type;
    const prev = stream.get(top);
    stream.set(top, prev && prev !== t ? 'dynamic' : t);
  };
  for (const x of dataRows) if (x.source) addStream(x.source, x.sourceType ?? x.type);
  if (timestamp) addStream(timestamp.source, timestamp.format === 'iso8601' ? 'string' : 'long');

  const tableColumns = [{ name: 'TimeGenerated', type: 'datetime' as ColumnType, description: 'Event time' }, ...dataRows.map((x) => ({ name: x.name, type: x.type, description: x.description }))];

  let tsExpr = 'now()';
  if (timestamp) {
    const p = kqlPath(timestamp.source);
    tsExpr = timestamp.format === 'unixSeconds' ? `unixtime_seconds_todatetime(tolong(${p}))` : timestamp.format === 'unixMillis' ? `unixtime_milliseconds_todatetime(tolong(${p}))` : `todatetime(${p})`;
  }
  const projections = ['TimeGenerated'];
  for (const x of dataRows) {
    if (!x.source) { projections.push(`${kqlName(x.name)} = ${CONVERT[x.type]}("")`); continue; }
    const segs = splitPath(x.source);
    const direct = segs.length === 1 && segs[0] === x.name && (x.sourceType ?? x.type) === x.type;
    projections.push(direct ? kqlName(x.name) : `${kqlName(x.name)} = ${CONVERT[x.type]}(${kqlPath(x.source)})`);
  }
  const auto = `source\n| extend TimeGenerated = ${tsExpr}\n| project\n    ${projections.join(',\n    ')}`;
  const custom = r.kql?.data.config.mode === 'custom';
  const kql = custom ? str(r.kql!.data.config.query).trim() || 'source' : auto;
  // Imported DCRs keep their original stream declaration when the KQL is custom.
  const imported = Array.isArray(r.dcr?.data.config.importedStreamColumns) ? (r.dcr!.data.config.importedStreamColumns as unknown as { name: string; type: ColumnType }[]) : [];
  const streamColumns = custom && imported.length ? imported : [...stream.entries()].map(([name, type]) => ({ name, type }));

  return { rows, streamColumns, tableColumns, timestamp, kql, custom };
}
