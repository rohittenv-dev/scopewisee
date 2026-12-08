import { describe, expect, it } from 'vitest';
import { analyse } from '../engine/analyse';
import { SAMPLE_REQUEST, toReviewItems } from './briefBuilder';
import {
  cancelDeleteConfirmation,
  cloneScopeProjectForDuplicate,
  confirmDeleteExecution,
  createImmutableVersion,
  DEFAULT_EMAIL_PROJECT_TITLE,
  DEFAULT_PROJECT_TITLE,
  deriveDuplicateProjectTitle,
  deriveProjectTitle,
  deriveSmartEmailProjectTitle,
  filterProjects,
  INITIAL_DELETE_CONFIRMATION_STATE,
  isMeaningfulEmailSubject,
  isPlaceholderProjectTitle,
  MAX_PROJECT_TITLE_LENGTH,
  prepareDeleteConfirmation,
  requestDeleteConfirmation,
  validateProjectTitle,
  type ScopeProject,
} from './projects';
import { selectVagueInterpretation } from './vagueTermTranslator';
import { analyzeClientReply, applyApprovedReplyProposal } from './versionDiff';

describe('deriveProjectTitle automatic project name generation', () => {
  it('generates a clean meaningful title from a typical request', () => {
    const text = SAMPLE_REQUEST;
    const items = toReviewItems(analyse(text));
    const title = deriveProjectTitle(text, items);

    expect(title).toBe('Build a modern website');
    expect(title.length).toBeLessThanOrEqual(MAX_PROJECT_TITLE_LENGTH);
  });

  it('skips greeting-only lines and extracts a meaningful request title', () => {
    const text =
      'Hi team,\n\nWe need a custom website for our dental clinic with appointment booking and contact form.';
    const items = toReviewItems(analyse(text));
    const title = deriveProjectTitle(text, items);

    expect(title).not.toMatch(/^hi team/i);
    expect(title.length).toBeGreaterThan(10);
    expect(title.length).toBeLessThanOrEqual(MAX_PROJECT_TITLE_LENGTH);
  });

  it('strips inline greeting prefixes to keep only the actual project subject', () => {
    const text = 'Hello Sarah, could you build a booking portal for our studio?';
    const items = toReviewItems(analyse(text));
    const title = deriveProjectTitle(text, items);

    expect(title).toBe('Could you build a booking portal for our studio');
  });

  it('uses and normalizes email subject when provided, stripping Re:/Fwd: prefixes', () => {
    const text = 'We need a website.';
    const items = toReviewItems(analyse(text));
    const title = deriveProjectTitle(text, items, '  Re:   Acme Bakery Redesign Proposal  ');

    expect(title).toBe('Acme Bakery Redesign Proposal');
  });

  it('caps excessively long requests cleanly at word boundaries', () => {
    const longText =
      'Build a comprehensive multi-vendor e-commerce web application with customer accounts, recurring subscriptions, inventory sync, and custom analytics dashboards.';
    const items = toReviewItems(analyse(longText));
    const title = deriveProjectTitle(longText, items);

    expect(title.endsWith('...')).toBe(true);
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title.length).toBeLessThanOrEqual(MAX_PROJECT_TITLE_LENGTH);
  });

  it('falls back to a sensible default title for empty, whitespace, symbol, or greeting-only inputs', () => {
    expect(deriveProjectTitle('', [])).toBe(DEFAULT_PROJECT_TITLE);
    expect(deriveProjectTitle('   \n   \t  ', [])).toBe(DEFAULT_PROJECT_TITLE);
    expect(deriveProjectTitle('--- ??? !!!', [])).toBe(DEFAULT_PROJECT_TITLE);
    expect(deriveProjectTitle('Hi team!', [])).toBe(DEFAULT_PROJECT_TITLE);
  });
});

describe('Smart Project Naming from Email Content', () => {
  it('uses meaningful email subjects and preserves balanced parenthetical suffixes', () => {
    const body = 'Hi, we need an online store for our bakery.';
    const items = toReviewItems(analyse(body));

    expect(isMeaningfulEmailSubject('Acme Bakery Redesign Proposal')).toBe(true);
    expect(deriveProjectTitle(body, items, 'Acme Bakery Redesign Proposal', { source: 'gmail' })).toBe(
      'Acme Bakery Redesign Proposal'
    );
    expect(
      deriveProjectTitle(body, items, 'Fwd: Website Redesign (Phase 1)', { source: 'gmail' })
    ).toBe('Website Redesign (Phase 1)');
  });

  it('falls back to content-based naming for missing, empty, whitespace-only, or placeholder subjects and never emits malformed titles', () => {
    const body = 'Hi, we need a website developed for our business with a contact form.';
    const items = toReviewItems(analyse(body));

    const nonMeaningfulSubjects: Array<string | undefined> = [
      undefined,
      '',
      '   \t\n  ',
      '(No subject)',
      'No subject',
      'No subject)',
      '[No subject]',
      'Re: (No subject)',
      'Fwd: (No subject)',
      'undefined',
      'null',
      'N/A',
      'Untitled',
    ];

    for (const subj of nonMeaningfulSubjects) {
      expect(isMeaningfulEmailSubject(subj)).toBe(false);
      const derived = deriveProjectTitle(body, items, subj, { source: 'gmail' });
      expect(derived).toBe('Responsive Business Website');
      expect(derived).not.toMatch(/no subject/i);
      expect(derived).not.toMatch(/undefined/i);
    }
  });

  it('generates concise, grounded project names for different email body types without inventing negated scope', () => {
    const cases: Array<{ body: string; expected: string }> = [
      {
        body: 'Hello, we need a website development project for our accounting company with Home, About, and Contact pages.',
        expected: 'Responsive Business Website',
      },
      {
        body: 'Hi team, we are looking for someone to build a mobile application for iOS and Android.',
        expected: 'Mobile Application Development',
      },
      {
        body: 'Hello, we want to launch an e-commerce store to sell products online with a shopping cart.',
        expected: 'E-commerce Website Development',
      },
      {
        body: 'Hi! I am a designer and need a portfolio website to showcase my work.',
        expected: 'Personal Portfolio Website',
      },
      {
        body: 'We need a 5-page website with a contact form. No online payments.',
        expected: 'Responsive Business Website',
      },
      {
        body: 'Looking to redesign our existing company website for a cleaner layout.',
        expected: 'Business Website Redesign',
      },
      {
        body: 'We need a client portal for customers to upload documents and track milestones.',
        expected: 'Client Portal Web Application',
      },
      {
        body: 'We need a landing page for our upcoming product launch next month.',
        expected: 'Product Launch Landing Page',
      },
      {
        body: 'Hi, we need automated monthly invoice generation for our internal accounting workflow.',
        expected: 'Automated Monthly Invoice Generation',
      },
    ];

    for (const testCase of cases) {
      const items = toReviewItems(analyse(testCase.body));
      const title = deriveProjectTitle(testCase.body, items, '(No subject)', {
        source: 'gmail',
      });
      expect(title).toBe(testCase.expected);
      const wordCount = title.trim().split(/\s+/).length;
      expect(wordCount).toBeGreaterThanOrEqual(3);
      expect(wordCount).toBeLessThanOrEqual(7);
    }
  });

  it('returns "Untitled Client Project" when email content is insufficient', () => {
    const insufficientBodies = [
      '',
      '   \n\t  ',
      'Hi team,\n\nThanks!',
      'Hello,\nPlease call me back when free.\nBest regards,\nAlex',
      '--- ??? ---',
      'See attached.',
    ];

    for (const body of insufficientBodies) {
      const items = toReviewItems(analyse(body));
      expect(deriveSmartEmailProjectTitle(body, items)).toBe(DEFAULT_EMAIL_PROJECT_TITLE);
      expect(
        deriveProjectTitle(body, items, '(No subject)', { source: 'gmail' })
      ).toBe(DEFAULT_EMAIL_PROJECT_TITLE);
    }
  });

  it('handles clothing e-commerce emails, forwarded Gmail headers, inline negations, and invisible characters cleanly', () => {
    const forwardedBody = [
      '---------- Forwarded message ---------',
      'From: founder@atelierclothing.test',
      'Date: Mon, Dec 7, 2026 at 10:00 AM',
      'Subject: (No subject)',
      'To: freelancer@studio.test',
      '',
      'Hi! We are an online clothing brand and want an e-commerce website to sell clothes online with a shopping cart.',
    ].join('\n');
    const forwardedItems = toReviewItems(analyse(forwardedBody));
    expect(
      deriveProjectTitle(forwardedBody, forwardedItems, 'Fwd: \u200B(No subject).\uFEFF', {
        source: 'gmail',
      })
    ).toBe('E-commerce Website Development');

    const clothingNoAppBody =
      'We need an online clothing store website without a mobile app.';
    const clothingNoAppItems = toReviewItems(analyse(clothingNoAppBody));
    expect(
      deriveProjectTitle(clothingNoAppBody, clothingNoAppItems, '(No subject)', {
        source: 'gmail',
      })
    ).toBe('E-commerce Website Development');

    expect(isPlaceholderProjectTitle('')).toBe(true);
    expect(isPlaceholderProjectTitle('(No subject)')).toBe(true);
    expect(isPlaceholderProjectTitle('No subject)')).toBe(true);
    expect(isPlaceholderProjectTitle('No subject')).toBe(true);
    expect(isPlaceholderProjectTitle('Re: (No subject).')).toBe(true);
    expect(isPlaceholderProjectTitle('undefined')).toBe(true);
    expect(isPlaceholderProjectTitle('null')).toBe(true);
    expect(isPlaceholderProjectTitle('website')).toBe(false);
    expect(isPlaceholderProjectTitle('Acme Bakery Website')).toBe(false);
  });

  it('preserves manually edited project names during client reply re-analysis and proposal application', () => {
    const body = 'Hi, we need a website for our studio.';
    const items = toReviewItems(analyse(body), {
      sourceOrigin: 'initial_request',
      sourceVersionNumber: 1,
    });
    const autoTitle = deriveProjectTitle(body, items, '(No subject)', { source: 'gmail' });
    expect(autoTitle).toBe('Responsive Business Website');

    const project: ScopeProject = {
      id: 'proj-gmail-edited',
      title: 'Northstar Studio Custom Rename',
      source: 'gmail',
      sourceMeta: {
        sender: 'client@northstar.test',
        subject: '(No subject)',
        label: 'ScopeWise',
        messageId: 'msg_999',
      },
      rawInput: body,
      analysedText: body,
      createdAt: '2026-12-07T01:00:00.000Z',
      updatedAt: '2026-12-07T01:00:00.000Z',
      reviewItems: items,
      checkedDeliverables: {},
      customQuestions: {},
      manualBriefText: null,
      vagueResolutions: {},
      versions: [
        createImmutableVersion({
          id: 'ver-1-proj-gmail-edited',
          versionNumber: 1,
          createdAt: '2026-12-07T01:00:00.000Z',
          sourceText: body,
          origin: 'initial_request',
          items,
        }),
      ],
      pendingReplyProposal: null,
    };

    const replyResult = analyzeClientReply(
      project,
      'Please also add a contact form and deliver by 25 January.'
    );
    expect(replyResult.ok).toBe(true);
    if (!replyResult.ok) return;
    expect(replyResult.nextProject.title).toBe('Northstar Studio Custom Rename');

    const applied = applyApprovedReplyProposal(replyResult.nextProject);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.nextProject.title).toBe('Northstar Studio Custom Rename');
    expect(applied.nextProject.sourceMeta?.subject).toBe('(No subject)');
    expect(applied.nextProject.sourceMeta?.sender).toBe('client@northstar.test');
  });
});

describe('validateProjectTitle', () => {
  it('trims leading, trailing, and collapsed internal whitespace', () => {
    const res = validateProjectTitle('   Acme   Bakery   Website   ');
    expect(res).toEqual({ ok: true, title: 'Acme Bakery Website' });
  });

  it('rejects empty and whitespace-only titles', () => {
    expect(validateProjectTitle('')).toEqual({
      ok: false,
      error: 'Project name cannot be empty.',
    });
    expect(validateProjectTitle('   \n\t  ')).toEqual({
      ok: false,
      error: 'Project name cannot be empty.',
    });
  });

  it('rejects excessively long titles beyond MAX_PROJECT_TITLE_LENGTH', () => {
    const tooLong = 'A'.repeat(MAX_PROJECT_TITLE_LENGTH + 1);
    const res = validateProjectTitle(tooLong);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain(String(MAX_PROJECT_TITLE_LENGTH));
    }
  });
});

function makeProjectFixture(overrides: Partial<ScopeProject> = {}): ScopeProject {
  const initialText =
    'Build a modern e-commerce website with a contact form and gallery.';
  const items = toReviewItems(analyse(initialText), {
    sourceOrigin: 'initial_request',
    sourceVersionNumber: 1,
  });
  const styleItem = items.find((i) => i.title === 'Visual style');
  const vagueResolutions = styleItem
    ? selectVagueInterpretation({}, {
        item: styleItem,
        originalTerm: styleItem.evidence?.quote ?? 'modern',
        optionId: 'modern-minimalist',
      })
    : {};

  const v1 = createImmutableVersion({
    id: 'ver-1-orig-uuid',
    versionNumber: 1,
    createdAt: '2026-12-06T01:00:00.000Z',
    sourceText: initialText,
    origin: 'initial_request',
    description: 'Initial request',
    items,
    vagueResolutions,
  });

  const base: ScopeProject = {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'E-commerce Website',
    source: 'manual',
    sourceMeta: { subject: 'E-commerce inquiry' },
    rawInput: initialText,
    analysedText: initialText,
    createdAt: '2026-12-06T01:00:00.000Z',
    updatedAt: '2026-12-06T01:00:00.000Z',
    archivedAt: null,
    reviewItems: items.map((item, idx) =>
      idx === 0 ? { ...item, status: 'accepted' } : item
    ),
    checkedDeliverables: { [items[0].id]: true },
    customQuestions: { [items[1].id]: 'Clarify exact scope?' },
    manualBriefText: 'Edited brief copy',
    vagueResolutions,
    versions: [v1],
    pendingReplyProposal: null,
    ...overrides,
  };

  const reply = analyzeClientReply(base, 'We also need online payments by 15 January.');
  return reply.ok ? reply.nextProject : base;
}

describe('Duplicate project cloning and naming', () => {
  it('generates clean "(Copy)" and sequential "(Copy N)" titles within max length', () => {
    expect(deriveDuplicateProjectTitle('E-commerce Website', ['E-commerce Website'])).toBe(
      'E-commerce Website (Copy)'
    );
    expect(
      deriveDuplicateProjectTitle('E-commerce Website', [
        'E-commerce Website',
        'E-commerce Website (Copy)',
      ])
    ).toBe('E-commerce Website (Copy 2)');
    expect(
      deriveDuplicateProjectTitle('E-commerce Website (Copy)', [
        'E-commerce Website',
        'E-commerce Website (Copy)',
        'E-commerce Website (Copy 2)',
      ])
    ).toBe('E-commerce Website (Copy 3)');

    const maxLenTitle = 'A'.repeat(MAX_PROJECT_TITLE_LENGTH);
    const bounded = deriveDuplicateProjectTitle(maxLenTitle, [maxLenTitle]);
    expect(bounded.length).toBeLessThanOrEqual(MAX_PROJECT_TITLE_LENGTH);
    expect(bounded.endsWith(' (Copy)')).toBe(true);
  });

  it('creates an independent duplicate with new IDs, preserved decisions/versions, and zero shared mutable state', () => {
    const original = makeProjectFixture({ archivedAt: '2026-12-06T02:00:00.000Z' });
    const newId = '22222222-2222-4222-8222-222222222222';
    const duplicate = cloneScopeProjectForDuplicate(original, {
      newId,
      existingTitles: [original.title],
    });

    expect(duplicate.id).toBe(newId);
    expect(duplicate.id).not.toBe(original.id);
    expect(duplicate.title).toBe('E-commerce Website (Copy)');
    expect(duplicate.archivedAt).toBeNull();
    expect(duplicate.source).toBe(original.source);
    expect(duplicate.rawInput).toBe(original.rawInput);
    expect(duplicate.analysedText).toBe(original.analysedText);
    expect(duplicate.manualBriefText).toBe('Edited brief copy');

    // Review item IDs and version IDs must be strictly independent
    const origItemIds = new Set(original.reviewItems.map((i) => i.id));
    for (const dupItem of duplicate.reviewItems) {
      expect(origItemIds.has(dupItem.id)).toBe(false);
    }
    expect(duplicate.reviewItems[0].status).toBe('accepted');
    expect(Object.values(duplicate.checkedDeliverables)).toEqual([true]);
    expect(Object.values(duplicate.customQuestions)).toEqual(['Clarify exact scope?']);

    // Version history is preserved with independent IDs and frozen items
    expect(duplicate.versions).toHaveLength(original.versions?.length ?? 0);
    expect(duplicate.versions?.[0].id).not.toBe(original.versions?.[0].id);
    expect(duplicate.versions?.[0].items[0].id).not.toBe(
      original.versions?.[0].items[0].id
    );
    expect(Object.isFrozen(duplicate.versions?.[0])).toBe(true);

    // Mutating the duplicate must never mutate the original
    duplicate.reviewItems[0].title = 'Mutated Duplicate Item';
    if (duplicate.sourceMeta) {
      duplicate.sourceMeta.subject = 'Mutated Subject';
    }
    expect(original.reviewItems[0].title).not.toBe('Mutated Duplicate Item');
    expect(original.sourceMeta?.subject).toBe('E-commerce inquiry');
  });
});

describe('Project organization filtering and delete confirmation state', () => {
  it('excludes archived projects from Active view, includes them in Archived view, and filters by title and source without duplicates', () => {
    const activeManual = makeProjectFixture({
      id: 'proj-1',
      title: 'Bakery Website',
      source: 'manual',
      archivedAt: null,
    });
    const activeGmail = makeProjectFixture({
      id: 'proj-2',
      title: 'Clinic Booking Portal',
      source: 'gmail',
      archivedAt: null,
    });
    const archivedManual = makeProjectFixture({
      id: 'proj-3',
      title: 'Legacy Bakery Redesign',
      source: 'manual',
      archivedAt: '2026-12-06T03:00:00.000Z',
    });

    const all = [activeManual, activeGmail, archivedManual];

    expect(
      filterProjects({
        projects: all,
        statusFilter: 'active',
        sourceFilter: 'all',
        searchQuery: '',
      }).map((p) => p.id)
    ).toEqual(['proj-1', 'proj-2']);

    expect(
      filterProjects({
        projects: all,
        statusFilter: 'archived',
        sourceFilter: 'all',
        searchQuery: '',
      }).map((p) => p.id)
    ).toEqual(['proj-3']);

    expect(
      filterProjects({
        projects: all,
        statusFilter: 'all',
        sourceFilter: 'all',
        searchQuery: 'bakery',
      }).map((p) => p.id)
    ).toEqual(['proj-1', 'proj-3']);

    expect(
      filterProjects({
        projects: all,
        statusFilter: 'active',
        sourceFilter: 'gmail',
        searchQuery: 'clinic',
      }).map((p) => p.id)
    ).toEqual(['proj-2']);
  });

  it('requires explicit confirmation before permanent delete and preserves dialog state on error', async () => {
    const project = makeProjectFixture({ id: 'proj-del', title: 'Delete Target' });

    // Initial state does nothing
    const noOp = await confirmDeleteExecution(
      INITIAL_DELETE_CONFIRMATION_STATE,
      async () => ({ ok: true })
    );
    expect(noOp.deletedProjectId).toBeNull();

    // Requesting delete opens confirmation without deleting
    const pending = requestDeleteConfirmation(project);
    expect(pending.target?.id).toBe('proj-del');

    // Canceling closes confirmation without deleting
    expect(cancelDeleteConfirmation(pending)).toEqual(
      INITIAL_DELETE_CONFIRMATION_STATE
    );

    // Failed DB delete keeps modal open with error
    const failed = await confirmDeleteExecution(pending, async () => ({
      ok: false,
      error: 'Database unavailable',
    }));
    expect(failed.deletedProjectId).toBeNull();
    expect(failed.nextState.target?.id).toBe('proj-del');
    expect(failed.nextState.error).toBe('Database unavailable');

    // Confirmed successful delete clears modal and returns deleted ID
    const succeeded = await confirmDeleteExecution(pending, async () => ({
      ok: true,
    }));
    expect(succeeded.deletedProjectId).toBe('proj-del');
    expect(succeeded.nextState).toEqual(INITIAL_DELETE_CONFIRMATION_STATE);
  });

  it('prepareDeleteConfirmation separates loading UI state from pre-flight execution, handles thrown errors, and allows retry', async () => {
    const project = makeProjectFixture({ id: 'proj-retry', title: 'Retry Delete' });
    const pending = requestDeleteConfirmation(project);

    const prepared = prepareDeleteConfirmation(pending);
    expect(prepared).not.toBeNull();
    expect(prepared?.loadingState.isDeleting).toBe(true);
    expect(prepared?.preFlightState.isDeleting).toBe(false);

    // Calling prepareDeleteConfirmation while already deleting returns null (double-click guard)
    expect(prepareDeleteConfirmation(prepared!.loadingState)).toBeNull();

    // Thrown error (e.g., network timeout or uncaught rejection) keeps modal open and stops loading
    let calledId: string | null = null;
    const thrownFailure = await confirmDeleteExecution(
      prepared!.preFlightState,
      async (id) => {
        calledId = id;
        throw new Error('The delete request timed out. Please check your connection and try again.');
      }
    );
    expect(calledId).toBe('proj-retry');
    expect(thrownFailure.deletedProjectId).toBeNull();
    expect(thrownFailure.nextState.target?.id).toBe('proj-retry');
    expect(thrownFailure.nextState.isDeleting).toBe(false);
    expect(thrownFailure.nextState.error).toMatch(/timed out/i);

    // User can retry from the error state and succeed
    const retryPrepared = prepareDeleteConfirmation(thrownFailure.nextState);
    expect(retryPrepared).not.toBeNull();
    expect(retryPrepared?.loadingState.error).toBeNull();

    const retrySuccess = await confirmDeleteExecution(
      retryPrepared!.preFlightState,
      async () => ({ ok: true })
    );
    expect(retrySuccess.deletedProjectId).toBe('proj-retry');
    expect(retrySuccess.nextState).toEqual(INITIAL_DELETE_CONFIRMATION_STATE);
  });
});
