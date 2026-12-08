import { evaluateMatchModality } from './modalityContext';
import type { Rule } from './rules';
import { isInsideAnySpan, trimEvidenceSpan, type ClauseSpan } from './textParser';
import type { Item } from './types';

export interface CoveredSpan {
  start: number;
  end: number;
  title?: string;
}

interface FallbackCandidate {
  category: 'Deliverable' | 'Pages' | 'Feature';
  title: string;
  localStart: number;
  localEnd: number;
  allowInsideFactTitle?: string;
}

const GREETING_OR_CLOSING_RE =
  /^\s*(?:hi|hello|hey|dear|good\s+(?:morning|afternoon|evening)|thanks(?:\s+in\s+advance)?|thank\s+you|best\s+regards|warm\s+regards|regards|cheers|sincerely|hope\s+(?:you|all|this))\b/i;

const INTERROGATIVE_START_RE =
  /^\s*(?:[-*•◦▪]\s+)?(?:\d{1,3}[.)]\s+)?(?:can|could|would|will|should|shall|do|does|did|is|are|was|were|have|has|how|what|why|when|where|who|which)\b/i;

const META_SUGGESTION_OR_QUESTION_RE =
  /\b(?:what\s+(?:do\s+you|would\s+you)\s+(?:think|suggest|recommend)|please\s+(?:advise|suggest|recommend|let\s+(?:me|us)\s+know|share\s+(?:your|examples|ideas|a\s+quote|pricing))|open\s+to\s+(?:your\s+)?(?:suggestions?|ideas?|recommendations?)|would\s+appreciate\s+your\s+(?:thoughts?|advice|input)|feel\s+free\s+to\s+suggest|any\s+(?:ideas|thoughts|recommendations)\b|can\s+you\s+(?:suggest|recommend|advise|quote|send|share|tell))\b/i;

const BACKGROUND_NARRATIVE_RE =
  /^\s*(?:we\s+are\s+(?:a|an)\b|our\s+(?:company|business|team|clinic|firm|agency|startup)\s+(?:is|has|was|serves?|operates?)\b|currently\s+(?:we|our|the)\b|at\s+the\s+moment\s+(?:we|our)\b|right\s+now\s+(?:we|our)\b|for\s+background\b)/i;

const REQUIREMENT_VERB_RE =
  /\b(?:need|needs|needed|want|wants|wanted|require|requires|required|must\s+(?:have|include|support|allow|enable|provide)|should\s+(?:have|include|support|allow|enable|provide)|include|includes|including|support|supports|supporting|add|adding|build|building|create|creating|develop|developing|implement|implementing|integrate|integrating|provide|providing|enable|enabling)\b/i;

const BULLET_OR_NUMBERED_PREFIX_RE = /^\s*(?:[-*•◦▪]\s+|\d{1,3}[.)]\s+)/;

const NEGATED_OR_HEDGED_LEAD_RE =
  /^\s*(?:[-*•◦▪]\s+)?(?:\d{1,3}[.)]\s+)?(?:(?:we|i|they|you)\s+)?(?:(?:do\s+not|don['’]t|does\s+not|doesn['’]t|will\s+not|won['’]t|can['’]t|cannot|should\s+not|shouldn['’]t)\s+)?(?:no(?!\s+(?:just|only)\b)|not(?!\s+(?:just|only|sure|certain)\b)|without|never|neither|exclude|excluding|omit|omitting|skip|skipping|maybe|might|perhaps|possibly|probably|hopefully|if\s+possible|could(?:\s+also)?|may\s+(?:want|need|add|include))\b/i;

const GENERIC_UNCOVERED_NOUN_RE =
  /^(?:something|anything|everything|nothing|details?|info(?:rmation)?|help|time|way|things?|stuff|features?|functionality|capabilities|requirements?|scope|work|project|projects|solution|solutions|tool|tools|system|systems|app|apps|application|applications|website|site|platform|page|pages|call|meeting|quote|estimate|discussion|options?|changes?|updates?|improvements?|modern\s+tool|software\s+system|good\s+system|simple\s+tool|spreadsheets?|our\s+(?:team|business|company|clients?|users?|customers?)|my\s+(?:clients?|business|team)|today|tomorrow|next\s+week|next\s+month|core\s+pages?|other\s+pages?|new\s+features?|rating\s+\d+(?:\.\d+)?|book\s+a\s+call|android\s+and\s+ios\s+(?:browsers?|news|tutorials?))$/i;

const NON_CUSTOM_PAGE_MODIFIERS = new Set([
  'home',
  'about',
  'contact',
  'pricing',
  'services',
  'service',
  'product',
  'landing',
  'web',
  'core',
  'next',
  'previous',
  'first',
  'last',
  'this',
  'that',
  'each',
  'every',
  'same',
  'single',
  'new',
  'more',
  'many',
  'few',
  'several',
  'other',
  'another',
  'following',
  'multiple',
  'additional',
  'extra',
  'basic',
  'simple',
  'modern',
  'clean',
]);

const GENERIC_MODIFIERS = new Set([
  'a',
  'an',
  'the',
  'our',
  'my',
  'your',
  'their',
  'this',
  'that',
  'these',
  'those',
  'one',
  'single',
  'same',
  'each',
  'every',
  'any',
  'some',
  'other',
  'another',
  'such',
  'new',
  'good',
  'great',
  'nice',
  'modern',
  'simple',
  'clean',
  'professional',
  'attractive',
  'fast',
  'basic',
  'full',
  'entire',
  'whole',
  'main',
  'current',
  'existing',
  'software',
  'online',
  'digital',
  'custom',
  'web',
  'mobile',
]);

const PREFIX_TRIM_STOPWORDS_RE =
  /^(?:(?:on|in|at|to|for|of|by|from|across|into|onto|about|via|per|with|within|through|around|under|over|after|before|a|an|the|our|my|your|their|its|this|that|these|those|modern|simple|clean|professional|attractive|nice|fast|basic|new|good|great|custom|full|entire|whole|main|current|existing|online|digital|web|mobile)\s+)+/i;

const PREFIX_CONTAINED_PREP_RE =
  /^.*?\b(?:on|in|at|to|for|by|from|across|into|onto|about|via|per|with|within|through|around|under|over|after|before)\s+/i;

const GENERIC_INTEGRATION_PREFIX_RE =
  /^(?:this|that|these|those|our|my|your|their|its|the|a|an|no|not|without|any|some|each|every|one|same|other|another|full|basic|simple|easy|smooth|seamless|direct|native|custom|external|internal|third[- ]party|data|system|app|tool|platform|software|service|backend|frontend)\s+integration$/i;

const CONVERSATIONAL_PROSE_OR_META_RE =
  /\b(?:you|your|yourself|me|us|ourselves|looking\s+forward|hear\s+from|get\s+started|move\s+forward|follow\s+up|reach\s+out|touch\s+base|circle\s+back|see\s+attached|sent\s+from)\b/i;

const CONVERSATIONAL_LEADING_VERB_RE =
  /^(?:work\s+with|talk(?:\s+(?:to|with|about))?|discuss|know|hear|let\b|see\b|hope|think|feel|explain|clarify|review\s+this|take\s+a\s+look)\b/i;

const UNCOVERED_PATTERNS: Array<{
  category: 'Deliverable' | 'Pages' | 'Feature';
  pattern: RegExp;
  trimGenericLeadingWords?: boolean;
  allowInsideFactTitle?: string;
  guard?: (matchText: string, clauseText: string, localStart: number, localEnd: number) => boolean;
}> = [
  // 1. Custom named pages outside FACT_RULES / DOMAIN_RULES ("patient portal page", "settings page")
  {
    category: 'Pages',
    trimGenericLeadingWords: true,
    pattern: /\b([A-Za-z][A-Za-z0-9/-]{1,24}(?:\s+[A-Za-z][A-Za-z0-9/-]{1,24}){0,2})\s+pages?\b/gi,
    guard: (matchText) => {
      const prefix = matchText.replace(/\s+pages?$/i, '').trim().toLowerCase();
      if (!prefix || /^\d+$/.test(prefix)) return false;
      const words = prefix.split(/\s+/);
      return !words.every((w) => NON_CUSTOM_PAGE_MODIFIERS.has(w));
    },
  },
  // 2. Uncovered specialized deliverables ("telehealth portal", "LMS platform", "event ticketing platform", "dashboard")
  {
    category: 'Deliverable',
    trimGenericLeadingWords: true,
    pattern:
      /\b([A-Za-z][A-Za-z0-9/-]{1,24}(?:\s+[A-Za-z][A-Za-z0-9/-]{1,24}){0,2})\s+(?:portal|platform|marketplace|directory|forum|ticketing\s+system|job\s+board|knowledge\s+base|wiki|streaming\s+(?:platform|service)|community\s+platform|auction\s+(?:site|platform)|learning\s+management\s+system)\b|\b(?:learning\s+management\s+system|\blms\b|telehealth\s+(?:portal|platform|system|app)|event\s+ticketing\s+(?:platform|system)|dashboard)\b/gi,
    guard: (matchText) => {
      const lower = matchText.toLowerCase().trim();
      if (lower === 'dashboard' || lower === 'lms' || lower === 'learning management system') {
        return true;
      }
      if (/^(?:portal|platform|marketplace|directory|forum|wiki|job\s+board|knowledge\s+base)$/i.test(lower)) {
        return false;
      }
      const words = lower.split(/\s+/);
      if (words.length >= 2) {
        const prefixWords = words.slice(0, -1);
        if (prefixWords.every((w) => GENERIC_MODIFIERS.has(w))) return false;
      }
      return true;
    },
  },
  // 3. Qualified / advanced search capabilities ("advanced product search with filters", "product search", "order search")
  {
    category: 'Feature',
    allowInsideFactTitle: 'Search',
    pattern:
      /\b(?:(?:advanced|faceted|filtered|full[- ]text|instant|product|order|customer|user|invoice|inventory|member|catalog|document|site[- ]wide)\s+)+search(?:\s+(?:with\s+(?:[A-Za-z0-9-]+\s+){0,2}(?:filters?|filtering|sorting|faceting|facets|autocomplete|tagging)(?:\s+and\s+(?:filters?|filtering|sorting|faceting|facets|autocomplete|tagging))?|filters?|functionality))?\b/gi,
  },
  // 4. Explicit compliance, security, auth & technical capabilities
  {
    category: 'Feature',
    pattern:
      /\b(?:hipaa|gdpr|soc\s*2|pci[- ]dss|iso\s*27001|wcag|ada)\s+compliance\b|\b(?:password\s+reset|reset\s+password|forgot\s+password|email\s+verification|role[- ]based\s+access\s+control|end[- ]to[- ]end\s+encryption|data\s+encryption|accessibility\s+(?:compliance|support)|dark\s+mode|multi[- ]language\s+support|multi[- ]currency(?:\s+support)?)\b/gi,
  },
  // 5. Explicit third-party tool integrations & import/export capabilities
  {
    category: 'Feature',
    pattern:
      /\b(?:[A-Z][A-Za-z0-9+.-]{1,22}(?:\s+[A-Z][A-Za-z0-9+.-]{1,22})?)\s+integration\b|\bintegration\s+with\s+[A-Za-z0-9][A-Za-z0-9\s.+&-]{1,28}(?=\s*(?:[,.;!?\n]|\band\b|\bor\b|$))|\b(?:csv|pdf|excel|json|xml|ical)\s+(?:import|export)(?:\s*(?:\/|and|&)\s*(?:import|export))?\b|\bexport\s+(?:to|as)\s+(?:csv|pdf|excel|json)\b/gi,
    guard: (matchText) => {
      const lower = matchText.toLowerCase().trim();
      if (lower === 'integration') return false;
      if (GENERIC_INTEGRATION_PREFIX_RE.test(lower)) return false;
      return !/\b(?:payment\s+gateway|api|calendar|google\s+calendar|outlook\s+calendar|llm)\b/.test(
        lower
      );
    },
  },
  // 6. Common cross-domain explicit features missed by FACT_RULES & DOMAIN_RULES
  {
    category: 'Feature',
    pattern:
      /\b(?:registration|video\s+consultations?|electronic\s+prescriptions?|e-?prescriptions?|interactive\s+quizzes?|quiz\s+builder|progress\s+tracking|student\s+progress\s+tracking|certificate\s+generation|live\s+chat(?:\s+support)?|automated\s+confirmation\s+e-?mails?|scheduled\s+reports?|workflow\s+automation|rule[- ]based\s+chatbot|qr\s+(?:ticket\s+)?scanning|seat\s+(?:map\s+)?selection|route\s+optimization|fleet\s+tracking|e-?signatures?|document\s+signing|real[- ]time\s+notifications?)\b/gi,
  },
];

function formatRequirementTitle(rawPhrase: string): string {
  const cleaned = rawPhrase.trim().replace(/\s+/g, ' ');
  if (!cleaned) return cleaned;
  // Preserve uppercase acronyms at start (HIPAA, LMS, CSV, PDF, QR, etc.)
  if (/^[A-Z]{2,}/.test(cleaned)) {
    return cleaned;
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function stripLeadingConnectorsAndVerbs(
  clauseText: string,
  startOffset: number,
  endOffset: number
): { start: number; end: number } {
  let start = startOffset;
  let end = endOffset;

  const stripLeadingRe =
    /^(?:\s*(?:[-*•◦▪]\s+|\d{1,3}[.)]\s+|and\s+|or\s+|nor\s+|also\s+|plus\s+|with\s+|we\s+|i\s+|they\s+|you\s+|will\s+|must\s+|should\s+|can\s+|may\s+|might\s+|maybe\s+|perhaps\s+|possibly\s+|no\s+|not\s+|without\s+|exclude\s+|excluding\s+|need(?:\s+to)?\s+|want(?:\s+to)?\s+|require\s+|include\s+|add\s+|support\s+|build\s+|create\s+|develop\s+|implement\s+|provide\s+|enable\s+|a\s+|an\s+|the\s+))+/i;
  const leadMatch = stripLeadingRe.exec(clauseText.slice(start, end));
  if (leadMatch) {
    start += leadMatch[0].length;
  }

  const stripTrailingRe =
    /(?:\s+(?:is\s+not\s+(?:needed|required|necessary)|are\s+not\s+(?:needed|required|necessary)|not\s+(?:needed|required|necessary)|if\s+possible|later|in\s+the\s+future|for\s+(?:our|my|the|your)\s+(?:team|company|business|clients?|users?)|in\s+order\s+to\b[^.;!?\n]*|to\s+(?:make|help|save|finish|improve|simplify)\b[^.;!?\n]*))+\s*[.!?]*$/i;
  const tailMatch = stripTrailingRe.exec(clauseText.slice(start, end));
  if (tailMatch) {
    end -= tailMatch[0].length;
  }

  while (start < end && /\s/.test(clauseText[start])) start++;
  while (end > start && /[\s.,;:!?]/.test(clauseText[end - 1])) end--;

  return { start, end };
}

function isMeaningfulFallbackPhrase(phrase: string): boolean {
  const trimmed = phrase.trim();
  const isShortAcronym = /^[A-Z]{2,5}$/.test(trimmed);
  if ((trimmed.length < 4 && !isShortAcronym) || trimmed.length > 55) return false;
  const words = trimmed.split(/\s+/);
  if (words.length > 6) return false;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return false;
  if (GENERIC_UNCOVERED_NOUN_RE.test(trimmed)) return false;
  if (GENERIC_INTEGRATION_PREFIX_RE.test(trimmed.toLowerCase())) return false;
  if (words.length >= 2 && /^(?:pages?|platforms?|portals?|systems?|tools?|apps?|applications?|websites?|sites?|solutions?)$/i.test(words[words.length - 1])) {
    const prefixLower = words.slice(0, -1).map((w) => w.toLowerCase());
    if (prefixLower.every((w) => GENERIC_MODIFIERS.has(w) || NON_CUSTOM_PAGE_MODIFIERS.has(w))) {
      return false;
    }
  }
  if (/\b(?:e\.g\.|i\.e\.|etc\.?|budget|deadline|timeline|weeks?|months?|days?)\b/i.test(trimmed)) {
    return false;
  }
  // Reject standalone vague adjectives or pure verbs
  if (/^(?:modern|simple|clean|professional|attractive|nice|quickly|asap|soon|urgently|fast|yes|no|sure|okay)$/i.test(trimmed)) {
    return false;
  }
  return true;
}

export function extractUnknownDomainItems(params: {
  input: string;
  sentenceText: string;
  clause: ClauseSpan;
  protectedSpans: ReadonlyArray<{ start: number; end: number }>;
  existingSpans: ReadonlyArray<CoveredSpan>;
}): Item[] {
  const { input, sentenceText, clause, protectedSpans, existingSpans } = params;
  const sentenceTrimmed = sentenceText.trim();

  if (clause.isTrailingQualifier) return [];
  if (sentenceTrimmed.endsWith('?')) return [];
  if (INTERROGATIVE_START_RE.test(clause.text)) return [];
  if (GREETING_OR_CLOSING_RE.test(clause.text)) return [];
  if (META_SUGGESTION_OR_QUESTION_RE.test(clause.text)) return [];
  if (
    BACKGROUND_NARRATIVE_RE.test(clause.text) &&
    !REQUIREMENT_VERB_RE.test(clause.text)
  ) {
    return [];
  }

  const fullClauseEnd = Math.max(clause.end, clause.extendedEnd);
  const trailingQualifierText =
    fullClauseEnd > clause.end ? input.slice(clause.end, fullClauseEnd) : '';

  const candidates: FallbackCandidate[] = [];
  const acceptedLocalSpans: Array<{ start: number; end: number }> = [];

  const overlapsExisting = (
    absStart: number,
    absEnd: number,
    allowInsideFactTitle?: string
  ): boolean => {
    if (isInsideAnySpan(protectedSpans, absStart, absEnd)) return true;
    return existingSpans.some((es) => {
      if (absEnd <= es.start || absStart >= es.end) return false;
      if (
        allowInsideFactTitle &&
        es.title === allowInsideFactTitle &&
        absStart <= es.start &&
        absEnd >= es.end &&
        absEnd - absStart > es.end - es.start + 4
      ) {
        return false;
      }
      return true;
    });
  };

  const overlapsLocal = (localStart: number, localEnd: number): boolean =>
    acceptedLocalSpans.some((s) => !(localEnd <= s.start || localStart >= s.end));

  // Pass 1: Run structured uncovered domain/capability patterns
  for (const spec of UNCOVERED_PATTERNS) {
    const flags = spec.pattern.flags.includes('g')
      ? spec.pattern.flags
      : `${spec.pattern.flags}g`;
    const re = new RegExp(spec.pattern.source, flags);

    for (const m of clause.text.matchAll(re)) {
      let localStart = m.index ?? 0;
      let localEnd = localStart + m[0].length;
      // Trim leading connectors/verbs/articles captured in prefix wildcards (e.g., "Include patient portal page" -> "patient portal page")
      const strippedLead = stripLeadingConnectorsAndVerbs(clause.text, localStart, localEnd);
      localStart = strippedLead.start;
      localEnd = strippedLead.end;
      if (spec.trimGenericLeadingWords && localEnd > localStart) {
        const candidateSlice = clause.text.slice(localStart, localEnd);
        const prepMatch = PREFIX_CONTAINED_PREP_RE.exec(candidateSlice);
        if (prepMatch && localStart + prepMatch[0].length < localEnd) {
          localStart += prepMatch[0].length;
        }
        const stopMatch = PREFIX_TRIM_STOPWORDS_RE.exec(clause.text.slice(localStart, localEnd));
        if (stopMatch) {
          localStart += stopMatch[0].length;
        }
      }
      if (localEnd <= localStart) continue;

      const matchedText = clause.text.slice(localStart, localEnd);
      if (overlapsLocal(localStart, localEnd)) continue;
      if (spec.guard && !spec.guard(matchedText, clause.text, localStart, localEnd)) continue;

      const absStart = clause.start + localStart;
      const absEnd = clause.start + localEnd;
      if (overlapsExisting(absStart, absEnd, spec.allowInsideFactTitle)) continue;

      const phrase = matchedText.trim();
      if (!isMeaningfulFallbackPhrase(phrase)) continue;

      acceptedLocalSpans.push({ start: localStart, end: localEnd });
      candidates.push({
        category: spec.category,
        title: formatRequirementTitle(phrase),
        localStart,
        localEnd,
        allowInsideFactTitle: spec.allowInsideFactTitle,
      });
    }
  }

  // Pass 2: Clause-level requirement-phrase fallback when no existing rule or Pass 1 matched inside an actionable clause
  const hasAnyCoveredInClause =
    acceptedLocalSpans.length > 0 ||
    existingSpans.some((es) => !(es.end <= clause.start || es.start >= clause.end));

  const isActionableClause =
    REQUIREMENT_VERB_RE.test(clause.text) ||
    BULLET_OR_NUMBERED_PREFIX_RE.test(clause.text) ||
    clause.sectionContext !== undefined ||
    clause.inheritedNegationStart !== undefined ||
    clause.inheritedHedgeStart !== undefined ||
    NEGATED_OR_HEDGED_LEAD_RE.test(clause.text);

  if (!hasAnyCoveredInClause && isActionableClause) {
    const stripped = stripLeadingConnectorsAndVerbs(
      clause.text,
      0,
      clause.text.length
    );
    if (stripped.end > stripped.start) {
      const rawBody = clause.text.slice(stripped.start, stripped.end);
      // Split simple coordinated noun phrases like "A and B" when both sides look like distinct concise features
      const parts = rawBody.split(/\s+\band\b\s+/i);
      let cursor = stripped.start;

      const pushFallbackPart = (partStart: number, partEnd: number) => {
        const partText = clause.text.slice(partStart, partEnd).trim();
        if (!isMeaningfulFallbackPhrase(partText)) return;
        if (CONVERSATIONAL_PROSE_OR_META_RE.test(partText)) return;
        if (CONVERSATIONAL_LEADING_VERB_RE.test(partText)) return;
        const absStart = clause.start + partStart;
        const absEnd = clause.start + partEnd;
        if (overlapsExisting(absStart, absEnd)) return;
        // Require at least 2 words or a hyphenated/acronym technical noun so single adjectives/verbs never slip through
        const words = partText.split(/\s+/);
        const hasTechShape =
          words.length >= 2 ||
          /[-/]/.test(partText) ||
          /^[A-Z]{2,}$/.test(partText);
        if (!hasTechShape) return;

        acceptedLocalSpans.push({ start: partStart, end: partEnd });
        candidates.push({
          category: 'Feature',
          title: formatRequirementTitle(partText),
          localStart: partStart,
          localEnd: partEnd,
        });
      };

      if (parts.length > 1 && parts.every((p) => isMeaningfulFallbackPhrase(p.trim()) && p.trim().split(/\s+/).length >= 2)) {
        for (const part of parts) {
          const idx = clause.text.indexOf(part, cursor);
          if (idx >= 0) {
            const pStart = idx + (part.length - part.trimStart().length);
            const pEnd = idx + part.trimEnd().length;
            pushFallbackPart(pStart, pEnd);
            cursor = idx + part.length;
          }
        }
      } else {
        pushFallbackPart(stripped.start, stripped.end);
      }
    }
  }

  // Evaluate each uncovered candidate with the exact shared modality & evidence pipeline
  const items: Item[] = [];
  for (const cand of candidates) {
    const matchStart = clause.start + cand.localStart;
    const matchEnd = clause.start + cand.localEnd;
    const before = clause.text.slice(0, cand.localStart);
    const after = clause.text.slice(cand.localEnd);

    const rule: Rule = {
      category: cand.category,
      title: cand.title,
      pattern: /$^/, // placeholder; evaluation uses precomputed before/after
    };

    const evaluated = evaluateMatchModality({
      clause,
      trailingQualifierText,
      before,
      after,
      rule,
      vague: false,
    });

    let evidenceStart = matchStart;
    let evidenceEnd = matchEnd;

    if (evaluated.expandEvidence) {
      const contextStart = evaluated.contextStartOffset ?? clause.start;
      const expanded = trimEvidenceSpan(input, contextStart, fullClauseEnd);
      if (expanded.end > expanded.start) {
        evidenceStart = expanded.start;
        evidenceEnd = expanded.end;
      }
    }

    items.push({
      id: `${cand.title}-${matchStart}`,
      category: evaluated.category,
      label: evaluated.label,
      title: evaluated.title,
      evidence: {
        quote: input.slice(evidenceStart, evidenceEnd),
        start: evidenceStart,
        end: evidenceEnd,
        sentence: sentenceTrimmed,
      },
      modality: evaluated.modality,
      ...(evaluated.note ? { note: evaluated.note } : {}),
      // Explicitly undefined domain for unknown/unsupported domains
    });
  }

  return items;
}
