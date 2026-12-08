import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReviewItem } from './briefBuilder';
import {
  cloneReviewItems,
  cloneScopeProjectForDuplicate,
  cloneVagueResolutions,
  createImmutableVersion,
  DEFAULT_PROJECT_TITLE,
  deriveProjectTitle,
  isPlaceholderProjectTitle,
  normalizeProjectTitleWhitespace,
  validateProjectTitle,
  type ProjectSourceMeta,
  type ProjectVersion,
  type RequestSource,
  type ScopeProject,
} from './projects';
import { requireSupabaseClient } from './supabase';
import type { VagueTermResolution } from './vagueTermTranslator';
import type { PendingReplyProposal } from './versionDiff';

export interface ProjectRow {
  id: string;
  user_id: string;
  title: string;
  source: string;
  project_data: unknown;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
}

const PROJECT_SELECT_COLUMNS =
  'id, user_id, title, source, project_data, archived_at, created_at, updated_at';

const LEGACY_PROJECT_SELECT_COLUMNS =
  'id, user_id, title, source, project_data, created_at, updated_at';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function generateProjectUuid(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }

  // RFC 4122 v4 fallback for environments without crypto.randomUUID
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function isMissingArchivedAtColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const errObj = error as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    hint?: unknown;
  };
  const code = typeof errObj.code === 'string' ? errObj.code : '';
  const combinedText = [errObj.message, errObj.details, errObj.hint]
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .toLowerCase();

  if (!combinedText.includes('archived_at')) {
    return false;
  }

  return (
    code === '42703' ||
    code === 'PGRST204' ||
    combinedText.includes('does not exist') ||
    combinedText.includes('could not find')
  );
}

export function formatDatabaseError(error: unknown): string {
  if (!error) {
    return 'An unexpected database error occurred.';
  }

  const errObj =
    typeof error === 'object'
      ? (error as {
          code?: unknown;
          message?: unknown;
          details?: unknown;
          hint?: unknown;
          status?: unknown;
        })
      : null;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  const message =
    typeof errObj?.message === 'string'
      ? errObj.message
      : typeof error === 'string'
        ? error
        : 'An unexpected database error occurred.';
  const details = typeof errObj?.details === 'string' && errObj.details.trim() ? errObj.details.trim() : '';
  const hint = typeof errObj?.hint === 'string' && errObj.hint.trim() ? errObj.hint.trim() : '';
  const lower = message.toLowerCase();

  if (errObj && (code || details || hint)) {
    console.error('[ScopeWise][Supabase DB Error]', {
      code: code || undefined,
      message,
      details: details || undefined,
      hint: hint || undefined,
    });
  }

  if (
    code === 'PGRST301' ||
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt') ||
    lower.includes('auth session missing')
  ) {
    return 'Your session expired. Please sign in again to save or load projects.';
  }

  if (lower.includes('row-level security')) {
    return `Permission denied by Row Level Security (${code || '42501'}): ${message}${
      details ? ` (${details})` : ''
    }`;
  }

  if (
    code === '42501' ||
    lower.includes('permission denied')
  ) {
    return `Database privilege error (${code || '42501'}): ${message}${
      hint ? ` — ${hint}` : ''
    }. Run supabase/migrations/202612060002_grant_authenticated_table_privileges.sql in your Supabase SQL Editor so the authenticated role has table privileges.`;
  }

  if (
    lower.includes('aborterror') ||
    lower.includes('signal is aborted') ||
    lower.includes('timed out')
  ) {
    return 'The request timed out. Please check your connection and try again.';
  }

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network')) {
    return 'Network error while reaching Supabase. Your edits remain in memory — try retrying once connected.';
  }

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    lower.includes('relation "public.projects" does not exist') ||
    lower.includes('could not find the table')
  ) {
    return 'Database tables are missing. Run the ScopeWise SQL migration (supabase/migrations/202612060001_initial_scopewise_schema.sql) in your Supabase SQL Editor first.';
  }

  if (
    code === '42703' ||
    code === 'PGRST204' ||
    lower.includes('archived_at')
  ) {
    return 'Database schema is missing the archived_at column. Run supabase/migrations/202612060003_add_projects_archived_at.sql in your Supabase SQL Editor.';
  }

  if (code === 'PGRST125' || lower.includes('invalid path specified in request url')) {
    return 'Invalid Supabase API URL path. Ensure VITE_SUPABASE_URL in .env is set to your root project URL (https://<ref>.supabase.co without /rest/v1) and restart the dev server.';
  }

  return code ? `${message} (${code})` : message;
}

function clonePendingProposal(
  proposal: PendingReplyProposal | null | undefined
): PendingReplyProposal | null {
  if (!proposal) return null;
  return JSON.parse(JSON.stringify(proposal)) as PendingReplyProposal;
}

/**
 * Produces a plain, JSON-serializable ScopeProject preserving all Phase 1, 1.1, and 2 fields.
 */
export function serializeScopeProject(project: ScopeProject): ScopeProject {
  const serializedVersions: ProjectVersion[] | undefined = project.versions
    ? project.versions.map((v) => ({
        id: v.id,
        versionNumber: v.versionNumber,
        createdAt: v.createdAt,
        sourceText: v.sourceText,
        origin: v.origin,
        description: v.description,
        items: cloneReviewItems(v.items),
        vagueResolutions: cloneVagueResolutions(v.vagueResolutions),
      }))
    : undefined;

  return {
    id: project.id,
    title: project.title,
    source: project.source,
    sourceMeta: project.sourceMeta ? { ...project.sourceMeta } : undefined,
    rawInput: project.rawInput,
    analysedText: project.analysedText,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    archivedAt: project.archivedAt ?? null,
    reviewItems: cloneReviewItems(project.reviewItems),
    checkedDeliverables: { ...project.checkedDeliverables },
    customQuestions: { ...project.customQuestions },
    manualBriefText: project.manualBriefText,
    vagueResolutions: cloneVagueResolutions(project.vagueResolutions),
    versions: serializedVersions,
    pendingReplyProposal: clonePendingProposal(project.pendingReplyProposal),
  };
}

function normalizeSource(value: unknown): RequestSource {
  return value === 'gmail' ? 'gmail' : 'manual';
}

function parseProjectData(raw: unknown): Partial<ScopeProject> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Partial<ScopeProject>) : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? (raw as Partial<ScopeProject>) : {};
}

/**
 * Safely hydrates a ScopeProject from a PostgreSQL projects row, preserving Phase 2
 * nested structures while remaining backward-compatible with older project records.
 */
export function deserializeProjectRow(row: ProjectRow): ScopeProject {
  const data = parseProjectData(row.project_data);

  const source = normalizeSource(data.source ?? row.source);
  const rawRowTitle =
    typeof row.title === 'string' ? normalizeProjectTitleWhitespace(row.title) : '';
  const rawDataTitle =
    typeof data.title === 'string' ? normalizeProjectTitleWhitespace(data.title) : '';
  const hasValidRowTitle = !isPlaceholderProjectTitle(rawRowTitle);
  const hasValidDataTitle = !isPlaceholderProjectTitle(rawDataTitle);
  const rawInput = typeof data.rawInput === 'string' ? data.rawInput : '';
  const analysedText =
    typeof data.analysedText === 'string' ? data.analysedText : rawInput;
  const createdAt =
    typeof data.createdAt === 'string' ? data.createdAt : row.created_at;
  const updatedAt =
    typeof row.updated_at === 'string'
      ? row.updated_at
      : typeof data.updatedAt === 'string'
        ? data.updatedAt
        : createdAt;

  const reviewItems: ReviewItem[] = Array.isArray(data.reviewItems)
    ? cloneReviewItems(data.reviewItems)
    : [];

  const title = hasValidRowTitle
    ? rawRowTitle
    : hasValidDataTitle
      ? rawDataTitle
      : source === 'gmail' || (analysedText || rawInput).trim().length > 0
        ? deriveProjectTitle(analysedText || rawInput, reviewItems, undefined, {
            source,
          })
        : DEFAULT_PROJECT_TITLE;

  const checkedDeliverables: Record<string, boolean> =
    data.checkedDeliverables && typeof data.checkedDeliverables === 'object'
      ? { ...data.checkedDeliverables }
      : {};

  const customQuestions: Record<string, string> =
    data.customQuestions && typeof data.customQuestions === 'object'
      ? { ...data.customQuestions }
      : {};

  const manualBriefText =
    typeof data.manualBriefText === 'string' ? data.manualBriefText : null;

  const vagueResolutions: Record<string, VagueTermResolution> =
    data.vagueResolutions && typeof data.vagueResolutions === 'object'
      ? cloneVagueResolutions(data.vagueResolutions)
      : {};

  const versions: ProjectVersion[] | undefined = Array.isArray(data.versions)
    ? data.versions
        .filter((v): v is ProjectVersion => Boolean(v && typeof v === 'object'))
        .map((v, idx) =>
          createImmutableVersion({
            id: typeof v.id === 'string' ? v.id : `ver-${idx + 1}-${row.id}`,
            versionNumber:
              typeof v.versionNumber === 'number' ? v.versionNumber : idx + 1,
            createdAt: typeof v.createdAt === 'string' ? v.createdAt : createdAt,
            sourceText: typeof v.sourceText === 'string' ? v.sourceText : analysedText,
            origin: v.origin === 'client_reply' ? 'client_reply' : 'initial_request',
            description: typeof v.description === 'string' ? v.description : undefined,
            items: Array.isArray(v.items) ? v.items : [],
            vagueResolutions:
              v.vagueResolutions && typeof v.vagueResolutions === 'object'
                ? v.vagueResolutions
                : undefined,
          })
        )
    : undefined;

  const sourceMeta: ProjectSourceMeta | undefined =
    data.sourceMeta && typeof data.sourceMeta === 'object'
      ? { ...data.sourceMeta }
      : undefined;

  const pendingReplyProposal =
    data.pendingReplyProposal && typeof data.pendingReplyProposal === 'object'
      ? clonePendingProposal(data.pendingReplyProposal)
      : null;

  const hasNativeArchivedAtColumn =
    'archived_at' in row && row.archived_at !== undefined;
  const rawArchivedAt = hasNativeArchivedAtColumn
    ? row.archived_at
    : data.archivedAt;
  const archivedAt =
    typeof rawArchivedAt === 'string' && rawArchivedAt.trim()
      ? rawArchivedAt.trim()
      : null;

  return {
    id: row.id,
    title,
    source,
    sourceMeta,
    rawInput,
    analysedText,
    createdAt,
    updatedAt,
    archivedAt,
    reviewItems,
    checkedDeliverables,
    customQuestions,
    manualBriefText,
    vagueResolutions,
    versions,
    pendingReplyProposal,
  };
}

function assertAuthenticatedUserId(userId: string): string {
  const trimmed = typeof userId === 'string' ? userId.trim() : '';
  if (!trimmed) {
    throw new Error('Authentication required: user ID is missing.');
  }
  return trimmed;
}

async function assertAuthenticatedSessionUserId(
  userId: string,
  sb: SupabaseClient
): Promise<string> {
  const uid = assertAuthenticatedUserId(userId);
  if (typeof sb.auth?.getSession === 'function') {
    const { data, error } = await sb.auth.getSession();
    if (error || !data.session?.access_token || !data.session.user?.id) {
      throw new Error(
        'Your session is not active or has expired. Please sign in again to access your projects.'
      );
    }
    if (data.session.user.id !== uid) {
      throw new Error(
        'Authenticated user mismatch detected. Please refresh or sign in again.'
      );
    }
  }
  return uid;
}

export async function fetchProjects(
  userId: string,
  client?: SupabaseClient
): Promise<ScopeProject[]> {
  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);

  const primary = await sb
    .from('projects')
    .select(PROJECT_SELECT_COLUMNS)
    .eq('user_id', uid)
    .order('updated_at', { ascending: false });

  let rowsData = (primary.data ?? null) as ProjectRow[] | null;
  let queryError: unknown = primary.error;

  if (queryError && isMissingArchivedAtColumnError(queryError)) {
    const fallback = await sb
      .from('projects')
      .select(LEGACY_PROJECT_SELECT_COLUMNS)
      .eq('user_id', uid)
      .order('updated_at', { ascending: false });
    rowsData = (fallback.data ?? null) as ProjectRow[] | null;
    queryError = fallback.error;
  }

  if (queryError) {
    throw new Error(formatDatabaseError(queryError));
  }

  return (rowsData ?? [])
    .filter((row) => row.user_id === uid)
    .map(deserializeProjectRow);
}

export async function fetchProjectById(
  projectId: string,
  userId: string,
  client?: SupabaseClient
): Promise<ScopeProject | null> {
  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);

  const primary = await sb
    .from('projects')
    .select(PROJECT_SELECT_COLUMNS)
    .eq('id', projectId)
    .eq('user_id', uid)
    .maybeSingle();

  let rowData = (primary.data ?? null) as ProjectRow | null;
  let queryError: unknown = primary.error;

  if (queryError && isMissingArchivedAtColumnError(queryError)) {
    const fallback = await sb
      .from('projects')
      .select(LEGACY_PROJECT_SELECT_COLUMNS)
      .eq('id', projectId)
      .eq('user_id', uid)
      .maybeSingle();
    rowData = (fallback.data ?? null) as ProjectRow | null;
    queryError = fallback.error;
  }

  if (queryError) {
    throw new Error(formatDatabaseError(queryError));
  }

  if (!rowData) {
    return null;
  }

  if (rowData.user_id !== uid) {
    return null;
  }

  return deserializeProjectRow(rowData);
}

export async function createProject(
  project: ScopeProject,
  userId: string,
  client?: SupabaseClient
): Promise<ScopeProject> {
  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);

  const id = isUuid(project.id) ? project.id : generateProjectUuid();
  const normalizedProject = serializeScopeProject({ ...project, id });

  const primary = await sb
    .from('projects')
    .insert({
      id,
      user_id: uid,
      title: normalizedProject.title,
      source: normalizedProject.source,
      project_data: normalizedProject,
      archived_at: normalizedProject.archivedAt ?? null,
      created_at: normalizedProject.createdAt,
      updated_at: normalizedProject.updatedAt,
    })
    .select(PROJECT_SELECT_COLUMNS)
    .single();

  let rowData = (primary.data ?? null) as ProjectRow | null;
  let queryError: unknown = primary.error;

  if (queryError && isMissingArchivedAtColumnError(queryError)) {
    const fallback = await sb
      .from('projects')
      .insert({
        id,
        user_id: uid,
        title: normalizedProject.title,
        source: normalizedProject.source,
        project_data: normalizedProject,
        created_at: normalizedProject.createdAt,
        updated_at: normalizedProject.updatedAt,
      })
      .select(LEGACY_PROJECT_SELECT_COLUMNS)
      .single();
    rowData = (fallback.data ?? null) as ProjectRow | null;
    queryError = fallback.error;
  }

  if (queryError || !rowData) {
    throw new Error(formatDatabaseError(queryError));
  }

  return deserializeProjectRow(rowData);
}

export async function updateProject(
  project: ScopeProject,
  userId: string,
  client?: SupabaseClient
): Promise<ScopeProject> {
  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);

  const now = new Date().toISOString();
  const normalizedProject = serializeScopeProject({
    ...project,
    updatedAt: now,
  });

  // Never include user_id or archived_at in UPDATE payload so ownership and archive status are isolated
  const primary = await sb
    .from('projects')
    .update({
      title: normalizedProject.title,
      source: normalizedProject.source,
      project_data: normalizedProject,
      updated_at: now,
    })
    .eq('id', normalizedProject.id)
    .eq('user_id', uid)
    .select(PROJECT_SELECT_COLUMNS)
    .single();

  let rowData = (primary.data ?? null) as ProjectRow | null;
  let queryError: unknown = primary.error;

  if (queryError && isMissingArchivedAtColumnError(queryError)) {
    const fallback = await sb
      .from('projects')
      .update({
        title: normalizedProject.title,
        source: normalizedProject.source,
        project_data: normalizedProject,
        updated_at: now,
      })
      .eq('id', normalizedProject.id)
      .eq('user_id', uid)
      .select(LEGACY_PROJECT_SELECT_COLUMNS)
      .single();
    rowData = (fallback.data ?? null) as ProjectRow | null;
    queryError = fallback.error;
  }

  if (queryError || !rowData) {
    throw new Error(formatDatabaseError(queryError));
  }

  return deserializeProjectRow(rowData);
}

/**
 * Updates only the project's `title` (and `updated_at`) in Supabase `public.projects`.
 * Preserves `source`, `project_data`, analysis results, and version history untouched,
 * while enforcing active session verification, explicit `id` + `user_id` scoping, and RLS.
 */
export async function renameProjectTitle(
  projectId: string,
  nextTitle: string,
  userId: string,
  client?: SupabaseClient
): Promise<ScopeProject> {
  const pid = typeof projectId === 'string' ? projectId.trim() : '';
  if (!pid) {
    throw new Error('Project ID is required to rename a project.');
  }

  const validation = validateProjectTitle(nextTitle);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);

  // Verify the authenticated user owns this project before updating
  const { data: existingRow, error: ownershipError } = await sb
    .from('projects')
    .select('id, user_id')
    .eq('id', pid)
    .eq('user_id', uid)
    .maybeSingle();

  if (ownershipError) {
    throw new Error(formatDatabaseError(ownershipError));
  }

  if (!existingRow || (existingRow as { user_id?: string }).user_id !== uid) {
    throw new Error('Project not found or you do not have permission to rename it.');
  }

  const now = new Date().toISOString();

  // Never include user_id, source, or project_data in this UPDATE payload
  const primary = await sb
    .from('projects')
    .update({
      title: validation.title,
      updated_at: now,
    })
    .eq('id', pid)
    .eq('user_id', uid)
    .select(PROJECT_SELECT_COLUMNS)
    .maybeSingle();

  let rowData = (primary.data ?? null) as ProjectRow | null;
  let queryError: unknown = primary.error;

  if (queryError && isMissingArchivedAtColumnError(queryError)) {
    const fallback = await sb
      .from('projects')
      .update({
        title: validation.title,
        updated_at: now,
      })
      .eq('id', pid)
      .eq('user_id', uid)
      .select(LEGACY_PROJECT_SELECT_COLUMNS)
      .maybeSingle();
    rowData = (fallback.data ?? null) as ProjectRow | null;
    queryError = fallback.error;
  }

  if (queryError) {
    throw new Error(formatDatabaseError(queryError));
  }

  if (!rowData || rowData.user_id !== uid) {
    throw new Error('Project not found or you do not have permission to rename it.');
  }

  return deserializeProjectRow(rowData);
}

/**
 * Duplicates a project owned by the authenticated user into a genuinely independent
 * project record with a new UUID, independent IDs, and Active status (`archived_at = null`).
 */
export async function duplicateProject(
  sourceProjectId: string,
  userId: string,
  options?: { existingTitles?: readonly string[] },
  client?: SupabaseClient
): Promise<ScopeProject> {
  const pid = typeof sourceProjectId === 'string' ? sourceProjectId.trim() : '';
  if (!pid) {
    throw new Error('Project ID is required to duplicate a project.');
  }

  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);

  const primaryFetch = await sb
    .from('projects')
    .select(PROJECT_SELECT_COLUMNS)
    .eq('id', pid)
    .eq('user_id', uid)
    .maybeSingle();

  let sourceRow = (primaryFetch.data ?? null) as ProjectRow | null;
  let fetchError: unknown = primaryFetch.error;

  if (fetchError && isMissingArchivedAtColumnError(fetchError)) {
    const fallbackFetch = await sb
      .from('projects')
      .select(LEGACY_PROJECT_SELECT_COLUMNS)
      .eq('id', pid)
      .eq('user_id', uid)
      .maybeSingle();
    sourceRow = (fallbackFetch.data ?? null) as ProjectRow | null;
    fetchError = fallbackFetch.error;
  }

  if (fetchError) {
    throw new Error(formatDatabaseError(fetchError));
  }

  if (!sourceRow || sourceRow.user_id !== uid) {
    throw new Error('Project not found or you do not have permission to duplicate it.');
  }

  const sourceProject = deserializeProjectRow(sourceRow);
  const newId = generateProjectUuid();
  const duplicate = cloneScopeProjectForDuplicate(sourceProject, {
    newId,
    existingTitles: options?.existingTitles,
  });

  const normalizedDuplicate = serializeScopeProject(duplicate);

  const primaryInsert = await sb
    .from('projects')
    .insert({
      id: normalizedDuplicate.id,
      user_id: uid,
      title: normalizedDuplicate.title,
      source: normalizedDuplicate.source,
      project_data: normalizedDuplicate,
      archived_at: null,
      created_at: normalizedDuplicate.createdAt,
      updated_at: normalizedDuplicate.updatedAt,
    })
    .select(PROJECT_SELECT_COLUMNS)
    .single();

  let insertedRow = (primaryInsert.data ?? null) as ProjectRow | null;
  let insertError: unknown = primaryInsert.error;

  if (insertError && isMissingArchivedAtColumnError(insertError)) {
    const fallbackInsert = await sb
      .from('projects')
      .insert({
        id: normalizedDuplicate.id,
        user_id: uid,
        title: normalizedDuplicate.title,
        source: normalizedDuplicate.source,
        project_data: normalizedDuplicate,
        created_at: normalizedDuplicate.createdAt,
        updated_at: normalizedDuplicate.updatedAt,
      })
      .select(LEGACY_PROJECT_SELECT_COLUMNS)
      .single();
    insertedRow = (fallbackInsert.data ?? null) as ProjectRow | null;
    insertError = fallbackInsert.error;
  }

  if (insertError || !insertedRow) {
    throw new Error(formatDatabaseError(insertError));
  }

  if (insertedRow.user_id !== uid) {
    throw new Error('Ownership check failed while saving duplicated project.');
  }

  return deserializeProjectRow(insertedRow);
}

async function setArchiveStatusViaProjectDataFallback(
  sb: SupabaseClient,
  projectId: string,
  userId: string,
  nextArchivedAt: string | null,
  updatedAt: string,
  permissionErrorMessage: string
): Promise<ScopeProject> {
  const { data: legacyRow, error: fetchError } = await sb
    .from('projects')
    .select(LEGACY_PROJECT_SELECT_COLUMNS)
    .eq('id', projectId)
    .eq('user_id', userId)
    .maybeSingle();

  if (fetchError) {
    throw new Error(formatDatabaseError(fetchError));
  }

  if (!legacyRow || (legacyRow as ProjectRow).user_id !== userId) {
    throw new Error(permissionErrorMessage);
  }

  const hydrated = deserializeProjectRow(legacyRow as ProjectRow);
  const nextProjectData = serializeScopeProject({
    ...hydrated,
    archivedAt: nextArchivedAt,
    updatedAt,
  });

  // Never include user_id or archived_at when falling back to project_data persistence
  const { data: updatedRow, error: updateError } = await sb
    .from('projects')
    .update({
      project_data: nextProjectData,
      updated_at: updatedAt,
    })
    .eq('id', projectId)
    .eq('user_id', userId)
    .select(LEGACY_PROJECT_SELECT_COLUMNS)
    .maybeSingle();

  if (updateError) {
    throw new Error(formatDatabaseError(updateError));
  }

  if (!updatedRow || (updatedRow as ProjectRow).user_id !== userId) {
    throw new Error(permissionErrorMessage);
  }

  return deserializeProjectRow(updatedRow as ProjectRow);
}

/**
 * Marks an owned project as archived by setting `archived_at` without deleting or
 * overwriting `source`, `project_data`, analysis results, or version history.
 * Falls back to persisting `archivedAt` inside `project_data` if migration 0003 has not run yet.
 */
export async function archiveProject(
  projectId: string,
  userId: string,
  client?: SupabaseClient
): Promise<ScopeProject> {
  const pid = typeof projectId === 'string' ? projectId.trim() : '';
  if (!pid) {
    throw new Error('Project ID is required to archive a project.');
  }

  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);
  const permissionErrorMessage =
    'Project not found or you do not have permission to archive it.';

  const { data: existingRow, error: ownershipError } = await sb
    .from('projects')
    .select('id, user_id')
    .eq('id', pid)
    .eq('user_id', uid)
    .maybeSingle();

  if (ownershipError) {
    throw new Error(formatDatabaseError(ownershipError));
  }

  if (!existingRow || (existingRow as { user_id?: string }).user_id !== uid) {
    throw new Error(permissionErrorMessage);
  }

  const now = new Date().toISOString();

  const { data, error } = await sb
    .from('projects')
    .update({
      archived_at: now,
      updated_at: now,
    })
    .eq('id', pid)
    .eq('user_id', uid)
    .select(PROJECT_SELECT_COLUMNS)
    .maybeSingle();

  if (error && isMissingArchivedAtColumnError(error)) {
    return setArchiveStatusViaProjectDataFallback(
      sb,
      pid,
      uid,
      now,
      now,
      permissionErrorMessage
    );
  }

  if (error) {
    throw new Error(formatDatabaseError(error));
  }

  if (!data || (data as ProjectRow).user_id !== uid) {
    throw new Error(permissionErrorMessage);
  }

  return deserializeProjectRow(data as ProjectRow);
}

/**
 * Restores an archived project back to Active status (`archived_at = null`) while
 * preserving its original project ID and all project data.
 * Falls back to persisting `archivedAt = null` inside `project_data` if migration 0003 has not run yet.
 */
export async function restoreProject(
  projectId: string,
  userId: string,
  client?: SupabaseClient
): Promise<ScopeProject> {
  const pid = typeof projectId === 'string' ? projectId.trim() : '';
  if (!pid) {
    throw new Error('Project ID is required to restore a project.');
  }

  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);
  const permissionErrorMessage =
    'Project not found or you do not have permission to restore it.';

  const { data: existingRow, error: ownershipError } = await sb
    .from('projects')
    .select('id, user_id')
    .eq('id', pid)
    .eq('user_id', uid)
    .maybeSingle();

  if (ownershipError) {
    throw new Error(formatDatabaseError(ownershipError));
  }

  if (!existingRow || (existingRow as { user_id?: string }).user_id !== uid) {
    throw new Error(permissionErrorMessage);
  }

  const now = new Date().toISOString();

  const { data, error } = await sb
    .from('projects')
    .update({
      archived_at: null,
      updated_at: now,
    })
    .eq('id', pid)
    .eq('user_id', uid)
    .select(PROJECT_SELECT_COLUMNS)
    .maybeSingle();

  if (error && isMissingArchivedAtColumnError(error)) {
    return setArchiveStatusViaProjectDataFallback(
      sb,
      pid,
      uid,
      null,
      now,
      permissionErrorMessage
    );
  }

  if (error) {
    throw new Error(formatDatabaseError(error));
  }

  if (!data || (data as ProjectRow).user_id !== uid) {
    throw new Error(permissionErrorMessage);
  }

  return deserializeProjectRow(data as ProjectRow);
}

export const DEFAULT_DELETE_TIMEOUT_MS = 15_000;

class DeleteTimeoutError extends Error {
  constructor(
    message = 'The delete request timed out. Please check your connection and try again.'
  ) {
    super(message);
    this.name = 'DeleteTimeoutError';
  }
}

async function withDeleteTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  const effectiveTimeoutMs =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : DEFAULT_DELETE_TIMEOUT_MS;

  let timerId: ReturnType<typeof globalThis.setTimeout> | null = null;
  let timedOut = false;

  const operationPromise = Promise.resolve().then(() => operation(controller.signal));
  // Avoid unhandled rejections if operation settles after timeout wins the race
  operationPromise.catch(() => {});

  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new DeleteTimeoutError());
    }, effectiveTimeoutMs);
  });

  try {
    return await Promise.race([operationPromise, timeoutPromise]);
  } catch (err) {
    if (timedOut || err instanceof DeleteTimeoutError) {
      throw err instanceof DeleteTimeoutError ? err : new DeleteTimeoutError();
    }
    throw err;
  } finally {
    if (timerId !== null) {
      globalThis.clearTimeout(timerId);
    }
  }
}

export async function deleteProject(
  projectId: string,
  userId: string,
  client?: SupabaseClient,
  options?: { timeoutMs?: number }
): Promise<void> {
  const pid = typeof projectId === 'string' ? projectId.trim() : '';
  if (!pid) {
    throw new Error('Project ID is required to delete a project.');
  }

  const sb = requireSupabaseClient(client);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_DELETE_TIMEOUT_MS;

  await withDeleteTimeout(async (signal) => {
    const uid = await assertAuthenticatedSessionUserId(userId, sb);
    if (signal.aborted) {
      throw new DeleteTimeoutError();
    }

    let deleteQuery = sb
      .from('projects')
      .delete()
      .eq('id', pid)
      .eq('user_id', uid)
      .select('id, user_id');

    if (typeof (deleteQuery as { abortSignal?: unknown }).abortSignal === 'function') {
      deleteQuery = (
        deleteQuery as { abortSignal: (s: AbortSignal) => typeof deleteQuery }
      ).abortSignal(signal);
    }

    const { data, error } = await deleteQuery.maybeSingle();

    if (signal.aborted) {
      throw new DeleteTimeoutError();
    }

    if (error) {
      throw new Error(formatDatabaseError(error));
    }

    if (!data || (data as { user_id?: string }).user_id !== uid) {
      throw new Error('Project not found or you do not have permission to delete it.');
    }
  }, timeoutMs);
}

export async function deleteAllUserProjects(
  userId: string,
  client?: SupabaseClient
): Promise<void> {
  const sb = requireSupabaseClient(client);
  const uid = await assertAuthenticatedSessionUserId(userId, sb);

  const { error } = await sb
    .from('projects')
    .delete()
    .eq('user_id', uid);

  if (error) {
    throw new Error(formatDatabaseError(error));
  }
}
