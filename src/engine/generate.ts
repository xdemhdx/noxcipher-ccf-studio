// Code generation: visual project -> CCF / ARM artifacts.

import type { GraphNode, Project, UiParam } from '../model/types';
import { API_VERSIONS, ARM_PARAMS_SCHEMA, ARM_SCHEMA, OAUTH_REDIRECT_URI, RESOURCE_TYPES } from '../registry/ccf';
import { expr, param, render, templateString, type RenderCtx } from './arm';
import { computeSchema, kvObject, list, num, resolve, str, type ComputedSchema, type Resolved } from './resolve';

// ---------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------

const clean = <T extends Record<string, unknown>>(o: T): T => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out as T;
};

/** Merge preserved (imported, non-visual) properties back in. Visual values win. */
const withExtra = (node: GraphNode | undefined, obj: Record<string, unknown>): Record<string, unknown> => {
  if (!node?.data.extra) return obj;
  const merged: Record<string, unknown> = { ...node.data.extra };
  for (const [k, v] of Object.entries(obj)) {
    const existing = Object.keys(merged).find((x) => x.toLowerCase() === k.toLowerCase());
    if (existing && existing !== k) delete merged[existing];
    merged[k] = v;
  }
  return merged;
};

const tpl = (r: Resolved, s: string) => templateString(s, r.declaredParams);
const tplObj = (r: Resolved, o: Record<string, string> | undefined) => (o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, tpl(r, v)])) : undefined);
const boolIf = (v: unknown) => (v === true ? true : undefined);

// ---------------------------------------------------------------------------------------
// Connector (RestApiPoller) properties
// ---------------------------------------------------------------------------------------

export function buildAuth(r: Resolved): Record<string, unknown> | undefined {
  const a = r.auth;
  if (!a) return undefined;
  const c = a.data.config;
  let out: Record<string, unknown> | undefined;
  switch (a.data.kind) {
    case 'auth.basic':
      out = { type: 'Basic', UserName: param(str(c.userNameParam)), Password: param(str(c.passwordParam)) };
      break;
    case 'auth.apikey':
      out = {
        type: 'APIKey',
        ApiKey: param(str(c.apiKeyParam)),
        ApiKeyName: str(c.apiKeyName) || undefined,
        ApiKeyIdentifier: typeof c.apiKeyIdentifier === 'string' ? c.apiKeyIdentifier : undefined,
        IsApiKeyInPostPayload: boolIf(c.isApiKeyInPostPayload),
      };
      if (out.ApiKeyName === undefined) delete out.ApiKeyName;
      break;
    case 'auth.oauth2_cc':
      out = clean({
        type: 'OAuth2',
        ClientId: param(str(c.clientIdParam)),
        ClientSecret: param(str(c.clientSecretParam)),
        GrantType: 'client_credentials',
        TokenEndpoint: tpl(r, str(c.tokenEndpoint)),
        Scope: str(c.scope) || undefined,
        TokenEndpointHeaders: kvObject(c.tokenEndpointHeaders),
        TokenEndpointQueryParameters: kvObject(c.tokenEndpointQueryParameters),
      });
      break;
    case 'auth.oauth2_code':
    case 'auth.oauth2_refresh':
      out = clean({
        type: 'OAuth2',
        ClientId: param(str(c.clientIdParam)),
        ClientSecret: param(str(c.clientSecretParam)),
        AuthorizationCode: param(str(c.authorizationCodeParam)),
        GrantType: 'authorization_code',
        AuthorizationEndpoint: tpl(r, str(c.authorizationEndpoint)),
        TokenEndpoint: tpl(r, str(c.tokenEndpoint)),
        RedirectUri: str(c.redirectUri) || OAUTH_REDIRECT_URI,
        Scope: str(c.scope) || undefined,
        TokenEndpointHeaders: kvObject(c.tokenEndpointHeaders),
        TokenEndpointQueryParameters: kvObject(c.tokenEndpointQueryParameters),
        AuthorizationEndpointHeaders: kvObject(c.authorizationEndpointHeaders),
        AuthorizationEndpointQueryParameters: kvObject(c.authorizationEndpointQueryParameters),
      });
      break;
    case 'auth.jwt': {
      const inHeaders = c.isCredentialsInHeaders === true;
      out = clean({
        type: 'JwtToken',
        UserName: inHeaders ? { value: param(str(c.userNameParam)) } : { key: str(c.userNameKey, 'username') || 'username', value: param(str(c.userNameParam)) },
        Password: inHeaders ? { value: param(str(c.passwordParam)) } : { key: str(c.passwordKey, 'password') || 'password', value: param(str(c.passwordParam)) },
        TokenEndpoint: tpl(r, str(c.tokenEndpoint)),
        TokenEndpointHttpMethod: str(c.tokenEndpointHttpMethod) || undefined,
        IsCredentialsInHeaders: boolIf(c.isCredentialsInHeaders),
        IsJsonRequest: boolIf(c.isJsonRequest),
        JwtTokenJsonPath: str(c.jwtTokenJsonPath) || undefined,
        JwtTokenInResponseHeader: boolIf(c.jwtTokenInResponseHeader),
        JwtTokenHeaderName: c.jwtTokenInResponseHeader ? str(c.jwtTokenHeaderName) || undefined : undefined,
        RequestTimeoutInSeconds: num(c.requestTimeoutInSeconds),
        Headers: kvObject(c.headers),
      });
      break;
    }
    case 'auth.none':
      out = undefined;
      break;
  }
  return out ? withExtra(a, out) : undefined;
}

export function buildRequest(r: Resolved): Record<string, unknown> {
  const m = r.method?.data.config;
  const p = r.polling?.data.config;
  const t = r.timewindow?.data.config;
  const method = str(m?.httpMethod, 'GET') || 'GET';
  const headers: Record<string, string> = {};
  r.headers.forEach((h) => Object.assign(headers, kvObject(h.data.config.headers) ?? {}));
  const query: Record<string, string> = {};
  r.query.forEach((q) => Object.assign(query, kvObject(q.data.config.queryParameters) ?? {}));
  const mode = str(t?.mode, 'startEnd');

  const req = clean({
    apiEndpoint: tpl(r, str(r.endpoint?.data.config.apiEndpoint)),
    httpMethod: method,
    queryWindowInMin: num(p?.queryWindowInMin) ?? 5,
    queryTimeFormat: str(t?.queryTimeFormat) || undefined,
    startTimeAttributeName: t && mode !== 'interval' ? str(t.startTimeAttributeName) || undefined : undefined,
    endTimeAttributeName: t && mode === 'startEnd' ? str(t.endTimeAttributeName) || undefined : undefined,
    queryTimeIntervalAttributeName: t && mode === 'interval' ? str(t.queryTimeIntervalAttributeName) || undefined : undefined,
    queryTimeIntervalPrepend: t && mode === 'interval' ? str(t.queryTimeIntervalPrepend) || undefined : undefined,
    queryTimeIntervalDelimiter: t && mode === 'interval' ? str(t.queryTimeIntervalDelimiter) || undefined : undefined,
    initialCheckpointTimeUtc: t && mode === 'startOnly' ? str(t.initialCheckpointTimeUtc) || undefined : undefined,
    rateLimitQPS: num(p?.rateLimitQPS),
    paginatedCallsPerSecond: num(p?.paginatedCallsPerSecond),
    retryCount: num(p?.retryCount),
    timeoutInSeconds: num(p?.timeoutInSeconds),
    isPostPayloadJson: method === 'POST' && m?.isPostPayloadJson === true ? true : undefined,
    headers: Object.keys(headers).length ? tplObj(r, headers) : undefined,
    queryParameters: Object.keys(query).length ? tplObj(r, query) : undefined,
    queryParametersTemplate: r.body ? str(r.body.data.config.queryParametersTemplate) || undefined : undefined,
  } as Record<string, unknown>);
  // Preserved properties from imported request-level nodes.
  return withExtra(r.endpoint, req);
}

export function pagingType(n: GraphNode): string {
  const c = n.data.config;
  switch (n.data.kind) {
    case 'paging.nextUrl': return 'NextPageUrl';
    case 'paging.token':
    case 'paging.cursor': return c.persistent ? 'PersistentToken' : 'NextPageToken';
    case 'paging.offset': return 'Offset';
    case 'paging.page': return 'CountBasedPaging';
    case 'paging.link': return c.persistent ? 'PersistentLinkHeader' : 'LinkHeader';
    default: return 'NextPageToken';
  }
}

export function buildPaging(r: Resolved): Record<string, unknown> | undefined {
  const n = r.paging;
  if (!n) return undefined;
  const c = n.data.config;
  const common = {
    pageSize: num(c.pageSize),
    pageSizeParameterName: str(c.pageSizeParameterName) || undefined,
    pagingInfoPlacement: str(c.pagingInfoPlacement) || undefined,
    pagingQueryParamOnly: boolIf(c.pagingQueryParamOnly),
  };
  let specific: Record<string, unknown> = {};
  switch (n.data.kind) {
    case 'paging.nextUrl':
      specific = { nextPageTokenJsonPath: str(c.nextPageTokenJsonPath) || undefined, hasNextFlagJsonPath: str(c.hasNextFlagJsonPath) || undefined, nextPageRequestHeader: str(c.nextPageRequestHeader) || undefined, nextPageUrlQueryParameters: kvObject(c.nextPageUrlQueryParameters) };
      break;
    case 'paging.token':
    case 'paging.cursor':
      specific = { nextPageTokenJsonPath: str(c.nextPageTokenJsonPath) || undefined, nextPageTokenResponseHeader: str(c.nextPageTokenResponseHeader) || undefined, nextPageParaName: str(c.nextPageParaName) || undefined, hasNextFlagJsonPath: str(c.hasNextFlagJsonPath) || undefined, nextPageRequestHeader: str(c.nextPageRequestHeader) || undefined };
      break;
    case 'paging.offset':
      specific = { offsetParaName: str(c.offsetParaName) || undefined };
      break;
    case 'paging.page':
      specific = { pageNumberParaName: str(c.pageNumberParaName) || undefined, zeroBasedIndexing: boolIf(c.zeroBasedIndexing), hasNextFlagJsonPath: str(c.hasNextFlagJsonPath) || undefined, totalResultsJsonPath: str(c.totalResultsJsonPath) || undefined, pageNumberJsonPath: str(c.pageNumberJsonPath) || undefined, pageCountJsonPath: str(c.pageCountJsonPath) || undefined };
      break;
    case 'paging.link':
      specific = { linkHeaderTokenJsonPath: str(c.linkHeaderTokenJsonPath) || undefined };
      break;
  }
  return withExtra(n, clean({ pagingType: pagingType(n), ...specific, ...common }));
}

export function buildResponse(r: Resolved): Record<string, unknown> {
  const c = r.response?.data.config ?? {};
  const paths = list(r.events?.data.config.eventsJsonPaths);
  const csv = c.format === 'csv';
  return withExtra(
    r.response,
    clean({
      eventsJsonPaths: paths.length ? paths : ['$'],
      format: str(c.format, 'json') || 'json',
      successStatusJsonPath: str(r.status?.data.config.successStatusJsonPath) || undefined,
      successStatusValue: r.status ? str(r.status.data.config.successStatusValue) : undefined,
      isGzipCompressed: boolIf(c.isGzipCompressed),
      compressionAlgo: str(c.compressionAlgo) || undefined,
      convertChildPropertiesToArray: boolIf(c.convertChildPropertiesToArray),
      csvDelimiter: csv ? str(c.csvDelimiter) || undefined : undefined,
      hasCsvHeader: csv && typeof c.hasCsvHeader === 'boolean' ? c.hasCsvHeader : undefined,
      hasCsvBoundary: csv ? boolIf(c.hasCsvBoundary) : undefined,
      csvEscape: csv ? str(c.csvEscape) || undefined : undefined,
    }),
  );
}

export type DcrRefMode = 'solution' | 'standalone';

export function buildConnectorProperties(r: Resolved, mode: DcrRefMode): Record<string, unknown> {
  const dcrConfig =
    mode === 'solution'
      ? {
          streamName: r.names.stream,
          dataCollectionEndpoint: expr("parameters('dcrConfig').dataCollectionEndpoint", 0, 'dataCollectionEndpoint'),
          dataCollectionRuleImmutableId: expr("parameters('dcrConfig').dataCollectionRuleImmutableId", 0, 'dataCollectionRuleImmutableId'),
        }
      : {
          streamName: r.names.stream,
          dataCollectionEndpoint: expr(`reference(variables('dceResourceId'), '${API_VERSIONS.dce}').logsIngestion.endpoint`, 1),
          dataCollectionRuleImmutableId: expr(`reference(resourceId('${RESOURCE_TYPES.dcr}', '${r.names.dcr}'), '${API_VERSIONS.dcr}').immutableId`, 1),
        };
  const props: Record<string, unknown> = {
    connectorDefinitionName: r.names.definition,
    dataType: r.names.table,
    dcrConfig,
    auth: buildAuth(r),
    request: buildRequest(r),
    paging: buildPaging(r),
    response: buildResponse(r),
  };
  return withExtra(r.instance, clean(props));
}

// ---------------------------------------------------------------------------------------
// Connector UI definition
// ---------------------------------------------------------------------------------------

export function buildInstructions(r: Resolved): Record<string, unknown>[] {
  const ins: Record<string, unknown>[] = [];
  const oauth = r.auth && (r.auth.data.kind === 'auth.oauth2_code' || r.auth.data.kind === 'auth.oauth2_refresh');
  const dynamicParams: UiParam[] = r.dynamic.flatMap((d) => (Array.isArray(d.data.config.params) ? (d.data.config.params as UiParam[]) : []));
  for (const p of dynamicParams) {
    if (!p?.name) continue;
    ins.push({ type: 'Textbox', parameters: clean({ label: p.label || p.name, placeholder: p.placeholder || undefined, type: p.kind, name: p.name, validations: p.required ? { required: true } : undefined }) });
  }
  for (const p of r.params) {
    if (p.control === 'oauth' || dynamicParams.some((d) => d.name === p.name)) continue;
    ins.push({ type: 'Textbox', parameters: { label: p.label, placeholder: p.label, type: p.secure ? 'password' : 'text', name: p.name, validations: { required: true } } });
  }
  if (oauth) {
    ins.push({ type: 'OAuthForm', parameters: { clientIdLabel: 'Client ID', clientSecretLabel: 'Client secret', connectButtonLabel: 'Connect', disconnectButtonLabel: 'Disconnect' } });
  } else {
    ins.push({ type: 'ConnectionToggleButton', parameters: { connectLabel: 'Connect', disconnectLabel: 'Disconnect', name: 'connect' } });
  }
  return ins;
}

export function buildConnectorUiConfig(r: Resolved): Record<string, unknown> {
  const d = r.definition?.data.config ?? {};
  const u = r.ui?.data.config ?? {};
  const samples = (Array.isArray(u.sampleQueries) ? (u.sampleQueries as { key: string; value: string }[]) : []).filter((x) => x?.key && x?.value);
  const customs = (Array.isArray(u.customPermissions) ? (u.customPermissions as { key: string; value: string }[]) : []).filter((x) => x?.key);
  const description = str(d.descriptionMarkdown).trim() || r.project.meta.description || `Ingests ${r.names.title} events into Microsoft Sentinel using the Codeless Connector Framework.`;
  const cfg = clean({
    id: r.names.definition,
    title: r.names.title,
    publisher: r.names.publisher,
    descriptionMarkdown: description,
    logo: str(d.logo).trim() || undefined,
    graphQueriesTableName: r.names.table,
    graphQueries: [{ metricName: 'Total events received', legend: r.names.title, baseQuery: '{{graphQueriesTableName}}' }],
    sampleQueries: samples.length ? samples.map((s) => ({ description: s.key, query: s.value })) : [{ description: 'Latest events', query: '{{graphQueriesTableName}}\n| sort by TimeGenerated desc\n| take 10' }],
    dataTypes: [{ name: '{{graphQueriesTableName}}', lastDataReceivedQuery: '{{graphQueriesTableName}}\n| summarize Time = max(TimeGenerated)\n| where isnotempty(Time)' }],
    connectivityCriteria: [{ type: 'HasDataConnectors' }],
    availability: { isPreview: u.isPreview !== false },
    permissions: clean({
      resourceProvider: [
        {
          provider: 'Microsoft.OperationalInsights/workspaces',
          permissionsDisplayText: 'Read and Write permissions are required.',
          providerDisplayName: 'Workspace',
          scope: 'Workspace',
          requiredPermissions: { write: true, read: true, delete: true, action: false },
        },
      ],
      customs: customs.length ? customs.map((c) => ({ name: c.key, description: c.value })) : undefined,
    }),
    instructionSteps: [
      {
        title: `Connect ${r.names.title} to Microsoft Sentinel`,
        description: str(u.instructionsMarkdown).trim() || 'Provide the required values and select **Connect**.',
        instructions: buildInstructions(r),
      },
    ],
  });
  if (r.ui?.data.config.keepImportedUi === true && r.ui.data.extra) {
    // Imported layout wins for the parts the builder regenerates (instruction steps, graph queries, ...).
    return { ...cfg, ...r.ui.data.extra };
  }
  return withExtra(r.ui, cfg);
}

// ---------------------------------------------------------------------------------------
// Table and DCR
// ---------------------------------------------------------------------------------------

export function buildTableProperties(r: Resolved, s: ComputedSchema): Record<string, unknown> {
  const c = r.table?.data.config ?? {};
  return withExtra(
    r.table,
    clean({
      schema: { name: r.names.table, columns: s.tableColumns.map((col) => clean({ name: col.name, type: col.type, description: col.description })) },
      plan: str(c.plan) || undefined,
      retentionInDays: num(c.retentionInDays),
    }),
  );
}

export function buildDcrProperties(r: Resolved, s: ComputedSchema, dceId: unknown, workspaceId: unknown): Record<string, unknown> {
  return withExtra(r.dcr, {
    dataCollectionEndpointId: dceId,
    streamDeclarations: { [r.names.stream]: { columns: s.streamColumns } },
    destinations: { logAnalytics: [{ workspaceResourceId: workspaceId, name: r.names.destination }] },
    dataFlows: [{ streams: [r.names.stream], destinations: [r.names.destination], transformKql: s.kql, outputStream: `Custom-${r.names.table}` }],
  });
}

// ---------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------

const S = (ctx: RenderCtx, v: unknown) => render(v, ctx);
const workspaceRid = "resourceId('Microsoft.OperationalInsights/workspaces', parameters('workspaceName'))";

function deploymentParams(r: Resolved): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of r.params) {
    out[p.name] = p.secure
      ? { type: 'securestring', minLength: 1, metadata: { description: `${p.label}. Supplied at deployment; never stored in the template.` } }
      : { type: 'string', minLength: 1, metadata: { description: p.label } };
  }
  return out;
}

/** Directly deployable template: table, DCR, (DCE), definition and connector. */
export function buildStandaloneTemplate(r: Resolved, s: ComputedSchema): Record<string, unknown> {
  const ctx: RenderCtx = { depth: 1, paramLevel: 1 };
  const parameters: Record<string, unknown> = {
    workspaceName: { type: 'string', metadata: { description: 'Name of the Log Analytics workspace with Microsoft Sentinel enabled.' } },
    location: { type: 'string', defaultValue: '[resourceGroup().location]', metadata: { description: 'Region of the Log Analytics workspace.' } },
  };
  if (r.dce) parameters.dataCollectionEndpointName = { type: 'string', defaultValue: r.names.dce, metadata: { description: 'Name of the data collection endpoint to create.' } };
  else parameters.dataCollectionEndpointResourceId = { type: 'string', metadata: { description: 'Resource ID of an existing data collection endpoint in the workspace region.' } };
  Object.assign(parameters, deploymentParams(r));

  const variables = {
    workspaceResourceId: `[${workspaceRid}]`,
    dceResourceId: r.dce ? `[resourceId('${RESOURCE_TYPES.dce}', parameters('dataCollectionEndpointName'))]` : "[parameters('dataCollectionEndpointResourceId')]",
  };
  const tableId = `[resourceId('${RESOURCE_TYPES.tables}', parameters('workspaceName'), '${r.names.table}')]`;
  const dcrId = `[resourceId('${RESOURCE_TYPES.dcr}', '${r.names.dcr}')]`;
  const defId = `[extensionResourceId(variables('workspaceResourceId'), 'Microsoft.SecurityInsights/dataConnectorDefinitions', '${r.names.definition}')]`;

  const resources: Record<string, unknown>[] = [];
  if (r.dce) {
    resources.push({
      type: RESOURCE_TYPES.dce,
      apiVersion: API_VERSIONS.dce,
      name: "[parameters('dataCollectionEndpointName')]",
      location: "[parameters('location')]",
      properties: { networkAcls: { publicNetworkAccess: str(r.dce.data.config.publicNetworkAccess, 'Enabled') || 'Enabled' } },
    });
  }
  resources.push({
    type: RESOURCE_TYPES.tables,
    apiVersion: API_VERSIONS.tables,
    name: `[concat(parameters('workspaceName'), '/${r.names.table}')]`,
    properties: S(ctx, buildTableProperties(r, s)),
  });
  resources.push({
    type: RESOURCE_TYPES.dcr,
    apiVersion: API_VERSIONS.dcr,
    name: r.names.dcr,
    location: "[parameters('location')]",
    dependsOn: [tableId, ...(r.dce ? ["[variables('dceResourceId')]"] : [])],
    properties: S(ctx, buildDcrProperties(r, s, expr("variables('dceResourceId')", 1), expr("variables('workspaceResourceId')", 1))),
  });
  resources.push({
    type: RESOURCE_TYPES.dataConnectorDefinitions,
    apiVersion: API_VERSIONS.dataConnectorDefinitions,
    name: `[concat(parameters('workspaceName'), '/Microsoft.SecurityInsights/${r.names.definition}')]`,
    location: "[parameters('location')]",
    kind: 'Customizable',
    properties: { connectorUiConfig: S(ctx, buildConnectorUiConfig(r)) },
  });
  resources.push({
    type: RESOURCE_TYPES.dataConnectors,
    apiVersion: API_VERSIONS.dataConnectors,
    name: `[concat(parameters('workspaceName'), '/Microsoft.SecurityInsights/${r.names.instance}')]`,
    location: "[parameters('location')]",
    kind: 'RestApiPoller',
    dependsOn: [defId, dcrId],
    properties: S(ctx, buildConnectorProperties(r, 'standalone')),
  });
  return {
    $schema: ARM_SCHEMA,
    contentVersion: '1.0.0.0',
    metadata: { description: `${r.names.title} CCF connector. Generated by NoxCipher CCF Studio.` },
    parameters,
    variables,
    resources,
    outputs: {
      dataCollectionRuleImmutableId: { type: 'string', value: `[reference(${dcrId.slice(1, -1)}, '${API_VERSIONS.dcr}').immutableId]` },
      logsIngestionEndpoint: { type: 'string', value: `[reference(variables('dceResourceId'), '${API_VERSIONS.dce}').logsIngestion.endpoint]` },
    },
  };
}

export function buildStandaloneParameters(r: Resolved): Record<string, unknown> {
  const parameters: Record<string, unknown> = {
    workspaceName: { value: '<workspace-name>' },
  };
  if (!r.dce) parameters.dataCollectionEndpointResourceId = { value: '/subscriptions/<subscription-id>/resourceGroups/<resource-group>/providers/Microsoft.Insights/dataCollectionEndpoints/<dce-name>' };
  for (const p of r.params) {
    parameters[p.name] = p.secure
      ? { reference: { keyVault: { id: '/subscriptions/<subscription-id>/resourceGroups/<resource-group>/providers/Microsoft.KeyVault/vaults/<vault-name>' }, secretName: p.name } }
      : { value: `<${p.name}>` };
  }
  return { $schema: ARM_PARAMS_SCHEMA, contentVersion: '1.0.0.0', parameters };
}

export function solutionIds(r: Resolved) {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom';
  const meta = r.project.meta;
  return {
    solutionId: `${slug(meta.author || 'custom')}.${slug(meta.name)}-ccf`,
    solutionName: meta.displayName || r.names.title,
    version: /^\d+\.\d+\.\d+$/.test(meta.version) ? meta.version : '3.0.0',
  };
}

/** Content Hub solution template following the CCF documentation pattern. */
export function buildSolutionTemplate(r: Resolved, s: ComputedSchema): Record<string, unknown> {
  const ids = solutionIds(r);
  const meta = r.project.meta;
  const inner: RenderCtx = { depth: 2, paramLevel: 2 };
  const top: RenderCtx = { depth: 1, paramLevel: 1 };
  const wsId = "resourceId('Microsoft.OperationalInsights/workspaces', parameters('workspace'))";
  const pkgId = `[extensionResourceId(${wsId}, 'Microsoft.SecurityInsights/contentPackages', variables('_solutionId'))]`;
  const defParent = `[extensionResourceId(${wsId}, 'Microsoft.SecurityInsights/dataConnectorDefinitions', variables('_dataConnectorContentIdConnectorDefinition'))]`;
  const source = { kind: 'Solution', name: "[variables('_solutionName')]", sourceId: "[variables('_solutionId')]" };
  const author = { name: "[variables('_solutionAuthor')]" };
  const support = { name: "[variables('_solutionAuthor')]", tier: "[variables('_solutionTier')]" };
  const uiConfig = buildConnectorUiConfig(r);

  const definitionResource = (ctx: RenderCtx) => ({
    name: "[concat(parameters('workspace'),'/Microsoft.SecurityInsights/',variables('_dataConnectorContentIdConnectorDefinition'))]",
    apiVersion: API_VERSIONS.dataConnectorDefinitions,
    type: RESOURCE_TYPES.dataConnectorDefinitions,
    location: "[parameters('workspace-location')]",
    kind: 'Customizable',
    properties: { connectorUiConfig: render(uiConfig, ctx) },
  });
  const definitionMetadata = {
    name: "[concat(parameters('workspace'),'/Microsoft.SecurityInsights/',concat('DataConnector-', variables('_dataConnectorContentIdConnectorDefinition')))]",
    apiVersion: API_VERSIONS.metadata,
    type: RESOURCE_TYPES.metadata,
    properties: {
      parentId: defParent,
      contentId: "[variables('_dataConnectorContentIdConnectorDefinition')]",
      kind: 'DataConnector',
      version: "[variables('dataConnectorVersionConnectorDefinition')]",
      source, author, support,
    },
  };

  const secureParams: Record<string, unknown> = {};
  for (const p of r.params) secureParams[p.name] = p.secure ? { type: 'securestring', minLength: 1 } : { type: 'string', minLength: 1 };

  return {
    $schema: ARM_SCHEMA,
    contentVersion: '1.0.0.0',
    metadata: { author: meta.author || 'Custom', comments: 'Generated by NoxCipher CCF Studio. Content Hub solution package for a CCF RestApiPoller connector.' },
    parameters: {
      location: { type: 'string', minLength: 1, defaultValue: '[resourceGroup().location]', metadata: { description: 'Not used, but needed to pass arm-ttk test `Location-Should-Not-Be-Hardcoded`. We instead use the `workspace-location` which is derived from the LA workspace' } },
      'workspace-location': { type: 'string', defaultValue: '', metadata: { description: '[concat(\'Region to deploy solution resources -- separate from location selection\',parameters(\'location\'))]' } },
      subscription: { type: 'string', defaultValue: '[last(split(subscription().id, \'/\'))]', metadata: { description: 'subscription id where Microsoft Sentinel is setup' } },
      resourceGroupName: { type: 'string', defaultValue: '[resourceGroup().name]', metadata: { description: 'resource group name where Microsoft Sentinel is setup' } },
      workspace: { type: 'string', defaultValue: '', metadata: { description: 'Workspace name for Log Analytics where Microsoft Sentinel is setup' } },
    },
    variables: {
      workspaceResourceId: `[${wsId}]`,
      _solutionName: ids.solutionName,
      _solutionVersion: ids.version,
      _solutionAuthor: meta.author || 'Custom',
      _packageIcon: '',
      _solutionId: ids.solutionId,
      _solutionTier: 'Community',
      dataConnectorVersionConnectorDefinition: '1.0.0',
      dataConnectorVersionConnections: '1.0.0',
      _dataConnectorContentIdConnectorDefinition: r.names.definition,
      dataConnectorTemplateNameConnectorDefinition: "[concat(parameters('workspace'),'-dc-',uniquestring(variables('_dataConnectorContentIdConnectorDefinition')))]",
      _dataConnectorContentIdConnections: `${r.names.definition}Connections`,
      dataConnectorTemplateNameConnections: "[concat(parameters('workspace'),'-dc-',uniquestring(variables('_dataConnectorContentIdConnections')))]",
      _logAnalyticsTableId1: r.names.table,
    },
    resources: [
      {
        type: RESOURCE_TYPES.contentTemplates,
        apiVersion: API_VERSIONS.contentTemplates,
        name: "[concat(parameters('workspace'),'/Microsoft.SecurityInsights/', variables('dataConnectorTemplateNameConnectorDefinition'), variables('dataConnectorVersionConnectorDefinition'))]",
        location: "[parameters('workspace-location')]",
        dependsOn: [pkgId],
        properties: {
          contentId: "[variables('_dataConnectorContentIdConnectorDefinition')]",
          displayName: r.names.title,
          contentKind: 'DataConnector',
          mainTemplate: {
            $schema: ARM_SCHEMA,
            contentVersion: "[variables('dataConnectorVersionConnectorDefinition')]",
            parameters: {},
            variables: {},
            resources: [
              definitionResource(inner),
              definitionMetadata,
              {
                name: r.names.dcr,
                apiVersion: API_VERSIONS.dcrSolution,
                type: RESOURCE_TYPES.dcr,
                location: "[parameters('workspace-location')]",
                kind: null,
                properties: render(
                  buildDcrProperties(
                    r,
                    s,
                    expr("concat('/subscriptions/',parameters('subscription'),'/resourceGroups/',parameters('resourceGroupName'),'/providers/Microsoft.Insights/dataCollectionEndpoints/',parameters('workspace'))", 1),
                    expr("variables('workspaceResourceId')", 1),
                  ),
                  inner,
                ),
              },
              {
                name: `[concat(parameters('workspace'),'/','${r.names.table}')]`,
                apiVersion: API_VERSIONS.tables,
                type: RESOURCE_TYPES.tables,
                location: "[parameters('workspace-location')]",
                kind: null,
                properties: render(buildTableProperties(r, s), inner),
              },
            ],
          },
          packageKind: 'Solution',
          packageVersion: "[variables('_solutionVersion')]",
          packageName: "[variables('_solutionName')]",
          contentProductId: "[concat(substring(variables('_solutionId'), 0, min(length(variables('_solutionId')), 50)),'-','dc','-', uniqueString(concat(variables('_solutionId'),'-','DataConnector','-',variables('_dataConnectorContentIdConnectorDefinition'),'-', variables('dataConnectorVersionConnectorDefinition'))))]",
          packageId: "[variables('_solutionId')]",
          contentSchemaVersion: '3.0.0',
          version: "[variables('dataConnectorVersionConnectorDefinition')]",
        },
      },
      definitionResource(top),
      definitionMetadata,
      {
        type: RESOURCE_TYPES.contentTemplates,
        apiVersion: API_VERSIONS.contentTemplates,
        name: "[concat(parameters('workspace'),'/Microsoft.SecurityInsights/', variables('dataConnectorTemplateNameConnections'), variables('dataConnectorVersionConnections'))]",
        location: "[parameters('workspace-location')]",
        dependsOn: [pkgId],
        properties: {
          contentId: "[variables('_dataConnectorContentIdConnections')]",
          displayName: r.names.title,
          contentKind: 'ResourcesDataConnector',
          mainTemplate: {
            $schema: ARM_SCHEMA,
            contentVersion: "[variables('dataConnectorVersionConnections')]",
            parameters: {
              connectorDefinitionName: { defaultValue: r.names.definition, type: 'string', minLength: 1 },
              workspace: { defaultValue: "[parameters('workspace')]", type: 'string' },
              dcrConfig: { defaultValue: { dataCollectionEndpoint: 'data collection Endpoint', dataCollectionRuleImmutableId: 'data collection rule immutableId' }, type: 'object' },
              ...secureParams,
            },
            variables: { _dataConnectorContentIdConnections: "[variables('_dataConnectorContentIdConnections')]" },
            resources: [
              {
                name: "[[concat(parameters('workspace'),'/Microsoft.SecurityInsights/',concat('DataConnector-', variables('_dataConnectorContentIdConnections')))]",
                apiVersion: API_VERSIONS.metadata,
                type: RESOURCE_TYPES.metadata,
                properties: {
                  parentId: `[extensionResourceId(${wsId}, 'Microsoft.SecurityInsights/dataConnectors', variables('_dataConnectorContentIdConnections'))]`,
                  contentId: "[variables('_dataConnectorContentIdConnections')]",
                  kind: 'ResourcesDataConnector',
                  version: "[variables('dataConnectorVersionConnections')]",
                  source, author, support,
                },
              },
              {
                name: `[[concat(parameters('workspace'),'/Microsoft.SecurityInsights/', '${r.names.instance}')]`,
                apiVersion: API_VERSIONS.dataConnectors,
                type: RESOURCE_TYPES.dataConnectors,
                location: "[parameters('workspace-location')]",
                kind: 'RestApiPoller',
                properties: render(buildConnectorProperties(r, 'solution'), inner),
              },
            ],
          },
          packageKind: 'Solution',
          packageVersion: "[variables('_solutionVersion')]",
          packageName: "[variables('_solutionName')]",
          contentProductId: "[concat(substring(variables('_solutionId'), 0, min(length(variables('_solutionId')), 50)),'-','rdc','-', uniqueString(concat(variables('_solutionId'),'-','ResourcesDataConnector','-',variables('_dataConnectorContentIdConnections'),'-', variables('dataConnectorVersionConnections'))))]",
          packageId: "[variables('_solutionId')]",
          contentSchemaVersion: '3.0.0',
          version: "[variables('dataConnectorVersionConnections')]",
        },
      },
      {
        type: RESOURCE_TYPES.contentPackages,
        apiVersion: API_VERSIONS.contentPackages,
        name: "[concat(parameters('workspace'),'/Microsoft.SecurityInsights/', variables('_solutionId'))]",
        location: "[parameters('workspace-location')]",
        properties: {
          version: "[variables('_solutionVersion')]",
          kind: 'Solution',
          contentSchemaVersion: '3.0.0',
          displayName: "[variables('_solutionName')]",
          publisherDisplayName: "[variables('_solutionAuthor')]",
          descriptionHtml: escapeHtml(meta.description || `${r.names.title} connector for Microsoft Sentinel.`),
          contentKind: 'Solution',
          contentProductId: "[concat(substring(variables('_solutionId'), 0, min(length(variables('_solutionId')), 50)),'-','sl','-', uniqueString(concat(variables('_solutionId'),'-','Solution','-',variables('_solutionId'),'-', variables('_solutionVersion'))))]",
          id: "[concat(substring(variables('_solutionId'), 0, min(length(variables('_solutionId')), 50)),'-','sl','-', uniqueString(concat(variables('_solutionId'),'-','Solution','-',variables('_solutionId'),'-', variables('_solutionVersion'))))]",
          icon: "[variables('_packageIcon')]",
          contentId: "[variables('_solutionId')]",
          parentId: "[variables('_solutionId')]",
          source, author, support,
          dependencies: {
            operator: 'AND',
            criteria: [{ kind: 'DataConnector', contentId: "[variables('_dataConnectorContentIdConnectorDefinition')]", version: "[variables('dataConnectorVersionConnectorDefinition')]" }],
          },
          firstPublishDate: new Date().toISOString().slice(0, 10),
          providers: [r.names.publisher],
          categories: { domains: ['Security - Others'] },
        },
      },
    ],
    outputs: {},
  };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function buildCreateUiDefinition(r: Resolved): Record<string, unknown> {
  return {
    $schema: 'https://schema.management.azure.com/schemas/0.1.2-preview/CreateUIDefinition.MultiVm.json#',
    handler: 'Microsoft.Azure.CreateUIDef',
    version: '0.1.2-preview',
    parameters: {
      config: {
        isWizard: false,
        basics: {
          description: `**Note:** Please refer to the connector page after installation to finish setup.\n\n${r.names.title} connector built with the Codeless Connector Framework.`,
          subscription: { resourceProviders: ['Microsoft.OperationsManagement/solutions', 'Microsoft.OperationalInsights/workspaces/providers/alertRules', 'Microsoft.Insights/workbooks', 'Microsoft.Logic/workflows'] },
          location: { metadata: { hidden: 'Hiding location, we get it from the log analytics workspace' }, visible: false },
          resourceGroup: { allowExisting: true },
        },
      },
      basics: [
        { name: 'getLAWorkspace', type: 'Microsoft.Solutions.ArmApiControl', toolTip: 'This filters by workspaces that exist in the Resource Group selected', condition: '[greater(length(resourceGroup().name),0)]', request: { method: 'GET', path: "[concat(subscription().id,'/providers/Microsoft.OperationalInsights/workspaces?api-version=2020-08-01')]" } },
        { name: 'workspace', type: 'Microsoft.Common.DropDown', label: 'Workspace', placeholder: 'Select a workspace', toolTip: 'This dropdown will list only workspace that exists in the Resource Group selected', constraints: { allowedValues: "[map(filter(basics('getLAWorkspace').value, (filter) => contains(toLower(filter.id), toLower(resourceGroup().name))), (item) => parse(concat('{\"label\":\"', item.name, '\",\"value\":\"', item.name, '\"}')))]", required: true }, visible: true },
      ],
      steps: [
        { name: 'dataconnectors', label: 'Data Connectors', bladeTitle: 'Data Connectors', elements: [{ name: 'dataconnectors1-text', type: 'Microsoft.Common.TextBlock', options: { text: `This solution installs the ${r.names.title} data connector. After installing the solution, configure and enable it from Microsoft Sentinel > Data connectors.` } }] },
      ],
      outputs: {
        'workspace-location': "[first(map(filter(basics('getLAWorkspace').value, (filter) => and(contains(toLower(filter.id), toLower(resourceGroup().name)),equals(filter.name,basics('workspace')))), (item) => item.location))]",
        location: '[location()]',
        workspace: "[basics('workspace')]",
      },
    },
  };
}

// ---------------------------------------------------------------------------------------
// Artifact bundle
// ---------------------------------------------------------------------------------------

export interface Artifact {
  id: string;
  label: string;
  path: string;
  language: 'json' | 'kql' | 'markdown';
  content: string;
  description: string;
}

const J = (v: unknown) => JSON.stringify(v, null, 2) + '\n';

export interface GenerationResult {
  resolved: Resolved;
  schema: ComputedSchema;
  artifacts: Artifact[];
  objects: {
    standalone: Record<string, unknown>;
    solution: Record<string, unknown>;
    connector: Record<string, unknown>;
    definition: Record<string, unknown>;
    dcr: Record<string, unknown>;
    table: Record<string, unknown>;
  };
}

export function generate(project: Project): GenerationResult {
  const r = resolve(project);
  const s = computeSchema(r);
  const base = r.names.base;
  const repoCtx: RenderCtx = { depth: 0, paramLevel: 2, repo: true };

  const connector = {
    name: r.names.instance,
    apiVersion: API_VERSIONS.dataConnectors,
    type: 'Microsoft.SecurityInsights/dataConnectors',
    location: '{{location}}',
    kind: 'RestApiPoller',
    properties: render(buildConnectorProperties(r, 'solution'), repoCtx),
  };
  const definition = {
    name: r.names.definition,
    apiVersion: API_VERSIONS.dataConnectorDefinitions,
    type: 'Microsoft.SecurityInsights/dataConnectorDefinitions',
    location: '{{location}}',
    kind: 'Customizable',
    properties: { connectorUiConfig: render(buildConnectorUiConfig(r), { depth: 0, paramLevel: 1 }) },
  };
  const dcr = {
    name: r.names.dcr,
    apiVersion: API_VERSIONS.dcrSolution,
    type: RESOURCE_TYPES.dcr,
    location: '{{location}}',
    kind: null,
    properties: render(buildDcrProperties(r, s, expr('', 1, 'dataCollectionEndpointId'), expr('', 1, 'workspaceResourceId')), repoCtx),
  };
  const table = {
    name: r.names.table,
    apiVersion: API_VERSIONS.tables,
    type: RESOURCE_TYPES.tables,
    location: '{{location}}',
    kind: null,
    properties: render(buildTableProperties(r, s), { depth: 0, paramLevel: 1 }),
  };
  const standalone = buildStandaloneTemplate(r, s);
  const solution = buildSolutionTemplate(r, s);
  const ids = solutionIds(r);
  const solDir = `Solutions/${ids.solutionName.replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim() || base}`;
  const ccpDir = `${solDir}/Data Connectors/${base}_ccp`;

  const projectJson = J(exportProject(project));
  const artifacts: Artifact[] = [
    { id: 'standalone', label: 'ARM template (standalone)', path: 'deploy/azuredeploy.json', language: 'json', content: J(standalone), description: 'Deploys table, DCR, definition and connector directly with az deployment group create.' },
    { id: 'parameters', label: 'ARM parameters', path: 'deploy/azuredeploy.parameters.json', language: 'json', content: J(buildStandaloneParameters(r)), description: 'Parameters file. Secrets are Key Vault references; replace the <placeholders>.' },
    { id: 'solution', label: 'Solution mainTemplate', path: `${solDir}/Package/mainTemplate.json`, language: 'json', content: J(solution), description: 'Content Hub solution template (contentPackages + contentTemplates).' },
    { id: 'createUi', label: 'createUiDefinition', path: `${solDir}/Package/createUiDefinition.json`, language: 'json', content: J(buildCreateUiDefinition(r)), description: 'Portal deployment UI for the solution package.' },
    { id: 'definition', label: 'Connector definition', path: `${ccpDir}/${base}_DataConnectorDefinition.json`, language: 'json', content: J(definition), description: 'dataConnectorDefinitions (Customizable) resource.' },
    { id: 'connector', label: 'Connector instance', path: `${ccpDir}/${base}_PollingConfig.json`, language: 'json', content: J([connector]), description: 'dataConnectors (RestApiPoller) resource. Secrets are [[parameters()] references.' },
    { id: 'dcr', label: 'Data collection rule', path: `${ccpDir}/${base}_DCR.json`, language: 'json', content: J([dcr]), description: 'DCR with stream declaration, destination and transformKql.' },
    { id: 'table', label: 'Custom table', path: `${ccpDir}/${base}_Table.json`, language: 'json', content: J([table]), description: 'Log Analytics custom table definition.' },
    { id: 'kql', label: 'KQL transformation', path: `${ccpDir}/${base}_transform.kql`, language: 'kql', content: s.kql + '\n', description: 'transformKql used in the DCR dataFlow.' },
    { id: 'solutionData', label: 'Solution data file', path: `${solDir}/Data/Solution_${base}.json`, language: 'json', content: J({ Name: ids.solutionName, Author: project.meta.author || 'Custom', Logo: '', Description: project.meta.description || `${r.names.title} connector.`, 'Data Connectors': [`Data Connectors/${base}_ccp/${base}_DataConnectorDefinition.json`], BasePath: solDir, Version: ids.version, Metadata: 'SolutionMetadata.json', TemplateSpec: true, Is1PConnector: false }), description: 'Input for the Azure-Sentinel packaging tool.' },
    { id: 'solutionMeta', label: 'Solution metadata', path: `${solDir}/SolutionMetadata.json`, language: 'json', content: J({ publisherId: ids.solutionId.split('.')[0], offerId: ids.solutionId.split('.')[1], firstPublishDate: new Date().toISOString().slice(0, 10), providers: [r.names.publisher], categories: { domains: ['Security - Others'] }, support: { name: project.meta.author || 'Custom', tier: 'Community' } }), description: 'Content Hub solution metadata.' },
    { id: 'project', label: 'Project configuration', path: `${base}.ccfstudio.json`, language: 'json', content: projectJson, description: 'Re-importable NoxCipher CCF Studio project. Contains no secrets.' },
    { id: 'readme', label: 'README', path: 'README.md', language: 'markdown', content: deployReadme(r, ids.solutionName, solDir), description: 'Deployment instructions for this package.' },
  ];
  return { resolved: r, schema: s, artifacts, objects: { standalone, solution, connector, definition, dcr, table } };
}

export function exportProject(project: Project): Project {
  return { ...project, nodes: project.nodes.map((n) => ({ ...n, data: { ...n.data } })) };
}

function deployReadme(r: Resolved, solutionName: string, solDir: string): string {
  const secure = r.params.filter((p) => p.secure).map((p) => `\`${p.name}\``).join(', ') || 'none';
  return `# ${r.names.title} - Microsoft Sentinel CCF connector

Generated by NoxCipher CCF Studio. Review every file before deploying.

## Option 1: standalone deployment

Deploys the custom table \`${r.names.table}\`, the data collection rule \`${r.names.dcr}\`, the connector definition and the connector itself.

\`\`\`bash
az deployment group create \\
  --resource-group <resource-group> \\
  --template-file deploy/azuredeploy.json \\
  --parameters @deploy/azuredeploy.parameters.json
\`\`\`

Requirements:
- Microsoft Sentinel enabled on the workspace.
- ${r.dce ? 'The template creates a data collection endpoint.' : 'An existing data collection endpoint in the workspace region (dataCollectionEndpointResourceId).'}
- Secure parameters: ${secure}. Store them in Key Vault and reference them from the parameters file, or pass them on the command line. Do not commit them.

## Option 2: Content Hub solution

\`${solDir}/Package/mainTemplate.json\` follows the Content Hub solution layout (contentPackages + contentTemplates).
Deploy it to install "${solutionName}", then open **Microsoft Sentinel > Data connectors**, select the connector, fill in the fields and select **Connect**.
Sentinel creates the connector with the workspace data collection endpoint and the DCR immutable ID.

The \`Data Connectors/*_ccp\` files match the Azure-Sentinel repository layout for the packaging tool.

## Validate

- arm-ttk: \`Test-AzTemplate -TemplatePath ${solDir}/Package\`
- Check that the stream \`${r.names.stream}\` columns match the API response.
`;
}
