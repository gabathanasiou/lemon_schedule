import React, { useCallback, useRef, useState } from 'react';
import CsvImportConfirmModal from '../import/CsvImportConfirmModal';
import type { GlideCsvImport, GlideShellConfig } from '../../lib/glideShell';
import type { Project } from '../../types';

/** CSV import/export for a manager workspace toolbar More menu, shared by
 *  Classic and Glide (roadmap 433). Uses the same config parsers/committers as
 *  the Glide shell so the review modal and one-undo import behave identically. */
export function useManagerCsvImport({
  config,
  project,
  dispatch,
  locked,
}: {
  config: GlideShellConfig;
  project: Project;
  dispatch: (action: any) => void;
  locked: boolean;
}) {
  const [pending, setPending] = useState<{ result: GlideCsvImport; fileName: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    try {
      const result = await config.parseCSV(file, project);
      if (result.count === 0) return;
      setPending({ result, fileName: file.name });
    } catch (_) {
      /* leave the previous state alone on a bad file */
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  }, [config, project]);

  const requestImport = useCallback(() => {
    if (locked) return;
    inputRef.current?.click();
  }, [locked]);

  const exportCsv = useCallback(() => {
    config.exportCSV(project);
  }, [config, project]);

  const node = (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        data-manager-csv-input=""
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />
      <CsvImportConfirmModal
        open={!!pending}
        title={config.labels.importTitle}
        result={pending?.result ?? null}
        fileName={pending?.fileName ?? ''}
        importNoun={config.labels.importNoun}
        importSummary={config.labels.importSummary}
        onClose={() => setPending(null)}
        onImport={() => {
          if (!pending) return;
          config.commitImport(dispatch, pending.result, project);
          setPending(null);
        }}
      />
    </>
  );

  return {
    importLabel: config.labels.importTitle,
    exportLabel: `Export ${config.labels.exportNoun} to CSV`,
    requestImport,
    exportCsv,
    node,
  };
}
