import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BriefOutputPanel } from '../components/BriefOutputPanel';
import { ReviewItemCard } from '../components/ReviewItemCard';
import { VersionHistoryPanel } from '../components/VersionHistoryPanel';
import { analyse } from '../engine/analyse';
import type { ProjectDomain } from '../engine/domainDetector';
import {
  buildChecklist,
  buildClientQuestions,
  formatFullCopyOutput,
  synthesizeDraftBrief,
  toReviewItems,
  type ReviewItem,
} from './briefBuilder';
import {
  applyEditToReviewItems,
  buildActiveItemMap,
  deleteReviewItemAndNormalize,
  getActiveConflicts,
  getActiveParent,
  getActiveSubsumer,
  normalizeReviewItemRelationships,
  removeReviewItemSafely,
} from './itemRelationships';
import {
  downloadProjectBriefPdf,
  extractPdfBriefData,
  generateProjectBriefPdf,
} from './pdfExport';
import {
  deserializeProjectRow,
  serializeScopeProject,
  type ProjectRow,
} from './projectRepository';
import {
  cloneScopeProjectForDuplicate,
  createImmutableVersion,
  type ScopeProject,
} from './projects';
import {
  analyzeClientReply,
  applyApprovedReplyProposal,
  compareVersions,
  setProposalConflictResolution,
} from './versionDiff';

function makePhase3Project(
  text: string,
  overrides: Partial<ScopeProject> = {}
): ScopeProject {
  const items = toReviewItems(analyse(text), {
    sourceOrigin: 'initial_request',
    sourceVersionNumber: 1,
  });
  const now = '2026-12-08T10:00:00.000Z';
  const id = overrides.id ?? '11111111-1111-4111-8111-111111111111';
  const v1 = createImmutableVersion({
    id: `ver-1-${id}`,
    versionNumber: 1,
    createdAt: now,
    sourceText: text,
    origin: 'initial_request',
    description: 'Initial client request',
    items,
    vagueResolutions: {},
  });

  return {
    id,
    title: 'Phase 3 Integration Project',
    source: 'manual',
    rawInput: text,
    analysedText: text,
    createdAt: now,
    updatedAt: now,
    reviewItems: items,
    checkedDeliverables: {},
    customQuestions: {},
    manualBriefText: null,
    vagueResolutions: {},
    versions: [v1],
    pendingReplyProposal: null,
    ...overrides,
  };
}

describe('Phase 3 — Complete Engine 2.0 Integration', () => {
  describe('A. BriefBuilder across all 10 domains, unknown domains, hierarchy, subsumption & contradictions', () => {
    it('consumes all 10 supported domains and unknown-domain requirements with evidence preserved', () => {
      const domainInputs: Array<{ domain: ProjectDomain; text: string; expectedTitle: string }> = [
        {
          domain: 'ecommerce',
          text: 'Build an online store with shopping cart and checkout. Budget is $10,000. Launch in 6 weeks.',
          expectedTitle: 'Online store',
        },
        {
          domain: 'business_website',
          text: 'Build a corporate website with company information, services overview, and client testimonials.',
          expectedTitle: 'Services overview',
        },
        {
          domain: 'saas',
          text: 'Build a SaaS application with subscription plans, recurring billing, and multi-tenancy.',
          expectedTitle: 'SaaS application',
        },
        {
          domain: 'admin_dashboard',
          text: 'Create an admin dashboard with user management, analytics, and audit logs.',
          expectedTitle: 'Admin dashboard',
        },
        {
          domain: 'mobile_app',
          text: 'Build a native mobile app for iOS and Android with push notifications.',
          expectedTitle: 'Mobile app',
        },
        {
          domain: 'booking',
          text: 'Build an online booking system with availability calendar and reminders.',
          expectedTitle: 'Booking',
        },
        {
          domain: 'crm_erp',
          text: 'Build a CRM / ERP system with lead management and sales pipeline.',
          expectedTitle: 'CRM / ERP system',
        },
        {
          domain: 'portfolio',
          text: 'Build a personal portfolio website with case studies and project showcase.',
          expectedTitle: 'Project showcase',
        },
        {
          domain: 'api_backend',
          text: 'Build a REST API backend service with endpoints, webhooks, and PostgreSQL database.',
          expectedTitle: 'API / Backend system',
        },
        {
          domain: 'ai_app',
          text: 'Build an AI-powered application with LLM integration, AI chatbot, and semantic search.',
          expectedTitle: 'AI application',
        },
      ];

      for (const tc of domainInputs) {
        const items = toReviewItems(analyse(tc.text));
        expect(items.some((i) => i.domain === tc.domain)).toBe(true);
        const questions = buildClientQuestions(items, {});
        const brief = synthesizeDraftBrief(items, questions);
        expect(brief).toContain(tc.expectedTitle);
      }

      // Unknown domain (Telehealth) must NOT be forced into one of the 10 domains
      const unknownText =
        'Build a telehealth portal with video consultations, e-prescriptions, and HIPAA compliance. Budget $15,000. Launch in 8 weeks.';
      const unknownItems = toReviewItems(analyse(unknownText));
      const portal = unknownItems.find((i) => i.title === 'Telehealth portal')!;
      expect(portal.domain).toBeUndefined();
      const brief = synthesizeDraftBrief(unknownItems, buildClientQuestions(unknownItems, {}));
      expect(brief).not.toContain('Detected Scope Domain(s):');
      expect(brief).toContain('Telehealth portal');
      expect(brief).toContain('Video consultations');
      expect(brief).toContain('$15,000');
      expect(brief).toContain('8 weeks');
    });

    it('renders parent-child hierarchy, suppresses subsumed duplicates, keeps contradictions visible, and preserves source items', () => {
      const text = [
        'Build an online store with shopping cart and checkout.',
        'We need a dashboard. Specifically, build an admin dashboard with user management.',
        'Include blog. No blog needed.',
        'Out of scope: Mobile app.',
      ].join('\n');

      const items = toReviewItems(analyse(text));
      const questions = buildClientQuestions(items, {});
      const brief = synthesizeDraftBrief(items, questions);

      // Parent-child indentation in brief
      expect(brief).toContain('- Deliverable: Online store');
      expect(brief).toContain('  - Feature: Shopping cart');
      expect(brief).toContain('  - Feature: Checkout');
      expect(brief).toContain('- Deliverable: Admin dashboard');
      expect(brief).toContain('  - Feature: User management');

      // Subsumed generic Dashboard is NOT duplicated as a separate top-level bullet in Confirmed Scope
      const confirmedSection = brief.split('2. Explicit Exclusions')[0];
      expect(confirmedSection).toContain('Admin dashboard');
      expect(confirmedSection).not.toContain('- Deliverable: Dashboard — based on "dashboard"');
      // Underlying Dashboard item still preserved in ReviewItem[]
      expect(items.find((i) => i.title === 'Dashboard')?.subsumedById).toBeDefined();

      // Contradiction kept visible under Unclear without choosing a side
      const unclearSection = brief.split('3. Unclear Requirements')[1].split('4. Missing Information')[0];
      expect(unclearSection).toContain('[Contradiction — do not assume]');
      expect(unclearSection).toContain('Blog');
      expect(unclearSection).toContain('Excluded: Blog');

      // Exclusion preserved
      expect(brief).toContain('Excluded: Mobile app');
    });
  });

  describe('B. Deliverables Checklist integration', () => {
    it('builds hierarchical parent-child checklist, omits subsumed duplicates/exclusions/constraints/missing, and persists checked state', () => {
      const text = [
        'Build an online store with shopping cart and checkout.',
        'We need a dashboard. Specifically, build an admin dashboard with user management.',
        'Build a telehealth portal with video consultations.',
        'Maybe add dark mode.',
        'No live chat needed.',
        'Budget is $20,000 and launch in 10 weeks.',
      ].join('\n');

      const items = toReviewItems(analyse(text));
      const store = items.find((i) => i.title === 'Online store')!;
      const cart = items.find((i) => i.title === 'Shopping cart')!;
      const admin = items.find((i) => i.title === 'Admin dashboard')!;
      const userMgmt = items.find((i) => i.title === 'User management')!;
      const portal = items.find((i) => i.title === 'Telehealth portal')!;
      const video = items.find((i) => i.title.toLowerCase() === 'video consultations')!;

      const checkedIds: Record<string, boolean> = {
        [store.id]: true,
        [cart.id]: true,
        [video.id]: true,
      };

      const { deliverables, exclusions } = buildChecklist(items, checkedIds);

      // Parents and child tasks present with hierarchy metadata and preserved check state
      expect(deliverables.find((d) => d.id === store.id)?.isChildTask).toBeUndefined();
      expect(deliverables.find((d) => d.id === store.id)?.checked).toBe(true);
      const cartTask = deliverables.find((d) => d.id === cart.id);
      expect(cartTask?.isChildTask).toBe(true);
      expect(cartTask?.parentId).toBe(store.id);
      expect(cartTask?.parentTitle).toBe('Online store');
      expect(cartTask?.checked).toBe(true);

      const userMgmtTask = deliverables.find((d) => d.id === userMgmt.id);
      expect(userMgmtTask?.isChildTask).toBe(true);
      expect(userMgmtTask?.parentId).toBe(admin.id);

      // Unknown-domain parent & child deliverable included
      expect(deliverables.find((d) => d.id === portal.id)).toBeDefined();
      const videoTask = deliverables.find((d) => d.id === video.id);
      expect(videoTask?.isChildTask).toBe(true);
      expect(videoTask?.checked).toBe(true);

      // Subsumed generic Dashboard NOT duplicated in checklist (underlying item still intact)
      expect(deliverables.some((d) => d.title === 'Dashboard')).toBe(false);
      expect(items.some((i) => i.title === 'Dashboard')).toBe(true);

      // Exclusions, Unclear, Missing, Budget, Timeline never appear in deliverables
      expect(deliverables.some((d) => d.category === 'Exclusion')).toBe(false);
      expect(deliverables.some((d) => d.category === 'Budget' || d.category === 'Timeline')).toBe(false);
      expect(deliverables.some((d) => /dark mode/i.test(d.title))).toBe(false);
      expect(exclusions.some((e) => e.title === 'Excluded: Live chat')).toBe(true);

      // Persistence & restoration round-trip preserves checked state & relationships
      const project = makePhase3Project(text, {
        reviewItems: items,
        checkedDeliverables: checkedIds,
      });
      const serialized = serializeScopeProject(project);
      const row: ProjectRow = {
        id: project.id,
        user_id: 'user-1',
        title: serialized.title,
        source: serialized.source,
        project_data: JSON.parse(JSON.stringify(serialized)),
        created_at: project.createdAt,
        updated_at: project.updatedAt,
      };
      const restored = deserializeProjectRow(row);
      const restoredChecklist = buildChecklist(restored.reviewItems, restored.checkedDeliverables);
      expect(restoredChecklist.deliverables.find((d) => d.id === cart.id)?.checked).toBe(true);
      expect(restoredChecklist.deliverables.find((d) => d.id === video.id)?.parentId).toBe(portal.id);

      // Copy formatting indents child tasks
      const copyOut = formatFullCopyOutput(
        'PROJECT BRIEF',
        restoredChecklist.deliverables,
        restoredChecklist.exclusions,
        []
      );
      expect(copyOut).toContain('  - [x] Shopping cart');
    });
  });

  describe('C. Clarification Questions improvements', () => {
    it('generates neutral deduplicated contradiction questions, skips confirmed/excluded/subsumed duplicates, and handles unclear constraints/sections', () => {
      const text = [
        'Build an online store with shopping cart.',
        'Include blog. No blog needed.',
        'Budget is around $5,000.',
        'Launch soon.',
        'Optional:\n- Dark mode',
        'No HIPAA compliance needed.',
      ].join('\n');

      const items = toReviewItems(analyse(text));
      const questions = buildClientQuestions(items, {});

      // Confirmed (Online store, Shopping cart) and Excluded (HIPAA compliance) do not generate questions
      expect(questions.some((q) => /online store|shopping cart/i.test(q.title))).toBe(false);
      expect(questions.some((q) => /hipaa/i.test(q.title))).toBe(false);

      // Contradiction on Blog generates ONE neutral High-priority question presenting both sides
      const blogQuestions = questions.filter((q) => /blog/i.test(q.title));
      expect(blogQuestions).toHaveLength(1);
      expect(blogQuestions[0].priority).toBe('High');
      expect(blogQuestions[0].isContradiction).toBe(true);
      expect(blogQuestions[0].question.toLowerCase()).toContain('included in or excluded');

      // Budget & Timeline ambiguity
      const budgetQ = questions.find((q) => q.category === 'Budget');
      expect(budgetQ?.priority).toBe('High');
      expect(budgetQ?.question.toLowerCase()).toContain('budget');

      const timelineQ = questions.find((q) => q.category === 'Timeline');
      expect(timelineQ?.priority).toBe('High');
      expect(timelineQ?.question.toLowerCase()).toContain('date or timeframe');

      // Optional section generates Medium-priority non-mandatory question
      const optionalQ = questions.find((q) => /dark mode/i.test(q.title));
      expect(optionalQ?.priority).toBe('Medium');
      expect(optionalQ?.question).toContain('Optional');

      // Missing decisions (Content owner, Definition of done) still generate High questions
      expect(questions.some((q) => q.title === 'Content owner' && q.priority === 'High')).toBe(true);
      expect(questions.some((q) => q.title === 'Definition of done' && q.priority === 'High')).toBe(true);

      // Subsumed Unclear duplicate does not emit duplicate questions
      const subText =
        'Maybe add product search. Maybe add advanced product search with filters.';
      const subItems = toReviewItems(analyse(subText));
      const subQuestions = buildClientQuestions(subItems, {});
      const searchQs = subQuestions.filter((q) => /search/i.test(q.title));
      expect(searchQs).toHaveLength(1);
      expect(searchQs[0].title.toLowerCase()).toContain('advanced product search');
    });
  });

  describe('D. Relationships, editing, removal, duplication & data integrity', () => {
    it('remaps relationship IDs on idPrefix, normalizes missing/cyclic IDs, revalidates edits safely, and handles remove/delete/duplicate', () => {
      const text =
        'Build an online store with shopping cart. We need a dashboard. Specifically, build an admin dashboard. Include blog. No blog.';
      const prefixed = toReviewItems(analyse(text), { idPrefix: 'v2' });
      const activeMap = buildActiveItemMap(prefixed);

      // No dangling IDs after idPrefix remapping
      const cart = prefixed.find((i) => i.title === 'Shopping cart')!;
      const store = prefixed.find((i) => i.title === 'Online store')!;
      expect(cart.parentId).toBe(store.id);
      expect(store.childIds).toContain(cart.id);
      expect(getActiveParent(cart, activeMap)?.id).toBe(store.id);

      const dash = prefixed.find((i) => i.title === 'Dashboard')!;
      const admin = prefixed.find((i) => i.title === 'Admin dashboard')!;
      expect(dash.subsumedById).toBe(admin.id);
      expect(admin.subsumesIds).toContain(dash.id);
      expect(getActiveSubsumer(dash, activeMap)?.id).toBe(admin.id);

      const blog = prefixed.find((i) => i.title === 'Blog')!;
      expect(getActiveConflicts(blog, activeMap).length).toBeGreaterThan(0);

      // Removing specific Admin dashboard unsuppresses generic Dashboard while preserving restoreability
      const afterRemove = removeReviewItemSafely(prefixed, admin.id);
      const mapAfterRemove = buildActiveItemMap(afterRemove);
      expect(getActiveSubsumer(dash, mapAfterRemove)).toBeUndefined();

      // Permanent delete cleans reciprocal links cleanly
      const afterDelete = deleteReviewItemAndNormalize(prefixed, admin.id);
      expect(afterDelete.find((i) => i.id === dash.id)?.subsumedById).toBeUndefined();

      // Manual edit changing category to Exclusion unlinks parentId, preserves ID & evidence
      const originalQuote = cart.evidence!.quote;
      const afterEdit = applyEditToReviewItems(prefixed, cart.id, {
        title: 'Excluded: Shopping cart',
        category: 'Exclusion',
        label: 'Confirmed',
        note: 'Client dropped cart',
      });
      const editedCart = afterEdit.find((i) => i.id === cart.id)!;
      expect(editedCart.evidence?.quote).toBe(originalQuote);
      expect(editedCart.parentId).toBeUndefined();
      expect(afterEdit.find((i) => i.id === store.id)?.childIds ?? []).not.toContain(cart.id);

      // Manual edit on conflicting item changing title preserves contradiction link
      const afterConflictEdit = applyEditToReviewItems(prefixed, blog.id, {
        title: 'Company blog',
        category: 'Feature',
        label: 'Unclear',
        note: 'Confirming with client',
      });
      const editedBlog = afterConflictEdit.find((i) => i.id === blog.id)!;
      expect((editedBlog.conflictWithIds?.length ?? 0)).toBeGreaterThan(0);

      // Cycle prevention in normalizeReviewItemRelationships
      const cyclic: ReviewItem[] = [
        {
          id: 'a',
          category: 'Deliverable',
          label: 'Confirmed',
          title: 'A',
          status: 'pending',
          parentId: 'b',
          subsumedById: 'b',
        },
        {
          id: 'b',
          category: 'Feature',
          label: 'Confirmed',
          title: 'B',
          status: 'pending',
          parentId: 'a',
          subsumedById: 'a',
        },
      ];
      const normalized = normalizeReviewItemRelationships(cyclic);
      expect(
        normalized.every((i) => {
          const seen = new Set<string>();
          let cur: ReviewItem | undefined = i;
          while (cur?.parentId) {
            if (seen.has(cur.parentId)) return false;
            seen.add(cur.parentId);
            cur = normalized.find((x) => x.id === cur!.parentId);
          }
          return true;
        })
      ).toBe(true);

      // Project duplication remaps all relationship IDs cleanly
      const project = makePhase3Project(text, { reviewItems: prefixed });
      const dup = cloneScopeProjectForDuplicate(project, {
        newId: '22222222-2222-4222-8222-222222222222',
      });
      const dupMap = new Map(dup.reviewItems.map((i) => [i.id, i]));
      for (const item of dup.reviewItems) {
        if (item.parentId) expect(dupMap.has(item.parentId)).toBe(true);
        if (item.subsumedById) expect(dupMap.has(item.subsumedById)).toBe(true);
        for (const cid of item.childIds ?? []) expect(dupMap.has(cid)).toBe(true);
        for (const gid of item.subsumesIds ?? []) expect(dupMap.has(gid)).toBe(true);
        for (const xid of item.conflictWithIds ?? []) expect(dupMap.has(xid)).toBe(true);
      }

      // Snapshot immutability freezes relationship arrays
      const snap = project.versions![0];
      const snapStore = snap.items.find((i) => i.title === 'Online store')!;
      expect(Object.isFrozen(snapStore.childIds)).toBe(true);
    });
  });

  describe('E & F. Version History, Version Diff & Client Reply Re-analysis', () => {
    it('detects domain, parent-child, subsumption, contradiction, budget, and timeline diffs without false diffs on legacy snapshots', () => {
      const v1 = createImmutableVersion({
        versionNumber: 1,
        sourceText:
          'We need a dashboard and checkout. Budget is $5,000. Launch in 4 weeks.',
        origin: 'initial_request',
        items: toReviewItems(
          analyse(
            'We need a dashboard and checkout. Budget is $5,000. Launch in 4 weeks.'
          ),
          { sourceOrigin: 'initial_request', sourceVersionNumber: 1 }
        ),
      });

      const v2 = createImmutableVersion({
        versionNumber: 2,
        sourceText:
          'Build an online store with checkout. We need a dashboard. Specifically, build an admin dashboard. Budget is $8,000. Launch in 6 weeks.',
        origin: 'client_reply',
        items: toReviewItems(
          analyse(
            'Build an online store with checkout. We need a dashboard. Specifically, build an admin dashboard. Budget is $8,000. Launch in 6 weeks.'
          ),
          { sourceOrigin: 'client_reply', sourceVersionNumber: 2, idPrefix: 'v2' }
        ),
      });

      const diff = compareVersions(v1, v2);
      expect(diff.domainChanges.length).toBeGreaterThan(0);
      expect(diff.relationshipChanges.length).toBeGreaterThan(0);
      expect(diff.subsumptionChanges.length).toBeGreaterThan(0);
      expect(diff.budgetChanges.length).toBeGreaterThan(0);
      expect(diff.timelineChanges.length).toBeGreaterThan(0);

      // Legacy snapshot lacking Engine 2.0 optional fields must NOT produce false diffs on unchanged items
      const legacyV1 = createImmutableVersion({
        versionNumber: 1,
        sourceText: 'Build a website.',
        origin: 'initial_request',
        items: [
          {
            id: 'Website-8',
            category: 'Deliverable',
            label: 'Confirmed',
            title: 'Website',
            status: 'pending',
            evidence: {
              quote: 'Build a website',
              start: 0,
              end: 15,
              sentence: 'Build a website.',
            },
          },
        ],
      });
      const modernV2 = createImmutableVersion({
        versionNumber: 2,
        sourceText: 'Build a website.',
        origin: 'client_reply',
        items: toReviewItems(analyse('Build a website.'), {
          sourceOrigin: 'client_reply',
          sourceVersionNumber: 2,
          idPrefix: 'v2',
        }),
      });
      const legacyDiff = compareVersions(legacyV1, modernV2);
      expect(legacyDiff.unchanged.map((e) => e.title)).toContain('Website');
      expect(legacyDiff.changed).toHaveLength(0);
    });

    it('re-analyses client reply to resolve contradiction, confirm unclear items, add new child tasks, and ignore conversational prose', () => {
      const initial =
        'Hi team, build an online store. Maybe add checkout. Include blog. No blog needed.';
      const project = makePhase3Project(initial);

      const replyText = [
        'Thanks for sending the questions! Looking forward to hearing from you.',
        'Yes, definitely include checkout and shopping cart.',
        'Also include a blog.',
      ].join('\n');

      const replyRes = analyzeClientReply(project, replyText);
      expect(replyRes.ok).toBe(true);
      if (!replyRes.ok) return;

      // Conversational prose not extracted as requirements
      expect(
        replyRes.newVersion.items.some((i) => /thanks|looking forward/i.test(i.title))
      ).toBe(false);

      // Resolve contradiction on Blog cleanly via use_reply
      let proposal = replyRes.proposal;
      for (const ch of proposal.changes) {
        if (ch.entry.kind === 'conflict') {
          proposal = setProposalConflictResolution(proposal, ch.id, 'use_reply');
        }
      }

      const applied = applyApprovedReplyProposal({
        ...replyRes.nextProject,
        pendingReplyProposal: proposal,
      });
      expect(applied.ok).toBe(true);
      if (!applied.ok) return;

      const updated = applied.nextProject;
      // Original text and v1 remain immutable and unchanged
      expect(updated.rawInput).toBe(initial);
      expect(updated.versions?.[0].sourceText).toBe(initial);
      expect(updated.versions).toHaveLength(2);

      // Shopping cart added and linked under Online store; Checkout confirmed; Blog resolved to Confirmed
      const store = updated.reviewItems.find((i) => i.title === 'Online store')!;
      const cart = updated.reviewItems.find((i) => i.title === 'Shopping cart')!;
      const checkout = updated.reviewItems.find((i) => i.title === 'Checkout')!;
      const blogItems = updated.reviewItems.filter((i) => /blog/i.test(i.title));
      expect(cart.parentId).toBe(store.id);
      expect(checkout.label).toBe('Confirmed');
      expect(blogItems.some((b) => b.label === 'Confirmed' && b.category === 'Feature')).toBe(true);
    });
  });

  describe('G. PDF Export & Minimal UI Integration', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('generates PDF with all 7 sections, hierarchy, subsumption suppression, contradictions, budget/timeline, and zero internal IDs', () => {
      const text = [
        'Build an online store with shopping cart and checkout.',
        'We need a dashboard. Specifically, build an admin dashboard with user management.',
        'Build a telehealth portal with video consultations.',
        'Include blog. No blog needed.',
        'Out of scope: Mobile app.',
        'Budget is $15,000 and launch in 8 weeks.',
      ].join('\n');

      const project = makePhase3Project(text);
      const data = extractPdfBriefData(project, {
        generatedAt: '2026-12-08T12:00:00.000Z',
        freelancerName: 'Alex Mercer',
      });

      expect(data.domains).toContain('E-commerce');
      expect(data.domains).toContain('Admin Dashboard');
      // Subsumed generic Dashboard omitted from confirmed & deliverables
      expect(data.confirmed.some((c) => c.title === 'Dashboard')).toBe(false);
      expect(data.deliverables.some((d) => d.title === 'Dashboard')).toBe(false);
      // Child indentation preserved
      expect(data.confirmed.some((c) => c.title === 'Shopping cart' && c.indentLevel === 1)).toBe(true);
      expect(data.deliverables.some((d) => d.title === 'Shopping cart' && d.isChildTask)).toBe(true);
      // Contradictions highlighted
      expect(data.unclear.some((u) => u.isContradiction)).toBe(true);
      expect(data.risksAndDependencies.some((r) => /contradiction/i.test(r.title))).toBe(true);
      // Budget & Timeline constraints included
      expect(data.constraints.some((c) => c.aspect === 'Budget')).toBe(true);
      expect(data.constraints.some((c) => c.aspect === 'Timeline')).toBe(true);
      // Exclusions preserved
      expect(data.exclusions.some((e) => e.title === 'Excluded: Mobile app')).toBe(true);
      // Neutral contradiction question present
      expect(data.questions.some((q) => q.isContradiction)).toBe(true);

      const pdf = generateProjectBriefPdf(project, {
        generatedAt: '2026-12-08T12:00:00.000Z',
      });
      expect(pdf.pageCount).toBeGreaterThanOrEqual(2);
      expect(String.fromCharCode(...pdf.bytes.slice(0, 5))).toBe('%PDF-');

      // Direct download still triggers cleanly
      const createObjectURL = vi.fn().mockReturnValue('blob:scopewise/p3-pdf');
      const revokeObjectURL = vi.fn();
      const click = vi.fn();
      vi.stubGlobal('document', {
        body: { appendChild: vi.fn(), removeChild: vi.fn() },
        createElement: vi.fn().mockReturnValue({
          href: '',
          download: '',
          rel: '',
          style: {},
          click,
        }),
      });
      vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
      downloadProjectBriefPdf(project);
      expect(click).toHaveBeenCalledTimes(1);

      // Minimal UI renders relationship cues without exposing internal IDs
      const storeItem = project.reviewItems.find((i) => i.title === 'Online store')!;
      const cartItem = project.reviewItems.find((i) => i.title === 'Shopping cart')!;
      const cardHtml = renderToStaticMarkup(
        createElement(ReviewItemCard, {
          item: cartItem,
          isSelected: false,
          onSelect: () => undefined,
          onToggleAccept: () => undefined,
          onSaveEdit: () => undefined,
          onRemove: () => undefined,
          onRestore: () => undefined,
          parentTitle: storeItem.title,
        })
      );
      expect(cardHtml).toContain('Part of:');
      expect(cardHtml).toContain('Online store');
      expect(cardHtml).not.toContain(storeItem.id);

      const briefPanelHtml = renderToStaticMarkup(
        createElement(BriefOutputPanel, {
          mode: 'brief',
          items: project.reviewItems,
          briefText: synthesizeDraftBrief(project.reviewItems, data.questions),
          isBriefManuallyEdited: false,
          onChangeBriefText: () => undefined,
          onResetBriefText: () => undefined,
          deliverables: data.deliverables,
          exclusions: data.exclusions.map((e) => ({
            id: e.id,
            title: e.title,
            category: 'Exclusion' as const,
            quote: e.evidenceQuote ?? undefined,
            accepted: false,
            checked: false,
            isExclusion: true,
          })),
          onToggleChecklistItem: () => undefined,
          questions: data.questions,
          onUpdateQuestion: () => undefined,
          onCopyAll: () => undefined,
          onCopyQuestionsOnly: () => undefined,
          copyState: 'idle',
        })
      );
      expect(briefPanelHtml).toContain('E-commerce');

      const versionPanelHtml = renderToStaticMarkup(
        createElement(VersionHistoryPanel, { project })
      );
      expect(versionPanelHtml).toContain('Version History');
    });
  });
});
