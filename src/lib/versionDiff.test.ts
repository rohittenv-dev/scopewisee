import { describe, it, expect } from 'vitest';
import { analyse } from '../engine/analyse';
import { MAX_INPUT_CHARS, toReviewItems, type ReviewItem } from './briefBuilder';
import {
  createImmutableVersion,
  getProjectVersions,
  type ScopeProject,
} from './projects';
import { selectVagueInterpretation } from './vagueTermTranslator';
import {
  analyzeClientReply,
  applyApprovedReplyProposal,
  compareVersions,
  setProposalChangeApproval,
  setProposalConflictResolution,
} from './versionDiff';

function buildTestProject(initialText: string): ScopeProject {
  const items = toReviewItems(analyse(initialText), {
    sourceOrigin: 'initial_request',
    sourceVersionNumber: 1,
  });
  const now = '2026-01-10T10:00:00.000Z';
  const v1 = createImmutableVersion({
    id: 'ver-1-test',
    versionNumber: 1,
    createdAt: now,
    sourceText: initialText,
    origin: 'initial_request',
    description: 'Initial client request',
    items,
    vagueResolutions: {},
  });

  return {
    id: 'proj-test',
    title: 'Test Project',
    source: 'manual',
    rawInput: initialText,
    analysedText: initialText,
    createdAt: now,
    updatedAt: now,
    reviewItems: items,
    checkedDeliverables: {},
    customQuestions: {},
    manualBriefText: null,
    vagueResolutions: {},
    versions: [v1],
    pendingReplyProposal: null,
  };
}

describe('Client Reply Re-analysis and Version History', () => {
  it('creates version 1 for initial request and increments version numbers for every reply', () => {
    const initial = 'Build a modern website with a contact form. Maybe add booking.';
    let project = buildTestProject(initial);

    expect(getProjectVersions(project)).toHaveLength(1);
    expect(getProjectVersions(project)[0].versionNumber).toBe(1);
    expect(getProjectVersions(project)[0].origin).toBe('initial_request');

    const reply1 = analyzeClientReply(
      project,
      'Yes, include the booking system. We need it before 15 February.'
    );
    expect(reply1.ok).toBe(true);
    if (!reply1.ok) return;

    project = reply1.nextProject;
    expect(getProjectVersions(project)).toHaveLength(2);
    expect(reply1.newVersion.versionNumber).toBe(2);
    expect(reply1.newVersion.origin).toBe('client_reply');

    const reply2 = analyzeClientReply(project, 'Also add a blog.');
    expect(reply2.ok).toBe(true);
    if (!reply2.ok) return;

    project = reply2.nextProject;
    expect(getProjectVersions(project)).toHaveLength(3);
    expect(reply2.newVersion.versionNumber).toBe(3);
    expect(getProjectVersions(project).map((v) => v.versionNumber)).toEqual([1, 2, 3]);
  });

  it('rejects empty and over-limit replies safely without mutating project or versions', () => {
    const project = buildTestProject('Build a website.');

    const emptyRes = analyzeClientReply(project, '   \n\t  ');
    expect(emptyRes.ok).toBe(false);
    expect(getProjectVersions(project)).toHaveLength(1);

    const tooLong = 'a'.repeat(MAX_INPUT_CHARS + 1);
    const longRes = analyzeClientReply(project, tooLong);
    expect(longRes.ok).toBe(false);
    expect(getProjectVersions(project)).toHaveLength(1);
  });

  it('preserves original source text, original analysis, and requires explicit approval before updating active scope', () => {
    const initial = 'Build a modern website with a contact form. Maybe add booking.';
    let project = buildTestProject(initial);

    // User selects a vague-term interpretation and accepts Contact form before reply arrives
    const styleItem = project.reviewItems.find((i) => i.title === 'Visual style')!;
    project.vagueResolutions = selectVagueInterpretation(
      project.vagueResolutions ?? {},
      {
        item: styleItem,
        originalTerm: 'modern',
        optionId: 'modern-minimalist',
      }
    );
    project.reviewItems = project.reviewItems.map((i) =>
      i.title === 'Contact form' ? { ...i, status: 'accepted' } : i
    );

    const replyText =
      'Use a minimalist design. Yes, include the booking system. We need it before 15 February.';
    const analysisRes = analyzeClientReply(project, replyText);
    expect(analysisRes.ok).toBe(true);
    if (!analysisRes.ok) return;

    const proposedProject = analysisRes.nextProject;

    // Original text and active review items MUST NOT be overwritten before explicit approval
    expect(proposedProject.rawInput).toBe(initial);
    expect(proposedProject.analysedText).toBe(initial);
    expect(
      proposedProject.reviewItems.find((i) => i.title === 'Booking')?.label
    ).toBe('Unclear');
    expect(
      proposedProject.reviewItems.find((i) => i.title === 'Deadline')
    ).toBeUndefined();

    // Explicit approval applies changes
    const applied = applyApprovedReplyProposal(proposedProject);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const updated = applied.nextProject;
    // Original request text and v1 remain untouched
    expect(updated.rawInput).toBe(initial);
    expect(updated.analysedText).toBe(initial);
    expect(getProjectVersions(updated)[0].sourceText).toBe(initial);
    expect(
      getProjectVersions(updated)[0].items.find((i) => i.title === 'Booking')?.label
    ).toBe('Unclear');

    // Newly approved updates take effect in active project
    const updatedBooking = updated.reviewItems.find((i) => i.title === 'Booking');
    expect(updatedBooking?.label).toBe('Confirmed');
    expect(updatedBooking?.status).toBe('pending'); // Not auto-accepted

    const addedDeadline = updated.reviewItems.find((i) => i.title === 'Deadline');
    expect(addedDeadline?.label).toBe('Confirmed');
    expect(addedDeadline?.status).toBe('pending'); // Not auto-accepted

    // Previously accepted and not-repeated items are preserved
    const preservedContactForm = updated.reviewItems.find(
      (i) => i.title === 'Contact form'
    );
    expect(preservedContactForm?.status).toBe('accepted');
    expect(preservedContactForm?.notRepeatedInLatestReply).toBe(true);

    // Previously selected vague-term interpretation is preserved
    expect(updated.vagueResolutions?.[styleItem.id]?.selectedOptionId).toBe(
      'modern-minimalist'
    );
  });

  it('protects manually edited requirements from silent overwrite during reply merge', () => {
    let project = buildTestProject('Build a website. Maybe add a blog.');
    // User manually edits Blog
    project = {
      ...project,
      reviewItems: project.reviewItems.map((i) =>
        i.title === 'Blog'
          ? {
              ...i,
              title: 'Blog (Phase 2 only)',
              label: 'Confirmed',
              status: 'accepted',
              edited: true,
              note: 'Confirmed with client on call',
            }
          : i
      ),
    };

    const replyRes = analyzeClientReply(project, 'Include a blog.');
    expect(replyRes.ok).toBe(true);
    if (!replyRes.ok) return;

    // Historical v1 still has original unedited Blog snapshot
    expect(getProjectVersions(replyRes.nextProject)[0].items.find((i) => i.title === 'Blog')?.label).toBe('Unclear');

    // Proposal protects manual edit by defaulting approved=false
    const blogChange = replyRes.proposal.changes.find(
      (c) => c.entry.baseItem?.edited
    );
    expect(blogChange).toBeDefined();
    expect(blogChange?.protectsManualEdit).toBe(true);
    expect(blogChange?.approved).toBe(false);

    // Applying without checking override keeps the manual edit intact
    const applied = applyApprovedReplyProposal(replyRes.nextProject);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const preserved = applied.nextProject.reviewItems.find(
      (i) => i.title === 'Blog (Phase 2 only)'
    );
    expect(preserved).toBeDefined();
    expect(preserved?.status).toBe('accepted');
    expect(preserved?.note).toBe('Confirmed with client on call');

    // User can explicitly opt in if they want the reply to replace it
    const optedInProposal = setProposalChangeApproval(
      replyRes.proposal,
      blogChange!.id,
      true
    );
    expect(optedInProposal.changes.find((c) => c.id === blogChange!.id)?.approved).toBe(true);
  });

  it('keeps historical version snapshots strictly immutable', () => {
    const project = buildTestProject('Build a website with a contact form.');
    const v1 = getProjectVersions(project)[0];

    expect(Object.isFrozen(v1)).toBe(true);
    expect(Object.isFrozen(v1.items)).toBe(true);
    expect(() => {
      (v1.items as ReviewItem[]).push({
        id: 'fake',
        category: 'Feature',
        label: 'Confirmed',
        title: 'Fake',
        status: 'pending',
      });
    }).toThrow();
  });

  it('detects added, changed, unchanged, not-repeated, and never misclassifies missing items', () => {
    const v1 = createImmutableVersion({
      versionNumber: 1,
      sourceText: 'Build a website with a contact form. Maybe add booking.',
      origin: 'initial_request',
      items: toReviewItems(
        analyse('Build a website with a contact form. Maybe add booking.'),
        { sourceOrigin: 'initial_request', sourceVersionNumber: 1 }
      ),
    });

    const v2 = createImmutableVersion({
      versionNumber: 2,
      sourceText: 'Build a website. Include booking. Add a gallery by 10 March.',
      origin: 'client_reply',
      items: toReviewItems(
        analyse('Build a website. Include booking. Add a gallery by 10 March.'),
        { sourceOrigin: 'client_reply', sourceVersionNumber: 2, idPrefix: 'v2' }
      ),
    });

    const diff = compareVersions(v1, v2);

    // Unchanged: Website
    expect(diff.unchanged.map((e) => e.title)).toContain('Website');
    // Changed: Booking (Unclear -> Confirmed)
    expect(diff.changed.map((e) => e.title)).toContain('Booking');
    expect(diff.newlyConfirmed.map((e) => e.title)).toContain('Booking');
    // Added: Gallery & Deadline
    expect(diff.added.map((e) => e.title)).toEqual(
      expect.arrayContaining(['Gallery', 'Deadline'])
    );
    // Not repeated: Contact form (NOT removed!)
    expect(diff.notRepeated.map((e) => e.title)).toContain('Contact form');
    expect(diff.removed).toHaveLength(0);
    // Missing items (like Timeline resolved in v2) are never treated as removed or confirmed scope
    expect(diff.resolvedGaps).toContain('Timeline');
    expect(diff.added.some((e) => e.baseItem?.label === 'Missing' || e.targetItem?.label === 'Missing')).toBe(false);
  });

  it('handles duplicate requirement titles safely using 1-to-1 quote-aware matching', () => {
    const v1 = createImmutableVersion({
      versionNumber: 1,
      sourceText: 'Include a home page and pricing page.',
      origin: 'initial_request',
      items: toReviewItems(analyse('Include a home page and pricing page.'), {
        sourceOrigin: 'initial_request',
        sourceVersionNumber: 1,
      }),
    });

    const v2 = createImmutableVersion({
      versionNumber: 2,
      sourceText: 'Include a home page, pricing page, and contact page.',
      origin: 'client_reply',
      items: toReviewItems(
        analyse('Include a home page, pricing page, and contact page.'),
        { sourceOrigin: 'client_reply', sourceVersionNumber: 2, idPrefix: 'v2' }
      ),
    });

    const diff = compareVersions(v1, v2);
    expect(diff.unchanged.filter((e) => e.title === 'Named page')).toHaveLength(2);
    expect(diff.added.filter((e) => e.title === 'Named page')).toHaveLength(1);
    expect(diff.added[0].targetItem?.evidence?.quote).toBe('contact page');
    expect(diff.notRepeated).toHaveLength(0);
  });

  it('flags contradictions as conflicts requiring explicit human resolution before applying', () => {
    const project = buildTestProject(
      'Build a website with online payments. Need it by 20 January.'
    );

    const replyRes = analyzeClientReply(
      project,
      'No online payments are needed. We need it before 15 February.'
    );
    expect(replyRes.ok).toBe(true);
    if (!replyRes.ok) return;

    expect(replyRes.proposal.diff.conflicts.length).toBeGreaterThanOrEqual(2);
    const conflictTitles = replyRes.proposal.diff.conflicts.map((c) => c.title);
    expect(conflictTitles).toEqual(
      expect.arrayContaining(['Excluded: Online payments', 'Deadline'])
    );

    // Must block applying until conflicts are resolved
    const blocked = applyApprovedReplyProposal(replyRes.nextProject);
    expect(blocked.ok).toBe(false);

    // Resolve all conflicts explicitly
    let resolvedProposal = replyRes.proposal;
    for (const change of resolvedProposal.changes) {
      if (change.entry.kind === 'conflict') {
        resolvedProposal = setProposalConflictResolution(
          resolvedProposal,
          change.id,
          change.entry.title.includes('Online payments') ? 'mark_unclear' : 'use_reply'
        );
      }
    }

    const readyProject: ScopeProject = {
      ...replyRes.nextProject,
      pendingReplyProposal: resolvedProposal,
    };

    const applied = applyApprovedReplyProposal(readyProject);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const paymentsItem = applied.nextProject.reviewItems.find((i) =>
      i.title.includes('Online payments')
    );
    expect(paymentsItem?.label).toBe('Unclear');
    expect(paymentsItem?.note).toContain('Conflict flagged for review');

    const deadlineItem = applied.nextProject.reviewItems.find(
      (i) => i.title === 'Deadline'
    );
    expect(deadlineItem?.label).toBe('Confirmed');
    expect(deadlineItem?.evidence?.quote).toBe('before 15 February');
  });

  it('safely synthesizes version 1 fallback for legacy projects without version arrays', () => {
    const legacyText = 'Build a clean website.';
    const legacyProject: ScopeProject = {
      id: 'legacy-1',
      title: 'Legacy Project',
      source: 'manual',
      rawInput: legacyText,
      analysedText: legacyText,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      reviewItems: toReviewItems(analyse(legacyText)),
      checkedDeliverables: {},
      customQuestions: {},
      manualBriefText: null,
    };

    const versions = getProjectVersions(legacyProject);
    expect(versions).toHaveLength(1);
    expect(versions[0].versionNumber).toBe(1);
    expect(versions[0].sourceText).toBe(legacyText);
  });
});
