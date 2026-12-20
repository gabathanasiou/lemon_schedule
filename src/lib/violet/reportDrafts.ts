/** Report drafts for Violet (RM-506): a day call-sheet checklist and a
 * department report draft validated against the canonical report field
 * registry and block vocabulary. Read-only — nothing is saved or printed. */
import type { Project, ReportBlock, ReportDesign } from '../../types';
import { REPORT_BLOCK_TYPES, countCallSheetZones, findDesignCallSheetZone } from '../reportBlocks';
import { getDefaultReportDesigns } from '../reportTemplates';
import { getReportFieldMap, type ReportFieldDef } from '../reportFields';
import { parseToken, parseCellRefKey, TOKEN_RE } from '../reportTokens';
import { parseLookupKey } from '../reportLookup';
import { parseSummaryToken, SUMMARY_TOKEN_PREFIX } from '../reportSummary';
import { projectDepartments } from '../dayCrew';
import { projectDepartmentItems } from '../reportData';
import { dayHeading, displayTime, findDay, snapshotSchedule } from './project';
import { formatDateKey } from './dates';

export interface RegistryValidation {
  usedFields: string[];
  unknownFields: string[];
  unknownBlocks: string[];
}

function walkBlocks(blocks: ReportBlock[] | undefined, visit: (block: ReportBlock) => void): void {
  for (const block of blocks || []) {
    visit(block);
    if (block.children?.length) walkBlocks(block.children, visit);
    if (block.type === 'columns' && block.cols?.length) {
      for (const column of block.cols) walkBlocks(column.blocks, visit);
    }
  }
}

/** Validate one design tree against the report field/block registry. */
export function validateReportDesign(project: Project, design: ReportDesign): RegistryValidation {
  const fields = getReportFieldMap(project);
  const usedFields: string[] = [];
  const unknownFields: string[] = [];
  const unknownBlocks: string[] = [];
  const allowedBlocks = new Set<string>(REPORT_BLOCK_TYPES);
  const checkField = (key: string | undefined) => {
    const field = (key || '').trim();
    if (!field || field.startsWith('lookup.')) return;
    if (!usedFields.includes(field)) usedFields.push(field);
    if (!fields[field] && !unknownFields.includes(field)) unknownFields.push(field);
  };
  // Text, URLs and free-table cells may carry `{{field}}`, lookup, cellref or
  // summary tokens. Validate the field registry keys inside them so an unknown
  // token cannot pass the readiness checklist (the renderer would print blank).
  const checkTokens = (text: string | undefined) => {
    if (!text || !text.includes('{{')) return;
    for (const match of text.matchAll(TOKEN_RE)) {
      const raw = match[1].trim();
      if (!raw) continue;
      if (raw.startsWith(SUMMARY_TOKEN_PREFIX)) {
        if (!parseSummaryToken(raw) && !unknownFields.includes(raw)) unknownFields.push(raw);
        continue;
      }
      const lookup = parseLookupKey(raw);
      if (lookup) { checkField(lookup.field); continue; }
      const cellRef = parseCellRefKey(raw);
      if (cellRef) {
        if (cellRef.field) checkField(cellRef.field.split('.')[0]);
        continue;
      }
      const { field } = parseToken(raw);
      checkField(field.split('.')[0]);
    }
  };
  const all = [...(design.header || []), ...(design.blocks || []), ...(design.footer || [])];
  walkBlocks(all, block => {
    if (!allowedBlocks.has(block.type)) unknownBlocks.push(block.type);
    if (block.type === 'field') checkField(block.field);
    if (block.type === 'table' || block.type === 'repeat') {
      for (const column of block.columns || []) checkField(column.field);
      if (block.itemFilter) checkField(block.itemFilter.field);
    }
    checkTokens(block.text);
    checkTokens(block.url);
    for (const row of block.customRows || []) for (const cell of row.cells || []) checkTokens(cell);
  });
  return { usedFields, unknownFields, unknownBlocks };
}

export interface ReportDraftHandoff {
  label: string;
  target?: string;
  callSheetDate?: string;
}

export interface CallSheetChecklistResult {
  title: string;
  summary: string;
  dayLabel: string;
  designName: string;
  items: { id: string; label: string; detail: string; ok: boolean }[];
  notes: string[];
  warnings: string[];
  handoffs: ReportDraftHandoff[];
}

export function prepareCallSheetChecklist(
  project: Project,
  date: string,
): { ok: true; result: CallSheetChecklistResult } | { ok: false; message: string; noDay?: boolean } {
  const snap = snapshotSchedule(project);
  const day = findDay(snap, date);
  if (!day) return { ok: false, message: `No shoot day falls on ${formatDateKey(date)}.` };
  const savedDesign = (project.reportDesigns || []).find(design => /call\s*sheet/i.test(design.name));
  const defaultDesign = getDefaultReportDesigns().find(design => /call\s*sheet/i.test(design.name))!;
  const design = savedDesign || defaultDesign;
  const validation = validateReportDesign(project, design);
  const zoneCount = countCallSheetZones([...(design.header || []), ...(design.blocks || []), ...(design.footer || [])]);
  const hasZone = !!findDesignCallSheetZone(design);
  const missingElementCalls = day.cast.filter(entry => !entry.firstCallTime).length;
  const missingCrewCalls = day.crew.filter(entry => !entry.noCall && !entry.resolvedCall).length;
  const hasNotes = !!(day.meta.note || day.notes.length);
  const hasLocations = !!(day.masterLocation || day.keyLocations.length > 0);
  const items = [
    {
      id: 'design',
      label: 'Call sheet design',
      detail: `${design.name} · ${savedDesign ? 'saved design' : 'default template (save a copy to edit)'} · ${zoneCount} editable zone${zoneCount === 1 ? '' : 's'}${hasZone ? '' : ' · no callSheetEdit zone'}`,
      ok: !!savedDesign && hasZone && zoneCount === 1,
    },
    {
      id: 'registry',
      label: 'Report registry fields',
      detail: `${validation.usedFields.length} field${validation.usedFields.length === 1 ? '' : 's'} checked${validation.unknownFields.length ? ` · unknown: ${validation.unknownFields.join(', ')}` : ' · all registered'}${validation.unknownBlocks.length ? ` · unknown blocks: ${validation.unknownBlocks.join(', ')}` : ''}`,
      ok: validation.unknownFields.length === 0 && validation.unknownBlocks.length === 0,
    },
    {
      id: 'call',
      label: 'Day call',
      detail: day.callTime ? displayTime(day.callTime) : 'No day call set',
      ok: !!day.callTime,
    },
    {
      id: 'scenes',
      label: 'Scenes scheduled',
      detail: `${day.scenes.length} scene${day.scenes.length === 1 ? '' : 's'}`,
      ok: day.scenes.length > 0,
    },
    {
      id: 'elementCalls',
      label: 'Cast / element calls',
      detail: `${day.cast.length} element${day.cast.length === 1 ? '' : 's'}${missingElementCalls ? ` · ${missingElementCalls} missing call time${missingElementCalls === 1 ? '' : 's'}` : ''}`,
      ok: day.cast.length > 0 && missingElementCalls === 0,
    },
    {
      id: 'crewCalls',
      label: 'Crew calls',
      detail: `${day.crew.length} crew assigned${missingCrewCalls ? ` · ${missingCrewCalls} unresolved call${missingCrewCalls === 1 ? '' : 's'}` : ''}`,
      ok: day.crew.length > 0 && missingCrewCalls === 0,
    },
    {
      id: 'locations',
      label: 'Locations',
      detail: hasLocations ? `${day.masterLocation?.name || 'Attached locations'}${day.keyLocations.length ? ` · ${day.keyLocations.length} key location${day.keyLocations.length === 1 ? '' : 's'}` : ''}` : 'No master location or key location set',
      ok: hasLocations,
    },
    {
      id: 'notes',
      label: 'Day notes / announcements',
      detail: hasNotes ? `${day.meta.note ? 'Announcement set' : ''}${day.meta.note && day.notes.length ? ' · ' : ''}${day.notes.length ? `${day.notes.length} note${day.notes.length === 1 ? '' : 's'}` : ''}` : 'None set',
      ok: hasNotes,
    },
    {
      id: 'warnings',
      label: 'Rule warnings',
      detail: day.violations.length ? `${day.violations.length} warning${day.violations.length === 1 ? '' : 's'} · ${day.violations.map(v => v.message).join('; ')}` : 'None',
      ok: day.violations.length === 0,
    },
  ];
  const issues = items.filter(item => !item.ok).length;
  return {
    ok: true,
    result: {
      title: `Call sheet checklist · ${dayHeading(day)}`,
      summary: issues
        ? `Call sheet checklist for ${dayHeading(day)}: ${items.length - issues} ready, ${issues} item${issues === 1 ? '' : 's'} need attention; nothing was changed.`
        : `Call sheet checklist for ${dayHeading(day)}: all ${items.length} checks ready; nothing was changed.`,
      dayLabel: dayHeading(day),
      designName: design.name,
      items,
      notes: [
        'Read-only checklist using the report field registry and the saved/default call sheet design.',
        'Printing, exporting or sending the call sheet stays in the Call Sheet workflow; nothing was saved or published.',
      ],
      warnings: savedDesign ? [] : ['No saved call sheet design was found; the checklist uses the default Call Sheet template.'],
      handoffs: [
        { label: 'Open Call Sheet', callSheetDate: day.date },
        { label: 'Open Report Designer', target: 'designer' },
      ],
    },
  };
}

export interface DepartmentReportDraftResult {
  title: string;
  summary: string;
  department: string;
  design: ReportDesign;
  fields: { key: string; label: string; scope: string; width: number }[];
  facts: { id: string; label: string; value: string }[];
  warnings: string[];
  notes: string[];
  handoffs: ReportDraftHandoff[];
}

export function prepareDepartmentReportDraft(
  project: Project,
  rawDepartment: string,
): { ok: true; result: DepartmentReportDraftResult } | { ok: false; message: string; details?: string[] } {
  const text = rawDepartment.trim();
  if (!text) return { ok: false, message: 'Name a department, such as Camera or Grip & Electric.' };
  const normalize = (value: string) => value.trim().toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ');
  const departments = projectDepartments(project);
  const target = normalize(text);
  const department = departments.find(dept => normalize(dept) === target)
    || departments.find(dept => {
      const key = normalize(dept);
      const singular = target.endsWith('s') ? target.slice(0, -1) : target;
      return key === singular || (key.endsWith('s') ? key.slice(0, -1) : key) === singular;
    });
  if (!department) {
    return {
      ok: false,
      message: `No department named “${text}” exists in this project.`,
      details: departments.length ? [`Departments: ${departments.join(', ')}`] : ['No crew departments are configured in this project.'],
    };
  }
  const fieldMap = getReportFieldMap(project);
  const wanted: { key: string; width: number }[] = [
    { key: 'deptLabel', width: 20 },
    { key: 'deptPrecall', width: 14 },
    { key: 'deptCall', width: 12 },
    { key: 'deptCrewCount', width: 10 },
    { key: 'deptCrew', width: 44 },
  ];
  const missingFields = wanted.map(item => item.key).filter(key => !fieldMap[key]);
  if (missingFields.length) {
    return { ok: false, message: `The report registry is missing department field${missingFields.length === 1 ? '' : 's'}: ${missingFields.join(', ')}.` };
  }
  const fields = wanted.map(item => ({
    key: item.key,
    label: fieldMap[item.key].label,
    scope: fieldMap[item.key].scope,
    width: item.width,
  }));
  const design: ReportDesign = {
    id: 'violet-department-report-draft',
    name: `Department Report — ${department}`,
    createdAt: 0,
    page: 'landscape',
    blocks: [
      {
        id: 'violet-dept-report-title',
        type: 'text',
        text: `Department Report — ${department}`,
        fontSize: 14,
        bold: true,
        align: 'center',
      },
      {
        id: 'violet-dept-report-table',
        type: 'table',
        collection: 'departments',
        showHeader: true,
        itemFilter: { field: 'deptLabel', values: [department] },
        columns: fields.map(field => ({
          id: `violet-dept-col-${field.key}`,
          field: field.key,
          width: field.width,
          ...(fieldMap[field.key].align ? { align: fieldMap[field.key].align } : {}),
        })),
      },
    ],
  };
  const validation = validateReportDesign(project, design);
  if (validation.unknownFields.length || validation.unknownBlocks.length) {
    return { ok: false, message: 'The department report draft failed report registry validation.', details: [...validation.unknownFields, ...validation.unknownBlocks] };
  }
  const activeInProject = projectDepartmentItems(project).some(item => normalize(item.label) === normalize(department));
  const warnings = activeInProject ? [] : [`No crew or pre-call data is recorded for ${department} yet; the draft still targets that department.`];
  return {
    ok: true,
    result: {
      title: `Department report draft · ${department}`,
      summary: `Prepared a department report draft for ${department} using ${fields.length} registered report fields; nothing was saved or exported.`,
      department,
      design,
      fields,
      facts: [
        { id: 'department', label: 'Department', value: department },
        { id: 'collection', label: 'Collection', value: 'departments' },
        { id: 'scope', label: 'Report scope', value: `Only ${department} (deptLabel filter)` },
        { id: 'fields', label: 'Registered fields', value: fields.map(field => field.key).join(', ') },
        { id: 'blocks', label: 'Blocks', value: 'Text heading + department table' },
      ],
      warnings,
      notes: [
        'Draft only: no report design or project data was created, changed or published.',
        'Open Report Designer to build or save a design; printing, exporting and sending stay in the Reports/Design workflows.',
      ],
      handoffs: [
        { label: 'Open Report Designer', target: 'designer' },
        { label: 'Open Reports', target: 'reports' },
      ],
    },
  };
}

export type { ReportFieldDef };
