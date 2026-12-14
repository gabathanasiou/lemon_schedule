#!/usr/bin/env node
// Smart E2E selector — runs only the Playwright specs your changes can touch.
//
//   npm run test:smart            # run affected specs (passed to Playwright as file filters)
//   npm run test:smart -- --list  # just print the selection, don't run
//   SMART_BASE=origin/main npm run test:smart   # diff against a branch instead of HEAD
//   npm run test:smart -- --full  # always run the entire suite
//
// How it works:
//  1. Collect changed files (git working tree vs $BASE, incl. untracked/staged).
//  2. Every changed file is looked up in the RULES map in
//     src/lib/smartTestSelection.ts (source -> specs / separate checks).
//     - A rule marked 'ALL' (core state/store/config/shared libs) forces the full suite.
//     - A spec file change pulls in exactly that spec.
//     - Room/worker paths map to SEPARATE named checks (worker type-check + rooms
//       probes in playwright.rooms.config.ts) — reported/run explicitly.
//     - An UNMAPPED src change cannot be attributed, so only the tab-spanning canaries
//       run, with a loud warning asking you to either add a mapping rule or run
//       `npm run test:full` before you're done. (Core files MUST be in the ALL list —
//       if you can't name the specs a change could hit, that change is core.)
//  3. Canaries (seeded-smoke, debug-bridge) + last-run failures are always included.
//     Prior failures are resolved BEFORE the no-change exit: Playwright writes
//     test IDs to test-results/.last-run.json, mapped back to files via the
//     Playwright file-id hash (legacy file paths are also accepted). With no
//     changed files they are retried with Playwright's `--last-failed`.
//
// Runtime: this CLI imports the typed module src/lib/smartTestSelection.ts, so
// the package script runs it through tsx (`tsx scripts/smart-test.mjs`). Direct
// `node scripts/smart-test.mjs` needs Node with native TS type stripping
// (>=22.18 / >=23.6); Node 20/22.12 floors need the tsx script path.
//
// The pure selection logic (rules, relevance, checks, prior-failure mapping) lives
// in src/lib/smartTestSelection.ts and is unit-tested by
// src/lib/__tests__/smartTestSelection.test.ts. Never second-guess the ALL entries;
// when in doubt, run the full suite.

import { execSync, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKS, isRelevantFile, selectTests } from '../src/lib/smartTestSelection.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.SMART_BASE || 'HEAD';

// ---- collect changed files (working tree vs BASE, incl. untracked) ----
function gitOut(args) {
  try { return execSync(`git ${args}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); }
  catch { return ''; }
}
function changedFiles() {
  const files = new Set();
  for (const line of gitOut(`diff --name-only ${BASE}`).split('\n')) if (line.trim()) files.add(line.trim());
  for (const line of gitOut(`ls-files --others --exclude-standard`).split('\n')) if (line.trim()) files.add(line.trim());
  return [...files].filter(isRelevantFile).sort();
}

// Known spec files (e2e/ + e2e-rooms/, recursively) for Playwright test-ID ->
// file mapping. Nested paths stay relative to the Playwright testDir.
function knownSpecFiles() {
  const out = [];
  const walk = (rel) => {
    let entries;
    try { entries = readdirSync(join(ROOT, rel), { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith('.spec.ts')) out.push(child);
    }
  };
  for (const dir of ['e2e', 'e2e-rooms']) walk(dir);
  return out.sort();
}

function readLastRun() {
  try {
    return JSON.parse(readFileSync(join(ROOT, 'test-results/.last-run.json'), 'utf8'));
  } catch {
    return null;
  }
}

function runCommand(command, args) {
  try {
    execFileSync(command, args, { cwd: ROOT, stdio: 'inherit' });
    return 0;
  } catch (e) {
    return typeof e.status === 'number' ? e.status : 1;
  }
}

function formatCheckLine(id) {
  const check = CHECKS[id];
  return `check:${check.id}: ${check.display}`;
}

function runChecks(checks) {
  let code = 0;
  for (const id of checks) {
    const check = CHECKS[id];
    console.log(`\n[smart-test] separate check (${check.id}): ${check.label} — ${check.display}`);
    const status = runCommand(check.command, check.args);
    if (status !== 0) {
      console.error(`[smart-test] check FAILED (${check.id}) — exit ${status}`);
      if (code === 0) code = status || 1;
    } else {
      console.log(`[smart-test] check passed (${check.id})`);
    }
  }
  return code;
}

function warnUnmatched(unmatched) {
  if (!unmatched.length) return;
  console.warn('\nUNMAPPED changes (cannot attribute to specs) — running canaries only:');
  for (const f of unmatched) console.warn('  ' + f);
  console.warn('Add a mapping rule in src/lib/smartTestSelection.ts, or run `npm run test:full` before done.\n');
}

function main() {
  const listOnly = process.argv.includes('--list');
  const forceFull = process.argv.includes('--full');
  const changed = changedFiles();
  const sel = selectTests({
    changed,
    lastRun: readLastRun(),
    specFiles: knownSpecFiles(),
    forceFull,
  });
  if (sel.prior.unresolved.length) {
    console.warn(`\nUNRESOLVED prior failure entries (cannot map to specs): ${sel.prior.unresolved.join(', ')}`);
  }
  for (const warning of sel.warnings) {
    console.warn(`\n[smart-test] WARNING: ${warning}`);
  }

  // --full still honors the explicit separate checks derived from changed
  // files + prior room failures; the default e2e suite itself runs unfiltered.
  if (forceFull) {
    console.log('--full: running entire suite');
    if (listOnly) {
      console.log('(full suite)');
      for (const id of sel.checks) console.log(formatCheckLine(id));
      return 0;
    }
    const status = runCommand('npx', ['playwright', 'test']);
    const checkStatus = sel.checks.length ? runChecks(sel.checks) : 0;
    return status || checkStatus;
  }

  if (sel.mode === 'nothing') {
    console.log(`no changes since ${BASE} — nothing to run. Use --full.`);
    return 0;
  }

  if (sel.mode === 'full') {
    console.log('core/config change detected — running FULL suite.');
    if (listOnly) {
      console.log('(full suite)');
      for (const id of sel.checks) console.log(formatCheckLine(id));
      return 0;
    }
    const status = runCommand('npx', ['playwright', 'test']);
    const checkStatus = sel.checks.length ? runChecks(sel.checks) : 0;
    return status || checkStatus;
  }

  // No changed files: prior failures (or their mapped files / room checks).
  if (sel.changed.length === 0) {
    console.log(`no changes since ${BASE} — retrying ${sel.prior.rawCount} prior failure entr${sel.prior.rawCount === 1 ? 'y' : 'ies'} from last run:`);
    for (const f of sel.prior.files) console.log('  - ' + f);
    if (sel.mode === 'last-failed') console.log('re-running with Playwright --last-failed');
    if (listOnly) {
      if (sel.specs.length) console.log(sel.specs.join('\n'));
      for (const id of sel.checks) console.log(formatCheckLine(id));
      return 0;
    }
    let status = 0;
    if (sel.mode === 'last-failed') {
      status = runCommand('npx', ['playwright', 'test', '--last-failed']);
    } else if (sel.mode === 'specs' && sel.specs.length) {
      console.log(`re-running ${sel.specs.length} prior failure spec(s):`);
      console.log(sel.specs.map(s => '  ' + s).join('\n'));
      status = runCommand('npx', ['playwright', 'test', ...sel.specs]);
    }
    const checkStatus = sel.checks.length ? runChecks(sel.checks) : 0;
    return status || checkStatus;
  }

  warnUnmatched(sel.unmatched);
  console.log(`smart selection from ${BASE} (${sel.changed.length} changed):`);
  for (const f of sel.changed) console.log('  - ' + f);
  if (sel.prior.files.length) {
    console.log(`prior failures included: ${sel.prior.files.join(', ')}`);
  }

  if (listOnly) {
    console.log(sel.specs.join('\n'));
    for (const id of sel.checks) console.log(formatCheckLine(id));
    return 0;
  }

  console.log(`running ${sel.specs.length} spec(s):`);
  console.log(sel.specs.map(s => '  ' + s).join('\n'));
  // Spec paths as Playwright positional filters. NOT `--test-list`, which
  // expects test IDs (`file:line:title`) and silently matches nothing for a
  // bare `e2e/x.spec.ts` line — the selection used to run 0 tests.
  const status = runCommand('npx', ['playwright', 'test', ...sel.specs]);
  const checkStatus = sel.checks.length ? runChecks(sel.checks) : 0;
  return status || checkStatus;
}

process.exitCode = main();
