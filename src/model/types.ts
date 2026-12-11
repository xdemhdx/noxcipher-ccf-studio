// Core project model. Everything persisted is non-sensitive: secret values are never
// stored on nodes, only the *names* of the deployment parameters that will carry them.

export type PortType =
  | 'auth'
  | 'reqopt'
  | 'request'
  | 'paging'
  | 'respopt'
  | 'response'
  | 'xformopt'
  | 'stream'
  | 'dce'
  | 'dcr'
  | 'ui'
  | 'definition'
  | 'table'
  | 'instance';

export type NodeKind =
  | 'auth.basic'
  | 'auth.apikey'
  | 'auth.oauth2_cc'
  | 'auth.oauth2_code'
  | 'auth.oauth2_refresh'
  | 'auth.jwt'
  | 'auth.none'
  | 'api.endpoint'
  | 'api.method'
  | 'api.headers'
  | 'api.query'
  | 'api.body'
  | 'api.dynamic'
  | 'api.polling'
  | 'api.timewindow'
  | 'paging.nextUrl'
  | 'paging.token'
  | 'paging.cursor'
  | 'paging.offset'
  | 'paging.page'
  | 'paging.link'
  | 'data.response'
  | 'data.jsonpath'
  | 'data.events'
  | 'data.fieldmap'
  | 'data.timestamp'
  | 'data.kql'
  | 'az.table'
  | 'az.dcr'
  | 'az.dce'
  | 'az.definition'
  | 'az.instance'
  | 'az.ui';

export type KV = { key: string; value: string };

export type ColumnType = 'string' | 'int' | 'long' | 'real' | 'boolean' | 'datetime' | 'dynamic' | 'guid';

/** One row of the schema designer: source field -> destination column. */
export interface SchemaRow {
  /** Source path in the event, e.g. "user.email". Empty for computed columns. */
  source: string;
  sourceType: ColumnType;
  /** Destination column name in the custom table. */
  name: string;
  type: ColumnType;
  include: boolean;
  description?: string;
}

export interface UiParam {
  name: string;
  label: string;
  kind: 'text' | 'password' | 'number' | 'email';
  placeholder?: string;
  required: boolean;
}

export type ConfigValue = string | number | boolean | string[] | KV[] | SchemaRow[] | UiParam[] | null | undefined;

export interface CcfNodeData extends Record<string, unknown> {
  kind: NodeKind;
  /** Optional custom display label. */
  title?: string;
  config: Record<string, ConfigValue>;
  /**
   * Properties preserved from an imported connector that the visual model does not
   * represent. They are merged back into the generated object unchanged (round-trip).
   */
  extra?: Record<string, unknown>;
}

export interface GraphNode {
  id: string;
  type: 'ccf';
  position: { x: number; y: number };
  data: CcfNodeData;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
}

export interface ProjectMeta {
  /** Base identifier used to derive resource names. Letters and digits only. */
  name: string;
  displayName: string;
  version: string;
  author: string;
  description: string;
  /** Marks projects created from a built-in demonstration template. */
  demo?: boolean;
}

export interface Project {
  schemaVersion: 1;
  id: string;
  meta: ProjectMeta;
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Imported top-level resources the builder cannot model; kept verbatim for export. */
  preserved?: { label: string; value: unknown }[];
  updatedAt: string;
}

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  id: string;
  severity: Severity;
  code: string;
  message: string;
  nodeId?: string;
  field?: string;
}
