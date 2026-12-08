import { hasActiveNegatorBefore } from './modalityContext';
import type { ClauseSpan } from './textParser';
import { trimEvidenceSpan } from './textParser';
import type { Item, ItemModality } from './types';

const BUDGET_CONTEXT_RE =
  /\b(?:budgets?|costs?|pric(?:e|es|ing)|fees?|quotes?|spend(?:ing)?|allowance|allocated?|allocation|funding|afford|capped?\s+at|willing\s+to\s+pay)\b/i;

const NON_MONEY_UNIT_AFTER_RE =
  /^\s*(?:pages?|days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|seconds?|users?|people|members?|clients?|customers?|products?|items?|features?|screens?|sections?|steps?|orders?|emails?|photos?|images?|videos?|px|%|percent|em|rem|kb|mb|gb|tb)\b/i;

const NON_MONEY_PREFIX_BEFORE_RE =
  /\b(?:phase|step|version|v|item|option|tier|level|port|http|status|order|ticket|invoice|line|row|col|column|section|chapter|part|module)\s*[#:-]?\s*$/i;

const CURRENCY_SYM = '(?:US|CA|AU|NZ|SG|HK)?[$₹€£¥]';
const CURRENCY_CODE = '(?:USD|INR|EUR|GBP|CAD|AUD|SGD|AED|CHF|JPY|Rs\\.?)';
const CURRENCY_SUFFIX = '(?:USD|INR|EUR|GBP|CAD|AUD|SGD|AED|CHF|JPY|Rs\\.?|dollars?|rupees?|euros?|pounds?)';
const AMOUNT_NUM = '\\d+(?:,\\d{2,3})*(?:\\.\\d+)?(?:\\s*[kKmM]\\b)?';

const PREFIX_CURRENCY_AMOUNT = `(?:(?<![A-Za-z0-9.])${CURRENCY_SYM}\\s*${AMOUNT_NUM}|\\b${CURRENCY_CODE}\\s+${AMOUNT_NUM})`;
const SUFFIX_CURRENCY_AMOUNT = `\\b${AMOUNT_NUM}\\s*${CURRENCY_SUFFIX}\\b`;
const ANY_CURRENCY_AMOUNT = `(?:${PREFIX_CURRENCY_AMOUNT}|${SUFFIX_CURRENCY_AMOUNT})`;

const CURRENCY_RANGE_RE = new RegExp(
  `(?:(?:between|from)\\s+)?(${ANY_CURRENCY_AMOUNT})\\s*(?:-|–|—|to|and)\\s*(${ANY_CURRENCY_AMOUNT}|\\b${AMOUNT_NUM})`,
  'gi'
);

const SUFFIX_SHARED_RANGE_RE = new RegExp(
  `(?:(?:between|from)\\s+)?(\\b${AMOUNT_NUM})\\s*(?:-|–|—|to|and)\\s*(${SUFFIX_CURRENCY_AMOUNT})`,
  'gi'
);

const PLAIN_RANGE_RE = new RegExp(
  `(?:(?:between|from)\\s+)?(\\b${AMOUNT_NUM})\\s*(?:-|–|—|to|and)\\s*(\\b${AMOUNT_NUM})`,
  'gi'
);

const CURRENCY_AMOUNT_RE = new RegExp(ANY_CURRENCY_AMOUNT, 'gi');
const PLAIN_AMOUNT_RE = new RegExp(`\\b${AMOUNT_NUM}`, 'g');

const BUDGET_MISSING_EXPLICIT_RE =
  /\b(?:(?:no|not\s+any|without(?:\s+a|\s+any)?)\s+(?:fixed\s+|set\s+|decided\s+|specific\s+|defined\s+|clear\s+)?budgets?|budgets?\s+(?:is|are|has|have)?\s*(?:not|n['’]t)\s+(?:yet\s+)?(?:been\s+)?(?:decided|set|finalized|determined|fixed|confirmed|allocated|defined|available|provided)|(?:haven['’]t|have\s+not|not)\s+(?:yet\s+)?(?:decided|set|finalized|confirmed)\s+(?:on\s+)?(?:a|the|our)?\s*budgets?|budgets?\s*(?:is|:)?\s*(?:tbd|to\s+be\s+decided|to\s+be\s+determined|unknown|pending))\b/i;

const BUDGET_APPROX_OR_HEDGE_RE =
  /\b(?:around|approx\.?|approximately|roughly|about|nearly|close\s+to|estimated|estimate|est\.?|ballpark|tentative(?:ly)?|proposed|suggested|suggest\s+(?:a|an|around|about|\d|[$₹€£¥])|target|ideally|maybe|might|perhaps|possibly|probably|hopefully|if\s+possible|up\s+to|or\s+so|not\s+(?:just|only|sure))\b|[~≈]/i;

const BUDGET_NEGOTIABLE_RE =
  /\b(?:negotiable|flexible|open\s+to\s+discussion|open\s+on\s+budget|(?:depending|depends)\s+on|subject\s+to|discussable|can\s+discuss|wiggle\s+room)\b/i;

const BUDGET_QUALITATIVE_SUGGEST_RE =
  /\b(?:suggest|recommend|propose|advise|share|provide|give)\b[^.!?;\n]{0,45}\bbudgets?\b|\bbudgets?\b[^.!?;\n]{0,45}\b(?:suggestion|negotiable|flexible|open\s+to\s+discussion|open|depends|depending|tbd|unclear|unsure|not\s+sure)\b|\bopen\s+on\s+budget\b/i;

const CLAUSE_NEGATOR_RE =
  /\b(?:no|not(?!\s+(?:just|only|sure|certain)\b)|without|never|neither|nor|exclude|excluding|don['’]t|doesn['’]t|didn['’]t|won['’]t|can['’]t|cannot|shouldn['’]t|should\s+not)\b/i;

const CLAUSE_TRAILING_NEGATOR_RE =
  /\b(?:(?:are|is)?\s*not\s+(?:needed|required|necessary|fixed|confirmed|decided|approved)|(?:isn['’]t|aren['’]t)\s+(?:needed|required|necessary|fixed|confirmed|decided)|no\s+longer\s+needed)\b/i;

function makeEvidence(input: string, start: number, end: number, sentenceText: string) {
  return {
    quote: input.slice(start, end),
    start,
    end,
    sentence: sentenceText,
  };
}

function isFalseNumericCandidate(
  clauseText: string,
  matchIndex: number,
  matchLen: number,
  hasCurrency: boolean
): boolean {
  if (hasCurrency) return false;
  const before = clauseText.slice(0, matchIndex);
  const after = clauseText.slice(matchIndex + matchLen);

  // Reject numbered list prefixes like "1. Budget is $5,000" or "3. Budget..."
  if (/^\s*(?:[-*•◦▪]\s*)?$/.test(before) && /^\s*\.\s+/.test(after)) {
    return true;
  }

  if (NON_MONEY_UNIT_AFTER_RE.test(after)) return true;
  if (NON_MONEY_PREFIX_BEFORE_RE.test(before)) return true;

  // Avoid bare 4-digit calendar years like 2025/2026/2027 without currency
  const rawMatch = clauseText.slice(matchIndex, matchIndex + matchLen).trim();
  if (/^20[2-3]\d$/.test(rawMatch) && !/\b(?:budget|cost|price|fee)\s*(?:is|:|=|of|around|approx\.?|about)\s*$/i.test(before)) {
    return true;
  }

  return false;
}

export function extractBudgetItems(
  input: string,
  sentenceText: string,
  clause: ClauseSpan
): Item[] {
  if (clause.isTrailingQualifier) return [];

  const fullClauseEnd = Math.max(clause.end, clause.extendedEnd);
  const fullClauseText = input.slice(clause.start, fullClauseEnd);
  const trailingQualifierText =
    fullClauseEnd > clause.end ? input.slice(clause.end, fullClauseEnd) : '';

  const expandedSpan = trimEvidenceSpan(input, clause.start, fullClauseEnd);
  const hasExplicitBudgetContext = BUDGET_CONTEXT_RE.test(clause.text);
  const hasMissingPhrase = BUDGET_MISSING_EXPLICIT_RE.test(clause.text);

  const hasQualifierUncertainty =
    BUDGET_APPROX_OR_HEDGE_RE.test(trailingQualifierText) ||
    BUDGET_NEGOTIABLE_RE.test(trailingQualifierText);

  // Track occupied local character spans inside clause.text to prevent double matches
  const occupied: Array<{ start: number; end: number }> = [];
  const overlapsOccupied = (start: number, end: number) =>
    occupied.some((r) => !(end <= r.start || start >= r.end));

  const results: Array<{ item: Item; hasCurrency: boolean }> = [];

  const pushAmountMatch = (params: {
    localStart: number;
    localEnd: number;
    hasCurrency: boolean;
    isRange: boolean;
  }) => {
    const { localStart, localEnd, hasCurrency, isRange } = params;
    if (overlapsOccupied(localStart, localEnd)) return;
    if (isFalseNumericCandidate(clause.text, localStart, localEnd - localStart, hasCurrency)) {
      return;
    }

    occupied.push({ start: localStart, end: localEnd });

    const beforeLocal = clause.text.slice(0, localStart);
    const afterLocal = clause.text.slice(localEnd);

    const hasNegation =
      (clause.inheritedNegationStart !== undefined && !hasExplicitBudgetContext) ||
      (hasActiveNegatorBefore(beforeLocal) && !hasMissingPhrase) ||
      CLAUSE_TRAILING_NEGATOR_RE.test(afterLocal) ||
      /\bnot\s+(?:a|an|the)?\s*$/i.test(beforeLocal) ||
      clause.sectionContext?.kind === 'excluded';

    const hasApproxOrHedge =
      clause.inheritedHedgeStart !== undefined ||
      BUDGET_APPROX_OR_HEDGE_RE.test(clause.text) ||
      BUDGET_NEGOTIABLE_RE.test(clause.text) ||
      hasQualifierUncertainty;

    const absMatchStart = clause.start + localStart;
    const absMatchEnd = clause.start + localEnd;

    let label: 'Confirmed' | 'Unclear' = 'Confirmed';
    let note: string | undefined;
    let modality: ItemModality = 'confirmed';

    if (clause.sectionContext?.kind === 'excluded') {
      label = 'Unclear';
      modality = 'unclear_negated';
      note = `Listed under "${clause.sectionContext.headerTitle}" section — please review`;
    } else if (hasNegation) {
      label = 'Unclear';
      modality = 'unclear_negated';
      note = 'Negated wording, please review';
    } else if (!hasCurrency && isRange) {
      label = 'Unclear';
      modality = 'unclear_hedged';
      note = 'Budget range without currency — please confirm';
    } else if (!hasCurrency) {
      label = 'Unclear';
      modality = 'unclear_hedged';
      note = 'Currency not specified — please confirm';
    } else if (isRange) {
      label = 'Unclear';
      modality = 'unclear_hedged';
      note = 'Budget range stated — exact commitment unclear';
    } else if (hasApproxOrHedge) {
      label = 'Unclear';
      modality = 'unclear_hedged';
      note = 'Approximate or flexible budget — requires confirmation';
    } else if (clause.sectionContext?.kind === 'unclear_section') {
      label = 'Unclear';
      modality = 'unclear_section';
      note = `Listed under "${clause.sectionContext.headerTitle}" section — confirm whether included in initial scope`;
    }

    const useExpanded = label !== 'Confirmed' && expandedSpan.end > expandedSpan.start;
    const evStart = useExpanded ? expandedSpan.start : absMatchStart;
    const evEnd = useExpanded ? expandedSpan.end : absMatchEnd;

    results.push({
      hasCurrency,
      item: {
        id: `Budget-${evStart}`,
        category: 'Budget',
        label,
        title: 'Budget',
        evidence: makeEvidence(input, evStart, evEnd, sentenceText),
        modality,
        ...(note ? { note } : {}),
      },
    });
  };

  // 1. Ranges with currency on both sides ("$2,000 - $3,000") or left currency ("$2,000 to 3,000")
  for (const m of clause.text.matchAll(CURRENCY_RANGE_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    pushAmountMatch({ localStart: start, localEnd: end, hasCurrency: true, isRange: true });
  }

  // 2. Ranges with shared suffix currency ("30,000 to 40,000 INR")
  for (const m of clause.text.matchAll(SUFFIX_SHARED_RANGE_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    pushAmountMatch({ localStart: start, localEnd: end, hasCurrency: true, isRange: true });
  }

  // 3. Plain numeric ranges in explicit budget context ("Budget is 30,000 - 40,000")
  if (hasExplicitBudgetContext) {
    for (const m of clause.text.matchAll(PLAIN_RANGE_RE)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      pushAmountMatch({ localStart: start, localEnd: end, hasCurrency: false, isRange: true });
    }
  }

  // 4. Single currency-tagged amounts ("$5,000", "₹40,000", "INR 50,000", "USD 2,000", "50,000 INR", "₹40k")
  for (const m of clause.text.matchAll(CURRENCY_AMOUNT_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    pushAmountMatch({ localStart: start, localEnd: end, hasCurrency: true, isRange: false });
  }

  // 5. Currency-less numeric amounts in explicit budget context ("Budget is 40,000", "Budget around 40,000")
  if (hasExplicitBudgetContext && results.length === 0) {
    for (const m of clause.text.matchAll(PLAIN_AMOUNT_RE)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      pushAmountMatch({ localStart: start, localEnd: end, hasCurrency: false, isRange: false });
    }
  }

  // Only emit one consolidated Budget item per single clause if multiple fragments hit inside the same clause
  if (results.length > 0) {
    const currencyAware = results.some((r) => r.hasCurrency)
      ? results.filter((r) => r.hasCurrency)
      : results;
    const chosen = currencyAware.find((r) => r.item.label === 'Unclear') ?? currencyAware[0];
    return [chosen.item];
  }

  // 6. Explicit Missing budget ("No fixed budget", "Budget has not been decided")
  if (hasMissingPhrase) {
    const evStart = expandedSpan.end > expandedSpan.start ? expandedSpan.start : clause.start;
    const evEnd = expandedSpan.end > expandedSpan.start ? expandedSpan.end : fullClauseEnd;
    return [
      {
        id: `Budget-${evStart}`,
        category: 'Budget',
        label: 'Missing',
        title: 'Budget',
        evidence: makeEvidence(input, evStart, evEnd, sentenceText),
        note: 'Explicitly stated as undecided or not fixed',
      },
    ];
  }

  // 7. Qualitative / uncertain budget without amount ("Budget is negotiable", "Please suggest a suitable budget")
  if (
    BUDGET_QUALITATIVE_SUGGEST_RE.test(fullClauseText) ||
    (hasExplicitBudgetContext &&
      (BUDGET_NEGOTIABLE_RE.test(fullClauseText) ||
        /\b(?:tbd|undecided|flexible|negotiable|unclear|unsure|not\s+sure|open)\b/i.test(
          fullClauseText
        )))
  ) {
    const isSuggestion = /\b(?:suggest|recommend|propose|advise|quote)\b/i.test(fullClauseText);
    const evStart = expandedSpan.end > expandedSpan.start ? expandedSpan.start : clause.start;
    const evEnd = expandedSpan.end > expandedSpan.start ? expandedSpan.end : fullClauseEnd;
    return [
      {
        id: `Budget-${evStart}`,
        category: 'Budget',
        label: 'Unclear',
        title: 'Budget',
        evidence: makeEvidence(input, evStart, evEnd, sentenceText),
        modality: clause.sectionContext?.kind === 'unclear_section' ? 'unclear_section' : 'unclear_hedged',
        note: isSuggestion
          ? 'Budget suggestion requested — amount not specified'
          : 'Flexible or negotiable budget — requires confirmation',
      },
    ];
  }

  return [];
}

// ---------------- TIMELINE EXTRACTION ----------------

const FULL_OR_SHORT_MONTH =
  '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
const MONTH_NO_MAY_VERB =
  '(?:january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec|may(?!\\s+(?:be|have|want|need|add|include|require|not|also|want)\\b))';

const NUM_WORD = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const DURATION_NUM_SINGLE = `(?:\\d+(?:\\.\\d+)?|${NUM_WORD})`;
const DURATION_NUM_RANGE = `(?:\\d+(?:\\.\\d+)?|${NUM_WORD})\\s*(?:-|–|—|to)\\s*(?:\\d+(?:\\.\\d+)?|${NUM_WORD})`;
const DURATION_UNIT = '(?:(?:business|working)\\s+)?(?:days?|weeks?|months?|years?)';

const DEADLINE_PREFIX =
  '(?:by|before|due\\s+(?:on|by)|on\\s+or\\s+before|no\\s+later\\s+than|deadline(?:\\s+(?:is|of)|\\s*:)?|launch(?:ing)?\\s+(?:by|on)|go\\s+live\\s+(?:by|on)|deliver(?:y|ed)?\\s+by|needed\\s+by|complete(?:d)?\\s+by|ready\\s+by)';

const EXPLICIT_DATE_VALUE = `(?:\\d{1,2}(?:st|nd|rd|th)?(?:\\s+of)?\\s+${FULL_OR_SHORT_MONTH}(?:,?\\s+20\\d{2})?|${FULL_OR_SHORT_MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+20\\d{2})?|20\\d{2}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}/\\d{1,2}/20\\d{2})`;

const DEADLINE_MID_MODIFIER =
  '(?:(?:not(?:\\s+on|\\s+even)?|no\\s+longer|never|around|about|roughly|approx\\.?|approximately|tentatively|maybe|ideally)\\s+)*';

const EXPLICIT_DEADLINE_RE = new RegExp(
  `\\b${DEADLINE_PREFIX}\\s+${DEADLINE_MID_MODIFIER}${EXPLICIT_DATE_VALUE}\\b`,
  'gi'
);

const TENTATIVE_PERIOD_DEADLINE_RE = new RegExp(
  `\\b(?:${DEADLINE_PREFIX}\\s+${DEADLINE_MID_MODIFIER}(?:(?:early|mid|late|end\\s+of)\\s+${MONTH_NO_MAY_VERB}|q[1-4](?:\\s+20\\d{2})?|the\\s+end\\s+of\\s+(?:the\\s+|this\\s+|next\\s+)?(?:week|month|quarter|year)|next\\s+(?:week|month)|${MONTH_NO_MAY_VERB})|(?:early|mid|late|end\\s+of)\\s+${MONTH_NO_MAY_VERB})\\b`,
  'gi'
);

const DURATION_WITH_RANGE_RE = new RegExp(
  `\\b(?:(?:within|in|over|under|for|around|approx\\.?|approximately|about|roughly|estimated|target|ideally(?:\\s+within)?|timeline\\s*(?:is|of|:)|timeframe\\s*(?:is|of|:)|duration\\s*(?:is|of|:))\\s+)?${DURATION_NUM_RANGE}\\s+${DURATION_UNIT}\\b`,
  'gi'
);

const DURATION_VAGUE_QUANT_RE = new RegExp(
  `\\b(?:(?:within|in|over|for)\\s+)?(?:a\\s+few|a\\s+couple\\s+(?:of)?|several|some)\\s+${DURATION_UNIT}\\b`,
  'gi'
);

const DURATION_SINGLE_RE = new RegExp(
  `\\b(?:(?:around|approx\\.?|approximately|about|roughly|estimated|target|ideally(?:\\s+within)?|within|in|over|under)\\s+|(?:timeline|timeframe|duration)\\s*(?:is|of|:)\\s*(?:not\\s+|around\\s+|approx\\.?\\s+|approximately\\s+|about\\s+|roughly\\s+|within\\s+|in\\s+)*)${DURATION_NUM_SINGLE}\\s+${DURATION_UNIT}\\b`,
  'gi'
);

const QUALITATIVE_TIMELINE_RE =
  /\b(?:(?:timeline|schedule|dates?|deadline|delivery|launch)\s+(?:is|are|remains?)?\s*(?:flexible|open|tentative|negotiable|tbd|not\s+(?:fixed|strict|set|decided|finalized)|undecided)|(?:flexible|tentative|open|negotiable)\s+(?:timeline|schedule|deadline|delivery)|(?:no\s+(?:strict|hard|fixed|specific|firm)|without\s+(?:a\s+)?(?:strict|hard|fixed))\s+deadlines?|\bno\s+rush\b|\bnot\s+urgent\b)\b/gi;

const TIMELINE_HEDGE_RE =
  /\b(?:around|approx\.?|approximately|roughly|about|nearly|estimated|estimate|est\.?|target|aiming\s+for|hoping\s+for|hopefully|tentative(?:ly)?|suggested|suggest\s+(?:launching|delivering|completing|by|within|\d)|ideally|maybe|might|perhaps|possibly|probably|if\s+possible|or\s+so|flexible|negotiable|subject\s+to|depending\s+on|not\s+(?:just|only|sure))\b|[~≈]/i;

const TIMELINE_NEGATION_RE =
  /\b(?:no|not(?!\s+(?:just|only|sure|certain)\b)|without|never|neither|nor|exclude|excluding|don['’]t|doesn['’]t|didn['’]t|won['’]t|can['’]t|cannot|shouldn['’]t|should\s+not)\b/i;

export function extractTimelineItems(
  input: string,
  sentenceText: string,
  clause: ClauseSpan
): Item[] {
  if (clause.isTrailingQualifier) return [];

  const fullClauseEnd = Math.max(clause.end, clause.extendedEnd);
  const fullClauseText = input.slice(clause.start, fullClauseEnd);
  const trailingQualifierText =
    fullClauseEnd > clause.end ? input.slice(clause.end, fullClauseEnd) : '';

  const expandedSpan = trimEvidenceSpan(input, clause.start, fullClauseEnd);
  const hasTrailingUncertainty = TIMELINE_HEDGE_RE.test(trailingQualifierText);

  const items: Item[] = [];
  const coveredRanges: Array<{ start: number; end: number }> = [];
  const overlaps = (start: number, end: number) =>
    coveredRanges.some((r) => !(end <= r.start || start >= r.end));

  // 1. Explicit Deadlines ("by 15 January", "deadline is March 10", "before 15 February")
  for (const m of clause.text.matchAll(EXPLICIT_DEADLINE_RE)) {
    const localStart = m.index ?? 0;
    const localEnd = localStart + m[0].length;
    if (overlaps(localStart, localEnd)) continue;
    coveredRanges.push({ start: localStart, end: localEnd });

    const beforeLocal = clause.text.slice(0, localStart);
    const afterLocal = clause.text.slice(localEnd);
    const hasNegation =
      clause.inheritedNegationStart !== undefined ||
      ((hasActiveNegatorBefore(beforeLocal) || TIMELINE_NEGATION_RE.test(m[0])) &&
        !/\bno\s+later\s+than\b/i.test(m[0])) ||
      CLAUSE_TRAILING_NEGATOR_RE.test(afterLocal) ||
      clause.sectionContext?.kind === 'excluded';

    const hasUncertainty =
      clause.inheritedHedgeStart !== undefined ||
      TIMELINE_HEDGE_RE.test(clause.text) ||
      hasTrailingUncertainty;

    const isSectionUnclear = !hasNegation && !hasUncertainty && clause.sectionContext?.kind === 'unclear_section';
    const label: 'Confirmed' | 'Unclear' =
      hasNegation || hasUncertainty || isSectionUnclear ? 'Unclear' : 'Confirmed';
    const modality: ItemModality = hasNegation
      ? 'unclear_negated'
      : isSectionUnclear
        ? 'unclear_section'
        : hasUncertainty
          ? 'unclear_hedged'
          : 'confirmed';
    const note = clause.sectionContext?.kind === 'excluded'
      ? `Listed under "${clause.sectionContext.headerTitle}" section — please review`
      : hasNegation
        ? 'Negated wording, please review'
        : isSectionUnclear
          ? `Listed under "${clause.sectionContext!.headerTitle}" section — confirm whether included in initial scope`
          : hasUncertainty
            ? 'Tentative or flexible deadline — requires confirmation'
            : undefined;

    const useExpanded = label !== 'Confirmed' && expandedSpan.end > expandedSpan.start;
    const evStart = useExpanded ? expandedSpan.start : clause.start + localStart;
    const evEnd = useExpanded ? expandedSpan.end : clause.start + localEnd;

    items.push({
      id: `Deadline-${evStart}`,
      category: 'Timeline',
      label,
      title: 'Deadline',
      evidence: makeEvidence(input, evStart, evEnd, sentenceText),
      modality,
      ...(note ? { note } : {}),
    });
  }

  // 2. Tentative / period-only deadlines ("by Q2", "end of January", "late March")
  for (const m of clause.text.matchAll(TENTATIVE_PERIOD_DEADLINE_RE)) {
    const localStart = m.index ?? 0;
    const localEnd = localStart + m[0].length;
    if (overlaps(localStart, localEnd)) continue;
    coveredRanges.push({ start: localStart, end: localEnd });

    const evStart = expandedSpan.end > expandedSpan.start ? expandedSpan.start : clause.start + localStart;
    const evEnd = expandedSpan.end > expandedSpan.start ? expandedSpan.end : clause.start + localEnd;

    items.push({
      id: `Deadline-${evStart}`,
      category: 'Timeline',
      label: 'Unclear',
      title: 'Deadline',
      evidence: makeEvidence(input, evStart, evEnd, sentenceText),
      modality: clause.sectionContext?.kind === 'unclear_section' ? 'unclear_section' : 'unclear_hedged',
      note: 'Target window without exact calendar date — please confirm',
    });
  }

  // 3. Duration ranges ("3-4 weeks", "2 to 3 months") & vague durations ("a few weeks")
  for (const re of [DURATION_WITH_RANGE_RE, DURATION_VAGUE_QUANT_RE]) {
    for (const m of clause.text.matchAll(re)) {
      const localStart = m.index ?? 0;
      const localEnd = localStart + m[0].length;
      if (overlaps(localStart, localEnd)) continue;
      coveredRanges.push({ start: localStart, end: localEnd });

      const evStart = expandedSpan.end > expandedSpan.start ? expandedSpan.start : clause.start + localStart;
      const evEnd = expandedSpan.end > expandedSpan.start ? expandedSpan.end : clause.start + localEnd;

      items.push({
        id: `Duration-${evStart}`,
        category: 'Timeline',
        label: 'Unclear',
        title: 'Duration',
        evidence: makeEvidence(input, evStart, evEnd, sentenceText),
        modality: clause.sectionContext?.kind === 'unclear_section' ? 'unclear_section' : 'unclear_hedged',
        note: 'Approximate or range duration — confirm exact timeframe',
      });
    }
  }

  // 4. Single durations ("within 5 weeks", "in 30 days", "around 5 weeks", "approximately 2 months")
  for (const m of clause.text.matchAll(DURATION_SINGLE_RE)) {
    const localStart = m.index ?? 0;
    const localEnd = localStart + m[0].length;
    if (overlaps(localStart, localEnd)) continue;
    coveredRanges.push({ start: localStart, end: localEnd });

    const beforeLocal = clause.text.slice(0, localStart);
    const afterLocal = clause.text.slice(localEnd);
    const hasNegation =
      clause.inheritedNegationStart !== undefined ||
      hasActiveNegatorBefore(beforeLocal) ||
      TIMELINE_NEGATION_RE.test(m[0]) ||
      CLAUSE_TRAILING_NEGATOR_RE.test(afterLocal) ||
      clause.sectionContext?.kind === 'excluded';

    const hasUncertainty =
      clause.inheritedHedgeStart !== undefined ||
      TIMELINE_HEDGE_RE.test(clause.text) ||
      hasTrailingUncertainty;

    const isSectionUnclear = !hasNegation && !hasUncertainty && clause.sectionContext?.kind === 'unclear_section';
    const label: 'Confirmed' | 'Unclear' =
      hasNegation || hasUncertainty || isSectionUnclear ? 'Unclear' : 'Confirmed';
    const modality: ItemModality = hasNegation
      ? 'unclear_negated'
      : isSectionUnclear
        ? 'unclear_section'
        : hasUncertainty
          ? 'unclear_hedged'
          : 'confirmed';
    const note = clause.sectionContext?.kind === 'excluded'
      ? `Listed under "${clause.sectionContext.headerTitle}" section — please review`
      : hasNegation
        ? 'Negated wording, please review'
        : isSectionUnclear
          ? `Listed under "${clause.sectionContext!.headerTitle}" section — confirm whether included in initial scope`
          : hasUncertainty
            ? 'Approximate or flexible duration — requires confirmation'
            : undefined;

    const useExpanded = label !== 'Confirmed' && expandedSpan.end > expandedSpan.start;
    const evStart = useExpanded ? expandedSpan.start : clause.start + localStart;
    const evEnd = useExpanded ? expandedSpan.end : clause.start + localEnd;

    items.push({
      id: `Duration-${evStart}`,
      category: 'Timeline',
      label,
      title: 'Duration',
      evidence: makeEvidence(input, evStart, evEnd, sentenceText),
      modality,
      ...(note ? { note } : {}),
    });
  }

  // 5. Qualitative flexible / no strict deadline statements (when no concrete deadline/duration matched in same clause)
  if (items.length === 0) {
    for (const m of clause.text.matchAll(QUALITATIVE_TIMELINE_RE)) {
      const localStart = m.index ?? 0;
      const localEnd = localStart + m[0].length;
      if (overlaps(localStart, localEnd)) continue;
      coveredRanges.push({ start: localStart, end: localEnd });

      const evStart = expandedSpan.end > expandedSpan.start ? expandedSpan.start : clause.start + localStart;
      const evEnd = expandedSpan.end > expandedSpan.start ? expandedSpan.end : clause.start + localEnd;

      const isNoStrict = /\b(?:no\s+(?:strict|hard|fixed|specific|firm)|without\s+(?:a\s+)?(?:strict|hard|fixed))\s+deadlines?|\bno\s+rush\b|\bnot\s+urgent\b/i.test(
        fullClauseText
      );

      items.push({
        id: `Timeline-${evStart}`,
        category: 'Timeline',
        label: 'Unclear',
        title: 'Timeline',
        evidence: makeEvidence(input, evStart, evEnd, sentenceText),
        modality: clause.sectionContext?.kind === 'unclear_section' ? 'unclear_section' : 'unclear_hedged',
        note: isNoStrict
          ? 'No strict deadline stated — target timeframe unconfirmed'
          : 'Flexible or open timeline — confirm target dates',
      });
    }
  }

  return items;
}
