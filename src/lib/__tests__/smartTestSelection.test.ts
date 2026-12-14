import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  CHECKS,
  failedTestsOf,
  firstMatch,
  isRelevantFile,
  resolvePriorFailures,
  selectTests,
  specFileId,
} from '../smartTestSelection';

/**
 * Selector expectations (audit printing §4 / roadmap 393). Keep this table in
 * sync with the comment in smartTestSelection.ts — it is the guard against
 * first-match rule shadowing, ignored room paths and unreadable last-run IDs.
 */

const CANARIES = ['e2e/debug-bridge.spec.ts', 'e2e/seeded-smoke.spec.ts'];
const SPEC_FILES = [
  'e2e/budget.spec.ts',
  'e2e/report-page-breaks.spec.ts',
  'e2e/report-pagination.spec.ts',
  'e2e/seeded-smoke.spec.ts',
  'e2e-rooms/room-probes.spec.ts',
];

function testIdFor(specPath: string, title = 'case'): string {
  const fileId = specFileId(specPath);
  if (!fileId) throw new Error(`not a spec path: ${specPath}`);
  const hash = createHash('sha1').update(title).digest('hex').slice(0, 20);
  return `${fileId}-${hash}`;
}

function select(changed: string[], lastRun: unknown = null) {
  return selectTests({ changed, lastRun, specFiles: SPEC_FILES });
}

describe('smart-test selection — changed-file rules', () => {
  it.each([
    ['e2e-debug-bridge canary', CANARIES[0]],
    ['e2e-seeded-smoke canary', CANARIES[1]],
  ])('always includes the %s', (_label, spec) => {
    const result = select(['src/lib/unknownFeature.ts']);
    expect(result.specs).toContain(spec);
  });

  it.each([
    ['src/lib/pdf/exportReport.ts', ['e2e/report-page-breaks.spec.ts', 'e2e/report-pagination.spec.ts']],
    ['src/lib/pdf/serialize.ts', ['e2e/report-page-breaks.spec.ts', 'e2e/report-pagination.spec.ts']],
    ['src/lib/pdf/pdfWorker.ts', ['e2e/report-page-breaks.spec.ts', 'e2e/report-pagination.spec.ts']],
  ])('PDF-only source change %s selects the existing report output specs', (file, outputSpecs) => {
    const result = select([file]);
    expect(result.mode).toBe('specs');
    expect(result.full).toBe(false);
    expect(result.unmatched).toEqual([]);
    expect(result.specs).toEqual([...CANARIES, ...outputSpecs].sort());
    expect(result.checks).toEqual([]);
  });

  it('a PDF unit-test file stays in the unit-test (no e2e) rule', () => {
    const result = select(['src/lib/pdf/__tests__/exportReport.test.ts']);
    expect(result.specs).toEqual(CANARIES);
    expect(result.unmatched).toEqual([]);
  });

  it.each([
    ['reportData', 'src/lib/reportData.ts'],
    ['reportFields', 'src/lib/reportFields.ts'],
    ['reportBudget', 'src/lib/reportBudget.ts'],
  ])('%s selects BOTH report specs and the budget spec (no shadowing)', (_label, file) => {
    const result = select([file]);
    expect(result.mode).toBe('specs');
    expect(result.full).toBe(false);
    expect(result.unmatched).toEqual([]);
    expect(result.specs).toContain('e2e/budget.spec.ts');
    expect(result.specs).toContain('e2e/report-chrome.spec.ts');
    expect(result.specs).toContain('e2e/report-pagination.spec.ts');
    // 24 REPORT specs + budget + 2 canaries.
    expect(result.specs).toHaveLength(27);
  });

  it.each([
    ['ReportBudgetTable', 'src/components/reports/ReportBudgetTable.tsx'],
    ['BudgetBlockControls', 'src/components/reports/BudgetBlockControls.tsx'],
  ])('reports/** budget block %s is not shadowed by the generic reports glob', (_label, file) => {
    const result = select([file]);
    expect(result.specs).toContain('e2e/budget.spec.ts');
    expect(result.specs).toContain('e2e/report-pagination.spec.ts');
    expect(result.specs).toHaveLength(27);
  });

  it.each([
    ['budget component', 'src/components/budget/BudgetGrid.tsx'],
    ['budget lib', 'src/lib/budget/calc.ts'],
  ])('%s selects the budget spec only (not ALL)', (_label, file) => {
    const result = select([file]);
    expect(result.full).toBe(false);
    expect(result.specs).toEqual([...CANARIES, 'e2e/budget.spec.ts'].sort());
  });

  it.each([
    ['worker source', 'workers/rooms/src/room.ts', ['worker-types', 'room-probes']],
    ['worker probe', 'workers/rooms/test/room-probe.ts', ['worker-types', 'room-probes']],
    ['client probe', 'workers/rooms/test/room-client-probe.ts', ['worker-types', 'room-probes']],
    ['room probe spec', 'e2e-rooms/room-probes.spec.ts', ['room-probes']],
    ['room-token function', 'supabase/functions/room-token/index.ts', ['room-probes']],
    ['rooms dev launcher', 'tools/rooms-dev.mjs', ['room-probes']],
    ['room client lib', 'src/lib/rooms/protocol.ts', ['worker-types', 'room-probes']],
  ])('room-only change %s routes to explicit named checks', (_label, file, expectedChecks) => {
    const result = select([file]);
    expect(result.mode).toBe('specs');
    expect(result.full).toBe(false);
    expect(result.unmatched).toEqual([]);
    expect(result.checks).toEqual(expectedChecks);
    // Canaries still run; no room path leaks into the default e2e positional list.
    expect(result.specs).toEqual(CANARIES);
  });

  it('check descriptors carry the supported commands', () => {
    expect(CHECKS['worker-types'].display).toBe('npx tsc -p workers/rooms/tsconfig.json --noEmit');
    expect(CHECKS['room-probes'].display).toBe('npx playwright test --config=playwright.rooms.config.ts');
  });

  it('an unmapped src change runs canaries only and reports it unmatched', () => {
    const result = select(['src/lib/unknownFeature.ts']);
    expect(result.mode).toBe('specs');
    expect(result.full).toBe(false);
    expect(result.specs).toEqual(CANARIES);
    expect(result.unmatched).toEqual(['src/lib/unknownFeature.ts']);
  });

  it('an e2e spec change pulls in exactly that spec plus canaries', () => {
    const result = select(['e2e/budget.spec.ts']);
    expect(result.specs).toEqual([...CANARIES, 'e2e/budget.spec.ts'].sort());
    expect(result.unmatched).toEqual([]);
  });

  it.each([
    ['store', 'src/store/reducer.ts'],
    ['shared util', 'src/lib/utils.ts'],
    ['playwright config', 'playwright.config.ts'],
  ])('core change %s escalates to the full suite', (_label, file) => {
    const result = select([file]);
    expect(result.mode).toBe('full');
    expect(result.full).toBe(true);
  });

  it('playwright.rooms.config.ts routes to room checks instead of the generic ALL rule', () => {
    const result = select(['playwright.rooms.config.ts']);
    expect(result.mode).toBe('specs');
    expect(result.full).toBe(false);
    expect(result.unmatched).toEqual([]);
    expect(result.checks).toEqual(['room-probes']);
    expect(result.specs).toEqual(CANARIES);
    expect(firstMatch('playwright.rooms.config.ts')?.s).toEqual([]);
  });

  it('forceFull requests the full suite', () => {
    const result = selectTests({ changed: [], forceFull: true });
    expect(result.mode).toBe('full');
    expect(result.full).toBe(true);
    expect(result.checks).toEqual([]);
  });

  it('forceFull unions changed-file checks with prior room failures', () => {
    const worker = selectTests({
      changed: ['workers/rooms/src/room.ts'],
      forceFull: true,
      specFiles: SPEC_FILES,
    });
    expect(worker.mode).toBe('full');
    expect(worker.full).toBe(true);
    expect(worker.checks).toEqual(['worker-types', 'room-probes']);

    const roomsConfig = selectTests({
      changed: ['playwright.rooms.config.ts'],
      forceFull: true,
      specFiles: SPEC_FILES,
    });
    expect(roomsConfig.full).toBe(true);
    expect(roomsConfig.checks).toEqual(['room-probes']);

    const priorRoom = selectTests({
      changed: [],
      forceFull: true,
      lastRun: { status: 'failed', failedTests: ['e2e-rooms/room-probes.spec.ts'] },
      specFiles: SPEC_FILES,
    });
    expect(priorRoom.mode).toBe('full');
    expect(priorRoom.full).toBe(true);
    expect(priorRoom.checks).toEqual(['room-probes']);
  });
});

describe('smart-test selection — relevance classification', () => {
  it.each([
    ['src/lib/pdf/exportReport.ts', true],
    ['e2e/budget.spec.ts', true],
    ['e2e-rooms/room-probes.spec.ts', true],
    ['workers/rooms/src/room.ts', true],
    ['workers/rooms/test/room-probe.ts', true],
    ['supabase/functions/room-token/index.ts', true],
    ['tools/rooms-dev.mjs', true],
    ['scripts/smart-test.mjs', true],
    ['package.json', true],
    ['package-lock.json', true],
    ['playwright.rooms.config.ts', true],
    ['tsconfig.json', true],
    ['index.html', true],
    ['docs/TESTING.md', false],
    ['README.md', false],
    ['test-results/.last-run.json', false],
    ['supabase/functions/delete-account/index.ts', false],
    ['tools/other-script.mjs', false],
  ])('%s relevant=%s', (file, expected) => {
    expect(isRelevantFile(file)).toBe(expected);
  });
});

describe('smart-test selection — prior failures / no-change path', () => {
  it('no changes + no last-run reports nothing to run', () => {
    const result = select([], null);
    expect(result.mode).toBe('nothing');
    expect(result.specs).toEqual([]);
    expect(result.checks).toEqual([]);
    expect(result.full).toBe(false);
  });

  it('no changes + a passing last-run reports nothing to run', () => {
    const result = select([], { status: 'passed', failedTests: [] });
    expect(result.mode).toBe('nothing');
    expect(result.specs).toEqual([]);
  });

  it('matches literal Playwright 1.61.1 file-id vectors', () => {
    expect(specFileId('e2e/budget.spec.ts')).toBe('bfff7a1deaa6eae76f63');
    expect(specFileId('e2e-rooms/room-probes.spec.ts')).toBe('5fa365eed916d5a893b9');
    const literalId = 'bfff7a1deaa6eae76f63-0123456789abcdef0123';
    const prior = resolvePriorFailures({ failedTests: [literalId] }, SPEC_FILES);
    expect(prior.testIds).toEqual([{ id: literalId, file: 'e2e/budget.spec.ts' }]);
    expect(prior.defaultTestIds).toEqual([literalId]);
    const result = selectTests({
      changed: [],
      lastRun: { status: 'failed', failedTests: [literalId] },
      specFiles: SPEC_FILES,
    });
    expect(result.mode).toBe('last-failed');
    expect(result.specs).toEqual(['e2e/budget.spec.ts']);
    expect(result.warnings).toEqual([]);
  });

  it('maps nested spec paths relative to the Playwright testDir', () => {
    const nestedRel = 'nested/foo.spec.ts';
    const expected = createHash('sha1').update(nestedRel).digest('hex').slice(0, 20);
    expect(specFileId(`e2e/${nestedRel}`)).toBe(expected);
    expect(specFileId(`e2e-rooms/${nestedRel}`)).toBe(expected);
    expect(specFileId('workers/rooms/src/room.ts')).toBeNull();
  });

  it('maps a Playwright test ID back to its spec file (fileId hash)', () => {
    const id = testIdFor('e2e/seeded-smoke.spec.ts');
    expect(specFileId('e2e/seeded-smoke.spec.ts')).toBe(id.slice(0, 20));
    const prior = resolvePriorFailures({ failedTests: [id] }, SPEC_FILES);
    expect(prior.testIds).toEqual([{ id, file: 'e2e/seeded-smoke.spec.ts' }]);
    expect(prior.defaultTestIds).toEqual([id]);
    expect(prior.defaultFiles).toEqual(['e2e/seeded-smoke.spec.ts']);
    expect(prior.unresolved).toEqual([]);
  });

  it('warns when last-run status is failed but failedTests is empty', () => {
    const result = select([], { status: 'failed', failedTests: [] });
    expect(result.mode).toBe('nothing');
    expect(result.warnings).toEqual([
      'last-run status is "failed" but failedTests is empty — no prior failure entries to rerun.',
    ]);
    expect(select([], { status: 'passed', failedTests: [] }).warnings).toEqual([]);
    expect(select([], null).warnings).toEqual([]);
  });

  it('no changes + prior failing Playwright ID reruns via --last-failed (not nothing)', () => {
    const id = testIdFor('e2e/budget.spec.ts');
    const result = select([], { status: 'failed', failedTests: [id] });
    expect(result.mode).toBe('last-failed');
    expect(result.specs).toEqual(['e2e/budget.spec.ts']);
    expect(result.checks).toEqual([]);
    expect(result.prior.defaultTestIds).toEqual([id]);
  });

  it('accepts legacy file-path failedTests entries (absolute path/title shapes)', () => {
    expect(resolvePriorFailures({ failedTests: ['[chromium] › e2e/budget.spec.ts:12:3 › title'] }, SPEC_FILES).legacyFiles)
      .toEqual(['e2e/budget.spec.ts']);
    const result = select([], { failedTests: ['e2e/seeded-smoke.spec.ts'] });
    expect(result.mode).toBe('specs');
    expect(result.specs).toEqual(['e2e/seeded-smoke.spec.ts']);
    expect(result.prior.hasLegacyDefaultFailure).toBe(true);
  });

  it('honors prior failures alongside changed files (file-level union)', () => {
    const id = testIdFor('e2e/budget.spec.ts');
    const result = select(['src/lib/pdf/serialize.ts'], { failedTests: [id] });
    expect(result.mode).toBe('specs');
    expect(result.specs).toContain('e2e/budget.spec.ts');
    expect(result.specs).toContain('e2e/report-page-breaks.spec.ts');
    expect(result.specs).toContain('e2e/report-pagination.spec.ts');
    expect(result.specs).toContain('e2e/seeded-smoke.spec.ts');
  });

  it('routes a prior room failure to the room-probes check without leaking into e2e specs', () => {
    expect(select([], { failedTests: ['e2e-rooms/room-probes.spec.ts'] })).toMatchObject({
      mode: 'checks',
      specs: [],
      checks: ['room-probes'],
    });
    const withChange = select(['src/lib/pdf/serialize.ts'], { failedTests: ['e2e-rooms/room-probes.spec.ts'] });
    expect(withChange.checks).toEqual(['room-probes']);
    expect(withChange.specs.every(s => s.startsWith('e2e/'))).toBe(true);
  });

  it('reports unresolved prior entries without pretending they are files', () => {
    const result = select([], { failedTests: ['not-a-real-entry'] });
    expect(result.mode).toBe('nothing');
    expect(result.prior.unresolved).toEqual(['not-a-real-entry']);
    expect(result.prior.files).toEqual([]);
  });

  it('failedTestsOf tolerates malformed last-run JSON shapes', () => {
    expect(failedTestsOf(null)).toEqual([]);
    expect(failedTestsOf({ status: 'passed' })).toEqual([]);
    expect(failedTestsOf({ failedTests: 'x' })).toEqual([]);
    expect(failedTestsOf({ failedTests: [1, '', 'abc'] })).toEqual(['abc']);
  });

  it('firstMatch exposes the corrected priority for shadow-prone rules', () => {
    const budgetReport = firstMatch('src/lib/reportBudget.ts');
    expect(Array.isArray(budgetReport?.s) && budgetReport.s.includes('budget')).toBe(true);
    expect(Array.isArray(budgetReport?.s) && budgetReport.s.includes('report-pagination')).toBe(true);
    const pdf = firstMatch('src/lib/pdf/exportReport.ts');
    expect(pdf?.s).toEqual(['report-page-breaks', 'report-pagination']);
    const workers = firstMatch('workers/rooms/src/room.ts');
    expect(workers?.c).toEqual(['worker-types', 'room-probes']);
  });
});
