import { createContext, useContext } from 'react';

/**
 * Opt-in sample values for the designer canvas (View → Sample values).
 *
 * Off by default: the editor shows the project's real data, so an empty field
 * is visibly empty and the preview/print matches it. Turn it on to see the
 * ribbon layout with placeholder values.
 */
export const ReportSampleContext = createContext(false);
export const useReportSamples = (): boolean => useContext(ReportSampleContext);
