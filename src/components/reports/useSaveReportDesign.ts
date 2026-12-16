import { useCallback, useRef } from 'react';
import type { ReportDesign } from '../../types';
import { useProject } from '../../store';
import { useDialog } from '../Dialog';
import { reportDesignReplaceContent } from '../../lib/budget/reportTemplates';
import { findReportDesignByName, normalizeReportDesignName, uniqueReportDesignName } from '../../lib/budget/reportDesignNames';

/**
 * Shared "Save as design…" flow for template print menus (Budget, Cost Report
 * and the RM-361 Daily Report): deterministic unique default name, explicit
 * replace confirmation, one undo entry for a replace. Callers pass the
 * transient template they want to clone into `project.reportDesigns`.
 */
export function useSaveReportDesign() {
  const { state, dispatch } = useProject();
  const dialog = useDialog();
  const projectRef = useRef(state.present);
  projectRef.current = state.present;

  const saveReportDesign = useCallback(async (design: ReportDesign) => {
    const existingDesigns = projectRef.current.reportDesigns || [];
    const defaultName = uniqueReportDesignName(design.name || 'Report', existingDesigns.map(d => d.name));
    const reportedScope = design.reportedScope ? { ...design.reportedScope } : null;
    const raw = await dialog.prompt({
      title: 'Save report design',
      message: 'Saves this template as a new report design. Existing designs are kept; another save gets a unique name.',
      defaultValue: defaultName,
      placeholder: 'Design name',
    });
    if (raw == null) return;
    const name = normalizeReportDesignName(raw);
    if (!name) return;
    const latestDesigns = projectRef.current.reportDesigns || [];
    const existing = findReportDesignByName(latestDesigns, name);
    if (existing) {
      const replace = await dialog.confirm({
        title: `Replace “${existing.name}”?`,
        message: 'A report design with this name already exists. Replacing it overwrites its content with this template. Undo is available.',
        danger: true,
      });
      if (!replace) return;
      dispatch({ type: 'BATCH_START' });
      try {
        dispatch({
          type: 'UPDATE_REPORT_DESIGN',
          payload: {
            id: existing.id,
            ...reportDesignReplaceContent(design),
          },
        });
        if (design.pageSetup) {
          dispatch({ type: 'UPDATE_REPORT_PAGE_SETUP', payload: { id: existing.id, pageSetup: design.pageSetup } });
        } else {
          dispatch({ type: 'UPDATE_REPORT_PAGE', payload: { id: existing.id, page: design.page } });
        }
      } finally {
        dispatch({ type: 'BATCH_COMMIT' });
      }
      return;
    }
    dispatch({
      type: 'ADD_REPORT_DESIGN',
      payload: {
        name,
        blocks: design.blocks,
        page: design.page,
        pageSetup: design.pageSetup,
        header: design.header,
        footer: design.footer,
        headerSkipFirst: design.headerSkipFirst,
        footerSkipFirst: design.footerSkipFirst,
        reportedScope,
      },
    });
  }, [dialog, dispatch]);

  return { saveReportDesign };
}
