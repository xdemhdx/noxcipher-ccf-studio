// Import existing ARM templates, Content Hub packages and CCF connector JSON into a project.

import { z } from 'zod';
import type { ColumnType, KV, NodeKind, Project, SchemaRow, UiParam } from '../model/types';
import { DOCUMENTED_KEYS, OAUTH_REDIRECT_URI, RESOURCE_TYPES, nodeDef } from '../registry/ccf';
import { buildGraph, uid, type NodeSpec } from './layout';
import { looksSecret } from './secrets';

export interface ImportReport {
  project: Project;
  notes: { severity: 'info' | 'warning' | 'error'; message: string }[];
}

// ---------------------------------------------------------------------------------------
// Project file schema (zod)
// ---------------------------------------------------------------------------------------

const nodeSchema = z.object({
  id: z.string(),
  type: z.literal('ccf').default('ccf'),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z.object({ kind: z.string(), title: z.string().optional(), config: z.record(z.string(), z.any()), extra: z.record(z.string(), z.any()).optional() }),
});
export const projectSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  meta: z.object({ name: z.string(), displayName: z.string(), version: z.string(), author: z.string(), description: z.string(), demo: z.boolean().optional() }),
  nodes: z.array(nodeSchema),
  edges: z.array(z.object({ id: z.string(), source: z.string(), target: z.string() })),
  preserved: z.array(z.object({ label: z.string(), value: z.any() })).optional(),
  updatedAt: z.string(),
});

// ---------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const ci = (o: Obj, key: string): unknown => {
  const k = Object.keys(o).find((x) => x.toLowerCase() === key.toLowerCase());
  return k === undefined ? undefined : o[k];
};
/** Remove the given keys (case-insensitive) and return what is left. */
const rest = (o: Obj, keys: readonly string[]): Obj => {
  const lower = keys.map((k) => k.toLowerCase());
  return Object.fromEntries(Object.entries(o).filter(([k]) => !lower.includes(k.toLowerCase())));
};
const toKv = (v: unknown): KV[] => (isObj(v) ? Object.entries(v).map(([key, value]) => ({ key, value: unarmString(value) })) : []);

/** Extract a parameter name from "[[parameters('x')]", "[parameters('x')]" or "{{x}}". */
export function paramName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^\[+\s*parameters\('([^']+)'\)\s*\]$/.exec(v.trim()) ?? /^\{\{\s*(\w+)\s*\}\}$/.exec(v.trim());
  return m ? m[1] : null;
}

/** Convert ARM concat/parameter expressions back into "{{param}}" templates. */
export function unarmString(v: unknown): string {
  if (typeof v !== 'string') return v == null ? '' : String(v);
  const s = v.trim();
  const p = paramName(s);
  if (p) return `{{${p}}}`;
  const m = /^\[+\s*concat\((.*)\)\s*\]$/s.exec(s);
  if (m) {
    const parts: string[] = [];
    const re = /'((?:[^']|'')*)'|parameters\('([^']+)'\)/g;
    let x: RegExpExecArray | null;
    while ((x = re.exec(m[1]))) parts.push(x[1] !== undefined ? x[1].replace(/''/g, "'") : `{{${x[2]}}}`);
    if (parts.length) return parts.join('');
  }
  // Escaped literal: "[[foo]" -> "[foo]"
  if (/^\[\[/.test(s) && s.endsWith(']')) return s.replace(/^\[+/, '[');
  return s;
}

function shortName(name: unknown): string {
  const s = unarmString(name);
  const m = /Microsoft\.SecurityInsights\/'?,?\s*'?([A-Za-z0-9_-]+)/.exec(s);
  if (m) return m[1];
  const parts = s.split('/');
  return parts[parts.length - 1].replace(/[^A-Za-z0-9_-]/g, '');
}

interface Collected {
  connectors: Obj[];
  definitions: Obj[];
  dcrs: Obj[];
  tables: Obj[];
  dces: Obj[];
  others: { label: string; value: unknown }[];
}

const STRUCTURAL = [RESOURCE_TYPES.metadata, RESOURCE_TYPES.contentPackages, 'Microsoft.SecurityInsights/metadata'].map((x) => x.toLowerCase());

function collect(value: unknown, acc: Collected, depth = 0) {
  if (depth > 6) return;
  if (Array.isArray(value)) { value.forEach((v) => collect(v, acc, depth + 1)); return; }
  if (!isObj(value)) return;
  if (Array.isArray(value.resources)) { (value.resources as unknown[]).forEach((v) => collect(v, acc, depth + 1)); return; }
  const type = String(value.type ?? '').toLowerCase();
  const kind = String(value.kind ?? '');
  const props = isObj(value.properties) ? value.properties : undefined;
  if (kind === 'RestApiPoller' || type.endsWith('/dataconnectors') && kind === 'RestApiPoller') { acc.connectors.push(value); return; }
  if (type.endsWith('dataconnectordefinitions') || (props && isObj(props.connectorUiConfig))) { acc.definitions.push(value); return; }
  if (type === RESOURCE_TYPES.dcr.toLowerCase()) { acc.dcrs.push(value); return; }
  if (type === RESOURCE_TYPES.dce.toLowerCase()) { acc.dces.push(value); return; }
  if (type === RESOURCE_TYPES.tables.toLowerCase()) { acc.tables.push(value); return; }
  if (type.endsWith('/contenttemplates') && props && isObj(props.mainTemplate)) {
    const ck = String(props.contentKind ?? '');
    if (ck === 'DataConnector' || ck === 'ResourcesDataConnector') { collect(props.mainTemplate, acc, depth + 1); return; }
    acc.others.push({ label: `contentTemplate (${ck || 'unknown'})`, value });
    return;
  }
  if (STRUCTURAL.includes(type)) return;
  if (props && (isObj(props.auth) || isObj(props.request))) { acc.connectors.push(value); return; }
  if (isObj(value.auth) && isObj(value.request)) { acc.connectors.push({ kind: 'RestApiPoller', properties: value }); return; }
  if (type) acc.others.push({ label: String(value.type), value });
}

// ---------------------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------------------

export function importText(texts: string | string[]): ImportReport {
  const list = Array.isArray(texts) ? texts : [texts];
  const parsed: unknown[] = [];
  for (const t of list) {
    try { parsed.push(JSON.parse(t)); } catch (e) { throw new Error(`Not valid JSON: ${(e as Error).message}`); }
  }
  // A project file is imported as-is.
  if (parsed.length === 1 && isObj(parsed[0]) && parsed[0].schemaVersion === 1 && Array.isArray(parsed[0].nodes)) {
    const res = projectSchema.safeParse(parsed[0]);
    if (!res.success) throw new Error('Project file is invalid: ' + res.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    return { project: res.data as Project, notes: [{ severity: 'info', message: 'Project file imported.' }] };
  }
  return importObjects(parsed);
}

export function importObjects(values: unknown[]): ImportReport {
  const acc: Collected = { connectors: [], definitions: [], dcrs: [], tables: [], dces: [], others: [] };
  values.forEach((v) => collect(v, acc));
  const notes: ImportReport['notes'] = [];
  if (!acc.connectors.length && !acc.definitions.length && !acc.dcrs.length && !acc.tables.length) throw new Error('No CCF connector, connector definition, DCR or table was found in the file.');
  if (acc.connectors.length > 1) notes.push({ severity: 'warning', message: `${acc.connectors.length} connectors found; the first one is imported.` });

  const specs: NodeSpec[] = [];
  const uiParams: UiParam[] = [];
  let baseName = '';
  const conn = acc.connectors[0];
  const secretsRemoved: string[] = [];
  const secretOrParam = (v: unknown, fallback: string, label: string): string => {
    const p = paramName(v);
    if (p) return p;
    if (typeof v === 'string' && v && looksSecret(label, v) !== null) secretsRemoved.push(label);
    else if (typeof v === 'string' && v) secretsRemoved.push(label);
    return fallback;
  };

  if (conn) {
    const props = (isObj(conn.properties) ? conn.properties : {}) as Obj;
    baseName = shortName(conn.name).replace(/(CCF|CCP)?(Polling|Poller|Connector|Connections)?$/i, '');
    // ---- auth ----
    const auth = isObj(ci(props, 'auth')) ? (ci(props, 'auth') as Obj) : {};
    const type = String(ci(auth, 'type') ?? '');
    if (type === 'Basic') {
      specs.push({ kind: 'auth.basic', config: { userNameParam: secretOrParam(ci(auth, 'UserName'), 'username', 'UserName'), passwordParam: secretOrParam(ci(auth, 'Password'), 'password', 'Password') }, extra: rest(auth, DOCUMENTED_KEYS.authBasic) });
    } else if (type === 'APIKey') {
      specs.push({ kind: 'auth.apikey', config: { apiKeyParam: secretOrParam(ci(auth, 'ApiKey'), 'apiKey', 'ApiKey'), apiKeyName: ci(auth, 'ApiKeyName') ?? 'Authorization', apiKeyIdentifier: ci(auth, 'ApiKeyIdentifier') ?? 'token', isApiKeyInPostPayload: ci(auth, 'IsApiKeyInPostPayload') === true }, extra: rest(auth, DOCUMENTED_KEYS.authApiKey) });
    } else if (type === 'OAuth2') {
      const grant = String(ci(auth, 'GrantType') ?? 'client_credentials');
      const common = {
        tokenEndpoint: unarmString(ci(auth, 'TokenEndpoint')),
        clientIdParam: secretOrParam(ci(auth, 'ClientId'), 'clientId', 'ClientId'),
        clientSecretParam: secretOrParam(ci(auth, 'ClientSecret'), 'clientSecret', 'ClientSecret'),
        scope: ci(auth, 'Scope') ?? '',
        tokenEndpointHeaders: toKv(ci(auth, 'TokenEndpointHeaders')),
        tokenEndpointQueryParameters: toKv(ci(auth, 'TokenEndpointQueryParameters')),
      };
      if (grant === 'authorization_code') {
        specs.push({ kind: 'auth.oauth2_code', config: { ...common, authorizationEndpoint: unarmString(ci(auth, 'AuthorizationEndpoint')), authorizationCodeParam: secretOrParam(ci(auth, 'AuthorizationCode'), 'authorizationCode', 'AuthorizationCode'), redirectUri: ci(auth, 'RedirectUri') ?? ci(auth, 'RedirectionEndpoint') ?? OAUTH_REDIRECT_URI, authorizationEndpointHeaders: toKv(ci(auth, 'AuthorizationEndpointHeaders')), authorizationEndpointQueryParameters: toKv(ci(auth, 'AuthorizationEndpointQueryParameters')) }, extra: rest(auth, [...DOCUMENTED_KEYS.authOAuth2, 'RedirectionEndpoint']) });
      } else {
        specs.push({ kind: 'auth.oauth2_cc', config: common, extra: rest(auth, ['type', 'ClientId', 'ClientSecret', 'GrantType', 'TokenEndpoint', 'Scope', 'TokenEndpointHeaders', 'TokenEndpointQueryParameters']) });
      }
    } else if (type === 'JwtToken') {
      const u = ci(auth, 'UserName');
      const p = ci(auth, 'Password');
      specs.push({
        kind: 'auth.jwt',
        config: {
          tokenEndpoint: unarmString(ci(auth, 'TokenEndpoint')),
          userNameParam: secretOrParam(isObj(u) ? u.value : u, 'username', 'UserName'),
          passwordParam: secretOrParam(isObj(p) ? p.value : p, 'password', 'Password'),
          userNameKey: isObj(u) ? u.key ?? 'username' : 'username',
          passwordKey: isObj(p) ? p.key ?? 'password' : 'password',
          tokenEndpointHttpMethod: ci(auth, 'TokenEndpointHttpMethod') ?? '',
          isCredentialsInHeaders: ci(auth, 'IsCredentialsInHeaders') === true,
          isJsonRequest: ci(auth, 'IsJsonRequest') === true,
          jwtTokenJsonPath: ci(auth, 'JwtTokenJsonPath') ?? '',
          jwtTokenInResponseHeader: ci(auth, 'JwtTokenInResponseHeader') === true,
          jwtTokenHeaderName: ci(auth, 'JwtTokenHeaderName') ?? '',
          requestTimeoutInSeconds: ci(auth, 'RequestTimeoutInSeconds'),
          headers: toKv(ci(auth, 'Headers')),
        },
        extra: rest(auth, DOCUMENTED_KEYS.authJwt),
      });
    } else if (type) {
      notes.push({ severity: 'warning', message: `Auth type "${type}" is not documented for RestApiPoller; it is kept on the connector node as preserved JSON.` });
    }

    // ---- request ----
    const req = isObj(ci(props, 'request')) ? (ci(props, 'request') as Obj) : {};
    const endpoint = unarmString(ci(req, 'apiEndpoint'));
    const reqKnown = DOCUMENTED_KEYS.request.filter((k) => k !== 'rateLimitConfig');
    specs.push({ kind: 'api.endpoint', config: { apiEndpoint: endpoint }, extra: rest(req, reqKnown) });
    const method = String(ci(req, 'httpMethod') ?? '').toUpperCase();
    if (method) specs.push({ kind: 'api.method', config: { httpMethod: method === 'POST' ? 'POST' : 'GET', isPostPayloadJson: ci(req, 'isPostPayloadJson') === true } });
    if (isObj(ci(req, 'headers'))) specs.push({ kind: 'api.headers', config: { headers: toKv(ci(req, 'headers')) } });
    if (isObj(ci(req, 'queryParameters'))) specs.push({ kind: 'api.query', config: { queryParameters: toKv(ci(req, 'queryParameters')) } });
    const tpl = ci(req, 'queryParametersTemplate');
    if (tpl !== undefined) specs.push({ kind: 'api.body', config: { queryParametersTemplate: typeof tpl === 'string' ? unarmString(tpl) : JSON.stringify(tpl, null, 2) } });
    const pollKeys = ['queryWindowInMin', 'rateLimitQPS', 'paginatedCallsPerSecond', 'retryCount', 'timeoutInSeconds'];
    const poll: Obj = {};
    for (const k of pollKeys) if (ci(req, k) !== undefined) poll[k] = ci(req, k);
    if (Object.keys(poll).length) specs.push({ kind: 'api.polling', config: poll });
    const start = ci(req, 'startTimeAttributeName');
    const end = ci(req, 'endTimeAttributeName');
    const interval = ci(req, 'queryTimeIntervalAttributeName');
    if (start || end || interval || ci(req, 'queryTimeFormat')) {
      specs.push({
        kind: 'api.timewindow',
        config: {
          mode: interval ? 'interval' : end ? 'startEnd' : 'startOnly',
          startTimeAttributeName: start ?? '',
          endTimeAttributeName: end ?? '',
          queryTimeIntervalAttributeName: interval ?? '',
          queryTimeIntervalPrepend: ci(req, 'queryTimeIntervalPrepend') ?? '',
          queryTimeIntervalDelimiter: ci(req, 'queryTimeIntervalDelimiter') ?? '',
          queryTimeFormat: ci(req, 'queryTimeFormat') ?? '',
          initialCheckpointTimeUtc: ci(req, 'initialCheckpointTimeUtc') ?? '',
        },
      });
    }

    // ---- paging ----
    const paging = isObj(ci(props, 'paging')) ? (ci(props, 'paging') as Obj) : null;
    if (paging) {
      const pt = String(ci(paging, 'pagingType') ?? '');
      const kindMap: Record<string, NodeKind> = { NextPageUrl: 'paging.nextUrl', NextPageToken: 'paging.token', PersistentToken: 'paging.token', Offset: 'paging.offset', CountBasedPaging: 'paging.page', LinkHeader: 'paging.link', PersistentLinkHeader: 'paging.link' };
      const kind = kindMap[pt];
      if (!kind) notes.push({ severity: 'warning', message: `Paging type "${pt}" is not documented; it is preserved on the endpoint node.` });
      else {
        const fieldKeys = nodeDef(kind).fields.map((f) => f.key.toLowerCase());
        const cfg: Obj = { persistent: pt.startsWith('Persistent') };
        const extra: Obj = {};
        for (const [k, v] of Object.entries(paging)) {
          if (k.toLowerCase() === 'pagingtype') continue;
          const field = nodeDef(kind).fields.find((f) => f.key.toLowerCase() === k.toLowerCase());
          if (field && fieldKeys.includes(k.toLowerCase())) cfg[field.key] = field.type === 'kv' ? toKv(v) : v;
          else extra[k] = v;
        }
        specs.push({ kind, config: cfg, extra });
      }
    }

    // ---- response ----
    const resp = isObj(ci(props, 'response')) ? (ci(props, 'response') as Obj) : {};
    const respCfg: Obj = { format: ci(resp, 'format') ?? 'json' };
    for (const k of ['isGzipCompressed', 'compressionAlgo', 'convertChildPropertiesToArray', 'csvDelimiter', 'hasCsvHeader', 'hasCsvBoundary', 'csvEscape']) if (ci(resp, k) !== undefined) respCfg[k] = ci(resp, k);
    specs.push({ kind: 'data.response', config: respCfg, extra: rest(resp, DOCUMENTED_KEYS.response) });
    const paths = ci(resp, 'eventsJsonPaths');
    if (Array.isArray(paths)) specs.push({ kind: 'data.events', config: { eventsJsonPaths: paths.map(String) } });
    if (ci(resp, 'successStatusJsonPath') !== undefined) specs.push({ kind: 'data.jsonpath', config: { successStatusJsonPath: ci(resp, 'successStatusJsonPath'), successStatusValue: String(ci(resp, 'successStatusValue') ?? '') } });

    // ---- instance ----
    const dcrConfig = isObj(ci(props, 'dcrConfig')) ? (ci(props, 'dcrConfig') as Obj) : {};
    specs.push({ kind: 'az.instance', config: { name: shortName(conn.name) }, extra: rest(props, DOCUMENTED_KEYS.connectorProperties) });
    if (!acc.dcrs.length) specs.push({ kind: 'az.dcr', config: { name: '', streamName: String(ci(dcrConfig, 'streamName') ?? '') } });
    if (!acc.tables.length) specs.push({ kind: 'az.table', config: { tableName: String(ci(props, 'dataType') ?? '').endsWith('_CL') ? String(ci(props, 'dataType')) : '' } });
    if (!acc.definitions.length && ci(props, 'connectorDefinitionName')) specs.push({ kind: 'az.definition', config: { name: String(ci(props, 'connectorDefinitionName')) } });
  }

  // ---- definition / UI ----
  const def = acc.definitions[0];
  if (def) {
    const ui = ((def.properties as Obj)?.connectorUiConfig ?? {}) as Obj;
    specs.push({ kind: 'az.definition', config: { name: (typeof ui.id === 'string' && ui.id) || shortName(def.name), title: ui.title ?? '', publisher: ui.publisher ?? '', descriptionMarkdown: ui.descriptionMarkdown ?? '', logo: ui.logo ?? '' } });
    const steps = Array.isArray(ui.instructionSteps) ? (ui.instructionSteps as Obj[]) : [];
    const textboxes: Obj[] = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (isObj(v)) { if (v.type === 'Textbox' && isObj(v.parameters)) textboxes.push(v.parameters); Object.values(v).forEach(walk); }
    };
    walk(steps);
    const authParamNames = new Set(specs.filter((s) => s.kind.startsWith('auth.')).flatMap((s) => Object.entries(s.config ?? {}).filter(([k]) => k.endsWith('Param')).map(([, v]) => String(v))));
    for (const t of textboxes) {
      const name = String(t.name ?? '');
      if (!name || authParamNames.has(name)) continue;
      const kind = (['text', 'password', 'number', 'email'].includes(String(t.type)) ? t.type : 'text') as UiParam['kind'];
      uiParams.push({ name, label: String(t.label ?? name), kind, placeholder: String(t.placeholder ?? ''), required: isObj(t.validations) ? t.validations.required === true : true });
    }
    const samples = Array.isArray(ui.sampleQueries) ? (ui.sampleQueries as Obj[]).map((q) => ({ key: String(q.description ?? ''), value: String(q.query ?? '') })) : [];
    const customs = isObj(ui.permissions) && Array.isArray(ui.permissions.customs) ? (ui.permissions.customs as Obj[]).map((c) => ({ key: String(c.name ?? ''), value: String(c.description ?? '') })) : [];
    specs.push({
      kind: 'az.ui',
      config: {
        isPreview: isObj(ui.availability) ? ui.availability.isPreview !== false : true,
        instructionsMarkdown: String(steps[0]?.description ?? ''),
        sampleQueries: samples,
        customPermissions: customs,
        keepImportedUi: true,
      },
      extra: {
        ...rest(ui, ['id', 'title', 'publisher', 'descriptionMarkdown', 'logo', 'sampleQueries', 'availability', 'graphQueriesTableName']),
      },
    });
    if (!baseName) baseName = shortName(def.name).replace(/(CCF|CCP)?(Definition|ConnectorDefinition)?$/i, '');
  }
  if (uiParams.length) specs.push({ kind: 'api.dynamic', config: { params: uiParams } });

  // ---- DCR ----
  const dcr = acc.dcrs[0];
  let streamColumns: { name: string; type: ColumnType }[] = [];
  if (dcr) {
    const p = (dcr.properties ?? {}) as Obj;
    const decl = isObj(p.streamDeclarations) ? p.streamDeclarations : {};
    const streamName = Object.keys(decl)[0] ?? '';
    streamColumns = (isObj(decl[streamName]) && Array.isArray((decl[streamName] as Obj).columns) ? ((decl[streamName] as Obj).columns as Obj[]) : []).map((c) => ({ name: String(c.name), type: String(c.type).toLowerCase() as ColumnType }));
    const dest = isObj(p.destinations) && Array.isArray(p.destinations.logAnalytics) ? ((p.destinations.logAnalytics as Obj[])[0]?.name as string) : 'clv2ws1';
    const flows = Array.isArray(p.dataFlows) ? (p.dataFlows as Obj[]) : [];
    if (flows.length > 1) notes.push({ severity: 'warning', message: `The DCR has ${flows.length} dataFlows; only the first is represented visually. The rest are preserved on the DCR node.` });
    specs.push({ kind: 'az.dcr', config: { name: unarmString(dcr.name), streamName, destinationName: dest || 'clv2ws1', importedStreamColumns: streamColumns as unknown as SchemaRow[] }, extra: flows.length > 1 ? { dataFlows: flows } : undefined });
    const kql = String(flows[0]?.transformKql ?? 'source');
    specs.push({ kind: 'data.kql', config: { mode: 'custom', query: kql } });
    if (Object.keys(decl).length > 1) notes.push({ severity: 'warning', message: 'Only the first DCR stream declaration is represented visually.' });
  }

  // ---- table ----
  const table = acc.tables[0];
  if (table) {
    const p = (table.properties ?? {}) as Obj;
    const schema = (isObj(p.schema) ? p.schema : {}) as Obj;
    const tName = String(schema.name ?? shortName(table.name));
    const cols = Array.isArray(schema.columns) ? (schema.columns as Obj[]) : [];
    const rows: SchemaRow[] = cols
      .filter((c) => String(c.name) !== 'TimeGenerated')
      .map((c) => {
        const name = String(c.name);
        const t = String(c.type).toLowerCase() as ColumnType;
        const src = streamColumns.find((s) => s.name === name);
        return { source: src ? name : '', sourceType: src?.type ?? t, name, type: t, include: true, description: c.description ? String(c.description) : undefined };
      });
    specs.push({ kind: 'az.table', config: { tableName: tName, plan: p.plan ?? '', retentionInDays: p.retentionInDays, schema: rows }, extra: rest(p, ['schema', 'plan', 'retentionInDays']) });
    if (!baseName) baseName = tName.replace(/_CL$/, '');
  }
  if (acc.dces[0]) specs.push({ kind: 'az.dce', config: { name: unarmString(acc.dces[0].name), publicNetworkAccess: 'Enabled' } });

  // De-duplicate singleton specs created as fallbacks (e.g. dcr from connector + dcr resource).
  const seen = new Set<string>();
  const finalSpecs = specs.reverse().filter((s) => {
    const single = !['api.headers', 'api.query', 'api.dynamic', 'data.fieldmap'].includes(s.kind);
    if (!single) return true;
    if (seen.has(s.kind)) return false;
    seen.add(s.kind);
    return true;
  }).reverse();
  for (const s of finalSpecs) if (s.extra && !Object.keys(s.extra).length) delete s.extra;

  if (secretsRemoved.length) notes.push({ severity: 'warning', message: `Literal credential values were removed on import (${[...new Set(secretsRemoved)].join(', ')}). They are now deployment parameters.` });
  for (const o of acc.others) notes.push({ severity: 'info', message: `Preserved without visual representation: ${o.label}.` });
  for (const s of finalSpecs) if (s.extra) notes.push({ severity: 'info', message: `${s.kind}: preserved properties ${Object.keys(s.extra).join(', ')}.` });

  const { nodes, edges } = buildGraph(finalSpecs.map((s) => ({ ...s, raw: true })));
  const name = (baseName || 'ImportedConnector').replace(/[^A-Za-z0-9]/g, '') || 'ImportedConnector';
  const defSpec = finalSpecs.find((s) => s.kind === 'az.definition');
  const project: Project = {
    schemaVersion: 1,
    id: uid('p'),
    meta: { name, displayName: String(defSpec?.config?.title || name), version: '3.0.0', author: String(defSpec?.config?.publisher || ''), description: '' },
    nodes,
    edges,
    preserved: acc.others.length ? acc.others : undefined,
    updatedAt: new Date().toISOString(),
  };
  return { project, notes };
}
