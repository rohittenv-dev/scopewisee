import {
  HEDGE,
  NEGATOR_AFTER,
  NEGATOR_BEFORE,
  NOT_JUST,
  type Rule,
} from './rules';
import type { ClauseSpan } from './textParser';
import type { Category, Item, ItemModality, Label } from './types';

const SINGULAR_NEGATOR_AFTER =
  /^\s*(?:system|feature|page|section|functionality|option)?\s*(?:is\s*not (?:needed|required|necessary)|isn['’]t (?:needed|required|necessary)|not (?:needed|required|necessary)|no longer needed|(?:is)\s+(?:out of scope|excluded|unnecessary))\b/i;

const POSITIVE_INCLUSION_VERB_BEFORE =
  /\b(?:need|needs|want|wants|add|include|build|create|make|design|require|requires)\b/i;

const POSITIVE_REASSERTION_BEFORE_RE =
  /\b(?:do\s+(?:include|add|build|create|make|need|want|require|have|support)|definitely\s+(?:need|want|include|add|have|require)|certainly\s+(?:need|want|include|add|have)|must\s+(?:include|have|add|support|keep)|actually\s+(?:need|want|include|add|build)|now\s+(?:need|want|require|include)|(?:still|always)\s+(?:need|want|include|require)|(?:please|instead|rather)\s+(?:include|add|build|need|want|keep|support))\b/gi;

const DOUBLE_NEGATION_BEFORE_RE =
  /\b(?:do\s+not|don['’]t|does\s+not|doesn['’]t|did\s+not|didn['’]t|won['’]t|will\s+not|never|no\s+longer)\s+(?:exclude|excluding|omit|omitting|skip|skipping)\b/i;

const NOT_JUST_SCOPE_PIVOT_RE =
  /\b(?:but\s+also|but|however|also|as\s+well\s+as|along\s+with|plus|instead(?!\s+of\b)|rather(?!\s+than\b)|actually)\b/gi;

export interface MatchModalityResult {
  category: Category;
  label: Label;
  title: string;
  note?: string;
  modality: ItemModality;
  expandEvidence: boolean;
  /** Offset in `input` to use when expanding evidence backwards (inherited negation/hedge start or clause.start). */
  contextStartOffset?: number;
}

function findLastMatchIndex(text: string, re: RegExp): number {
  const globalRe = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  let lastIndex = -1;
  for (const m of text.matchAll(globalRe)) {
    lastIndex = m.index ?? lastIndex;
  }
  return lastIndex;
}

export function hasTrailingNegation(before: string, after: string): boolean {
  const immediateAfter = after.split(/\b(?:and|or|but|however|instead|rather)\b/i)[0] ?? after;
  if (SINGULAR_NEGATOR_AFTER.test(immediateAfter)) {
    return true;
  }

  // Coordinated negation ("Payments and login are not needed", "Payments or login is not needed")
  // only propagates backwards if no positive inclusion verb already precedes the first item.
  if (!POSITIVE_INCLUSION_VERB_BEFORE.test(before)) {
    if (/\b(?:are\s*not|aren['’]t)\s+(?:needed|required|necessary|in\s+scope)\b/i.test(after)) {
      return true;
    }
    if (
      /^\s*\bor\b[^.!?\n]*\b(?:is\s*not|isn['’]t)\s+(?:needed|required|necessary)\b/i.test(
        after.slice(immediateAfter.length)
      )
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Evaluates whether `not just / not only` applies specifically to the current
 * rule match rather than tainting an entire multi-item clause.
 */
export function isScopedNotJust(before: string): boolean {
  const lastPivotIdx = findLastMatchIndex(before, NOT_JUST_SCOPE_PIVOT_RE);
  const scopedBefore = lastPivotIdx >= 0 ? before.slice(lastPivotIdx) : before;
  if (!NOT_JUST.test(scopedBefore)) {
    return false;
  }

  // If "not just" appeared inside a prior positive-linked phrase before a new verb, don't bleed forward
  const notJustIdx = findLastMatchIndex(scopedBefore, NOT_JUST);
  const afterNotJust = scopedBefore.slice(Math.max(0, notJustIdx));
  if (
    /\b(?:we|i|they|it)\s+(?:definitely\s+)?(?:need|needs|want|wants|require|requires|must\s+have)\b/i.test(
      afterNotJust
    ) &&
    notJustIdx > -1
  ) {
    // Only consider reassertion after "not just <other>" if another verb re-introduces a new target
    const verbMatch = /\b(?:we|i|they|it)\s+(?:definitely\s+)?(?:need|needs|want|wants|require|requires)\b/i.exec(
      afterNotJust
    );
    if (verbMatch && verbMatch.index > 0) {
      return false;
    }
  }

  return true;
}

/**
 * Evaluates negation within `before` while letting closer positive reassertion
 * or explicit double negation ("do not exclude X") override earlier negators.
 */
export function hasActiveNegatorBefore(before: string): boolean {
  if (DOUBLE_NEGATION_BEFORE_RE.test(before)) {
    return false;
  }
  const lastNegatorIdx = findLastMatchIndex(before, NEGATOR_BEFORE);
  if (lastNegatorIdx < 0) {
    return false;
  }
  const lastPositiveIdx = findLastMatchIndex(before, POSITIVE_REASSERTION_BEFORE_RE);
  if (lastPositiveIdx > lastNegatorIdx) {
    return false;
  }
  return true;
}

export function evaluateMatchModality(params: {
  clause: ClauseSpan;
  trailingQualifierText: string;
  before: string;
  after: string;
  rule: Rule;
  vague: boolean;
}): MatchModalityResult {
  const { clause, trailingQualifierText, before, after, rule, vague } = params;

  const hasNotJust = isScopedNotJust(before);
  const hasHedge =
    clause.inheritedHedgeStart !== undefined ||
    HEDGE.test(clause.text) ||
    (trailingQualifierText.length > 0 && HEDGE.test(trailingQualifierText));

  const immediateAfter = after.split(/\b(?:and|or|but|however|instead|rather)\b/i)[0] ?? '';
  const negBefore = hasActiveNegatorBefore(before);
  const hasInheritedNeg =
    clause.inheritedNegationStart !== undefined &&
    !POSITIVE_INCLUSION_VERB_BEFORE.test(before) &&
    findLastMatchIndex(before, POSITIVE_REASSERTION_BEFORE_RE) < 0;

  const hasNegation =
    hasInheritedNeg ||
    negBefore ||
    NEGATOR_AFTER.test(immediateAfter) ||
    hasTrailingNegation(before, after);

  if (hasNotJust) {
    return {
      category: rule.category,
      label: 'Unclear',
      title: rule.title,
      note: 'Needs review: scope not assumed',
      modality: 'unclear_scope',
      expandEvidence: true,
      contextStartOffset: clause.start,
    };
  }

  if (clause.sectionContext?.kind === 'excluded') {
    const header = clause.sectionContext.headerTitle;
    if (vague) {
      return {
        category: rule.category,
        label: 'Unclear',
        title: rule.title,
        note: `Listed under "${header}" section — review vague term`,
        modality: 'excluded',
        expandEvidence: true,
        contextStartOffset: clause.start,
      };
    }
    if (
      rule.category === 'Feature' ||
      rule.category === 'Pages' ||
      rule.category === 'Deliverable'
    ) {
      return {
        category: 'Exclusion',
        label: 'Confirmed',
        title: `Excluded: ${rule.title}`,
        note: `Listed under "${header}" section`,
        modality: 'excluded',
        expandEvidence: true,
        contextStartOffset: clause.start,
      };
    }
    return {
      category: rule.category,
      label: 'Unclear',
      title: rule.title,
      note: `Listed under "${header}" section — please review`,
      modality: 'unclear_negated',
      expandEvidence: true,
      contextStartOffset: clause.start,
    };
  }

  if (hasNegation) {
    const contextStartOffset =
      hasInheritedNeg && !negBefore && clause.inheritedNegationStart !== undefined
        ? clause.inheritedNegationStart
        : clause.start;

    if (rule.category === 'Feature' || rule.category === 'Pages') {
      return {
        category: 'Exclusion',
        label: 'Confirmed',
        title: `Excluded: ${rule.title}`,
        modality: 'excluded',
        expandEvidence: true,
        contextStartOffset,
      };
    }
    return {
      category: rule.category,
      label: 'Unclear',
      title: rule.title,
      note: 'Negated wording, please review',
      modality: 'unclear_negated',
      expandEvidence: true,
      contextStartOffset,
    };
  }

  if (hasHedge) {
    const contextStartOffset =
      clause.inheritedHedgeStart !== undefined && !HEDGE.test(clause.text)
        ? clause.inheritedHedgeStart
        : clause.start;

    return {
      category: rule.category,
      label: 'Unclear',
      title: rule.title,
      note: 'Hedged wording',
      modality: 'unclear_hedged',
      expandEvidence: true,
      contextStartOffset,
    };
  }

  if (clause.sectionContext?.kind === 'unclear_section') {
    const header = clause.sectionContext.headerTitle;
    return {
      category: rule.category,
      label: 'Unclear',
      title: rule.title,
      note: `Listed under "${header}" section — confirm whether included in initial scope`,
      modality: 'unclear_section',
      expandEvidence: true,
      contextStartOffset: clause.start,
    };
  }

  if (vague) {
    return {
      category: rule.category,
      label: 'Unclear',
      title: rule.title,
      modality: 'unclear_hedged',
      expandEvidence: false,
    };
  }

  return {
    category: rule.category,
    label: 'Confirmed',
    title: rule.title,
    modality: 'confirmed',
    expandEvidence: false,
  };
}

// ---------------- INTRA-DOCUMENT CONTRADICTION DETECTION ----------------

const NAMED_PAGE_SUBKEY_RE = /\b(home|about|contact|pricing|services)\s+page\b/i;

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const MONTH_INDEX: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

function stripExcludedPrefix(title: string): string {
  return title.replace(/^excluded:\s*/i, '').trim();
}

function getPolaritySubjectKey(item: Item): string | null {
  if (
    item.category !== 'Feature' &&
    item.category !== 'Pages' &&
    item.category !== 'Exclusion' &&
    item.category !== 'Deliverable'
  ) {
    return null;
  }

  const baseTitle = stripExcludedPrefix(item.title).toLowerCase().replace(/\s+/g, ' ').trim();
  if (baseTitle === 'named page') {
    const quote = item.evidence?.quote ?? '';
    const m = NAMED_PAGE_SUBKEY_RE.exec(quote);
    if (m) {
      return `scope-subject:named page:${m[1].toLowerCase()}`;
    }
    return null;
  }

  return `scope-subject:${baseTitle}`;
}

function isNegativeItem(item: Item): boolean {
  return (
    item.category === 'Exclusion' ||
    item.modality === 'excluded' ||
    item.modality === 'unclear_negated' ||
    item.note === 'Negated wording, please review'
  );
}

function isPositiveOrTentativeInclusion(item: Item): boolean {
  if (item.label === 'Missing') return false;
  if (isNegativeItem(item)) return false;
  if (item.modality === 'unclear_scope') return false;
  return true;
}

function appendConflictNote(item: Item, explanation: string): void {
  const existingParts = (item.note ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);

  if (!existingParts.includes(explanation)) {
    existingParts.push(explanation);
  }

  item.note = existingParts.join('; ');
}

function linkConflictPair(a: Item, b: Item, noteForA: string, noteForB: string): void {
  a.label = 'Unclear';
  b.label = 'Unclear';
  a.modality = 'contradiction';
  b.modality = 'contradiction';

  const aConflicts = new Set(a.conflictWithIds ?? []);
  aConflicts.add(b.id);
  a.conflictWithIds = Array.from(aConflicts);

  const bConflicts = new Set(b.conflictWithIds ?? []);
  bConflicts.add(a.id);
  b.conflictWithIds = Array.from(bConflicts);

  appendConflictNote(a, noteForA);
  appendConflictNote(b, noteForB);
}

const NEGATED_CONSTRAINT_HEDGE_RE =
  /\b(?:around|approx\.?|approximately|roughly|about|nearly|estimated?|est\.?|ballpark|tentative(?:ly)?|proposed|suggested|target|ideally|maybe|might|perhaps|possibly|probably|hopefully|if\s+possible|up\s+to|or\s+so|negotiable|flexible)\b|[~≈]/i;

function isEligibleSingleValueConstraint(item: Item): boolean {
  if (item.label === 'Confirmed' && item.modality === 'confirmed') {
    return true;
  }
  if (item.modality === 'unclear_negated') {
    const quote = item.evidence?.quote ?? '';
    return !NEGATED_CONSTRAINT_HEDGE_RE.test(quote);
  }
  return false;
}

function normalizeCurrencyCode(raw: string): string | null {
  const upper = raw.trim().toUpperCase().replace(/\./g, '');
  if (!upper) return null;
  if (upper.startsWith('CA$') || upper === 'CAD') return 'CAD';
  if (upper.startsWith('AU$') || upper === 'AUD') return 'AUD';
  if (upper.startsWith('NZ$') || upper === 'NZD') return 'NZD';
  if (upper.startsWith('SG$') || upper === 'SGD') return 'SGD';
  if (upper.startsWith('HK$') || upper === 'HKD') return 'HKD';
  if (upper.startsWith('US$') || upper === '$' || upper === 'USD' || upper.startsWith('DOLLAR')) {
    return 'USD';
  }
  if (upper === '₹' || upper === 'INR' || upper === 'RS' || upper.startsWith('RUPEE')) {
    return 'INR';
  }
  if (upper === '€' || upper === 'EUR' || upper.startsWith('EURO')) {
    return 'EUR';
  }
  if (upper === '£' || upper === 'GBP' || upper.startsWith('POUND')) {
    return 'GBP';
  }
  if (upper === '¥' || upper === 'JPY') return 'JPY';
  if (upper === 'AED' || upper === 'CHF') return upper;
  return upper;
}

interface BudgetComparable {
  currency: string | null;
  amounts: number[];
  negated: boolean;
}

function extractBudgetComparable(item: Item): BudgetComparable | null {
  if (item.category !== 'Budget' || !isEligibleSingleValueConstraint(item)) return null;
  const quote = item.evidence?.quote;
  if (!quote) return null;

  const currencyMatches = quote.match(
    /(?:US|CA|AU|NZ|SG|HK)?[$₹€£¥]|\b(?:USD|INR|EUR|GBP|CAD|AUD|SGD|AED|CHF|JPY|Rs\.?|dollars?|rupees?|euros?|pounds?)\b/gi
  );
  const currency = currencyMatches && currencyMatches.length > 0
    ? normalizeCurrencyCode(currencyMatches[0])
    : null;

  const amountRe = /\b(\d+(?:,\d{2,3})*(?:\.\d+)?)\s*([kKmM])?\b/g;
  const amounts: number[] = [];
  for (const m of quote.matchAll(amountRe)) {
    const rawNum = Number.parseFloat(m[1].replace(/,/g, ''));
    if (!Number.isFinite(rawNum)) continue;
    const suffix = (m[2] ?? '').toLowerCase();
    const mult = suffix === 'k' ? 1000 : suffix === 'm' ? 1_000_000 : 1;
    amounts.push(Math.round(rawNum * mult * 100) / 100);
  }

  const negated = isNegativeItem(item);
  if (amounts.length === 0) return null;
  if (negated && (!currency || amounts.length !== 1)) return null;

  amounts.sort((a, b) => a - b);
  return { currency, amounts, negated };
}

function budgetsConflict(a: BudgetComparable, b: BudgetComparable): boolean {
  if (a.negated !== b.negated) {
    if (a.amounts.length === 0 || b.amounts.length === 0) return true;
    if (!a.currency || !b.currency || a.currency !== b.currency) return false;
    return a.amounts.some((valA) =>
      b.amounts.some((valB) => Math.abs(valA - valB) <= 0.001)
    );
  }
  if (a.negated && b.negated) return false;
  if (a.amounts.length === 0 || b.amounts.length === 0) return false;

  if (a.currency && b.currency && a.currency !== b.currency) {
    return true;
  }
  if (a.amounts.length !== b.amounts.length) {
    return true;
  }
  return a.amounts.some((val, idx) => Math.abs(val - b.amounts[idx]) > 0.001);
}

interface DeadlineComparable {
  signature: string;
  year: number | null;
  negated: boolean;
}

function extractDeadlineComparable(item: Item): DeadlineComparable | null {
  if (
    item.category !== 'Timeline' ||
    item.title !== 'Deadline' ||
    !isEligibleSingleValueConstraint(item)
  ) {
    return null;
  }
  const quote = item.evidence?.quote;
  if (!quote) return null;

  const negated = isNegativeItem(item);
  const monthNames = Object.keys(MONTH_INDEX).join('|');

  const isoMatch = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(quote);
  if (isoMatch) {
    return {
      signature: `md:${Number(isoMatch[2])}-${Number(isoMatch[3])}`,
      year: Number(isoMatch[1]),
      negated,
    };
  }

  const slashMatch = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/.exec(quote);
  if (slashMatch) {
    return {
      signature: `slash:${Number(slashMatch[1])}/${Number(slashMatch[2])}`,
      year: Number(slashMatch[3]),
      negated,
    };
  }

  const dayMonthRe = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${monthNames})(?:,?\\s+(20\\d{2}))?\\b`,
    'i'
  );
  const dm = dayMonthRe.exec(quote);
  if (dm) {
    const month = MONTH_INDEX[dm[2].toLowerCase()];
    const day = Number(dm[1]);
    return {
      signature: `md:${month}-${day}`,
      year: dm[3] ? Number(dm[3]) : null,
      negated,
    };
  }

  const monthDayRe = new RegExp(
    `\\b(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`,
    'i'
  );
  const md = monthDayRe.exec(quote);
  if (md) {
    const month = MONTH_INDEX[md[1].toLowerCase()];
    const day = Number(md[2]);
    return {
      signature: `md:${month}-${day}`,
      year: md[3] ? Number(md[3]) : null,
      negated,
    };
  }

  const quarterMatch = /\bq([1-4])(?:\s+(20\d{2}))?\b/i.exec(quote);
  if (quarterMatch) {
    return {
      signature: `q:${quarterMatch[1]}`,
      year: quarterMatch[2] ? Number(quarterMatch[2]) : null,
      negated,
    };
  }

  const modMonthRe = new RegExp(
    `\\b(?:(early|mid|late|end\\s+of)\\s+)?(${monthNames})(?:\\s+(20\\d{2}))?\\b`,
    'i'
  );
  const mm = modMonthRe.exec(quote);
  if (mm) {
    const mod = (mm[1] ?? '').toLowerCase().replace(/\s+/g, '_');
    const month = MONTH_INDEX[mm[2].toLowerCase()];
    return {
      signature: `period:${mod}:${month}`,
      year: mm[3] ? Number(mm[3]) : null,
      negated,
    };
  }

  return null;
}

function deadlinesConflict(a: DeadlineComparable, b: DeadlineComparable): boolean {
  if (a.negated !== b.negated) {
    if (a.signature !== b.signature) return false;
    if (a.year !== null && b.year !== null && a.year !== b.year) return false;
    return true;
  }
  if (a.negated && b.negated) return false;
  if (a.signature !== b.signature) return true;
  if (a.year !== null && b.year !== null && a.year !== b.year) return true;
  return false;
}

interface DurationComparable {
  minDays: number;
  maxDays: number;
  negated: boolean;
}

function parseNumberOrWord(token: string): number | null {
  const lower = token.trim().toLowerCase();
  if (lower in WORD_NUMBERS) return WORD_NUMBERS[lower];
  const n = Number.parseFloat(lower);
  return Number.isFinite(n) ? n : null;
}

function unitDays(unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith('year')) return 365;
  if (u.startsWith('month')) return 30;
  if (u.startsWith('week')) return 7;
  return 1;
}

function extractDurationComparable(item: Item): DurationComparable | null {
  if (
    item.category !== 'Timeline' ||
    item.title !== 'Duration' ||
    !isEligibleSingleValueConstraint(item)
  ) {
    return null;
  }
  const quote = item.evidence?.quote;
  if (!quote) return null;

  const negated = isNegativeItem(item);
  const numPat = '(?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
  const rangeRe = new RegExp(
    `\\b(${numPat})\\s*(?:-|–|—|to)\\s*(${numPat})\\s+(?:(?:business|working)\\s+)?(days?|weeks?|months?|years?)\\b`,
    'i'
  );
  const rm = rangeRe.exec(quote);
  if (rm) {
    const min = parseNumberOrWord(rm[1]);
    const max = parseNumberOrWord(rm[2]);
    const mult = unitDays(rm[3]);
    if (min !== null && max !== null) {
      return { minDays: min * mult, maxDays: max * mult, negated };
    }
  }

  const singleRe = new RegExp(
    `\\b(${numPat})\\s+(?:(?:business|working)\\s+)?(days?|weeks?|months?|years?)\\b`,
    'i'
  );
  const sm = singleRe.exec(quote);
  if (sm) {
    const val = parseNumberOrWord(sm[1]);
    const mult = unitDays(sm[2]);
    if (val !== null) {
      return { minDays: val * mult, maxDays: val * mult, negated };
    }
  }

  return null;
}

function durationsConflict(a: DurationComparable, b: DurationComparable): boolean {
  if (a.negated !== b.negated) {
    return Math.abs(a.minDays - b.minDays) <= 0.01 && Math.abs(a.maxDays - b.maxDays) <= 0.01;
  }
  if (a.negated && b.negated) return false;
  return Math.abs(a.minDays - b.minDays) > 0.01 || Math.abs(a.maxDays - b.maxDays) > 0.01;
}

function extractPageCount(item: Item): number | null {
  const baseTitle = stripExcludedPrefix(item.title).toLowerCase();
  if (baseTitle !== 'page count') return null;
  if (item.label !== 'Confirmed' || item.modality !== 'confirmed') return null;
  const quote = item.evidence?.quote;
  if (!quote) return null;

  const m = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)[\s-]+pages?\b/i.exec(quote);
  if (!m) return null;
  return parseNumberOrWord(m[1]);
}

/**
 * Detects intra-document contradictions across extracted items without silently
 * dropping either side, changing canonical titles, or mutating evidence offsets.
 */
export function detectAndLinkContradictions(items: Item[]): Item[] {
  const cloned = items.map((item) => ({
    ...item,
    ...(item.evidence ? { evidence: { ...item.evidence } } : {}),
    ...(item.childIds ? { childIds: [...item.childIds] } : {}),
    ...(item.conflictWithIds ? { conflictWithIds: [...item.conflictWithIds] } : {}),
  }));

  // 1. Inclusion vs exclusion / negation contradictions on the same subject
  const subjectBuckets = new Map<string, Item[]>();
  for (const item of cloned) {
    const key = getPolaritySubjectKey(item);
    if (!key) continue;
    const list = subjectBuckets.get(key) ?? [];
    list.push(item);
    subjectBuckets.set(key, list);
  }

  for (const bucket of subjectBuckets.values()) {
    if (bucket.length < 2) continue;
    const positives = bucket.filter(isPositiveOrTentativeInclusion);
    const negatives = bucket.filter(isNegativeItem);
    if (positives.length === 0 || negatives.length === 0) continue;

    for (const pos of positives) {
      for (const neg of negatives) {
        const negQuote = neg.evidence?.quote ? `"${neg.evidence.quote}"` : neg.title;
        const posQuote = pos.evidence?.quote ? `"${pos.evidence.quote}"` : pos.title;
        linkConflictPair(
          pos,
          neg,
          `Contradicts exclusion elsewhere in request (${negQuote}) — confirm with client`,
          `Contradicts inclusion elsewhere in request (${posQuote}) — confirm with client`
        );
      }
    }
  }

  // 2. Conflicting explicit Budget values
  const budgetEntries = cloned
    .map((item) => ({ item, comp: extractBudgetComparable(item) }))
    .filter((entry): entry is { item: Item; comp: BudgetComparable } => entry.comp !== null);

  for (let i = 0; i < budgetEntries.length; i++) {
    for (let j = i + 1; j < budgetEntries.length; j++) {
      const { item: itemA, comp: compA } = budgetEntries[i];
      const { item: itemB, comp: compB } = budgetEntries[j];
      if (budgetsConflict(compA, compB)) {
        const qA = itemA.evidence?.quote ?? 'earlier budget';
        const qB = itemB.evidence?.quote ?? 'later budget';
        linkConflictPair(
          itemA,
          itemB,
          `Conflicting budget value in request ("${qA}" vs "${qB}") — confirm approved budget`,
          `Conflicting budget value in request ("${qB}" vs "${qA}") — confirm approved budget`
        );
      }
    }
  }

  // 3. Conflicting explicit Deadlines
  const deadlineEntries = cloned
    .map((item) => ({ item, comp: extractDeadlineComparable(item) }))
    .filter((entry): entry is { item: Item; comp: DeadlineComparable } => entry.comp !== null);

  for (let i = 0; i < deadlineEntries.length; i++) {
    for (let j = i + 1; j < deadlineEntries.length; j++) {
      const { item: itemA, comp: compA } = deadlineEntries[i];
      const { item: itemB, comp: compB } = deadlineEntries[j];
      if (deadlinesConflict(compA, compB)) {
        const qA = itemA.evidence?.quote ?? 'earlier deadline';
        const qB = itemB.evidence?.quote ?? 'later deadline';
        linkConflictPair(
          itemA,
          itemB,
          `Conflicting deadline stated in request ("${qA}" vs "${qB}") — confirm target date`,
          `Conflicting deadline stated in request ("${qB}" vs "${qA}") — confirm target date`
        );
      }
    }
  }

  // 4. Conflicting explicit Durations
  const durationEntries = cloned
    .map((item) => ({ item, comp: extractDurationComparable(item) }))
    .filter((entry): entry is { item: Item; comp: DurationComparable } => entry.comp !== null);

  for (let i = 0; i < durationEntries.length; i++) {
    for (let j = i + 1; j < durationEntries.length; j++) {
      const { item: itemA, comp: compA } = durationEntries[i];
      const { item: itemB, comp: compB } = durationEntries[j];
      if (durationsConflict(compA, compB)) {
        const qA = itemA.evidence?.quote ?? 'earlier duration';
        const qB = itemB.evidence?.quote ?? 'later duration';
        linkConflictPair(
          itemA,
          itemB,
          `Conflicting timeline duration in request ("${qA}" vs "${qB}") — confirm timeframe`,
          `Conflicting timeline duration in request ("${qB}" vs "${qA}") — confirm timeframe`
        );
      }
    }
  }

  // 5. Conflicting explicit Page counts
  const pageCountEntries = cloned
    .map((item) => ({ item, count: extractPageCount(item) }))
    .filter((entry): entry is { item: Item; count: number } => entry.count !== null);

  for (let i = 0; i < pageCountEntries.length; i++) {
    for (let j = i + 1; j < pageCountEntries.length; j++) {
      const { item: itemA, count: countA } = pageCountEntries[i];
      const { item: itemB, count: countB } = pageCountEntries[j];
      if (countA !== countB) {
        const qA = itemA.evidence?.quote ?? `${countA} pages`;
        const qB = itemB.evidence?.quote ?? `${countB} pages`;
        linkConflictPair(
          itemA,
          itemB,
          `Conflicting page count stated in request ("${qA}" vs "${qB}") — confirm scope`,
          `Conflicting page count stated in request ("${qB}" vs "${qA}") — confirm scope`
        );
      }
    }
  }

  return cloned;
}
