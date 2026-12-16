import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Download, ChevronDown, Check, Loader2, Eye } from 'lucide-react';
import { ReportBlock, ReportCollection, ReportDesign, RibbonDesign, BudgetGroupKind } from '../../types';
import { ReportCtx, ReportScope, ReportScopeFilter, buildReportCtx, costReportScopeFromDesign, CostReportScope, reportItemKey, reportItemLabel, resolveCollectionItems, RibbonPrintOptions, ReportPrintOptions } from '../../lib/reportData';
import type { ReportedScope } from '../../lib/reportedDays';
import {
  dateRangeReportedScope, designUsesReportedDays, reportedScopeHasDateRange, reportedScopeKeyOf,
  reportedScopeLabel, withReportedScopeInPrintOptions, type ReportPrintOptionsWithReportedScope,
} from '../../lib/reportReportedScope';
import type { BudgetFilter } from '../../lib/budget/calc';
import { DD_TOKEN_TRIGGER_CLASS } from '../../lib/dropdown';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import Seg from '../Seg';
import DateField from '../DateField';
import { useReportCtx } from '../../lib/useReportCtx';
import { useDaybreakSections } from '../../lib/useDaybreakSections';
import { getReportFieldMap } from '../../lib/reportFields';
import { useSunWeather } from '../../lib/useSunWeather';
import { COLLECTION_LABELS, collectRibbonBlocks, collectBudgetBlocks, isBudgetPrintCollection } from '../../lib/reportBlocks';
import { reportOutputSetup } from '../../lib/reportPage';
import { useCellBorders, CellBorders } from '../../lib/persist';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Checklist from '../Checklist';
import { RibbonDummyPreview } from './ReportRibbonView';
import ReportPreview, { reportSetupSummary } from './ReportPreview';

// Print-options dialog for custom reports (File → Print → Custom Reports).
// Every top-level REPEAT shows a checklist of its items — all items are
// pre-checked, unchecking any limits that block to the remaining selection
// (scopes are explicit include lists; an omitted item = excluded). TABLES
// always print ALL their items — no controls.
// Every ribbon block in the design (top-level or nested inside a repeat) gets
// its own option panel (design, cell borders, visibility toggles) plus a live
// dummy preview; an ORIENTATION override is local to this dialog run (default
// From design; item 160: paper/margins/scale always come from the design).
// Ribbon options always START from the block's own properties.

const TOP_LEVEL_COLLECTIONS: ReportCollection[] = [
  'scenes', 'days', 'cast', 'elements', 'categories', 'crew', 'locations', 'locationTypes',
  // Cost tracking repeats keep their item checklist; budget hierarchy repeats
  // are covered by the one Budget scope card below (roadmap 363).
  'costReport', 'expenses', 'purchaseOrders',
  // Historical reported days (RM-361 Wave 5) are scoped by the design's
  // reportedScope / the Reported days card, never by a live schedule scope.
  'reportedDays',
];

/** Top-level REPEAT blocks only — tables always print everything. Budget
 *  hierarchy repeats deliberately return null: their categories/accounts/
 *  groups are the unified Budget scope card. */
function scopeFor(block: ReportBlock): { collection: ReportCollection; category?: string } | null {
  if (block.type !== 'repeat') return null;
  const coll = block.collection || 'scenes';
  if (!TOP_LEVEL_COLLECTIONS.includes(coll as any) || isBudgetPrintCollection(coll as ReportCollection)) return null;
  return { collection: coll as ReportCollection, category: block.category };
}

const CATEGORY_GROUP_LABELS: Record<BudgetGroupKind, string> = {
  atl: 'ATL', btl: 'BTL', post: 'Post', other: 'Other',
};

function itemLabel(collection: ReportCollection, it: any): string {
  return reportItemLabel(collection, it);
}

/** Submitted dialog settings, kept to restore editable filters after an
 *  unexpected zero-page output. */
export interface ReportPrintDraft {
  scopes: ReportScope[];
  printOptions: ReportPrintOptions;
  budget?: BudgetFilter;
  reportedScope?: ReportedScope;
}

interface ReportPrintDialogProps {
  design: ReportDesign;
  /** Reports-designer day picker (roadmap 198): for a day-scoped design, the
   *  top-level `days` repeat starts with only this production day checked
   *  (the user can re-check others). */
  initialDaySectionIndex?: number;
  /** Restored draft after an unexpected zero-page submission. */
  initialDraft?: ReportPrintDraft;
  /** Notice shown when the dialog was restored after zero pages. */
  initialNotice?: string;
  onPrint: (scopes: ReportScope[], printOptions: ReportPrintOptions, budget?: BudgetFilter) => void;
  /** One-tap PDF download using the same scope/options as Print. */
  onExportPdf?: (scopes: ReportScope[], printOptions: ReportPrintOptions, budget?: BudgetFilter) => void;
  /** True while one PDF export is in flight (preparation through handoff). */
  pdfExportBusy?: boolean;
  onClose: () => void;
}

/** The dialog preview is the ONLY surface needing a budget-filtered report
 *  context. Build it from the dialog's own budget draft via the canonical
 *  buildReportCtx; other previews keep their supplied context untouched. */
function usePreviewReportCtx(
  baseCtx: ReportCtx | null,
  budgetFilter: BudgetFilter | undefined,
  costScope?: CostReportScope,
): ReportCtx | null {
  const { sections, computedRows } = useDaybreakSections();
  const categories = budgetFilter?.categories;
  const accounts = budgetFilter?.accounts;
  const groups = budgetFilter?.groups;
  const narrowed = categories !== undefined || accounts !== undefined || groups !== undefined;
  const asOf = costScope?.asOf;
  const from = costScope?.from;
  const to = costScope?.to;
  const scope = useMemo(
    () => (asOf || from || to ? { ...(asOf ? { asOf } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) } : undefined),
    [asOf, from, to],
  );
  return useMemo(() => {
    if (!baseCtx) return null;
    if (!narrowed) return baseCtx;
    return buildReportCtx(baseCtx.project, baseCtx.version, baseCtx.calendarVersion, { sections, computedRows }, { categories, accounts, groups, ...(budgetFilter?.categoryGroups ? { categoryGroups: budgetFilter.categoryGroups } : {}) }, scope, baseCtx.reportedDays);
  }, [baseCtx, narrowed, categories, accounts, groups, budgetFilter?.categoryGroups, sections, computedRows, scope]);
}

/** Full-screen preview modal (kit Modal traps focus and handles Esc) driven by
 *  the print dialog's live draft settings. */
const ReportPrintPreviewOverlay: React.FC<{
  design: ReportDesign;
  ctx: ReportCtx;
  fieldMap: ReturnType<typeof getReportFieldMap>;
  scopeFilter: ReportScopeFilter;
  printOptions: ReportPrintOptions;
  budgetFilter?: BudgetFilter;
  costScope?: CostReportScope;
  weatherTick: number;
  onClose: () => void;
}> = ({ design, ctx, fieldMap, scopeFilter, printOptions, budgetFilter, costScope, weatherTick, onClose }) => {
  const previewCtx = usePreviewReportCtx(ctx, budgetFilter, costScope);
  if (!previewCtx) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Preview — ${design.name || 'Report'}`}
      icon={<Eye className="w-4 h-4" />}
      width="max-w-[min(1500px,calc(100dvw-32px))]"
    >
      <div className="flex" data-report-print-preview>
        <ReportPreview
          key={weatherTick}
          design={design}
          ctx={previewCtx}
          fieldMap={fieldMap}
          scopeFilter={scopeFilter}
          printOptions={printOptions}
          onExit={onClose}
        />
      </div>
    </Modal>
  );
};

const ReportPrintDialog: React.FC<ReportPrintDialogProps> = ({ design, initialDaySectionIndex, initialDraft, initialNotice, onPrint, onExportPdf, pdfExportBusy = false, onClose }) => {
  const costScope = useMemo(() => costReportScopeFromDesign(design), [design]);
  const initialReportedScope = useMemo(() => {
    const draftScope = initialDraft?.reportedScope
      ?? (initialDraft?.printOptions as ReportPrintOptionsWithReportedScope | undefined)?.reportedScope;
    return draftScope ?? design.reportedScope;
  }, [design, initialDraft]);
  const reportedScopeActive = useMemo(() => designUsesReportedDays(design), [design]);
  const [reportedMode, setReportedMode] = useState<'selection' | 'range'>(() =>
    reportedScopeHasDateRange(initialReportedScope) ? 'range' : 'selection');
  const [rangeFrom, setRangeFrom] = useState(() => initialReportedScope?.from || '');
  const [rangeTo, setRangeTo] = useState(() => initialReportedScope?.to || '');
  const dialogReportedScope = useMemo<ReportedScope | undefined>(() => {
    if (!reportedScopeActive) return undefined;
    if (reportedMode === 'selection') return design.reportedScope ?? {};
    return dateRangeReportedScope(rangeFrom, rangeTo);
  }, [reportedScopeActive, reportedMode, design.reportedScope, rangeFrom, rangeTo]);
  const reportedScopeKey = reportedScopeKeyOf(dialogReportedScope);
  const ctx = useReportCtx(costScope, dialogReportedScope);
  const [currentCellBorders] = useCellBorders();

  const project = ctx?.project;
  const reportedInitialView = rangeFrom || rangeTo || design.reportedScope?.from || ctx?.reportedDays?.[0]?.date || undefined;
  const setup = reportOutputSetup(design);
  const fieldMap = useMemo(() => (ctx ? getReportFieldMap(ctx.project) : {}), [ctx]);
  const { weatherTick } = useSunWeather(ctx, design);
  const ribbonBlocks = useMemo(() => collectRibbonBlocks([
    ...(design.blocks || []),
    ...(design.header || []),
    ...(design.footer || []),
  ]), [design]);

  const resolved = useMemo(() => (design.blocks || [])
    .filter(b => scopeFor(b))
    .map(b => {
      const sc = scopeFor(b)!;
      const items = ctx ? (resolveCollectionItems(ctx, sc.collection, sc.category, undefined, undefined, b) as any[]) : [];
      return { block: b, scope: sc, items, keys: items.map((it, i) => sc.collection === 'crew' ? i : reportItemKey(sc.collection, it)) };
    }), [design.blocks, ctx]);

  // ---- budget scope (roadmap 363) -------------------------------------------
  // ONE card for every budget repeat/table in the design. The print context is
  // rebuilt from a filtered `computeBudget` model, so nested repeats and
  // budgetTable blocks print the SAME subset and the same recomputed totals.
  const budgetBlocks = useMemo(() => collectBudgetBlocks([
    ...(design.blocks || []),
    ...(design.header || []),
    ...(design.footer || []),
  ]), [design]);
  const budgetModel = ctx?.budget;
  const budgetCategories = budgetModel?.categories ?? [];
  const budgetAccounts = useMemo(
    () => budgetCategories.flatMap(c => c.accounts.map(a => ({ category: c.category, account: a.account }))),
    [budgetCategories],
  );
  const budgetGroups = project?.budget?.groups ?? [];
  const hasBudgetContent = budgetBlocks.length > 0 && !!budgetModel;

  type BudgetSelection = { cats: string[]; accounts: string[]; groups: string[] };
  const allBudgetSelection = (): BudgetSelection => ({
    cats: budgetCategories.map(c => c.category.id),
    accounts: budgetAccounts.map(a => a.account.id),
    groups: budgetGroups.map(g => g.id),
  });
  const [budgetSel, setBudgetSel] = useState<BudgetSelection>(() => {
    const all = allBudgetSelection();
    const draftBudget = initialDraft?.budget;
    if (!draftBudget) return all;
    return {
      cats: draftBudget.categories ? [...draftBudget.categories] : all.cats,
      accounts: draftBudget.accounts ? [...draftBudget.accounts] : all.accounts,
      groups: draftBudget.groups ? [...draftBudget.groups] : all.groups,
    };
  });
  const visibleBudgetAccounts = budgetAccounts.filter(a => budgetSel.cats.includes(a.category.id));
  const allCatsOn = budgetCategories.length > 0 && budgetCategories.every(c => budgetSel.cats.includes(c.category.id));
  const allAccountsOn = visibleBudgetAccounts.length > 0 && visibleBudgetAccounts.every(a => budgetSel.accounts.includes(a.account.id));
  const allGroupsOn = budgetGroups.length === 0 || budgetGroups.every(g => budgetSel.groups.includes(g.id));

  const toggleBudgetCategory = (id: string) => {
    clearRestoredNotice();
    setBudgetSel(prev => {
      const on = prev.cats.includes(id);
      const accountIds = budgetAccounts.filter(a => a.category.id === id).map(a => a.account.id);
      return {
        ...prev,
        cats: on ? prev.cats.filter(x => x !== id) : [...prev.cats, id],
        accounts: on
          ? prev.accounts.filter(x => !accountIds.includes(x))
          : [...new Set([...prev.accounts, ...accountIds])],
      };
    });
  };
  const toggleBudgetCategoryGroup = (group: BudgetGroupKind) => {
    clearRestoredNotice();
    setBudgetSel(prev => {
      const catIds = budgetCategories.filter(c => c.category.group === group).map(c => c.category.id);
      if (catIds.length === 0) return prev;
      const on = catIds.every(id => prev.cats.includes(id));
      const accountIds = budgetAccounts.filter(a => catIds.includes(a.category.id)).map(a => a.account.id);
      return {
        ...prev,
        cats: on ? prev.cats.filter(id => !catIds.includes(id)) : [...new Set([...prev.cats, ...catIds])],
        accounts: on
          ? prev.accounts.filter(id => !accountIds.includes(id))
          : [...new Set([...prev.accounts, ...accountIds])],
      };
    });
  };
  const toggleAllBudgetCategories = () => {
    clearRestoredNotice();
    setBudgetSel(prev => allCatsOn
      ? { ...prev, cats: [], accounts: [] }
      : { ...prev, cats: budgetCategories.map(c => c.category.id), accounts: budgetAccounts.map(a => a.account.id) });
  };
  const toggleBudgetAccount = (id: string) => {
    clearRestoredNotice();
    setBudgetSel(prev => {
      const next = new Set(prev.accounts);
      if (next.has(id)) next.delete(id); else next.add(id);
      return { ...prev, accounts: [...next] };
    });
  };
  const toggleAllBudgetAccounts = () => {
    clearRestoredNotice();
    setBudgetSel(prev => {
      const ids = visibleBudgetAccounts.map(a => a.account.id);
      const on = ids.length > 0 && ids.every(id => prev.accounts.includes(id));
      return { ...prev, accounts: on ? prev.accounts.filter(id => !ids.includes(id)) : [...new Set([...prev.accounts, ...ids])] };
    });
  };
  const toggleBudgetGroup = (id: string) => {
    clearRestoredNotice();
    setBudgetSel(prev => {
      const next = new Set(prev.groups);
      if (next.has(id)) next.delete(id); else next.add(id);
      return { ...prev, groups: [...next] };
    });
  };
  const toggleAllBudgetGroups = () => {
    clearRestoredNotice();
    setBudgetSel(prev => allGroupsOn
      ? { ...prev, groups: [] }
      : { ...prev, groups: budgetGroups.map(g => g.id) });
  };

  // per-block explicit include lists — pre-checked with ALL items; unchecking
  // any item limits that repeat to the remaining selection. A day-scoped
  // design's top-level `days` repeat starts with just the designer's picked
  // day when one was handed over (roadmap 198).
  const [include, setInclude] = useState<Record<string, (string | number)[]>>(() => {
    const base: Record<string, (string | number)[]> = {};
    for (const r of resolved) {
      const draftScope = initialDraft?.scopes.find(s => s.blockId === r.block.id)
        ?? initialDraft?.scopes.find(s => !s.blockId && s.collection === r.scope.collection && (s.category || undefined) === (r.scope.category || undefined));
      if (draftScope && Array.isArray(draftScope.include)) {
        base[r.block.id] = [...draftScope.include];
        continue;
      }
      const picked = initialDaySectionIndex != null && r.scope.collection === 'days'
        ? r.keys.filter(k => String(k) === String(initialDaySectionIndex))
        : [];
      base[r.block.id] = picked.length > 0 ? picked : [...r.keys];
    }
    return base;
  });

  const toggleItem = (id: string, key: string | number) => {
    clearRestoredNotice();
    setInclude(prev => {
      const cur = new Set((prev[id] ?? []).map(String));
      if (cur.has(String(key))) cur.delete(String(key)); else cur.add(String(key));
      return { ...prev, [id]: [...cur] };
    });
  };

  // A reported-scope change (Current selection ↔ Date range or new bounds)
  // re-resolves the reported days: default the reportedDays checklist to the
  // new population rather than keeping stale keys from the previous scope.
  const lastReportedScopeKeyRef = useRef(reportedScopeKey);
  useEffect(() => {
    if (lastReportedScopeKeyRef.current === reportedScopeKey) return;
    lastReportedScopeKeyRef.current = reportedScopeKey;
    if (!reportedScopeActive) return;
    setInclude(prev => {
      const next = { ...prev };
      for (const r of resolved) {
        if (r.scope.collection === 'reportedDays') next[r.block.id] = [...r.keys];
      }
      return next;
    });
  }, [reportedScopeKey, reportedScopeActive, resolved]);

  // Guaranteed-empty output: every body block is a scoped repeat with nothing
  // selected, or a page break. Any independent body block (text, table,
  // ribbon, columns, spacer, budget…) keeps Print/Export enabled.
  const hasIndependentBodyContent = (design.blocks || []).some(b => b.type !== 'pageBreak' && !scopeFor(b));
  const allRepeatSelectionsEmpty = resolved.length > 0
    && resolved.every(r => (include[r.block.id] ?? []).length === 0);
  const noPrintableContent = !hasIndependentBodyContent && allRepeatSelectionsEmpty;

  // ---- ribbon options (per block) + page orientation (one run only) ----------
  // Ribbon options always START from the block's own properties — the dialog
  // never remembers previous ribbon settings. The orientation override is local
  // to this dialog (default: From design); Cancel discards it with the dialog.

  const defaultsFor = (b: ReportBlock): RibbonPrintOptions => ({
    ribbonId: b.ribbonId || project?.activeRibbonId,
    cellBorders: currentCellBorders,
    showCallTimes: b.ribbonCallTimes === true,
    showDurations: b.ribbonDurations === true,
    showNotes: b.ribbonNotes !== false,
    showBreaks: b.ribbonBreaks === true,
    showDayBreaks: b.ribbonDayBreaks === true || b.ribbonHeaders === true,
  });

  const [ribbonOverrides, setRibbonOverrides] = useState<Record<string, RibbonPrintOptions>>(() => {
    const base: Record<string, RibbonPrintOptions> = {};
    for (const b of ribbonBlocks) {
      const draftOverride = initialDraft?.printOptions.ribbonOverrides?.[b.id];
      base[b.id] = draftOverride ? { ...defaultsFor(b), ...draftOverride } : defaultsFor(b);
    }
    return base;
  });

  const [page, setPage] = useState<'inherit' | 'portrait' | 'landscape'>(() => initialDraft?.printOptions.page ?? 'inherit');
  const [pageOpen, setPageOpen] = useState(false);
  const [ribbonMenuOpenId, setRibbonMenuOpenId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(initialNotice ?? null);
  const clearRestoredNotice = () => {
    if (restoredNotice) setRestoredNotice(null);
  };

  const patchRibbon = (id: string, patch: Partial<RibbonPrintOptions>) => {
    clearRestoredNotice();
    setRibbonOverrides(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  };

  const ribbonChecklist = (b: ReportBlock, o: RibbonPrintOptions) => [
    { id: 'showCallTimes', label: 'Call times (strips & day breaks)', on: o.showCallTimes === true },
    { id: 'showDurations', label: 'Durations (strips & day totals)', on: o.showDurations === true },
    { id: 'showNotes', label: 'Note rows', on: o.showNotes !== false },
    { id: 'showBreaks', label: 'Break rows', on: o.showBreaks === true },
    { id: 'showDayBreaks', label: 'Day breaks (START OF DAY / End of Day)', on: o.showDayBreaks === true },
  ];

  const resetSettings = () => {
    clearRestoredNotice();
    setInclude(prev => {
      const next = { ...prev };
      for (const r of resolved) next[r.block.id] = [...r.keys];
      return next;
    });
    setPage('inherit');
    setReportedMode(reportedScopeHasDateRange(design.reportedScope) ? 'range' : 'selection');
    setRangeFrom(design.reportedScope?.from || '');
    setRangeTo(design.reportedScope?.to || '');
    setBudgetSel(allBudgetSelection());
    setRibbonOverrides(prev => {
      const next = { ...prev };
      for (const b of ribbonBlocks) next[b.id] = defaultsFor(b);
      return next;
    });
  };

  const reportedRangeInvalid = reportedScopeActive && reportedMode === 'range'
    && ((!rangeFrom && !rangeTo) || (!!rangeFrom && !!rangeTo && rangeFrom > rangeTo));
  const printBlocked = noPrintableContent || reportedRangeInvalid;
  const printBlockedReason = reportedRangeInvalid
    ? (rangeFrom && rangeTo && rangeFrom > rangeTo
      ? 'The range start date is after its end date. Choose a valid date range.'
      : 'Choose at least one date for the range, or switch back to Current selection.')
    : 'No pages match your selection. Select at least one item to print or export.';

  // The Print and Export PDF actions share exactly this scope/settings recipe.
  const outputSettings = () => {
    // Only pass lists that actually narrow: all categories/accounts = no
    // restriction; all groups = no group restriction (ungrouped lines stay in).
    const budgetFilter: BudgetFilter | undefined = hasBudgetContent
      ? {
        categories: budgetSel.cats.length === budgetCategories.length ? undefined : budgetSel.cats,
        accounts: budgetSel.accounts.length === budgetAccounts.length ? undefined : budgetSel.accounts,
        groups: budgetGroups.length === 0 || budgetSel.groups.length === budgetGroups.length ? undefined : budgetSel.groups,
      }
      : undefined;
    const basePrintOptions = {
      ribbonOverrides,
      page: page === 'inherit' ? undefined : page,
    } as ReportPrintOptions;
    const printOptions = reportedScopeActive
      ? withReportedScopeInPrintOptions(basePrintOptions, dialogReportedScope)
      : basePrintOptions;
    return {
      scopes: resolved.map(r => ({ blockId: r.block.id, collection: r.scope.collection, category: r.scope.category, include: include[r.block.id] ?? [] })),
      printOptions,
      budgetFilter,
    };
  };

  const doPrint = () => {
    if (printBlocked) return;
    const { scopes, printOptions, budgetFilter } = outputSettings();
    onPrint(scopes, printOptions, budgetFilter);
  };

  const doExport = () => {
    if (pdfExportBusy || printBlocked) return;
    const { scopes, printOptions, budgetFilter } = outputSettings();
    onExportPdf?.(scopes, printOptions, budgetFilter);
  };

  const ribbonDesigns = project?.ribbonDesigns || [];
  const effectiveOrientation: 'portrait' | 'landscape' = page === 'inherit' ? setup.orientation : page;
  const effectiveOrientationLabel = effectiveOrientation === 'landscape' ? 'Landscape' : 'Portrait';
  const effectiveSetup = reportOutputSetup(design, { page: effectiveOrientation });

  if (previewing && ctx) {
    const { scopes, printOptions: draftPrintOptions, budgetFilter } = outputSettings();
    const budget = budgetFilter && (budgetFilter.categories || budgetFilter.accounts || budgetFilter.groups)
      ? budgetFilter
      : undefined;
    const scopeFilter: ReportScopeFilter = budget ? { scopes, budget } : { scopes };
    return (
      <ReportPrintPreviewOverlay
        design={design}
        ctx={ctx}
        fieldMap={fieldMap}
        scopeFilter={scopeFilter}
        printOptions={draftPrintOptions}
        budgetFilter={budget}
        costScope={costScope ?? undefined}
        weatherTick={weatherTick}
        onClose={() => setPreviewing(false)}
      />
    );
  }

  return (
    <Modal open onClose={onClose} onReset={resetSettings} title={`Print — ${design.name || 'Report'}`} icon={<Printer className="w-4 h-4" />} width="max-w-3xl"
      footer={
        <ModalFooter>
          <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
          {onExportPdf ? (
            <>
              <ModalFooterButton
                variant="ghost"
                onClick={() => setPreviewing(true)}
                disabled={printBlocked || !ctx}
                title={printBlocked ? printBlockedReason : 'Preview the final output with these settings'}
              >
                <Eye className="w-3.5 h-3.5" />
                Preview
              </ModalFooterButton>
              <ModalFooterButton
                variant="ghost"
                onClick={doPrint}
                disabled={printBlocked}
                title={printBlocked ? printBlockedReason : undefined}
              >
                <Printer className="w-3.5 h-3.5" />
                Print…
              </ModalFooterButton>
              <ModalFooterButton
                onClick={doExport}
                disabled={pdfExportBusy || printBlocked}
                aria-busy={pdfExportBusy || undefined}
                title={pdfExportBusy
                  ? 'A PDF export is already in progress'
                  : printBlocked ? printBlockedReason : undefined}
              >
                {pdfExportBusy
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  : <Download className="w-3.5 h-3.5" />}
                Export PDF
              </ModalFooterButton>
            </>
          ) : (
            <>
              <ModalFooterButton
                variant="ghost"
                onClick={() => setPreviewing(true)}
                disabled={printBlocked || !ctx}
                title={printBlocked ? printBlockedReason : 'Preview the final output with these settings'}
              >
                <Eye className="w-3.5 h-3.5" />
                Preview
              </ModalFooterButton>
              <ModalFooterButton
                onClick={doPrint}
                disabled={printBlocked}
                title={printBlocked ? printBlockedReason : undefined}
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Save PDF
              </ModalFooterButton>
            </>
          )}
        </ModalFooter>
      }
    >
      <div className="px-6 py-4 space-y-4">
        {(printBlocked || restoredNotice) && (
          <div
            role="status"
            aria-live="polite"
            data-report-print-notice
            className="rounded border border-red-900/50 bg-red-950/40 px-2.5 py-2 text-[11px] text-red-400"
          >
            {reportedRangeInvalid ? printBlockedReason : restoredNotice || printBlockedReason}
          </div>
        )}
        {pdfExportBusy && (
          <div
            role="status"
            aria-live="polite"
            className="rounded border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-2.5 py-2 text-[11px] text-[color:var(--ui-text-muted)]"
          >
            A PDF export is in progress — Export PDF will unlock when it finishes.
          </div>
        )}
        <div className="flex items-center border-b border-[color:var(--ui-border)] pb-1.5">
          <div className="flex items-center gap-2 flex-1">
            <span className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">Orientation</span>
            <DropdownMenu
              open={pageOpen}
              onOpenChange={setPageOpen}
              align="left"
              width="min-w-[180px]!"
              contentClassName="z-[10001]"
              trigger={
                <button type="button" className={`${DD_TOKEN_TRIGGER_CLASS} text-xs justify-between cursor-pointer`}>
                  <span className="tabular-nums">{page === 'inherit' ? `From design (${effectiveOrientationLabel})` : effectiveOrientationLabel}</span>
                  <ChevronDown className="w-3 h-3 text-[color:var(--ui-text-faint)]" />
                </button>
              }
            >
              {(['inherit', 'portrait', 'landscape'] as const).map(m => (
                <DropdownItem
                  key={m}
                  onClick={() => { clearRestoredNotice(); setPageOpen(false); setPage(m); }}
                  className={page === m ? 'bg-[var(--ui-input-bg)] text-[color:var(--ui-text-strong)]' : ''}
                  trailing={page === m ? <Check className="w-3 h-3 shrink-0" /> : undefined}
                >
                  {m === 'inherit' ? 'From design' : m === 'portrait' ? 'Portrait' : 'Landscape'}
                </DropdownItem>
              ))}
            </DropdownMenu>
          </div>
          <span className="text-[10px] text-[color:var(--ui-text-faint)] tabular-nums" data-report-effective-orientation={effectiveOrientation}>
            {reportSetupSummary(effectiveSetup)}
          </span>
        </div>

        {reportedScopeActive && (
          <div className="space-y-3 border-t border-[color:var(--ui-border)] pt-3" data-report-print-reported-scope>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">Reported days</span>
              <span className="text-[10px] text-[color:var(--ui-text-muted)]" data-report-reported-summary>
                {reportedMode === 'selection'
                  ? reportedScopeLabel(project, design.reportedScope)
                  : `${rangeFrom || '…'} → ${rangeTo || '…'}`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Seg
                variant="track"
                value={reportedMode}
                ariaLabel="Reported days scope"
                onChange={v => { clearRestoredNotice(); setReportedMode(v === 'range' ? 'range' : 'selection'); }}
                options={[
                  { v: 'selection', l: 'Current selection', dataProps: { 'data-report-print-reported-mode': 'selection' } },
                  { v: 'range', l: 'Date range', dataProps: { 'data-report-print-reported-mode': 'range' } },
                ]}
              />
              {reportedMode === 'range' && (
                <>
                  <DateField
                    value={rangeFrom ? [rangeFrom] : []}
                    onChange={dates => { clearRestoredNotice(); setRangeFrom(dates[dates.length - 1] || ''); }}
                    placeholder="From"
                    initialView={reportedInitialView}
                  />
                  <span className="text-[10px] text-[color:var(--ui-text-faint)]">–</span>
                  <DateField
                    value={rangeTo ? [rangeTo] : []}
                    onChange={dates => { clearRestoredNotice(); setRangeTo(dates[dates.length - 1] || ''); }}
                    placeholder="To"
                    initialView={reportedInitialView}
                  />
                </>
              )}
            </div>
            <div className="text-[10px] text-[color:var(--ui-text-faint)]">
              {reportedMode === 'selection'
                ? 'Uses the saved selection — including drafts or earlier revisions, even if the live day moved or was removed.'
                : 'Uses the latest confirmed revision of each reported day in this date range.'}
            </div>
          </div>
        )}

        {hasBudgetContent && (
          <div className="space-y-3 border-t border-[color:var(--ui-border)] pt-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">Budget scope</span>
              <span className="text-[10px] text-[color:var(--ui-text-muted)]">
                {allCatsOn && allAccountsOn && allGroupsOn
                  ? 'All budget rows'
                  : `${budgetSel.cats.length}/${budgetCategories.length} categories · ${visibleBudgetAccounts.filter(a => budgetSel.accounts.includes(a.account.id)).length}/${budgetAccounts.length} accounts${budgetGroups.length > 0 ? ` · ${budgetSel.groups.length}/${budgetGroups.length} line groups` : ''}`}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['atl', 'btl', 'post', 'other'] as const)
                .filter(group => budgetCategories.some(c => c.category.group === group))
                .map(group => {
                  const ids = budgetCategories.filter(c => c.category.group === group).map(c => c.category.id);
                  const on = ids.length > 0 && ids.every(id => budgetSel.cats.includes(id));
                  return (
                    <button
                      key={group}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleBudgetCategoryGroup(group)}
                      className={`px-2.5 py-1 rounded border text-[11px] font-semibold transition-colors ${on
                        ? 'bg-[var(--ui-input-bg)] border-[color:var(--ui-border-strong)] text-[color:var(--ui-text-strong)]'
                        : 'border-[color:var(--ui-border)] text-[color:var(--ui-text-muted)] hover:text-[color:var(--ui-text-strong)] hover:border-[color:var(--ui-border-strong)]'}`}
                    >
                      {on ? '✓ ' : ''}{CATEGORY_GROUP_LABELS[group]}
                    </button>
                  );
                })}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">Categories</div>
                <Checklist
                  items={budgetCategories.map(c => ({ id: c.category.id, label: `${c.category.number} ${c.category.name}`.trim() }))}
                  selected={budgetSel.cats}
                  onToggle={id => toggleBudgetCategory(String(id))}
                  onToggleAll={toggleAllBudgetCategories}
                  allSelected={allCatsOn}
                  toggleAllLabel={allCatsOn ? 'Deselect all' : `Select all (${budgetCategories.length})`}
                  maxHeight={160}
                  emptyHint="No budget categories."
                />
              </div>
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">Accounts</div>
                <Checklist
                  items={visibleBudgetAccounts.map(a => ({
                    id: a.account.id,
                    label: `${a.category.number} · ${a.account.number} ${a.account.name}`.trim(),
                  }))}
                  selected={budgetSel.accounts}
                  onToggle={id => toggleBudgetAccount(String(id))}
                  onToggleAll={toggleAllBudgetAccounts}
                  allSelected={allAccountsOn}
                  toggleAllLabel={allAccountsOn ? 'Deselect all' : `Select all (${visibleBudgetAccounts.length})`}
                  maxHeight={160}
                  emptyHint="No accounts in the selected categories."
                />
              </div>
            </div>

            {budgetGroups.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">Line groups</div>
                <Checklist
                  items={budgetGroups.map(g => ({ id: g.id, label: g.name }))}
                  selected={budgetSel.groups}
                  onToggle={id => toggleBudgetGroup(String(id))}
                  onToggleAll={toggleAllBudgetGroups}
                  allSelected={allGroupsOn}
                  toggleAllLabel={allGroupsOn ? 'Deselect all' : `Select all (${budgetGroups.length})`}
                  maxHeight={120}
                />
                <div className="text-[10px] text-[color:var(--ui-text-faint)]">
                  {allGroupsOn
                    ? 'All lines print, grouped and ungrouped.'
                    : 'Only lines in the selected groups print; ungrouped lines are excluded.'}
                </div>
              </div>
            )}

            <div className="text-[10px] text-[color:var(--ui-text-faint)]">
              The design’s own budget filters still apply. Totals follow this print scope.
            </div>
          </div>
        )}

        {resolved.length === 0 && ribbonBlocks.length === 0 && !hasBudgetContent && (
          <div className="text-sm text-[color:var(--ui-text-muted)]">This report has no repeated content — it prints as-is.</div>
        )}

        {resolved.map(({ block, scope, items, keys }) => {
          const selected = include[block.id] ?? [];
          const allChecked = selected.length === keys.length;
          return (
            <div key={block.id} className="space-y-2">
              <span className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">
                Repeat over {COLLECTION_LABELS[scope.collection]}
              </span>
              <Checklist
                items={items.map((it, i) => ({ id: String(keys[i]), label: itemLabel(scope.collection, it) || String(keys[i]) }))}
                selected={selected.map(String)}
                onToggle={key => toggleItem(block.id, key)}
                onToggleAll={() => { clearRestoredNotice(); setInclude(prev => ({ ...prev, [block.id]: allChecked ? [] : [...keys] })); }}
                allSelected={allChecked}
                toggleAllLabel={allChecked ? 'Deselect all' : `Select all (${items.length})`}
                maxHeight={224}
              />
            </div>
          );
        })}

        {ribbonBlocks.map(b => {
          const o = ribbonOverrides[b.id] || defaultsFor(b);
          const design = ribbonDesigns.find(d => d.id === o.ribbonId) || ribbonDesigns[0];
          const checks = ribbonChecklist(b, o);
          const leftChecks = checks.slice(0, 2);
          const rightChecks = checks.slice(2);
          return (
            <div key={b.id} className="space-y-3">
              <div className="flex items-center border-b border-[color:var(--ui-border)] pb-1.5">
                <div className="flex items-center gap-2 flex-1">
                  <span className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">Ribbon Layout</span>
                  <DropdownMenu
                    open={ribbonMenuOpenId === b.id}
                    onOpenChange={(o) => setRibbonMenuOpenId(o ? b.id : null)}
                    align="left"
                    width="min-w-[180px]!"
                    contentClassName="z-[10001]"
                    trigger={
                      <button type="button" className={`${DD_TOKEN_TRIGGER_CLASS} text-xs justify-between cursor-pointer`}>
                        <span className="tabular-nums truncate max-w-[160px]">{design?.name || '—'}</span>
                        <ChevronDown className="w-3 h-3 text-[color:var(--ui-text-faint)]" />
                      </button>
                    }
                  >
                    {ribbonDesigns.map(d => (
                      <DropdownItem
                        key={d.id}
                        onClick={() => { setRibbonMenuOpenId(null); patchRibbon(b.id, { ribbonId: d.id }); }}
                        className={o.ribbonId === d.id ? 'bg-[var(--ui-input-bg)] text-[color:var(--ui-text-strong)]' : ''}
                        trailing={o.ribbonId === d.id ? <Check className="w-3 h-3 shrink-0" /> : undefined}
                      >
                        {d.name}
                      </DropdownItem>
                    ))}
                  </DropdownMenu>
                </div>
              </div>

              <div className="mb-3 border border-[color:var(--ui-card-border)] rounded overflow-hidden">
                {ctx && (
                  <RibbonDummyPreview ctx={ctx} overrides={o} />
                )}
              </div>

              <div className="space-y-3">
                <h3 className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider border-b border-[color:var(--ui-border)] pb-1.5">Cell Borders</h3>
                <div className="flex gap-1.5">
                  {(['none', 'vertical', 'horizontal', 'both'] as CellBorders[]).map(m => (
                    <button
                      key={m}
                      onClick={() => patchRibbon(b.id, { cellBorders: m })}
                      className={`flex-1 px-3 py-1.5 rounded text-xs font-medium transition-colors ${(o.cellBorders ?? 'none') === m ? 'bg-[var(--ui-input-bg)] text-[color:var(--ui-text-strong)]' : 'text-[color:var(--ui-text-muted)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-card-bg)]'}`}
                    >
                      {m === 'none' ? 'None' : m === 'vertical' ? 'Vertical' : m === 'horizontal' ? 'Horizontal' : 'Both'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider border-b border-[color:var(--ui-border)] pb-1.5">Ribbon</h3>
                <div className="grid grid-cols-2 gap-x-8 gap-y-2">
                  <Checklist
                    items={leftChecks.map(c => ({ id: c.id, label: c.label }))}
                    selected={leftChecks.filter(c => c.on).map(c => c.id)}
                    onToggle={k => patchRibbon(b.id, { [k]: !leftChecks.find(c => c.id === k)!.on } as Partial<RibbonPrintOptions>)}
                  />
                  <Checklist
                    items={rightChecks.map(c => ({ id: c.id, label: c.label }))}
                    selected={rightChecks.filter(c => c.on).map(c => c.id)}
                    onToggle={k => patchRibbon(b.id, { [k]: !rightChecks.find(c => c.id === k)!.on } as Partial<RibbonPrintOptions>)}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
};

export default ReportPrintDialog;
