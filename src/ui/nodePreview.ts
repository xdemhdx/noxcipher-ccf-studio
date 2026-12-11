import { render } from '../engine/arm';
import { buildAuth, buildConnectorUiConfig, buildPaging, buildRequest, buildResponse, type GenerationResult } from '../engine/generate';
import type { GraphNode } from '../model/types';

const repo = { depth: 0, paramLevel: 2, repo: true };

/** The generated JSON (or KQL) fragment a node contributes to. */
export function nodePreview(gen: GenerationResult, node: GraphNode): { language: 'json' | 'kql'; text: string; label: string } {
  const r = gen.resolved;
  const j = (label: string, v: unknown) => ({ language: 'json' as const, label, text: JSON.stringify(render(v, repo), null, 2) });
  if (!r.active.has(node.id)) return { language: 'json', label: 'Not connected', text: '// This node is not connected to the workflow and is excluded from export.' };
  const k = node.data.kind;
  if (k.startsWith('auth.')) return j('properties.auth', buildAuth(r) ?? {});
  if (k.startsWith('api.')) return j('properties.request', buildRequest(r));
  if (k.startsWith('paging.')) return j('properties.paging', buildPaging(r) ?? {});
  if (k === 'data.response' || k === 'data.events' || k === 'data.jsonpath') return j('properties.response', buildResponse(r));
  if (k === 'data.kql' || k === 'data.fieldmap' || k === 'data.timestamp') return { language: 'kql', label: 'transformKql', text: gen.schema.kql };
  if (k === 'az.table') return j('table.properties', gen.objects.table.properties);
  if (k === 'az.dcr' || k === 'az.dce') return j('dcr.properties', gen.objects.dcr.properties);
  if (k === 'az.definition' || k === 'az.ui') return j('connectorUiConfig', buildConnectorUiConfig(r));
  return j('dataConnectors (RestApiPoller)', gen.objects.connector);
}

export function nodeSummary(node: GraphNode): string[] {
  const c = node.data.config;
  const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  switch (node.data.kind) {
    case 'auth.basic': return [`user: {{${s(c.userNameParam)}}}`, `password: {{${s(c.passwordParam)}}}`];
    case 'auth.apikey': return [`${s(c.apiKeyName) || 'Authorization'}: ${s(c.apiKeyIdentifier)} {{${s(c.apiKeyParam)}}}`.replace(':  ', ': ')];
    case 'auth.oauth2_cc': return ['client_credentials', s(c.tokenEndpoint) || 'token endpoint not set'];
    case 'auth.oauth2_code': case 'auth.oauth2_refresh': return ['authorization_code', s(c.authorizationEndpoint) || 'authorize endpoint not set'];
    case 'auth.jwt': return ['JwtToken', s(c.tokenEndpoint) || 'token endpoint not set'];
    case 'auth.none': return ['not exportable'];
    case 'api.endpoint': return [s(c.apiEndpoint) || 'URL not set'];
    case 'api.method': return [s(c.httpMethod) + (c.httpMethod === 'POST' && c.isPostPayloadJson ? ' · JSON' : '')];
    case 'api.headers': return arr(c.headers).map((h: any) => `${h.key}: ${h.value}`).slice(0, 3);
    case 'api.query': return arr(c.queryParameters).map((h: any) => `${h.key}=${h.value}`).slice(0, 3);
    case 'api.body': return [s(c.queryParametersTemplate).replace(/\s+/g, ' ').slice(0, 48)];
    case 'api.dynamic': return arr(c.params).map((p: any) => `{{${p.name}}} ${p.kind === 'password' ? '(secure)' : ''}`).slice(0, 3);
    case 'api.polling': return [`every ${s(c.queryWindowInMin) || 5} min`, c.rateLimitQPS ? `${c.rateLimitQPS} QPS` : ''].filter(Boolean);
    case 'api.timewindow': return c.mode === 'interval' ? [`${s(c.queryTimeIntervalAttributeName)}=${s(c.queryTimeIntervalPrepend)}…`] : [`${s(c.startTimeAttributeName)}${c.mode === 'startEnd' ? ' → ' + s(c.endTimeAttributeName) : ''}`, s(c.queryTimeFormat) || 'ISO 8601'];
    case 'paging.nextUrl': return [s(c.nextPageTokenJsonPath)];
    case 'paging.token': case 'paging.cursor': return [`${s(c.nextPageTokenJsonPath) || s(c.nextPageTokenResponseHeader)} → ${s(c.nextPageParaName)}`, c.persistent ? 'persistent' : ''].filter(Boolean);
    case 'paging.offset': return [`${s(c.offsetParaName)} · size ${s(c.pageSize) || '-'}`];
    case 'paging.page': return [`${s(c.pageNumberParaName)} · ${c.zeroBasedIndexing ? '0' : '1'}-based`];
    case 'paging.link': return [c.persistent ? 'PersistentLinkHeader' : 'Link: rel="next"'];
    case 'data.response': return [s(c.format) + (c.isGzipCompressed ? ' · gzip' : '')];
    case 'data.events': return arr(c.eventsJsonPaths).map(String).slice(0, 3);
    case 'data.jsonpath': return [`${s(c.successStatusJsonPath)} == ${s(c.successStatusValue)}`];
    case 'data.fieldmap': return arr(c.mappings).map((m: any) => `${m.source} → ${m.name}`).slice(0, 3);
    case 'data.timestamp': return [`${s(c.sourceField) || '?'} (${s(c.format)})`];
    case 'data.kql': return [c.mode === 'custom' ? 'custom query' : 'auto from schema'];
    case 'az.table': return [s(c.tableName) || '<name>_CL', `${arr(c.schema).filter((r: any) => r.include !== false).length} columns`];
    case 'az.dcr': return [s(c.streamName) || 'Custom-<table>'];
    case 'az.dce': return [s(c.name) || 'new DCE'];
    case 'az.definition': return [s(c.title) || s(c.name) || 'defaults'];
    case 'az.ui': return [c.isPreview ? 'preview' : 'GA', `${arr(c.sampleQueries).length} sample queries`];
    case 'az.instance': return [s(c.name) || 'default name'];
  }
  return [];
}
