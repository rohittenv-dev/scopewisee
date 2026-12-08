export interface SectionContext {
  kind: 'unclear_section' | 'excluded';
  headerTitle: string;
}

export interface SentenceSpan {
  text: string;
  start: number;
  end: number;
  /** True when the line is only a recognized section header (e.g., "Optional:", "Out of scope:"). */
  isSectionHeader?: boolean;
  /** Offset in `input` where extractable clause content begins (after inline "Optional: " prefix). */
  contentStart?: number;
  /** Section context inherited from a recognized section header or inline colon prefix. */
  sectionContext?: SectionContext;
}

export interface ClauseSpan {
  text: string;
  start: number;
  end: number;
  separatorBefore: string;
  /** Trailing qualifier-only clause that modifies the previous clause (e.g., ", negotiable"). */
  isTrailingQualifier: boolean;
  /** Exact span in original input covering this clause plus any attached trailing qualifiers. */
  extendedEnd: number;
  /** Leading negation inherited from a list header in the same sentence (e.g. "No login, payments, or a blog"). */
  inheritedNegationStart?: number;
  /** Leading hedge inherited from a list header in the same sentence (e.g. "Maybe add a blog, gallery, or search"). */
  inheritedHedgeStart?: number;
  /** Section context inherited from a multiline/inline section header (Optional, Nice to have, Phase 2, Out of scope, Not needed). */
  sectionContext?: SectionContext;
}

const HARD_CLAUSE_CONTRAST_RE = /^(?:but|however|although|yet|whereas|instead|rather|;)$/i;

const CLAUSE_SEPARATOR_PATTERN =
  /[,;]|\b(?:but|however|although|yet|whereas)\b|\binstead(?!\s+of\b)\b|\brather(?!\s+than\b)\b|\band\s+(?=(?:also|definitely|certainly|absolutely|surely|please|do\s+(?:add|include|build|create|make|need|want|require|have|support)|must\s+(?:add|include|have|support)|add|include|build|create|make|design|launch|deliver|need|want|require|budget|cost|price|timeline|deadline|maybe|might|perhaps|possibly|if\s+possible|not\s+sure|could|may\s+want|no|not|without|never|don['’]t|doesn['’]t|didn['’]t|won['’]t|can['’]t|cannot|(?:we|i|you|they)\s+(?:also|definitely|certainly|do|must|might|may|could|need|want|will|'ll|’ll|won['’]t|don['’]t))\b)/gi;

const TRAILING_QUALIFIER_ONLY_PATTERN =
  /^(?:which\s+is\s+|that\s+is\s+|and\s+is\s+)?(?:negotiable|flexible|open\s+to\s+discussion(?:\s+(?:depending\s+on|based\s+on)\s+[^.;!?\n]+)?|(?:depending|depends)\s+on\s+[^.;!?\n]+|subject\s+to\s+[^.;!?\n]+|if\s+possible|tentative(?:ly)?|rough\s+estimate|estimate\s+only|ballpark(?:\s+only)?|not\s+final(?:ized)?|not\s+fixed|not\s+strict|hopefully|maybe|perhaps|possibly|or\s+so|approx\.?|approximately)\s*[.!?]*$/i;

const LEADING_NEGATOR_CLAUSE_PATTERN =
  /^\s*(?:[-*•◦▪]\s+)?(?:\d{1,3}\.\s+)?(?:we\s+|i\s+|they\s+|you\s+)?(?:do\s+not|don['’]t|does\s+not|doesn['’]t|will\s+not|won['’]t|can['’]t|cannot|should\s+not|shouldn['’]t)?\s*(?:no(?!\s+(?:just|only)\b)|not(?!\s+(?:just|only)\b)|without|never|neither|exclude|excluding|omit|omitting|skip|skipping)\b/i;

const LEADING_HEDGE_CLAUSE_PATTERN =
  /^\s*(?:[-*•◦▪]\s+)?(?:\d{1,3}\.\s+)?(?:we\s+|i\s+|they\s+|you\s+)?(?:maybe|might|perhaps|possibly|could|may\s+(?:want|add|include|need)|not\s+sure(?:\s+about)?)\b/i;

const POSITIVE_OR_NEW_VERB_PATTERN =
  /\b(?:definitely|certainly|absolutely|surely|must|please|keep|retain|enable|support|provide|add|include|build|create|make|design|launch|deliver|need|needs|want|wants|require|requires|will|'ll|’ll|do\s+(?:add|include|build|create|need|want|require|have|support))\b/i;

const LIST_CONTINUATION_PREFIX_PATTERN =
  /^\s*(?:and\s+|or\s+|nor\s+)?[A-Za-z]/i;

const BULLET_LINE_PREFIX_RE = /^\s*(?:[-*•◦▪]\s+|\d{1,3}[.)]\s+)/;
const BLANK_LINE_GAP_RE = /(?:\r?\n)[ \t]*(?:\r?\n)/;
const LINE_BREAK_RE = /[\r\n]/;

const SECTION_HEADER_BODY =
  '(?:' +
  '(?<optional>optional(?:\\s+(?:features?|items?|scope|requirements?|additions?|pages?|work))?)|' +
  '(?<nicetohave>nice[\\s-]+to[\\s-]+haves?(?:\\s+(?:features?|items?|scope|requirements?|additions?|pages?))?)|' +
  '(?<phase2>(?:future\\s*[/&-]?\\s*)?phase\\s*(?:2|two)(?:\\s+(?:features?|items?|scope|requirements?|additions?|pages?))?)|' +
  '(?<outofscope>out[\\s-]+of[\\s-]+scope(?:\\s+(?:features?|items?|requirements?|pages?|work))?)|' +
  '(?<notneeded>not\\s+(?:needed|required|included)(?:\\s+(?:features?|items?|requirements?|pages?))?)' +
  ')(?:\\s*\\([^)\\n]{1,35}\\))?';

const STANDALONE_SECTION_HEADER_RE = new RegExp(
  `^\\s*(?:#{1,4}\\s*)?(?:\\*\\*|__)?${SECTION_HEADER_BODY}(?:\\*\\*|__)?\\s*:?\\s*$`,
  'i'
);

const INLINE_SECTION_HEADER_RE = new RegExp(
  `^(\\s*(?:#{1,4}\\s*)?(?:\\*\\*|__)?${SECTION_HEADER_BODY}(?:\\*\\*|__)?\\s*:)\\s*(\\S.*)$`,
  'i'
);

const UNRELATED_COLON_HEADING_RE =
  /^\s*(?:#{1,4}\s*)?(?:\*\*|__)?[A-Za-z][A-Za-z0-9\s/&,'()-]{1,48}(?:\*\*|__)?\s*:\s*$/;

function classifySectionGroups(groups: Record<string, string | undefined> | undefined): SectionContext | undefined {
  if (!groups) return undefined;
  if (groups.optional) {
    return { kind: 'unclear_section', headerTitle: 'Optional' };
  }
  if (groups.nicetohave) {
    return { kind: 'unclear_section', headerTitle: 'Nice to have' };
  }
  if (groups.phase2) {
    return { kind: 'unclear_section', headerTitle: 'Phase 2' };
  }
  if (groups.outofscope) {
    return { kind: 'excluded', headerTitle: 'Out of scope' };
  }
  if (groups.notneeded) {
    return { kind: 'excluded', headerTitle: 'Not needed' };
  }
  return undefined;
}

const URL_PATTERN = /https?:\/\/[^\s<>()]+|www\.[^\s<>()]+/gi;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function getUrlAndEmailSpans(
  text: string
): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  for (const m of text.matchAll(URL_PATTERN)) {
    const start = m.index ?? 0;
    spans.push({ start, end: start + m[0].length });
  }
  for (const m of text.matchAll(EMAIL_PATTERN)) {
    const start = m.index ?? 0;
    spans.push({ start, end: start + m[0].length });
  }
  return spans;
}

export function isInsideAnySpan(
  spans: ReadonlyArray<{ start: number; end: number }>,
  start: number,
  end: number
): boolean {
  return spans.some((s) => !(end <= s.start || start >= s.end));
}
const ABBREV_PATTERN =
  /\b(?:e\.g\.|i\.e\.|vs\.|approx\.|est\.|min\.|max\.|fig\.|dept\.|inc\.|ltd\.|llc\.|co\.|mr\.|mrs\.|ms\.|dr\.|prof\.|u\.s\.|u\.k\.|jan\.|feb\.|mar\.|apr\.|aug\.|sep\.|sept\.|oct\.|nov\.|dec\.|a\.m\.|p\.m\.)/gi;
const ETC_MID_SENTENCE_PATTERN = /\betc\.(?=\s+[a-z0-9(,;])/g;
const NUMBER_PUNCT_PATTERN = /\d(?:[.,](?=\d))+/g;
const LINE_OR_INLINE_LIST_DOT_PATTERN = /(?:^|[\n\s])\d{1,3}\.(?=\s)/g;

/**
 * Produces a 1:1 length-preserving masked copy of `input` where punctuation
 * inside URLs, emails, abbreviations, decimals, comma-separated numbers, and
 * numbered list prefixes is replaced with `_` for safe splitting without
 * altering UTF-16 character offsets.
 */
function buildSplitMask(input: string): string {
  const chars = input.split('');

  const maskRange = (start: number, end: number, targetChars: RegExp) => {
    for (let i = start; i < end; i++) {
      if (targetChars.test(chars[i])) {
        chars[i] = '_';
      }
      targetChars.lastIndex = 0;
    }
  };

  for (const m of input.matchAll(URL_PATTERN)) {
    const start = m.index ?? 0;
    maskRange(start, start + m[0].length, /[.,;!?]/);
  }

  for (const m of input.matchAll(EMAIL_PATTERN)) {
    const start = m.index ?? 0;
    maskRange(start, start + m[0].length, /[.,;!?]/);
  }

  for (const m of input.matchAll(ABBREV_PATTERN)) {
    const start = m.index ?? 0;
    maskRange(start, start + m[0].length, /\./);
  }

  for (const m of input.matchAll(ETC_MID_SENTENCE_PATTERN)) {
    const start = m.index ?? 0;
    maskRange(start, start + m[0].length, /\./);
  }

  // Protect decimal points (4.5, 2.0) and comma-grouped numbers (40,000, 1,50,000)
  for (let i = 1; i < input.length - 1; i++) {
    if ((input[i] === '.' || input[i] === ',') && /\d/.test(input[i - 1]) && /\d/.test(input[i + 1])) {
      chars[i] = '_';
    }
  }

  // Protect period in numbered list prefixes like "1. " or "12. "
  for (const m of input.matchAll(LINE_OR_INLINE_LIST_DOT_PATTERN)) {
    const start = m.index ?? 0;
    const dotIdx = start + m[0].length - 1;
    if (dotIdx >= 0 && dotIdx < chars.length && chars[dotIdx] === '.') {
      chars[dotIdx] = '_';
    }
  }

  // Keep NUMBER_PUNCT_PATTERN referenced cleanly for multi-segment digits if needed
  void NUMBER_PUNCT_PATTERN;

  return chars.join('');
}

function splitSentencesWithMask(input: string, mask: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  // Match lines/sentences ending in unmasked . ! ? or split before inline numbered list items (" 2. ")
  const boundaryRe = /[^.!?\n]+[.!?]*/g;

  for (const m of mask.matchAll(boundaryRe)) {
    const rawStart = m.index ?? 0;
    const rawEnd = rawStart + m[0].length;
    const segmentMask = mask.slice(rawStart, rawEnd);

    // Further split inline numbered lists like "1. Home page 2. Contact form 3. Budget $5k"
    const inlineItemStarts: number[] = [0];
    const inlineListRe = /\s+(?=\d{1,3}_\s+[A-Za-z$₹€£¥])/g;
    for (const lm of segmentMask.matchAll(inlineListRe)) {
      const idx = (lm.index ?? 0) + lm[0].length;
      if (idx > inlineItemStarts[inlineItemStarts.length - 1]) {
        inlineItemStarts.push(idx);
      }
    }

    for (let i = 0; i < inlineItemStarts.length; i++) {
      const subStart = rawStart + inlineItemStarts[i];
      const subEnd =
        i + 1 < inlineItemStarts.length
          ? rawStart + inlineItemStarts[i + 1]
          : rawEnd;
      const originalSlice = input.slice(subStart, subEnd);
      if (originalSlice.trim().length > 0) {
        spans.push({
          text: originalSlice,
          start: subStart,
          end: subEnd,
        });
      }
    }
  }

  return spans;
}

export function trimEvidenceSpan(
  input: string,
  rawStart: number,
  rawEnd: number
): { start: number; end: number } {
  let start = rawStart;
  let end = rawEnd;

  while (start < end && /\s/.test(input[start])) {
    start++;
  }

  // Strip leading bullet markers ("- ", "* ", "• ", "◦ ", "▪ ") when expanding clause evidence
  const leadingBulletMatch = /^(?:[-*•◦▪]\s+)/.exec(input.slice(start, end));
  if (leadingBulletMatch) {
    start += leadingBulletMatch[0].length;
  }

  // Strip leading numbered list prefix ("1. ", "2. ", "1) ") when expanding clause evidence
  const leadingNumberedMatch = /^(?:\d{1,3}[.)]\s+)/.exec(input.slice(start, end));
  if (leadingNumberedMatch) {
    start += leadingNumberedMatch[0].length;
  }

  while (start < end && /\s/.test(input[start])) {
    start++;
  }
  while (end > start && /[\s.!?,;:]/.test(input[end - 1])) {
    end--;
  }

  return { start, end };
}

function annotateSectionContext(input: string, sentences: SentenceSpan[]): void {
  let activeSection: SectionContext | undefined;
  let prevSentenceOnBulletLine = false;

  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i];
    const gap = i > 0 ? input.slice(sentences[i - 1].end, sentence.start) : '';
    const isStartOfPhysicalLine = i === 0 || LINE_BREAK_RE.test(gap);

    if (i > 0 && BLANK_LINE_GAP_RE.test(gap)) {
      activeSection = undefined;
      prevSentenceOnBulletLine = false;
    }

    if (isStartOfPhysicalLine) {
      const standaloneMatch = STANDALONE_SECTION_HEADER_RE.exec(sentence.text);
      if (standaloneMatch) {
        const ctx = classifySectionGroups(standaloneMatch.groups);
        if (ctx) {
          sentence.isSectionHeader = true;
          activeSection = ctx;
          prevSentenceOnBulletLine = false;
          continue;
        }
      }

      const inlineMatch = INLINE_SECTION_HEADER_RE.exec(sentence.text);
      if (inlineMatch) {
        const ctx = classifySectionGroups(inlineMatch.groups);
        if (ctx) {
          const prefixLen = inlineMatch[1].length;
          sentence.contentStart = sentence.start + prefixLen;
          sentence.sectionContext = ctx;
          activeSection = ctx;
          prevSentenceOnBulletLine = false;
          continue;
        }
      }
    }

    const startsWithBullet = BULLET_LINE_PREFIX_RE.test(sentence.text);
    const sameBulletLineContinuation = !isStartOfPhysicalLine && prevSentenceOnBulletLine;

    if (startsWithBullet || sameBulletLineContinuation) {
      prevSentenceOnBulletLine = true;
      if (activeSection) {
        sentence.sectionContext = activeSection;
      }
      continue;
    }

    // Non-bullet line (unrelated heading or normal paragraph) immediately terminates section scope
    prevSentenceOnBulletLine = false;
    if (isStartOfPhysicalLine || UNRELATED_COLON_HEADING_RE.test(sentence.text)) {
      activeSection = undefined;
    }
  }
}

export function parseSentencesAndClauses(
  input: string
): Array<{ sentence: SentenceSpan; clauses: ClauseSpan[] }> {
  const mask = buildSplitMask(input);
  const sentences = splitSentencesWithMask(input, mask);
  annotateSectionContext(input, sentences);

  return sentences.map((sentence) => {
    if (sentence.isSectionHeader) {
      return { sentence, clauses: [] };
    }

    const contentStart = sentence.contentStart ?? sentence.start;
    const sentenceMask = mask.slice(contentStart, sentence.end);
    const rawClauses: Array<{
      start: number;
      end: number;
      separatorBefore: string;
    }> = [];

    let cursor = 0;
    let pendingSep = '';

    for (const sep of sentenceMask.matchAll(CLAUSE_SEPARATOR_PATTERN)) {
      const sepStart = sep.index ?? 0;
      const absStart = contentStart + cursor;
      const absEnd = contentStart + sepStart;
      if (input.slice(absStart, absEnd).trim().length > 0) {
        rawClauses.push({
          start: absStart,
          end: absEnd,
          separatorBefore: pendingSep,
        });
      }
      pendingSep = input.slice(contentStart + sepStart, contentStart + sepStart + sep[0].length).trim();
      cursor = sepStart + sep[0].length;
    }

    const tailAbsStart = contentStart + cursor;
    const tailAbsEnd = sentence.end;
    if (input.slice(tailAbsStart, tailAbsEnd).trim().length > 0) {
      rawClauses.push({
        start: tailAbsStart,
        end: tailAbsEnd,
        separatorBefore: pendingSep,
      });
    }

    const clauses: ClauseSpan[] = rawClauses.map((rc) => ({
      text: input.slice(rc.start, rc.end),
      start: rc.start,
      end: rc.end,
      separatorBefore: rc.separatorBefore,
      isTrailingQualifier: false,
      extendedEnd: rc.end,
      ...(sentence.sectionContext ? { sectionContext: sentence.sectionContext } : {}),
    }));

    // Link trailing qualifier-only clauses (e.g., ", negotiable", ", open to discussion...")
    for (let i = 1; i < clauses.length; i++) {
      const current = clauses[i];
      const cleaned = current.text.trim().replace(/^[,\s]+/, '');
      if (
        !HARD_CLAUSE_CONTRAST_RE.test(current.separatorBefore) &&
        TRAILING_QUALIFIER_ONLY_PATTERN.test(cleaned)
      ) {
        current.isTrailingQualifier = true;
        // Extend the nearest preceding non-qualifier clause so uncertainty spans both
        let targetIdx = i - 1;
        while (targetIdx > 0 && clauses[targetIdx].isTrailingQualifier) {
          targetIdx--;
        }
        clauses[targetIdx].extendedEnd = current.end;
      }
    }

    // Propagate list negation & list uncertainty across simple comma-separated noun lists
    // e.g. "No login, payments, or a blog" or "Maybe add a blog, gallery, or search"
    let activeListNegationStart: number | undefined;
    let activeListHedgeStart: number | undefined;

    for (let i = 0; i < clauses.length; i++) {
      const clause = clauses[i];
      const sep = clause.separatorBefore;

      if (i > 0 && HARD_CLAUSE_CONTRAST_RE.test(sep)) {
        activeListNegationStart = undefined;
        activeListHedgeStart = undefined;
      }

      const trimmedClause = trimEvidenceSpan(input, clause.start, clause.end);
      const hasOwnNegator = LEADING_NEGATOR_CLAUSE_PATTERN.test(clause.text);
      const hasOwnHedge = LEADING_HEDGE_CLAUSE_PATTERN.test(clause.text);
      const hasPositiveVerb = POSITIVE_OR_NEW_VERB_PATTERN.test(clause.text);

      if (hasOwnNegator) {
        activeListNegationStart = trimmedClause.start;
        activeListHedgeStart = undefined;
      } else if (hasOwnHedge) {
        activeListHedgeStart = trimmedClause.start;
        activeListNegationStart = undefined;
      } else if (hasPositiveVerb || clause.isTrailingQualifier) {
        activeListNegationStart = undefined;
        activeListHedgeStart = undefined;
      } else if (
        i > 0 &&
        sep === ',' &&
        LIST_CONTINUATION_PREFIX_PATTERN.test(clause.text) &&
        !/\b(?:are|is)\s+(?:needed|required|necessary|included|essential)\b/i.test(clause.text)
      ) {
        if (activeListNegationStart !== undefined) {
          clause.inheritedNegationStart = activeListNegationStart;
        } else if (activeListHedgeStart !== undefined) {
          clause.inheritedHedgeStart = activeListHedgeStart;
        }
      } else {
        activeListNegationStart = undefined;
        activeListHedgeStart = undefined;
      }
    }

    return { sentence, clauses };
  });
}
