import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useProject } from '../store';
import { useDialog } from './Dialog';
import { exportProjectData } from '../lib/utils';
import { TEST_IDS } from '../lib/testIds';

/**
 * Persistent shared-save conflict banner (roadmap 383).
 *
 * Shown while a shared project has an unresolved whole-blob save conflict:
 * a newer server revision exists and the local edits were NOT uploaded.
 * Automatic saves are paused. Both copies stay recoverable — export either
 * one, or explicitly replace the local copy with the latest server version
 * after confirmation (the server is never overwritten from here).
 */
export default function OnlineConflictBanner() {
  const { state, currentProjectId, onlineConflict, loadLatestOnlineVersion, refreshOnlineConflict } = useProject();
  const dialog = useDialog();
  const [busy, setBusy] = useState<'load' | 'refresh' | null>(null);

  const conflict = onlineConflict && currentProjectId && onlineConflict.projectId === currentProjectId
    ? onlineConflict
    : null;
  if (!conflict) return null;

  const project = state.present;
  const serverProject = conflict.serverProject;

  const exportLocal = () => {
    exportProjectData(JSON.stringify(project), `${project.title || 'Project'} (my local copy)`);
  };
  const exportServer = () => {
    if (!serverProject) return;
    exportProjectData(JSON.stringify(serverProject), `${serverProject.title || project.title || 'Project'} (latest shared)`);
  };
  const handleLoadLatest = async () => {
    const ok = await dialog.confirm({
      title: 'Load latest shared version?',
      message: 'This replaces the copy open here with the latest saved shared version. Your local changes will be discarded unless you export your copy first.',
      danger: true,
    });
    if (!ok) return;
    setBusy('load');
    try {
      const loaded = await loadLatestOnlineVersion();
      if (!loaded) {
        await dialog.alert({
          title: 'Could not load latest',
          message: 'The latest shared version could not be read right now. Your local changes are still open and nothing was overwritten.',
        });
      }
    } finally {
      setBusy(null);
    }
  };
  const handleRefresh = async () => {
    setBusy('refresh');
    try {
      await refreshOnlineConflict();
    } finally {
      setBusy(null);
    }
  };

  const buttonClass = 'rounded bg-amber-900 px-2.5 py-1 font-semibold transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white';

  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid={TEST_IDS.onlineConflictBanner}
      className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 bg-amber-800 px-4 py-1.5 text-xs text-white print:hidden"
    >
      <span className="flex min-w-0 items-center gap-1.5 font-medium">
        <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0">
          A newer shared version was saved. Your local changes weren’t uploaded, and saving is paused so they won’t overwrite it. Export either copy to review them.
          {conflict.serverFetchError && ' The latest shared copy couldn’t be downloaded right now — the version on the server is unchanged.'}
        </span>
      </span>
      <span className="ml-3 flex shrink-0 flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid={TEST_IDS.onlineConflictExportLocal}
          onClick={exportLocal}
          className={buttonClass}
        >
          Export my copy
        </button>
        {serverProject && (
          <button
            type="button"
            data-testid={TEST_IDS.onlineConflictExportServer}
            onClick={exportServer}
            className={buttonClass}
          >
            Export latest copy
          </button>
        )}
        <button
          type="button"
          data-testid={TEST_IDS.onlineConflictRefresh}
          onClick={handleRefresh}
          disabled={busy !== null}
          title="Re-read the latest shared copy for review (never uploads or changes this copy)"
          className={buttonClass}
        >
          {busy === 'refresh' ? 'Checking…' : 'Refresh latest'}
        </button>
        <button
          type="button"
          data-testid={TEST_IDS.onlineConflictLoadLatest}
          onClick={handleLoadLatest}
          disabled={busy !== null}
          title="Replace this copy with the latest saved shared version"
          className={buttonClass}
        >
          {busy === 'load' ? 'Loading…' : 'Load latest…'}
        </button>
      </span>
    </div>
  );
}
