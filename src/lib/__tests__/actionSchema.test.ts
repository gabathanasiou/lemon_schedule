import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ACTION_SCHEMA_JSON_PATH,
  buildSchema,
  parseActionUnion,
  parseActionTypesMirror,
  parseSource,
} from '../../../tools/mcp/actionSchema.mjs';
import { callTool } from '../../../tools/mcp/tools.mjs';

const schema = buildSchema();

describe('action schema (derived from source)', () => {
  it('lists every action and stays in sync with ACTION_TYPES', () => {
    expect(schema.actions.length).toBeGreaterThan(80);
    expect(schema.consistency.mirrorCount).toBe(schema.consistency.unionCount);
    expect(schema.consistency.missingInMirror).toEqual([]);
    expect(schema.consistency.extraInMirror).toEqual([]);
  });

  it('captures payload types (and bare actions)', () => {
    const add = schema.actions.find((a: { type: string }) => a.type === 'ADD_SCENE');
    expect(add?.payload).toContain('Scene');
    expect(schema.actions.find((a: { type: string }) => a.type === 'UNDO')?.payload).toBeNull();
  });

  it('parses core entity interfaces', () => {
    const scene = schema.entities.Scene.fields.map((f: { name: string }) => f.name);
    expect(scene).toContain('sceneNumber');
    expect(scene).toContain('cast');
    const cast = schema.entities.CastMember.fields.map((f: { name: string }) => f.name).sort();
    expect(cast).toEqual(['address', 'agent', 'agentEmail', 'agentPhone', 'email', 'guaranteeHours', 'id', 'name', 'notes', 'overtime', 'per', 'performer', 'phone', 'rate', 'rateCents', 'rateUnit']);
  });

  it('exposes the Reports Designer and RM-361 report/pay entities', () => {
    const block = schema.entities.ReportBlock.fields.map((f: { name: string }) => f.name);
    expect(block).toContain('type');
    expect(block).toContain('collection');
    expect(block).toContain('children');
    const design = schema.entities.ReportDesign.fields.map((f: { name: string }) => f.name);
    expect(design).toContain('blocks');
    expect(design).toContain('page');
    expect(design).toContain('reportedScope');
    const dayReport = schema.entities.DailyReport.fields.map((f: { name: string }) => f.name);
    expect(dayReport).toEqual(expect.arrayContaining(['status', 'revision', 'baseline', 'actuals', 'history']));
    const pay = schema.entities.PaySettings.fields.map((f: { name: string }) => f.name);
    expect(pay).toEqual(expect.arrayContaining(['profiles', 'departments', 'people']));
    expect(schema.entities.ReportedScope.fields.map((f: { name: string }) => f.name)).toContain('revision');
    expect(schema.entities.ReportSummary.fields.map((f: { name: string }) => f.name)).toContain('scope');
  });

  it('publishes the reachable local type graph (aliases, unions, dependencies)', () => {
    const types = schema.types as Record<string, { kind: string; declaration: string; fields?: unknown[]; dependencies: string[] }>;
    expect(Object.keys(schema.entities)).toContain('ReportPageSetup');
    expect(Object.keys(schema.entities)).toContain('ReportCellMerge');
    expect(Object.keys(schema.entities)).toContain('ReportCellStyle');
    for (const name of ['EmptyBehavior', 'RepeatAxis', 'SummaryOp', 'SummaryScope', 'ReportCollection', 'ReportConfirmation']) {
      expect(types[name]).toBeTruthy();
    }
    expect(types.EmptyBehavior.declaration).toContain("'show'");
    expect(types.SummaryOp.declaration).toContain("'count'");
    expect(types.SummaryScope.declaration).toContain('ReportCollection');
    expect(types.SummaryScope.dependencies).toContain('ReportCollection');
    expect(types.ReportConfirmation.dependencies.length).toBeGreaterThan(0);
    // Every dependency of a published type resolves locally or is external/opaque.
    const known = new Set([...Object.keys(schema.entities), ...Object.keys(types), ...schema.externalTypes]);
    for (const entry of Object.values(types)) {
      for (const dep of entry.dependencies) expect(known.has(dep)).toBe(true);
    }
    // No unresolved references hide in entity field types.
    const builtin = new Set(['Array', 'Record', 'Partial', 'Omit', 'Pick', 'Readonly']);
    for (const entity of Object.values(schema.entities) as { fields: { type: string }[] }[]) {
      for (const field of entity.fields) {
        for (const match of field.type.matchAll(/\b([A-Z][A-Za-z0-9_]*)\b/g)) {
          expect(known.has(match[1]) || builtin.has(match[1])).toBe(true);
        }
      }
    }
  });

  it('get_schema supports index, plural lookup, suggestions and convention omission', async () => {
    const ctx = { isAppConnected: () => false };
    const index = await callTool('get_schema', { index: true, conventions: 'none' }, ctx);
    expect(index.conventions).toBeUndefined();
    expect(index.index.actions).toContain('ADD_REPORT_DESIGN');
    expect(index.index.types).toContain('SummaryScope');
    expect(index.index.entities).toContain('ReportBlock');
    const plural = await callTool('get_schema', {
      names: ['ADD_REPORT_DESIGN', 'ReportBlock', 'SummaryScope', 'ReportBlok'],
      conventions: 'none',
    }, ctx);
    const [action, entity, type, miss] = plural.results;
    expect(action.kind).toBe('action');
    expect(entity.kind).toBe('entity');
    expect(type.kind).toBe('type');
    expect(type.type.dependencies).toContain('ReportCollection');
    expect(miss).toMatchObject({ found: false, reason: 'unknown' });
    expect(miss.suggestions).toContain('ReportBlock');
    await expect(callTool('get_schema', { name: 'ReportBlok' }, ctx)).rejects.toThrow(/Did you mean: ReportBlock/);
    await expect(callTool('get_schema', { name: 'ADD_SCENE', names: ['ReportBlock'] }, ctx)).rejects.toThrow(/either name/);
  });

  it('walks whole generic declarations with scoped bindings and reports opaque qualified refs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-schema-'));
    try {
      fs.mkdirSync(path.join(tmp, 'src/store'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'src/lib'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'src/lib/other.ts'), 'export type Thing = { n: number };\n');
      fs.writeFileSync(path.join(tmp, 'src/types.ts'), [
        "import * as NS from './lib/other';",
        "import * as Map from 'some-package';",
        'export interface Scene { probe?: Probe<string>; named?: NS.Thing; missing?: NS.Missing; }',
        'export type Bound = string;',
        'export type toString = string;',
        'export type Probe<TProbe extends Bound = Bound> = { v: TProbe; w: Namespace.Missing; t?: toString; m(): Namespace.MethodMissing; q?: Map.Missing; };',
      ].join('\n'));
      fs.writeFileSync(path.join(tmp, 'src/store/reducer.ts'), [
        "import type { Scene } from '../types';",
        'export type PingPayload = { scene?: Scene };',
        "export type Action = { type: 'PING'; payload: PingPayload };",
        "export const ACTION_TYPES = new Set<string>(['PING']);",
      ].join('\n'));
      const fixture = buildSchema({ root: tmp, force: true });
      const types = fixture.types as Record<string, { declaration: string; dependencies: string[] }>;
      expect(types.Probe).toBeTruthy();
      expect(types.Bound).toBeTruthy();
      expect(types.Thing).toBeTruthy();
      expect(fixture.entities.Scene.fields.map((f: { name: string }) => f.name)).toEqual(
        expect.arrayContaining(['probe', 'named', 'missing']),
      );
      // Declaration type parameters stay in scope; their constraints resolve
      // locally and never leak into externalTypes as TProbe.
      expect(fixture.externalTypes).not.toContain('TProbe');
      expect(types.Probe.dependencies).toContain('Bound');
      // Namespace imports resolve local declarations; unresolvable qualified
      // names are reported opaque instead of silently dropped. Method
      // signatures and qualified names with a builtin root (external
      // `Map.Missing`, regardless of the builtin `Map` type) are included.
      expect(fixture.externalTypes).toContain('Namespace.Missing');
      expect(fixture.externalTypes).toContain('NS.Missing');
      expect(fixture.externalTypes).toContain('Namespace.MethodMissing');
      expect(fixture.externalTypes).toContain('Map.Missing');
      // Prototype-named local types publish as own entries and dependencies.
      expect(types.toString).toBeTruthy();
      expect(types.Probe.dependencies).toEqual(expect.arrayContaining(['Bound', 'toString']));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      buildSchema({ force: true });
    }
  }, 20_000);

  it('search_help validates and forwards query, tab and bounded limit', async () => {
    const calls: { method: string; params: unknown }[] = [];
    const ctx = {
      isAppConnected: () => true,
      callApp: async (method: string, params: unknown) => {
        calls.push({ method, params });
        return [{ title: 'Add line below', modal: 'Budget', tab: 'Sheet' }];
      },
    };
    const result = await callTool('search_help', { query: ' add line below ', tab: 'budget' }, ctx);
    expect(calls).toEqual([{ method: 'searchHelp', params: { query: 'add line below', tab: 'budget', limit: 5 } }]);
    expect(result).toMatchObject({ query: 'add line below', tab: 'budget', count: 1 });
    await expect(callTool('search_help', { query: '   ' }, ctx)).rejects.toThrow(/non-empty query/);
    await expect(callTool('search_help', { query: 'pin', limit: 11 }, ctx)).rejects.toThrow(/1 to 10/);
    await expect(callTool('search_help', { query: 'pin', limit: 0 }, ctx)).rejects.toThrow(/1 to 10/);
  });

  it('get_schema ignores Object.prototype names in single and plural lookups', async () => {
    const ctx = { isAppConnected: () => false };
    for (const name of ['constructor', '__proto__', 'toString']) {
      await expect(callTool('get_schema', { name }, ctx)).rejects.toThrow(/Unknown action, entity or type/);
    }
    const plural = await callTool('get_schema', { names: ['constructor', '__proto__', 'toString'], conventions: 'none' }, ctx);
    for (const result of plural.results) {
      expect(result).toMatchObject({ found: false, reason: 'unknown' });
      expect(result.entity).toBeUndefined();
      expect(result.type).toBeUndefined();
    }
  });

  it('parser helpers read the union + mirror directly', () => {
    const sf = parseSource("export type Action = { type: 'A'; payload: string } | { type: 'B' };\nexport const ACTION_TYPES = new Set<string>(['A']);");
    expect(parseActionUnion(sf)).toEqual([
      { type: 'A', payloadType: 'string' },
      { type: 'B', payloadType: null },
    ]);
    expect(parseActionTypesMirror(sf)).toEqual(['A']);
  });

  it('keeps the committed snapshot (shipped by the npm package) in sync', () => {
    const committed = JSON.parse(fs.readFileSync(ACTION_SCHEMA_JSON_PATH, 'utf8'));
    const fresh = buildSchema({ force: true });
    expect(committed).toEqual(fresh);
  }, 20_000);
});
