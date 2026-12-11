// Credential exposure detection and sanitization.

import type { GraphNode, Project } from '../model/types';

const SECRET_KEY = /(pass(word)?|secret|token|api[-_]?key|apikey|authorization|auth|credential|private[-_]?key|client[-_]?secret|x-api-key|bearer|session|cookie|signature|sas)/i;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/;
const BEARER = /\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{12,}/i;
const URL_CREDS = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i;
const KNOWN = [
  /\bAKIA[0-9A-Z]{16}\b/, // AWS access key id
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, // GitHub token
  /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/, // Slack
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk_(live|test)_[A-Za-z0-9]{16,}\b/,
];
const QUERY_SECRET = /[?&](api[-_]?key|apikey|token|access_token|key|secret|password|sig)=[^&{}\s]{6,}/i;

/** Values that are clearly placeholders or built-in variables, not secrets. */
function isPlaceholder(v: string): boolean {
  const t = v.trim();
  return (
    t === '' ||
    /^\{\{\s*\w+\s*\}\}$/.test(t) ||
    /^\{_\w+\}$/.test(t) ||
    /^\[+\s*parameters\(/.test(t) ||
    /^<[^>]+>$/.test(t) ||
    /^(application\/|text\/|multipart\/)/.test(t) ||
    /^(true|false|\d+)$/i.test(t) ||
    /^(Bearer|Basic|token|SSWS|Token)$/i.test(t)
  );
}

function highEntropy(v: string): boolean {
  const t = v.trim();
  if (t.length < 24 || /\s/.test(t)) return false;
  if (/^https?:\/\//i.test(t)) return false;
  const classes = [/[a-z]/, /[A-Z]/, /\d/].filter((r) => r.test(t)).length;
  if (classes < 3) return false;
  const freq = new Map<string, number>();
  for (const c of t) freq.set(c, (freq.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) { const p = n / t.length; h -= p * Math.log2(p); }
  return h > 3.8;
}

export interface SecretFinding {
  path: string;
  reason: string;
}

/** Inspect one key/value pair. */
export function looksSecret(key: string, value: string): string | null {
  if (typeof value !== 'string' || isPlaceholder(value)) return null;
  if (JWT.test(value)) return 'looks like a JWT';
  if (BEARER.test(value)) return 'contains a bearer/basic credential';
  if (URL_CREDS.test(value)) return 'URL contains user:password';
  if (QUERY_SECRET.test(value)) return 'URL query string contains a credential';
  for (const k of KNOWN) if (k.test(value)) return 'matches a known token format';
  const descriptiveKey = /(name|identifier|endpoint|jsonpath|path|url|uri|header|headers|type|prepend|paraname|label|placeholder|method|format)$/i.test(key);
  if (!descriptiveKey && SECRET_KEY.test(key) && value.trim().length >= 6 && !/^https?:\/\//i.test(value)) return `"${key}" has a literal value`;
  if (highEntropy(value)) return 'high-entropy string';
  return null;
}

export function scanForSecrets(value: unknown, path = '$', out: SecretFinding[] = [], key = ''): SecretFinding[] {
  if (typeof value === 'string') {
    const reason = looksSecret(key, value);
    if (reason) out.push({ path, reason });
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => {
      // Key/value rows: use the row key as the context key.
      if (v && typeof v === 'object' && 'key' in v && 'value' in v) scanForSecrets((v as { value: unknown }).value, `${path}[${i}]`, out, String((v as { key: unknown }).key));
      else scanForSecrets(v, `${path}[${i}]`, out, key);
    });
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) scanForSecrets(v, `${path}.${k}`, out, k);
  }
  return out;
}

/** Config keys that only ever hold parameter names (not values). */
const PARAM_NAME_KEYS = /Param$/;

export function nodeSecretFindings(n: GraphNode): SecretFinding[] {
  const findings: SecretFinding[] = [];
  for (const [k, v] of Object.entries(n.data.config)) {
    if (PARAM_NAME_KEYS.test(k)) continue;
    if (k === 'schema' || k === 'mappings' || k === 'params' || k === 'sampleQueries' || k === 'query') continue;
    scanForSecrets(v, k, findings, k);
  }
  if (n.data.extra) scanForSecrets(n.data.extra, 'extra', findings);
  return findings;
}

/**
 * Remove anything that looks like a credential before a project is persisted or exported.
 * Returns the sanitized copy and the number of values removed.
 */
export function sanitizeProject(p: Project): { project: Project; removed: number } {
  let removed = 0;
  const scrub = (value: unknown, key: string): unknown => {
    if (typeof value === 'string') {
      if (looksSecret(key, value)) { removed++; return ''; }
      return value;
    }
    if (Array.isArray(value)) return value.map((v) => (v && typeof v === 'object' && 'key' in v && 'value' in v ? { ...v, value: scrub((v as { value: unknown }).value, String((v as { key: unknown }).key)) } : scrub(v, key)));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k)]));
    return value;
  };
  const nodes = p.nodes.map((n) => {
    const config: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n.data.config)) {
      config[k] = PARAM_NAME_KEYS.test(k) || ['schema', 'mappings', 'params', 'query', 'sampleQueries'].includes(k) ? v : scrub(v, k);
    }
    return { ...n, data: { ...n.data, config: config as typeof n.data.config, extra: n.data.extra ? (scrub(n.data.extra, '') as Record<string, unknown>) : undefined } };
  });
  return { project: { ...p, nodes }, removed };
}
