// Centralized Microsoft Sentinel CCF capability registry.
//
// Every API version, enum value and emitted property name the generator, validator and
// importer use comes from this file. When the framework changes, update it here.
//
// Sources (reviewed 2026-12):
//  - learn.microsoft.com/azure/sentinel/data-connector-connection-rules-reference
//  - learn.microsoft.com/azure/sentinel/create-codeless-connector
//  - learn.microsoft.com/azure/sentinel/data-connector-ui-definitions-reference
//  - Azure/Azure-Sentinel repository, Solutions/*/Data Connectors/*_ccp

import type { ConfigValue, NodeKind, PortType } from '../model/types';

export const DOCS = {
  connectionRules: 'https://learn.microsoft.com/azure/sentinel/data-connector-connection-rules-reference',
  createCcf: 'https://learn.microsoft.com/azure/sentinel/create-codeless-connector',
  uiDefinitions: 'https://learn.microsoft.com/azure/sentinel/data-connector-ui-definitions-reference',
  dcrTransform: 'https://learn.microsoft.com/azure/azure-monitor/essentials/data-collection-transformations-structure',
  tables: 'https://learn.microsoft.com/azure/azure-monitor/logs/create-custom-table',
  repo: 'https://github.com/Azure/Azure-Sentinel/tree/master/Solutions',
} as const;

export const API_VERSIONS = {
  dataConnectors: '2022-12-01-preview',
  dataConnectorDefinitions: '2022-09-01-preview',
  metadata: '2022-01-01-preview',
  contentTemplates: '2023-04-01-preview',
  contentPackages: '2023-04-01-preview',
  /** Version used by the Content Hub solution pattern in the CCF docs. */
  dcrSolution: '2021-09-01-preview',
  /** GA version used in the standalone deployment template. */
  dcr: '2022-06-01',
  dce: '2022-06-01',
  tables: '2022-10-01',
} as const;

export const RESOURCE_TYPES = {
  dataConnectors: 'Microsoft.OperationalInsights/workspaces/providers/dataConnectors',
  dataConnectorDefinitions: 'Microsoft.OperationalInsights/workspaces/providers/dataConnectorDefinitions',
  metadata: 'Microsoft.OperationalInsights/workspaces/providers/metadata',
  contentTemplates: 'Microsoft.OperationalInsights/workspaces/providers/contentTemplates',
  contentPackages: 'Microsoft.OperationalInsights/workspaces/providers/contentPackages',
  dcr: 'Microsoft.Insights/dataCollectionRules',
  dce: 'Microsoft.Insights/dataCollectionEndpoints',
  tables: 'Microsoft.OperationalInsights/workspaces/tables',
} as const;

export const ARM_SCHEMA = 'https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#';
export const ARM_PARAMS_SCHEMA = 'https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#';

/** Fixed redirect URI the docs require for OAuth2 authorization_code. */
export const OAUTH_REDIRECT_URI = 'https://portal.azure.com/TokenAuthorize/ExtensionName/Microsoft_Azure_Security_Insights';

export const AUTH_TYPES = ['Basic', 'APIKey', 'OAuth2', 'JwtToken'] as const;
export const OAUTH_GRANT_TYPES = ['client_credentials', 'authorization_code'] as const;
export const HTTP_METHODS = ['GET', 'POST'] as const;
export const PAGING_TYPES = [
  'LinkHeader',
  'PersistentLinkHeader',
  'NextPageUrl',
  'NextPageToken',
  'PersistentToken',
  'Offset',
  'CountBasedPaging',
] as const;
export const RESPONSE_FORMATS = ['json', 'csv', 'xml'] as const;
export const COMPRESSION_ALGOS = ['multi-gzip', 'deflate'] as const;
export const QUERY_TIME_FORMATS = ['UnixTimestamp', 'UnixTimestampInMills'] as const;
export const PAGING_PLACEMENTS = ['QueryString', 'RequestBody'] as const;
export const COLUMN_TYPES = ['string', 'int', 'long', 'real', 'boolean', 'datetime', 'dynamic', 'guid'] as const;
/** Built-in variables available to queryParameters / queryParametersTemplate. */
export const BUILTIN_VARIABLES = [
  { name: '_QueryWindowStartTime', scope: 'queryParameters, queryParametersTemplate' },
  { name: '_QueryWindowEndTime', scope: 'queryParameters, queryParametersTemplate' },
  { name: '_APIKeyName', scope: 'queryParametersTemplate' },
  { name: '_APIKey', scope: 'queryParametersTemplate' },
] as const;

/** Column names Log Analytics reserves; custom tables must not declare them. */
export const RESERVED_COLUMNS = [
  'TenantId', 'Type', '_ResourceId', '_SubscriptionId', '_ItemId', '_IsBillable', '_BilledSize',
  '_TimeReceived', 'SourceSystem', 'MG', 'ManagementGroupName', 'Computer', 'RawData',
];

/**
 * Documented property names per CCF object. The importer uses these to decide what can be
 * represented visually; the validator flags anything else as undocumented. Keys are
 * compared case-insensitively because the docs mix PascalCase and camelCase.
 */
export const DOCUMENTED_KEYS = {
  connectorProperties: ['connectorDefinitionName', 'auth', 'request', 'paging', 'response', 'dcrConfig', 'dataType', 'isActive'],
  authBasic: ['type', 'UserName', 'Password'],
  authApiKey: ['type', 'ApiKey', 'ApiKeyName', 'ApiKeyIdentifier', 'IsApiKeyInPostPayload'],
  authOAuth2: [
    'type', 'ClientId', 'ClientSecret', 'AuthorizationCode', 'Scope', 'RedirectUri', 'GrantType', 'TokenEndpoint',
    'TokenEndpointHeaders', 'TokenEndpointQueryParameters', 'AuthorizationEndpoint', 'AuthorizationEndpointHeaders',
    'AuthorizationEndpointQueryParameters',
  ],
  authJwt: [
    'type', 'UserName', 'Password', 'UserToken', 'UserTokenPrepend', 'NoAccessTokenPrepend', 'TokenEndpointHttpMethod',
    'TokenEndpoint', 'IsCredentialsInHeaders', 'IsJsonRequest', 'JwtTokenJsonPath', 'JwtTokenInResponseHeader',
    'JwtTokenHeaderName', 'JwtTokenIdentifier', 'QueryParameters', 'Headers', 'RequestTimeoutInSeconds',
  ],
  request: [
    'apiEndpoint', 'rateLimitQPS', 'paginatedCallsPerSecond', 'rateLimitConfig', 'queryWindowInMin', 'httpMethod',
    'queryTimeFormat', 'retryCount', 'timeoutInSeconds', 'isPostPayloadJson', 'headers', 'queryParameters',
    'queryParametersTemplate', 'startTimeAttributeName', 'endTimeAttributeName', 'queryTimeIntervalAttributeName',
    'queryTimeIntervalPrepend', 'queryTimeIntervalDelimiter', 'initialCheckpointTimeUtc',
  ],
  paging: [
    'pagingType', 'pagingInfoPlacement', 'pagingQueryParamOnly', 'linkHeaderTokenJsonPath', 'pageSize',
    'pageSizeParameterName', 'nextPageUrl', 'nextPageUrlQueryParameters', 'nextPageParaName', 'hasNextFlagJsonPath',
    'nextPageRequestHeader', 'nextPageUrlQueryParametersTemplate', 'nextPageTokenJsonPath', 'nextPageTokenResponseHeader',
    'offsetParaName', 'pageNumberParaName', 'zeroBasedIndexing', 'totalResultsJsonPath', 'pageNumberJsonPath',
    'pageCountJsonPath',
  ],
  response: [
    'eventsJsonPaths', 'format', 'successStatusJsonPath', 'successStatusValue', 'isGzipCompressed', 'compressionAlgo',
    'csvDelimiter', 'hasCsvHeader', 'hasCsvBoundary', 'csvEscape', 'convertChildPropertiesToArray',
  ],
  dcrConfig: ['streamName', 'dataCollectionEndpoint', 'dataCollectionRuleImmutableId'],
} as const;

// ---------------------------------------------------------------------------------------
// Node type definitions (palette components)
// ---------------------------------------------------------------------------------------

export type Support = 'native' | 'conceptual' | 'unsupported' | 'azure';

export const SUPPORT_LABEL: Record<Support, string> = {
  native: 'Native CCF',
  azure: 'Azure resource',
  conceptual: 'Conceptual',
  unsupported: 'Not supported by CCF',
};

export type FieldType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'select'
  | 'textarea'
  | 'kv'
  | 'list'
  | 'code'
  | 'param'
  | 'schema'
  | 'uiparams'
  | 'mapping';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  help?: string;
  placeholder?: string;
  options?: readonly string[];
  /** Field is required (optionally depending on other config values). */
  required?: boolean | ((c: Record<string, ConfigValue>) => boolean);
  showIf?: (c: Record<string, ConfigValue>) => boolean;
  language?: 'kql' | 'json';
  /** Holds a JSONPath expression; validated for syntax. */
  jsonPath?: boolean;
  min?: number;
  max?: number;
}

export type Category = 'Authentication' | 'API Configuration' | 'Pagination' | 'Data Processing' | 'Azure Resources';

export const CATEGORIES: Category[] = ['Authentication', 'API Configuration', 'Pagination', 'Data Processing', 'Azure Resources'];

export interface NodeTypeDef {
  kind: NodeKind;
  category: Category;
  label: string;
  short: string;
  icon: string;
  support: Support;
  supportNote?: string;
  out: PortType;
  accepts: PortType[];
  /** Only one node of this group may be active in a project (e.g. one auth method). */
  singletonGroup?: string;
  docs: string;
  docUrl: string;
  fields: FieldDef[];
  defaults: Record<string, ConfigValue>;
}

const isPost = (c: Record<string, ConfigValue>) => c.httpMethod === 'POST';
const pagingCommon: FieldDef[] = [
  { key: 'pageSize', label: 'Page size', type: 'number', min: 1, help: 'PageSize. Number of events per page.' },
  { key: 'pageSizeParameterName', label: 'Page size parameter', type: 'text', placeholder: 'limit', help: 'PageSizeParameterName. Query/body parameter that carries the page size.' },
  { key: 'pagingInfoPlacement', label: 'Paging info placement', type: 'select', options: ['', ...PAGING_PLACEMENTS], help: 'PagingInfoPlacement. RequestBody needs a POST request.' },
  { key: 'pagingQueryParamOnly', label: 'Paging params only', type: 'boolean', help: 'PagingQueryParamOnly. When true, CCF drops every non-paging query parameter on subsequent pages.' },
];

export const NODE_TYPES: NodeTypeDef[] = [
  // ---------------- Authentication ----------------
  {
    kind: 'auth.basic', category: 'Authentication', label: 'Basic Authentication', short: 'Basic', icon: 'KeyRound',
    support: 'native', out: 'auth', accepts: [], singletonGroup: 'auth', docUrl: DOCS.connectionRules,
    docs: 'auth.type = "Basic". UserName and Password are collected on the connector page in Sentinel and passed as secure deployment parameters. Values are never stored in this project.',
    fields: [
      { key: 'userNameParam', label: 'Username parameter', type: 'param', required: true, help: 'Name of the deployment parameter / UI textbox that carries the username.' },
      { key: 'passwordParam', label: 'Password parameter', type: 'param', required: true, help: 'Secure parameter name. Rendered as a password textbox.' },
    ],
    defaults: { userNameParam: 'username', passwordParam: 'password' },
  },
  {
    kind: 'auth.apikey', category: 'Authentication', label: 'API Key', short: 'API key', icon: 'Key',
    support: 'native', out: 'auth', accepts: [], singletonGroup: 'auth', docUrl: DOCS.connectionRules,
    docs: 'auth.type = "APIKey". By default CCF sends the header "Authorization: token <key>". Set ApiKeyName to the header name and ApiKeyIdentifier to the prefix (for example "Bearer"); leave the identifier empty to send the bare key.',
    fields: [
      { key: 'apiKeyParam', label: 'API key parameter', type: 'param', required: true },
      { key: 'apiKeyName', label: 'Header name (ApiKeyName)', type: 'text', placeholder: 'Authorization', help: 'Default "Authorization".' },
      { key: 'apiKeyIdentifier', label: 'Prefix (ApiKeyIdentifier)', type: 'text', placeholder: 'token', help: 'Default "token". Empty string sends the bare key.' },
      { key: 'isApiKeyInPostPayload', label: 'Send key in POST body', type: 'boolean', help: 'IsApiKeyInPostPayload.' },
    ],
    defaults: { apiKeyParam: 'apiKey', apiKeyName: 'Authorization', apiKeyIdentifier: 'Bearer', isApiKeyInPostPayload: false },
  },
  {
    kind: 'auth.oauth2_cc', category: 'Authentication', label: 'OAuth 2.0 Client Credentials', short: 'OAuth2 CC', icon: 'ShieldCheck',
    support: 'native', out: 'auth', accepts: [], singletonGroup: 'auth', docUrl: DOCS.connectionRules,
    docs: 'auth.type = "OAuth2", GrantType = "client_credentials". CCF requests and renews the access token itself. Client certificate credentials are not supported.',
    fields: [
      { key: 'tokenEndpoint', label: 'Token endpoint', type: 'text', required: true, placeholder: 'https://login.contoso.example/oauth2/token' },
      { key: 'clientIdParam', label: 'Client ID parameter', type: 'param', required: true },
      { key: 'clientSecretParam', label: 'Client secret parameter', type: 'param', required: true },
      { key: 'scope', label: 'Scope', type: 'text', help: 'Space-separated. Optional for client_credentials.' },
      { key: 'tokenEndpointHeaders', label: 'Token endpoint headers', type: 'kv' },
      { key: 'tokenEndpointQueryParameters', label: 'Token endpoint query parameters', type: 'kv' },
    ],
    defaults: { tokenEndpoint: '', clientIdParam: 'clientId', clientSecretParam: 'clientSecret', scope: '', tokenEndpointHeaders: [{ key: 'Content-Type', value: 'application/x-www-form-urlencoded' }], tokenEndpointQueryParameters: [] },
  },
  {
    kind: 'auth.oauth2_code', category: 'Authentication', label: 'OAuth 2.0 Authorization Code', short: 'OAuth2 code', icon: 'ShieldCheck',
    support: 'native', out: 'auth', accepts: [], singletonGroup: 'auth', docUrl: DOCS.connectionRules,
    docs: 'auth.type = "OAuth2", GrantType = "authorization_code". The Sentinel connector page shows an OAuthForm; the user signs in and Sentinel stores the code. RedirectUri must be the fixed Sentinel portal URI. CCF refreshes the token automatically.',
    fields: [
      { key: 'authorizationEndpoint', label: 'Authorization endpoint', type: 'text', required: true, placeholder: 'https://auth.contoso.example/oauth2/authorize' },
      { key: 'tokenEndpoint', label: 'Token endpoint', type: 'text', required: true },
      { key: 'clientIdParam', label: 'Client ID parameter', type: 'param', required: true },
      { key: 'clientSecretParam', label: 'Client secret parameter', type: 'param', required: true },
      { key: 'authorizationCodeParam', label: 'Authorization code parameter', type: 'param', required: true, help: 'Filled by the OAuthForm at connect time.' },
      { key: 'scope', label: 'Scope', type: 'text', required: true, help: 'Required for authorization_code.' },
      { key: 'redirectUri', label: 'Redirect URI', type: 'text', required: true, help: 'Must be the Sentinel TokenAuthorize URI.' },
      { key: 'tokenEndpointHeaders', label: 'Token endpoint headers', type: 'kv' },
      { key: 'tokenEndpointQueryParameters', label: 'Token endpoint query parameters', type: 'kv' },
      { key: 'authorizationEndpointHeaders', label: 'Authorization endpoint headers', type: 'kv' },
      { key: 'authorizationEndpointQueryParameters', label: 'Authorization endpoint query parameters', type: 'kv' },
    ],
    defaults: {
      authorizationEndpoint: '', tokenEndpoint: '', clientIdParam: 'clientId', clientSecretParam: 'clientSecret',
      authorizationCodeParam: 'authorizationCode', scope: '', redirectUri: OAUTH_REDIRECT_URI, tokenEndpointHeaders: [],
      tokenEndpointQueryParameters: [], authorizationEndpointHeaders: [], authorizationEndpointQueryParameters: [{ key: 'prompt', value: 'consent' }],
    },
  },
  {
    kind: 'auth.oauth2_refresh', category: 'Authentication', label: 'OAuth 2.0 Refresh Token', short: 'Refresh token', icon: 'RefreshCw',
    support: 'conceptual', supportNote: 'CCF has no separate refresh-token grant. Refresh is automatic within authorization_code; this node is generated as OAuth2 authorization_code.',
    out: 'auth', accepts: [], singletonGroup: 'auth', docUrl: DOCS.connectionRules,
    docs: 'Conceptual component. CCF only accepts GrantType "client_credentials" or "authorization_code". Token refresh happens inside the authorization_code flow, so this node is exported as an authorization_code configuration. A long-lived refresh token cannot be supplied directly.',
    fields: [
      { key: 'authorizationEndpoint', label: 'Authorization endpoint', type: 'text', required: true },
      { key: 'tokenEndpoint', label: 'Token endpoint', type: 'text', required: true },
      { key: 'clientIdParam', label: 'Client ID parameter', type: 'param', required: true },
      { key: 'clientSecretParam', label: 'Client secret parameter', type: 'param', required: true },
      { key: 'authorizationCodeParam', label: 'Authorization code parameter', type: 'param', required: true },
      { key: 'scope', label: 'Scope', type: 'text', required: true, help: 'Include offline_access (or the provider equivalent) so a refresh token is issued.' },
      { key: 'redirectUri', label: 'Redirect URI', type: 'text', required: true },
      { key: 'tokenEndpointHeaders', label: 'Token endpoint headers', type: 'kv' },
      { key: 'tokenEndpointQueryParameters', label: 'Token endpoint query parameters', type: 'kv' },
    ],
    defaults: {
      authorizationEndpoint: '', tokenEndpoint: '', clientIdParam: 'clientId', clientSecretParam: 'clientSecret',
      authorizationCodeParam: 'authorizationCode', scope: 'offline_access', redirectUri: OAUTH_REDIRECT_URI, tokenEndpointHeaders: [], tokenEndpointQueryParameters: [],
    },
  },
  {
    kind: 'auth.jwt', category: 'Authentication', label: 'JWT Token', short: 'JWT', icon: 'FileKey',
    support: 'native', out: 'auth', accepts: [], singletonGroup: 'auth', docUrl: DOCS.connectionRules,
    docs: 'auth.type = "JwtToken". CCF exchanges username/password at TokenEndpoint for a JWT and sends it in the Authorization header.',
    fields: [
      { key: 'tokenEndpoint', label: 'Token endpoint', type: 'text', required: true },
      { key: 'userNameParam', label: 'Username parameter', type: 'param', required: true },
      { key: 'passwordParam', label: 'Password parameter', type: 'param', required: true },
      { key: 'userNameKey', label: 'Username body key', type: 'text', placeholder: 'username', help: 'Key used in the token request body (ignored when credentials go in headers).' },
      { key: 'passwordKey', label: 'Password body key', type: 'text', placeholder: 'password' },
      { key: 'tokenEndpointHttpMethod', label: 'Token request method', type: 'select', options: ['', 'Post', 'Get'] },
      { key: 'isCredentialsInHeaders', label: 'Credentials in Basic header', type: 'boolean' },
      { key: 'isJsonRequest', label: 'JSON token request', type: 'boolean' },
      { key: 'jwtTokenJsonPath', label: 'Token JSON path', type: 'text', placeholder: '$.access_token', jsonPath: true },
      { key: 'jwtTokenInResponseHeader', label: 'Token in response header', type: 'boolean' },
      { key: 'jwtTokenHeaderName', label: 'Token header name', type: 'text', showIf: (c) => !!c.jwtTokenInResponseHeader },
      { key: 'requestTimeoutInSeconds', label: 'Token request timeout (s)', type: 'number', min: 1, max: 300 },
      { key: 'headers', label: 'Token request headers', type: 'kv' },
    ],
    defaults: { tokenEndpoint: '', userNameParam: 'username', passwordParam: 'password', userNameKey: 'username', passwordKey: 'password', tokenEndpointHttpMethod: '', isCredentialsInHeaders: false, isJsonRequest: true, jwtTokenJsonPath: '$.access_token', jwtTokenInResponseHeader: false, headers: [] },
  },
  {
    kind: 'auth.none', category: 'Authentication', label: 'No Authentication', short: 'None', icon: 'LockOpen',
    support: 'unsupported', supportNote: 'CCF requires an auth object. There is no documented anonymous auth type.',
    out: 'auth', accepts: [], singletonGroup: 'auth', docUrl: DOCS.connectionRules,
    docs: 'Not supported. properties.auth is required on a RestApiPoller connector and the documented types are Basic, APIKey, OAuth2 and JwtToken. Use this node only while prototyping in the playground; export is blocked while it is connected.',
    fields: [], defaults: {},
  },

  // ---------------- API Configuration ----------------
  {
    kind: 'api.endpoint', category: 'API Configuration', label: 'REST API endpoint', short: 'Endpoint', icon: 'Globe',
    support: 'native', out: 'request', accepts: ['auth', 'reqopt'], singletonGroup: 'endpoint', docUrl: DOCS.connectionRules,
    docs: 'request.apiEndpoint. Use {{paramName}} to insert a connector UI parameter (declared in a Dynamic parameters node), for example https://{{domain}}/api/v1/logs. It is exported as an ARM concat() expression.',
    fields: [{ key: 'apiEndpoint', label: 'API endpoint URL', type: 'text', required: true, placeholder: 'https://api.contoso.example/v1/audit' }],
    defaults: { apiEndpoint: '' },
  },
  {
    kind: 'api.method', category: 'API Configuration', label: 'HTTP method', short: 'Method', icon: 'ArrowLeftRight',
    support: 'native', out: 'reqopt', accepts: [], singletonGroup: 'method', docUrl: DOCS.connectionRules,
    docs: 'request.httpMethod: GET (default) or POST. isPostPayloadJson sends the POST payload as JSON instead of form data.',
    fields: [
      { key: 'httpMethod', label: 'Method', type: 'select', options: HTTP_METHODS, required: true },
      { key: 'isPostPayloadJson', label: 'POST payload is JSON', type: 'boolean', showIf: isPost },
    ],
    defaults: { httpMethod: 'GET', isPostPayloadJson: true },
  },
  {
    kind: 'api.headers', category: 'API Configuration', label: 'Request headers', short: 'Headers', icon: 'Rows3',
    support: 'native', out: 'reqopt', accepts: [], docUrl: DOCS.connectionRules,
    docs: 'request.headers. Never put credentials here; use an authentication node so the value is a secure parameter. {{paramName}} references are allowed.',
    fields: [{ key: 'headers', label: 'Headers', type: 'kv' }],
    defaults: { headers: [{ key: 'Accept', value: 'application/json' }] },
  },
  {
    kind: 'api.query', category: 'API Configuration', label: 'Query parameters', short: 'Query', icon: 'SlidersHorizontal',
    support: 'native', out: 'reqopt', accepts: [], docUrl: DOCS.connectionRules,
    docs: 'request.queryParameters. Values may use the built-in variables {_QueryWindowStartTime} and {_QueryWindowEndTime}.',
    fields: [{ key: 'queryParameters', label: 'Query parameters', type: 'kv' }],
    defaults: { queryParameters: [] },
  },
  {
    kind: 'api.body', category: 'API Configuration', label: 'Request body', short: 'Body', icon: 'Braces',
    support: 'native', out: 'reqopt', accepts: [], singletonGroup: 'template', docUrl: DOCS.connectionRules,
    docs: 'request.queryParametersTemplate. For POST requests this is the request payload. Built-in variables {_QueryWindowStartTime}, {_QueryWindowEndTime}, {_APIKeyName} and {_APIKey} are substituted by CCF.',
    fields: [{ key: 'queryParametersTemplate', label: 'Body template', type: 'code', language: 'json', required: true }],
    defaults: { queryParametersTemplate: '{\n  "from": "{_QueryWindowStartTime}",\n  "to": "{_QueryWindowEndTime}"\n}' },
  },
  {
    kind: 'api.dynamic', category: 'API Configuration', label: 'Dynamic parameters', short: 'Parameters', icon: 'Variable',
    support: 'native', out: 'reqopt', accepts: [], docUrl: DOCS.createCcf,
    docs: 'Connector page inputs (Textbox instructions). Each becomes a deployment parameter that endpoint, header and query values can reference as {{name}}. The built-in time variables are listed for reference.',
    fields: [{ key: 'params', label: 'Connector UI parameters', type: 'uiparams' }],
    defaults: { params: [{ name: 'domain', label: 'API domain', kind: 'text', placeholder: 'api.contoso.example', required: true }] },
  },
  {
    kind: 'api.polling', category: 'API Configuration', label: 'Polling interval', short: 'Polling', icon: 'Timer',
    support: 'native', out: 'reqopt', accepts: [], singletonGroup: 'polling', docUrl: DOCS.connectionRules,
    docs: 'request.queryWindowInMin (minimum 1, default 5) sets how often CCF polls and the size of the time window. Rate limit and retry settings live here too.',
    fields: [
      { key: 'queryWindowInMin', label: 'Query window (minutes)', type: 'number', min: 1 },
      { key: 'rateLimitQPS', label: 'Rate limit (QPS)', type: 'number', min: 1 },
      { key: 'paginatedCallsPerSecond', label: 'Paginated calls / second', type: 'number', min: 0, max: 1000 },
      { key: 'retryCount', label: 'Retry count', type: 'number', min: 1, max: 6 },
      { key: 'timeoutInSeconds', label: 'Timeout (seconds)', type: 'number', min: 1, max: 300 },
    ],
    defaults: { queryWindowInMin: 5, retryCount: 3, timeoutInSeconds: 60 },
  },
  {
    kind: 'api.timewindow', category: 'API Configuration', label: 'Time window configuration', short: 'Time window', icon: 'CalendarRange',
    support: 'native', out: 'reqopt', accepts: [], singletonGroup: 'timewindow', docUrl: DOCS.connectionRules,
    docs: 'Either a start/end attribute pair (?start=..&end=..) or a single interval attribute (<prepend><start><delimiter><end>). queryTimeFormat defaults to ISO 8601 UTC; UnixTimestamp, UnixTimestampInMills or a .NET date format string are also accepted.',
    fields: [
      { key: 'mode', label: 'Mode', type: 'select', options: ['startEnd', 'interval', 'startOnly'] },
      { key: 'startTimeAttributeName', label: 'Start time attribute', type: 'text', showIf: (c) => c.mode !== 'interval', required: (c) => c.mode !== 'interval' },
      { key: 'endTimeAttributeName', label: 'End time attribute', type: 'text', showIf: (c) => c.mode === 'startEnd', required: (c) => c.mode === 'startEnd' },
      { key: 'queryTimeIntervalAttributeName', label: 'Interval attribute', type: 'text', showIf: (c) => c.mode === 'interval', required: (c) => c.mode === 'interval' },
      { key: 'queryTimeIntervalPrepend', label: 'Interval prepend', type: 'text', showIf: (c) => c.mode === 'interval', required: (c) => c.mode === 'interval' },
      { key: 'queryTimeIntervalDelimiter', label: 'Interval delimiter', type: 'text', showIf: (c) => c.mode === 'interval', required: (c) => c.mode === 'interval' },
      { key: 'queryTimeFormat', label: 'Time format', type: 'text', placeholder: 'ISO 8601 (default) | UnixTimestamp | UnixTimestampInMills | yyyy-MM-ddTHH:mm:ssZ' },
      { key: 'initialCheckpointTimeUtc', label: 'Initial checkpoint (UTC)', type: 'text', placeholder: '2026-01-01T00:00:00Z', showIf: (c) => c.mode === 'startOnly', help: 'Used only on the first poll, with a start attribute and no end attribute.' },
    ],
    defaults: { mode: 'startEnd', startTimeAttributeName: 'since', endTimeAttributeName: 'until', queryTimeFormat: '' },
  },

  // ---------------- Pagination ----------------
  {
    kind: 'paging.nextUrl', category: 'Pagination', label: 'Next-page URL', short: 'NextPageUrl', icon: 'LinkHorizontal',
    support: 'native', out: 'paging', accepts: ['request'], singletonGroup: 'paging', docUrl: DOCS.connectionRules,
    docs: 'pagingType "NextPageUrl". The response contains the full URL of the next page. Point nextPageTokenJsonPath at it (the docs example uses this key), optionally with hasNextFlagJsonPath.',
    fields: [
      { key: 'nextPageTokenJsonPath', label: 'Next URL JSON path', type: 'text', required: true, jsonPath: true, placeholder: '$.next' },
      { key: 'hasNextFlagJsonPath', label: 'Has-next flag JSON path', type: 'text', jsonPath: true },
      { key: 'nextPageRequestHeader', label: 'Next page request header', type: 'text' },
      { key: 'nextPageUrlQueryParameters', label: 'Next URL query parameters', type: 'kv' },
      ...pagingCommon,
    ],
    defaults: { pagingType: 'NextPageUrl', nextPageTokenJsonPath: '$.next', nextPageUrlQueryParameters: [] },
  },
  {
    kind: 'paging.token', category: 'Pagination', label: 'Continuation token', short: 'NextPageToken', icon: 'Ticket',
    support: 'native', out: 'paging', accepts: ['request'], singletonGroup: 'paging', docUrl: DOCS.connectionRules,
    docs: 'pagingType "NextPageToken" (or "PersistentToken" to keep the token across polling windows). CCF reads the token from nextPageTokenJsonPath (or a response header) and sends it as nextPageParaName.',
    fields: [
      { key: 'persistent', label: 'Persist token across windows (PersistentToken)', type: 'boolean' },
      { key: 'nextPageTokenJsonPath', label: 'Token JSON path', type: 'text', jsonPath: true, placeholder: '$.nextPageToken', required: (c) => !c.nextPageTokenResponseHeader },
      { key: 'nextPageTokenResponseHeader', label: 'Token response header', type: 'text', help: 'Used when the JSON path is empty.' },
      { key: 'nextPageParaName', label: 'Token parameter name', type: 'text', required: true },
      { key: 'hasNextFlagJsonPath', label: 'Has-next flag JSON path', type: 'text', jsonPath: true },
      { key: 'nextPageRequestHeader', label: 'Send token in header', type: 'text' },
      ...pagingCommon,
    ],
    defaults: { persistent: false, nextPageTokenJsonPath: '$.nextPageToken', nextPageParaName: 'pageToken' },
  },
  {
    kind: 'paging.cursor', category: 'Pagination', label: 'Cursor-based pagination', short: 'Cursor', icon: 'MousePointerClick',
    support: 'native', supportNote: 'Exported as pagingType NextPageToken / PersistentToken; CCF has no distinct "cursor" type.',
    out: 'paging', accepts: ['request'], singletonGroup: 'paging', docUrl: DOCS.connectionRules,
    docs: 'Cursor APIs return an opaque cursor that is sent back on the next call. CCF models this with NextPageToken; enable persistence when the cursor must survive between polling windows (PersistentToken).',
    fields: [
      { key: 'persistent', label: 'Persist cursor across windows', type: 'boolean' },
      { key: 'nextPageTokenJsonPath', label: 'Cursor JSON path', type: 'text', jsonPath: true, required: true, placeholder: '$.meta.cursor' },
      { key: 'nextPageParaName', label: 'Cursor parameter name', type: 'text', required: true, placeholder: 'cursor' },
      { key: 'hasNextFlagJsonPath', label: 'Has-more flag JSON path', type: 'text', jsonPath: true },
      ...pagingCommon,
    ],
    defaults: { persistent: true, nextPageTokenJsonPath: '$.cursor', nextPageParaName: 'cursor' },
  },
  {
    kind: 'paging.offset', category: 'Pagination', label: 'Offset-based pagination', short: 'Offset', icon: 'ListOrdered',
    support: 'native', out: 'paging', accepts: ['request'], singletonGroup: 'paging', docUrl: DOCS.connectionRules,
    docs: 'pagingType "Offset". CCF computes the offset as the number of events ingested so far and sends it as offsetParaName.',
    fields: [
      { key: 'offsetParaName', label: 'Offset parameter name', type: 'text', required: true, placeholder: 'offset' },
      ...pagingCommon,
    ],
    defaults: { offsetParaName: 'offset', pageSize: 100, pageSizeParameterName: 'limit' },
  },
  {
    kind: 'paging.page', category: 'Pagination', label: 'Page-number pagination', short: 'Page number', icon: 'BookOpen',
    support: 'native', out: 'paging', accepts: ['request'], singletonGroup: 'paging', docUrl: DOCS.connectionRules,
    docs: 'pagingType "CountBasedPaging". pageNumberParaName is required. When totalResultsJsonPath is set, pageNumberJsonPath and pageCountJsonPath are required too.',
    fields: [
      { key: 'pageNumberParaName', label: 'Page number parameter', type: 'text', required: true, placeholder: 'page' },
      { key: 'zeroBasedIndexing', label: 'Zero-based page index', type: 'boolean' },
      { key: 'hasNextFlagJsonPath', label: 'Has-next flag JSON path', type: 'text', jsonPath: true },
      { key: 'totalResultsJsonPath', label: 'Total results JSON path', type: 'text', jsonPath: true },
      { key: 'pageNumberJsonPath', label: 'Page number JSON path', type: 'text', jsonPath: true, required: (c) => !!c.totalResultsJsonPath },
      { key: 'pageCountJsonPath', label: 'Page count JSON path', type: 'text', jsonPath: true, required: (c) => !!c.totalResultsJsonPath },
      ...pagingCommon,
    ],
    defaults: { pageNumberParaName: 'page', zeroBasedIndexing: false, pageSize: 100, pageSizeParameterName: 'per_page' },
  },
  {
    kind: 'paging.link', category: 'Pagination', label: 'Link header', short: 'LinkHeader', icon: 'Link',
    support: 'native', out: 'paging', accepts: ['request'], singletonGroup: 'paging', docUrl: DOCS.connectionRules,
    docs: 'pagingType "LinkHeader" (RFC 5988 Link: <...>; rel="next"), or "PersistentLinkHeader" to keep the link across windows. Only one query per connector runs at a time with the persistent variant.',
    fields: [
      { key: 'persistent', label: 'Persist link (PersistentLinkHeader)', type: 'boolean' },
      { key: 'linkHeaderTokenJsonPath', label: 'Link token JSON path', type: 'text', jsonPath: true },
      ...pagingCommon,
    ],
    defaults: { persistent: false },
  },

  // ---------------- Data Processing ----------------
  {
    kind: 'data.response', category: 'Data Processing', label: 'JSON response extraction', short: 'Response', icon: 'FileBraces',
    support: 'native', out: 'response', accepts: ['request', 'paging', 'respopt'], singletonGroup: 'response', docUrl: DOCS.connectionRules,
    docs: 'properties.response. format is required (json, csv or xml). Connect an Event array selection node to set eventsJsonPaths; otherwise "$" is used.',
    fields: [
      { key: 'format', label: 'Format', type: 'select', options: RESPONSE_FORMATS, required: true },
      { key: 'isGzipCompressed', label: 'Gzip compressed', type: 'boolean' },
      { key: 'compressionAlgo', label: 'Compression algorithm', type: 'select', options: ['', ...COMPRESSION_ALGOS] },
      { key: 'convertChildPropertiesToArray', label: 'Convert child properties to array', type: 'boolean', help: 'For responses that return an object keyed by id instead of a list.' },
      { key: 'csvDelimiter', label: 'CSV delimiter', type: 'text', showIf: (c) => c.format === 'csv' },
      { key: 'hasCsvHeader', label: 'CSV has header', type: 'boolean', showIf: (c) => c.format === 'csv' },
      { key: 'hasCsvBoundary', label: 'CSV has boundary', type: 'boolean', showIf: (c) => c.format === 'csv' },
      { key: 'csvEscape', label: 'CSV escape', type: 'text', showIf: (c) => c.format === 'csv' },
    ],
    defaults: { format: 'json', isGzipCompressed: false },
  },
  {
    kind: 'data.jsonpath', category: 'Data Processing', label: 'JSON path configuration', short: 'Success status', icon: 'Route',
    support: 'native', out: 'respopt', accepts: [], singletonGroup: 'status', docUrl: DOCS.connectionRules,
    docs: 'response.successStatusJsonPath + successStatusValue. CCF treats a response as successful only when the value at the path equals the expected value.',
    fields: [
      { key: 'successStatusJsonPath', label: 'Success status JSON path', type: 'text', jsonPath: true, required: true, placeholder: '$.status' },
      { key: 'successStatusValue', label: 'Expected value', type: 'text', required: true, placeholder: 'success' },
    ],
    defaults: { successStatusJsonPath: '$.status', successStatusValue: 'success' },
  },
  {
    kind: 'data.events', category: 'Data Processing', label: 'Event array selection', short: 'Events path', icon: 'ListTree',
    support: 'native', out: 'respopt', accepts: [], singletonGroup: 'events', docUrl: DOCS.connectionRules,
    docs: 'response.eventsJsonPaths. One or more JSONPath expressions that select the event records, for example $.data or $.value. The API playground can detect it for you.',
    fields: [{ key: 'eventsJsonPaths', label: 'Event JSON paths', type: 'list', required: true, jsonPath: true }],
    defaults: { eventsJsonPaths: ['$.data'] },
  },
  {
    kind: 'data.fieldmap', category: 'Data Processing', label: 'Field mapping', short: 'Field map', icon: 'ArrowRightLeft',
    support: 'native', supportNote: 'Implemented as KQL in the DCR transformKql.',
    out: 'xformopt', accepts: [], docUrl: DOCS.dcrTransform,
    docs: 'Renames or casts source fields into table columns. Generated as project expressions in the DCR transformation. Use dotted paths (actor.email) to flatten nested objects.',
    fields: [{ key: 'mappings', label: 'Mappings', type: 'mapping' }],
    defaults: { mappings: [] },
  },
  {
    kind: 'data.timestamp', category: 'Data Processing', label: 'Timestamp mapping', short: 'TimeGenerated', icon: 'Clock',
    support: 'native', supportNote: 'Implemented as KQL in the DCR transformKql.',
    out: 'xformopt', accepts: [], singletonGroup: 'timestamp', docUrl: DOCS.dcrTransform,
    docs: 'Sets TimeGenerated from a source field. Every Log Analytics table needs TimeGenerated (datetime). If no field is mapped, now() is used.',
    fields: [
      { key: 'sourceField', label: 'Source field', type: 'text', required: true, placeholder: 'published' },
      { key: 'format', label: 'Source format', type: 'select', options: ['iso8601', 'unixSeconds', 'unixMillis'] },
    ],
    defaults: { sourceField: '', format: 'iso8601' },
  },
  {
    kind: 'data.kql', category: 'Data Processing', label: 'KQL transformation', short: 'KQL', icon: 'CodeXml',
    support: 'native', out: 'stream', accepts: ['response', 'xformopt'], singletonGroup: 'kql', docUrl: DOCS.dcrTransform,
    docs: 'DCR dataFlows[].transformKql. Auto mode builds the query from the table schema, field mapping and timestamp mapping. Custom mode uses your query; DCR transformations support a subset of KQL and must start from "source".',
    fields: [
      { key: 'mode', label: 'Mode', type: 'select', options: ['auto', 'custom'] },
      { key: 'query', label: 'Custom KQL', type: 'code', language: 'kql', showIf: (c) => c.mode === 'custom', required: (c) => c.mode === 'custom' },
    ],
    defaults: { mode: 'auto', query: 'source\n| extend TimeGenerated = now()' },
  },

  // ---------------- Azure Resources ----------------
  {
    kind: 'az.dce', category: 'Azure Resources', label: 'Data Collection Endpoint', short: 'DCE', icon: 'Server',
    support: 'azure', supportNote: 'Standalone template only. Content Hub solutions use the DCE Sentinel creates for the workspace.',
    out: 'dce', accepts: [], singletonGroup: 'dce', docUrl: DOCS.createCcf,
    docs: 'Microsoft.Insights/dataCollectionEndpoints. In the standalone template, add this node to create a DCE; without it the template expects the resource ID of an existing DCE. In the Content Hub template, Sentinel provides the DCE (named after the workspace) at connect time.',
    fields: [
      { key: 'name', label: 'DCE name', type: 'text', required: true },
      { key: 'publicNetworkAccess', label: 'Public network access', type: 'select', options: ['Enabled', 'Disabled'] },
    ],
    defaults: { name: '', publicNetworkAccess: 'Enabled' },
  },
  {
    kind: 'az.dcr', category: 'Azure Resources', label: 'Data Collection Rule', short: 'DCR', icon: 'Workflow',
    support: 'azure', out: 'dcr', accepts: ['response', 'stream', 'dce'], singletonGroup: 'dcr', docUrl: DOCS.createCcf,
    docs: 'Microsoft.Insights/dataCollectionRules. The connector dcrConfig.streamName must match a streamDeclarations key and start with "Custom-". outputStream is Custom-<Table>_CL.',
    fields: [
      { key: 'name', label: 'DCR name', type: 'text', required: true },
      { key: 'streamName', label: 'Input stream name', type: 'text', required: true, help: 'Must start with Custom-.' },
      { key: 'destinationName', label: 'Destination name', type: 'text', required: true },
    ],
    defaults: { name: '', streamName: '', destinationName: 'clv2ws1' },
  },
  {
    kind: 'az.table', category: 'Azure Resources', label: 'Custom Log Analytics table', short: 'Table', icon: 'Table2',
    support: 'azure', out: 'table', accepts: ['dcr'], singletonGroup: 'table', docUrl: DOCS.tables,
    docs: 'Microsoft.OperationalInsights/workspaces/tables. Name must end in _CL. Edit columns in the Schema designer; TimeGenerated (datetime) is required.',
    fields: [
      { key: 'tableName', label: 'Table name', type: 'text', required: true, placeholder: 'ContosoAudit_CL' },
      { key: 'plan', label: 'Table plan', type: 'select', options: ['', 'Analytics', 'Basic'] },
      { key: 'retentionInDays', label: 'Retention (days)', type: 'number', min: 4, max: 730 },
      { key: 'schema', label: 'Columns', type: 'schema' },
    ],
    defaults: { tableName: '', plan: '', schema: [] },
  },
  {
    kind: 'az.ui', category: 'Azure Resources', label: 'Connector user interface', short: 'UI config', icon: 'LayoutPanelLeft',
    support: 'native', out: 'ui', accepts: [], singletonGroup: 'ui', docUrl: DOCS.uiDefinitions,
    docs: 'connectorUiConfig content: sample queries, graph queries, permissions and instruction steps. Credential textboxes, the OAuthForm and the Connect button are generated from the auth and parameter nodes.',
    fields: [
      { key: 'isPreview', label: 'Preview connector', type: 'boolean' },
      { key: 'instructionsMarkdown', label: 'Setup instructions (markdown)', type: 'textarea' },
      { key: 'customPermissions', label: 'Custom prerequisites', type: 'kv', help: 'Shown under Prerequisites (name: description).' },
      { key: 'sampleQueries', label: 'Sample queries (description: query)', type: 'kv' },
      { key: 'keepImportedUi', label: 'Keep imported UI layout', type: 'boolean', help: 'Imported connectors only: keep the original instruction steps, graph queries and permissions instead of regenerating them.' },
    ],
    defaults: { isPreview: true, instructionsMarkdown: 'Provide the credentials below and select **Connect**.', customPermissions: [], sampleQueries: [] },
  },
  {
    kind: 'az.definition', category: 'Azure Resources', label: 'CCF connector definition', short: 'Definition', icon: 'FileCode',
    support: 'native', out: 'definition', accepts: ['ui'], singletonGroup: 'definition', docUrl: DOCS.uiDefinitions,
    docs: 'dataConnectorDefinitions, kind "Customizable". Holds connectorUiConfig (title, publisher, description, queries, permissions, instruction steps).',
    fields: [
      { key: 'name', label: 'Definition name', type: 'text', required: true },
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'publisher', label: 'Publisher', type: 'text', required: true },
      { key: 'descriptionMarkdown', label: 'Description (markdown)', type: 'textarea', required: true },
      { key: 'logo', label: 'Logo (SVG markup)', type: 'textarea' },
    ],
    defaults: { name: '', title: '', publisher: '', descriptionMarkdown: '', logo: '' },
  },
  {
    kind: 'az.instance', category: 'Azure Resources', label: 'CCF connector instance', short: 'Connector', icon: 'Plug',
    support: 'native', out: 'instance', accepts: ['dcr', 'definition'], singletonGroup: 'instance', docUrl: DOCS.connectionRules,
    docs: 'dataConnectors, kind "RestApiPoller". Combines auth, request, paging, response and dcrConfig. In the Content Hub template it is created when the user selects Connect.',
    fields: [{ key: 'name', label: 'Connector name', type: 'text', required: true }],
    defaults: { name: '' },
  },
];

export const NODE_TYPE_MAP: Record<NodeKind, NodeTypeDef> = Object.fromEntries(NODE_TYPES.map((n) => [n.kind, n])) as Record<NodeKind, NodeTypeDef>;

export function nodeDef(kind: NodeKind): NodeTypeDef {
  const d = NODE_TYPE_MAP[kind];
  if (!d) throw new Error(`Unknown node kind ${kind}`);
  return d;
}

/** True when a connection from `source` kind into `target` kind is allowed. */
export function canConnect(source: NodeKind, target: NodeKind): boolean {
  if (source === target) return false;
  return nodeDef(target).accepts.includes(nodeDef(source).out);
}

/** Workflow stage order used for auto-layout and for describing missing dependencies. */
export const STAGE_ORDER: Record<string, number> = {
  Authentication: 0,
  'API Configuration': 1,
  Pagination: 2,
  'Data Processing': 3,
  'Azure Resources': 4,
};
