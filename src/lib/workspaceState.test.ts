import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AccountSecuritySection } from '../components/AccountSecuritySection';
import { ConfirmAccountDeleteModal } from '../components/ConfirmAccountDeleteModal';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { OriginalTextView } from '../components/OriginalTextView';
import { ProfileView } from '../components/ProfileView';
import { SettingsView } from '../components/SettingsView';
import { analyse } from '../engine/analyse';
import { INITIAL_GMAIL_CONFIG } from './integrations';
import { toReviewItems } from './briefBuilder';
import {
  archiveProject,
  createProject,
  deleteProject,
  duplicateProject,
  fetchProjects,
  generateProjectUuid,
  renameProjectTitle,
  restoreProject,
  serializeScopeProject,
  type ProjectRow,
} from './projectRepository';
import {
  createImmutableVersion,
  filterProjects,
  isProjectArchived,
  type ScopeProject,
} from './projects';
import {
  clearPersistedWorkspaceNav,
  loadPersistedWorkspaceNav,
  resolveRestoredWorkspaceSelection,
  savePersistedWorkspaceNav,
} from './workspaceState';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function buildProjectForUser(titleText = 'Build a website with a contact form'): ScopeProject {
  const items = toReviewItems(analyse(titleText), {
    sourceOrigin: 'initial_request',
    sourceVersionNumber: 1,
  });
  const now = '2026-12-06T03:00:00.000Z';
  const id = generateProjectUuid();
  return {
    id,
    title: 'website',
    source: 'manual',
    rawInput: titleText,
    analysedText: titleText,
    createdAt: now,
    updatedAt: now,
    reviewItems: items,
    checkedDeliverables: {},
    customQuestions: {},
    manualBriefText: null,
    vagueResolutions: {},
    versions: [
      createImmutableVersion({
        id: `ver-1-${id}`,
        versionNumber: 1,
        createdAt: now,
        sourceText: titleText,
        origin: 'initial_request',
        description: 'Initial client request',
        items,
        vagueResolutions: {},
      }),
    ],
    pendingReplyProposal: null,
  };
}

describe('Session restoration & browser refresh persistence flow', () => {
  it('restores User A saved project and active review page after browser refresh, handles sign-out/sign-in, and isolates User B', async () => {
    const storage = createMemoryStorage();
    const userA = '11111111-1111-4111-8111-111111111111';
    const userB = '22222222-2222-4222-8222-222222222222';
    const dbRows: ProjectRow[] = [];

    const makeClientForUser = (uid: string) =>
      ({
        auth: {
          getSession: vi.fn().mockResolvedValue({
            data: {
              session: { access_token: `jwt-${uid}`, user: { id: uid } },
            },
            error: null,
          }),
        },
        from: vi.fn().mockReturnValue({
          insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
            const row: ProjectRow = {
              id: String(payload.id),
              user_id: String(payload.user_id),
              title: String(payload.title),
              source: String(payload.source),
              project_data: payload.project_data,
              created_at: String(payload.created_at),
              updated_at: String(payload.updated_at),
            };
            dbRows.push(row);
            return {
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: row, error: null }),
              }),
            };
          }),
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((_col: string, queryUid: string) => ({
              order: vi.fn().mockImplementation(async () => ({
                data: dbRows.filter((r) => r.user_id === queryUid),
                error: null,
              })),
            })),
          }),
        }),
      }) as unknown as SupabaseClient;

    // 1. User A signs in, creates "website" project, and views Project Review
    const clientA = makeClientForUser(userA);
    const projectA = buildProjectForUser();
    const savedA = await createProject(projectA, userA, clientA);
    expect(savedA.title).toBe('website');
    savePersistedWorkspaceNav(
      userA,
      { activePage: 'review', activeProjectId: savedA.id },
      storage
    );

    // 2. Browser refresh as User A (React state resets to initial defaults)
    const loadedAfterRefresh = await fetchProjects(userA, makeClientForUser(userA));
    expect(loadedAfterRefresh).toHaveLength(1);
    expect(loadedAfterRefresh[0].title).toBe('website');

    const refreshedState = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: loadedAfterRefresh,
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(refreshedState.activePage).toBe('review');
    expect(refreshedState.activeProjectId).toBe(savedA.id);
    expect(refreshedState.selectedItemId).not.toBeNull();

    // 3. User A signs out (clears nav state) and signs back in
    clearPersistedWorkspaceNav(userA, storage);
    expect(loadPersistedWorkspaceNav(userA, storage)).toBeNull();

    const loadedAfterRelogin = await fetchProjects(userA, makeClientForUser(userA));
    const reloginState = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: loadedAfterRelogin,
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(reloginState.activePage).toBe('projects');
    expect(reloginState.activeProjectId).toBe(savedA.id);

    // 4. User B signs in — sees zero projects and never inherits User A's project ID
    const loadedForUserB = await fetchProjects(userB, makeClientForUser(userB));
    expect(loadedForUserB).toEqual([]);
    const userBState = resolveRestoredWorkspaceSelection({
      userId: userB,
      loadedProjects: loadedForUserB,
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(userBState.activePage).toBe('new-request');
    expect(userBState.activeProjectId).toBeNull();

    // 5. User A still sees their own project
    const stillOwnedByA = await fetchProjects(userA, makeClientForUser(userA));
    expect(stillOwnedByA.map((p) => p.id)).toEqual([savedA.id]);
  });

  it('handles stale persisted activeProjectId safely if the project was deleted', () => {
    const storage = createMemoryStorage();
    const userA = '11111111-1111-4111-8111-111111111111';
    savePersistedWorkspaceNav(
      userA,
      { activePage: 'review', activeProjectId: 'deleted-project-id' },
      storage
    );

    const restoredEmpty = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: [],
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(restoredEmpty.activePage).toBe('new-request');
    expect(restoredEmpty.activeProjectId).toBeNull();

    const remaining = buildProjectForUser();
    const restoredFallback = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: [remaining],
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(restoredFallback.activePage).toBe('review');
    expect(restoredFallback.activeProjectId).toBe(remaining.id);
  });

  it('safely deserializes stringified project_data payloads from database rows', async () => {
    const userA = '11111111-1111-4111-8111-111111111111';
    const project = buildProjectForUser();
    const row: ProjectRow = {
      id: project.id,
      user_id: userA,
      title: project.title,
      source: project.source,
      project_data: JSON.stringify(serializeScopeProject(project)),
      created_at: project.createdAt,
      updated_at: project.updatedAt,
    };

    const mockClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt', user: { id: userA } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [row], error: null }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const loaded = await fetchProjects(userA, mockClient);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].title).toBe('website');
    expect(loaded[0].reviewItems.length).toBeGreaterThan(0);
    expect(loaded[0].versions).toHaveLength(1);
  });

  it('persists a renamed project title across browser refresh and logout/login without altering analysis or version history', async () => {
    const storage = createMemoryStorage();
    const userA = '11111111-1111-4111-8111-111111111111';
    const userB = '22222222-2222-4222-8222-222222222222';
    const dbRows: ProjectRow[] = [];

    const makeStatefulClient = (uid: string) =>
      ({
        auth: {
          getSession: vi.fn().mockResolvedValue({
            data: { session: { access_token: `jwt-${uid}`, user: { id: uid } } },
            error: null,
          }),
        },
        from: vi.fn().mockReturnValue({
          insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
            const row: ProjectRow = {
              id: String(payload.id),
              user_id: String(payload.user_id),
              title: String(payload.title),
              source: String(payload.source),
              project_data: payload.project_data,
              created_at: String(payload.created_at),
              updated_at: String(payload.updated_at),
            };
            dbRows.push(row);
            return {
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: row, error: null }),
              }),
            };
          }),
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col1: string, val1: string) => ({
              order: vi.fn().mockImplementation(async () => ({
                data: dbRows.filter((r) => (col1 === 'user_id' ? r.user_id === val1 : true)),
                error: null,
              })),
              eq: vi.fn().mockImplementation((_col2: string, val2: string) => ({
                maybeSingle: vi.fn().mockImplementation(async () => ({
                  data:
                    dbRows.find((r) => r.id === val1 && r.user_id === val2) ?? null,
                  error: null,
                })),
              })),
            })),
          }),
          update: vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
            eq: vi.fn().mockImplementation((_c1: string, idVal: string) => ({
              eq: vi.fn().mockImplementation((_c2: string, uidVal: string) => ({
                select: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockImplementation(async () => {
                    const idx = dbRows.findIndex(
                      (r) => r.id === idVal && r.user_id === uidVal
                    );
                    if (idx === -1) return { data: null, error: null };
                    dbRows[idx] = {
                      ...dbRows[idx],
                      title: String(payload.title),
                      updated_at: String(payload.updated_at),
                    };
                    return { data: dbRows[idx], error: null };
                  }),
                }),
              })),
            })),
          })),
        }),
      }) as unknown as SupabaseClient;

    // 1. User A creates a project and renames it
    const project = buildProjectForUser('Build a website with a contact form and gallery.');
    const created = await createProject(project, userA, makeStatefulClient(userA));
    const renamed = await renameProjectTitle(
      created.id,
      'Sunrise Bakery Website',
      userA,
      makeStatefulClient(userA)
    );
    expect(renamed.title).toBe('Sunrise Bakery Website');
    expect(renamed.reviewItems).toEqual(created.reviewItems);
    expect(renamed.versions).toHaveLength(1);

    savePersistedWorkspaceNav(
      userA,
      { activePage: 'review', activeProjectId: created.id },
      storage
    );

    // 2. User B cannot rename User A's project
    await expect(
      renameProjectTitle(created.id, 'Stolen Name', userB, makeStatefulClient(userB))
    ).rejects.toThrow(/do not have permission/i);

    // 3. Browser refresh restores renamed title and keeps analysis + version history intact
    const afterRefresh = await fetchProjects(userA, makeStatefulClient(userA));
    expect(afterRefresh).toHaveLength(1);
    expect(afterRefresh[0].title).toBe('Sunrise Bakery Website');
    expect(afterRefresh[0].reviewItems).toEqual(created.reviewItems);
    expect(afterRefresh[0].versions).toHaveLength(1);

    const refreshNav = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: afterRefresh,
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(refreshNav.activePage).toBe('review');
    expect(refreshNav.activeProjectId).toBe(created.id);

    // 4. Logout & re-login preserves renamed title
    clearPersistedWorkspaceNav(userA, storage);
    const afterRelogin = await fetchProjects(userA, makeStatefulClient(userA));
    expect(afterRelogin[0].title).toBe('Sunrise Bakery Website');
    const reloginNav = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: afterRelogin,
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(reloginNav.activePage).toBe('projects');
    expect(reloginNav.activeProjectId).toBe(created.id);
  });

  it('persists duplicate, archive, restore, and permanent delete across browser refresh with view partitioning and isolation', async () => {
    const storage = createMemoryStorage();
    const userA = '11111111-1111-4111-8111-111111111111';
    const userB = '22222222-2222-4222-8222-222222222222';
    const dbRows: ProjectRow[] = [];

    const makeFullClient = (uid: string) =>
      ({
        auth: {
          getSession: vi.fn().mockResolvedValue({
            data: { session: { access_token: `jwt-${uid}`, user: { id: uid } } },
            error: null,
          }),
        },
        from: vi.fn().mockReturnValue({
          insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
            const row: ProjectRow = {
              id: String(payload.id),
              user_id: String(payload.user_id),
              title: String(payload.title),
              source: String(payload.source),
              project_data: payload.project_data,
              archived_at: (payload.archived_at as string | null) ?? null,
              created_at: String(payload.created_at),
              updated_at: String(payload.updated_at),
            };
            dbRows.push(row);
            return {
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: row, error: null }),
              }),
            };
          }),
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col1: string, val1: string) => ({
              order: vi.fn().mockImplementation(async () => ({
                data: dbRows.filter((r) => (col1 === 'user_id' ? r.user_id === val1 : true)),
                error: null,
              })),
              eq: vi.fn().mockImplementation((_col2: string, val2: string) => ({
                maybeSingle: vi.fn().mockImplementation(async () => ({
                  data:
                    dbRows.find((r) => r.id === val1 && r.user_id === val2) ?? null,
                  error: null,
                })),
              })),
            })),
          }),
          update: vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
            eq: vi.fn().mockImplementation((_c1: string, idVal: string) => ({
              eq: vi.fn().mockImplementation((_c2: string, uidVal: string) => ({
                select: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockImplementation(async () => {
                    const idx = dbRows.findIndex(
                      (r) => r.id === idVal && r.user_id === uidVal
                    );
                    if (idx === -1) return { data: null, error: null };
                    dbRows[idx] = {
                      ...dbRows[idx],
                      ...('title' in payload ? { title: String(payload.title) } : {}),
                      ...('archived_at' in payload
                        ? { archived_at: (payload.archived_at as string | null) ?? null }
                        : {}),
                      updated_at: String(payload.updated_at),
                    };
                    return { data: dbRows[idx], error: null };
                  }),
                }),
              })),
            })),
          })),
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((_c1: string, idVal: string) => ({
              eq: vi.fn().mockImplementation((_c2: string, uidVal: string) => ({
                select: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockImplementation(async () => {
                    const idx = dbRows.findIndex(
                      (r) => r.id === idVal && r.user_id === uidVal
                    );
                    if (idx === -1) return { data: null, error: null };
                    const [removed] = dbRows.splice(idx, 1);
                    return { data: { id: removed.id, user_id: removed.user_id }, error: null };
                  }),
                }),
              })),
            })),
          }),
        }),
      }) as unknown as SupabaseClient;

    // 1. Create and duplicate project as User A
    const base = {
      ...buildProjectForUser('Build an e-commerce website with online payments.'),
      title: 'E-commerce Website',
    };
    const original = await createProject(base, userA, makeFullClient(userA));
    const duplicated = await duplicateProject(
      original.id,
      userA,
      { existingTitles: [original.title] },
      makeFullClient(userA)
    );
    expect(duplicated.id).not.toBe(original.id);
    expect(duplicated.title).toBe('E-commerce Website (Copy)');
    expect(isProjectArchived(duplicated)).toBe(false);

    // 2. Archive original; verify persistence across refresh and view filtering
    await archiveProject(original.id, userA, makeFullClient(userA));
    savePersistedWorkspaceNav(userA, { activePage: 'archived', activeProjectId: null }, storage);

    const afterArchiveRefresh = await fetchProjects(userA, makeFullClient(userA));
    const activeAfterArchive = filterProjects({
      projects: afterArchiveRefresh,
      statusFilter: 'active',
      sourceFilter: 'all',
      searchQuery: '',
    });
    const archivedAfterArchive = filterProjects({
      projects: afterArchiveRefresh,
      statusFilter: 'archived',
      sourceFilter: 'all',
      searchQuery: '',
    });

    expect(activeAfterArchive.map((p) => p.id)).toEqual([duplicated.id]);
    expect(archivedAfterArchive.map((p) => p.id)).toEqual([original.id]);

    const restoredNav = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: afterArchiveRefresh,
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(restoredNav.activePage).toBe('archived');
    expect(restoredNav.activeProjectId).toBe(duplicated.id);

    // 3. User B cannot archive, restore, duplicate, or delete User A's projects
    await expect(
      archiveProject(duplicated.id, userB, makeFullClient(userB))
    ).rejects.toThrow(/do not have permission/i);
    await expect(
      restoreProject(original.id, userB, makeFullClient(userB))
    ).rejects.toThrow(/do not have permission/i);
    await expect(
      duplicateProject(duplicated.id, userB, undefined, makeFullClient(userB))
    ).rejects.toThrow(/do not have permission/i);
    await expect(
      deleteProject(original.id, userB, makeFullClient(userB))
    ).rejects.toThrow(/do not have permission/i);

    // 4. Restore original and verify persistence across refresh
    await restoreProject(original.id, userA, makeFullClient(userA));
    const afterRestoreRefresh = await fetchProjects(userA, makeFullClient(userA));
    expect(
      filterProjects({
        projects: afterRestoreRefresh,
        statusFilter: 'active',
        sourceFilter: 'all',
        searchQuery: '',
      }).map((p) => p.id)
    ).toHaveLength(2);
    expect(
      filterProjects({
        projects: afterRestoreRefresh,
        statusFilter: 'archived',
        sourceFilter: 'all',
        searchQuery: '',
      })
    ).toHaveLength(0);

    // 5. Render confirmation dialog warning and permanently delete duplicate
    const modalHtml = renderToStaticMarkup(
      createElement(ConfirmDeleteModal, {
        projectTitle: duplicated.title,
        isDeleting: false,
        error: null,
        onConfirm: () => undefined,
        onCancel: () => undefined,
      })
    );
    expect(modalHtml).toContain('Permanent deletion cannot be undone');
    expect(modalHtml).toContain('E-commerce Website (Copy)');

    await deleteProject(duplicated.id, userA, makeFullClient(userA));
    const afterDeleteRefresh = await fetchProjects(userA, makeFullClient(userA));
    expect(afterDeleteRefresh.map((p) => p.id)).toEqual([original.id]);
  });

  it('restores active profile page across refresh and renders ProfileView with editable display name and read-only email', () => {
    const storage = createMemoryStorage();
    const userA = '11111111-1111-4111-8111-111111111111';

    savePersistedWorkspaceNav(userA, { activePage: 'profile', activeProjectId: null }, storage);
    const restored = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: [],
      currentActivePage: 'new-request',
      currentActiveProjectId: null,
      storage,
    });
    expect(restored.activePage).toBe('profile');

    const html = renderToStaticMarkup(
      createElement(ProfileView, {
        profile: {
          id: userA,
          email: 'freelancer@studio.com',
          fullName: 'Northstar Studio',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-06T03:00:00.000Z',
        },
        onSaveProfile: async () => ({ ok: true }),
      })
    );

    expect(html).toContain('Freelancer Profile');
    expect(html).toContain('Northstar Studio');
    expect(html).toContain('freelancer@studio.com');
    expect(html).toContain('readOnly');
    expect(html).toContain('Save changes');
    expect(html).toContain('Cancel');
  });

  it('renders all Account Settings sections and ConfirmAccountDeleteModal safeguard details', () => {
    const html = renderToStaticMarkup(
      createElement(AccountSecuritySection, {
        user: {
          id: 'user-a',
          email: 'freelancer@studio.com',
          fullName: 'Northstar Studio',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-06T03:00:00.000Z',
          pendingEmail: 'pending@studio.com',
          emailConfirmedAt: '2026-12-01T00:05:00.000Z',
          lastSignInAt: '2026-12-06T05:00:00.000Z',
        },
        projectCount: 3,
        saveStatus: 'idle',
        sessionExpiresAt: 1800000000,
        onOpenProfile: () => undefined,
        onSignOut: () => undefined,
        onChangeEmail: async () => ({ ok: true }),
        onChangePassword: async () => ({ ok: true }),
        onRequestAccountDeletion: async () => ({ ok: true }),
      })
    );

    expect(html).toContain('Account Information');
    expect(html).toContain('freelancer@studio.com');
    expect(html).toContain('Active · Email verified');
    expect(html).toContain('Open Freelancer Profile');
    expect(html).toContain('Email Management');
    expect(html).toContain('pending@studio.com');
    expect(html).toContain('Password Management');
    expect(html).toContain('Session Management');
    expect(html).toContain('does not claim to list remote devices');
    expect(html).toContain('Danger Zone');
    expect(html).toContain('Data-retention safeguard active');

    const deleteModalHtml = renderToStaticMarkup(
      createElement(ConfirmAccountDeleteModal, {
        userEmail: 'freelancer@studio.com',
        projectCount: 3,
        onConfirmDelete: async () => ({ ok: true }),
        onCancel: () => undefined,
      })
    );

    expect(deleteModalHtml).toContain('Permanent account deletion');
    expect(deleteModalHtml).toContain('3 saved projects');
    expect(deleteModalHtml).toContain('DELETE MY ACCOUNT');
    expect(deleteModalHtml).toContain('Current password (required to re-authenticate)');
  });

  it('preserves preferredPageOverride over sessionStorage activePage during post-OAuth workspace restoration', () => {
    const storage = createMemoryStorage();
    const userA = '11111111-1111-4111-8111-111111111111';
    const project = buildProjectForUser();

    // User had previously viewed "review" before redirecting to Google OAuth
    savePersistedWorkspaceNav(
      userA,
      { activePage: 'review', activeProjectId: project.id },
      storage
    );

    const restored = resolveRestoredWorkspaceSelection({
      userId: userA,
      loadedProjects: [project],
      currentActivePage: 'integrations',
      currentActiveProjectId: null,
      preferredPageOverride: 'integrations',
      storage,
    });

    expect(restored.activePage).toBe('integrations');
    expect(restored.activeProjectId).toBe(project.id);
  });

  it('renders SettingsView Gmail label saving/error/missing-label feedback and OriginalTextView truncation notice', () => {
    const settingsSavingHtml = renderToStaticMarkup(
      createElement(SettingsView, {
        gmailConfig: {
          ...INITIAL_GMAIL_CONFIG,
          status: 'connected',
          connectedEmail: 'freelancer@studio.com',
          selectedLabel: 'CustomLeads',
          availableLabels: ['ScopeWise', 'CustomLeads'],
        },
        projectCount: 2,
        isSavingGmailLabel: true,
        gmailLabelExists: false,
        gmailLabelError: null,
        onUpdateGmailLabel: () => undefined,
        onClearAllProjects: () => undefined,
        onGoToIntegrations: () => undefined,
      })
    );
    expect(settingsSavingHtml).toContain('Saving default Gmail label...');
    expect(settingsSavingHtml).toContain('disabled=""');

    const settingsMissingAndErrorHtml = renderToStaticMarkup(
      createElement(SettingsView, {
        gmailConfig: {
          ...INITIAL_GMAIL_CONFIG,
          status: 'connected',
          connectedEmail: 'freelancer@studio.com',
          selectedLabel: 'MissingLabel',
          availableLabels: ['ScopeWise', 'MissingLabel'],
        },
        projectCount: 2,
        isSavingGmailLabel: false,
        gmailLabelExists: false,
        gmailLabelError: null,
        onUpdateGmailLabel: () => undefined,
        onClearAllProjects: () => undefined,
        onGoToIntegrations: () => undefined,
      })
    );
    expect(settingsMissingAndErrorHtml).toContain('does not exist in Gmail yet');

    const settingsErrorHtml = renderToStaticMarkup(
      createElement(SettingsView, {
        gmailConfig: INITIAL_GMAIL_CONFIG,
        projectCount: 0,
        gmailLabelError: 'Unable to update Gmail label.',
        onUpdateGmailLabel: () => undefined,
        onClearAllProjects: () => undefined,
        onGoToIntegrations: () => undefined,
      })
    );
    expect(settingsErrorHtml).toContain('Unable to update Gmail label.');

    const truncatedHtml = renderToStaticMarkup(
      createElement(OriginalTextView, {
        text: 'We need an e-commerce website.',
        items: [],
        selectedItemId: null,
        onSelectItem: () => undefined,
        isTruncated: true,
      })
    );
    expect(truncatedHtml).toContain('exceeded 30,000 characters');
  });
});
