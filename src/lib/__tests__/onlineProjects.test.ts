import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deserializeProject, serializeProject } from '../projectCodec';
import { makeBlankProject } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import type { Project } from '../../types';

/**
 * Shared-project two-client conflict semantics (roadmap 383) against an
 * in-memory fake Supabase `projects` table — no live cloud.
 */
const fake = vi.hoisted(() => {
  type Row = { id: string; title: string; data: string; revision: number };
  const state = {
    rows: new Map<string, Row>(),
    updateCalls: 0,
    writes: 0,
    selectCalls: 0,
    canWrite: true,
    failNextSelect: false,
    selectNoRow: false,
    failUpdateError: null as string | null,
  };
  const supabase = {
    from(table: string) {
      if (table !== 'projects') throw new Error(`unexpected table ${table}`);
      return {
        update(payload: { title: string; data: string; revision: number }) {
          const filters: Record<string, unknown> = {};
          const builder = {
            eq(col: string, val: unknown) { filters[col] = val; return builder; },
            select(_cols: string) { return builder; },
            then(resolve: (value: unknown) => unknown, reject?: (err: unknown) => unknown) {
              return Promise.resolve().then(() => {
                state.updateCalls += 1;
                if (state.failUpdateError) {
                  return { data: null, error: { message: state.failUpdateError } };
                }
                const row = state.rows.get(String(filters.id));
                if (!state.canWrite || !row || row.revision !== filters.revision) {
                  return { data: [], error: null };
                }
                const next: Row = {
                  ...row,
                  title: payload.title,
                  data: payload.data,
                  revision: payload.revision,
                };
                state.rows.set(row.id, next);
                state.writes += 1;
                return { data: [{ revision: next.revision }], error: null };
              }).then(resolve, reject);
            },
          };
          return builder;
        },
        select(_cols: string) {
          const filters: Record<string, unknown> = {};
          const builder = {
            eq(col: string, val: unknown) { filters[col] = val; return builder; },
            single() {
              state.selectCalls += 1;
              return Promise.resolve().then(() => {
                if (state.failNextSelect) {
                  state.failNextSelect = false;
                  return { data: null, error: { message: 'network read failed' } };
                }
                if (state.selectNoRow) {
                  return {
                    data: null,
                    error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
                  };
                }
                const row = state.rows.get(String(filters.id));
                if (!row) return { data: null, error: { code: 'PGRST116', message: 'Project not found' } };
                return { data: { data: row.data, revision: row.revision }, error: null };
              });
            },
          };
          return builder;
        },
      };
    },
  };
  return { state, supabase };
});

vi.mock('../supabase/client', () => ({ supabase: fake.supabase, isSupabaseConfigured: true }));

import {
  isOnlineProjectUnavailableError,
  isOnlineSaveConflictError,
  isOnlineSavePermissionError,
  OnlineSaveConflictError,
  OnlineSavePermissionError,
  readOnlineProject,
  saveOnlineProject,
} from '../supabase/onlineProjects';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

function makeSharedProject(title = 'Shared'): Project {
  const project = makeBlankProject(title);
  project.id = PROJECT_ID;
  project.scenes = [createBlankScene({ sceneNumber: '1', description: 'Base scene' })];
  return project;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function seedServer(project: Project, revision: number) {
  fake.state.rows.set(PROJECT_ID, {
    id: PROJECT_ID,
    title: project.title,
    data: serializeProject(project),
    revision,
  });
}

function serverRow(): Project {
  const row = fake.state.rows.get(PROJECT_ID)!;
  return deserializeProject(row.data);
}

beforeEach(() => {
  fake.state.rows.clear();
  fake.state.updateCalls = 0;
  fake.state.writes = 0;
  fake.state.selectCalls = 0;
  fake.state.canWrite = true;
  fake.state.failNextSelect = false;
  fake.state.selectNoRow = false;
  fake.state.failUpdateError = null;
});

describe('saveOnlineProject conflict handling (roadmap 383)', () => {
  it('two clients at the same revision: the second writer gets a typed conflict and never overwrites the first', async () => {
    const base = makeSharedProject();
    seedServer(base, 0);

    // Client A changes the Day 1 call time and saves at revision 0.
    const projectA = clone(base);
    projectA.versions[0].rows[0].daybreakCallTime = '09:30';
    const revA = await saveOnlineProject(PROJECT_ID, projectA, 0);
    expect(revA).toBe(1);
    expect(fake.state.writes).toBe(1);

    // Client B edits a scene note from the OLD revision 0.
    const projectB = clone(base);
    projectB.scenes[0].notes = 'B on-set note';
    let conflict: unknown = null;
    try {
      await saveOnlineProject(PROJECT_ID, projectB, 0);
    } catch (e) {
      conflict = e;
    }

    expect(conflict).toBeInstanceOf(OnlineSaveConflictError);
    expect(isOnlineSaveConflictError(conflict)).toBe(true);
    const err = conflict as OnlineSaveConflictError;
    expect(err.expectedRevision).toBe(0);
    expect(err.currentRevision).toBe(1);
    expect(err.serverFetchError).toBeNull();
    expect(err.serverProject?.versions[0].rows[0].daybreakCallTime).toBe('09:30');
    expect(err.serverProject?.scenes[0].notes).toBe('');
    // B's in-memory project still holds the local note (never mutated).
    expect(projectB.scenes[0].notes).toBe('B on-set note');

    // Server still holds A's call time with NO B note, at revision 1.
    expect(fake.state.writes).toBe(1);
    const server = serverRow();
    expect(server.versions[0].rows[0].daybreakCallTime).toBe('09:30');
    expect(server.scenes[0].notes).toBe('');
    expect(fake.state.rows.get(PROJECT_ID)!.revision).toBe(1);

    // A forced retry from the same stale revision still conflicts — exactly
    // ONE optimistic update attempt, never a second LWW write.
    const updatesBeforeRetry = fake.state.updateCalls;
    await expect(saveOnlineProject(PROJECT_ID, projectB, 0)).rejects.toBeInstanceOf(OnlineSaveConflictError);
    expect(fake.state.updateCalls).toBe(updatesBeforeRetry + 1);
    expect(fake.state.writes).toBe(1);
    expect(serverRow().versions[0].rows[0].daybreakCallTime).toBe('09:30');
    expect(serverRow().scenes[0].notes).toBe('');

    // The latest server snapshot matches A's version and is what "Load latest"
    // would apply; B's local copy is still intact separately.
    const fresh = await readOnlineProject(PROJECT_ID);
    expect(fresh.revision).toBe(1);
    expect(fresh.project.versions[0].rows[0].daybreakCallTime).toBe('09:30');
    expect(projectB.scenes[0].notes).toBe('B on-set note');
  });

  it('a failed latest-copy fetch after a mismatch still throws a typed conflict and never writes', async () => {
    const base = makeSharedProject();
    seedServer(base, 0);
    const projectA = clone(base);
    projectA.versions[0].rows[0].daybreakCallTime = '10:00';
    await saveOnlineProject(PROJECT_ID, projectA, 0);
    expect(fake.state.writes).toBe(1);

    const projectB = clone(base);
    projectB.scenes[0].notes = 'B note';
    fake.state.failNextSelect = true;
    let conflict: unknown = null;
    try {
      await saveOnlineProject(PROJECT_ID, projectB, 0);
    } catch (e) {
      conflict = e;
    }
    expect(conflict).toBeInstanceOf(OnlineSaveConflictError);
    const err = conflict as OnlineSaveConflictError;
    expect(err.expectedRevision).toBe(0);
    expect(err.currentRevision).toBeNull();
    expect(err.serverProject).toBeNull();
    expect(err.serverFetchError).toBe('network read failed');
    expect(fake.state.writes).toBe(1);
    expect(serverRow().versions[0].rows[0].daybreakCallTime).toBe('10:00');
  });

  it('a 0-row update at an unchanged revision is a permission failure, not a conflict', async () => {
    const base = makeSharedProject();
    seedServer(base, 3);
    fake.state.canWrite = false; // viewer/demoted RLS: row visible, update matches 0 rows

    let thrown: unknown = null;
    try {
      await saveOnlineProject(PROJECT_ID, base, 3);
    } catch (e) {
      thrown = e;
    }
    expect(isOnlineSaveConflictError(thrown)).toBe(false);
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toMatch(/permission/i);
    expect(fake.state.writes).toBe(0);
  });

  it('a revoked member / deleted or hidden row (0 rows on snapshot read) is a permission error, not a conflict', async () => {
    const base = makeSharedProject();
    seedServer(base, 2);
    fake.state.canWrite = false; // update matches 0 rows
    fake.state.selectNoRow = true; // membership revoked / row hidden from select

    let thrown: unknown = null;
    try {
      await saveOnlineProject(PROJECT_ID, base, 2);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(OnlineSavePermissionError);
    expect(isOnlineSavePermissionError(thrown)).toBe(true);
    expect(isOnlineSaveConflictError(thrown)).toBe(false);
    expect((thrown as Error).message).toMatch(/permission/i);
    expect(fake.state.writes).toBe(0);

    // readOnlineProject itself tags no-row errors as unavailable (so the
    // save snapshot can tell them apart from a transport failure).
    let readErr: unknown = null;
    try { await readOnlineProject(PROJECT_ID); } catch (e) { readErr = e; }
    expect(isOnlineProjectUnavailableError(readErr)).toBe(true);
  });

  it('RLS / database update errors propagate normally (not as conflicts)', async () => {
    const base = makeSharedProject();
    seedServer(base, 0);
    fake.state.failUpdateError = 'new row violates row-level security policy for table projects';

    await expect(saveOnlineProject(PROJECT_ID, base, 0)).rejects.toThrow(/row-level security policy/);
    await expect(saveOnlineProject(PROJECT_ID, base, 0)).rejects.not.toBeInstanceOf(OnlineSaveConflictError);
    expect(fake.state.writes).toBe(0);
    expect(fake.state.selectCalls).toBe(0);
  });

  it('read normalization still backfills Board IDs and prunes expired report trash', async () => {
    const base = makeSharedProject();
    base.breakdownElements = { props: [{ id: 'p1', name: 'Lamp' }] };
    const day = 24 * 60 * 60 * 1000;
    base.reportTrash = [
      { deletedAt: Date.now() - 40 * day, design: { name: 'Old report' } as any },
      { deletedAt: Date.now() - 1 * day, design: { name: 'Fresh report' } as any },
    ];
    seedServer(base, 0);

    const fresh = await readOnlineProject(PROJECT_ID);
    expect(fresh.project.breakdownElements.props[0].boardId).toBe('1');
    expect(fresh.project.reportTrash?.map(t => t.design.name)).toEqual(['Fresh report']);
  });
});
