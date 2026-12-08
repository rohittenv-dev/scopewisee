import { describe, expect, it } from 'vitest';
import { analyse } from '../engine/analyse';
import {
  buildChecklist,
  buildClientQuestions,
  formatFullCopyOutput,
  MAX_INPUT_CHARS,
  synthesizeDraftBrief,
  toReviewItems,
} from './briefBuilder';
import { applyEditToReviewItems, normalizeReviewItemRelationships, removeReviewItemSafely } from './itemRelationships';
import { extractPdfBriefData, generateProjectBriefPdf } from './pdfExport';
import { deserializeProjectRow, serializeScopeProject } from './projectRepository';
import { cloneScopeProjectForDuplicate, createImmutableVersion, getProjectVersions, type ScopeProject } from './projects';
import { getSuggestionsForItem, selectVagueInterpretation, setCustomVagueInterpretation } from './vagueTermTranslator';
import { analyzeClientReply, applyApprovedReplyProposal, compareVersions, setProposalChangeApproval, setProposalConflictResolution } from './versionDiff';

function makeProject(rawInput: string): ScopeProject {
  const analysed = analyse(rawInput);
  const reviewItems = toReviewItems(analysed, {
    sourceOrigin: 'initial_request',
    sourceVersionNumber: 1,
  });
  const now = '2026-12-08T10:00:00.000Z';
  const v1 = createImmutableVersion({
    id: 'ver-1',
    versionNumber: 1,
    createdAt: now,
    sourceText: rawInput,
    origin: 'initial_request',
    description: 'Initial request',
    items: reviewItems,
    vagueResolutions: {},
  });

  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'QA Test Project',
    source: 'manual',
    rawInput,
    analysedText: rawInput,
    createdAt: now,
    updatedAt: now,
    reviewItems,
    checkedDeliverables: {},
    customQuestions: {},
    manualBriefText: null,
    vagueResolutions: {},
    versions: [v1],
    pendingReplyProposal: null,
  };
}

function assertEvidenceOffsetsValid(input: string, items: ReturnType<typeof analyse>) {
  for (const item of items) {
    if (!item.evidence) continue;
    const { start, end, quote } = item.evidence;
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThanOrEqual(start);
    expect(end).toBeLessThanOrEqual(input.length);
    expect(input.slice(start, end)).toBe(quote);
  }
}

describe('Phase 4 QA: Deterministic Engine across all 10 domains + unknown domain', () => {
  const domainCases: Array<{
    name: string;
    expectedDomain: string;
    prompt: string;
  }> = [
    {
      name: '1. Ecommerce',
      expectedDomain: 'ecommerce',
      prompt:
        'We need an ecommerce online store with product catalog, shopping cart, Stripe checkout, order tracking, and shipping rates. No multi-vendor marketplace. Budget is $4,500 and launch by 25 January.',
    },
    {
      name: '2. Business Website',
      expectedDomain: 'business_website',
      prompt:
        'Build a 6-page company business website with About, Services, Testimonials, Contact form, and CMS blog. Hosting not included. Deadline is 10 February.',
    },
    {
      name: '3. SaaS Web App',
      expectedDomain: 'saas',
      prompt:
        'Create a multi-tenant SaaS web app with user workspaces, Stripe subscription billing portal, team roles, and trial onboarding. Maybe SSO later. Budget around $12,000.',
    },
    {
      name: '4. Admin Panel / Dashboard',
      expectedDomain: 'admin_dashboard',
      prompt:
        'We need an internal admin panel dashboard with user management, role permissions, analytics charts, audit logs, and CSV export. Delivery in 4 weeks.',
    },
    {
      name: '5. Mobile App',
      expectedDomain: 'mobile_app',
      prompt:
        'Build a React Native mobile app for iOS and Android with push notifications, offline sync, and App Store release. No web version needed.',
    },
    {
      name: '6. Booking / Appointment System',
      expectedDomain: 'booking',
      prompt:
        'Develop an appointment booking system with calendar availability, rescheduling, cancellation policy, and email reminders. Budget is INR 60,000.',
    },
    {
      name: '7. CRM / ERP / Internal Tool',
      expectedDomain: 'crm_erp',
      prompt:
        'Build a custom CRM and ERP internal tool for leads pipeline, customer records, invoicing, and warehouse stock tracking. Timeline is flexible.',
    },
    {
      name: '8. Portfolio / Personal Website',
      expectedDomain: 'portfolio',
      prompt:
        'Design a personal portfolio website showcasing case studies, skills, resume download, and photo gallery. Fast turnaround please.',
    },
    {
      name: '9. Backend / API / Database',
      expectedDomain: 'api_backend',
      prompt:
        'Implement a REST backend API with PostgreSQL database schema, JWT authentication, webhooks, and Swagger API docs. Rate limiting maybe.',
    },
    {
      name: '10. AI / Automation / Workflow Tool',
      expectedDomain: 'ai_app',
      prompt:
        'Build an AI workflow automation tool with prompt templates, knowledge base RAG search, and webhook triggers. No custom model training.',
    },
  ];

  it.each(domainCases)(
    'detects and analyses $name accurately without invalid spans',
    ({ expectedDomain, prompt }) => {
      const items = analyse(prompt);
      expect(items.length).toBeGreaterThan(0);
      assertEvidenceOffsetsValid(prompt, items);

      const hasExpectedDomain = items.some((i) => i.domain === expectedDomain);
      expect(hasExpectedDomain).toBe(true);

      const pdfResult = generateProjectBriefPdf(makeProject(prompt));
      expect(pdfResult.pageCount).toBeGreaterThanOrEqual(1);
      expect(pdfResult.blob.size).toBeGreaterThan(0);
    }
  );

  it('handles unknown/custom domains cleanly via fallback extractor', () => {
    const prompt =
      'We need embedded STM32 firmware for a smart thermostat sensor array with Modbus telemetry, CRC checksum verification, and OTA bootloader updates. No cloud dashboard needed. Budget is $3,000 due by 15 March.';
    const items = analyse(prompt);
    assertEvidenceOffsetsValid(prompt, items);
    expect(items.length).toBeGreaterThan(0);
    expect(items.some((i) => i.category === 'Budget' && i.label === 'Confirmed')).toBe(true);
    expect(items.some((i) => i.category === 'Timeline' && i.label === 'Confirmed')).toBe(true);
    // "No cloud dashboard needed" is either negated unclear or exclusion
    expect(
      items.some(
        (i) =>
          (i.category === 'Exclusion' || i.modality === 'unclear_negated') &&
          /dashboard/i.test(i.evidence?.quote ?? i.title)
      )
    ).toBe(true);
  });
});

describe('Phase 4 QA: Tricky edge cases, malformed inputs, URLs, emojis & boundaries', () => {
  it('handles empty, whitespace, symbols-only, and over-limit inputs safely', () => {
    expect(analyse('')).toEqual([]);
    expect(analyse('   \n\t  ')).toEqual([]);
    const symbolItems = analyse('🚀✨🔥💯 — ?! ...');
    expect(symbolItems.every((i) => i.label === 'Missing')).toBe(true);

    const longInput = 'We need a 5-page business website with contact form. '.repeat(700);
    expect(longInput.length).toBeGreaterThan(MAX_INPUT_CHARS);
    const project = makeProject('We need a 5-page website.');
    const emptyReply = analyzeClientReply(project, '   \n  ');
    expect(emptyReply.ok).toBe(false);
    const hugeReply = analyzeClientReply(project, longInput);
    expect(hugeReply.ok).toBe(false);
  });

  it('does not match keywords inside URLs or email addresses', () => {
    const input =
      'Please send the proposal to admin@ecommerce-saas-booking.com or see https://portfolio.example.com/checkout/mobile-app/dashboard for layout style only.';
    const items = analyse(input);
    assertEvidenceOffsetsValid(input, items);
    // Should not treat domain names inside URLs/emails as confirmed deliverables from those words
    for (const item of items) {
      if (item.evidence) {
        expect(item.evidence.quote).not.toContain('admin@ecommerce');
        expect(item.evidence.quote).not.toContain('portfolio.example.com');
      }
    }
  });

  it('handles Unicode currencies, smart quotes, em-dashes, and calendar years without crashing', () => {
    const input =
      'Hi — we want a web app launched in 2026 with ₹40,000 budget 🎉. Need login, dashboard, and PDF invoices. Maybe dark mode? No mobile app.';
    const items = analyse(input);
    assertEvidenceOffsetsValid(input, items);
    const budgets = items.filter((i) => i.category === 'Budget');
    expect(budgets.length).toBe(1);
    expect(budgets[0].evidence?.quote).toContain('40,000');
  });

  it('handles 25+ items multi-page PDF generation and special characters cleanly', () => {
    const manyBullets = Array.from({ length: 28 }, (_, idx) => `- Deliverable feature ${idx + 1}: module_${idx + 1} reporting screen`).join('\n');
    const prompt = `Build a comprehensive enterprise platform:\n${manyBullets}\nNo legacy migration. Budget is $25,000 by 30 April.\nWait — make it clean and fast and intuitive.`;
    const project = makeProject(prompt);
    const pdf = generateProjectBriefPdf(project, {
      freelancerName: 'Alex & Studio 🚀',
      freelancerEmail: 'alex@studio.dev',
    });
    expect(pdf.pageCount).toBeGreaterThanOrEqual(2);
    expect(pdf.filename).toMatch(/\.pdf$/);
  });
});

describe('Phase 4 QA: Editing, Checklist, Questions, Vague Terms, Reply Re-analysis & Legacy Compatibility', () => {
  it('cleans up relationships safely on edit & removal and restores cleanly', () => {
    const prompt =
      'We need an ecommerce store with product catalog, checkout, and dashboard. Actually no dashboard. Make it fast and intuitive.';
    let items = toReviewItems(analyse(prompt));
    const dashItem = items.find((i) => /dashboard/i.test(i.title));
    expect(dashItem).toBeDefined();

    if (dashItem) {
      const removed = removeReviewItemSafely(items, dashItem.id);
      const targetAfterRemove = removed.find((i) => i.id === dashItem.id);
      expect(targetAfterRemove?.status).toBe('removed');
      // After restoring via normalizeReviewItemRelationships:
      const restored = normalizeReviewItemRelationships(
        removed.map((i) => (i.id === dashItem.id ? { ...i, status: 'pending' } : i))
      );
      expect(restored.find((i) => i.id === dashItem.id)?.status).toBe('pending');
    }

    const firstConfirmed = items.find((i) => i.label === 'Confirmed');
    expect(firstConfirmed).toBeDefined();
    if (firstConfirmed) {
      items = applyEditToReviewItems(items, firstConfirmed.id, {
        title: 'Excluded: Legacy API',
        category: 'Exclusion',
        label: 'Confirmed',
        note: 'Moved to excluded',
      });
      const checklist = buildChecklist(items, {});
      expect(checklist.exclusions.some((e) => e.id === firstConfirmed.id)).toBe(true);
      expect(checklist.deliverables.some((d) => d.id === firstConfirmed.id)).toBe(false);
    }
  });

  it('supports vague-term suggestions, custom interpretation, reply re-analysis, conflicts, and brief synthesis', () => {
    const initial =
      'We need a 5-page business website with contact form. Make it fast and modern. Budget is flexible. No online store.';
    const project = makeProject(initial);

    // Vague term resolution
    const vagueItem = project.reviewItems.find((i) => /fast|modern/i.test(i.evidence?.quote ?? i.title));
    expect(vagueItem).toBeDefined();
    if (vagueItem) {
      const suggestion = getSuggestionsForItem(vagueItem);
      expect(suggestion).not.toBeNull();
      if (suggestion) {
        let resolutions = selectVagueInterpretation({}, {
          item: vagueItem,
          originalTerm: suggestion.originalTerm,
          optionId: suggestion.group.options[0].id,
        });
        resolutions = setCustomVagueInterpretation(resolutions, {
          item: vagueItem,
          originalTerm: suggestion.originalTerm,
          customText: 'Core Web Vitals LCP under 2.0s on mobile 4G',
        });
        project.vagueResolutions = resolutions;
      }
    }

    // Brief & questions before reply
    const q1 = buildClientQuestions(project.reviewItems, {});
    const brief1 = synthesizeDraftBrief(project.reviewItems, q1, project.vagueResolutions);
    expect(brief1).toContain('Core Web Vitals LCP under 2.0s');

    // Reply re-analysis changing budget & confirming previously excluded online store
    const replyRes = analyzeClientReply(
      project,
      'Actually we decided budget is $3,500 total and launch by 28 February. Also we do need an online store checkout after all.'
    );
    expect(replyRes.ok).toBe(true);
    if (!replyRes.ok) return;

    const withProposal = replyRes.nextProject;
    expect(withProposal.versions?.length).toBe(2);
    expect(withProposal.pendingReplyProposal).not.toBeNull();

    // Check diff v1 -> v2
    const diff = compareVersions(withProposal.versions![0], withProposal.versions![1]);
    expect(diff.entries.length).toBeGreaterThan(0);

    // Approve all proposed changes & resolve any conflicts
    let updatedProposal = withProposal.pendingReplyProposal!;
    for (const change of updatedProposal.changes) {
      updatedProposal = setProposalChangeApproval(updatedProposal, change.id, true);
      if (change.entry.kind === 'conflict') {
        updatedProposal = setProposalConflictResolution(updatedProposal, change.id, 'use_reply');
      }
    }
    const applied = applyApprovedReplyProposal({
      ...withProposal,
      pendingReplyProposal: updatedProposal,
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    // Historical v1 must remain untouched
    expect(applied.nextProject.versions![0].sourceText).toBe(initial);
    expect(applied.nextProject.pendingReplyProposal).toBeNull();

    // Duplicate & PDF still succeed
    const dup = cloneScopeProjectForDuplicate(applied.nextProject, {
      newId: '22222222-2222-4222-8222-222222222222',
      existingTitles: [applied.nextProject.title],
    });
    expect(dup.id).not.toBe(applied.nextProject.id);
    expect(dup.versions?.length).toBe(applied.nextProject.versions?.length);

    const { deliverables, exclusions } = buildChecklist(
      applied.nextProject.reviewItems,
      applied.nextProject.checkedDeliverables
    );
    const questions = buildClientQuestions(
      applied.nextProject.reviewItems,
      applied.nextProject.customQuestions
    );
    const fullText = formatFullCopyOutput(
      synthesizeDraftBrief(applied.nextProject.reviewItems, questions, applied.nextProject.vagueResolutions),
      deliverables,
      exclusions,
      questions
    );
    expect(fullText.length).toBeGreaterThan(100);
    const pdfOut = generateProjectBriefPdf(applied.nextProject);
    expect(pdfOut.pageCount).toBeGreaterThanOrEqual(1);
  });

  it('deserializes and runs PDF/versions cleanly on legacy saved project rows missing Phase 2C/3 fields', () => {
    const legacyRow = {
      id: '33333333-3333-4333-8333-333333333333',
      user_id: 'user-123',
      title: 'Legacy Pre-Phase3 Project',
      source: 'manual',
      created_at: '2026-10-01T08:00:00.000Z',
      updated_at: '2026-10-02T08:00:00.000Z',
      project_data: {
        id: '33333333-3333-4333-8333-333333333333',
        title: 'Legacy Pre-Phase3 Project',
        source: 'manual',
        rawInput: 'Build 5-page website with contact form. No payments.',
        analysedText: 'Build 5-page website with contact form. No payments.',
        createdAt: '2026-10-01T08:00:00.000Z',
        updatedAt: '2026-10-02T08:00:00.000Z',
        reviewItems: [
          {
            id: 'legacy-1',
            category: 'Deliverable',
            label: 'Confirmed',
            title: '5-page website',
            status: 'accepted',
            evidence: {
              quote: '5-page website',
              start: 6,
              end: 20,
              sentence: 'Build 5-page website with contact form.',
            },
          },
          {
            id: 'legacy-2',
            category: 'Exclusion',
            label: 'Confirmed',
            title: 'Excluded: Payments',
            status: 'pending',
          },
        ],
        checkedDeliverables: { 'legacy-1': true },
        customQuestions: {},
        manualBriefText: null,
      },
    };

    const hydrated = deserializeProjectRow(legacyRow);
    expect(hydrated.archivedAt).toBeNull();
    const versions = getProjectVersions(hydrated);
    expect(versions.length).toBe(1);
    expect(versions[0].versionNumber).toBe(1);

    const serialized = serializeScopeProject(hydrated);
    expect(serialized.id).toBe('33333333-3333-4333-8333-333333333333');

    const pdfData = extractPdfBriefData(hydrated);
    expect(pdfData.confirmed.length).toBe(1);
    expect(pdfData.exclusions.length).toBe(1);
    const pdf = generateProjectBriefPdf(hydrated);
    expect(pdf.pageCount).toBeGreaterThanOrEqual(1);
  });

  it('prevents duplicate review item IDs when an added reply requirement collides with an existing or removed item ID', () => {
    // Initial has Contact form at offset 5 -> id "Contact form-5", then user removes it
    const initial = 'Need contact form.';
    const project = makeProject(initial);
    const contactItem = project.reviewItems.find((i) => i.title === 'Contact form');
    expect(contactItem).toBeDefined();

    const withRemoved: ScopeProject = {
      ...project,
      reviewItems: removeReviewItemSafely(project.reviewItems, contactItem!.id),
    };

    const replyText = 'Plus contact form.';
    const replyRes = analyzeClientReply(withRemoved, replyText);
    expect(replyRes.ok).toBe(true);
    if (!replyRes.ok) return;

    // Reply items are version-prefixed (e.g., "v2-Contact form-5"), preventing collisions with v1 IDs
    const addedProposal = replyRes.proposal.changes.find((c) => c.entry.kind === 'added');
    expect(addedProposal?.entry.targetItem?.id).toBe(`v2-${contactItem!.id}`);

    const applied = applyApprovedReplyProposal(replyRes.nextProject);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const ids = applied.nextProject.reviewItems.map((i) => i.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(ids.length);
  });
});
