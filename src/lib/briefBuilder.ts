import type { Category, Item, Label } from '../engine/types';
import {
  buildActiveItemMap,
  getActiveConflicts,
  getActiveDomainLabels,
  getActiveParent,
  getActiveSubsumedItems,
  getActiveSubsumer,
  isItemContradictory,
  normalizeReviewItemRelationships,
  remapItemRelationshipIds,
} from './itemRelationships';
import {
  getSelectedInterpretationText,
  type VagueTermResolution,
} from './vagueTermTranslator';

export type ReviewStatus = 'pending' | 'accepted' | 'removed';
export type RequirementSourceOrigin = 'initial_request' | 'client_reply';

export interface ReviewItem extends Item {
  status: ReviewStatus;
  edited?: boolean;
  originalTitle?: string;
  originalLabel?: Label;
  sourceOrigin?: RequirementSourceOrigin;
  sourceVersionNumber?: number;
  notRepeatedInLatestReply?: boolean;
}

export interface ChecklistItem {
  id: string;
  title: string;
  category: Category;
  quote?: string;
  accepted: boolean;
  checked: boolean;
  isExclusion: boolean;
  parentId?: string;
  parentTitle?: string;
  isChildTask?: boolean;
  domain?: string;
}

export type QuestionPriority = 'High' | 'Medium';

export interface ClientQuestion {
  id: string;
  itemId: string;
  priority: QuestionPriority;
  category: Category;
  title: string;
  question: string;
  quote?: string;
  reason?: string;
  accepted: boolean;
  isContradiction?: boolean;
  parentTitle?: string;
}

export const SAMPLE_REQUEST = 'Build a modern website quickly.';
export const MAX_INPUT_CHARS = 30000;
export const LONG_INPUT_THRESHOLD = 5000;

const CHECKLIST_EXCLUDED_CATEGORIES = new Set<Category>([
  'Budget',
  'Timeline',
  'Content owner',
  'Definition of done',
  'Style',
]);

const NON_ACTIONABLE_ATTRIBUTE_FEATURE_TITLES = new Set<string>([
  'responsive design',
  'company information',
  'product details',
]);

export function toReviewItems(
  engineItems: Item[],
  meta?: {
    sourceOrigin?: RequirementSourceOrigin;
    sourceVersionNumber?: number;
    idPrefix?: string;
  }
): ReviewItem[] {
  const remapped = remapItemRelationshipIds(engineItems, meta?.idPrefix);
  const reviewItems: ReviewItem[] = remapped.map((item) => ({
    ...item,
    status: 'pending',
    originalTitle: item.title,
    originalLabel: item.label,
    sourceOrigin: meta?.sourceOrigin,
    sourceVersionNumber: meta?.sourceVersionNumber,
  }));
  return normalizeReviewItemRelationships(reviewItems);
}

function normKey(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function buildChecklist(
  items: ReviewItem[],
  checkedIds: Record<string, boolean>
): { deliverables: ChecklistItem[]; exclusions: ChecklistItem[] } {
  const activeById = buildActiveItemMap(items);
  const activeConfirmed = items.filter(
    (item) => item.status !== 'removed' && item.label === 'Confirmed'
  );

  const exclusions: ChecklistItem[] = [];
  const eligibleDeliverableItems: ReviewItem[] = [];
  const hasExplicitDeliverable = activeConfirmed.some(
    (i) => i.category === 'Deliverable'
  );
  const seenKeys = new Set<string>();

  for (const item of activeConfirmed) {
    if (item.category === 'Exclusion') {
      exclusions.push({
        id: item.id,
        title: item.title,
        category: item.category,
        quote: item.evidence?.quote,
        accepted: item.status === 'accepted',
        checked: Boolean(checkedIds[item.id]),
        isExclusion: true,
        domain: item.domain,
      });
      continue;
    }

    if (CHECKLIST_EXCLUDED_CATEGORIES.has(item.category)) {
      continue;
    }

    // Do not duplicate subsumed generic requirements in the checklist
    if (getActiveSubsumer(item, activeById)) {
      continue;
    }

    const activeParent = getActiveParent(item, activeById);
    const hasConfirmedDeliverableParent = Boolean(
      activeParent &&
        activeParent.label === 'Confirmed' &&
        !CHECKLIST_EXCLUDED_CATEGORIES.has(activeParent.category) &&
        !getActiveSubsumer(activeParent, activeById)
    );

    // Features become checklist tasks when they are child tasks of an active parent deliverable
    // or represent independently actionable capabilities (never passive attributes when a Deliverable exists).
    if (
      item.category === 'Feature' &&
      !hasConfirmedDeliverableParent &&
      !item.edited &&
      hasExplicitDeliverable &&
      NON_ACTIONABLE_ATTRIBUTE_FEATURE_TITLES.has(normKey(item.title))
    ) {
      continue;
    }

    const dedupKey = `${item.category}|${normKey(item.title)}|${normKey(item.evidence?.quote ?? '')}`;
    if (seenKeys.has(dedupKey)) {
      continue;
    }
    seenKeys.add(dedupKey);
    eligibleDeliverableItems.push(item);
  }

  const eligibleIdSet = new Set(eligibleDeliverableItems.map((i) => i.id));
  const childrenByParent = new Map<string, ReviewItem[]>();
  const topLevelItems: ReviewItem[] = [];

  for (const item of eligibleDeliverableItems) {
    const parent = getActiveParent(item, activeById);
    if (parent && eligibleIdSet.has(parent.id)) {
      const list = childrenByParent.get(parent.id) ?? [];
      list.push(item);
      childrenByParent.set(parent.id, list);
    } else {
      topLevelItems.push(item);
    }
  }

  const deliverables: ChecklistItem[] = [];
  const emittedIds = new Set<string>();

  const pushChecklistHierarchy = (
    item: ReviewItem,
    parent?: ReviewItem
  ) => {
    if (emittedIds.has(item.id)) return;
    emittedIds.add(item.id);
    deliverables.push({
      id: item.id,
      title: item.title,
      category: item.category,
      quote: item.evidence?.quote,
      accepted: item.status === 'accepted',
      checked: Boolean(checkedIds[item.id]),
      isExclusion: false,
      ...(parent
        ? {
            parentId: parent.id,
            parentTitle: parent.title,
            isChildTask: true,
          }
        : {}),
      ...(item.domain ? { domain: item.domain } : {}),
    });

    const children = childrenByParent.get(item.id) ?? [];
    for (const child of children) {
      pushChecklistHierarchy(child, item);
    }
  };

  for (const top of topLevelItems) {
    pushChecklistHierarchy(top);
  }

  // Safety pass in case any item was only reachable from a cycle/orphan
  for (const item of eligibleDeliverableItems) {
    if (!emittedIds.has(item.id)) {
      pushChecklistHierarchy(item);
    }
  }

  return { deliverables, exclusions };
}

function buildContradictionQuestion(
  primary: ReviewItem,
  peers: ReviewItem[]
): string {
  const peer = peers[0];
  const qA = primary.evidence?.quote ? `"${primary.evidence.quote}"` : `"${primary.title}"`;
  const qB = peer?.evidence?.quote ? `"${peer.evidence.quote}"` : peer ? `"${peer.title}"` : null;

  if (!qB) {
    return `You mentioned ${qA} alongside conflicting wording — could you confirm what should be included?`;
  }

  const cleanSubject = primary.title.replace(/^excluded:\s*/i, '').trim().toLowerCase();

  if (
    primary.category === 'Exclusion' ||
    peer?.category === 'Exclusion' ||
    primary.modality === 'excluded' ||
    peer?.modality === 'excluded'
  ) {
    return `Earlier the request mentioned ${qA}, and elsewhere ${qB} — should ${cleanSubject} be included in or excluded from this project?`;
  }

  if (primary.category === 'Budget') {
    return `The request mentions two different budget figures (${qA} and ${qB}) — which budget should we use for planning?`;
  }

  if (primary.category === 'Timeline') {
    return `The request mentions two conflicting timeline details (${qA} and ${qB}) — which date or timeframe should we target?`;
  }

  if (cleanSubject === 'page count') {
    return `The request mentions two different page counts (${qA} and ${qB}) — how many pages are required?`;
  }

  return `There are conflicting statements in the request (${qA} vs ${qB}) regarding ${cleanSubject} — which option should we follow?`;
}

function extractSectionHeaderFromNote(note?: string): string | null {
  if (!note) return null;
  const m = /Listed under "([^"]+)" section/i.exec(note);
  return m ? m[1] : null;
}

function defaultQuestionFor(
  item: ReviewItem,
  activeById: Map<string, ReviewItem>
): string {
  const quoteText = item.evidence?.quote ? `"${item.evidence.quote}"` : null;

  if (item.label === 'Missing') {
    switch (item.title) {
      case 'Deliverable':
        return 'What are we building specifically (e.g., marketing website, landing page, or web application)?';
      case 'Pages and features':
        return 'Which specific pages (e.g., Home, About, Contact) and interactive features (e.g., forms, blog, booking, payments) are required?';
      case 'Timeline':
        return 'What is your target launch date or preferred timeline, and are there any fixed milestones?';
      case 'Budget':
        return 'What is your approved budget range and currency for this project?';
      case 'Content owner':
        return 'Who will write and supply the text, images, and brand assets, and when will they be ready?';
      case 'Definition of done':
        return 'How will we both know the project is complete and ready for final sign-off?';
      default:
        return `Please clarify the requirements for ${item.title.toLowerCase()}.`;
    }
  }

  const conflicts = getActiveConflicts(item, activeById);
  if (item.modality === 'contradiction' || conflicts.length > 0) {
    return buildContradictionQuestion(item, conflicts);
  }

  const parent = getActiveParent(item, activeById);
  const parentContext = parent ? ` as part of ${parent.title}` : '';

  if (
    item.modality === 'unclear_scope' ||
    item.note === 'Needs review: scope not assumed'
  ) {
    return quoteText
      ? `You wrote ${quoteText} — what additional scope, pages, or capabilities do you expect beyond that?`
      : `What additional scope do you expect for ${item.title.toLowerCase()}?`;
  }

  if (item.modality === 'unclear_section') {
    const header = extractSectionHeaderFromNote(item.note) ?? 'Optional';
    return quoteText
      ? `You listed ${quoteText} under "${header}" — should "${item.title}" be included in the initial release${parentContext} or saved for a later phase?`
      : `You listed "${item.title}" under "${header}" — should it be included in the initial release${parentContext} or saved for a later phase?`;
  }

  if (item.modality === 'unclear_hedged' || item.note === 'Hedged wording') {
    if (item.category === 'Budget') {
      return quoteText
        ? `You mentioned ${quoteText} tentatively — could you confirm your approved budget range and currency?`
        : 'Could you confirm your approved budget range and currency?';
    }
    if (item.category === 'Timeline') {
      return quoteText
        ? `You mentioned ${quoteText} — what exact launch date or timeframe in weeks/months do you need?`
        : 'What exact target date or duration in weeks/months are you aiming for?';
    }
    if (item.category === 'Style') {
      return quoteText
        ? `You described the style as ${quoteText} — could you share 2–3 example websites or clarify the visual direction you want?`
        : 'Could you share 2–3 reference websites or describe the visual direction you want?';
    }
    return quoteText
      ? `You mentioned ${quoteText} tentatively — should "${item.title}" be included in this initial scope${parentContext}, or left for a later phase?`
      : `Should "${item.title}" be included in this initial scope${parentContext} or deferred?`;
  }

  if (
    item.modality === 'unclear_negated' ||
    item.note === 'Negated wording, please review'
  ) {
    return quoteText
      ? `You mentioned ${quoteText} — could you confirm what should be included or excluded here?`
      : `Could you clarify what is required or excluded for ${item.title.toLowerCase()}?`;
  }

  if (item.category === 'Style') {
    return quoteText
      ? `You described the style as ${quoteText} — could you share 2–3 example websites or clarify the visual direction you want?`
      : 'Could you share 2–3 reference websites or describe the visual direction you want?';
  }

  if (item.category === 'Timeline') {
    return quoteText
      ? `You mentioned ${quoteText} — what exact launch date or timeframe in weeks/months do you need?`
      : 'What exact target date or duration in weeks/months are you aiming for?';
  }

  if (item.category === 'Budget') {
    return quoteText
      ? `You mentioned ${quoteText} — could you confirm your exact budget figure and currency?`
      : 'Could you confirm your target budget figure and currency?';
  }

  return quoteText
    ? `Could you clarify what you need for ${item.title.toLowerCase()}${parentContext} (${quoteText})?`
    : `Could you clarify what you need for ${item.title.toLowerCase()}${parentContext}?`;
}

function priorityFor(
  item: ReviewItem,
  activeById: Map<string, ReviewItem>
): QuestionPriority {
  if (item.label === 'Missing') {
    return 'High';
  }
  if (isItemContradictory(item, activeById)) {
    return 'High';
  }
  if (item.modality === 'unclear_section') {
    return 'Medium';
  }
  if (
    item.category === 'Deliverable' ||
    item.category === 'Timeline' ||
    item.category === 'Budget' ||
    item.category === 'Content owner' ||
    item.category === 'Definition of done' ||
    item.modality === 'unclear_scope' ||
    item.modality === 'unclear_negated' ||
    item.note === 'Needs review: scope not assumed' ||
    item.note === 'Negated wording, please review'
  ) {
    return 'High';
  }
  return 'Medium';
}

export function buildClientQuestions(
  items: ReviewItem[],
  customQuestions: Record<string, string>
): ClientQuestion[] {
  const activeById = buildActiveItemMap(items);
  const candidates = items.filter(
    (item) =>
      item.status !== 'removed' &&
      (item.label === 'Missing' || item.label === 'Unclear')
  );

  const seenConflictClusters = new Set<string>();
  const seenQuestionKeys = new Set<string>();
  const questions: ClientQuestion[] = [];

  for (const item of candidates) {
    const hasCustomQuestion =
      typeof customQuestions[item.id] === 'string' &&
      customQuestions[item.id].trim().length > 0;

    // Avoid generating a duplicate question for a subsumed generic Unclear item when the specific Unclear item is active
    const subsumer = getActiveSubsumer(item, activeById);
    if (!hasCustomQuestion && subsumer && subsumer.label === 'Unclear') {
      continue;
    }

    const conflicts = getActiveConflicts(item, activeById);
    const isContradiction = isItemContradictory(item, activeById);
    if (!hasCustomQuestion && isContradiction && conflicts.length > 0) {
      const clusterIds = [item.id, ...conflicts.map((c) => c.id)].sort();
      const clusterKey = clusterIds.join('|');
      if (seenConflictClusters.has(clusterKey)) {
        continue;
      }
      seenConflictClusters.add(clusterKey);
    }

    const questionText = hasCustomQuestion
      ? customQuestions[item.id].trim()
      : defaultQuestionFor(item, activeById);

    const dedupKey = normKey(questionText);
    if (!hasCustomQuestion && seenQuestionKeys.has(dedupKey)) {
      continue;
    }
    seenQuestionKeys.add(dedupKey);

    const parent = getActiveParent(item, activeById);
    const conflictQuotes = conflicts
      .map((c) => (c.evidence?.quote ? `"${c.evidence.quote}"` : c.title))
      .join(', ');
    const quoteDisplay =
      isContradiction && conflicts.length > 0 && item.evidence?.quote
        ? `${item.evidence.quote} (vs ${conflictQuotes})`
        : item.evidence?.quote;

    questions.push({
      id: `q-${item.id}`,
      itemId: item.id,
      priority: priorityFor(item, activeById),
      category: item.category,
      title: item.title,
      question: questionText,
      quote: quoteDisplay,
      reason: isContradiction
        ? 'Conflicting statements in request — confirm without assuming'
        : item.note ??
          (item.label === 'Missing'
            ? 'Not mentioned in request'
            : 'Needs clarification'),
      accepted: item.status === 'accepted',
      ...(isContradiction ? { isContradiction: true } : {}),
      ...(parent ? { parentTitle: parent.title } : {}),
    });
  }

  return questions.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority === 'High' ? -1 : 1;
    }
    return 0;
  });
}

export function synthesizeDraftBrief(
  items: ReviewItem[],
  questions: ClientQuestion[],
  vagueResolutions?: Record<string, VagueTermResolution>
): string {
  const active = items.filter((i) => i.status !== 'removed');
  const activeById = buildActiveItemMap(items);
  const detectedDomains = getActiveDomainLabels(items);

  const confirmedAll = active.filter(
    (i) => i.label === 'Confirmed' && i.category !== 'Exclusion'
  );
  const confirmed = confirmedAll.filter((i) => {
    const subsumer = getActiveSubsumer(i, activeById);
    return !(subsumer && subsumer.label === 'Confirmed' && subsumer.category !== 'Exclusion');
  });
  const confirmedIdSet = new Set(confirmed.map((i) => i.id));

  const exclusions = active.filter(
    (i) => i.label === 'Confirmed' && i.category === 'Exclusion'
  );
  const unclearAll = active.filter((i) => i.label === 'Unclear');
  const unclear = unclearAll.filter((i) => {
    const subsumer = getActiveSubsumer(i, activeById);
    return !(subsumer && subsumer.label === 'Unclear');
  });
  const missing = active.filter((i) => i.label === 'Missing');

  const lines: string[] = [];
  lines.push('PROJECT BRIEF (DRAFT)');
  if (detectedDomains.length > 0) {
    lines.push(`Detected Scope Domain(s): ${detectedDomains.join(', ')}`);
  }
  lines.push('');

  lines.push('1. Confirmed Scope & Facts');
  if (confirmed.length === 0) {
    lines.push('- No confirmed requirements yet. Review or edit items to confirm scope.');
  } else {
    const confirmedChildrenByParent = new Map<string, ReviewItem[]>();
    const topConfirmed: ReviewItem[] = [];

    for (const item of confirmed) {
      const parent = getActiveParent(item, activeById);
      if (parent && confirmedIdSet.has(parent.id)) {
        const list = confirmedChildrenByParent.get(parent.id) ?? [];
        list.push(item);
        confirmedChildrenByParent.set(parent.id, list);
      } else {
        topConfirmed.push(item);
      }
    }

    const formatConfirmedLine = (item: ReviewItem, indent: string, parentForContext?: ReviewItem): string => {
      const statusTag = item.status === 'accepted' ? '[Accepted]' : '[Pending review]';
      const quotePart = item.evidence?.quote ? ` — based on "${item.evidence.quote}"` : '';
      const subsumed = getActiveSubsumedItems(item, activeById)
        .filter((g) => g.label === 'Confirmed')
        .map((g) => g.title);
      const subsumedPart =
        subsumed.length > 0 ? ` [Covers: ${Array.from(new Set(subsumed)).join(', ')}]` : '';
      const parentPart = parentForContext ? ` [Part of: ${parentForContext.title}]` : '';
      const notePart = item.note ? ` (${item.note})` : '';
      return `${indent}- ${item.category}: ${item.title}${quotePart}${subsumedPart}${parentPart}${notePart} ${statusTag}`;
    };

    const emittedConfirmed = new Set<string>();
    const renderConfirmedTree = (item: ReviewItem, depth: number) => {
      if (emittedConfirmed.has(item.id)) return;
      emittedConfirmed.add(item.id);
      const indent = '  '.repeat(depth);
      const activeParent = depth === 0 ? getActiveParent(item, activeById) : undefined;
      const nonConfirmedParent =
        activeParent && !confirmedIdSet.has(activeParent.id) ? activeParent : undefined;
      lines.push(formatConfirmedLine(item, indent, nonConfirmedParent));
      const children = confirmedChildrenByParent.get(item.id) ?? [];
      for (const child of children) {
        renderConfirmedTree(child, depth + 1);
      }
    };

    for (const item of topConfirmed) {
      renderConfirmedTree(item, 0);
    }
    for (const item of confirmed) {
      if (!emittedConfirmed.has(item.id)) {
        renderConfirmedTree(item, 0);
      }
    }
  }
  lines.push('');

  lines.push('2. Explicit Exclusions (Out of Scope)');
  if (exclusions.length === 0) {
    lines.push('- None stated in the request.');
  } else {
    for (const item of exclusions) {
      const quotePart = item.evidence?.quote ? ` — based on "${item.evidence.quote}"` : '';
      lines.push(`- ${item.title}${quotePart}`);
    }
  }
  lines.push('');

  lines.push('3. Unclear Requirements (Do Not Assume)');
  if (unclear.length === 0) {
    lines.push('- None.');
  } else {
    for (const item of unclear) {
      const quotePart = item.evidence?.quote ? ` — quote: "${item.evidence.quote}"` : '';
      const reasonPart = item.note ? ` (${item.note})` : '';
      const conflicts = getActiveConflicts(item, activeById);
      const isConflict = isItemContradictory(item, activeById);
      const conflictPart =
        isConflict && conflicts.length > 0
          ? ` [Contradicts: ${conflicts
              .map((c) => `${c.title}${c.evidence?.quote ? ` ("${c.evidence.quote}")` : ''}`)
              .join('; ')}]`
          : '';
      const prefixTag = isConflict ? '[Contradiction — do not assume]' : '[Needs clarification]';
      const parent = getActiveParent(item, activeById);
      const parentPart = parent ? ` [Part of: ${parent.title}]` : '';
      const assumption = getSelectedInterpretationText(vagueResolutions?.[item.id]);
      const assumptionPart = assumption
        ? ` [Working assumption — needs client confirmation: "${assumption}"]`
        : '';
      lines.push(
        `- ${prefixTag} ${item.category}: ${item.title}${quotePart}${reasonPart}${conflictPart}${parentPart}${assumptionPart}`
      );
    }
  }
  lines.push('');

  lines.push('4. Missing Information');
  if (missing.length === 0) {
    lines.push('- All core scope areas were mentioned.');
  } else {
    for (const item of missing) {
      lines.push(`- [Missing] ${item.title}: Not specified in request.`);
    }
  }

  if (questions.length > 0) {
    lines.push('');
    lines.push('5. Open Questions to Confirm Before Starting');
    for (const q of questions) {
      lines.push(`- [${q.priority}] ${q.question}`);
    }
  }

  return lines.join('\n');
}

export function formatFullCopyOutput(
  briefText: string,
  deliverables: ChecklistItem[],
  exclusions: ChecklistItem[],
  questions: ClientQuestion[]
): string {
  const sections: string[] = [briefText.trim()];

  sections.push('');
  sections.push('---');
  sections.push('DELIVERABLES CHECKLIST');
  if (deliverables.length === 0) {
    sections.push('- [ ] No confirmed deliverables yet');
  } else {
    for (const d of deliverables) {
      const indent = d.isChildTask ? '  ' : '';
      const mark = d.checked ? 'x' : ' ';
      const quote = d.quote ? ` ("${d.quote}")` : '';
      sections.push(`${indent}- [${mark}] ${d.title} (${d.category})${quote}`);
    }
  }

  if (exclusions.length > 0) {
    sections.push('');
    sections.push('EXCLUDED FROM SCOPE');
    for (const ex of exclusions) {
      const quote = ex.quote ? ` ("${ex.quote}")` : '';
      sections.push(`- ${ex.title}${quote}`);
    }
  }

  sections.push('');
  sections.push('PRIORITISED CLIENT QUESTIONS');
  if (questions.length === 0) {
    sections.push('- No open questions.');
  } else {
    questions.forEach((q, idx) => {
      const quote = q.quote ? ` (ref: "${q.quote}")` : '';
      sections.push(`${idx + 1}. [${q.priority}] ${q.question}${quote}`);
    });
  }

  return sections.join('\n');
}
