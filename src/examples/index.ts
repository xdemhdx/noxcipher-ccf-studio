// Built-in demonstration templates. Every example uses contoso.example endpoints and
// synthetic data, and is flagged as a demo in the project metadata.

import type { Project } from '../model/types';
import { buildGraph, uid, type NodeSpec } from '../engine/layout';
import { alertEvent, auditEvent } from '../engine/mockApi';
import { inferSchema } from '../engine/schemaInfer';

export interface Example {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  build: () => Project;
}

const auditRows = () => inferSchema(Array.from({ length: 10 }, (_, i) => auditEvent(i)), { flattenDepth: 1 });
const alertRows = () => inferSchema(Array.from({ length: 10 }, (_, i) => alertEvent(i)), { flattenDepth: 0 });

function project(name: string, displayName: string, description: string, specs: NodeSpec[]): Project {
  const { nodes, edges } = buildGraph(specs);
  return {
    schemaVersion: 1,
    id: uid('p'),
    meta: { name, displayName: `${displayName} (demo)`, version: '3.0.0', author: 'Contoso', description, demo: true },
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
  };
}

const azure = (base: string, rows = auditRows()): NodeSpec[] => [
  { kind: 'data.kql', config: { mode: 'auto' } },
  { kind: 'az.dcr', config: { name: `${base}DCR`, streamName: `Custom-${base}`, destinationName: 'clv2ws1' } },
  { kind: 'az.table', config: { tableName: `${base}_CL`, schema: rows } },
  { kind: 'az.definition', config: { name: `${base}CCFDefinition`, title: `${base} (demo)`, publisher: 'Contoso', descriptionMarkdown: `Demonstration connector that ingests synthetic ${base} events.` } },
  { kind: 'az.ui', config: { isPreview: true, instructionsMarkdown: 'Demonstration only. Provide the values below and select **Connect**.' } },
  { kind: 'az.instance', config: { name: `${base}CCFPolling` } },
];

export const EXAMPLES: Example[] = [
  {
    id: 'apikey',
    title: 'API key authentication',
    summary: 'GET with a bearer API key, start/end time window and token pagination.',
    tags: ['APIKey', 'NextPageToken'],
    build: () =>
      project('ContosoAuditApiKey', 'Contoso Audit (API key)', 'API key example.', [
        { kind: 'auth.apikey', config: { apiKeyParam: 'apiKey', apiKeyName: 'Authorization', apiKeyIdentifier: 'Bearer' } },
        { kind: 'api.endpoint', config: { apiEndpoint: 'https://api.contoso.example/v1/audit' } },
        { kind: 'api.headers', config: { headers: [{ key: 'Accept', value: 'application/json' }] } },
        { kind: 'api.query', config: { queryParameters: [{ key: 'limit', value: '10' }] } },
        { kind: 'api.timewindow', config: { mode: 'startEnd', startTimeAttributeName: 'since', endTimeAttributeName: 'until' } },
        { kind: 'api.polling', config: { queryWindowInMin: 5, retryCount: 3, timeoutInSeconds: 60 } },
        { kind: 'paging.token', config: { nextPageTokenJsonPath: '$.nextPageToken', nextPageParaName: 'pageToken' } },
        { kind: 'data.response', config: { format: 'json' } },
        { kind: 'data.events', config: { eventsJsonPaths: ['$.data'] } },
        { kind: 'data.jsonpath', config: { successStatusJsonPath: '$.status', successStatusValue: 'success' } },
        ...azure('ContosoAuditApiKey'),
      ]),
  },
  {
    id: 'basic',
    title: 'Basic authentication',
    summary: 'Username and password, tenant domain as a connector parameter, offset paging.',
    tags: ['Basic', 'Offset'],
    build: () =>
      project('ContosoAlertsBasic', 'Contoso Alerts (Basic)', 'Basic authentication example.', [
        { kind: 'auth.basic', config: { userNameParam: 'username', passwordParam: 'password' } },
        { kind: 'api.dynamic', config: { params: [{ name: 'domain', label: 'Tenant domain', kind: 'text', placeholder: 'tenant.contoso.example', required: true }] } },
        { kind: 'api.endpoint', config: { apiEndpoint: 'https://{{domain}}/alerts' } },
        { kind: 'api.timewindow', config: { mode: 'startEnd', startTimeAttributeName: 'from', endTimeAttributeName: 'to', queryTimeFormat: 'UnixTimestamp' } },
        { kind: 'paging.offset', config: { offsetParaName: 'offset', pageSize: 10, pageSizeParameterName: 'limit' } },
        { kind: 'data.response', config: { format: 'json' } },
        { kind: 'data.events', config: { eventsJsonPaths: ['$.alerts'] } },
        { kind: 'data.timestamp', config: { sourceField: 'created_at', format: 'unixSeconds' } },
        ...azure('ContosoAlertsBasic', alertRows()),
      ]),
  },
  {
    id: 'oauth-cc',
    title: 'OAuth 2.0 client credentials',
    summary: 'Service-to-service OAuth2 with scope, POST body template and page-number paging.',
    tags: ['OAuth2', 'CountBasedPaging', 'POST'],
    build: () =>
      project('ContosoEventsOAuth', 'Contoso Events (OAuth2)', 'OAuth2 client credentials example.', [
        { kind: 'auth.oauth2_cc', config: { tokenEndpoint: 'https://auth.contoso.example/oauth2/token', scope: 'events.read', clientIdParam: 'clientId', clientSecretParam: 'clientSecret' } },
        { kind: 'api.endpoint', config: { apiEndpoint: 'https://api.contoso.example/api/v2/events' } },
        { kind: 'api.method', config: { httpMethod: 'POST', isPostPayloadJson: true } },
        { kind: 'api.body', config: { queryParametersTemplate: '{\n  "filter": { "from": "{_QueryWindowStartTime}", "to": "{_QueryWindowEndTime}" }\n}' } },
        { kind: 'api.polling', config: { queryWindowInMin: 10, rateLimitQPS: 5, retryCount: 3, timeoutInSeconds: 60 } },
        { kind: 'paging.page', config: { pageNumberParaName: 'page', pageSize: 10, pageSizeParameterName: 'per_page', hasNextFlagJsonPath: '$.has_more' } },
        { kind: 'data.response', config: { format: 'json' } },
        { kind: 'data.events', config: { eventsJsonPaths: ['$.results'] } },
        ...azure('ContosoEventsOAuth'),
      ]),
  },
  {
    id: 'oauth-code',
    title: 'OAuth 2.0 authorization code + refresh',
    summary: 'User-consented OAuth2. Sentinel shows an OAuthForm; CCF refreshes tokens automatically.',
    tags: ['OAuth2', 'authorization_code', 'LinkHeader'],
    build: () =>
      project('ContosoDriveOAuth', 'Contoso Drive (OAuth2 code)', 'OAuth2 authorization code example.', [
        { kind: 'auth.oauth2_code', config: { authorizationEndpoint: 'https://auth.contoso.example/oauth2/authorize', tokenEndpoint: 'https://auth.contoso.example/oauth2/token', scope: 'audit.read offline_access' } },
        { kind: 'api.endpoint', config: { apiEndpoint: 'https://api.contoso.example/logs' } },
        { kind: 'api.timewindow', config: { mode: 'startOnly', startTimeAttributeName: 'created_after', initialCheckpointTimeUtc: '2026-12-01T00:00:00Z' } },
        { kind: 'paging.link', config: { persistent: false } },
        { kind: 'data.response', config: { format: 'json' } },
        { kind: 'data.events', config: { eventsJsonPaths: ['$.items'] } },
        ...azure('ContosoDriveOAuth'),
      ]),
  },
  {
    id: 'paginated',
    title: 'Paginated REST API ingestion',
    summary: 'Next-page URL pagination with page size and a has-next flag.',
    tags: ['NextPageUrl', 'APIKey'],
    build: () =>
      project('ContosoLogsPaged', 'Contoso Logs (paginated)', 'Next-page URL pagination example.', [
        { kind: 'auth.apikey', config: { apiKeyParam: 'apiKey', apiKeyName: 'X-Api-Key', apiKeyIdentifier: '' } },
        { kind: 'api.endpoint', config: { apiEndpoint: 'https://api.contoso.example/logs' } },
        { kind: 'api.timewindow', config: { mode: 'startEnd', startTimeAttributeName: 'start', endTimeAttributeName: 'end' } },
        { kind: 'paging.nextUrl', config: { nextPageTokenJsonPath: '$.next', pageSize: 8, pageSizeParameterName: 'limit' } },
        { kind: 'data.response', config: { format: 'json' } },
        { kind: 'data.events', config: { eventsJsonPaths: ['$.items'] } },
        ...azure('ContosoLogsPaged'),
      ]),
  },
  {
    id: 'audit-json',
    title: 'Custom JSON audit log ingestion',
    summary: 'Nested JSON flattened with field mapping, a custom KQL filter and a dedicated DCE.',
    tags: ['Field mapping', 'KQL', 'DCE'],
    build: () =>
      project('ContosoAuditJson', 'Contoso Audit JSON', 'Custom JSON audit log example.', [
        { kind: 'auth.apikey', config: { apiKeyParam: 'apiKey', apiKeyName: 'Authorization', apiKeyIdentifier: 'SSWS' } },
        { kind: 'api.endpoint', config: { apiEndpoint: 'https://api.contoso.example/v1/audit' } },
        { kind: 'api.timewindow', config: { mode: 'startEnd', startTimeAttributeName: 'since', endTimeAttributeName: 'until' } },
        { kind: 'paging.token', config: { nextPageTokenJsonPath: '$.nextPageToken', nextPageParaName: 'pageToken' } },
        { kind: 'data.response', config: { format: 'json' } },
        { kind: 'data.events', config: { eventsJsonPaths: ['$.data'] } },
        { kind: 'data.timestamp', config: { sourceField: 'published', format: 'iso8601' } },
        { kind: 'data.fieldmap', config: { mappings: [{ source: 'client.geo.country', sourceType: 'string', name: 'ClientCountry', type: 'string', include: true }] } },
        {
          kind: 'data.kql',
          config: {
            mode: 'custom',
            query:
              'source\n| where eventType != "user.logout"\n| extend TimeGenerated = todatetime(published)\n| project\n    TimeGenerated,\n    Id = tostring(id),\n    EventType = tostring(eventType),\n    OutcomeResult = tostring(outcome.result),\n    ActorEmail = tostring(actor.email),\n    ClientIpAddress = tostring(client.ipAddress),\n    ClientCountry = tostring(client.geo.country),\n    Severity = toint(severity)',
          },
        },
        { kind: 'az.dce', config: { name: 'ContosoAuditJsonDCE', publicNetworkAccess: 'Enabled' } },
        { kind: 'az.dcr', config: { name: 'ContosoAuditJsonDCR', streamName: 'Custom-ContosoAuditJson', destinationName: 'clv2ws1' } },
        {
          kind: 'az.table',
          config: {
            tableName: 'ContosoAuditJson_CL',
            schema: [
              { source: 'id', sourceType: 'string', name: 'Id', type: 'string', include: true },
              { source: 'eventType', sourceType: 'string', name: 'EventType', type: 'string', include: true },
              { source: 'outcome.result', sourceType: 'string', name: 'OutcomeResult', type: 'string', include: true },
              { source: 'actor.email', sourceType: 'string', name: 'ActorEmail', type: 'string', include: true },
              { source: 'client.ipAddress', sourceType: 'string', name: 'ClientIpAddress', type: 'string', include: true },
              { source: 'severity', sourceType: 'int', name: 'Severity', type: 'int', include: true },
            ],
          },
        },
        { kind: 'az.definition', config: { name: 'ContosoAuditJsonCCFDefinition', title: 'Contoso Audit JSON (demo)', publisher: 'Contoso', descriptionMarkdown: 'Demonstration connector for a nested JSON audit log.' } },
        { kind: 'az.ui', config: { isPreview: true, sampleQueries: [{ key: 'Failed actions by user', value: '{{graphQueriesTableName}}\n| where OutcomeResult == "failure"\n| summarize count() by ActorEmail' }] } },
        { kind: 'az.instance', config: { name: 'ContosoAuditJsonCCFPolling' } },
      ]),
  },
];

export function blankProject(): Project {
  const { nodes, edges } = buildGraph([
    { kind: 'auth.apikey' },
    { kind: 'api.endpoint' },
    { kind: 'data.response' },
    { kind: 'az.dcr' },
    { kind: 'az.table' },
  ]);
  return {
    schemaVersion: 1,
    id: uid('p'),
    meta: { name: 'MyConnector', displayName: 'My Connector', version: '3.0.0', author: '', description: '' },
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
  };
}
