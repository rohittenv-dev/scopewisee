import { isProjectArchived, type ScopeProject } from './projects';

export type WorkspacePage =
  | 'overview'
  | 'new-request'
  | 'projects'
  | 'archived'
  | 'review'
  | 'documents'
  | 'integrations'
  | 'profile'
  | 'settings';

export interface PersistedWorkspaceNav {
  activePage: WorkspacePage;
  activeProjectId: string | null;
}

const VALID_PAGES = new Set<WorkspacePage>([
  'overview',
  'new-request',
  'projects',
  'archived',
  'review',
  'documents',
  'integrations',
  'profile',
  'settings',
]);

const STORAGE_PREFIX = 'scopewise:workspace:';

function getStorageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

function getSafeSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return null;
}

export function isValidWorkspacePage(value: unknown): value is WorkspacePage {
  return typeof value === 'string' && VALID_PAGES.has(value as WorkspacePage);
}

export function loadPersistedWorkspaceNav(
  userId: string,
  storage: Storage | null = getSafeSessionStorage()
): PersistedWorkspaceNav | null {
  if (!userId || !storage) return null;
  try {
    const raw = storage.getItem(getStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceNav> | null;
    if (!parsed || typeof parsed !== 'object' || !isValidWorkspacePage(parsed.activePage)) {
      return null;
    }
    return {
      activePage: parsed.activePage,
      activeProjectId:
        typeof parsed.activeProjectId === 'string' ? parsed.activeProjectId : null,
    };
  } catch {
    return null;
  }
}

export function savePersistedWorkspaceNav(
  userId: string,
  nav: PersistedWorkspaceNav,
  storage: Storage | null = getSafeSessionStorage()
): void {
  if (!userId || !storage) return;
  try {
    storage.setItem(getStorageKey(userId), JSON.stringify(nav));
  } catch {
    // Ignore quota/security errors
  }
}

export function clearPersistedWorkspaceNav(
  userId: string,
  storage: Storage | null = getSafeSessionStorage()
): void {
  if (!userId || !storage) return;
  try {
    storage.removeItem(getStorageKey(userId));
  } catch {
    // Ignore storage errors
  }
}

export function pickInitialSelectedItemId(project: ScopeProject | null): string | null {
  if (!project) return null;
  const firstWithEvidence = project.reviewItems.find(
    (item) => item.status !== 'removed' && Boolean(item.evidence)
  );
  return firstWithEvidence?.id ?? project.reviewItems[0]?.id ?? null;
}

/**
 * Resolves which project, page, and highlighted item should be shown after
 * `loadUserWorkspace` fetches projects from Supabase for `userId`.
 */
export function resolveRestoredWorkspaceSelection(params: {
  userId: string;
  loadedProjects: ScopeProject[];
  currentActivePage: WorkspacePage;
  currentActiveProjectId: string | null;
  preferredPageOverride?: WorkspacePage;
  storage?: Storage | null;
}): {
  activePage: WorkspacePage;
  activeProjectId: string | null;
  selectedItemId: string | null;
} {
  const {
    userId,
    loadedProjects,
    currentActivePage,
    currentActiveProjectId,
    preferredPageOverride,
  } = params;
  const savedNav = loadPersistedWorkspaceNav(
    userId,
    params.storage === undefined ? getSafeSessionStorage() : params.storage
  );

  const preferredProjectId =
    savedNav?.activeProjectId ?? currentActiveProjectId;
  const firstActiveProject = loadedProjects.find((p) => !isProjectArchived(p));
  const matchedProject =
    (preferredProjectId
      ? loadedProjects.find((p) => p.id === preferredProjectId)
      : undefined) ??
    firstActiveProject ??
    loadedProjects[0] ??
    null;

  const nextProjectId = matchedProject?.id ?? null;

  let nextPage: WorkspacePage = currentActivePage;
  if (preferredPageOverride && isValidWorkspacePage(preferredPageOverride)) {
    nextPage = preferredPageOverride;
  } else if (savedNav?.activePage) {
    nextPage = savedNav.activePage;
  } else if (loadedProjects.length > 0 && currentActivePage === 'new-request') {
    nextPage = 'projects';
  }

  if ((nextPage === 'review' || nextPage === 'documents') && !nextProjectId) {
    nextPage = 'new-request';
  }

  return {
    activePage: nextPage,
    activeProjectId: nextProjectId,
    selectedItemId: pickInitialSelectedItemId(matchedProject),
  };
}
