// Infer a Log Analytics schema from sample events.

import type { ColumnType, SchemaRow } from '../model/types';
import { RESERVED_COLUMNS } from '../registry/ccf';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TS_NAMES = /^(timestamp|time|ts|date|datetime|eventtime|event_time|created|created_at|createdat|published|occurred_at|@timestamp|logtime|time_generated)$/i;

export function inferType(v: unknown): ColumnType {
  if (v === null || v === undefined) return 'string';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return Number.isInteger(v) ? (Math.abs(v) > 2147483647 ? 'long' : 'int') : 'real';
  if (typeof v === 'string') {
    if (ISO_DATE.test(v)) return 'datetime';
    if (GUID.test(v)) return 'guid';
    return 'string';
  }
  return 'dynamic';
}

function merge(a: ColumnType | undefined, b: ColumnType): ColumnType {
  if (!a || a === b) return b;
  const nums: ColumnType[] = ['int', 'long', 'real'];
  if (nums.includes(a) && nums.includes(b)) return a === 'real' || b === 'real' ? 'real' : 'long';
  if (a === 'dynamic' || b === 'dynamic') return 'dynamic';
  return 'string';
}

/** Turn a source path into a valid column name: user.email -> UserEmail. */
export function columnName(path: string): string {
  const parts = path.split(/[^A-Za-z0-9]+/).filter(Boolean);
  let n = parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('');
  if (!n) n = 'Field';
  if (/^\d/.test(n)) n = 'F' + n;
  if (RESERVED_COLUMNS.some((r) => r.toLowerCase() === n.toLowerCase())) n = n + 'Value';
  return n.slice(0, 45);
}

export interface InferOptions {
  /** Flatten nested objects into dotted columns up to this depth (0 = keep objects as dynamic). */
  flattenDepth: number;
}

export function inferSchema(events: unknown[], opts: InferOptions = { flattenDepth: 1 }): SchemaRow[] {
  const types = new Map<string, ColumnType>();
  const order: string[] = [];
  const visit = (obj: Record<string, unknown>, prefix: string, depth: number) => {
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      const keyIsSimple = /^[A-Za-z_][\w]*$/.test(k);
      if (v && typeof v === 'object' && !Array.isArray(v) && depth < opts.flattenDepth && keyIsSimple && Object.keys(v).length <= 25) {
        visit(v as Record<string, unknown>, path, depth + 1);
        continue;
      }
      const p = keyIsSimple || !prefix ? path : `${prefix}['${k}']`;
      if (!types.has(p)) order.push(p);
      types.set(p, merge(types.get(p), inferType(v)));
    }
  };
  for (const e of events.slice(0, 200)) if (e && typeof e === 'object' && !Array.isArray(e)) visit(e as Record<string, unknown>, '', 0);

  const used = new Set<string>();
  const rows: SchemaRow[] = order.map((path) => {
    const t = types.get(path)!;
    let name = columnName(path);
    while (used.has(name.toLowerCase())) name = name + '_';
    used.add(name.toLowerCase());
    return { source: path, sourceType: t === 'datetime' || t === 'guid' ? 'string' : t, name, type: t, include: true };
  });

  // Pick a TimeGenerated source.
  const ts = rows.find((r) => r.type === 'datetime' && TS_NAMES.test(r.source.split('.').pop() ?? '')) ?? rows.find((r) => r.type === 'datetime');
  if (ts) rows.unshift({ source: ts.source, sourceType: 'string', name: 'TimeGenerated', type: 'datetime', include: true, description: 'Mapped from ' + ts.source });
  return rows;
}
