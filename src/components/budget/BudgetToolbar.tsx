import React, { useState } from 'react';
import { ChevronDown, Download, FileUp, MoreHorizontal, Plus, RefreshCw } from 'lucide-react';
import type { ReportDesign } from '../../types';
import type { ScheduleBudgetDiff } from '../../lib/budget/diff';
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
        <Button theme="light" aria-label="Add" title="Add a category, account, markup or several lines" disabled={readOnly}>
          Add <ChevronDown className="w-3 h-3" />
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
 * under the contextual Add menu. The schedule-review status stays a compact
 * contextual button (icon only while there is nothing to review, full label
 * when there is — item 411 contract). Reports holds the template-first
 * Print / Save as design flow; More groups Import JSON and CSV/JSON exports.
 */
export function BudgetToolbar({
  readOnly, reviewDiff, rowFilter, onRowFilterChange, filterCounts,
  onAddLine, onAddCategory, onAddAccount, onAddMarkup, onAddMultipleLines,
  categories,
  onOpenReview,
  printDesigns, onPrintDesign, onSaveDesign,
  onExportCsv, onExportJson, onImport,
}: {
  readOnly: boolean;
  reviewDiff: ScheduleBudgetDiff | null;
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
  printDesigns: ReportDesign[];
  onPrintDesign?: (design: ReportDesign) => void;
  onSaveDesign: (design: ReportDesign) => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onImport: () => void;
}) {
  const updates = reviewDiff?.totalRows ?? 0;
  const upToDate = updates === 0;
  const reviewLabel = upToDate
    ? 'Up to date'
    : reviewDiff && reviewDiff.changeCount === 0
      ? `${reviewDiff.counts.check} to check from the schedule`
      : `${updates} update${updates === 1 ? '' : 's'} from the schedule`;
  const fileActions: BudgetAction[] = [
    { label: 'Import JSON…', icon: <FileUp className="w-3.5 h-3.5" />, onClick: onImport, disabled: readOnly },
    { label: 'Export CSV', icon: <Download className="w-3.5 h-3.5" />, onClick: onExportCsv },
    { label: 'Export JSON', icon: <Download className="w-3.5 h-3.5" />, onClick: onExportJson },
  ];

  return (
    <>
      <Button
        variant="primary"
        theme="light"
        onClick={onAddLine}
        disabled={readOnly}
        title="Add a line to the budget sheet"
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
      <GlideFilter
        value={rowFilter}
        onChange={onRowFilterChange}
        total={filterCounts.total}
        shown={filterCounts.shown}
        placeholder="Filter the budget…"
      />
      <Button
        theme="light"
        onClick={onOpenReview}
        disabled={upToDate}
        icon={<RefreshCw className="w-3.5 h-3.5" />}
        collapse={upToDate}
        title="Review what changed in the schedule since this budget version was written"
      >
        {reviewLabel}
      </Button>
      <div className="ml-auto flex items-center gap-1">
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
