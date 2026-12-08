import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  buildChecklist,
  buildClientQuestions,
  synthesizeDraftBrief,
  type ChecklistItem,
  type ClientQuestion,
  type ReviewItem,
} from './briefBuilder';
import {
  buildActiveItemMap,
  getActiveConflicts,
  getActiveDomainLabels,
  getActiveParent,
  getActiveSubsumedItems,
  getActiveSubsumer,
  isItemContradictory,
} from './itemRelationships';
import {
  DEFAULT_EMAIL_PROJECT_TITLE,
  DEFAULT_PROJECT_TITLE,
  deriveSmartEmailProjectTitle,
  formatProjectSourceLabel,
  getProjectVersions,
  type ProjectVersion,
  type ScopeProject,
} from './projects';
import { getSelectedInterpretationText } from './vagueTermTranslator';

export type PdfStatusBadge = 'CONFIRMED' | 'UNCLEAR' | 'MISSING' | 'EXCLUSION';

export interface PdfRequirementEntry {
  id: string;
  title: string;
  category: string;
  badge: PdfStatusBadge;
  reviewStatusLabel: string;
  evidenceQuote: string | null;
  reason: string | null;
  workingAssumption: string | null;
  checked?: boolean;
  indentLevel?: number;
  parentTitle?: string | null;
  coversTitles?: string[];
  isContradiction?: boolean;
  conflictSummary?: string | null;
}

export interface PdfConstraintEntry {
  id: string;
  aspect: string;
  status: PdfStatusBadge;
  summary: string;
  evidenceQuote: string | null;
}

export interface PdfAssumptionEntry {
  id: string;
  term: string;
  assumption: string;
  sourceQuote: string | null;
}

export interface PdfRiskEntry {
  id: string;
  title: string;
  severity: 'High' | 'Medium';
  detail: string;
}

export interface PdfBriefDocumentData {
  projectId: string;
  projectTitle: string;
  generatedAt: string;
  generatedAtDisplay: string;
  versionNumber: number;
  versionLabel: string;
  versionOriginLabel: string;
  sourceLabel: string;
  sourceDetail: string | null;
  preparedBy: string | null;
  domains: string[];
  originalRequestText: string;
  manualBriefSummary: string | null;
  hasCustomManualBrief: boolean;
  confirmed: PdfRequirementEntry[];
  deliverables: ChecklistItem[];
  exclusions: PdfRequirementEntry[];
  unclear: PdfRequirementEntry[];
  missing: PdfRequirementEntry[];
  questions: ClientQuestion[];
  constraints: PdfConstraintEntry[];
  assumptions: PdfAssumptionEntry[];
  risksAndDependencies: PdfRiskEntry[];
  counts: {
    confirmed: number;
    accepted: number;
    deliverablesChecked: number;
    unclear: number;
    missing: number;
    exclusions: number;
    questions: number;
    highPriorityQuestions: number;
    assumptions: number;
  };
}

export interface GeneratePdfOptions {
  generatedAt?: string;
  freelancerName?: string | null;
  freelancerEmail?: string | null;
}

export interface GeneratedPdfResult {
  blob: Blob;
  bytes: Uint8Array;
  filename: string;
  pageCount: number;
  data: PdfBriefDocumentData;
}

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN_X = 18;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const BODY_TOP = 26;
const BODY_BOTTOM = 276;
const FOOTER_Y = 286;

type Rgb = readonly [number, number, number];

const COLORS = {
  navy: [20, 33, 61] as Rgb,
  indigo: [79, 70, 229] as Rgb,
  indigoDark: [55, 48, 163] as Rgb,
  indigoBg: [238, 242, 255] as Rgb,
  indigoBorder: [199, 210, 254] as Rgb,
  textPrimary: [16, 24, 40] as Rgb,
  textSecondary: [71, 84, 103] as Rgb,
  textMuted: [102, 112, 133] as Rgb,
  border: [226, 232, 240] as Rgb,
  surface: [245, 247, 251] as Rgb,
  white: [255, 255, 255] as Rgb,
  confirmedText: [4, 120, 87] as Rgb,
  confirmedBg: [236, 253, 245] as Rgb,
  confirmedBorder: [167, 243, 208] as Rgb,
  unclearText: [180, 83, 9] as Rgb,
  unclearBg: [255, 251, 235] as Rgb,
  unclearBorder: [253, 230, 138] as Rgb,
  missingText: [185, 28, 28] as Rgb,
  missingBg: [254, 242, 242] as Rgb,
  missingBorder: [254, 202, 202] as Rgb,
  exclusionText: [51, 65, 85] as Rgb,
  exclusionBg: [241, 245, 249] as Rgb,
  exclusionBorder: [203, 213, 225] as Rgb,
} as const;

const STATUS_STYLE_MAP: Record<
  PdfStatusBadge,
  { text: Rgb; bg: Rgb; border: Rgb; label: string }
> = {
  CONFIRMED: {
    text: COLORS.confirmedText,
    bg: COLORS.confirmedBg,
    border: COLORS.confirmedBorder,
    label: 'CONFIRMED',
  },
  UNCLEAR: {
    text: COLORS.unclearText,
    bg: COLORS.unclearBg,
    border: COLORS.unclearBorder,
    label: 'UNCLEAR',
  },
  MISSING: {
    text: COLORS.missingText,
    bg: COLORS.missingBg,
    border: COLORS.missingBorder,
    label: 'MISSING',
  },
  EXCLUSION: {
    text: COLORS.exclusionText,
    bg: COLORS.exclusionBg,
    border: COLORS.exclusionBorder,
    label: 'EXCLUSION',
  },
};

/**
 * Normalizes punctuation and strips unsupported control/emoji glyphs so jsPDF's
 * standard WinAnsi font renders clean, unclipped, legible text across platforms.
 */
export function sanitizePdfText(input: string): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Replace remaining characters outside printable ASCII + Latin-1 range cleanly
    .replace(/[^\x0A\x20-\x7E\xA1-\xFF]/g, ' ')
    .replace(/[ ]{2,}/g, ' ')
    .trim();
}

export function sanitizeMultilinePdfText(input: string): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => sanitizePdfText(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildPdfFilename(
  projectTitle: string,
  versionNumber?: number | null
): string {
  const cleaned = sanitizePdfText(projectTitle || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56)
    .replace(/-+$/g, '');

  const base = cleaned || 'project';
  const versionSegment =
    typeof versionNumber === 'number' && Number.isFinite(versionNumber) && versionNumber > 0
      ? `-v${Math.floor(versionNumber)}`
      : '';

  return `scopewise-${base}${versionSegment}-brief.pdf`;
}

function formatReadableDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getLatestVersionMeta(project: ScopeProject): ProjectVersion {
  const versions = getProjectVersions(project);
  return versions[versions.length - 1];
}

function deriveRisksAndDependencies(params: {
  project: ScopeProject;
  confirmed: PdfRequirementEntry[];
  unclear: PdfRequirementEntry[];
  missing: PdfRequirementEntry[];
  assumptions: PdfAssumptionEntry[];
}): PdfRiskEntry[] {
  const { project, confirmed, unclear, missing, assumptions } = params;
  const risks: PdfRiskEntry[] = [];

  if (project.pendingReplyProposal && project.pendingReplyProposal.changes.length > 0) {
    const conflictsCount = project.pendingReplyProposal.diff.counts.conflicts;
    risks.push({
      id: 'risk-pending-reply',
      title: 'Unapplied client reply changes',
      severity: conflictsCount > 0 ? 'High' : 'Medium',
      detail:
        conflictsCount > 0
          ? `A client reply (Version ${project.pendingReplyProposal.targetVersionNumber}) contains ${conflictsCount} conflicting requirement(s) that have not been applied to this brief yet.`
          : `A client reply (Version ${project.pendingReplyProposal.targetVersionNumber}) has pending changes awaiting freelancer approval.`,
    });
  }

  const missingTimeline = missing.find((m) => m.category === 'Timeline');
  if (missingTimeline) {
    risks.push({
      id: 'risk-missing-timeline',
      title: 'No confirmed delivery timeline',
      severity: 'High',
      detail:
        'Delivery schedule and milestone dates were not specified in the client request and must be confirmed before commitment.',
    });
  }

  const missingOwner = missing.find((m) => m.category === 'Content owner');
  if (missingOwner) {
    risks.push({
      id: 'risk-missing-content-owner',
      title: 'Content & asset ownership unconfirmed',
      severity: 'High',
      detail:
        'Copy, imagery, and brand asset ownership is unspecified. Delivery timelines depend on when client materials are supplied.',
    });
  }

  const contradictionRisks = unclear.filter((u) => u.isContradiction);
  for (const item of contradictionRisks) {
    risks.push({
      id: `risk-contradiction-${item.id}`,
      title: `Contradiction requiring confirmation: ${item.title}`,
      severity: 'High',
      detail: item.conflictSummary
        ? sanitizePdfText(item.conflictSummary)
        : item.evidenceQuote
          ? `Conflicting statements detected around "${item.evidenceQuote}". Do not assume until confirmed by client.`
          : `Conflicting statements detected for ${item.title}.`,
    });
  }

  const negatedOrScopeRisks = unclear.filter(
    (u) =>
      !u.isContradiction &&
      (u.reason === 'Negated wording, please review' ||
        u.reason === 'Needs review: scope not assumed')
  );
  for (const item of negatedOrScopeRisks) {
    risks.push({
      id: `risk-unclear-${item.id}`,
      title: `Scope boundary review needed: ${item.title}`,
      severity: 'Medium',
      detail: item.evidenceQuote
        ? `Client phrasing ("${item.evidenceQuote}") contains ${item.reason?.toLowerCase() ?? 'ambiguous scope boundaries'} and requires explicit confirmation.`
        : `Clarification needed for ${item.title} (${item.reason ?? 'ambiguous wording'}).`,
    });
  }

  if (assumptions.length > 0) {
    risks.push({
      id: 'risk-unconfirmed-assumptions',
      title: `${assumptions.length} working assumption${assumptions.length === 1 ? '' : 's'} awaiting sign-off`,
      severity: 'Medium',
      detail:
        'Selected interpretations for vague client terms are working assumptions only and remain unconfirmed until approved by the client.',
    });
  }

  if (confirmed.length === 0 && (unclear.length > 0 || missing.length > 0)) {
    risks.push({
      id: 'risk-no-confirmed-scope',
      title: 'No confirmed scope items locked yet',
      severity: 'High',
      detail:
        'All detected requirements are currently unclear or missing. Discovery sign-off is needed before quoting fixed effort or dates.',
    });
  }

  return risks;
}

/**
 * Extracts strictly isolated, real project data for PDF rendering.
 * Never reads global state or invents requirements, dates, pricing, or approvals.
 */
export function extractPdfBriefData(
  project: ScopeProject,
  options?: GeneratePdfOptions
): PdfBriefDocumentData {
  if (!project || typeof project !== 'object' || !project.id) {
    throw new Error('Cannot export PDF: no active project selected.');
  }

  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const generatedAtDisplay = formatReadableDate(generatedAt);
  const latestVersion = getLatestVersionMeta(project);
  const versionNumber = latestVersion?.versionNumber ?? 1;
  const versionOriginLabel =
    latestVersion?.origin === 'client_reply'
      ? 'Client reply re-analysis'
      : 'Initial client request';

  const activeItems: ReviewItem[] = (project.reviewItems ?? []).filter(
    (item) => item.status !== 'removed'
  );
  const activeById = buildActiveItemMap(project.reviewItems ?? []);
  const domains = getActiveDomainLabels(project.reviewItems ?? []);

  const { deliverables } = buildChecklist(
    project.reviewItems ?? [],
    project.checkedDeliverables ?? {}
  );
  const checkedSet = new Set(
    deliverables.filter((d) => d.checked).map((d) => d.id)
  );

  const questions = buildClientQuestions(
    project.reviewItems ?? [],
    project.customQuestions ?? {}
  );

  const vagueResolutions = project.vagueResolutions ?? {};

  const confirmedCandidates = activeItems.filter((i) => {
    if (i.label !== 'Confirmed' || i.category === 'Exclusion') return false;
    const subsumer = getActiveSubsumer(i, activeById);
    return !(subsumer && subsumer.label === 'Confirmed' && subsumer.category !== 'Exclusion');
  });
  const confirmedIdSet = new Set(confirmedCandidates.map((i) => i.id));
  const confirmedChildrenByParent = new Map<string, ReviewItem[]>();
  const topConfirmed: ReviewItem[] = [];

  for (const item of confirmedCandidates) {
    const parent = getActiveParent(item, activeById);
    if (parent && confirmedIdSet.has(parent.id)) {
      const list = confirmedChildrenByParent.get(parent.id) ?? [];
      list.push(item);
      confirmedChildrenByParent.set(parent.id, list);
    } else {
      topConfirmed.push(item);
    }
  }

  const orderedConfirmed: Array<{ item: ReviewItem; indentLevel: number; parentTitle: string | null }> = [];
  const emittedConfirmedIds = new Set<string>();
  const pushConfirmedTree = (item: ReviewItem, depth: number, parentTitle: string | null) => {
    if (emittedConfirmedIds.has(item.id)) return;
    emittedConfirmedIds.add(item.id);
    orderedConfirmed.push({ item, indentLevel: depth, parentTitle });
    for (const child of confirmedChildrenByParent.get(item.id) ?? []) {
      pushConfirmedTree(child, depth + 1, item.title);
    }
  };
  for (const top of topConfirmed) {
    const externalParent = getActiveParent(top, activeById);
    pushConfirmedTree(top, 0, externalParent ? externalParent.title : null);
  }
  for (const item of confirmedCandidates) {
    if (!emittedConfirmedIds.has(item.id)) {
      pushConfirmedTree(item, 0, null);
    }
  }

  const confirmed: PdfRequirementEntry[] = orderedConfirmed.map(({ item, indentLevel, parentTitle }) => {
    const coversTitles = getActiveSubsumedItems(item, activeById)
      .filter((g) => g.label === 'Confirmed')
      .map((g) => sanitizePdfText(g.title));

    return {
      id: item.id,
      title: sanitizePdfText(item.title),
      category: sanitizePdfText(item.category),
      badge: 'CONFIRMED',
      reviewStatusLabel:
        item.status === 'accepted' ? 'Accepted' : 'Pending freelancer review',
      evidenceQuote: item.evidence?.quote
        ? sanitizePdfText(item.evidence.quote)
        : null,
      reason: item.note ? sanitizePdfText(item.note) : null,
      workingAssumption: null,
      checked: checkedSet.has(item.id),
      indentLevel,
      parentTitle: parentTitle ? sanitizePdfText(parentTitle) : null,
      ...(coversTitles.length > 0 ? { coversTitles: Array.from(new Set(coversTitles)) } : {}),
    };
  });

  const exclusions: PdfRequirementEntry[] = activeItems
    .filter((i) => i.label === 'Confirmed' && i.category === 'Exclusion')
    .map((item) => ({
      id: item.id,
      title: sanitizePdfText(item.title),
      category: 'Exclusion',
      badge: 'EXCLUSION',
      reviewStatusLabel:
        item.status === 'accepted' ? 'Accepted exclusion' : 'Detected exclusion',
      evidenceQuote: item.evidence?.quote
        ? sanitizePdfText(item.evidence.quote)
        : null,
      reason: item.note ? sanitizePdfText(item.note) : null,
      workingAssumption: null,
    }));

  const assumptions: PdfAssumptionEntry[] = [];

  const unclear: PdfRequirementEntry[] = activeItems
    .filter((i) => {
      if (i.label !== 'Unclear') return false;
      const subsumer = getActiveSubsumer(i, activeById);
      return !(subsumer && subsumer.label === 'Unclear');
    })
    .map((item) => {
      const assumptionText = getSelectedInterpretationText(vagueResolutions[item.id]);
      const cleanAssumption = assumptionText ? sanitizePdfText(assumptionText) : null;
      const cleanQuote = item.evidence?.quote
        ? sanitizePdfText(item.evidence.quote)
        : null;
      const parent = getActiveParent(item, activeById);
      const conflicts = getActiveConflicts(item, activeById);
      const isContradiction = isItemContradictory(item, activeById);
      const conflictSummary =
        isContradiction && conflicts.length > 0
          ? `Conflicts with ${conflicts
              .map((c) => `${c.title}${c.evidence?.quote ? ` ("${c.evidence.quote}")` : ''}`)
              .join('; ')}`
          : null;

      if (cleanAssumption) {
        assumptions.push({
          id: item.id,
          term: sanitizePdfText(vagueResolutions[item.id]?.originalTerm ?? item.title),
          assumption: cleanAssumption,
          sourceQuote: cleanQuote,
        });
      }

      return {
        id: item.id,
        title: sanitizePdfText(item.title),
        category: sanitizePdfText(item.category),
        badge: 'UNCLEAR',
        reviewStatusLabel: isContradiction
          ? 'Contradiction — do not assume'
          : item.status === 'accepted'
            ? 'Reviewed'
            : 'Clarification required',
        evidenceQuote: cleanQuote,
        reason: item.note
          ? sanitizePdfText(item.note)
          : 'Ambiguous or unquantified scope language',
        workingAssumption: cleanAssumption,
        parentTitle: parent ? sanitizePdfText(parent.title) : null,
        isContradiction,
        conflictSummary: conflictSummary ? sanitizePdfText(conflictSummary) : null,
      };
    });

  const missing: PdfRequirementEntry[] = activeItems
    .filter((i) => i.label === 'Missing')
    .map((item) => ({
      id: item.id,
      title: sanitizePdfText(item.title),
      category: sanitizePdfText(item.category),
      badge: 'MISSING',
      reviewStatusLabel: 'Not mentioned in request',
      evidenceQuote: null,
      reason: item.note
        ? sanitizePdfText(item.note)
        : 'Required for clear quoting and execution',
      workingAssumption: null,
    }));

  // Constraints, Timeline, Budget, Content Ownership & Definition of Done — strictly from real items
  const constraintCategories = new Set([
    'Timeline',
    'Budget',
    'Content owner',
    'Definition of done',
  ]);
  const constraints: PdfConstraintEntry[] = activeItems
    .filter((i) => constraintCategories.has(i.category))
    .map((item) => {
      const badge: PdfStatusBadge =
        item.label === 'Confirmed'
          ? 'CONFIRMED'
          : item.label === 'Unclear'
            ? 'UNCLEAR'
            : 'MISSING';
      const assumption = getSelectedInterpretationText(vagueResolutions[item.id]);
      const baseSummary =
        item.label === 'Missing'
          ? 'Not specified in client request — requires client confirmation.'
          : item.label === 'Unclear'
            ? assumption
              ? `Unclear (${item.note ?? 'needs clarification'}). Working assumption (unconfirmed): ${assumption}`
              : `Unclear (${item.note ?? 'needs client confirmation'}).`
            : item.evidence?.quote
              ? `Confirmed in request: "${item.evidence.quote}"`
              : item.title;

      return {
        id: item.id,
        aspect: sanitizePdfText(item.category),
        status: badge,
        summary: sanitizePdfText(baseSummary),
        evidenceQuote: item.evidence?.quote
          ? sanitizePdfText(item.evidence.quote)
          : null,
      };
    });

  const generatedBrief = synthesizeDraftBrief(
    project.reviewItems ?? [],
    questions,
    project.vagueResolutions
  );
  const hasCustomManualBrief =
    typeof project.manualBriefText === 'string' &&
    project.manualBriefText.trim().length > 0 &&
    project.manualBriefText.trim() !== generatedBrief.trim();

  const sourceDetailParts: string[] = [];
  if (project.sourceMeta?.sender) {
    sourceDetailParts.push(`From ${sanitizePdfText(project.sourceMeta.sender)}`);
  }
  if (
    project.sourceMeta?.subject &&
    !/^(?:undefined|null)$/i.test(project.sourceMeta.subject.trim())
  ) {
    sourceDetailParts.push(`Subject: ${sanitizePdfText(project.sourceMeta.subject)}`);
  }

  const freelancerLabel = options?.freelancerName?.trim()
    ? options?.freelancerEmail?.trim()
      ? `${sanitizePdfText(options.freelancerName)} (${sanitizePdfText(options.freelancerEmail)})`
      : sanitizePdfText(options.freelancerName)
    : options?.freelancerEmail?.trim()
      ? sanitizePdfText(options.freelancerEmail)
      : null;

  const risksAndDependencies = deriveRisksAndDependencies({
    project,
    confirmed,
    unclear,
    missing,
    assumptions,
  });

  const rawSanitizedTitle = sanitizePdfText(project.title);
  const isMalformedTitle =
    !rawSanitizedTitle ||
    /^(?:undefined|null|no[\s_-]*subject\)?|[\[(]?no[\s_-]*subject[\])]?)$/i.test(
      rawSanitizedTitle.trim()
    );
  const safeProjectTitle = isMalformedTitle
    ? project.source === 'gmail'
      ? deriveSmartEmailProjectTitle(
          project.analysedText || project.rawInput || '',
          project.reviewItems ?? []
        ) || DEFAULT_EMAIL_PROJECT_TITLE
      : DEFAULT_PROJECT_TITLE
    : rawSanitizedTitle;

  return {
    projectId: project.id,
    projectTitle: safeProjectTitle,
    generatedAt,
    generatedAtDisplay,
    versionNumber,
    versionLabel: `v${versionNumber}`,
    versionOriginLabel,
    sourceLabel: formatProjectSourceLabel(project.source),
    sourceDetail:
      sourceDetailParts.length > 0 ? sourceDetailParts.join(' · ') : null,
    preparedBy: freelancerLabel,
    domains,
    originalRequestText:
      sanitizeMultilinePdfText(project.analysedText || project.rawInput || '') ||
      'No source request text recorded.',
    manualBriefSummary: hasCustomManualBrief
      ? sanitizeMultilinePdfText(project.manualBriefText ?? '')
      : null,
    hasCustomManualBrief,
    confirmed,
    deliverables,
    exclusions,
    unclear,
    missing,
    questions,
    constraints,
    assumptions,
    risksAndDependencies,
    counts: {
      confirmed: confirmed.length,
      accepted: confirmed.filter((c) => c.reviewStatusLabel === 'Accepted').length,
      deliverablesChecked: deliverables.filter((d) => d.checked).length,
      unclear: unclear.length,
      missing: missing.length,
      exclusions: exclusions.length,
      questions: questions.length,
      highPriorityQuestions: questions.filter((q) => q.priority === 'High').length,
      assumptions: assumptions.length,
    },
  };
}

interface TocEntry {
  number: string;
  title: string;
  pageNumber: number;
  tocLineY: number;
}

class ScopeBriefPdfCanvas {
  readonly doc: jsPDF;
  y = BODY_TOP;
  readonly tocTargets: Array<{ title: string; number: string; pageNumber: number }> = [];
  private tocPlaceholderPositions: Array<{ y: number; number: string; title: string }> = [];

  constructor() {
    this.doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
  }

  private setColor(rgb: Rgb, mode: 'text' | 'fill' | 'draw') {
    if (mode === 'text') this.doc.setTextColor(rgb[0], rgb[1], rgb[2]);
    if (mode === 'fill') this.doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    if (mode === 'draw') this.doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
  }

  ensureSpace(requiredHeight: number) {
    if (this.y + requiredHeight > BODY_BOTTOM) {
      this.doc.addPage();
      this.y = BODY_TOP;
    }
  }

  drawBadge(
    x: number,
    y: number,
    label: string,
    palette: { text: Rgb; bg: Rgb; border: Rgb }
  ): number {
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(7.5);
    const textWidth = this.doc.getTextWidth(label);
    const width = textWidth + 5.5;
    const height = 5.2;

    this.setColor(palette.bg, 'fill');
    this.setColor(palette.border, 'draw');
    this.doc.setLineWidth(0.25);
    this.doc.roundedRect(x, y, width, height, 1.2, 1.2, 'FD');

    this.setColor(palette.text, 'text');
    this.doc.text(label, x + 2.75, y + 3.65);

    return width;
  }

  drawSectionHeading(
    sectionNumber: string,
    title: string,
    subtitle?: string,
    accentColor: Rgb = COLORS.indigo
  ) {
    const cleanTitle = sanitizePdfText(title);
    const cleanSubtitle = subtitle ? sanitizePdfText(subtitle) : null;
    const headingHeight = cleanSubtitle ? 18 : 13;

    // Anti-orphan protection: ensure heading + at least 26mm of body fits on this page
    this.ensureSpace(headingHeight + 26);

    const startPage = this.doc.getNumberOfPages();
    this.tocTargets.push({
      number: sectionNumber,
      title: cleanTitle,
      pageNumber: startPage,
    });

    // Small section number pill
    this.setColor(accentColor, 'fill');
    this.doc.roundedRect(MARGIN_X, this.y, 7.5, 6, 1.2, 1.2, 'F');
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(8.5);
    this.setColor(COLORS.white, 'text');
    this.doc.text(sectionNumber, MARGIN_X + 3.75, this.y + 4.15, {
      align: 'center',
    });

    // H2 title
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(13.5);
    this.setColor(COLORS.navy, 'text');
    this.doc.text(cleanTitle, MARGIN_X + 10.5, this.y + 4.6);

    this.y += 7.5;
    if (cleanSubtitle) {
      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(9);
      this.setColor(COLORS.textMuted, 'text');
      const subLines = this.doc.splitTextToSize(cleanSubtitle, CONTENT_WIDTH);
      this.doc.text(subLines, MARGIN_X, this.y + 2);
      this.y += subLines.length * 4 + 2;
    }

    this.setColor(COLORS.border, 'draw');
    this.doc.setLineWidth(0.35);
    this.doc.line(MARGIN_X, this.y, PAGE_WIDTH - MARGIN_X, this.y);
    this.y += 5;
  }

  drawCalloutBlock(params: {
    heading: string;
    bodyLines: string[];
    badgeLabel?: string;
    palette: { text: Rgb; bg: Rgb; border: Rgb };
  }) {
    const padX = 4.5;
    const padY = 4;
    const innerWidth = CONTENT_WIDTH - padX * 2 - 2;

    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9.2);
    const wrappedLines: string[] = [];
    for (const paragraph of params.bodyLines) {
      const split = this.doc.splitTextToSize(sanitizePdfText(paragraph), innerWidth);
      wrappedLines.push(...split);
    }

    const headerHeight = 6.5;
    const bodyHeight = Math.max(1, wrappedLines.length) * 4.3;
    const totalHeight = padY * 2 + headerHeight + bodyHeight;

    // Keep entire callout block together on one page when it fits within a page
    if (totalHeight <= BODY_BOTTOM - BODY_TOP) {
      this.ensureSpace(totalHeight + 3);
    } else {
      this.ensureSpace(24);
    }

    const startY = this.y;
    const boxHeight = Math.min(totalHeight, BODY_BOTTOM - startY);

    this.setColor(params.palette.bg, 'fill');
    this.setColor(params.palette.border, 'draw');
    this.doc.setLineWidth(0.3);
    this.doc.roundedRect(MARGIN_X, startY, CONTENT_WIDTH, boxHeight, 2, 2, 'FD');

    // Left semantic accent bar
    this.setColor(params.palette.text, 'fill');
    this.doc.rect(MARGIN_X, startY + 1.5, 1.5, boxHeight - 3, 'F');

    let textX = MARGIN_X + padX + 1.5;
    if (params.badgeLabel) {
      const badgeW = this.drawBadge(
        textX,
        startY + padY - 0.5,
        params.badgeLabel,
        params.palette
      );
      textX += badgeW + 3;
    }

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(10);
    this.setColor(COLORS.textPrimary, 'text');
    this.doc.text(sanitizePdfText(params.heading), textX, startY + padY + 3.4);

    let lineY = startY + padY + headerHeight + 2.5;
    let didPaginate = false;
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9.2);
    this.setColor(COLORS.textSecondary, 'text');

    for (const line of wrappedLines) {
      if (lineY > BODY_BOTTOM - 4) {
        this.doc.addPage();
        this.y = BODY_TOP;
        lineY = BODY_TOP + 4;
        didPaginate = true;
      }
      this.doc.text(line, MARGIN_X + padX + 1.5, lineY);
      lineY += 4.3;
    }

    this.y = didPaginate ? lineY + 4 : Math.max(startY + boxHeight, lineY) + 4;
  }

  drawRequirementCard(entry: PdfRequirementEntry, index: number) {
    const palette = STATUS_STYLE_MAP[entry.badge];
    const padX = 4.5;
    const padY = 4;
    const innerWidth = CONTENT_WIDTH - padX * 2 - 2;

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(10.2);
    const displayHeadingTitle = entry.parentTitle
      ? `${index + 1}. ${entry.title} (Part of: ${entry.parentTitle})`
      : `${index + 1}. ${entry.title}`;
    const titleLines = this.doc.splitTextToSize(displayHeadingTitle, innerWidth);

    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(8.8);

    const conflictLines = entry.conflictSummary
      ? this.doc.splitTextToSize(`Contradiction: ${entry.conflictSummary}`, innerWidth)
      : [];
    const reasonLines = entry.reason
      ? this.doc.splitTextToSize(`Clarification needed: ${entry.reason}`, innerWidth)
      : [];
    const quoteLines = entry.evidenceQuote
      ? this.doc.splitTextToSize(`Source evidence: "${entry.evidenceQuote}"`, innerWidth)
      : [];
    const assumptionLines = entry.workingAssumption
      ? this.doc.splitTextToSize(
          `Working assumption (NOT confirmed - requires client confirmation): ${entry.workingAssumption}`,
          innerWidth - 4
        )
      : [];

    const headerHeight = Math.max(6.2, titleLines.length * 4.5);
    const conflictHeight = conflictLines.length > 0 ? conflictLines.length * 4 + 1.5 : 0;
    const reasonHeight = reasonLines.length > 0 ? reasonLines.length * 4 + 1.5 : 0;
    const quoteHeight = quoteLines.length > 0 ? quoteLines.length * 4 + 1.5 : 0;
    const assumptionHeight =
      assumptionLines.length > 0 ? assumptionLines.length * 4 + 5.5 : 0;

    const cardHeight =
      padY * 2 + headerHeight + conflictHeight + reasonHeight + quoteHeight + assumptionHeight + 2;

    if (cardHeight <= BODY_BOTTOM - BODY_TOP) {
      this.ensureSpace(cardHeight + 3);
    } else {
      this.ensureSpace(32);
    }

    const startY = this.y;
    const clampedHeight = Math.min(cardHeight, BODY_BOTTOM - startY);

    this.setColor(COLORS.white, 'fill');
    this.setColor(palette.border, 'draw');
    this.doc.setLineWidth(0.35);
    this.doc.roundedRect(MARGIN_X, startY, CONTENT_WIDTH, clampedHeight, 2, 2, 'FD');

    // Left vertical status stripe
    this.setColor(palette.text, 'fill');
    this.doc.rect(MARGIN_X, startY + 1.2, 1.6, clampedHeight - 2.4, 'F');

    let cursorY = startY + padY;
    let didPaginate = false;

    const advanceOrPaginate = (needed: number) => {
      if (cursorY + needed > BODY_BOTTOM - 3) {
        this.doc.addPage();
        this.y = BODY_TOP;
        cursorY = BODY_TOP + 3;
        didPaginate = true;
      }
    };

    // Top row: badge + category
    const badgeW = this.drawBadge(
      MARGIN_X + padX + 1.5,
      cursorY - 0.6,
      palette.label,
      palette
    );

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(8);
    this.setColor(COLORS.textMuted, 'text');
    this.doc.text(
      `${entry.category.toUpperCase()}  |  ${entry.reviewStatusLabel}`,
      MARGIN_X + padX + 1.5 + badgeW + 3,
      cursorY + 3.1
    );

    cursorY += 7.2;

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(10.2);
    this.setColor(COLORS.textPrimary, 'text');
    for (const tLine of titleLines) {
      advanceOrPaginate(4.5);
      this.doc.text(tLine, MARGIN_X + padX + 1.5, cursorY);
      cursorY += 4.5;
    }
    cursorY += 1;

    if (conflictLines.length > 0) {
      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(8.8);
      this.setColor(COLORS.missingText, 'text');
      for (const cLine of conflictLines) {
        advanceOrPaginate(4);
        this.doc.text(cLine, MARGIN_X + padX + 1.5, cursorY);
        cursorY += 4;
      }
      cursorY += 1.5;
    }

    if (reasonLines.length > 0) {
      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(8.8);
      this.setColor(COLORS.textSecondary, 'text');
      for (const rLine of reasonLines) {
        advanceOrPaginate(4);
        this.doc.text(rLine, MARGIN_X + padX + 1.5, cursorY);
        cursorY += 4;
      }
      cursorY += 1.5;
    }

    if (quoteLines.length > 0) {
      this.doc.setFont('helvetica', 'italic');
      this.doc.setFontSize(8.6);
      this.setColor(COLORS.textMuted, 'text');
      for (const qLine of quoteLines) {
        advanceOrPaginate(4);
        this.doc.text(qLine, MARGIN_X + padX + 1.5, cursorY);
        cursorY += 4;
      }
      cursorY += 1.5;
    }

    if (assumptionLines.length > 0) {
      const boxH = assumptionLines.length * 4 + 4;
      advanceOrPaginate(boxH + 2);
      this.setColor(COLORS.indigoBg, 'fill');
      this.setColor(COLORS.indigoBorder, 'draw');
      this.doc.setLineWidth(0.25);
      this.doc.roundedRect(
        MARGIN_X + padX + 1.5,
        cursorY - 1,
        innerWidth,
        boxH,
        1.2,
        1.2,
        'FD'
      );
      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(8.4);
      this.setColor(COLORS.indigoDark, 'text');
      this.doc.text(assumptionLines, MARGIN_X + padX + 3.5, cursorY + 2.8);
      cursorY += boxH + 1.5;
    }

    this.y = didPaginate ? cursorY + 3.5 : startY + clampedHeight + 3.5;
  }

  drawPaginatedQuoteBox(title: string, text: string) {
    const padX = 5;
    const innerWidth = CONTENT_WIDTH - padX * 2;
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9.2);

    const paragraphs = text.split('\n');
    const allLines: string[] = [];
    for (const para of paragraphs) {
      if (!para.trim()) {
        allLines.push('');
        continue;
      }
      const wrapped = this.doc.splitTextToSize(para, innerWidth);
      allLines.push(...wrapped);
    }

    this.ensureSpace(22);

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(9.5);
    this.setColor(COLORS.navy, 'text');
    this.doc.text(sanitizePdfText(title), MARGIN_X, this.y + 3);
    this.y += 6;

    let idx = 0;
    while (idx < allLines.length) {
      const available = BODY_BOTTOM - this.y - 6;
      const linesPerChunk = Math.max(3, Math.floor(available / 4.2));
      const chunk = allLines.slice(idx, idx + linesPerChunk);
      const chunkHeight = chunk.length * 4.2 + 7;

      this.setColor(COLORS.surface, 'fill');
      this.setColor(COLORS.border, 'draw');
      this.doc.setLineWidth(0.3);
      this.doc.roundedRect(MARGIN_X, this.y, CONTENT_WIDTH, chunkHeight, 2, 2, 'FD');

      // Indigo left border accent
      this.setColor(COLORS.indigo, 'fill');
      this.doc.rect(MARGIN_X, this.y + 1.2, 1.3, chunkHeight - 2.4, 'F');

      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(9);
      this.setColor(COLORS.textSecondary, 'text');
      let ly = this.y + 5.2;
      for (const line of chunk) {
        if (line) {
          this.doc.text(line, MARGIN_X + padX + 1, ly);
        }
        ly += 4.2;
      }

      idx += chunk.length;
      this.y += chunkHeight + 3;

      if (idx < allLines.length) {
        this.doc.addPage();
        this.y = BODY_TOP;
      }
    }
  }

  renderCoverPage(data: PdfBriefDocumentData) {
    // Top Navy + Indigo executive bar
    this.setColor(COLORS.navy, 'fill');
    this.doc.rect(0, 0, PAGE_WIDTH, 5, 'F');
    this.setColor(COLORS.indigo, 'fill');
    this.doc.rect(0, 5, PAGE_WIDTH, 1.5, 'F');

    let y = 18;

    // Vector ScopeWise Logo Mark
    this.setColor(COLORS.indigo, 'fill');
    this.doc.roundedRect(MARGIN_X, y, 10, 10, 2, 2, 'F');
    this.setColor(COLORS.white, 'draw');
    this.doc.setLineWidth(0.9);
    this.doc.line(MARGIN_X + 2.6, y + 5.3, MARGIN_X + 4.4, y + 7.1);
    this.doc.line(MARGIN_X + 4.4, y + 7.1, MARGIN_X + 7.6, y + 3.2);

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(14);
    this.setColor(COLORS.navy, 'text');
    this.doc.text('ScopeWise', MARGIN_X + 13.5, y + 4.5);

    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(8.5);
    this.setColor(COLORS.textMuted, 'text');
    this.doc.text(
      'Turn unclear requests into clear project briefs.',
      MARGIN_X + 13.5,
      y + 8.8
    );

    // Document type label top-right
    this.drawBadge(PAGE_WIDTH - MARGIN_X - 46, y + 1.5, 'CLIENT PROJECT BRIEF', {
      text: COLORS.indigoDark,
      bg: COLORS.indigoBg,
      border: COLORS.indigoBorder,
    });

    y += 22;

    // Eyebrow
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(9);
    this.setColor(COLORS.indigo, 'text');
    this.doc.text('PROJECT SCOPE & CLARIFICATION DOCUMENT', MARGIN_X, y);
    y += 7;

    // H1 Project Title
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(22);
    this.setColor(COLORS.navy, 'text');
    const titleLines = this.doc.splitTextToSize(data.projectTitle, CONTENT_WIDTH);
    this.doc.text(titleLines, MARGIN_X, y);
    y += titleLines.length * 9 + 4;

    // Subtle divider
    this.setColor(COLORS.indigo, 'fill');
    this.doc.rect(MARGIN_X, y, 28, 1, 'F');
    this.setColor(COLORS.border, 'fill');
    this.doc.rect(MARGIN_X + 28, y + 0.35, CONTENT_WIDTH - 28, 0.3, 'F');
    y += 8;

    // Document Details Card
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(10);
    this.setColor(COLORS.navy, 'text');
    this.doc.text('Document Details', MARGIN_X, y);
    y += 3.5;

    const metaRows: Array<[string, string]> = [
      ['Document Version', `${data.versionLabel} (${data.versionOriginLabel})`],
      ['Generated Date', data.generatedAtDisplay],
      ['Request Source', data.sourceDetail ? `${data.sourceLabel} - ${data.sourceDetail}` : data.sourceLabel],
    ];
    if (data.preparedBy) {
      metaRows.push(['Prepared By', data.preparedBy]);
    }

    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9.5);
    const wrappedMetaRows = metaRows.map(([label, value]) => ({
      label,
      lines: this.doc.splitTextToSize(value, CONTENT_WIDTH - 48).slice(0, 2) as string[],
    }));
    const metaContentHeight = wrappedMetaRows.reduce(
      (sum, row) => sum + Math.max(1, row.lines.length) * 4.5 + 3,
      0
    );
    const metaBoxHeight = metaContentHeight + 6;

    this.setColor(COLORS.surface, 'fill');
    this.setColor(COLORS.border, 'draw');
    this.doc.setLineWidth(0.35);
    this.doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, metaBoxHeight, 2.5, 2.5, 'FD');

    let metaY = y + 6.5;
    for (const row of wrappedMetaRows) {
      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(8.3);
      this.setColor(COLORS.textMuted, 'text');
      this.doc.text(row.label.toUpperCase(), MARGIN_X + 5, metaY);

      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(9.4);
      this.setColor(COLORS.textPrimary, 'text');
      this.doc.text(row.lines, MARGIN_X + 44, metaY);
      metaY += Math.max(1, row.lines.length) * 4.5 + 3;
    }

    y += metaBoxHeight + 8;

    // Executive Summary Header
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(11);
    this.setColor(COLORS.navy, 'text');
    this.doc.text('Executive Summary', MARGIN_X, y);
    y += 5;

    // 4 KPI Cards
    const gap = 3.5;
    const cardW = (CONTENT_WIDTH - gap * 3) / 4;
    const kpis: Array<{
      label: string;
      count: number;
      sub: string;
      palette: { text: Rgb; bg: Rgb; border: Rgb };
    }> = [
      {
        label: 'CONFIRMED',
        count: data.counts.confirmed,
        sub:
          data.counts.confirmed > 0
            ? `${data.counts.accepted} accepted`
            : 'None locked yet',
        palette: STATUS_STYLE_MAP.CONFIRMED,
      },
      {
        label: 'UNCLEAR',
        count: data.counts.unclear,
        sub: 'Needs clarity',
        palette: STATUS_STYLE_MAP.UNCLEAR,
      },
      {
        label: 'MISSING',
        count: data.counts.missing,
        sub: 'Client input needed',
        palette: STATUS_STYLE_MAP.MISSING,
      },
      {
        label: 'EXCLUSION',
        count: data.counts.exclusions,
        sub: 'Out of scope',
        palette: STATUS_STYLE_MAP.EXCLUSION,
      },
    ];

    kpis.forEach((kpi, idx) => {
      const kx = MARGIN_X + idx * (cardW + gap);
      this.setColor(kpi.palette.bg, 'fill');
      this.setColor(kpi.palette.border, 'draw');
      this.doc.setLineWidth(0.35);
      this.doc.roundedRect(kx, y, cardW, 24, 2, 2, 'FD');

      this.setColor(kpi.palette.text, 'fill');
      this.doc.rect(kx + 0.5, y + 0.5, cardW - 1, 1.4, 'F');

      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(7.5);
      this.setColor(kpi.palette.text, 'text');
      this.doc.text(kpi.label, kx + 3.5, y + 6.5);

      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(16);
      this.setColor(COLORS.textPrimary, 'text');
      this.doc.text(String(kpi.count), kx + 3.5, y + 15.5);

      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(7.8);
      this.setColor(COLORS.textMuted, 'text');
      this.doc.text(kpi.sub, kx + 3.5, y + 20.8);
    });

    y += 30;

    // Client Action Banner
    const actionPalette =
      data.counts.questions > 0
        ? STATUS_STYLE_MAP.UNCLEAR
        : STATUS_STYLE_MAP.CONFIRMED;
    const actionHeading =
      data.counts.questions > 0
        ? `CLIENT ACTION REQUIRED: ${data.counts.questions} Open Clarification Question${data.counts.questions === 1 ? '' : 's'}`
        : 'SCOPE STATUS: Ready for Final Review';
    const actionBody =
      data.counts.questions > 0
        ? `${data.counts.highPriorityQuestions} high-priority and ${data.counts.questions - data.counts.highPriorityQuestions} medium-priority questions require client confirmation before finalizing delivery scope, effort, and dates.`
        : 'No unclear or missing requirements remain in the active analysis. Confirm deliverables and exclusions below.';

    const wrappedAction = this.doc.splitTextToSize(actionBody, CONTENT_WIDTH - 12);
    const actionH = wrappedAction.length * 4.2 + 12;

    this.setColor(actionPalette.bg, 'fill');
    this.setColor(actionPalette.border, 'draw');
    this.doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, actionH, 2, 2, 'FD');

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(9.2);
    this.setColor(actionPalette.text, 'text');
    this.doc.text(actionHeading, MARGIN_X + 4.5, y + 6);

    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(8.8);
    this.setColor(COLORS.textSecondary, 'text');
    this.doc.text(wrappedAction, MARGIN_X + 4.5, y + 11.2);

    y += actionH + 10;

    // Document Contents / Table of Contents Placeholder Frame
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(10.5);
    this.setColor(COLORS.navy, 'text');
    this.doc.text('Document Contents', MARGIN_X, y);
    y += 4;

    this.setColor(COLORS.border, 'draw');
    this.doc.setLineWidth(0.3);
    this.doc.line(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y);
    y += 6;

    // Pre-register expected section slots; page numbers will be filled in post-pass
    const plannedSections: Array<{ number: string; title: string }> = [
      { number: '01', title: 'Project Overview' },
      { number: '02', title: 'Confirmed Requirements' },
      { number: '03', title: 'Unclear Requirements / Pending Decisions' },
      { number: '04', title: 'Excluded Requirements' },
      { number: '05', title: 'Deliverables Checklist' },
      { number: '06', title: 'Budget and Timeline' },
      { number: '07', title: 'Client Clarification Questions' },
    ];

    this.tocPlaceholderPositions = [];
    for (const sec of plannedSections) {
      if (y > 268) break;
      this.tocPlaceholderPositions.push({
        y,
        number: sec.number,
        title: sec.title,
      });
      y += 6.2;
    }

    // Cover Footer Notice
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(8);
    this.setColor(COLORS.textMuted, 'text');
    this.doc.text(
      'Generated by ScopeWise · Confirmed facts are separated from unconfirmed assumptions and open gaps.',
      MARGIN_X,
      FOOTER_Y
    );
  }

  finalizeHeadersFootersAndToc(data: PdfBriefDocumentData) {
    const totalPages = this.doc.getNumberOfPages();

    // Update Cover Page TOC with exact page numbers where each section actually landed
    this.doc.setPage(1);
    const tocByNumber = new Map<string, TocEntry>();
    for (const target of this.tocTargets) {
      tocByNumber.set(target.number, {
        number: target.number,
        title: target.title,
        pageNumber: target.pageNumber,
        tocLineY: 0,
      });
    }

    for (const slot of this.tocPlaceholderPositions) {
      const matched = tocByNumber.get(slot.number);
      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(8.8);
      this.setColor(COLORS.indigo, 'text');
      this.doc.text(slot.number, MARGIN_X + 1, slot.y);

      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(9.2);
      this.setColor(COLORS.textPrimary, 'text');
      this.doc.text(slot.title, MARGIN_X + 10, slot.y);

      const pageStr = matched ? `Page ${String(matched.pageNumber).padStart(2, '0')}` : '-';
      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(8.8);
      this.setColor(COLORS.textMuted, 'text');
      this.doc.text(pageStr, PAGE_WIDTH - MARGIN_X, slot.y, { align: 'right' });

      // Subtle dotted separator line
      this.setColor(COLORS.border, 'draw');
      this.doc.setLineWidth(0.2);
      this.doc.line(MARGIN_X + 10, slot.y + 1.8, PAGE_WIDTH - MARGIN_X - 18, slot.y + 1.8);
    }

    // Running Header & Footer on Pages 2..N
    const truncatedHeaderTitle =
      data.projectTitle.length > 52
        ? `${data.projectTitle.slice(0, 49)}...`
        : data.projectTitle;

    for (let page = 2; page <= totalPages; page++) {
      this.doc.setPage(page);

      // Top Header
      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(8);
      this.setColor(COLORS.indigo, 'text');
      this.doc.text('SCOPEWISE', MARGIN_X, 13.5);

      this.doc.setFont('helvetica', 'normal');
      this.setColor(COLORS.textMuted, 'text');
      this.doc.text('  |  Client Project Brief', MARGIN_X + 19, 13.5);

      this.doc.text(
        `${truncatedHeaderTitle}  (${data.versionLabel})`,
        PAGE_WIDTH - MARGIN_X,
        13.5,
        { align: 'right' }
      );

      this.setColor(COLORS.border, 'draw');
      this.doc.setLineWidth(0.3);
      this.doc.line(MARGIN_X, 16.5, PAGE_WIDTH - MARGIN_X, 16.5);

      // Bottom Footer
      this.doc.line(MARGIN_X, FOOTER_Y - 5, PAGE_WIDTH - MARGIN_X, FOOTER_Y - 5);

      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(8);
      this.setColor(COLORS.textMuted, 'text');
      this.doc.text(
        `Generated ${data.generatedAtDisplay}  |  All unclear & missing items require client confirmation`,
        MARGIN_X,
        FOOTER_Y
      );

      this.doc.setFont('helvetica', 'bold');
      this.setColor(COLORS.navy, 'text');
      this.doc.text(
        `Page ${page} of ${totalPages}`,
        PAGE_WIDTH - MARGIN_X,
        FOOTER_Y,
        { align: 'right' }
      );
    }
  }

  drawReviewSignOffBlock(data: PdfBriefDocumentData) {
    const blockHeight = 52;
    this.ensureSpace(blockHeight + 4);

    const startY = this.y;
    this.setColor(COLORS.surface, 'fill');
    this.setColor(COLORS.border, 'draw');
    this.doc.setLineWidth(0.35);
    this.doc.roundedRect(MARGIN_X, startY, CONTENT_WIDTH, blockHeight, 2.5, 2.5, 'FD');

    // Navy top header strip inside sign-off card
    this.setColor(COLORS.navy, 'fill');
    this.doc.roundedRect(MARGIN_X, startY, CONTENT_WIDTH, 9, 2.5, 2.5, 'F');
    this.doc.rect(MARGIN_X, startY + 5, CONTENT_WIDTH, 4, 'F');

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(9.5);
    this.setColor(COLORS.white, 'text');
    this.doc.text('Review & Sign-Off', MARGIN_X + 4.5, startY + 6);

    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(8);
    this.doc.text(
      `${data.versionLabel}  |  Awaiting Client Confirmation`,
      PAGE_WIDTH - MARGIN_X - 4.5,
      startY + 6,
      { align: 'right' }
    );

    let cy = startY + 14.5;
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(8.8);
    this.setColor(COLORS.textSecondary, 'text');
    const noteText =
      data.counts.questions > 0
        ? `Confirm agreed scope in Sections 02, 04, and 05 and reply to the ${data.counts.questions} clarification question${data.counts.questions === 1 ? '' : 's'} in Section 07 before work begins.`
        : 'Confirm agreed deliverables and exclusions in Sections 02, 04, and 05 to authorize kickoff.';
    const wrappedNote = this.doc.splitTextToSize(noteText, CONTENT_WIDTH - 9);
    this.doc.text(wrappedNote, MARGIN_X + 4.5, cy);
    cy += wrappedNote.length * 4 + 4;

    // Two clean sign-off columns: Prepared By vs Client Confirmation
    const colGap = 10;
    const colW = (CONTENT_WIDTH - 9 - colGap) / 2;
    const leftX = MARGIN_X + 4.5;
    const rightX = leftX + colW + colGap;

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(8);
    this.setColor(COLORS.textMuted, 'text');
    this.doc.text('PREPARED BY (FREELANCER)', leftX, cy);
    this.doc.text('CLIENT CONFIRMATION', rightX, cy);
    cy += 5.5;

    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9);
    this.setColor(COLORS.textPrimary, 'text');
    this.doc.text(
      data.preparedBy ? sanitizePdfText(data.preparedBy) : 'Freelancer / Account Owner',
      leftX,
      cy
    );
    this.doc.text('Name / Role: __________________________', rightX, cy);
    cy += 7.5;

    this.setColor(COLORS.textSecondary, 'text');
    this.doc.text(`Date Issued: ${data.generatedAtDisplay}`, leftX, cy);
    this.doc.text('Confirmation Date: ____________________', rightX, cy);

    this.y = startY + blockHeight + 5;
  }
}

export function renderScopeBriefPdf(
  data: PdfBriefDocumentData
): { doc: jsPDF; bytes: Uint8Array; blob: Blob; pageCount: number } {
  const canvas = new ScopeBriefPdfCanvas();
  const { doc } = canvas;

  // Page 1: Cover + Executive Summary + Dynamic TOC
  canvas.renderCoverPage(data);

  // Page 2+: Structured Client Brief Content
  doc.addPage();
  canvas.y = BODY_TOP;

  // SECTION 01: Project Overview
  canvas.drawSectionHeading(
    '01',
    'Project Overview',
    `Captured from ${data.sourceLabel}${data.sourceDetail ? ` (${data.sourceDetail})` : ''} · ${data.versionLabel}`
  );

  if (data.domains.length > 0) {
    canvas.drawCalloutBlock({
      heading: `Detected Scope Domain${data.domains.length === 1 ? '' : 's'}`,
      bodyLines: [data.domains.join(', ')],
      palette: {
        text: COLORS.indigoDark,
        bg: COLORS.indigoBg,
        border: COLORS.indigoBorder,
      },
    });
  }

  if (data.manualBriefSummary) {
    canvas.drawCalloutBlock({
      heading: 'Freelancer Project Brief Summary (Edited)',
      bodyLines: data.manualBriefSummary.split('\n').filter((l) => l.trim().length > 0),
      palette: {
        text: COLORS.indigoDark,
        bg: COLORS.indigoBg,
        border: COLORS.indigoBorder,
      },
    });
  }

  canvas.drawPaginatedQuoteBox('Original Client Request', data.originalRequestText);

  // SECTION 02: Confirmed Requirements
  canvas.drawSectionHeading(
    '02',
    'Confirmed Requirements',
    'Requirements explicitly stated in the request or confirmed during review, grouped by hierarchy.',
    COLORS.confirmedText
  );

  if (data.confirmed.length === 0) {
    canvas.drawCalloutBlock({
      heading: 'No Confirmed Requirements Yet',
      badgeLabel: 'CONFIRMED',
      bodyLines: [
        'No concrete deliverables or scope commitments have been confirmed yet. Review unclear items and obtain client answers before quoting or locking scope.',
      ],
      palette: STATUS_STYLE_MAP.CONFIRMED,
    });
  } else {
    canvas.drawCalloutBlock({
      heading: `Confirmed Requirements (${data.counts.confirmed} item${data.counts.confirmed === 1 ? '' : 's'})`,
      badgeLabel: 'CONFIRMED',
      bodyLines: [
        `${data.counts.accepted} of ${data.counts.confirmed} confirmed requirement${data.counts.confirmed === 1 ? '' : 's'} marked accepted.`,
      ],
      palette: STATUS_STYLE_MAP.CONFIRMED,
    });

    canvas.ensureSpace(26);

    autoTable(doc, {
      startY: canvas.y,
      margin: { left: MARGIN_X, right: MARGIN_X, top: BODY_TOP, bottom: 24 },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      theme: 'grid',
      headStyles: {
        fillColor: [20, 33, 61],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
        cellPadding: 3,
      },
      bodyStyles: {
        fontSize: 8.6,
        textColor: [16, 24, 40],
        cellPadding: 3,
        lineColor: [226, 232, 240],
        lineWidth: 0.25,
        valign: 'top',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 50, fontStyle: 'bold' },
        2: { cellWidth: 26 },
        3: { cellWidth: 32 },
        4: { cellWidth: 56 },
      },
      head: [['#', 'Requirement', 'Category', 'Status', 'Supporting Evidence']],
      body: data.confirmed.map((item, idx) => {
        const prefix = (item.indentLevel ?? 0) > 0 ? '  -> ' : '';
        const coversSuffix =
          item.coversTitles && item.coversTitles.length > 0
            ? `\n(Covers: ${item.coversTitles.join(', ')})`
            : '';
        return [
          String(idx + 1).padStart(2, '0'),
          `${prefix}${item.title}${coversSuffix}`,
          item.category,
          `CONFIRMED\n${item.reviewStatusLabel}${item.checked ? '\nChecklist: Done' : ''}`,
          item.evidenceQuote ? `"${item.evidenceQuote}"` : 'Verified in review',
        ];
      }),
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.column.index === 3) {
          hookData.cell.styles.textColor = [4, 120, 87];
          hookData.cell.styles.fontStyle = 'bold';
        }
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } })
      .lastAutoTable?.finalY;
    canvas.y = (typeof finalY === 'number' ? finalY : canvas.y + 20) + 7;
  }

  // SECTION 03: Unclear Requirements / Pending Decisions
  canvas.drawSectionHeading(
    '03',
    'Unclear Requirements / Pending Decisions',
    'Ambiguous, hedged, contradictory, or missing decisions requiring client clarification.',
    COLORS.unclearText
  );

  const contradictoryEntries = data.unclear.filter((u) => u.isContradiction);
  if (contradictoryEntries.length > 0) {
    canvas.drawCalloutBlock({
      heading: `Contradictory Statements Flagged (${contradictoryEntries.length})`,
      badgeLabel: 'UNCLEAR',
      bodyLines: contradictoryEntries.map(
        (c) =>
          `* ${c.title}${c.evidenceQuote ? ` ("${c.evidenceQuote}")` : ''}${c.conflictSummary ? ` - ${c.conflictSummary}` : ''}`
      ),
      palette: STATUS_STYLE_MAP.MISSING,
    });
  }

  if (data.unclear.length === 0 && data.missing.length === 0) {
    canvas.drawCalloutBlock({
      heading: 'No Pending Decisions or Unclear Requirements',
      badgeLabel: 'CONFIRMED',
      bodyLines: ['No ambiguous, contradictory, or missing requirements remain open.'],
      palette: STATUS_STYLE_MAP.CONFIRMED,
    });
  } else {
    data.unclear.forEach((item, idx) => canvas.drawRequirementCard(item, idx));
    data.missing.forEach((item, idx) =>
      canvas.drawRequirementCard(item, data.unclear.length + idx)
    );
  }

  // SECTION 04: Excluded Requirements
  canvas.drawSectionHeading(
    '04',
    'Excluded Requirements',
    'Explicit out-of-scope boundaries stated in the client request or review.',
    COLORS.exclusionText
  );

  if (data.exclusions.length === 0) {
    canvas.drawCalloutBlock({
      heading: 'No Explicit Exclusions Stated',
      badgeLabel: 'EXCLUSION',
      bodyLines: ['No explicit out-of-scope exclusions were stated in the request.'],
      palette: STATUS_STYLE_MAP.EXCLUSION,
    });
  } else {
    canvas.ensureSpace(24);
    autoTable(doc, {
      startY: canvas.y,
      margin: { left: MARGIN_X, right: MARGIN_X, top: BODY_TOP, bottom: 24 },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      theme: 'grid',
      headStyles: {
        fillColor: [51, 65, 85],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
        cellPadding: 3,
      },
      bodyStyles: {
        fontSize: 8.6,
        textColor: [16, 24, 40],
        cellPadding: 3,
        lineColor: [226, 232, 240],
        lineWidth: 0.25,
        valign: 'top',
      },
      columnStyles: {
        0: { cellWidth: 28, fontStyle: 'bold' },
        1: { cellWidth: 64, fontStyle: 'bold' },
        2: { cellWidth: 82 },
      },
      head: [['Status', 'Excluded Item', 'Source Evidence']],
      body: data.exclusions.map((ex) => [
        'EXCLUSION',
        ex.title,
        ex.evidenceQuote ? `"${ex.evidenceQuote}"` : 'Confirmed out of scope',
      ]),
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.column.index === 0) {
          hookData.cell.styles.textColor = [51, 65, 85];
        }
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } })
      .lastAutoTable?.finalY;
    canvas.y = (typeof finalY === 'number' ? finalY : canvas.y + 18) + 7;
  }

  // SECTION 05: Deliverables Checklist
  canvas.drawSectionHeading(
    '05',
    'Deliverables Checklist',
    'Actionable deliverables and child tasks (exclusions and subsumed duplicates omitted).',
    COLORS.confirmedText
  );

  if (data.deliverables.length === 0) {
    canvas.drawCalloutBlock({
      heading: 'No Confirmed Deliverables Yet',
      badgeLabel: 'CONFIRMED',
      bodyLines: ['Confirm deliverables in Request Review to populate the execution checklist.'],
      palette: STATUS_STYLE_MAP.EXCLUSION,
    });
  } else {
    canvas.ensureSpace(24);
    autoTable(doc, {
      startY: canvas.y,
      margin: { left: MARGIN_X, right: MARGIN_X, top: BODY_TOP, bottom: 24 },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      theme: 'grid',
      headStyles: {
        fillColor: [20, 33, 61],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
        cellPadding: 3,
      },
      bodyStyles: {
        fontSize: 8.6,
        textColor: [16, 24, 40],
        cellPadding: 3,
        lineColor: [226, 232, 240],
        lineWidth: 0.25,
        valign: 'top',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 66, fontStyle: 'bold' },
        2: { cellWidth: 28 },
        3: { cellWidth: 58 },
      },
      head: [['State', 'Deliverable / Task', 'Category', 'Source Evidence']],
      body: data.deliverables.map((d) => [
        d.checked ? '[DONE]' : '[OPEN]',
        sanitizePdfText(`${d.isChildTask ? '  -> ' : ''}${d.title}`),
        sanitizePdfText(d.category),
        d.quote ? `"${sanitizePdfText(d.quote)}"` : 'Confirmed in review',
      ]),
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.column.index === 0) {
          const val = String(hookData.cell.raw ?? '');
          hookData.cell.styles.textColor =
            val === '[DONE]' ? [4, 120, 87] : [71, 84, 103];
        }
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } })
      .lastAutoTable?.finalY;
    canvas.y = (typeof finalY === 'number' ? finalY : canvas.y + 18) + 7;
  }

  // SECTION 06: Budget and Timeline
  canvas.drawSectionHeading(
    '06',
    'Budget and Timeline',
    'Recorded budget, timeline, content ownership, and completion criteria constraints.',
    COLORS.navy
  );

  if (data.constraints.length === 0) {
    canvas.drawCalloutBlock({
      heading: 'No Budget or Timeline Constraints Recorded',
      badgeLabel: 'MISSING',
      bodyLines: ['No budget, timeline, content ownership, or completion criteria were captured.'],
      palette: STATUS_STYLE_MAP.EXCLUSION,
    });
  } else {
    canvas.ensureSpace(24);
    autoTable(doc, {
      startY: canvas.y,
      margin: { left: MARGIN_X, right: MARGIN_X, top: BODY_TOP, bottom: 24 },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      theme: 'grid',
      headStyles: {
        fillColor: [20, 33, 61],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
        cellPadding: 3,
      },
      bodyStyles: {
        fontSize: 8.6,
        textColor: [16, 24, 40],
        cellPadding: 3,
        lineColor: [226, 232, 240],
        lineWidth: 0.25,
        valign: 'top',
      },
      columnStyles: {
        0: { cellWidth: 38, fontStyle: 'bold' },
        1: { cellWidth: 26, fontStyle: 'bold' },
        2: { cellWidth: 110 },
      },
      head: [['Constraint / Area', 'Status', 'Recorded Details']],
      body: data.constraints.map((c) => [c.aspect, c.status, c.summary]),
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.column.index === 1) {
          const val = String(hookData.cell.raw ?? '');
          if (val === 'CONFIRMED') hookData.cell.styles.textColor = [4, 120, 87];
          if (val === 'UNCLEAR') hookData.cell.styles.textColor = [180, 83, 9];
          if (val === 'MISSING') hookData.cell.styles.textColor = [185, 28, 28];
        }
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } })
      .lastAutoTable?.finalY;
    canvas.y = (typeof finalY === 'number' ? finalY : canvas.y + 18) + 7;
  }

  // SECTION 07: Client Clarification Questions
  canvas.drawSectionHeading(
    '07',
    'Client Clarification Questions',
    'Prioritised questions for the client to confirm before quoting or starting work.',
    COLORS.indigo
  );

  if (data.questions.length === 0) {
    canvas.drawCalloutBlock({
      heading: 'No Open Client Questions',
      badgeLabel: 'CONFIRMED',
      bodyLines: ['All detected unclear and missing areas have been resolved.'],
      palette: STATUS_STYLE_MAP.CONFIRMED,
    });
  } else {
    canvas.ensureSpace(26);

    autoTable(doc, {
      startY: canvas.y,
      margin: { left: MARGIN_X, right: MARGIN_X, top: BODY_TOP, bottom: 24 },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      theme: 'grid',
      headStyles: {
        fillColor: [79, 70, 229],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
        cellPadding: 3,
      },
      bodyStyles: {
        fontSize: 8.6,
        textColor: [16, 24, 40],
        cellPadding: 3,
        lineColor: [226, 232, 240],
        lineWidth: 0.25,
        valign: 'top',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 26, fontStyle: 'bold' },
        2: { cellWidth: 32 },
        3: { cellWidth: 106 },
      },
      head: [['#', 'Priority', 'Topic', 'Question & Reference']],
      body: data.questions.map((q, idx) => {
        const refPart = q.quote ? `\nReference quote: "${sanitizePdfText(q.quote)}"` : '';
        return [
          String(idx + 1).padStart(2, '0'),
          q.priority.toUpperCase(),
          `${sanitizePdfText(q.category)}\n(${sanitizePdfText(q.title)})`,
          `${sanitizePdfText(q.question)}${refPart}`,
        ];
      }),
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.column.index === 1) {
          const text = String(hookData.cell.raw ?? '');
          hookData.cell.styles.textColor =
            text === 'HIGH' ? [185, 28, 28] : [180, 83, 9];
        }
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } })
      .lastAutoTable?.finalY;
    canvas.y = (typeof finalY === 'number' ? finalY : canvas.y + 20) + 7;
  }

  // Key Project Decisions Summary Block
  const decisionBullets: string[] = [
    `Agreed scope: ${data.counts.confirmed} confirmed requirement${data.counts.confirmed === 1 ? '' : 's'} (${data.counts.accepted} accepted) and ${data.counts.exclusions} explicit exclusion${data.counts.exclusions === 1 ? '' : 's'}.`,
    `Unresolved items: ${data.counts.unclear} unclear item${data.counts.unclear === 1 ? '' : 's'}, ${data.counts.missing} missing item${data.counts.missing === 1 ? '' : 's'}, and ${data.counts.questions} open client question${data.counts.questions === 1 ? '' : 's'}.`,
    data.counts.questions > 0
      ? 'Recommended next step: Share Section 07 questions with the client and confirm working assumptions before issuing final pricing or delivery dates.'
      : 'Recommended next step: Review confirmed deliverables and proceed to project kickoff.',
  ];

  canvas.drawCalloutBlock({
    heading: 'Key Project Decisions & Readiness',
    badgeLabel: data.counts.confirmed > 0 ? 'CONFIRMED' : 'UNCLEAR',
    bodyLines: decisionBullets.map((b) => `* ${b}`),
    palette:
      data.counts.confirmed > 0 && data.counts.questions === 0
        ? STATUS_STYLE_MAP.CONFIRMED
        : {
            text: COLORS.indigoDark,
            bg: COLORS.indigoBg,
            border: COLORS.indigoBorder,
          },
  });

  // Working Assumptions (never presented as confirmed facts)
  if (data.assumptions.length > 0) {
    canvas.drawCalloutBlock({
      heading: 'Working Assumptions (NOT Confirmed Facts - Requires Client Sign-Off)',
      badgeLabel: 'UNCLEAR',
      bodyLines: data.assumptions.map(
        (a, i) =>
          `${i + 1}. For "${a.term}"${a.sourceQuote ? ` ("${a.sourceQuote}")` : ''}: ${a.assumption}`
      ),
      palette: STATUS_STYLE_MAP.UNCLEAR,
    });
  }

  // Risks & Dependencies — ONLY shown when supported by actual project data
  if (data.risksAndDependencies.length > 0) {
    canvas.drawCalloutBlock({
      heading: 'Risks & Dependencies (Evidenced by Current Analysis)',
      badgeLabel: 'MISSING',
      bodyLines: data.risksAndDependencies.map(
        (r, i) => `${i + 1}. [${r.severity}] ${r.title}: ${r.detail}`
      ),
      palette: STATUS_STYLE_MAP.MISSING,
    });
  }

  // Review & Sign-Off Block
  canvas.drawReviewSignOffBlock(data);

  // Final pass: render headers/footers on pages 2..N and exact page numbers in TOC
  canvas.finalizeHeadersFootersAndToc(data);

  const arrayBuffer = doc.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuffer);
  const blob =
    typeof Blob !== 'undefined'
      ? new Blob([bytes], { type: 'application/pdf' })
      : (doc.output('blob') as Blob);

  return {
    doc,
    bytes,
    blob,
    pageCount: doc.getNumberOfPages(),
  };
}

export function generateProjectBriefPdf(
  project: ScopeProject,
  options?: GeneratePdfOptions
): GeneratedPdfResult {
  const data = extractPdfBriefData(project, options);
  const rendered = renderScopeBriefPdf(data);
  const filename = buildPdfFilename(data.projectTitle, data.versionNumber);

  return {
    blob: rendered.blob,
    bytes: rendered.bytes,
    filename,
    pageCount: rendered.pageCount,
    data,
  };
}

export interface DownloadPdfOptions extends GeneratePdfOptions {
  generator?: (
    project: ScopeProject,
    options?: GeneratePdfOptions
  ) => GeneratedPdfResult;
}

/**
 * Generates and immediately triggers a direct browser file download for the
 * given project's client-ready PDF brief, cleaning up the temporary Blob URL.
 */
export function downloadProjectBriefPdf(
  project: ScopeProject,
  options?: DownloadPdfOptions
): GeneratedPdfResult {
  const generator = options?.generator ?? generateProjectBriefPdf;
  const result = generator(project, options);

  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    throw new Error('Direct PDF download is unavailable in this environment.');
  }

  const objectUrl = URL.createObjectURL(result.blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = result.filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (err) {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
    throw err instanceof Error
      ? err
      : new Error('Unable to trigger PDF download in this browser.');
  }

  if (typeof URL.revokeObjectURL === 'function') {
    const schedule =
      typeof window !== 'undefined' && typeof window.setTimeout === 'function'
        ? window.setTimeout
        : setTimeout;
    schedule(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1000);
  }

  return result;
}
