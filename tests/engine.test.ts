import { describe, expect, it } from 'vitest';
import { escapeLiteral, param, render, templateString } from '../src/engine/arm';
import { generate } from '../src/engine/generate';
import { importText } from '../src/engine/import';
import { evaluateJsonPath, findEventArrays, parseJsonPath, selectEvents } from '../src/engine/jsonpath';
import { buildGraph, makeNode } from '../src/engine/layout';
import { decodeJwt } from '../src/engine/jwt';
import { auditEvent, mockRequest } from '../src/engine/mockApi';
import { inferSchema } from '../src/engine/schemaInfer';
import { looksSecret, sanitizeProject } from '../src/engine/secrets';
import { validate } from '../src/engine/validate';
import { EXAMPLES, blankProject } from '../src/examples';
import type { Project } from '../src/model/types';
import { canConnect, NODE_TYPES } from '../src/registry/ccf';

const errorsOf = (p: Project) => validate(p, generate(p)).filter((i) => i.severity === 'error');

describe('ARM rendering', () => {
  it('escapes literals per depth', () => {
    expect(escapeLiteral('[1,2]', 1)).toBe('[[1,2]');
    expect(escapeLiteral('[1,2]', 2)).toBe('[[[1,2]');
    expect(escapeLiteral('plain', 2)).toBe('plain');
    expect(escapeLiteral('[x]', 0)).toBe('[x]');
  });
  it('renders parameters at the right level', () => {
    expect(render(param('apiKey'), { depth: 1, paramLevel: 1 })).toBe("[parameters('apiKey')]");
    expect(render(param('apiKey'), { depth: 2, paramLevel: 2 })).toBe("[[parameters('apiKey')]");
    expect(render(param('apiKey'), { depth: 0, paramLevel: 2, repo: true })).toBe("[[parameters('apiKey')]");
  });
  it('turns {{param}} templates into concat()', () => {
    const t = templateString('https://{{domain}}/api', new Set(['domain']));
    expect(render(t, { depth: 1, paramLevel: 1 })).toBe("[concat('https://', parameters('domain'), '/api')]");
    expect(templateString('https://{{unknown}}/api', new Set())).toBe('https://{{unknown}}/api');
  });
});

describe('JSONPath', () => {
  const doc = { data: [{ a: 1 }, { a: 2 }], meta: { 'next-token': 'x' }, nested: { items: [{ b: 1 }] } };
  it('parses supported syntax', () => {
    expect(parseJsonPath('$.data[*].a').ok).toBe(true);
    expect(parseJsonPath("$.meta['next-token']").ok).toBe(true);
    expect(parseJsonPath('$..items').ok).toBe(true);
    expect(parseJsonPath('data').ok).toBe(false);
    expect(parseJsonPath('$.data[').ok).toBe(false);
  });
  it('evaluates paths', () => {
    expect(evaluateJsonPath(doc, '$.data[*].a')).toEqual([1, 2]);
    expect(evaluateJsonPath(doc, "$.meta['next-token']")).toEqual(['x']);
    expect(selectEvents(doc, '$.data')).toHaveLength(2);
    expect(selectEvents(doc, '$..items')).toHaveLength(1);
  });
  it('ranks event arrays', () => {
    expect(findEventArrays(doc)[0].path).toBe('$.data');
  });
});

describe('registry', () => {
  it('every node type has defaults for its fields and a docs link', () => {
    for (const n of NODE_TYPES) {
      expect(n.docUrl).toMatch(/^https:\/\//);
      expect(n.docs.length).toBeGreaterThan(20);
    }
  });
  it('enforces connection compatibility', () => {
    expect(canConnect('auth.apikey', 'api.endpoint')).toBe(true);
    expect(canConnect('auth.apikey', 'az.table')).toBe(false);
    expect(canConnect('az.dcr', 'az.table')).toBe(true);
    expect(canConnect('api.headers', 'data.response')).toBe(false);
    expect(canConnect('paging.token', 'data.response')).toBe(true);
  });
});

describe('examples', () => {
  for (const ex of EXAMPLES) {
    it(`${ex.id} generates without validation errors`, () => {
      const p = ex.build();
      expect(p.meta.demo).toBe(true);
      const errs = errorsOf(p);
      expect(errs.map((e) => e.message)).toEqual([]);
    });
  }
});

describe('template generation', () => {
  const p = EXAMPLES.find((e) => e.id === 'apikey')!.build();
  const gen = generate(p);

  it('emits documented connector properties', () => {
    const props = gen.objects.connector.properties as Record<string, any>;
    expect(gen.objects.connector.kind).toBe('RestApiPoller');
    expect(props.auth).toEqual({ type: 'APIKey', ApiKey: "[[parameters('apiKey')]", ApiKeyName: 'Authorization', ApiKeyIdentifier: 'Bearer' });
    expect(props.request.apiEndpoint).toBe('https://api.contoso.example/v1/audit');
    expect(props.request.startTimeAttributeName).toBe('since');
    expect(props.paging).toEqual({ pagingType: 'NextPageToken', nextPageTokenJsonPath: '$.nextPageToken', nextPageParaName: 'pageToken' });
    expect(props.response.eventsJsonPaths).toEqual(['$.data']);
    expect(props.dcrConfig.streamName).toBe('Custom-ContosoAuditApiKey');
    expect(props.dcrConfig.dataCollectionEndpoint).toBe('{{dataCollectionEndpoint}}');
  });

  it('standalone template uses secure parameters and references', () => {
    const t = gen.objects.standalone as any;
    expect(t.parameters.apiKey.type).toBe('securestring');
    expect(t.parameters.apiKey.defaultValue).toBeUndefined();
    const conn = t.resources.find((r: any) => r.kind === 'RestApiPoller');
    expect(conn.properties.auth.ApiKey).toBe("[parameters('apiKey')]");
    expect(conn.properties.dcrConfig.dataCollectionRuleImmutableId).toMatch(/^\[reference\(resourceId\('Microsoft\.Insights\/dataCollectionRules', 'ContosoAuditApiKeyDCR'\), '2022-06-01'\)\.immutableId\]$/);
    expect(conn.dependsOn).toHaveLength(2);
    const dcr = t.resources.find((r: any) => r.type === 'Microsoft.Insights/dataCollectionRules');
    expect(dcr.properties.dataFlows[0].outputStream).toBe('Custom-ContosoAuditApiKey_CL');
    expect(Object.keys(dcr.properties.streamDeclarations)).toEqual(['Custom-ContosoAuditApiKey']);
  });

  it('solution template nests the connector with escaped parameters', () => {
    const t = gen.objects.solution as any;
    const ct = t.resources.find((r: any) => r.properties?.contentKind === 'ResourcesDataConnector');
    const conn = ct.properties.mainTemplate.resources.find((r: any) => r.kind === 'RestApiPoller');
    expect(conn.properties.auth.ApiKey).toBe("[[parameters('apiKey')]");
    expect(conn.properties.dcrConfig.dataCollectionEndpoint).toBe("[[parameters('dcrConfig').dataCollectionEndpoint]");
    expect(ct.properties.mainTemplate.parameters.apiKey.type).toBe('securestring');
    expect(t.resources.some((r: any) => r.type.endsWith('contentPackages'))).toBe(true);
  });

  it('generates the DCR transformation from the schema', () => {
    expect(gen.schema.kql).toContain('source');
    expect(gen.schema.kql).toContain('extend TimeGenerated = todatetime(published)');
    expect(gen.schema.kql).toContain('ActorEmail = tostring(actor.email)');
    expect(gen.schema.streamColumns.find((c) => c.name === 'actor')?.type).toBe('dynamic');
    expect(gen.schema.tableColumns[0]).toMatchObject({ name: 'TimeGenerated', type: 'datetime' });
  });

  it('renders {{param}} endpoints as concat for the Basic example', () => {
    const b = generate(EXAMPLES.find((e) => e.id === 'basic')!.build());
    const t = b.objects.standalone as any;
    const conn = t.resources.find((r: any) => r.kind === 'RestApiPoller');
    expect(conn.properties.request.apiEndpoint).toBe("[concat('https://', parameters('domain'), '/alerts')]");
    expect(t.parameters.domain.type).toBe('string');
    expect(b.schema.kql).toContain('unixtime_seconds_todatetime(tolong(created_at))');
  });

  it('produces every artifact', () => {
    const ids = gen.artifacts.map((a) => a.id);
    for (const id of ['standalone', 'parameters', 'solution', 'definition', 'connector', 'dcr', 'table', 'kql', 'project']) expect(ids).toContain(id);
    for (const a of gen.artifacts) if (a.language === 'json') expect(() => JSON.parse(a.content)).not.toThrow();
  });

  it('OAuth authorization code uses the fixed redirect URI and OAuthForm', () => {
    const g = generate(EXAMPLES.find((e) => e.id === 'oauth-code')!.build());
    const props = g.objects.connector.properties as any;
    expect(props.auth.GrantType).toBe('authorization_code');
    expect(props.auth.RedirectUri).toBe('https://portal.azure.com/TokenAuthorize/ExtensionName/Microsoft_Azure_Security_Insights');
    const ui = (g.objects.definition as any).properties.connectorUiConfig;
    expect(ui.instructionSteps[0].instructions.some((i: any) => i.type === 'OAuthForm')).toBe(true);
  });
});

describe('validation', () => {
  it('reports missing dependencies on a blank project', () => {
    const p = blankProject();
    const errs = errorsOf(p).map((e) => e.code);
    expect(errs).toContain('field.required'); // endpoint URL empty
    expect(errs).toContain('table.columns');
  });

  it('flags invalid JSON paths', () => {
    const p = EXAMPLES[0].build();
    const ev = p.nodes.find((n) => n.data.kind === 'data.events')!;
    ev.data.config.eventsJsonPaths = ['data[0'];
    expect(errorsOf(p).some((e) => e.code === 'jsonpath')).toBe(true);
  });

  it('flags credentials in headers', () => {
    const p = EXAMPLES[0].build();
    const h = p.nodes.find((n) => n.data.kind === 'api.headers')!;
    h.data.config.headers = [{ key: 'Authorization', value: 'Bearer abcdefghijklmnopqrstuvwxyz123456' }];
    expect(errorsOf(p).some((e) => e.code === 'secret.exposure')).toBe(true);
  });

  it('flags RequestBody paging with GET', () => {
    const p = EXAMPLES[0].build();
    const pg = p.nodes.find((n) => n.data.kind === 'paging.token')!;
    pg.data.config.pagingInfoPlacement = 'RequestBody';
    expect(errorsOf(p).some((e) => e.code === 'paging.placement')).toBe(true);
  });

  it('flags reserved and duplicate columns', () => {
    const p = EXAMPLES[0].build();
    const t = p.nodes.find((n) => n.data.kind === 'az.table')!;
    (t.data.config.schema as any[]).push({ source: 'x', sourceType: 'string', name: 'TenantId', type: 'string', include: true });
    (t.data.config.schema as any[]).push({ source: 'y', sourceType: 'string', name: 'eventtype', type: 'string', include: true });
    const codes = errorsOf(p).map((e) => e.code);
    expect(codes).toContain('table.column.reserved');
    expect(codes).toContain('table.column.duplicate');
  });

  it('flags a stream name without Custom- prefix', () => {
    const p = EXAMPLES[0].build();
    p.nodes.find((n) => n.data.kind === 'az.dcr')!.data.config.streamName = 'MyStream';
    expect(errorsOf(p).some((e) => e.code === 'dcr.stream')).toBe(true);
  });

  it('blocks unsupported No Authentication', () => {
    const p = EXAMPLES[0].build();
    const auth = p.nodes.find((n) => n.data.kind === 'auth.apikey')!;
    auth.data.kind = 'auth.none';
    auth.data.config = {};
    expect(errorsOf(p).some((e) => e.code === 'unsupported')).toBe(true);
  });

  it('warns about disconnected nodes and incompatible edges', () => {
    const p = EXAMPLES[0].build();
    const orphan = makeNode('api.headers');
    p.nodes.push(orphan);
    const table = p.nodes.find((n) => n.data.kind === 'az.table')!;
    const auth = p.nodes.find((n) => n.data.kind === 'auth.apikey')!;
    p.edges.push({ id: 'bad', source: auth.id, target: table.id });
    const issues = validate(p, generate(p));
    expect(issues.some((i) => i.code === 'unconnected' && i.nodeId === orphan.id)).toBe(true);
    expect(issues.some((i) => i.code === 'edge.incompatible')).toBe(true);
  });

  it('flags custom KQL with unsupported operators', () => {
    const p = EXAMPLES[0].build();
    const k = p.nodes.find((n) => n.data.kind === 'data.kql')!;
    k.data.config = { mode: 'custom', query: 'source | summarize count() by eventType' };
    const issues = validate(p, generate(p));
    expect(issues.some((i) => i.code === 'kql.unsupported')).toBe(true);
  });
});

describe('import', () => {
  it('round-trips the solution template without losing connector configuration', () => {
    for (const ex of EXAMPLES) {
      const gen = generate(ex.build());
      const imported = importText(JSON.stringify(gen.objects.solution)).project;
      const regen = generate(imported);
      expect(regen.objects.connector.properties).toEqual(gen.objects.connector.properties);
      expect((regen.objects.table.properties as any).schema.columns).toEqual((gen.objects.table.properties as any).schema.columns);
      expect((regen.objects.dcr.properties as any).dataFlows[0].transformKql).toEqual((gen.objects.dcr.properties as any).dataFlows[0].transformKql);
      expect((regen.objects.dcr.properties as any).streamDeclarations).toEqual((gen.objects.dcr.properties as any).streamDeclarations);
    }
  });

  it('round-trips the standalone template', () => {
    const gen = generate(EXAMPLES.find((e) => e.id === 'basic')!.build());
    const regen = generate(importText(JSON.stringify(gen.objects.standalone)).project);
    const a = (regen.objects.connector.properties as any);
    const b = (gen.objects.connector.properties as any);
    expect(a.auth).toEqual(b.auth);
    expect(a.request).toEqual(b.request);
    expect(a.paging).toEqual(b.paging);
  });

  it('preserves unknown properties and removes literal credentials', () => {
    const connector = {
      name: 'AcmePolling',
      type: 'Microsoft.SecurityInsights/dataConnectors',
      kind: 'RestApiPoller',
      properties: {
        connectorDefinitionName: 'AcmeDef',
        dataType: 'Acme_CL',
        auth: { type: 'APIKey', ApiKey: 'live-secret-value-123456', ApiKeyName: 'X-Api-Key' },
        request: { apiEndpoint: 'https://api.acme.example/events', httpMethod: 'GET', rateLimitConfig: { evaluation: { checkMode: 'OnlyWhen429' } } },
        paging: { pagingType: 'NextPageUrl', nextPageUrl: 'https://api.acme.example/next', nextPageTokenJsonPath: '$.next' },
        response: { eventsJsonPaths: ['$.events'], format: 'json', futureFlag: true },
        dcrConfig: { streamName: 'Custom-Acme', dataCollectionEndpoint: '{{dataCollectionEndpoint}}', dataCollectionRuleImmutableId: '{{dataCollectionRuleImmutableId}}' },
        someNewTopLevel: 1,
      },
    };
    const rep = importText(JSON.stringify([connector]));
    expect(rep.notes.some((n) => /credential/.test(n.message))).toBe(true);
    const gen = generate(rep.project);
    const props = gen.objects.connector.properties as any;
    expect(props.auth.ApiKey).toBe("[[parameters('apiKey')]");
    expect(JSON.stringify(gen.artifacts)).not.toContain('live-secret-value-123456');
    expect(props.request.rateLimitConfig).toEqual({ evaluation: { checkMode: 'OnlyWhen429' } });
    expect(props.paging.nextPageUrl).toBe('https://api.acme.example/next');
    expect(props.response.futureFlag).toBe(true);
    expect(props.someNewTopLevel).toBe(1);
    const issues = validate(rep.project, gen);
    expect(issues.some((i) => i.code === 'ccf.undocumented' && /futureFlag/.test(i.message))).toBe(true);
  });

  it('imports a project file', () => {
    const p = EXAMPLES[0].build();
    const rep = importText(JSON.stringify(p));
    expect(rep.project.nodes).toHaveLength(p.nodes.length);
  });

  it('rejects non-connector JSON', () => {
    expect(() => importText('{"hello":1}')).toThrow();
    expect(() => importText('not json')).toThrow();
  });
});

describe('schema inference', () => {
  it('infers types, flattens objects and picks TimeGenerated', () => {
    const rows = inferSchema([auditEvent(1), auditEvent(2)], { flattenDepth: 1 });
    const by = (s: string) => rows.find((r) => r.source === s && r.name !== 'TimeGenerated');
    expect(rows[0].name).toBe('TimeGenerated');
    expect(rows[0].source).toBe('published');
    expect(by('severity')?.type).toBe('int');
    expect(by('actor.email')?.name).toBe('ActorEmail');
    expect(by('target')?.type).toBe('dynamic');
    expect(by('client.geo')?.type).toBe('dynamic');
  });
});

describe('secrets', () => {
  it('detects credentials but not placeholders', () => {
    expect(looksSecret('Authorization', 'Bearer abcdefghijklmnop1234')).not.toBeNull();
    expect(looksSecret('x', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop')).not.toBeNull();
    expect(looksSecret('url', 'https://user:pass@api.contoso.example')).not.toBeNull();
    expect(looksSecret('apiKey', "[[parameters('apiKey')]")).toBeNull();
    expect(looksSecret('Authorization', '{{token}}')).toBeNull();
    expect(looksSecret('Accept', 'application/json')).toBeNull();
    expect(looksSecret('apiKeyName', 'X-Api-Key')).toBeNull();
    expect(looksSecret('tokenEndpoint', 'https://auth.contoso.example/token')).toBeNull();
  });
  it('sanitizes projects before persistence', () => {
    const p = EXAMPLES[0].build();
    p.nodes.find((n) => n.data.kind === 'api.headers')!.data.config.headers = [{ key: 'X-Api-Key', value: 'abcd1234efgh5678ijkl' }];
    const { project, removed } = sanitizeProject(p);
    expect(removed).toBe(1);
    expect(JSON.stringify(project)).not.toContain('abcd1234efgh5678ijkl');
  });
});

describe('playground helpers', () => {
  it('mock API paginates with tokens', () => {
    const first = mockRequest('GET', 'https://api.contoso.example/v1/audit?limit=10', { Authorization: 'Bearer x' });
    const body = JSON.parse(first.body);
    expect(first.status).toBe(200);
    expect(body.data).toHaveLength(10);
    const second = JSON.parse(mockRequest('GET', `https://api.contoso.example/v1/audit?limit=10&pageToken=${body.nextPageToken}`, { Authorization: 'x' }).body);
    expect(second.data[0].id).not.toBe(body.data[0].id);
    expect(mockRequest('GET', 'https://api.contoso.example/v1/audit', {}).status).toBe(401);
  });
  it('decodes JWTs locally', () => {
    const tok = JSON.parse(mockRequest('POST', 'https://auth.contoso.example/oauth2/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, 'grant_type=client_credentials&client_id=demo&client_secret=x').body).access_token;
    const d = decodeJwt(tok);
    expect(d.payload.iss).toBe('https://auth.contoso.example');
    expect(d.claims.find((c) => c.name === 'exp')?.note).toMatch(/expires in/);
  });
  it('buildGraph wires the standard workflow', () => {
    const { edges, nodes } = buildGraph([{ kind: 'auth.basic' }, { kind: 'api.endpoint' }, { kind: 'data.response' }, { kind: 'az.dcr' }, { kind: 'az.table' }]);
    expect(edges).toHaveLength(4);
    expect(nodes).toHaveLength(5);
  });
});
