import type { Project } from '../../types';
import type { ProjectMeta } from '../../store/storage';
import { pruneReportTrash } from '../../store/storage';
import { supabase } from './client';
import { fetchAllPages } from './pagination';
import { serializeProject, deserializeProject } from '../projectCodec';
import { migrateElementBoardIds, migrateLegacyLocationLinks } from '../legacyMigration';
import { migrateProjectLinks } from '../links';

/**
 * Online project rows (roadmap 229 S1). ONE module for every Supabase
 * projects-table operation — `data` is the opaque `projectCodec` blob and
 * the server never parses it. RLS scopes every query to memberships: a
 * non-member sees nothing, and a viewer's writes are rejected server-side
 * (docs/COLLABORATION.md §8).
 */

export interface OnlineReadResult {
  project: Project;
  revision: number;
}

interface ProjectRow {
  id: string;
  title: string;
  data: string;
  revision: number;
  created_at: string;
  updated_at: string;
}

/** The signed-in user's projects (RLS: owned or member of). Paged explicitly
 *  (roadmap 283): PostgREST caps one response at 1000 rows — the Shared list
 *  must survive beyond that. `updated_at` ordering has an index; `id` is the
 *  stable tiebreaker so page boundaries can't repeat or skip rows. */
export async function listOnlineProjects(): Promise<ProjectMeta[]> {
  const client = supabase;
  if (!client) return [];
  const rows = await fetchAllPages(async (from, to) => {
    const { data, error } = await client
      .from('projects')
      .select('id, title, created_at, updated_at')
      .order('updated_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    if (error) throw new Error(error.message);
    return (data ?? []) as Pick<ProjectRow, 'id' | 'title' | 'created_at' | 'updated_at'>[];
  });
  return rows.map(row => ({
    id: row.id,
    title: row.title,
    createdAt: Date.parse(row.created_at),
    lastModified: Date.parse(row.updated_at),
    onlineId: row.id,
  }));
}

/** First copy of a project to the online workspace (the Collaborate action).
 *  Row id = project id, so meta.id, the document id and (S4) the room id are
 *  one identity. `owner_id` must be the signed-in user — the insert RLS
 *  (`with check (owner_id = auth.uid())`) rejects anything else, and the
 *  `handle_new_project` trigger creates the owner membership row. */
export async function uploadProjectOnline(project: Project): Promise<void> {
  if (!supabase) throw new Error('Sign-in is not configured on this build.');
  const { data: sessionData } = await supabase.auth.getSession();
  const ownerId = sessionData.session?.user.id;
  if (!ownerId) throw new Error('Sign in to add a project to your shared projects.');
  const { error } = await supabase.from('projects').insert({
    id: project.id,
    owner_id: ownerId,
    title: project.title,
    data: serializeProject(project),
  });
  if (error) throw new Error(`Could not add the project to your shared projects (${error.message}).`);
}

/** Shared read-side normalization: Board IDs, links and report-designer
 *  trash retention (roadmaps 257/275) apply to every server snapshot — the
 *  normal read and the copy captured on a save conflict. */
function normalizeOnlineProject(project: Project): Project {
  // Roadmap 257: shared projects saved before Board IDs get their numbers.
  migrateElementBoardIds(project);
  migrateProjectLinks(project);
  migrateLegacyLocationLinks(project);
  // Roadmap 275: report-design trash is pruned on read, same retention as
  // local loads and Drive reads (shared projects used to accumulate it).
  if (Array.isArray(project.reportTrash)) {
    project.reportTrash = pruneReportTrash(project.reportTrash);
  }
  return project;
}

/** A read that returned NO row: the row was deleted, hidden by RLS
 *  (revoked/removed member), or otherwise unavailable. Distinct from a
 *  network/transport failure — a save conflict snapshot uses this to surface
 *  a permission/access failure instead of a fake "newer version" conflict. */
export class OnlineProjectUnavailableError extends Error {
  readonly code = 'ONLINE_PROJECT_UNAVAILABLE';
  readonly projectId: string;
  constructor(projectId: string, message = 'Project not found') {
    super(message);
    this.name = 'OnlineProjectUnavailableError';
    this.projectId = projectId;
  }
}

export function isOnlineProjectUnavailableError(err: unknown): err is OnlineProjectUnavailableError {
  if (err instanceof OnlineProjectUnavailableError) return true;
  const e = err as { name?: unknown; code?: unknown } | null;
  return !!e && e.name === 'OnlineProjectUnavailableError' && e.code === 'ONLINE_PROJECT_UNAVAILABLE';
}

function isNoRowPostgrestError(error: any, data: unknown): boolean {
  if (!error && !data) return true;
  if (error?.code === 'PGRST116') return true;
  const msg = typeof error?.message === 'string' ? error.message : '';
  return /0 rows|no rows|json object requested|cannot coerce|project not found/i.test(msg);
}

export async function readOnlineProject(id: string): Promise<OnlineReadResult> {
  if (!supabase) throw new Error('Sign-in is not configured on this build.');
  const { data, error } = await supabase
    .from('projects')
    .select('data, revision')
    .eq('id', id)
    .single();
  if (error || !data) {
    if (isNoRowPostgrestError(error, data)) {
      throw new OnlineProjectUnavailableError(id, error?.message || 'Project not found');
    }
    throw new Error(error?.message || 'Project not found');
  }
  const row = data as Pick<ProjectRow, 'data' | 'revision'>;
  const project = normalizeOnlineProject(deserializeProject(row.data));
  return { project, revision: Number(row.revision) };
}

/** A newer shared version landed before this writer's optimistic update.
 *  Carries both sides for review: the revision this copy was based on, the
 *  latest server revision/project snapshot (or the read failure), and NEVER
 *  mutates the server. */
export class OnlineSaveConflictError extends Error {
  readonly code = 'ONLINE_SAVE_CONFLICT';
  readonly expectedRevision: number;
  readonly currentRevision: number | null;
  readonly serverProject: Project | null;
  readonly serverFetchError: string | null;
  constructor(details: {
    expectedRevision: number;
    currentRevision: number | null;
    serverProject: Project | null;
    serverFetchError: string | null;
  }) {
    super('A newer shared version was saved — your changes were not uploaded.');
    this.name = 'OnlineSaveConflictError';
    this.expectedRevision = details.expectedRevision;
    this.currentRevision = details.currentRevision;
    this.serverProject = details.serverProject;
    this.serverFetchError = details.serverFetchError;
  }
}

export function isOnlineSaveConflictError(err: unknown): err is OnlineSaveConflictError {
  if (err instanceof OnlineSaveConflictError) return true;
  const e = err as { name?: unknown; code?: unknown } | null;
  return !!e && e.name === 'OnlineSaveConflictError' && e.code === 'ONLINE_SAVE_CONFLICT';
}

/** A save refused because the account/project is no longer writable/visible
 *  (RLS 0-row at the same revision, revoked membership, deleted/hidden row).
 *  Triggers the provider's existing permission path (role recheck + lock). */
export class OnlineSavePermissionError extends Error {
  readonly code = 'ONLINE_SAVE_PERMISSION';
  constructor(message = 'You do not have permission to save this shared project.') {
    super(message);
    this.name = 'OnlineSavePermissionError';
  }
}

export function isOnlineSavePermissionError(err: unknown): err is OnlineSavePermissionError {
  if (err instanceof OnlineSavePermissionError) return true;
  const e = err as { name?: unknown; code?: unknown } | null;
  return !!e && e.name === 'OnlineSavePermissionError' && e.code === 'ONLINE_SAVE_PERMISSION';
}

function isPermissionMessage(message: string): boolean {
  return /permission|row-level security|42501|no longer have access|not authorized/i.test(message);
}

async function updateAtRevision(
  id: string,
  payload: { title: string; data: string; revision: number },
  revision: number,
): Promise<number | null> {
  const { data, error } = await supabase!
    .from('projects')
    .update(payload)
    .eq('id', id)
    .eq('revision', revision)
    .select('revision');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return null;
  return Number((data[0] as Pick<ProjectRow, 'revision'>).revision);
}

/** Whole-blob save with optimistic concurrency (roadmap 383). A 0-row update
 *  means another writer landed first OR the row is not writable/visible
 *  (RLS refusal, revoked member, deleted row). NEVER retry the old payload at
 *  a fresh revision — read the latest server snapshot instead:
 *  - if the snapshot read returned NO row (deleted/hidden by RLS/revoked) or
 *    an RLS/permission error → throw an OnlineSavePermissionError;
 *  - if the server row is still at our revision → the update was refused
 *    (RLS / demoted member) → throw an OnlineSavePermissionError;
 *  - otherwise throw a typed OnlineSaveConflictError carrying the server copy
 *    and revisions so both versions survive for review (no server write).
 *  A network/transport failure reading the snapshot still throws the typed
 *  conflict without any write (serverFetchError carried for the UI). */
export async function saveOnlineProject(id: string, project: Project, revision: number): Promise<number> {
  if (!supabase) throw new Error('Sign-in is not configured on this build.');
  const payload = { title: project.title, data: serializeProject(project), revision: revision + 1 };
  const updated = await updateAtRevision(id, payload, revision);
  if (updated !== null) return updated;

  let currentRevision: number | null = null;
  let serverProject: Project | null = null;
  let serverFetchError: string | null = null;
  try {
    const fresh = await readOnlineProject(id);
    currentRevision = fresh.revision;
    serverProject = fresh.project;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e ?? '');
    if (isOnlineProjectUnavailableError(e) || isPermissionMessage(message)) {
      throw new OnlineSavePermissionError();
    }
    serverFetchError = message || 'Could not read the latest shared copy.';
  }
  if (serverProject && currentRevision === revision) {
    // 0 rows changed while the revision matched: RLS refused the write.
    throw new OnlineSavePermissionError();
  }
  throw new OnlineSaveConflictError({
    expectedRevision: revision,
    currentRevision,
    serverProject,
    serverFetchError,
  });
}

/** Title-only update for a project that is not open (no revision bump — the
 *  blob is untouched; the open project's title rides its next save). */
export async function renameOnlineProject(id: string, title: string): Promise<void> {
  if (!supabase) throw new Error('Sign-in is not configured on this build.');
  const { error } = await supabase.from('projects').update({ title }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteOnlineProject(id: string): Promise<void> {
  if (!supabase) throw new Error('Sign-in is not configured on this build.');
  const { error } = await supabase.from('projects').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
