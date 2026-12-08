import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { analyse } from '../engine/analyse';
import { toReviewItems } from './briefBuilder';
import {
  archiveProject,
  createProject,
  deleteAllUserProjects,
  deleteProject,
  deserializeProjectRow,
  duplicateProject,
  fetchProjectById,
  fetchProjects,
  formatDatabaseError,
  generateProjectUuid,
  isMissingArchivedAtColumnError,
  isUuid,
  renameProjectTitle,
  restoreProject,
  serializeScopeProject,
  updateProject,
  type ProjectRow,
} from './projectRepository';
import {
  createImmutableVersion,
  MAX_PROJECT_TITLE_LENGTH,
  type ScopeProject,
} from './projects';
import { selectVagueInterpretation } from './vagueTermTranslator';
import { analyzeClientReply } from './versionDiff';

function buildSamplePhase2Project(id = generateProjectUuid()): ScopeProject {
  const initialText =
    'We want a modern website with a contact form and maybe a gallery. No login needed.';
  const items = toReviewItems(analyse(initialText), {
    sourceOrigin: 'initial_request',
    sourceVersionNumber: 1,
  });

  const modernItem = items.find((i) => i.category === 'Style' && i.title === 'Visual style');
  const vagueResolutions = modernItem
    ? selectVagueInterpretation({}, {
        item: modernItem,
        originalTerm: modernItem.evidence?.quote ?? 'modern',
        optionId: 'modern-minimalist',
      })
    : {};

  const createdAt = '2026-12-06T00:00:00.000Z';
  const v1 = createImmutableVersion({
    id: `ver-1-${id}`,
    versionNumber: 1,
    createdAt,
    sourceText: initialText,
    origin: 'initial_request',
    description: 'Initial client request',
    items,
    vagueResolutions,
  });

  const baseProject: ScopeProject = {
    id,
    title: 'Modern website request',
    source: 'manual',
    sourceMeta: { subject: 'Website inquiry' },
    rawInput: initialText,
    analysedText: initialText,
    createdAt,
    updatedAt: createdAt,
    reviewItems: items,
    checkedDeliverables: { [items[0]?.id ?? 'item-1']: true },
    customQuestions: { 'q-1': 'Which exact pages do you want?' },
    manualBriefText: 'Custom edited brief text',
    vagueResolutions,
    versions: [v1],
    pendingReplyProposal: null,
  };

  const replyAnalysis = analyzeClientReply(
    baseProject,
    'Actually we definitely want a gallery and need it by 20 January.'
  );
  if (!replyAnalysis.ok) {
    throw new Error(`Unexpected reply analysis failure: ${replyAnalysis.error}`);
  }
  return replyAnalysis.nextProject;
}

describe('projectRepository UUID & serialization', () => {
  it('generates valid RFC 4122 UUIDs and rejects legacy non-UUID IDs', () => {
    const uuid = generateProjectUuid();
    expect(isUuid(uuid)).toBe(true);
    expect(isUuid('proj-1700000000000-abc12')).toBe(false);
    expect(isUuid('')).toBe(false);
  });

  it('preserves all Phase 1, 1.1, and Phase 2 fields across serialize -> deserialize', () => {
    const project = buildSamplePhase2Project();
    const serialized = serializeScopeProject(project);

    const row: ProjectRow = {
      id: project.id,
      user_id: 'user-a-uuid',
      title: serialized.title,
      source: serialized.source,
      project_data: JSON.parse(JSON.stringify(serialized)),
      created_at: project.createdAt,
      updated_at: project.updatedAt,
    };

    const hydrated = deserializeProjectRow(row);

    expect(hydrated.id).toBe(project.id);
    expect(hydrated.title).toBe(project.title);
    expect(hydrated.source).toBe('manual');
    expect(hydrated.sourceMeta).toEqual({ subject: 'Website inquiry' });
    expect(hydrated.manualBriefText).toBe('Custom edited brief text');
    expect(hydrated.checkedDeliverables).toEqual(project.checkedDeliverables);
    expect(hydrated.customQuestions).toEqual(project.customQuestions);
    expect(Object.keys(hydrated.vagueResolutions ?? {}).length).toBeGreaterThan(0);
    expect(hydrated.versions).toHaveLength(2);
    expect(Object.isFrozen(hydrated.versions?.[0])).toBe(true);
    expect(hydrated.pendingReplyProposal).not.toBeNull();
    expect(hydrated.pendingReplyProposal?.targetVersionNumber).toBe(2);
  });

  it('safely hydrates legacy project rows missing Phase 2 fields', () => {
    const legacyRow: ProjectRow = {
      id: '11111111-1111-4111-8111-111111111111',
      user_id: 'user-a-uuid',
      title: 'Legacy Project',
      source: 'manual',
      project_data: {
        id: '11111111-1111-4111-8111-111111111111',
        title: 'Legacy Project',
        rawInput: 'Build a simple website.',
        analysedText: 'Build a simple website.',
        reviewItems: [],
      },
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-02T00:00:00.000Z',
    };

    const hydrated = deserializeProjectRow(legacyRow);
    expect(hydrated.id).toBe(legacyRow.id);
    expect(hydrated.title).toBe('Legacy Project');
    expect(hydrated.vagueResolutions).toEqual({});
    expect(hydrated.versions).toBeUndefined();
    expect(hydrated.pendingReplyProposal).toBeNull();
    expect(hydrated.checkedDeliverables).toEqual({});
    expect(hydrated.customQuestions).toEqual({});
  });

  it('prefers the authoritative projects.title column when project_data.title is older after rename', () => {
    const project = buildSamplePhase2Project();
    const serialized = serializeScopeProject(project);

    const row: ProjectRow = {
      id: project.id,
      user_id: 'user-a-uuid',
      title: 'Renamed Bakery Website',
      source: serialized.source,
      project_data: serialized,
      created_at: project.createdAt,
      updated_at: '2026-12-06T04:00:00.000Z',
    };

    const hydrated = deserializeProjectRow(row);
    expect(hydrated.title).toBe('Renamed Bakery Website');
    expect(hydrated.versions).toHaveLength(2);
    expect(hydrated.reviewItems).toHaveLength(project.reviewItems.length);
  });

  it('resolves valid row.title and valid project_data.title independently and never overwrites manually edited titles with derived titles', () => {
    const emailText =
      'Hi, we want to build an online clothing store with a shopping cart and checkout.';
    const items = toReviewItems(analyse(emailText));

    const makeRow = (overrides: {
      rowTitle?: string;
      dataTitle?: string;
      source?: 'manual' | 'gmail';
    }): ProjectRow => ({
      id: '33333333-3333-4333-8333-333333333333',
      user_id: 'user-a-uuid',
      title: overrides.rowTitle as string,
      source: overrides.source ?? 'gmail',
      project_data: {
        id: '33333333-3333-4333-8333-333333333333',
        title: overrides.dataTitle,
        source: overrides.source ?? 'gmail',
        sourceMeta:
          (overrides.source ?? 'gmail') === 'gmail'
            ? {
                sender: 'client@fashion.test',
                subject: '(No subject)',
                label: 'ScopeWise',
                messageId: 'msg_title_cases',
              }
            : undefined,
        rawInput: emailText,
        analysedText: emailText,
        reviewItems: items,
      },
      created_at: '2026-12-07T00:00:00.000Z',
      updated_at: '2026-12-07T00:00:00.000Z',
    });

    // 1. Valid row title + valid project_data title (row.title remains authoritative)
    const bothValid = deserializeProjectRow(
      makeRow({
        rowTitle: 'Renamed Storefront Scope',
        dataTitle: 'Initial Manually Edited Title',
      })
    );
    expect(bothValid.title).toBe('Renamed Storefront Scope');

    // 2. Placeholder row title + valid manually edited project_data title
    for (const placeholder of ['(No subject)', 'No subject)', 'undefined', 'null', '   ']) {
      const recoveredFromData = deserializeProjectRow(
        makeRow({
          rowTitle: placeholder,
          dataTitle: 'Custom Client Portal Title',
        })
      );
      expect(recoveredFromData.title).toBe('Custom Client Portal Title');
      expect(recoveredFromData.sourceMeta?.subject).toBe('(No subject)');
    }

    // 3. Valid row title + placeholder project_data title
    const validRowPlaceholderData = deserializeProjectRow(
      makeRow({
        rowTitle: 'Custom Fashion Storefront',
        dataTitle: '(No subject)',
      })
    );
    expect(validRowPlaceholderData.title).toBe('Custom Fashion Storefront');

    // 4. Both titles are placeholders -> derives smart project title while preserving sourceMeta.subject
    for (const badTitle of ['(No subject)', 'No subject)', 'No subject', 'undefined', 'null']) {
      const bothPlaceholders = deserializeProjectRow(
        makeRow({
          rowTitle: badTitle,
          dataTitle: badTitle,
        })
      );
      expect(bothPlaceholders.title).toBe('E-commerce Website Development');
      expect(bothPlaceholders.sourceMeta?.subject).toBe('(No subject)');
    }

    // 5. Missing row title + valid project_data title
    const missingRowTitle = deserializeProjectRow(
      makeRow({
        rowTitle: '',
        dataTitle: 'Bespoke Boutique Redesign',
      })
    );
    expect(missingRowTitle.title).toBe('Bespoke Boutique Redesign');

    // 6. Valid row title + missing project_data title
    const missingDataTitle = deserializeProjectRow(
      makeRow({
        rowTitle: 'Boutique Checkout Phase 1',
        dataTitle: undefined,
      })
    );
    expect(missingDataTitle.title).toBe('Boutique Checkout Phase 1');
  });

  it('preserves an existing manually edited project title across save and reload', async () => {
    const emailText =
      'Hi, we want to build an online clothing store with a shopping cart and checkout.';
    const items = toReviewItems(analyse(emailText));
    const projectId = generateProjectUuid();

    const editedProject: ScopeProject = {
      id: projectId,
      title: 'My Custom Studio Project Title',
      source: 'gmail',
      sourceMeta: {
        sender: 'client@fashion.test',
        subject: '(No subject)',
        label: 'ScopeWise',
        messageId: 'msg_manual_save_reload',
      },
      rawInput: emailText,
      analysedText: emailText,
      createdAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
      reviewItems: items,
      checkedDeliverables: {},
      customQuestions: {},
      manualBriefText: null,
    };

    let savedRow: ProjectRow | null = null;
    const mockClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockImplementation(() => ({
        insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          savedRow = {
            id: String(payload.id),
            user_id: String(payload.user_id),
            title: String(payload.title),
            source: String(payload.source),
            project_data: payload.project_data,
            archived_at: null,
            created_at: '2026-12-07T00:00:00.000Z',
            updated_at: String(payload.updated_at),
          };
          return {
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: savedRow, error: null }),
            }),
          };
        }),
        update: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          savedRow = {
            ...(savedRow as ProjectRow),
            title: String(payload.title),
            project_data: payload.project_data,
            updated_at: String(payload.updated_at),
          };
          return {
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({
                  single: vi.fn().mockResolvedValue({ data: savedRow, error: null }),
                }),
              }),
            }),
          };
        }),
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockImplementation(async () => ({
              data: savedRow ? [savedRow] : [],
              error: null,
            })),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    const created = await createProject(editedProject, 'user-a', mockClient);
    expect(created.title).toBe('My Custom Studio Project Title');

    const updated = await updateProject(
      { ...created, title: 'Manually Edited After Analysis' },
      'user-a',
      mockClient
    );
    expect(updated.title).toBe('Manually Edited After Analysis');

    const reloaded = await fetchProjects('user-a', mockClient);
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0].title).toBe('Manually Edited After Analysis');
    expect(reloaded[0].sourceMeta?.subject).toBe('(No subject)');
  });
});

describe('projectRepository CRUD & ownership isolation', () => {
  it('filters fetchProjects by user_id and excludes rows belonging to another user', async () => {
    const ownProject = buildSamplePhase2Project();
    const otherProject = buildSamplePhase2Project();

    const rows: ProjectRow[] = [
      {
        id: ownProject.id,
        user_id: 'user-a',
        title: ownProject.title,
        source: ownProject.source,
        project_data: serializeScopeProject(ownProject),
        created_at: ownProject.createdAt,
        updated_at: ownProject.updatedAt,
      },
      {
        id: otherProject.id,
        user_id: 'user-b',
        title: otherProject.title,
        source: otherProject.source,
        project_data: serializeScopeProject(otherProject),
        created_at: otherProject.createdAt,
        updated_at: otherProject.updatedAt,
      },
    ];

    const eqSpy = vi.fn().mockReturnValue({
      order: vi.fn().mockResolvedValue({ data: rows, error: null }),
    });
    const mockClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({ eq: eqSpy }),
      }),
    } as unknown as SupabaseClient;

    const result = await fetchProjects('user-a', mockClient);
    expect(eqSpy).toHaveBeenCalledWith('user_id', 'user-a');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(ownProject.id);
  });

  it('fetchProjectById returns null if returned row belongs to a different user', async () => {
    const project = buildSamplePhase2Project();
    const row: ProjectRow = {
      id: project.id,
      user_id: 'user-b',
      title: project.title,
      source: project.source,
      project_data: serializeScopeProject(project),
      created_at: project.createdAt,
      updated_at: project.updatedAt,
    };

    const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
    const mockClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const found = await fetchProjectById(project.id, 'user-a', mockClient);
    expect(found).toBeNull();
  });

  it('createProject assigns a UUID and scopes row to user_id', async () => {
    const project = buildSamplePhase2Project('legacy-non-uuid');
    const capturedPayloads: Record<string, unknown>[] = [];

    const single = vi.fn().mockImplementation(async () => ({
      data: capturedPayloads[0],
      error: null,
    }));
    const insert = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
      capturedPayloads.push(payload);
      return {
        select: vi.fn().mockReturnValue({ single }),
      };
    });

    const mockClient = {
      from: vi.fn().mockReturnValue({ insert }),
    } as unknown as SupabaseClient;

    const created = await createProject(project, 'user-a', mockClient);
    expect(capturedPayloads).toHaveLength(1);
    const insertedPayload = capturedPayloads[0];
    expect(insertedPayload.user_id).toBe('user-a');
    expect(isUuid(String(insertedPayload.id))).toBe(true);
    expect(isUuid(created.id)).toBe(true);
  });

  it('updateProject scopes to project id and user_id and never updates user_id', async () => {
    const project = buildSamplePhase2Project();
    let updatedPayload: Record<string, unknown> | null = null;
    const eqCalls: [string, unknown][] = [];

    const single = vi.fn().mockImplementation(async () => ({
      data: {
        id: project.id,
        user_id: 'user-a',
        title: project.title,
        source: project.source,
        project_data: updatedPayload?.project_data,
        created_at: project.createdAt,
        updated_at: updatedPayload?.updated_at as string,
      },
      error: null,
    }));

    const eqSecond = vi.fn().mockImplementation((col: string, val: unknown) => {
      eqCalls.push([col, val]);
      return { select: vi.fn().mockReturnValue({ single }) };
    });
    const eqFirst = vi.fn().mockImplementation((col: string, val: unknown) => {
      eqCalls.push([col, val]);
      return { eq: eqSecond };
    });
    const update = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
      updatedPayload = payload;
      return { eq: eqFirst };
    });

    const mockClient = {
      from: vi.fn().mockReturnValue({ update }),
    } as unknown as SupabaseClient;

    await updateProject(project, 'user-a', mockClient);
    expect(updatedPayload).not.toHaveProperty('user_id');
    expect(eqCalls).toEqual([
      ['id', project.id],
      ['user_id', 'user-a'],
    ]);
  });

  it('deleteProject and deleteAllUserProjects enforce user_id scoping and reject blank user IDs', async () => {
    const eqCalls: [string, unknown][] = [];
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { id: 'proj-1', user_id: 'user-a' },
      error: null,
    });
    const eqSecond = vi.fn().mockImplementation((col: string, val: unknown) => {
      eqCalls.push([col, val]);
      return { select: vi.fn().mockReturnValue({ maybeSingle }) };
    });
    const eqFirst = vi.fn().mockImplementation((col: string, val: unknown) => {
      eqCalls.push([col, val]);
      return { eq: eqSecond };
    });

    const mockClient = {
      from: vi.fn().mockReturnValue({
        delete: vi.fn().mockReturnValue({ eq: eqFirst }),
      }),
    } as unknown as SupabaseClient;

    await deleteProject('proj-1', 'user-a', mockClient);
    expect(eqCalls).toEqual([
      ['id', 'proj-1'],
      ['user_id', 'user-a'],
    ]);

    // Rejects deleting a project owned by another user (0 rows returned)
    const notOwnerDeleteClient = {
      from: vi.fn().mockReturnValue({
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      deleteProject('proj-other', 'user-a', notOwnerDeleteClient)
    ).rejects.toThrow(/do not have permission/i);

    const deleteAllEq = vi.fn().mockResolvedValue({ error: null });
    const mockClientAll = {
      from: vi.fn().mockReturnValue({
        delete: vi.fn().mockReturnValue({ eq: deleteAllEq }),
      }),
    } as unknown as SupabaseClient;

    await deleteAllUserProjects('user-a', mockClientAll);
    expect(deleteAllEq).toHaveBeenCalledWith('user_id', 'user-a');

    await expect(fetchProjects('', mockClient)).rejects.toThrow(
      /Authentication required/i
    );
  });

  it('throws friendly errors on database failures', async () => {
    const mockClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({
              data: null,
              error: { code: '42501', message: 'new row violates row-level security policy' },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(fetchProjects('user-a', mockClient)).rejects.toThrow(
      /Permission denied by Row Level Security/i
    );
    expect(
      formatDatabaseError({
        code: '42501',
        message: 'permission denied for table projects',
        hint: 'Grant the required privileges to the current role with: GRANT SELECT ON public.projects TO authenticated;',
      })
    ).toMatch(/Database privilege error \(42501\).*202612060002_grant_authenticated_table_privileges\.sql/i);
    expect(formatDatabaseError({ code: 'PGRST301', message: 'JWT expired' })).toMatch(
      /session expired/i
    );
    expect(
      formatDatabaseError({ code: '42P01', message: 'relation "public.projects" does not exist' })
    ).toMatch(/SQL migration/i);
    expect(
      formatDatabaseError({
        code: 'PGRST205',
        message: "Could not find the table 'public.projects' in the schema cache",
      })
    ).toMatch(/SQL migration/i);
    expect(
      formatDatabaseError({
        code: 'PGRST125',
        message: 'Invalid path specified in request URL',
      })
    ).toMatch(/without \/rest\/v1/i);
  });

  it('rejects queries when active Supabase session is missing or belongs to another user', async () => {
    const noSessionClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      },
      from: vi.fn(),
    } as unknown as SupabaseClient;

    await expect(fetchProjects('user-a', noSessionClient)).rejects.toThrow(
      /session is not active/i
    );
    expect(noSessionClient.from).not.toHaveBeenCalled();

    const mismatchedUserClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: {
            session: {
              access_token: 'jwt-token',
              user: { id: 'user-b' },
            },
          },
          error: null,
        }),
      },
      from: vi.fn(),
    } as unknown as SupabaseClient;

    await expect(fetchProjects('user-a', mismatchedUserClient)).rejects.toThrow(
      /Authenticated user mismatch/i
    );
    expect(mismatchedUserClient.from).not.toHaveBeenCalled();
  });

  it('renameProjectTitle updates only title and updated_at while preserving project_data, analysis, and version history', async () => {
    const project = buildSamplePhase2Project();
    const originalProjectData = serializeScopeProject(project);
    const updatePayloads: Record<string, unknown>[] = [];
    const updateEqCalls: [string, unknown][] = [];

    const mockRow: ProjectRow = {
      id: project.id,
      user_id: 'user-a',
      title: project.title,
      source: project.source,
      project_data: originalProjectData,
      created_at: project.createdAt,
      updated_at: project.updatedAt,
    };

    const selectAfterUpdateMaybeSingle = vi.fn().mockImplementation(async () => ({
      data: {
        ...mockRow,
        title: String(updatePayloads[0]?.title),
        updated_at: String(updatePayloads[0]?.updated_at),
      },
      error: null,
    }));

    const ownershipMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: project.id, user_id: 'user-a' },
      error: null,
    });

    const mockClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: ownershipMaybeSingle,
            }),
          }),
        }),
        update: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          updatePayloads.push(payload);
          return {
            eq: vi.fn().mockImplementation((col: string, val: unknown) => {
              updateEqCalls.push([col, val]);
              return {
                eq: vi.fn().mockImplementation((col2: string, val2: unknown) => {
                  updateEqCalls.push([col2, val2]);
                  return {
                    select: vi.fn().mockReturnValue({
                      maybeSingle: selectAfterUpdateMaybeSingle,
                    }),
                  };
                }),
              };
            }),
          };
        }),
      }),
    } as unknown as SupabaseClient;

    const renamed = await renameProjectTitle(
      project.id,
      '   Acme Dental Website   ',
      'user-a',
      mockClient
    );

    expect(updatePayloads).toHaveLength(1);
    expect(Object.keys(updatePayloads[0]).sort()).toEqual(['title', 'updated_at']);
    expect(updatePayloads[0].title).toBe('Acme Dental Website');
    expect(updatePayloads[0]).not.toHaveProperty('project_data');
    expect(updatePayloads[0]).not.toHaveProperty('source');
    expect(updatePayloads[0]).not.toHaveProperty('user_id');
    expect(updateEqCalls).toEqual([
      ['id', project.id],
      ['user_id', 'user-a'],
    ]);

    expect(renamed.title).toBe('Acme Dental Website');
    expect(renamed.reviewItems).toEqual(project.reviewItems);
    expect(renamed.versions).toHaveLength(2);
    expect(renamed.vagueResolutions).toEqual(project.vagueResolutions);
    expect(renamed.manualBriefText).toBe(project.manualBriefText);
    expect(renamed.pendingReplyProposal).toEqual(project.pendingReplyProposal);
  });

  it('renameProjectTitle rejects empty, whitespace-only, and oversized titles before calling Supabase', async () => {
    const mockClient = {
      auth: { getSession: vi.fn() },
      from: vi.fn(),
    } as unknown as SupabaseClient;

    await expect(
      renameProjectTitle('proj-1', '   ', 'user-a', mockClient)
    ).rejects.toThrow(/cannot be empty/i);

    await expect(
      renameProjectTitle(
        'proj-1',
        'X'.repeat(MAX_PROJECT_TITLE_LENGTH + 1),
        'user-a',
        mockClient
      )
    ).rejects.toThrow(/characters or fewer/i);

    expect(mockClient.from).not.toHaveBeenCalled();
  });

  it('renameProjectTitle blocks User A from renaming User B project and surfaces DB errors', async () => {
    const project = buildSamplePhase2Project();

    // Case 1: Ownership check returns null for User B's project
    const notOwnerClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        }),
        update: vi.fn(),
      }),
    } as unknown as SupabaseClient;

    await expect(
      renameProjectTitle(project.id, 'Hijacked Name', 'user-a', notOwnerClient)
    ).rejects.toThrow(/do not have permission/i);

    // Case 2: Update query returns a database error
    const failingUpdateClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: project.id, user_id: 'user-a' },
                error: null,
              }),
            }),
          }),
        }),
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: null,
                  error: {
                    code: '42501',
                    message: 'new row violates row-level security policy',
                  },
                }),
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      renameProjectTitle(project.id, 'New Name', 'user-a', failingUpdateClient)
    ).rejects.toThrow(/Permission denied by Row Level Security/i);
    expect(
      formatDatabaseError({
        code: '42703',
        message: 'column projects.archived_at does not exist',
      })
    ).toMatch(/202612060003_add_projects_archived_at\.sql/i);
  });

  it('duplicateProject creates an independent DB record scoped to authenticated user and blocks duplicating another user project', async () => {
    const source = buildSamplePhase2Project();
    const sourceRow: ProjectRow = {
      id: source.id,
      user_id: 'user-a',
      title: source.title,
      source: source.source,
      project_data: serializeScopeProject(source),
      archived_at: null,
      created_at: source.createdAt,
      updated_at: source.updatedAt,
    };

    const insertedPayloads: Record<string, unknown>[] = [];
    const mockClientA = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: sourceRow, error: null }),
            }),
          }),
        }),
        insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          insertedPayloads.push(payload);
          return {
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: payload, error: null }),
            }),
          };
        }),
      }),
    } as unknown as SupabaseClient;

    const duplicated = await duplicateProject(
      source.id,
      'user-a',
      { existingTitles: [source.title] },
      mockClientA
    );

    expect(insertedPayloads).toHaveLength(1);
    expect(duplicated.id).not.toBe(source.id);
    expect(isUuid(duplicated.id)).toBe(true);
    expect(duplicated.title).toBe(`${source.title} (Copy)`);
    expect(duplicated.archivedAt).toBeNull();
    expect(duplicated.versions).toHaveLength(2);
    expect(duplicated.versions?.[0].id).not.toBe(source.versions?.[0].id);
    expect(duplicated.reviewItems[0].id).not.toBe(source.reviewItems[0].id);

    // User B cannot duplicate User A's project
    const mockClientB = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-b', user: { id: 'user-b' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        }),
        insert: vi.fn(),
      }),
    } as unknown as SupabaseClient;

    await expect(
      duplicateProject(source.id, 'user-b', undefined, mockClientB)
    ).rejects.toThrow(/do not have permission/i);
  });

  it('archiveProject and restoreProject update only archived_at and updated_at while preserving project_data and enforcing ownership', async () => {
    const project = buildSamplePhase2Project();
    const row: ProjectRow = {
      id: project.id,
      user_id: 'user-a',
      title: project.title,
      source: project.source,
      project_data: serializeScopeProject(project),
      archived_at: null,
      created_at: project.createdAt,
      updated_at: project.updatedAt,
    };

    const capturedUpdates: Record<string, unknown>[] = [];
    const mockClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: row.id, user_id: 'user-a', archived_at: row.archived_at },
                error: null,
              }),
            }),
          }),
        }),
        update: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          capturedUpdates.push(payload);
          const nextRow: ProjectRow = {
            ...row,
            archived_at: (payload.archived_at as string | null) ?? null,
            updated_at: String(payload.updated_at),
          };
          return {
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({ data: nextRow, error: null }),
                }),
              }),
            }),
          };
        }),
      }),
    } as unknown as SupabaseClient;

    const archived = await archiveProject(project.id, 'user-a', mockClient);
    expect(typeof archived.archivedAt).toBe('string');
    expect(Object.keys(capturedUpdates[0]).sort()).toEqual(['archived_at', 'updated_at']);
    expect(archived.versions).toHaveLength(2);
    expect(archived.reviewItems).toEqual(project.reviewItems);

    const restored = await restoreProject(project.id, 'user-a', mockClient);
    expect(restored.archivedAt).toBeNull();
    expect(capturedUpdates[1].archived_at).toBeNull();
    expect(restored.id).toBe(project.id);
    expect(restored.versions).toHaveLength(2);

    // User B cannot archive or restore User A's project
    const notOwnerClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-b', user: { id: 'user-b' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        }),
        update: vi.fn(),
      }),
    } as unknown as SupabaseClient;

    await expect(
      archiveProject(project.id, 'user-b', notOwnerClient)
    ).rejects.toThrow(/do not have permission/i);
    await expect(
      restoreProject(project.id, 'user-b', notOwnerClient)
    ).rejects.toThrow(/do not have permission/i);
  });
});

describe('projectRepository legacy schema compatibility (missing projects.archived_at)', () => {
  const missingColumnError = {
    code: '42703',
    message: 'column projects.archived_at does not exist',
  };

  it('detects Postgres 42703 and PostgREST PGRST204 missing archived_at errors without matching unrelated errors', () => {
    expect(isMissingArchivedAtColumnError(missingColumnError)).toBe(true);
    expect(
      isMissingArchivedAtColumnError({
        code: 'PGRST204',
        message: "Could not find the 'archived_at' column of 'projects' in the schema cache",
      })
    ).toBe(true);
    expect(
      isMissingArchivedAtColumnError({
        code: '42703',
        message: 'column projects.other_column does not exist',
      })
    ).toBe(false);
    expect(
      isMissingArchivedAtColumnError({
        code: '42501',
        message: 'permission denied for table projects',
      })
    ).toBe(false);
  });

  it('falls back to legacy columns on fetchProjects, createProject, updateProject, renameProjectTitle, and duplicateProject without logging errors', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const baseProject = buildSamplePhase2Project();
      const archivedProject: ScopeProject = {
        ...buildSamplePhase2Project(),
        title: 'Legacy Archived Website',
        archivedAt: '2026-12-05T12:00:00.000Z',
      };

      const legacyRows: ProjectRow[] = [
        {
          id: baseProject.id,
          user_id: 'user-a',
          title: baseProject.title,
          source: baseProject.source,
          project_data: serializeScopeProject(baseProject),
          created_at: baseProject.createdAt,
          updated_at: baseProject.updatedAt,
        },
        {
          id: archivedProject.id,
          user_id: 'user-a',
          title: archivedProject.title,
          source: archivedProject.source,
          project_data: serializeScopeProject(archivedProject),
          created_at: archivedProject.createdAt,
          updated_at: archivedProject.updatedAt,
        },
      ];

      const insertedPayloads: Record<string, unknown>[] = [];

      const mockLegacyClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({
            data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
            error: null,
          }),
        },
        from: vi.fn().mockImplementation(() => ({
          select: vi.fn().mockImplementation((columns: string) => {
            const hasArchivedAt = columns.includes('archived_at');
            return {
              eq: vi.fn().mockImplementation(() => ({
                order: vi.fn().mockResolvedValue(
                  hasArchivedAt
                    ? { data: null, error: missingColumnError }
                    : { data: legacyRows, error: null }
                ),
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue(
                    hasArchivedAt
                      ? { data: null, error: missingColumnError }
                      : { data: legacyRows[0], error: null }
                  ),
                }),
                maybeSingle: vi.fn().mockResolvedValue({ data: legacyRows[0], error: null }),
              })),
            };
          }),
          insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
            insertedPayloads.push(payload);
            const hasArchivedAtField = 'archived_at' in payload;
            return {
              select: vi.fn().mockImplementation((columns: string) => ({
                single: vi.fn().mockResolvedValue(
                  hasArchivedAtField || columns.includes('archived_at')
                    ? { data: null, error: missingColumnError }
                    : { data: payload, error: null }
                ),
              })),
            };
          }),
          update: vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockImplementation((columns: string) => {
                  const hasArchivedAt = columns.includes('archived_at');
                  const nextRow: ProjectRow = {
                    ...legacyRows[0],
                    title: typeof payload.title === 'string' ? payload.title : legacyRows[0].title,
                    project_data: payload.project_data ?? legacyRows[0].project_data,
                    updated_at: String(payload.updated_at ?? legacyRows[0].updated_at),
                  };
                  return {
                    single: vi.fn().mockResolvedValue(
                      hasArchivedAt
                        ? { data: null, error: missingColumnError }
                        : { data: nextRow, error: null }
                    ),
                    maybeSingle: vi.fn().mockResolvedValue(
                      hasArchivedAt
                        ? { data: null, error: missingColumnError }
                        : { data: nextRow, error: null }
                    ),
                  };
                }),
              }),
            }),
          })),
        })),
      } as unknown as SupabaseClient;

      const loaded = await fetchProjects('user-a', mockLegacyClient);
      expect(loaded).toHaveLength(2);
      expect(loaded[0].archivedAt).toBeNull();
      expect(loaded[1].archivedAt).toBe('2026-12-05T12:00:00.000Z');

      const singleLoaded = await fetchProjectById(baseProject.id, 'user-a', mockLegacyClient);
      expect(singleLoaded?.id).toBe(baseProject.id);

      const created = await createProject(baseProject, 'user-a', mockLegacyClient);
      expect(created.id).toBe(baseProject.id);
      expect(insertedPayloads[0]).toHaveProperty('archived_at');
      expect(insertedPayloads[1]).not.toHaveProperty('archived_at');

      const updated = await updateProject(
        { ...baseProject, manualBriefText: 'Updated brief' },
        'user-a',
        mockLegacyClient
      );
      expect(updated.manualBriefText).toBe('Updated brief');

      const renamed = await renameProjectTitle(
        baseProject.id,
        'Legacy Renamed Project',
        'user-a',
        mockLegacyClient
      );
      expect(renamed.title).toBe('Legacy Renamed Project');

      const duplicated = await duplicateProject(
        baseProject.id,
        'user-a',
        { existingTitles: [baseProject.title] },
        mockLegacyClient
      );
      expect(duplicated.id).not.toBe(baseProject.id);
      expect(duplicated.archivedAt).toBeNull();
      expect(duplicated.title).toBe(`${baseProject.title} (Copy)`);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it('archiveProject and restoreProject persist archivedAt inside project_data when archived_at column is absent', async () => {
    const project = buildSamplePhase2Project();
    let storedRow: ProjectRow = {
      id: project.id,
      user_id: 'user-a',
      title: project.title,
      source: project.source,
      project_data: serializeScopeProject(project),
      created_at: project.createdAt,
      updated_at: project.updatedAt,
    };

    const mockLegacyClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockImplementation((columns: string) => ({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue(
                columns.includes('archived_at')
                  ? { data: null, error: missingColumnError }
                  : { data: storedRow, error: null }
              ),
            }),
          }),
        })),
        update: vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              select: vi.fn().mockImplementation((columns: string) => ({
                maybeSingle: vi.fn().mockImplementation(async () => {
                  if ('archived_at' in payload || columns.includes('archived_at')) {
                    return { data: null, error: missingColumnError };
                  }
                  storedRow = {
                    ...storedRow,
                    project_data: payload.project_data ?? storedRow.project_data,
                    updated_at: String(payload.updated_at ?? storedRow.updated_at),
                  };
                  return { data: storedRow, error: null };
                }),
              })),
            }),
          }),
        })),
      })),
    } as unknown as SupabaseClient;

    const archived = await archiveProject(project.id, 'user-a', mockLegacyClient);
    expect(typeof archived.archivedAt).toBe('string');
    expect(archived.versions).toHaveLength(2);
    expect(archived.reviewItems).toEqual(project.reviewItems);

    const restored = await restoreProject(project.id, 'user-a', mockLegacyClient);
    expect(restored.archivedAt).toBeNull();
    expect(restored.id).toBe(project.id);
    expect(restored.versions).toHaveLength(2);
  });
});

describe('projectRepository deleteProject reliability, timeout, and error handling', () => {
  it('succeeds when Supabase confirms deletion with matching id and user_id and forwards AbortSignal', async () => {
    let receivedSignal: AbortSignal | undefined;
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { id: 'proj-123', user_id: 'user-a' },
      error: null,
    });
    const abortSignalSpy = vi.fn().mockImplementation((signal: AbortSignal) => {
      receivedSignal = signal;
      return { maybeSingle };
    });

    const mockClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                abortSignal: abortSignalSpy,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      deleteProject('proj-123', 'user-a', mockClient, { timeoutMs: 2000 })
    ).resolves.toBeUndefined();
    expect(abortSignalSpy).toHaveBeenCalledTimes(1);
    expect(receivedSignal?.aborted).toBe(false);
  });

  it('rejects with a clear error when database, RLS, auth session, or network failures occur', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // Case 1: RLS / permission error
      const rlsClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({
            data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
            error: null,
          }),
        },
        from: vi.fn().mockReturnValue({
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: null,
                    error: {
                      code: '42501',
                      message: 'new row violates row-level security policy',
                    },
                  }),
                }),
              }),
            }),
          }),
        }),
      } as unknown as SupabaseClient;

      await expect(deleteProject('proj-123', 'user-a', rlsClient)).rejects.toThrow(
        /Permission denied by Row Level Security/i
      );

      // Case 2: Network failure
      const networkClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({
            data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
            error: null,
          }),
        },
        from: vi.fn().mockReturnValue({
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: null,
                    error: { message: 'TypeError: Failed to fetch' },
                  }),
                }),
              }),
            }),
          }),
        }),
      } as unknown as SupabaseClient;

      await expect(deleteProject('proj-123', 'user-a', networkClient)).rejects.toThrow(
        /Network error while reaching Supabase/i
      );

      // Case 3: Expired / missing session
      const missingSessionClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        },
        from: vi.fn(),
      } as unknown as SupabaseClient;

      await expect(
        deleteProject('proj-123', 'user-a', missingSessionClient)
      ).rejects.toThrow(/session is not active/i);
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it('never reports success when database returns null or a mismatched user_id', async () => {
    const mismatchedClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: 'proj-123', user_id: 'user-b' },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      deleteProject('proj-123', 'user-a', mismatchedClient)
    ).rejects.toThrow(/not found or you do not have permission/i);
  });

  it('rejects cleanly on network timeout, aborts the request signal, and never hangs indefinitely', async () => {
    let observedSignal: AbortSignal | undefined;
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

    try {
      const hangingDeleteClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({
            data: { session: { access_token: 'jwt-a', user: { id: 'user-a' } } },
            error: null,
          }),
        },
        from: vi.fn().mockReturnValue({
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({
                  abortSignal: vi.fn().mockImplementation((signal: AbortSignal) => {
                    observedSignal = signal;
                    return {
                      // Never resolves unless aborted
                      maybeSingle: () => new Promise(() => {}),
                    };
                  }),
                }),
              }),
            }),
          }),
        }),
      } as unknown as SupabaseClient;

      await expect(
        deleteProject('proj-123', 'user-a', hangingDeleteClient, { timeoutMs: 25 })
      ).rejects.toThrow(/timed out/i);

      expect(observedSignal?.aborted).toBe(true);
      expect(clearTimeoutSpy).toHaveBeenCalled();

      // Also protects against a hanging auth.getSession() call
      const hangingAuthClient = {
        auth: {
          getSession: () => new Promise(() => {}),
        },
        from: vi.fn(),
      } as unknown as SupabaseClient;

      await expect(
        deleteProject('proj-123', 'user-a', hangingAuthClient, { timeoutMs: 25 })
      ).rejects.toThrow(/timed out/i);
      expect(hangingAuthClient.from).not.toHaveBeenCalled();
    } finally {
      clearTimeoutSpy.mockRestore();
    }
  });
});


