import { describe, expect, it } from 'vitest';
import { generate } from '../src/engine/generate';
import { makeNode } from '../src/engine/layout';
import type { Project, SchemaRow } from '../src/model/types';
import { useStore } from '../src/store/project';

// Shape of a real user project: only auth -> endpoint connected, table/KQL/events orphaned, no response or DCR.
function brokenProject(): Project {
  const auth = makeNode('auth.apikey', { apiKeyParam: 'apiKey', apiKeyName: 'X-Api-Key' }, { x: 0, y: 0 });
  const endpoint = makeNode('api.endpoint', { apiEndpoint: 'https://api.contoso.example/v1/stations' }, { x: 300, y: 0 });
  const table = makeNode('az.table', { tableName: 'MyConnector_CL' }, { x: 600, y: 200 });
  const kql = makeNode('data.kql', { mode: 'auto' }, { x: 600, y: 300 });
  const events = makeNode('data.events', { eventsJsonPaths: ['$.stations'] }, { x: 600, y: 400 });
  return {
    schemaVersion: 1, id: 'p_test', updatedAt: new Date().toISOString(),
    meta: { name: 'MyConnector', displayName: 'My Connector', version: '3.0.0', author: '', description: '' },
    nodes: [auth, endpoint, table, kql, events],
    edges: [{ id: 'e1', source: auth.id, target: endpoint.id }],
  };
}

const rows: SchemaRow[] = [
  { source: 'updated_at', sourceType: 'string', name: 'TimeGenerated', type: 'datetime', include: true },
  { source: 'station_name', sourceType: 'string', name: 'StationName', type: 'string', include: true },
  { source: 'id', sourceType: 'int', name: 'Id', type: 'int', include: true },
];

describe('applySchema completes the data path', () => {
  it('connects orphaned nodes so the generated table has the applied columns', () => {
    useStore.getState().setProject(brokenProject());
    useStore.getState().applySchema(rows, 'MyConnector_CL');
    const p = useStore.getState().project;
    const kinds = p.nodes.map((n) => n.data.kind);
    expect(kinds).toContain('data.response');
    expect(kinds).toContain('az.dcr');
    expect(kinds.filter((k) => k === 'az.table')).toHaveLength(1);

    const gen = generate(p);
    const table = JSON.parse(gen.artifacts.find((a) => a.id === 'table')!.content)[0];
    const cols = table.properties.schema.columns.map((c: { name: string }) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['TimeGenerated', 'StationName', 'Id']));
    const connector = JSON.parse(gen.artifacts.find((a) => a.id === 'connector')!.content);
    expect(JSON.stringify(connector)).toContain('$.stations');
    expect(gen.resolved.kql).toBeDefined();
  });

  it('does not reconnect nodes the user already wired', () => {
    useStore.getState().setProject(brokenProject());
    useStore.getState().applySchema(rows);
    const before = useStore.getState().project.edges.length;
    useStore.getState().applySchema(rows);
    expect(useStore.getState().project.edges.length).toBe(before);
  });
});
