import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  ACTION_SCHEMA_JSON_PATH,
  buildSchema,
  parseActionUnion,
  parseActionTypesMirror,
  parseSource,
} from '../../../tools/mcp/actionSchema.mjs';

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
  });
});
