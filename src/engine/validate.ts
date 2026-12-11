// Validation engine: errors block a correct deployment, warnings are likely problems,
// info items are recommendations.

import Ajv from 'ajv';
import type { Issue, Project, SchemaRow, Severity } from '../model/types';
import { COLUMN_TYPES, DOCUMENTED_KEYS, NODE_TYPE_MAP, OAUTH_REDIRECT_URI, RESERVED_COLUMNS, canConnect, nodeDef } from '../registry/ccf';
import { placeholders, referencedParameters } from './arm';
import type { GenerationResult } from './generate';
import { parseJsonPath } from './jsonpath';
import { list, str, num } from './resolve';
import { nodeSecretFindings, scanForSecrets } from './secrets';

const ajv = new Ajv({ allErrors: true, strict: false });

export const armTemplateSchema = {
  type: 'object',
  required: ['$schema', 'contentVersion', 'resources'],
  properties: {
    $schema: { type: 'string', pattern: 'deploymentTemplate\\.json#$' },
    contentVersion: { type: 'string', pattern: '^(\\d+(\\.\\d+){2,3}|\\[.*\\])$' },
    parameters: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        required: ['type'],
        properties: { type: { type: 'string', pattern: '^(string|securestring|secureString|int|bool|object|secureObject|secureobject|array)$' } },
      },
    },
    variables: { type: 'object' },
    resources: {
      type: 'array',
      items: {
        type: 'object',
        required: ['type', 'apiVersion', 'name'],
        properties: {
          type: { type: 'string', minLength: 3 },
          apiVersion: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}(-preview)?$' },
          name: { type: 'string', minLength: 1 },
          dependsOn: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    outputs: { type: 'object' },
  },
} as const;

/** JSON Schema for the documented top level of a RestApiPoller connector's properties. */
export const connectorPropertiesSchema = {
  type: 'object',
  required: ['auth', 'request', 'response', 'dcrConfig'],
  properties: {
    connectorDefinitionName: { type: 'string', minLength: 1 },
    dataType: { type: 'string' },
    auth: { type: 'object', required: ['type'], properties: { type: { enum: ['Basic', 'APIKey', 'OAuth2', 'JwtToken'] } } },
    request: { type: 'object', required: ['apiEndpoint'], properties: { httpMethod: { enum: ['GET', 'POST', 'Get', 'Post'] }, queryWindowInMin: { type: 'integer', minimum: 1 }, retryCount: { type: 'integer', minimum: 1, maximum: 6 }, timeoutInSeconds: { type: 'integer', minimum: 1, maximum: 300 } } },
    paging: { type: 'object', required: ['pagingType'], properties: { pagingType: { enum: ['LinkHeader', 'PersistentLinkHeader', 'NextPageUrl', 'NextPageToken', 'PersistentToken', 'Offset', 'CountBasedPaging'] } } },
    response: { type: 'object', required: ['eventsJsonPaths', 'format'], properties: { eventsJsonPaths: { type: 'array', minItems: 1, items: { type: 'string' } }, format: { enum: ['json', 'csv', 'xml'] } } },
    dcrConfig: { type: 'object', required: ['streamName', 'dataCollectionEndpoint', 'dataCollectionRuleImmutableId'], properties: { streamName: { type: 'string', pattern: '^Custom-' } } },
  },
} as const;

const validateArm = ajv.compile(armTemplateSchema);
const validateConnectorProps = ajv.compile(connectorPropertiesSchema);

const KQL_UNSUPPORTED = /\b(summarize|join|union|sort\s+by|order\s+by|top|take|limit|distinct|make-series|lookup|render|facet|fork|evaluate)\b/i;
const COL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const TABLE_NAME = /^[A-Za-z][A-Za-z0-9_]*_CL$/;

let seq = 0;

export function validate(project: Project, gen: GenerationResult): Issue[] {
  const issues: Issue[] = [];
  const add = (severity: Severity, code: string, message: string, nodeId?: string, field?: string) =>
    issues.push({ id: `${code}-${nodeId ?? 'p'}-${field ?? ''}-${seq++}`, severity, code, message, nodeId, field });
  const r = gen.resolved;
  const nodesById = new Map(project.nodes.map((n) => [n.id, n]));

  // ---- Project ----
  if (!project.meta.name.trim()) add('error', 'project.name', 'Project name is required (Project settings).');
  else if (!/^[A-Za-z][A-Za-z0-9]*$/.test(project.meta.name.trim())) add('warning', 'project.name', 'Project name should contain only letters and digits; other characters are removed from resource names.');
  if (project.meta.demo) add('info', 'project.demo', 'This project was created from a demonstration template. Replace the example endpoints and names before deploying.');

  // ---- Required components ----
  const need: [keyof typeof r, string, Severity][] = [
    ['auth', 'an Authentication node', 'error'],
    ['endpoint', 'a REST API endpoint node', 'error'],
    ['response', 'a JSON response extraction node (defaults to json)', 'warning'],
    ['dcr', 'a Data Collection Rule node', 'error'],
    ['table', 'a Custom Log Analytics table node', 'error'],
  ];
  for (const [k, label, sev] of need) if (!r[k]) add(sev, 'missing.dependency', `Missing dependency: add ${label} and connect it to the workflow.`);
  if (!r.definition) add('info', 'missing.definition', `No connector definition node: defaults are used (name ${r.names.definition}).`);
  if (!r.instance) add('info', 'missing.instance', `No connector instance node: defaults are used (name ${r.names.instance}).`);
  if (!r.ui) add('info', 'missing.ui', 'No connector UI node: default instructions, permissions and sample queries are generated.');
  if (!r.events) add('warning', 'response.events', 'No Event array selection node: eventsJsonPaths defaults to "$" (the whole response is one event, or each array element if the response is an array).');
  const usesWindowVars = [str(r.body?.data.config.queryParametersTemplate), ...r.query.flatMap((q) => (Array.isArray(q.data.config.queryParameters) ? q.data.config.queryParameters : []).map((x) => str((x as { value?: unknown }).value)))].some((v) => /\{_QueryWindow(Start|End)Time\}/.test(v));
  if (!r.timewindow && !usesWindowVars) add('warning', 'request.timewindow', 'No time window configuration: every poll requests the same data unless the API filters by itself, which causes duplicates.');
  if (!r.timestamp && !gen.schema.timestamp && !gen.schema.custom) add('warning', 'schema.timestamp', 'TimeGenerated is not mapped to an event field; ingestion time (now()) is used.');

  for (const d of r.duplicates) for (const n of d.nodes.slice(1)) add('error', 'duplicate', `Only one ${d.group} component can be active; "${nodeDef(n.data.kind).label}" is a duplicate and is ignored.`, n.id);
  for (const n of r.inactive) add('warning', 'unconnected', `${nodeDef(n.data.kind).label} is not connected to the workflow and is excluded from export.`, n.id);

  // ---- Edges ----
  for (const e of project.edges) {
    const s = nodesById.get(e.source);
    const t = nodesById.get(e.target);
    if (!s || !t) { add('error', 'edge.dangling', `Connection ${e.id} references a missing node.`); continue; }
    if (!canConnect(s.data.kind, t.data.kind)) add('error', 'edge.incompatible', `${nodeDef(s.data.kind).label} cannot connect to ${nodeDef(t.data.kind).label}.`, t.id);
  }
  if (r.endpoint && r.auth && !project.edges.some((e) => e.source === r.auth!.id && e.target === r.endpoint!.id)) add('warning', 'edge.auth', 'Authentication is not connected directly to the REST API endpoint.', r.auth.id);

  // ---- Per-node fields ----
  for (const n of project.nodes) {
    if (!r.active.has(n.id)) continue;
    const def = NODE_TYPE_MAP[n.data.kind];
    if (!def) { add('error', 'node.unknown', `Unknown component type ${n.data.kind}.`, n.id); continue; }
    if (def.support === 'unsupported') add('error', 'unsupported', `${def.label}: ${def.supportNote ?? 'not supported by CCF.'}`, n.id);
    if (def.support === 'conceptual') add('info', 'conceptual', `${def.label}: ${def.supportNote ?? 'conceptual component.'}`, n.id);
    const c = n.data.config;
    for (const f of def.fields) {
      if (f.showIf && !f.showIf(c)) continue;
      const v = c[f.key];
      const req = typeof f.required === 'function' ? f.required(c) : f.required;
      const empty = v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
      if (req && empty) add('error', 'field.required', `${def.short}: ${f.label} is required.`, n.id, f.key);
      if (f.type === 'number' && !empty) {
        const x = num(v);
        if (x === undefined) add('error', 'field.number', `${def.short}: ${f.label} must be a number.`, n.id, f.key);
        else {
          if (f.min !== undefined && x < f.min) add('error', 'field.range', `${def.short}: ${f.label} must be at least ${f.min}.`, n.id, f.key);
          if (f.max !== undefined && x > f.max) add('error', 'field.range', `${def.short}: ${f.label} must be at most ${f.max}.`, n.id, f.key);
        }
      }
      if (f.type === 'param' && !empty && !/^[A-Za-z][A-Za-z0-9_]*$/.test(str(v))) add('error', 'param.name', `${def.short}: ${f.label} must be a valid parameter name (letters, digits, underscore).`, n.id, f.key);
      if (f.jsonPath && !empty) {
        for (const p of Array.isArray(v) ? list(v) : [str(v)]) {
          const res = parseJsonPath(p);
          if (!res.ok) add('error', 'jsonpath', `${def.short}: invalid JSONPath "${p}": ${res.error}.`, n.id, f.key);
        }
      }
    }
    // Credential exposure
    for (const fnd of nodeSecretFindings(n)) add('error', 'secret.exposure', `${def.short}: possible credential in ${fnd.path} (${fnd.reason}). Use an authentication node or a password parameter instead.`, n.id, fnd.path.split(/[.[]/)[0]);
    // Undocumented preserved properties
    if (n.data.extra && Object.keys(n.data.extra).length) add('info', 'preserved', `${def.short}: ${Object.keys(n.data.extra).length} imported propert${Object.keys(n.data.extra).length === 1 ? 'y is' : 'ies are'} preserved but not editable visually (${Object.keys(n.data.extra).join(', ')}).`, n.id);
  }

  // ---- Auth compatibility ----
  const method = str(r.method?.data.config.httpMethod, 'GET') || 'GET';
  if (r.auth) {
    const c = r.auth.data.config;
    const k = r.auth.data.kind;
    if ((k === 'auth.oauth2_code' || k === 'auth.oauth2_refresh') && str(c.redirectUri) && str(c.redirectUri) !== OAUTH_REDIRECT_URI) add('error', 'auth.redirect', `OAuth2 authorization_code requires RedirectUri ${OAUTH_REDIRECT_URI}.`, r.auth.id, 'redirectUri');
    for (const key of ['tokenEndpoint', 'authorizationEndpoint']) {
      const u = str(c[key]);
      if (u && !/^https:\/\//i.test(u) && !u.startsWith('{{')) add('error', 'auth.https', `${nodeDef(k).short}: ${key} must use HTTPS.`, r.auth.id, key);
    }
    if (k === 'auth.apikey' && c.isApiKeyInPostPayload === true && method !== 'POST') add('warning', 'auth.apikey.post', 'API key is sent in the POST payload but the request method is GET.', r.auth.id, 'isApiKeyInPostPayload');
    if (k === 'auth.jwt' && c.jwtTokenInResponseHeader && !str(c.jwtTokenHeaderName)) add('info', 'auth.jwt.header', 'JwtTokenHeaderName defaults to Authorization.', r.auth.id);
    const params = r.params.map((p) => p.name);
    const dupes = params.filter((p, i) => params.indexOf(p) !== i);
    if (dupes.length) add('error', 'param.duplicate', `Parameter names must be unique: ${[...new Set(dupes)].join(', ')}.`, r.auth.id);
  }
  const bodyText = str(r.body?.data.config.queryParametersTemplate);
  if (/\{_APIKey(Name)?\}/.test(bodyText) && r.auth?.data.kind !== 'auth.apikey') add('warning', 'auth.builtin', '{_APIKey} / {_APIKeyName} are only populated with APIKey authentication.', r.body?.id);
  for (const d of r.dynamic) {
    for (const p of (Array.isArray(d.data.config.params) ? d.data.config.params : []) as { name: string; kind: string }[]) {
      if (!p?.name || !/^[A-Za-z][A-Za-z0-9_]*$/.test(p.name)) add('error', 'param.name', `Dynamic parameter "${p?.name ?? ''}" must be a valid name.`, d.id, 'params');
      if (p?.name && /pass|secret|token|key/i.test(p.name) && p.kind !== 'password') add('warning', 'param.secure', `Parameter "${p.name}" looks sensitive; set its type to password so it is a securestring.`, d.id, 'params');
    }
  }

  // ---- Request ----
  if (r.endpoint) {
    const u = str(r.endpoint.data.config.apiEndpoint);
    const probe = u.replace(/\{\{\s*\w+\s*\}\}/g, 'placeholder.example');
    try {
      const url = new URL(probe);
      if (url.protocol !== 'https:') add('warning', 'request.https', 'The API endpoint should use HTTPS.', r.endpoint.id, 'apiEndpoint');
      if (url.search) add('info', 'request.querystring', 'The endpoint URL contains a query string; consider a Query parameters node so values are visible and validated.', r.endpoint.id, 'apiEndpoint');
    } catch {
      if (u) add('error', 'request.url', `API endpoint "${u}" is not a valid URL.`, r.endpoint.id, 'apiEndpoint');
    }
  }
  const allStrings: { s: string; nodeId: string }[] = [];
  for (const n of [r.endpoint, ...r.headers, ...r.query, r.auth].filter(Boolean)) {
    for (const v of Object.values(n!.data.config)) {
      if (typeof v === 'string') allStrings.push({ s: v, nodeId: n!.id });
      if (Array.isArray(v)) for (const x of v) if (x && typeof x === 'object' && 'value' in x) allStrings.push({ s: str((x as { value: unknown }).value), nodeId: n!.id });
    }
  }
  for (const { s, nodeId } of allStrings) for (const ph of placeholders(s)) if (!r.declaredParams.has(ph)) add('warning', 'param.undeclared', `{{${ph}}} is not a declared parameter; add it to a Dynamic parameters node or it is sent literally.`, nodeId);
  if (r.body && method !== 'POST') add('info', 'request.template.get', 'A request body template with GET is applied to the query string. Add an HTTP method node set to POST to send it as a payload.', r.body.id);
  if (r.body && bodyText.trim().startsWith('{')) {
    try { JSON.parse(bodyText.replace(/\{_\w+\}/g, 'x').replace(/\{\{\s*\w+\s*\}\}/g, 'x')); } catch { add('warning', 'request.template.json', 'Request body template is not valid JSON.', r.body.id, 'queryParametersTemplate'); }
  }
  if (r.timewindow) {
    const t = r.timewindow.data.config;
    const f = str(t.queryTimeFormat);
    if (f && !['UnixTimestamp', 'UnixTimestampInMills'].includes(f) && !/[yMdHhms]/.test(f)) add('warning', 'request.timeformat', `queryTimeFormat "${f}" is neither UnixTimestamp, UnixTimestampInMills nor a date format string.`, r.timewindow.id, 'queryTimeFormat');
    if (t.mode === 'startOnly' && str(t.initialCheckpointTimeUtc) && Number.isNaN(Date.parse(str(t.initialCheckpointTimeUtc)))) add('error', 'request.checkpoint', 'initialCheckpointTimeUtc must be an ISO 8601 UTC date.', r.timewindow.id, 'initialCheckpointTimeUtc');
  }

  // ---- Pagination ----
  if (r.paging) {
    const c = r.paging.data.config;
    const k = r.paging.data.kind;
    if (str(c.pagingInfoPlacement) === 'RequestBody' && method !== 'POST') add('error', 'paging.placement', 'PagingInfoPlacement "RequestBody" requires a POST request.', r.paging.id, 'pagingInfoPlacement');
    if (num(c.pageSize) !== undefined && !str(c.pageSizeParameterName)) add('warning', 'paging.pagesize', 'pageSize is set but pageSizeParameterName is empty, so the size is never sent.', r.paging.id, 'pageSizeParameterName');
    if (k === 'paging.nextUrl' && r.paging.data.extra && Object.keys(r.paging.data.extra).some((x) => /^nextPageUrl(QueryParametersTemplate)?$/i.test(x))) add('warning', 'paging.coralogix', 'NextPageUrl / NextPageUrlQueryParametersTemplate are documented for Coralogix only.', r.paging.id);
    if ((k === 'paging.token' || k === 'paging.cursor' || k === 'paging.link') && c.persistent) add('info', 'paging.persistent', 'Persistent paging keeps state across polling windows; only one query per connector runs at a time.', r.paging.id);
    if (k === 'paging.page' && str(c.totalResultsJsonPath) && !(str(c.pageNumberJsonPath) && str(c.pageCountJsonPath))) add('error', 'paging.count', 'CountBasedPaging with totalResultsJsonPath requires pageNumberJsonPath and pageCountJsonPath.', r.paging.id);
    if (r.response && str(r.response.data.config.format) !== 'json' && ['paging.token', 'paging.cursor', 'paging.nextUrl'].includes(k)) add('warning', 'paging.format', 'Token and URL paging read JSON paths from the response; the response format is not json.', r.paging.id);
  }

  // ---- Table / schema ----
  if (r.table) {
    const name = r.names.table;
    if (!TABLE_NAME.test(name)) add('error', 'table.name', `Table name "${name}" must start with a letter, contain only letters, digits and underscores, and end with _CL.`, r.table.id, 'tableName');
    if (name.length > 63) add('warning', 'table.name.length', 'Table names longer than 63 characters are rejected by Log Analytics.', r.table.id, 'tableName');
    const rows = (Array.isArray(r.table.data.config.schema) ? r.table.data.config.schema : []) as SchemaRow[];
    if (!rows.filter((x) => x.include !== false).length && !r.fieldmaps.length) add('error', 'table.columns', 'The table has no columns. Generate a schema from a sample response in the Schema designer.', r.table.id, 'schema');
    const seen = new Set<string>();
    for (const col of gen.schema.tableColumns) {
      const lower = col.name.toLowerCase();
      if (seen.has(lower)) add('error', 'table.column.duplicate', `Duplicate column "${col.name}" (column names are case-insensitive).`, r.table.id, 'schema');
      seen.add(lower);
      if (!COL_NAME.test(col.name)) add('error', 'table.column.name', `Column "${col.name}" must start with a letter or underscore and contain only letters, digits and underscores.`, r.table.id, 'schema');
      if (RESERVED_COLUMNS.some((x) => x.toLowerCase() === lower)) add('error', 'table.column.reserved', `Column "${col.name}" is reserved by Log Analytics.`, r.table.id, 'schema');
      if (!(COLUMN_TYPES as readonly string[]).includes(col.type)) add('error', 'table.column.type', `Column "${col.name}" has unsupported type "${col.type}".`, r.table.id, 'schema');
    }
    if (gen.schema.tableColumns.length > 500) add('warning', 'table.columns.max', 'Custom tables are limited to 500 columns.', r.table.id);
    for (const row of rows) if (row.include !== false && row.name === 'TimeGenerated' && row.type !== 'datetime') add('error', 'table.timegenerated', 'TimeGenerated must be datetime.', r.table.id, 'schema');
  }

  // ---- DCR ----
  if (r.dcr) {
    if (!/^Custom-[A-Za-z0-9_-]+$/.test(r.names.stream)) add('error', 'dcr.stream', `Stream name "${r.names.stream}" must start with "Custom-" and contain only letters, digits, "_" and "-".`, r.dcr.id, 'streamName');
    if (!gen.schema.streamColumns.length && !gen.schema.custom) add('error', 'dcr.stream.columns', 'The DCR stream declaration has no columns.', r.dcr.id);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(r.names.dcr)) add('error', 'dcr.name', 'DCR name may contain letters, digits, "-" and "_" (max 64).', r.dcr.id, 'name');
  }
  const kql = gen.schema.kql;
  if (!/^\s*source\b/.test(kql)) add('error', 'kql.source', 'transformKql must start from "source".', r.kql?.id, 'query');
  const unsupported = KQL_UNSUPPORTED.exec(kql.replace(/"[^"]*"|'[^']*'/g, ''));
  if (unsupported) add('warning', 'kql.unsupported', `"${unsupported[1]}" is not supported in DCR transformations.`, r.kql?.id, 'query');
  if (!balanced(kql)) add('error', 'kql.syntax', 'transformKql has unbalanced brackets or quotes.', r.kql?.id, 'query');
  if (gen.schema.custom && r.table) {
    const out = projectedColumns(kql);
    const tableCols = new Set(gen.schema.tableColumns.map((x) => x.name));
    if (out) for (const col of out) if (!tableCols.has(col)) add('warning', 'kql.columns', `Custom KQL outputs "${col}", which is not a column of ${r.names.table}; it will be dropped.`, r.kql?.id, 'query');
    if (!/TimeGenerated/.test(kql)) add('warning', 'kql.timegenerated', 'Custom KQL does not set TimeGenerated.', r.kql?.id, 'query');
  }
  for (const m of r.fieldmaps) for (const row of (Array.isArray(m.data.config.mappings) ? m.data.config.mappings : []) as SchemaRow[]) {
    if (row && (!row.source || !row.name)) add('error', 'fieldmap.incomplete', 'Field mapping rows need a source and a destination.', m.id, 'mappings');
  }

  // ---- Generated objects: stream match, parameter references, ARM structure ----
  const { connector, dcr, standalone, solution } = gen.objects;
  const cprops = connector.properties as Record<string, unknown>;
  const dcrProps = dcr.properties as { streamDeclarations?: Record<string, unknown>; dataFlows?: { streams: string[]; outputStream: string }[] };
  const streamName = (cprops?.dcrConfig as { streamName?: string })?.streamName;
  if (streamName && dcrProps.streamDeclarations && !(streamName in dcrProps.streamDeclarations)) add('error', 'dcr.stream.mismatch', `Connector streamName "${streamName}" is not declared in the DCR.`);
  for (const flow of dcrProps.dataFlows ?? []) {
    for (const s of flow.streams) if (!(dcrProps.streamDeclarations && s in dcrProps.streamDeclarations)) add('error', 'dcr.flow.stream', `DCR dataFlow stream "${s}" is not declared.`);
    if (flow.outputStream !== `Custom-${r.names.table}`) add('error', 'dcr.flow.output', `DCR outputStream "${flow.outputStream}" does not match table ${r.names.table}.`);
  }
  if (r.auth?.data.kind !== 'auth.none') {
    if (!validateConnectorProps(cprops)) for (const e of validateConnectorProps.errors ?? []) add('error', 'ccf.schema', `Connector properties${e.instancePath || ''} ${e.message}.`);
  }
  for (const [label, obj] of [['auth', cprops?.auth], ['request', cprops?.request], ['paging', cprops?.paging], ['response', cprops?.response]] as const) {
    if (!obj || typeof obj !== 'object') continue;
    const allowed = (label === 'auth' ? authKeys(str((obj as { type?: string }).type)) : DOCUMENTED_KEYS[label]).map((x: string) => x.toLowerCase());
    for (const key of Object.keys(obj)) if (!allowed.includes(key.toLowerCase())) add('warning', 'ccf.undocumented', `${label}.${key} is not a documented CCF property.`);
  }
  for (const key of Object.keys(cprops ?? {})) if (!(DOCUMENTED_KEYS.connectorProperties as readonly string[]).map((x) => x.toLowerCase()).includes(key.toLowerCase())) add('warning', 'ccf.undocumented', `properties.${key} is not a documented CCF property.`);

  checkTemplate('Standalone template', standalone, add);
  checkTemplate('Solution template', solution, add);
  const declared = new Set(Object.keys((standalone.parameters as object) ?? {}));
  for (const p of referencedParameters(standalone.resources)) if (!declared.has(p)) add('error', 'arm.param', `Standalone template references undeclared parameter "${p}".`);
  for (const p of referencedParameters(standalone.variables)) if (!declared.has(p)) add('error', 'arm.param', `Standalone template variables reference undeclared parameter "${p}".`);
  const conn = (solution.resources as { properties?: { contentKind?: string; mainTemplate?: { parameters: object; resources: unknown[] } } }[]).find((x) => x.properties?.contentKind === 'ResourcesDataConnector');
  if (conn?.properties?.mainTemplate) {
    const innerDeclared = new Set(Object.keys(conn.properties.mainTemplate.parameters));
    const innerRefs = new Set<string>();
    const walk = (v: unknown) => {
      if (typeof v === 'string' && v.startsWith('[[')) referencedParameters(v, innerRefs);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(conn.properties.mainTemplate.resources);
    for (const p of innerRefs) if (!innerDeclared.has(p)) add('error', 'arm.param.inner', `Connector content template references undeclared parameter "${p}".`);
  }
  for (const f of scanForSecrets(standalone)) add('error', 'secret.template', `Generated template contains a possible credential at ${f.path} (${f.reason}).`);

  return issues;
}

function authKeys(type: string): readonly string[] {
  switch (type) {
    case 'Basic': return DOCUMENTED_KEYS.authBasic;
    case 'APIKey': return DOCUMENTED_KEYS.authApiKey;
    case 'OAuth2': return DOCUMENTED_KEYS.authOAuth2;
    case 'JwtToken': return DOCUMENTED_KEYS.authJwt;
    default: return ['type'];
  }
}

function checkTemplate(label: string, t: Record<string, unknown>, add: (s: Severity, c: string, m: string) => void) {
  if (!validateArm(t)) for (const e of validateArm.errors ?? []) add('error', 'arm.structure', `${label}${e.instancePath} ${e.message}.`);
  const names = new Set<string>();
  for (const res of (t.resources as { type: string; name: string }[]) ?? []) {
    const key = `${res.type}|${res.name}`;
    if (names.has(key)) add('error', 'arm.duplicate', `${label} declares ${res.type} "${res.name}" twice.`);
    names.add(key);
  }
}

export function balanced(s: string): boolean {
  const stack: string[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '"' || c === "'") quote = c;
    else if ('([{'.includes(c)) stack.push(c);
    else if (')]}'.includes(c)) { if (stack.pop() !== pairs[c]) return false; }
  }
  return !quote && stack.length === 0;
}

/** Columns produced by the last `project` operator, when it can be determined. */
export function projectedColumns(kql: string): string[] | null {
  const idx = kql.toLowerCase().lastIndexOf('| project');
  if (idx < 0) return null;
  const after = kql.slice(idx + '| project'.length);
  if (/^-(away|rename|reorder|keep)/i.test(after)) return null;
  const body = after.split('|')[0];
  const parts: string[] = [];
  let depth = 0, cur = '', quote: string | null = null;
  for (const ch of body) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = /^(\[['"](.+?)['"]\]|[A-Za-z_]\w*)\s*(=|$)/.exec(p);
    return m ? (m[2] ?? m[1]) : p;
  });
}

export function summarize(issues: Issue[]) {
  return {
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    infos: issues.filter((i) => i.severity === 'info').length,
  };
}
