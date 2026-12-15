import { describe, it, expect } from 'vitest';
import {
  resolveElementGlidePaste,
  sanitizeElementGlideColumnValue,
} from '../elementManagerCommit';
import type { ElementManagerRow } from '../elementManagerData';

function row(partial: Partial<ElementManagerRow> = {}): ElementManagerRow {
  return {
    key: 'BOAT', id: 'BOAT', name: 'BOAT', boardId: '1', occ: 0,
    performer: '', phone: '', email: '', agent: '', agentPhone: '',
    agentEmail: '', address: '', rate: '', per: '', notes: '',
    ...partial,
  };
}

const keyGen = (i: number) => `new_${i}`;

describe('sanitizeElementGlideColumnValue', () => {
  it('normalizes Board ID digits, cast/set uppercase, plain newlines and details', () => {
    expect(sanitizeElementGlideColumnValue('boardId', ' 12a3 ', { isCast: false, isSet: false }))
      .toEqual({ field: 'boardId', value: '123' });
    expect(sanitizeElementGlideColumnValue('boardId', '7', { isCast: true, isSet: false }))
      .toEqual({ field: 'id', value: '7' });
    expect(sanitizeElementGlideColumnValue('name', 'boat', { isCast: false, isSet: false }))
      .toEqual({ field: 'name', value: 'boat' });
    expect(sanitizeElementGlideColumnValue('name', 'boat\ntwo', { isCast: true, isSet: false }))
      .toEqual({ field: 'name', value: 'BOAT\nTWO' });
    expect(sanitizeElementGlideColumnValue('name', 'boat\ntwo', { isCast: false, isSet: true }))
      .toEqual({ field: 'name', value: 'BOAT\nTWO' });
    expect(sanitizeElementGlideColumnValue('name', 'boat\ntwo', { isCast: false, isSet: false }))
      .toEqual({ field: 'name', value: 'boat two' });
    expect(sanitizeElementGlideColumnValue('performer', 'James\nStewart', { isCast: true, isSet: false }))
      .toEqual({ field: 'performer', value: 'James Stewart' });
    expect(sanitizeElementGlideColumnValue('occ', '9', { isCast: true, isSet: false })).toBeNull();
  });
});

describe('resolveElementGlidePaste — Board ID uniqueness + new-row content (R4 #3)', () => {
  const live = [row({ key: 'BOAT', id: 'BOAT', name: 'BOAT', boardId: '1' }), row({ key: 'CAR', id: 'CAR', name: 'CAR', boardId: '2' })];

  it('rejects a pasted duplicate of an existing Board ID and flashes the edited row first', () => {
    const res = resolveElementGlidePaste({
      isCast: false, isSet: false, liveRows: live,
      edits: [{ rowKey: 'CAR', colKey: 'boardId', value: '1' }],
      newRows: [], newRowKey: keyGen,
    });
    expect(res.rejected).toBe(true);
    expect(res.edits).toEqual([]);
    expect(res.newRows).toEqual([]);
    expect(res.rejectedRowKeys[0]).toBe('CAR');
  });

  it('rejects two pasted new rows sharing a Board ID (and keeps no partial edits)', () => {
    const res = resolveElementGlidePaste({
      isCast: false, isSet: false, liveRows: live,
      edits: [{ rowKey: 'BOAT', colKey: 'name', value: 'TUG' }],
      newRows: [
        { boardId: '8', name: 'A' },
        { boardId: '08', name: 'B' },
      ],
      newRowKey: keyGen,
    });
    expect(res.rejected).toBe(true);
    expect(res.edits).toEqual([]);
    expect(res.newRows).toEqual([]);
  });

  it('rejects a new row whose Board ID is owned by the store (existing owner reported)', () => {
    const res = resolveElementGlidePaste({
      isCast: false, isSet: false, liveRows: live,
      edits: [],
      newRows: [{ boardId: '2', name: 'DUPE' }],
      newRowKey: keyGen,
    });
    expect(res.rejected).toBe(true);
    expect(res.rejectedRowKeys).toContain('CAR');
  });

  it('rejects a collision with a store-only owner outside the live buffer', () => {
    const res = resolveElementGlidePaste({
      isCast: false, isSet: false, liveRows: live,
      edits: [],
      newRows: [{ boardId: '9', name: 'DOCK' }],
      extraBoardIds: ['9'],
      newRowKey: keyGen,
    });
    expect(res.rejected).toBe(true);
  });

  it('allows an in-batch Board ID swap (final state is unique)', () => {
    const res = resolveElementGlidePaste({
      isCast: false, isSet: false, liveRows: live,
      edits: [
        { rowKey: 'BOAT', colKey: 'boardId', value: '2' },
        { rowKey: 'CAR', colKey: 'boardId', value: '1' },
      ],
      newRows: [], newRowKey: keyGen,
    });
    expect(res.rejected).toBe(false);
    expect(res.edits).toEqual([
      { rowKey: 'BOAT', field: 'boardId', value: '2' },
      { rowKey: 'CAR', field: 'boardId', value: '1' },
    ]);
  });

  it('keeps a non-cast Board-ID-only pasted row (new-row content checks boardId)', () => {
    const res = resolveElementGlidePaste({
      isCast: false, isSet: false, liveRows: live,
      edits: [], newRows: [{ boardId: '12', name: '' }], newRowKey: keyGen,
    });
    expect(res.rejected).toBe(false);
    expect(res.newRows).toHaveLength(1);
    expect(res.newRows[0]).toMatchObject({ key: 'new_0', boardId: '12', name: '' });
  });

  it('keeps a cast id-only row and drops a fully blank new row', () => {
    const cast = [row({ key: '1', id: '1', name: 'GEORGE', boardId: '1' })];
    const res = resolveElementGlidePaste({
      isCast: true, isSet: false, liveRows: cast,
      edits: [], newRows: [{ boardId: '5', name: '' }, { boardId: '', name: '' }], newRowKey: keyGen,
    });
    expect(res.rejected).toBe(false);
    expect(res.newRows).toHaveLength(1);
    expect(res.newRows[0]).toMatchObject({ key: 'new_0', id: '5', name: '' });
  });

  it('applies unique edits + a unique new row together', () => {
    const res = resolveElementGlidePaste({
      isCast: false, isSet: false, liveRows: live,
      edits: [{ rowKey: 'BOAT', colKey: 'name', value: 'TUG\nBOAT' }],
      newRows: [{ boardId: '12', name: 'DOCK' }], newRowKey: keyGen,
    });
    expect(res.rejected).toBe(false);
    expect(res.edits).toEqual([{ rowKey: 'BOAT', field: 'name', value: 'TUG BOAT' }]);
    expect(res.newRows[0]).toMatchObject({ boardId: '12', name: 'DOCK' });
  });
});
