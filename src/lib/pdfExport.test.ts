import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BriefOutputPanel } from '../components/BriefOutputPanel';
import { TopBar } from '../components/TopBar';
import { analyse } from '../engine/analyse';
import {
  buildChecklist,
  buildClientQuestions,
  SAMPLE_REQUEST,
  synthesizeDraftBrief,
  toReviewItems,
} from './briefBuilder';
import {
  buildPdfFilename,
  downloadProjectBriefPdf,
  extractPdfBriefData,
  generateProjectBriefPdf,
  sanitizeMultilinePdfText,
  sanitizePdfText,
} from './pdfExport';
import { createImmutableVersion, type ScopeProject } from './projects';
import {
  detectVagueTermForItem,
  getVagueTermSuggestions,
  selectVagueInterpretation,
} from './vagueTermTranslator';

function makeProject(params: {
  id: string;
  title: string;
  text: string;
  vagueInterpretations?: boolean;
  manualBriefText?: string | null;
  checkedFirstConfirmed?: boolean;
  extraItems?: ScopeProject['reviewItems'];
}): ScopeProject {
  const results = analyse(params.text);
  const baseItems = toReviewItems(results, {
    sourceOrigin: 'initial_request',
    sourceVersionNumber: 1,
  });
  const reviewItems = [...baseItems, ...(params.extraItems ?? [])];

  // Mark first confirmed item accepted to verify accepted counts
  let acceptedOne = false;
  const itemsWithAcceptance = reviewItems.map((item) => {
    if (!acceptedOne && item.label === 'Confirmed' && item.category !== 'Exclusion') {
      acceptedOne = true;
      return { ...item, status: 'accepted' as const };
    }
    return item;
  });

  let vagueResolutions: ScopeProject['vagueResolutions'] = {};
  if (params.vagueInterpretations) {
    for (const item of itemsWithAcceptance) {
      if (item.label !== 'Unclear') continue;
      const detected = detectVagueTermForItem(item);
      if (!detected) continue;
      const group = getVagueTermSuggestions(detected.originalTerm);
      if (group && group.options.length > 0) {
        vagueResolutions = selectVagueInterpretation(vagueResolutions, {
          item,
          originalTerm: detected.originalTerm,
          optionId: group.options[0].id,
        });
        break;
      }
    }
  }

  const checkedDeliverables: Record<string, boolean> = {};
  if (params.checkedFirstConfirmed) {
    const firstConfirmed = itemsWithAcceptance.find(
      (i) => i.label === 'Confirmed' && i.category !== 'Exclusion'
    );
    if (firstConfirmed) {
      checkedDeliverables[firstConfirmed.id] = true;
    }
  }

  const now = '2026-12-06T12:00:00.000Z';
  return {
    id: params.id,
    title: params.title,
    source: 'manual',
    rawInput: params.text,
    analysedText: params.text,
    createdAt: now,
    updatedAt: now,
    reviewItems: itemsWithAcceptance,
    checkedDeliverables,
    customQuestions: {},
    manualBriefText: params.manualBriefText ?? null,
    vagueResolutions,
    versions: [
      createImmutableVersion({
        id: `ver-1-${params.id}`,
        versionNumber: 1,
        createdAt: now,
        sourceText: params.text,
        origin: 'initial_request',
        description: 'Initial client request',
        items: itemsWithAcceptance,
        vagueResolutions,
      }),
    ],
    pendingReplyProposal: null,
  };
}

describe('Phase 4C PDF Brief Export', () => {
  it('generates clean, sanitized filenames with version suffix and safe fallbacks', () => {
    expect(buildPdfFilename('Sunrise Bakery Website', 1)).toBe(
      'scopewise-sunrise-bakery-website-v1-brief.pdf'
    );
    expect(buildPdfFilename('Client: "Acme & Co." — Phase 2 🚀', 3)).toBe(
      'scopewise-client-acme-co-phase-2-v3-brief.pdf'
    );
    expect(buildPdfFilename('   ', 2)).toBe('scopewise-project-v2-brief.pdf');
    expect(buildPdfFilename('   ')).toBe('scopewise-project-brief.pdf');

    const veryLong = 'A'.repeat(120);
    const filename = buildPdfFilename(veryLong, 1);
    expect(filename.startsWith('scopewise-')).toBe(true);
    expect(filename.endsWith('-v1-brief.pdf')).toBe(true);
    expect(filename.length).toBeLessThanOrEqual(80);
  });

  it('normalizes Unicode punctuation and strips unsupported WinAnsi characters cleanly', () => {
    const raw = '“Modern” site — fast & clean… • Item 1 🚀';
    const clean = sanitizePdfText(raw);
    expect(clean).toBe('"Modern" site - fast & clean... * Item 1');

    const multiline = 'Line one\r\n\r\n\r\n“Quoted”\tvalue';
    expect(sanitizeMultilinePdfText(multiline)).toBe('Line one\n\n"Quoted" value');
  });

  it('extracts complete structured data from a project without inventing facts', () => {
    const richRequest =
      'Hi, we need a modern 5-page website with a contact form and fast gallery. No online payments. Need it by 20 January.';
    const project = makeProject({
      id: 'proj-sample',
      title: '5-Page Business Website',
      text: richRequest,
      vagueInterpretations: true,
      checkedFirstConfirmed: true,
      manualBriefText: 'Custom edited summary for Sunrise Studio kickoff.',
    });

    const data = extractPdfBriefData(project, {
      generatedAt: '2026-12-06T12:00:00.000Z',
      freelancerName: 'Alex Mercer',
      freelancerEmail: 'alex@studio.test',
    });

    expect(data.projectId).toBe('proj-sample');
    expect(data.projectTitle).toBe('5-Page Business Website');
    expect(data.versionLabel).toBe('v1');
    expect(data.preparedBy).toBe('Alex Mercer (alex@studio.test)');
    expect(data.hasCustomManualBrief).toBe(true);
    expect(data.manualBriefSummary).toBe('Custom edited summary for Sunrise Studio kickoff.');
    expect(data.confirmed.length).toBeGreaterThan(0);
    expect(data.exclusions.length).toBeGreaterThan(0);
    expect(data.unclear.length).toBeGreaterThan(0);
    expect(data.questions.length).toBeGreaterThan(0);
    expect(data.assumptions.length).toBeGreaterThan(0);
    expect(data.counts.accepted).toBe(1);
    expect(data.counts.deliverablesChecked).toBe(1);
    expect(data.risksAndDependencies.length).toBeGreaterThan(0);

    // Ensure non-edited manualBriefText matching synthesized brief does not duplicate
    const questions = buildClientQuestions(project.reviewItems, project.customQuestions);
    const synthesized = synthesizeDraftBrief(
      project.reviewItems,
      questions,
      project.vagueResolutions
    );
    const syncedData = extractPdfBriefData({
      ...project,
      manualBriefText: synthesized,
    });
    expect(syncedData.hasCustomManualBrief).toBe(false);
    expect(syncedData.manualBriefSummary).toBeNull();
  });

  it('generates a valid multi-page A4 PDF binary for real project data', () => {
    const project = makeProject({
      id: 'proj-pdf-1',
      title: 'Northstar Bakery — E-commerce & Contact Portal',
      text: SAMPLE_REQUEST,
      vagueInterpretations: true,
      checkedFirstConfirmed: true,
    });

    const result = generateProjectBriefPdf(project, {
      generatedAt: '2026-12-06T12:00:00.000Z',
      freelancerName: 'Northstar Studio',
    });

    expect(result.filename).toBe(
      'scopewise-northstar-bakery-e-commerce-contact-portal-v1-brief.pdf'
    );
    expect(result.pageCount).toBeGreaterThanOrEqual(2);
    expect(result.blob.type).toBe('application/pdf');
    expect(result.blob.size).toBeGreaterThan(2000);

    // Verify authentic PDF header: "%PDF-"
    const header = String.fromCharCode(...result.bytes.slice(0, 5));
    expect(header).toBe('%PDF-');
  });

  it('handles empty or minimal projects gracefully without inventing scope items', () => {
    const emptyProject: ScopeProject = {
      id: 'proj-empty',
      title: 'Minimal Inquiry',
      source: 'manual',
      rawInput: '',
      analysedText: '',
      createdAt: '2026-12-06T12:00:00.000Z',
      updatedAt: '2026-12-06T12:00:00.000Z',
      reviewItems: [],
      checkedDeliverables: {},
      customQuestions: {},
      manualBriefText: null,
      vagueResolutions: {},
      versions: [],
      pendingReplyProposal: null,
    };

    const result = generateProjectBriefPdf(emptyProject, {
      generatedAt: '2026-12-06T12:00:00.000Z',
    });

    expect(result.data.confirmed).toEqual([]);
    expect(result.data.unclear).toEqual([]);
    expect(result.data.missing).toEqual([]);
    expect(result.data.exclusions).toEqual([]);
    expect(result.data.questions).toEqual([]);
    expect(result.data.risksAndDependencies).toEqual([]);
    expect(result.pageCount).toBeGreaterThanOrEqual(2);
    expect(String.fromCharCode(...result.bytes.slice(0, 5))).toBe('%PDF-');
  });

  it('paginates multi-page requests, long requirements, and special characters cleanly', () => {
    const longParagraph = Array.from({ length: 18 }, (_, i) =>
      `Requirement ${i + 1}: Build responsive module “Alpha-${i + 1}” with clean navigation, WCAG AA contrast, and structured API handoff — client will supply final copy & photography.`
    ).join('\n');

    const extraItems: ScopeProject['reviewItems'] = Array.from({ length: 16 }, (_, idx) => ({
      id: `extra-req-${idx}`,
      category: idx % 3 === 0 ? 'Feature' : idx % 3 === 1 ? 'Timeline' : 'Exclusion',
      label: idx % 3 === 2 ? 'Confirmed' : idx % 2 === 0 ? 'Confirmed' : 'Unclear',
      title: `Deliverable Module #${idx + 1} — “Custom Integration & QA Verification”`,
      note:
        idx % 2 === 1
          ? 'Exact webhook payload and retry behavior still need client clarification.'
          : undefined,
      evidence: {
        quote: `Module #${idx + 1} requested by client on Dec 6`,
        sentence: `Requirement: Module #${idx + 1} requested by client on Dec 6.`,
        start: 0,
        end: 10,
      },
      status: idx % 4 === 0 ? 'accepted' : 'pending',
    }));

    const longProject = makeProject({
      id: 'proj-long',
      title:
        'Enterprise Client Portal Redesign & Multi-Region Booking Platform — “Phase 1 & Phase 2” Scope Review',
      text: `${SAMPLE_REQUEST}\n\n${longParagraph}`,
      vagueInterpretations: true,
      extraItems,
    });
    longProject.sourceMeta = {
      sender: 'vp.product@enterprise-client-example.com',
      subject: 'RE: Enterprise Client Portal Redesign & Multi-Region Booking Platform Discovery Notes (Urgent Review)',
    };

    const result = generateProjectBriefPdf(longProject, {
      generatedAt: '2026-12-06T12:00:00.000Z',
      freelancerName: 'Alex Mercer',
      freelancerEmail: 'alex@northstar-digital-studio.test',
    });

    expect(result.pageCount).toBeGreaterThanOrEqual(3);
    expect(result.pageCount).not.toBe(9);
    expect(result.bytes.byteLength).toBeGreaterThan(4000);
    expect(String.fromCharCode(...result.bytes.slice(0, 5))).toBe('%PDF-');
  });

  it('maintains strict project isolation across independent project exports', () => {
    const projectA = makeProject({
      id: 'proj-a',
      title: 'Alpha Bakery Site',
      text: 'Build a 5-page website with a contact form. No online payments. Need it by 20 January.',
    });
    const projectB = makeProject({
      id: 'proj-b',
      title: 'Beta Dental Clinic Portal',
      text: 'Build a mobile booking app with patient intake forms and Stripe payments.',
    });

    const pdfA = generateProjectBriefPdf(projectA, {
      generatedAt: '2026-12-06T12:00:00.000Z',
    });
    const pdfB = generateProjectBriefPdf(projectB, {
      generatedAt: '2026-12-06T12:00:00.000Z',
    });

    expect(pdfA.data.projectId).toBe('proj-a');
    expect(pdfA.data.projectTitle).toBe('Alpha Bakery Site');
    expect(pdfA.data.originalRequestText).not.toContain('Dental');
    expect(pdfA.data.originalRequestText).not.toContain('Stripe');

    expect(pdfB.data.projectId).toBe('proj-b');
    expect(pdfB.data.projectTitle).toBe('Beta Dental Clinic Portal');
    expect(pdfB.data.originalRequestText).not.toContain('Bakery');
    expect(pdfB.data.originalRequestText).not.toContain('20 January');
  });

  it('uses smart email project name and preserves original source metadata and edited titles in generated PDFs', () => {
    const emailBody =
      'Hello, we want an e-commerce store to sell products online with shopping cart and contact form.';
    const gmailProject = makeProject({
      id: 'proj-gmail-pdf',
      title: 'E-commerce Website Development',
      text: emailBody,
    });
    gmailProject.source = 'gmail';
    gmailProject.sourceMeta = {
      sender: 'founder@acmeshop.test',
      subject: '(No subject)',
      label: 'ScopeWise',
      messageId: 'msg_pdf_1',
    };

    const generated = generateProjectBriefPdf(gmailProject, {
      generatedAt: '2026-12-07T12:00:00.000Z',
    });

    expect(generated.data.projectTitle).toBe('E-commerce Website Development');
    expect(generated.data.sourceDetail).toBe(
      'From founder@acmeshop.test · Subject: (No subject)'
    );
    expect(generated.filename).toBe(
      'scopewise-e-commerce-website-development-v1-brief.pdf'
    );
    expect(String.fromCharCode(...generated.bytes.slice(0, 5))).toBe('%PDF-');

    // User renames project manually -> PDF regeneration uses edited title, never overwrites it
    const renamedProject: ScopeProject = {
      ...gmailProject,
      title: 'Acme Shop Launch Scope',
    };
    const regenerated = generateProjectBriefPdf(renamedProject, {
      generatedAt: '2026-12-07T12:00:00.000Z',
    });
    expect(regenerated.data.projectTitle).toBe('Acme Shop Launch Scope');
    expect(regenerated.filename).toBe('scopewise-acme-shop-launch-scope-v1-brief.pdf');

    // Malformed legacy title like "No subject)" or "undefined" is never rendered verbatim
    const malformedTitleProject: ScopeProject = {
      ...gmailProject,
      title: 'No subject)',
    };
    const sanitized = extractPdfBriefData(malformedTitleProject);
    expect(sanitized.projectTitle).toBe('E-commerce Website Development');
    expect(sanitized.projectTitle).not.toMatch(/no subject/i);
  });

  it('throws a clear error when attempting to export an invalid or missing project', () => {
    expect(() =>
      generateProjectBriefPdf(null as unknown as ScopeProject)
    ).toThrow(/no active project selected/i);
  });

  describe('Direct PDF download', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('generates and immediately triggers a direct download with meaningful filename and cleans up Blob URL', () => {
      vi.useFakeTimers();

      const project = makeProject({
        id: 'proj-dl-1',
        title: 'Studio Portfolio Refresh',
        text: SAMPLE_REQUEST,
      });

      const createdLinks: Array<{
        href: string;
        download: string;
        rel: string;
        clicked: boolean;
        style: Record<string, string>;
      }> = [];
      const appendChild = vi.fn();
      const removeChild = vi.fn();
      const createObjectURL = vi.fn().mockReturnValue('blob:scopewise/test-pdf-url');
      const revokeObjectURL = vi.fn();

      vi.stubGlobal('document', {
        body: { appendChild, removeChild },
        createElement: vi.fn().mockImplementation((tag: string) => {
          expect(tag).toBe('a');
          const link = {
            href: '',
            download: '',
            rel: '',
            clicked: false,
            style: {} as Record<string, string>,
            click() {
              this.clicked = true;
            },
          };
          createdLinks.push(link);
          return link;
        }),
      });
      vi.stubGlobal('URL', {
        createObjectURL,
        revokeObjectURL,
      });

      const result = downloadProjectBriefPdf(project, {
        generatedAt: '2026-12-06T12:00:00.000Z',
        freelancerName: 'Alex Mercer',
        freelancerEmail: 'alex@studio.test',
      });

      expect(result.filename).toBe('scopewise-studio-portfolio-refresh-v1-brief.pdf');
      expect(result.data.preparedBy).toBe('Alex Mercer (alex@studio.test)');
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(createObjectURL).toHaveBeenCalledWith(result.blob);
      expect(createdLinks).toHaveLength(1);
      expect(createdLinks[0].href).toBe('blob:scopewise/test-pdf-url');
      expect(createdLinks[0].download).toBe('scopewise-studio-portfolio-refresh-v1-brief.pdf');
      expect(createdLinks[0].clicked).toBe(true);
      expect(appendChild).toHaveBeenCalledTimes(1);
      expect(removeChild).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1000);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:scopewise/test-pdf-url');
    });

    it('cleans up Blob URL immediately if anchor download click fails and surfaces error in non-browser env', () => {
      const project = makeProject({
        id: 'proj-dl-err',
        title: 'Broken Browser Download',
        text: SAMPLE_REQUEST,
      });

      expect(() => downloadProjectBriefPdf(project)).toThrow(
        /Direct PDF download is unavailable/i
      );

      const createObjectURL = vi.fn().mockReturnValue('blob:scopewise/fail-url');
      const revokeObjectURL = vi.fn();

      vi.stubGlobal('document', {
        body: { appendChild: vi.fn(), removeChild: vi.fn() },
        createElement: vi.fn().mockReturnValue({
          href: '',
          download: '',
          rel: '',
          style: {},
          click() {
            throw new Error('Download blocked');
          },
        }),
      });
      vi.stubGlobal('URL', {
        createObjectURL,
        revokeObjectURL,
      });

      expect(() => downloadProjectBriefPdf(project)).toThrow(/Download blocked/);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:scopewise/fail-url');
    });
  });

  it('renders Download PDF triggers and loading/downloaded states in TopBar and BriefOutputPanel', () => {
    const project = makeProject({
      id: 'proj-ui',
      title: 'Studio Portfolio Refresh',
      text: SAMPLE_REQUEST,
    });
    const { deliverables, exclusions } = buildChecklist(
      project.reviewItems,
      project.checkedDeliverables
    );
    const questions = buildClientQuestions(project.reviewItems, project.customQuestions);
    const briefText = synthesizeDraftBrief(project.reviewItems, questions);

    const briefPanelHtml = renderToStaticMarkup(
      createElement(BriefOutputPanel, {
        mode: 'brief',
        items: project.reviewItems,
        briefText,
        isBriefManuallyEdited: false,
        onChangeBriefText: () => undefined,
        onResetBriefText: () => undefined,
        deliverables,
        exclusions,
        onToggleChecklistItem: () => undefined,
        questions,
        onUpdateQuestion: () => undefined,
        onCopyAll: () => undefined,
        onCopyQuestionsOnly: () => undefined,
        onDownloadPdf: () => undefined,
        pdfDownloadStatus: 'idle',
        copyState: 'idle',
      })
    );
    expect(briefPanelHtml).toContain('Download PDF');
    expect(briefPanelHtml).not.toContain('Export PDF');

    const questionsPanelGeneratingHtml = renderToStaticMarkup(
      createElement(BriefOutputPanel, {
        mode: 'questions',
        items: project.reviewItems,
        briefText,
        isBriefManuallyEdited: false,
        onChangeBriefText: () => undefined,
        onResetBriefText: () => undefined,
        deliverables,
        exclusions,
        onToggleChecklistItem: () => undefined,
        questions,
        onUpdateQuestion: () => undefined,
        onCopyAll: () => undefined,
        onCopyQuestionsOnly: () => undefined,
        onDownloadPdf: () => undefined,
        pdfDownloadStatus: 'generating',
        copyState: 'idle',
      })
    );
    expect(questionsPanelGeneratingHtml).toContain('Generating PDF...');
    expect(questionsPanelGeneratingHtml).toContain('disabled=""');
    expect(questionsPanelGeneratingHtml).toContain('aria-busy="true"');

    const topBarIdleHtml = renderToStaticMarkup(
      createElement(TopBar, {
        title: 'Documents',
        subtitle: 'Generated brief',
        activeProjectTitle: project.title,
        hasActiveProject: true,
        onOpenMobileMenu: () => undefined,
        onCopyAll: () => undefined,
        onDownloadPdf: () => undefined,
        pdfDownloadStatus: 'idle',
        onLoadSample: () => undefined,
        copyState: 'idle',
      })
    );
    expect(topBarIdleHtml).toContain('Download PDF');

    const topBarDownloadedHtml = renderToStaticMarkup(
      createElement(TopBar, {
        title: 'Documents',
        subtitle: 'Generated brief',
        activeProjectTitle: project.title,
        hasActiveProject: true,
        onOpenMobileMenu: () => undefined,
        onCopyAll: () => undefined,
        onDownloadPdf: () => undefined,
        pdfDownloadStatus: 'downloaded',
        onLoadSample: () => undefined,
        copyState: 'idle',
      })
    );
    expect(topBarDownloadedHtml).toContain('Downloaded');
  });
});
