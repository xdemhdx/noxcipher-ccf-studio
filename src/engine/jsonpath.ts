// Minimal JSONPath support for the subset CCF connectors use:
//   $  .name  ['name']  ["name"]  [0]  [*]  .*  ..name
// Used for syntax validation, the playground and event-array detection.

export type Segment =
  | { t: 'prop'; name: string }
  | { t: 'index'; i: number }
  | { t: 'wild' }
  | { t: 'desc'; name: string | null };

export interface ParseResult {
  ok: boolean;
  error?: string;
  segments: Segment[];
}

export function parseJsonPath(path: string): ParseResult {
  const s = path.trim();
  if (!s.startsWith('$')) return { ok: false, error: 'JSONPath must start with "$"', segments: [] };
  const segs: Segment[] = [];
  let i = 1;
  const ident = /^[A-Za-z_@$][\w@$-]*/;
  while (i < s.length) {
    const rest = s.slice(i);
    if (rest.startsWith('..')) {
      i += 2;
      if (s[i] === '*') { segs.push({ t: 'desc', name: null }); i++; continue; }
      const m = ident.exec(s.slice(i));
      if (!m) return { ok: false, error: `Expected a name after ".." at position ${i}`, segments: [] };
      segs.push({ t: 'desc', name: m[0] });
      i += m[0].length;
    } else if (rest.startsWith('.')) {
      i += 1;
      if (s[i] === '*') { segs.push({ t: 'wild' }); i++; continue; }
      const m = ident.exec(s.slice(i));
      if (!m) return { ok: false, error: `Expected a property name at position ${i}`, segments: [] };
      segs.push({ t: 'prop', name: m[0] });
      i += m[0].length;
    } else if (rest.startsWith('[')) {
      const close = findClose(s, i);
      if (close < 0) return { ok: false, error: `Unclosed "[" at position ${i}`, segments: [] };
      const inner = s.slice(i + 1, close).trim();
      if (inner === '*') segs.push({ t: 'wild' });
      else if (/^-?\d+$/.test(inner)) segs.push({ t: 'index', i: parseInt(inner, 10) });
      else if (/^'(?:[^'\\]|\\.)*'$/.test(inner) || /^"(?:[^"\\]|\\.)*"$/.test(inner)) segs.push({ t: 'prop', name: inner.slice(1, -1) });
      else if (inner.startsWith('?(')) return { ok: false, error: 'Filter expressions are not supported by this checker; verify against the API', segments: [] };
      else return { ok: false, error: `Invalid bracket expression "[${inner}]"`, segments: [] };
      i = close + 1;
    } else {
      return { ok: false, error: `Unexpected "${s[i]}" at position ${i}`, segments: [] };
    }
  }
  return { ok: true, segments: segs };
}

function findClose(s: string, start: number): number {
  let quote: string | null = null;
  for (let j = start + 1; j < s.length; j++) {
    const c = s[j];
    if (quote) { if (c === '\\') j++; else if (c === quote) quote = null; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === ']') return j;
  }
  return -1;
}

export function evaluateJsonPath(data: unknown, path: string): unknown[] {
  const p = parseJsonPath(path);
  if (!p.ok) return [];
  let cur: unknown[] = [data];
  for (const seg of p.segments) {
    const next: unknown[] = [];
    for (const v of cur) {
      if (seg.t === 'prop') {
        if (v && typeof v === 'object' && !Array.isArray(v) && seg.name in (v as object)) next.push((v as Record<string, unknown>)[seg.name]);
      } else if (seg.t === 'index') {
        if (Array.isArray(v)) { const idx = seg.i < 0 ? v.length + seg.i : seg.i; if (idx >= 0 && idx < v.length) next.push(v[idx]); }
      } else if (seg.t === 'wild') {
        if (Array.isArray(v)) next.push(...v);
        else if (v && typeof v === 'object') next.push(...Object.values(v));
      } else {
        collectDesc(v, seg.name, next);
      }
    }
    cur = next;
  }
  return cur;
}

function collectDesc(v: unknown, name: string | null, out: unknown[]) {
  if (Array.isArray(v)) { for (const x of v) { if (name === null) out.push(x); collectDesc(x, name, out); } }
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (name === null || k === name) out.push(x);
      collectDesc(x, name, out);
    }
  }
}

/** Events CCF would ingest for one path: arrays are flattened into records. */
export function selectEvents(data: unknown, path: string): unknown[] {
  const hits = evaluateJsonPath(data, path);
  const out: unknown[] = [];
  for (const h of hits) { if (Array.isArray(h)) out.push(...h); else if (h !== undefined) out.push(h); }
  return out;
}

export interface ArrayCandidate {
  path: string;
  length: number;
  objectRatio: number;
  score: number;
}

const safeKey = (k: string) => (/^[A-Za-z_][\w]*$/.test(k) ? `.${k}` : `['${k.replace(/'/g, "\\'")}']`);

/** Find arrays of objects in a response and rank them as event-array candidates. */
export function findEventArrays(data: unknown, maxDepth = 6): ArrayCandidate[] {
  const out: ArrayCandidate[] = [];
  const walk = (v: unknown, path: string, depth: number) => {
    if (depth > maxDepth) return;
    if (Array.isArray(v)) {
      const objs = v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).length;
      const ratio = v.length ? objs / v.length : 0;
      const nameBonus = /(data|events?|items|value|results|records|logs|entries|hits)$/i.test(path) ? 5 : 0;
      out.push({ path, length: v.length, objectRatio: ratio, score: ratio * 10 + Math.min(v.length, 50) / 10 + nameBonus - depth });
      if (v.length && v[0] && typeof v[0] === 'object') walk(v[0], `${path}[0]`, depth + 1);
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) walk(x, path + safeKey(k), depth + 1);
    }
  };
  walk(data, '$', 0);
  return out.filter((c) => c.objectRatio > 0 && !c.path.includes('[0]')).sort((a, b) => b.score - a.score);
}
