// ARM expression markers and depth-aware rendering.
//
// ARM evaluates any string that starts with "[" and ends with "]". A leading "[[" escapes it
// (one bracket is removed per evaluation). Content Hub solutions nest templates inside
// contentTemplates, so a value can pass through two deployments:
//   depth 1: a resource in the template being deployed
//   depth 2: a resource inside a contentTemplate's mainTemplate (deployed later by Sentinel)
// The generator builds neutral objects containing markers, then renders them for a depth.

export interface ExprMarker {
  $expr: string;
  /** Which evaluation pass resolves the expression (1 = outer template, 2 = nested). 0 = innermost available. */
  level: number;
  /** Placeholder used when rendering repository-style source files, e.g. "dataCollectionEndpoint". */
  ph?: string;
}
export interface ParamMarker {
  $param: string;
}
export interface ConcatMarker {
  $concat: (string | ParamMarker)[];
}
export type Marker = ExprMarker | ParamMarker | ConcatMarker;

export const expr = (e: string, level: number, ph?: string): ExprMarker => ({ $expr: e, level, ph });
export const param = (name: string): ParamMarker => ({ $param: name });

export function isMarker(v: unknown): v is Marker {
  return !!v && typeof v === 'object' && ('$expr' in v || '$param' in v || '$concat' in v);
}

export interface RenderCtx {
  /** Number of ARM evaluations the rendered value will pass through (0 = plain JSON). */
  depth: number;
  /** Evaluation level of connector deployment parameters. */
  paramLevel: number;
  /** Repository mode: parameters render as [[parameters('x')]] and expressions with ph as {{ph}}. */
  repo?: boolean;
}

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * An expression resolved by evaluation pass `level` needs one escape bracket for every
 * earlier pass (level 2 inside a contentTemplate -> "[[expr]").
 */
function wrap(e: string, level: number, _depth: number): string {
  const extra = Math.max(0, level - 1);
  return '['.repeat(extra) + '[' + e + ']';
}

export function looksLikeExpression(s: string): boolean {
  return s.startsWith('[') && s.endsWith(']');
}

export function escapeLiteral(s: string, depth: number): string {
  return depth > 0 && looksLikeExpression(s) ? '['.repeat(depth) + s : s;
}

function paramExpr(m: ParamMarker) {
  return `parameters(${q(m.$param)})`;
}

export function concatExpr(m: ConcatMarker): string {
  const parts = m.$concat.filter((p) => p !== '').map((p) => (typeof p === 'string' ? q(p) : paramExpr(p)));
  if (parts.length === 1) return parts[0];
  return `concat(${parts.join(', ')})`;
}

export function render(value: unknown, ctx: RenderCtx): unknown {
  if (typeof value === 'string') return escapeLiteral(value, ctx.depth);
  if (Array.isArray(value)) return value.map((v) => render(v, ctx));
  if (value && typeof value === 'object') {
    if ('$param' in value) {
      const m = value as ParamMarker;
      if (ctx.repo) return `[[${paramExpr(m)}]`;
      return wrap(paramExpr(m), ctx.paramLevel, ctx.depth);
    }
    if ('$concat' in value) {
      const m = value as ConcatMarker;
      if (ctx.repo) return `[[${concatExpr(m)}]`;
      return wrap(concatExpr(m), ctx.paramLevel, ctx.depth);
    }
    if ('$expr' in value) {
      const m = value as ExprMarker;
      if (ctx.repo && m.ph) return `{{${m.ph}}}`;
      const level = m.level === 0 ? ctx.paramLevel : m.level;
      return wrap(m.$expr, level, Math.max(ctx.depth, level));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = render(v, ctx);
    }
    return out;
  }
  return value;
}

/** Collect every parameters('x') name referenced in a rendered template subtree. */
export function referencedParameters(value: unknown, acc = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    const re = /parameters\('([^']+)'\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(value))) acc.add(m[1]);
  } else if (Array.isArray(value)) value.forEach((v) => referencedParameters(v, acc));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => referencedParameters(v, acc));
  return acc;
}

/**
 * Turn "https://{{domain}}/api" into a concat marker when it references declared
 * parameters. Undeclared placeholders are kept verbatim.
 */
export function templateString(s: string, declared: Set<string>): string | ConcatMarker {
  const re = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
  if (!re.test(s)) return s;
  re.lastIndex = 0;
  const parts: (string | ParamMarker)[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let used = false;
  while ((m = re.exec(s))) {
    if (!declared.has(m[1])) continue;
    used = true;
    if (m.index > last) parts.push(s.slice(last, m.index));
    parts.push(param(m[1]));
    last = m.index + m[0].length;
  }
  if (!used) return s;
  if (last < s.length) parts.push(s.slice(last));
  return { $concat: parts };
}

/** Find {{name}} placeholders in a string. */
export function placeholders(s: string): string[] {
  return [...s.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map((m) => m[1]);
}
