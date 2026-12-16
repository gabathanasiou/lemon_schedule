import React, { useState } from 'react';
import { Check, ChevronDown, CircleAlert, Download, FileUp, MoreHorizontal, Plus, RefreshCw } from 'lucide-react';
import type { ReportDesign } from '../../types';
import type { BudgetReviewStatus } from '../../lib/budget/priceReview';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';
import DropdownSubmenu from '../DropdownSubmenu';
import { GlideFilter } from '../GlideFilter';
import { BudgetMenuButton, type BudgetAction } from './BudgetToolbarActions';
import { BudgetReportsMenu } from './BudgetReportsMenu';

export interface BudgetAddCategoryOption {
  id: string;
  label: string;
}

/** Contextual creation menu (roadmap 406): categories, accounts per category,
 *  multiple lines and markups live under one Add menu beside the primary Add
 *  line action. The rail's New category and row context menus keep working. */
function BudgetAddMenu({
  readOnly, categories, canAddMultipleLines, onAddCategory, onAddAccount, onAddMarkup, onAddMultipleLines,
}: {
  readOnly: boolean;
  categories: BudgetAddCategoryOption[];
  canAddMultipleLines: boolean;
  onAddCategory: () => void;
  onAddAccount: (categoryId: string) => void;
  onAddMarkup: () => void;
  onAddMultipleLines: () => void;
}) {
  const [open, setOpen] = useState(false);
  const run = (action: () => void) => () => { setOpen(false); action(); };
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width="w-64"
      theme="light"
      trigger={
        <Button
          theme="light"
          variant="outline"
          aria-label="Add"
          title="Add a category, account, markup or several lines"
          disabled={readOnly}
          className="!rounded-l-none !px-1.5"
        >
          <ChevronDown className="w-3 h-3" />
        </Button>
      }
    >
      <DropdownItem icon={<Plus className="w-3.5 h-3.5" />} onClick={run(onAddCategory)}>
        New category
      </DropdownItem>
      <DropdownSubmenu id="budget-add-account" label="New account" icon={<Plus className="w-3.5 h-3.5" />} width="w-64">
        {categories.length === 0 ? (
          <DropdownItem disabled onClick={() => {}}>Create a category first</DropdownItem>
        ) : categories.map(category => (
          <DropdownItem
            key={category.id}
            onClick={() => { setOpen(false); onAddAccount(category.id); }}
          >
            {category.label}
          </DropdownItem>
        ))}
      </DropdownSubmenu>
      <DropdownItem
        icon={<Plus className="w-3.5 h-3.5" />}
        disabled={!canAddMultipleLines}
        onClick={run(onAddMultipleLines)}
      >
        Add multiple lines…
      </DropdownItem>
      <DropdownDivider />
      <DropdownItem icon={<Plus className="w-3.5 h-3.5" />} onClick={run(onAddMarkup)}>
        New markup
      </DropdownItem>
    </DropdownMenu>
  );
}

/**
 * The Budget sheet's authoring toolbar (roadmaps 334, 348, 363 + 406).
 *
 * Add line is the primary action; category/account/markup/bulk creation lives
 * under the contextual Add menu. Item 411 separates two statuses: schedule
 * freshness (explicit "Quantities up to date" / "N schedule changes" — hidden
 * when a manual/blank budget has no schedule links) and pricing completeness
 * (the actionable rate-review count doubles as a sheet filter toggle). Reports
 * holds the template-first Print / Save as design flow; More groups Import
 * JSON and CSV/JSON exports.
 */
export function BudgetToolbar({
  readOnly, reviewStatus, rowFilter, onRowFilterChange, filterCounts,
  onAddLine, onAddCategory, onAddAccount, onAddMarkup, onAddMultipleLines,
  categories,
  onOpenReview,
  rateReviewActive, onToggleRateReview,
  printDesigns, onPrintDesign, onSaveDesign,
  onExportCsv, onExportJson, onImport, viewMenuHostRef,
}: {
  readOnly: boolean;
  reviewStatus: BudgetReviewStatus | null;
  rowFilter: string;
  onRowFilterChange: (value: string) => void;
  filterCounts: { shown: number; total: number };
  onAddLine: () => void;
  onAddCategory: () => void;
  onAddAccount: (categoryId: string) => void;
  onAddMarkup: () => void;
  onAddMultipleLines: () => void;
  categories: BudgetAddCategoryOption[];
  onOpenReview: () => void;
  /** True while the comma-tag row filter includes `#rate-review`. */
  rateReviewActive: boolean;
  onToggleRateReview: () => void;
  printDesigns: ReportDesign[];
  onPrintDesign?: (design: ReportDesign) => void;
  onSaveDesign: (design: ReportDesign) => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onImport: () => void;
  /** Toolbar slot that receives the sheet's personal View/columns menu. */
  viewMenuHostRef?: (el: HTMLDivElement | null) => void;
}) {
  const schedule = reviewStatus?.schedule;
  const pricing = reviewStatus?.pricing;
  const scheduleUpToDate = schedule?.upToDate ?? true;
  const fileActions: BudgetAction[] = [
    { label: 'Import JSON…', icon: <FileUp className="w-3.5 h-3.5" />, onClick: onImport, disabled: readOnly },
    { label: 'Export CSV', icon: <Download className="w-3.5 h-3.5" />, onClick: onExportCsv },
    { label: 'Export JSON', icon: <Download className="w-3.5 h-3.5" />, onClick: onExportJson },
  ];

  return (
    <>
      <div className="inline-flex items-center" data-budget-add-split>
        <Button
          variant="primary"
          theme="light"
          onClick={onAddLine}
          disabled={readOnly}
          title="Add a line to the budget sheet"
          className="!rounded-r-none"
        >
          <Plus className="w-3.5 h-3.5" /> Add line
        </Button>
        <BudgetAddMenu
          readOnly={readOnly}
          categories={categories}
          canAddMultipleLines={categories.length > 0}
          onAddCategory={onAddCategory}
          onAddAccount={onAddAccount}
          onAddMarkup={onAddMarkup}
          onAddMultipleLines={onAddMultipleLines}
        />
      </div>
      <GlideFilter
        value={rowFilter}
        onChange={onRowFilterChange}
        total={filterCounts.total}
        shown={filterCounts.shown}
        placeholder="Filter the budget…"
      />
      {schedule?.relevant && (
        <Button
          theme="light"
          onClick={onOpenReview}
          disabled={scheduleUpToDate}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
          title={scheduleUpToDate
            ? 'Linked quantities match the schedule — no schedule changes to review'
            : 'Review schedule additions, quantity changes, removals and broken links'}
          data-budget-schedule-status
        >
          {schedule.label}
        </Button>
      )}
      {pricing && pricing.totalLines > 0 && pricing.reviewCount > 0 && (
        <Button
          theme="light"
          variant="outline"
          active={rateReviewActive}
          activeTone="warning"
          aria-pressed={rateReviewActive}
          onClick={onToggleRateReview}
          icon={<CircleAlert className="w-3.5 h-3.5" />}
          title={rateReviewActive
            ? 'Stop filtering to lines whose rate needs review'
            : 'Filter the sheet to lines whose rate need review (zero, formula zero or invalid)'}
          data-budget-pricing-status
          data-budget-rate-review-toggle
        >
          {pricing.label}
        </Button>
      )}
      <div className="ml-auto flex items-center gap-1">
        <span ref={viewMenuHostRef} className="inline-flex shrink-0 items-center" data-budget-view-slot />
        <BudgetReportsMenu
          designs={printDesigns}
          onPrintDesign={onPrintDesign}
          onSaveDesign={onSaveDesign}
        />
        <BudgetMenuButton
          icon={<MoreHorizontal className="w-3.5 h-3.5" />}
          label="More"
          actions={fileActions}
          width="w-44"
          title="Import and export the budget"
        />
      </div>
    </>
  );
}
