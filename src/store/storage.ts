import { Project, ScheduleVersion, TrashItem, VersionTrashItem, CalendarVersionTrashItem, RuleTrashItem, RibbonTrashItem, ElementTrashItem, CategoryTrashItem, ColorRuleTrashItem, ReportTrashItem, CrewTrashItem } from '../types';
import { cid } from '../lib/ribbonUtils';
import { migrateLegacyProject, migrateLegacyCastMirror, migrateCrewSlots, migrateElementBoardIds, migrateLegacyLocationLinks, LegacyMigrationResult } from '../lib/legacyMigration';
import { migrateProjectLinks } from '../lib/links';
import { serializeProject, deserializeProject } from '../lib/projectCodec';

export const LEGACY_KEY = 'a-little-bit-of-hope-project';
export const INDEX_KEY = 'lemon_schedule_project_index';
export const PROJECT_KEY_PREFIX = 'lemon_schedule_project_v1_';

/** Last-opened project (roadmap 178): boot auto-opens it within the TTL. */
export const LAST_PROJECT_KEY = 'lemon_schedule_last_project';
export const LAST_PROJECT_MAX_AGE_MS = 60 * 60 * 1000;

export interface LastProjectRecord {
  id: string;
  /** Present for cloud (Drive) projects — re-open needs a silently restored session. */
  driveFileId?: string;
  /** Present for online (Supabase) projects — re-open needs the account session. */
  onlineId?: string;
  /** Epoch ms of the last successful open. */
  at: number;
}

export function rememberLastProject(id: string, driveFileId?: string, onlineId?: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, JSON.stringify({ id, driveFileId, onlineId, at: Date.now() } satisfies LastProjectRecord));
  } catch {
    // Quota — recording is best-effort, never breaks the open.
  }
}

/** The last-opened project while it is younger than the TTL, else null (and pruned). */
export function readLastProject(): LastProjectRecord | null {
  try {
    const raw = localStorage.getItem(LAST_PROJECT_KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw) as LastProjectRecord;
    if (!rec?.id || typeof rec.at !== 'number' || Date.now() - rec.at > LAST_PROJECT_MAX_AGE_MS) {
      localStorage.removeItem(LAST_PROJECT_KEY);
      return null;
    }
    return rec;
  } catch {
    return null;
  }
}

/** An explicit close/delete must not be undone by the boot auto-open. */
export function clearLastProject(): void {
  try {
    localStorage.removeItem(LAST_PROJECT_KEY);
  } catch {
    // ignore
  }
}

// Module-level store for communicating legacy migration notices from standalone functions
let _pendingLegacyMigrationNotice: LegacyMigrationResult | null = null;

export function peekPendingLegacyMigrationNotice(): LegacyMigrationResult | null {
  return _pendingLegacyMigrationNotice;
}

export function setPendingLegacyMigrationNotice(result: LegacyMigrationResult): void {
  _pendingLegacyMigrationNotice = result;
}

export function consumePendingLegacyMigrationNotice(): LegacyMigrationResult | null {
  const result = _pendingLegacyMigrationNotice;
  _pendingLegacyMigrationNotice = null;
  return result;
}

export interface ProjectMeta {
  id: string;
  title: string;
  lastModified: number;
  createdAt: number;
  driveFileId?: string;
  /** Supabase row id (online collaboration projects — roadmap 229 S1).
   *  Equals the project document id; presence = the project's synced
   *  identity is the online copy. */
  onlineId?: string;
}

export function getProjectStorageKey(id: string): string {
  return `${PROJECT_KEY_PREFIX}${id}`;
}

/** Persist a project to localStorage (compressed + empty element fields
 *  dropped — roadmap 124). Synchronous, so QuotaExceededError still throws to
 *  the caller. */
export function saveProjectToStorage(id: string, project: Project): void {
  localStorage.setItem(getProjectStorageKey(id), serializeProject(project));
}

export function loadProjectListFromStorage(): ProjectMeta[] {
  try {
    const stored = localStorage.getItem(INDEX_KEY);
    if (stored) {
      const list: ProjectMeta[] = JSON.parse(stored);
      return list.map(p => ({ createdAt: p.lastModified, ...p }));
    }
  } catch (e) {
    console.error("Failed to load project list", e);
  }
  return [];
}

export function saveProjectListToStorage(list: ProjectMeta[]) {
  const localOnly = list.filter(p => !p.driveFileId && !p.onlineId);
  localStorage.setItem(INDEX_KEY, JSON.stringify(localOnly));
}

// Trash retention: 30-day TTL (VERSION_TRASH_TTL_MS is the one shared value);
// version and calendar-plan trash additionally cap at the 10 most recent
// deletions — deleted versions carry full row arrays, so an unbounded trash
// makes every project file grow forever (one user's file was 69% trash).
// Pruned on every load (local AND cloud) and on every new delete — see
// pruneVersionTrash.
export const VERSION_TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const VERSION_TRASH_MAX = 10;

export function pruneVersionTrash(list: VersionTrashItem[]): VersionTrashItem[] {
  const fresh = (list || []).filter(t => Date.now() - t.deletedAt < VERSION_TRASH_TTL_MS);
  return fresh.slice(-VERSION_TRASH_MAX);
}

/** Calendar plans get the same bounded retention as schedule versions —
 *  pruned on every load and on every new delete. */
export function pruneCalendarVersionTrash(list: CalendarVersionTrashItem[]): CalendarVersionTrashItem[] {
  const fresh = (list || []).filter(t => Date.now() - t.deletedAt < VERSION_TRASH_TTL_MS);
  return fresh.slice(-VERSION_TRASH_MAX);
}

/** Report-design trash keeps the same 30-day TTL (no cap — a deleted design
 *  is recovered through the Trash modal, not re-selected from a list).
 *  Exported so the cloud reads prune in parity with local loads (roadmap 275). */
export function pruneReportTrash(list: ReportTrashItem[]): ReportTrashItem[] {
  return (list || []).filter(t => Date.now() - t.deletedAt < VERSION_TRASH_TTL_MS);
}

export function loadProjectFromStorage(id: string): Project | null {
  try {
    const stored = localStorage.getItem(getProjectStorageKey(id));
    if (stored) {
      const parsed: any = deserializeProject(stored);
      if (parsed.scenes && parsed.versions) {
        parsed.versions = parsed.versions.map((v: ScheduleVersion) => ({
          ...v,
          updatedAt: v.updatedAt || v.createdAt || Date.now()
        }));
        const thirtyDays = 30 * 24 * 60 * 60 * 1000;
        parsed.trash = (parsed.trash || []).filter((t: TrashItem) => {
          return Date.now() - t.deletedAt < thirtyDays;
        }).map((t: TrashItem) => ({
          ...t,
          versionName: t.versionName || 'Unknown'
        }));
        parsed.versionTrash = pruneVersionTrash(parsed.versionTrash || []);
        parsed.calendarVersionTrash = pruneCalendarVersionTrash(parsed.calendarVersionTrash || []);
        parsed.rulesTrash = (parsed.rulesTrash || []).filter((t: RuleTrashItem) => {
          return Date.now() - t.deletedAt < thirtyDays;
        });
        parsed.ribbonTrash = (parsed.ribbonTrash || []).filter((t: RibbonTrashItem) => {
          return Date.now() - t.deletedAt < thirtyDays;
        });
        parsed.elementsTrash = (parsed.elementsTrash || []).filter((t: ElementTrashItem) => {
          return Date.now() - t.deletedAt < thirtyDays;
        });
        parsed.categoryTrash = (parsed.categoryTrash || []).filter((t: CategoryTrashItem) => {
          return Date.now() - t.deletedAt < thirtyDays;
        });
        parsed.colorRulesTrash = (parsed.colorRulesTrash || []).filter((t: ColorRuleTrashItem) => {
          return Date.now() - t.deletedAt < thirtyDays;
        });
        parsed.reportTrash = pruneReportTrash(parsed.reportTrash || []);
        parsed.crewTrash = (parsed.crewTrash || []).filter((t: CrewTrashItem) => {
          return Date.now() - t.deletedAt < thirtyDays;
        });

        // Migrate renamed keys: extras→backgroundActors, animals→animalsAndWranglers
        for (const s of parsed.scenes || []) {
          if ('extras' in s) { s.backgroundActors = s.extras; delete s.extras; }
          if ('animals' in s) { s.animalsAndWranglers = s.animals; delete s.animals; }
        }
        if (parsed.breakdownElements) {
          if (parsed.breakdownElements.extras) {
            parsed.breakdownElements.backgroundActors = parsed.breakdownElements.extras;
            delete parsed.breakdownElements.extras;
          }
          if (parsed.breakdownElements.animals) {
            parsed.breakdownElements.animalsAndWranglers = parsed.breakdownElements.animals;
            delete parsed.breakdownElements.animals;
          }
          // castMembers is the single source of truth for cast — recover any
          // members only present in the legacy mirror, then drop the mirror
          migrateLegacyCastMirror(parsed);
        }
        for (const d of parsed.ribbonDesigns || []) {
          // Migrate: extract colWidths from cells, strips width from cells
          if (!d.colWidths || d.colWidths.length === 0) {
            const maxRow = (d.rows || []).reduce((a: any, b: any) =>
              (a?.cells?.length ?? 0) >= (b?.cells?.length ?? 0) ? a : b, d.rows?.[0]);
            d.colWidths = maxRow?.cells?.map((c: any) => c.width ?? 10) ?? [];
          }
          const numCols = d.colWidths.length;
          for (const row of d.rows || []) {
            for (const cell of row.cells || []) {
              if (cell.field === 'extras') cell.field = 'backgroundActors';
              if (cell.field === 'animals') cell.field = 'animalsAndWranglers';
              delete (cell as any).width;
            }
            // Pad rows with fewer cells to match colWidths.length
            while ((row.cells || []).length < numCols) {
              row.cells.push({ id: cid(), field: '' });
            }
          }
        }

        // Migrate report tables: colWidths + tableRows → simple columns model
        const walkReportBlocks = (blocks: any[]) => {
          for (const b of blocks || []) {
            if (b.type === 'table' && !b.columns) {
              const rows = b.tableRows || [];
              const widths = b.colWidths || [];
              b.columns = (rows[0]?.cells || []).map((c: any, ci: number) => ({
                id: c.id,
                field: c.field ?? '',
                align: c.align,
                width: widths[ci] ?? 100 / Math.max(1, rows[0]?.cells?.length || 1),
              }));
              if (b.columns.length === 0 && widths.length > 0) {
                b.columns = widths.map((w: number) => ({ id: cid(), field: '', width: w }));
              }
              delete b.colWidths;
              delete b.tableRows;
              delete b.repeatAxis;
              delete b.headerField;
            }
            walkReportBlocks(b.children);
            for (const col of b.cols || []) walkReportBlocks(col.blocks);
          }
        };
        for (const d of parsed.reportDesigns || []) walkReportBlocks(d.blocks);

        parsed.hiddenCategories = parsed.hiddenCategories || [];
        parsed.categoryLabels = parsed.categoryLabels || {};

        for (const v of parsed.versions || []) {
          for (const r of v.rows || []) {
            if (r.type === 'DAYBREAK' && r.daybreakCallTime == null) {
              r.daybreakCallTime = '08:00';
            }
          }
        }

        const migrationResult = migrateLegacyProject(parsed);
        migrateCrewSlots(parsed);
        migrateElementBoardIds(parsed);
        migrateProjectLinks(parsed);
        migrateLegacyLocationLinks(parsed);
        if (migrationResult.migrated) {
          _pendingLegacyMigrationNotice = migrationResult;
        }

        return migrationResult.project;
      }
    }
  } catch (e) {
    console.error("Failed to load project", e);
  }
  return null;
}
