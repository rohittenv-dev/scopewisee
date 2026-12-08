import type { ReviewItem } from './briefBuilder';
import {
  cloneItemWithRelationships,
  normalizeReviewItemRelationships,
} from './itemRelationships';
import type { VagueTermResolution } from './vagueTermTranslator';
import type {
  PendingReplyProposal,
  ProposedReplyChange,
  VersionDiffEntry,
  VersionDiffResult,
} from './versionDiff';

export type RequestSource = 'manual' | 'gmail';
export type VersionOrigin = 'initial_request' | 'client_reply';

export interface ProjectSourceMeta {
  sender?: string;
  subject?: string;
  label?: string;
  messageId?: string;
  threadId?: string;
  receivedAt?: string;
  bodyTruncated?: boolean;
}

export interface ProjectVersion {
  readonly id: string;
  readonly versionNumber: number;
  readonly createdAt: string;
  readonly sourceText: string;
  readonly origin: VersionOrigin;
  readonly description?: string;
  readonly items: readonly ReviewItem[];
  readonly vagueResolutions: Readonly<Record<string, VagueTermResolution>>;
}

export interface ScopeProject {
  id: string;
  title: string;
  source: RequestSource;
  sourceMeta?: ProjectSourceMeta;
  rawInput: string;
  analysedText: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
  reviewItems: ReviewItem[];
  checkedDeliverables: Record<string, boolean>;
  customQuestions: Record<string, string>;
  manualBriefText: string | null;
  vagueResolutions?: Record<string, VagueTermResolution>;
  versions?: ProjectVersion[];
  pendingReplyProposal?: PendingReplyProposal | null;
}

export type ProjectStatusFilter = 'all' | 'active' | 'archived';

export function isProjectArchived(project: Pick<ScopeProject, 'archivedAt'>): boolean {
  return typeof project.archivedAt === 'string' && project.archivedAt.trim().length > 0;
}

export function filterProjects(params: {
  projects: readonly ScopeProject[];
  statusFilter: ProjectStatusFilter;
  sourceFilter: 'all' | RequestSource;
  searchQuery: string;
}): ScopeProject[] {
  const normalizedQuery = params.searchQuery.trim().toLowerCase();

  return params.projects.filter((project) => {
    const archived = isProjectArchived(project);
    if (params.statusFilter === 'active' && archived) return false;
    if (params.statusFilter === 'archived' && !archived) return false;
    if (params.sourceFilter !== 'all' && project.source !== params.sourceFilter) {
      return false;
    }
    if (normalizedQuery && !project.title.toLowerCase().includes(normalizedQuery)) {
      return false;
    }
    return true;
  });
}

export function cloneReviewItem(item: ReviewItem): ReviewItem {
  return cloneItemWithRelationships(item);
}

export function cloneReviewItems(items: readonly ReviewItem[]): ReviewItem[] {
  return items.map(cloneReviewItem);
}

export function cloneVagueResolutions(
  resolutions?: Readonly<Record<string, VagueTermResolution>>
): Record<string, VagueTermResolution> {
  if (!resolutions) return {};
  const copy: Record<string, VagueTermResolution> = {};
  for (const [key, value] of Object.entries(resolutions)) {
    copy[key] = { ...value };
  }
  return copy;
}

function freezeReviewItems(items: readonly ReviewItem[]): readonly ReviewItem[] {
  const frozen = items.map((item) => {
    const cloned = cloneReviewItem(item);
    if (cloned.evidence) {
      Object.freeze(cloned.evidence);
    }
    if (cloned.childIds) {
      Object.freeze(cloned.childIds);
    }
    if (cloned.conflictWithIds) {
      Object.freeze(cloned.conflictWithIds);
    }
    if (cloned.subsumesIds) {
      Object.freeze(cloned.subsumesIds);
    }
    return Object.freeze(cloned);
  });
  return Object.freeze(frozen);
}

function freezeVagueResolutions(
  resolutions?: Readonly<Record<string, VagueTermResolution>>
): Readonly<Record<string, VagueTermResolution>> {
  const copy: Record<string, VagueTermResolution> = {};
  if (resolutions) {
    for (const [key, value] of Object.entries(resolutions)) {
      copy[key] = Object.freeze({ ...value });
    }
  }
  return Object.freeze(copy);
}

export function createImmutableVersion(params: {
  id?: string;
  versionNumber: number;
  createdAt?: string;
  sourceText: string;
  origin: VersionOrigin;
  description?: string;
  items: readonly ReviewItem[];
  vagueResolutions?: Readonly<Record<string, VagueTermResolution>>;
}): ProjectVersion {
  const createdAt = params.createdAt ?? new Date().toISOString();
  const id =
    params.id ??
    `ver-${params.versionNumber}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  return Object.freeze({
    id,
    versionNumber: params.versionNumber,
    createdAt,
    sourceText: params.sourceText,
    origin: params.origin,
    description: params.description,
    items: freezeReviewItems(params.items),
    vagueResolutions: freezeVagueResolutions(params.vagueResolutions),
  });
}

export function getProjectVersions(project: ScopeProject): ProjectVersion[] {
  if (project.versions && project.versions.length > 0) {
    return project.versions;
  }

  // Safe fallback for older project records created before versioning existed
  return [
    createImmutableVersion({
      id: `ver-1-${project.id}`,
      versionNumber: 1,
      createdAt: project.createdAt,
      sourceText: project.analysedText,
      origin: 'initial_request',
      description: 'Initial client request analysis',
      items: project.reviewItems,
      vagueResolutions: project.vagueResolutions,
    }),
  ];
}

export function formatProjectSourceLabel(source: RequestSource): string {
  return source === 'gmail' ? 'Imported from Gmail' : 'Manually added';
}

export const MAX_PROJECT_TITLE_LENGTH = 80;
export const DEFAULT_PROJECT_TITLE = 'Untitled Request';
export const DEFAULT_EMAIL_PROJECT_TITLE = 'Untitled Client Project';

const AUTO_TITLE_MAX_LENGTH = 56;

const MEANINGLESS_TITLE_PATTERN =
  /^(?:hi|hello|hey|dear(?:\s+\w+){0,2}|thanks|thank you|hi team|hello team|hey team|good morning|good afternoon|good evening|re|fwd|fw|test|n\/a|na|none|null|undefined|untitled|request|project|please)$/i;

const PLACEHOLDER_EMAIL_SUBJECT_PATTERN =
  /^(?:no[\s_-]*subject(?:[\s_-]*(?:line|provided|specified|given))?|no[\s_-]*title|missing[\s_-]*subject|empty[\s_-]*subject|blank[\s_-]*subject|subject|untitled(?:\s+(?:email|message|request|project))?|undefined|null|none|n\/a|na|blank|empty|email|message|new[\s_-]*(?:email|message)|re|fwd|fw|hi|hello|hey|thanks|thank[\s_-]*you|test|please)$/i;

const LEADING_GREETING_PREFIX =
  /^(?:hi|hello|hey|dear)(?:\s+(?:there|team|everyone|all|sir|madam|[a-z]+))?[,!:\-\s]+\s*/i;

const EMAIL_GREETING_ONLY_LINE =
  /^(?:hi|hello|hey|dear|good\s+(?:morning|afternoon|evening))(?:\s+[^,!?\n]{1,35})?[,!:\-.\s]*$/i;

const EMAIL_BOILERPLATE_LINE =
  /^(?:thanks|thank you|many thanks|thanks in advance|best|best regards|kind regards|warm regards|regards|cheers|sincerely|yours truly|sent from my (?:iphone|ipad|android|mobile|pixel)|let me know|please advise|talk soon|looking forward(?: to hearing from you)?|please call(?: me)?|call me(?: back)?(?: when free)?|see attached|attached please find)[,!.\s]*$/i;

const EMAIL_NEGATION_CLAUSE_PATTERN =
  /\b(?:no|not(?!\s+(?:just|only)\b)|without|never|neither|nor|exclude|excluding|don['’]t|doesn['’]t|didn['’]t|won['’]t|can['’]t|cannot)\b/i;

const EMAIL_TRAILING_NEGATION_PATTERN =
  /\b(?:(?:are|is)\s*not|isn['’]t|aren['’]t)\s+(?:needed|required|necessary)\b|\bno longer needed\b/i;

const EMAIL_FORWARD_MARKER_PATTERN =
  /^(?:-+\s*(?:forwarded|original)\s+message\s*-+|begin forwarded message:\s*)$/i;

const EMAIL_REPLY_HEADER_PATTERN = /^on\s+.+\s+wrote:$/i;

const EMAIL_HEADER_META_PATTERN =
  /^(?:from|sent|date|to|cc|bcc|reply-to|subject):\s+.+$/i;

const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'can',
  'could',
  'do',
  'for',
  'from',
  'get',
  'have',
  'help',
  'hi',
  'hello',
  'hey',
  'how',
  'i',
  'if',
  'in',
  'into',
  'is',
  'it',
  'just',
  'know',
  'let',
  'like',
  'me',
  'my',
  'need',
  'of',
  'on',
  'or',
  'our',
  'out',
  'please',
  'so',
  'some',
  'someone',
  'that',
  'the',
  'their',
  'them',
  'there',
  'these',
  'they',
  'this',
  'to',
  'us',
  'want',
  'we',
  'what',
  'when',
  'where',
  'which',
  'who',
  'will',
  'with',
  'would',
  'you',
  'your',
]);

const ACRONYMS: Record<string, string> = {
  api: 'API',
  crm: 'CRM',
  erp: 'ERP',
  seo: 'SEO',
  saas: 'SaaS',
  ui: 'UI',
  ux: 'UX',
  'ui/ux': 'UI/UX',
  ios: 'iOS',
  pdf: 'PDF',
  cms: 'CMS',
  qa: 'QA',
  b2b: 'B2B',
  b2c: 'B2C',
  mvp: 'MVP',
};

const TITLE_LOWERCASE_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'from',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

export function normalizeProjectTitleWhitespace(input: string): string {
  return input
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function validateProjectTitle(
  input: string
): { ok: true; title: string } | { ok: false; error: string } {
  const normalized = normalizeProjectTitleWhitespace(input);
  if (!normalized) {
    return { ok: false, error: 'Project name cannot be empty.' };
  }
  if (normalized.length > MAX_PROJECT_TITLE_LENGTH) {
    return {
      ok: false,
      error: `Project name must be ${MAX_PROJECT_TITLE_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, title: normalized };
}

function stripUnbalancedOrWrappingDelimiters(text: string): string {
  let current = text.trim();
  let changed = true;

  while (changed && current.length > 0) {
    changed = false;

    const pairs: Array<[string, string]> = [
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
      ['<', '>'],
      ['"', '"'],
      ["'", "'"],
    ];

    for (const [open, close] of pairs) {
      if (current.startsWith(open) && current.endsWith(close) && current.length >= 2) {
        current = current.slice(1, -1).trim();
        changed = true;
      }
    }

    // Strip stray unmatched leading '(' or trailing ')' so "(No subject)" never becomes "No subject)"
    if (current.startsWith('(') && !current.includes(')')) {
      current = current.slice(1).trim();
      changed = true;
    }
    if (current.endsWith(')') && !current.includes('(')) {
      current = current.slice(0, -1).trim();
      changed = true;
    }
    if (current.startsWith('[') && !current.includes(']')) {
      current = current.slice(1).trim();
      changed = true;
    }
    if (current.endsWith(']') && !current.includes('[')) {
      current = current.slice(0, -1).trim();
      changed = true;
    }
    if (current.startsWith('<') && !current.includes('>')) {
      current = current.slice(1).trim();
      changed = true;
    }
    if (current.endsWith('>') && !current.includes('<')) {
      current = current.slice(0, -1).trim();
      changed = true;
    }
  }

  return current;
}

export function isPlaceholderProjectTitle(title?: string | null): boolean {
  if (typeof title !== 'string') return true;
  const normalized = normalizeProjectTitleWhitespace(title);
  if (!normalized) return true;

  const withoutPrefix = normalized
    .replace(/^(?:(?:re|fwd|fw|aw|sv|vs|antw|subject)\s*:\s*)+/i, '')
    .trim();
  const stripped = stripUnbalancedOrWrappingDelimiters(
    withoutPrefix
      .replace(/^[\s\-–—•*:#|.,!?/"'()[\]<>]+/, '')
      .replace(/[\s\-–—•*:#|.,!?/"'()[\]<>]+$/, '')
  ).trim();

  if (!stripped) return true;
  return /^(?:no[\s_-]*subject(?:[\s_-]*(?:line|provided|specified|given))?|no[\s_-]*title|missing[\s_-]*subject|empty[\s_-]*subject|blank[\s_-]*subject|undefined|null|untitled(?:\s+(?:email|message))?)$/i.test(
    stripped
  );
}

export function isMeaningfulEmailSubject(rawSubject?: string | null): boolean {
  if (typeof rawSubject !== 'string') return false;
  const normalized = normalizeProjectTitleWhitespace(rawSubject);
  if (!normalized) return false;

  const withoutPrefix = normalized
    .replace(/^(?:(?:re|fwd|fw|aw|sv|vs|antw|subject)\s*:\s*)+/i, '')
    .trim();
  const outerTrimmed = withoutPrefix
    .replace(/^[\s\-–—•*:#|.,!?/"']+/, '')
    .replace(/[\s\-–—•*:#|.,!?/"']+$/, '')
    .trim();
  const unwrapped = stripUnbalancedOrWrappingDelimiters(outerTrimmed)
    .replace(/^[\s\-–—•*:#|.,!?/"'()[\]<>]+/, '')
    .replace(/[\s\-–—•*:#|.,!?/"'()[\]<>]+$/, '')
    .trim();

  if (!unwrapped) return false;
  if (!/[a-zA-Z]{2,}/.test(unwrapped)) return false;
  if (PLACEHOLDER_EMAIL_SUBJECT_PATTERN.test(unwrapped)) return false;
  if (MEANINGLESS_TITLE_PATTERN.test(unwrapped)) return false;

  return true;
}

export function normalizeEmailSubjectForTitle(rawSubject?: string | null): string | null {
  if (!isMeaningfulEmailSubject(rawSubject)) {
    return null;
  }

  const normalized = normalizeProjectTitleWhitespace(rawSubject as string);
  const withoutPrefix = normalized
    .replace(/^(?:(?:re|fwd|fw|aw|sv|vs|antw|subject)\s*:\s*)+/i, '')
    .trim();

  const candidate = formatAutoTitleCandidate(withoutPrefix, false);
  if (!candidate || !isMeaningfulEmailSubject(candidate) || isPlaceholderProjectTitle(candidate)) {
    return null;
  }
  return candidate;
}

function formatAutoTitleCandidate(raw: string, stripGreeting = false): string | null {
  let candidate = normalizeProjectTitleWhitespace(raw);
  if (!candidate) return null;

  if (stripGreeting) {
    candidate = candidate.replace(LEADING_GREETING_PREFIX, '').trim();
  }

  candidate = stripUnbalancedOrWrappingDelimiters(candidate);

  // Remove leading/trailing decorative punctuation without stripping valid balanced closing ')'
  candidate = candidate
    .replace(/^[\s\-–—•*:#|.,!?/"']+/, '')
    .replace(/[\s\-–—•*:#|.,!?/"']+$/, '')
    .trim();

  candidate = stripUnbalancedOrWrappingDelimiters(candidate);

  if (!candidate) return null;
  if (!/[a-zA-Z]{2,}/.test(candidate)) return null;
  if (MEANINGLESS_TITLE_PATTERN.test(candidate)) return null;
  if (PLACEHOLDER_EMAIL_SUBJECT_PATTERN.test(candidate)) return null;

  // Capitalize initial ASCII letter for clean display
  candidate = candidate.charAt(0).toUpperCase() + candidate.slice(1);

  if (candidate.length <= AUTO_TITLE_MAX_LENGTH) {
    return candidate;
  }

  // Prefer breaking cleanly at a word boundary before appending "..."
  const maxContent = AUTO_TITLE_MAX_LENGTH - 3;
  const sliced = candidate.slice(0, maxContent);
  const lastSpace = sliced.lastIndexOf(' ');
  const cleanCut =
    lastSpace >= Math.floor(maxContent * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${cleanCut.replace(/[\s\-–—,:;]+$/, '')}...`;
}

function stripQuotedReplyAndSignatures(emailBody: string): string {
  const lines = emailBody
    .replace(/<[^>]{1,120}>/g, ' ')
    .split(/\r?\n/);

  const kept: string[] = [];
  let hasSubstantiveContent = false;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (hasSubstantiveContent) kept.push('');
      continue;
    }
    if (trimmed.startsWith('>')) continue;
    if (
      EMAIL_FORWARD_MARKER_PATTERN.test(trimmed) ||
      EMAIL_REPLY_HEADER_PATTERN.test(trimmed) ||
      EMAIL_HEADER_META_PATTERN.test(trimmed)
    ) {
      if (hasSubstantiveContent) {
        break;
      }
      continue;
    }
    if (EMAIL_GREETING_ONLY_LINE.test(trimmed)) continue;
    if (EMAIL_BOILERPLATE_LINE.test(trimmed)) continue;

    const withoutInlineGreeting = trimmed.replace(LEADING_GREETING_PREFIX, '').trim();
    if (!withoutInlineGreeting || EMAIL_BOILERPLATE_LINE.test(withoutInlineGreeting)) {
      continue;
    }
    kept.push(withoutInlineGreeting);
    hasSubstantiveContent = true;
  }

  return kept.join('\n').trim();
}

function extractPositiveEmailText(cleanedBody: string): string {
  if (!cleanedBody) return '';
  const sentences = cleanedBody.split(/(?<=[.!?\n])\s+|\n+/);
  const positiveClauses: string[] = [];

  for (const sentence of sentences) {
    const trimmedSentence = sentence.trim();
    if (!trimmedSentence) continue;
    const clauses = trimmedSentence.split(
      /[,;]|\b(?:but|however|although|yet)\b|(?=\b(?:without|with\s+no|excluding|not\s+including)\b)/i
    );
    for (const clause of clauses) {
      const trimmedClause = clause.trim();
      if (!trimmedClause) continue;
      if (
        EMAIL_NEGATION_CLAUSE_PATTERN.test(trimmedClause) ||
        EMAIL_TRAILING_NEGATION_PATTERN.test(trimmedClause)
      ) {
        continue;
      }
      positiveClauses.push(trimmedClause);
    }
  }

  return positiveClauses.join('. ').trim();
}

function toConciseProjectTitleCase(phrase: string): string {
  const words = phrase
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 7);

  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ACRONYMS[lower]) {
        return ACRONYMS[lower];
      }
      if (lower.includes('-')) {
        return lower
          .split('-')
          .map((part, partIdx) =>
            partIdx === 0
              ? part.charAt(0).toUpperCase() + part.slice(1)
              : part
          )
          .join('-');
      }
      if (index > 0 && index < words.length - 1 && TITLE_LOWERCASE_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function extractFallbackPhraseFromEmail(cleanedBody: string): string | null {
  const positiveText = extractPositiveEmailText(cleanedBody) || cleanedBody;
  const firstCandidateLine =
    positiveText
      .split(/\r?\n|[.!?]+/)
      .map((s) => s.trim())
      .find((s) => s.length > 0 && !EMAIL_BOILERPLATE_LINE.test(s)) ?? '';

  if (!firstCandidateLine) return null;

  const strippedOpener = firstCandidateLine
    .replace(
      /^(?:(?:hi|hello|hey)\s+[^,]+,\s*)?(?:(?:i['’]?m|i am|we['’]?re|we are)\s+(?:looking to|looking for|hoping to|writing to|reaching out to|interested in)\s+|(?:could you|can you|would you|please)\s+(?:help us\s+)?|(?:i|we)\s+(?:would like to|need|want|require|are looking for|are looking to|need help with)\s+)/i,
      ''
    )
    .replace(
      /^(?:someone to\s+|a developer to\s+|a freelancer to\s+)?(?:build|create|develop|design|make|set up|implement|help us with)\s+/i,
      ''
    )
    .replace(/^(?:a|an|the)\s+/i, '')
    .trim();

  const clauseHead = strippedOpener
    .split(/[,;:]|\b(?:for our|for my|by|before|because|as soon as|asap)\b/i)[0]
    ?.trim();

  if (!clauseHead) return null;

  const words = clauseHead
    .replace(/[^\w\s/-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const meaningfulWords = words.filter((w) => {
    const lower = w.toLowerCase();
    return /[a-zA-Z]{2,}/.test(w) && !STOPWORDS.has(lower) && !MEANINGLESS_TITLE_PATTERN.test(lower);
  });

  if (meaningfulWords.length < 2) {
    return null;
  }

  const actionablePattern =
    /\b(?:build|create|develop|design|redesign|revamp|integrate|integration|migrate|migration|automate|automated|automation|implement|launch|audit|optimize|optimization|portal|platform|system|tool|script|plugin|extension|database|workflow|report|template|newsletter|store|shop|app|application|site|website|page|form|dashboard|invoice|booking|payment|analytics|branding|logo|software|api|cms|crm|erp)\b/i;

  if (!actionablePattern.test(clauseHead)) {
    return null;
  }

  let selectedWords = words.slice(0, 7);
  while (
    selectedWords.length > 2 &&
    STOPWORDS.has(selectedWords[selectedWords.length - 1].toLowerCase())
  ) {
    selectedWords = selectedWords.slice(0, -1);
  }

  if (selectedWords.length < 2) return null;
  if (selectedWords.length === 2) {
    selectedWords = [...selectedWords, 'Project'];
  }

  const titled = toConciseProjectTitleCase(selectedWords.join(' '));
  if (!titled || titled.length > AUTO_TITLE_MAX_LENGTH) {
    return formatAutoTitleCandidate(titled, false);
  }
  return titled;
}

/**
 * Deterministically derives a concise (3–7 word), grounded project title from an
 * imported email's body and extracted review items when the email has no meaningful subject.
 */
export function deriveSmartEmailProjectTitle(
  emailBody: string,
  reviewItems: readonly ReviewItem[] = []
): string {
  if (typeof emailBody !== 'string' || !emailBody.trim()) {
    return DEFAULT_EMAIL_PROJECT_TITLE;
  }

  const cleanedBody = stripQuotedReplyAndSignatures(emailBody);
  if (!cleanedBody || !/[a-zA-Z]{2,}/.test(cleanedBody)) {
    return DEFAULT_EMAIL_PROJECT_TITLE;
  }

  const positiveText = extractPositiveEmailText(cleanedBody);
  const analysisText = positiveText || '';

  const activeNonExcludedItems = reviewItems.filter(
    (item) =>
      item.status !== 'removed' &&
      item.label !== 'Missing' &&
      item.category !== 'Exclusion'
  );

  const hasWebsiteItem = activeNonExcludedItems.some(
    (item) => item.category === 'Deliverable' && item.title === 'Website'
  );
  const hasLandingPageItem = activeNonExcludedItems.some(
    (item) => item.category === 'Deliverable' && item.title === 'Landing page'
  );
  const hasWebAppItem = activeNonExcludedItems.some(
    (item) => item.category === 'Deliverable' && item.title === 'Web app'
  );
  const hasBookingItem = activeNonExcludedItems.some(
    (item) => item.category === 'Feature' && item.title === 'Booking'
  );

  const hasEcommerceSignal =
    /\b(?:e-?commerce|online store|online shop|clothing store|clothing shop|clothing brand|apparel store|apparel shop|fashion store|fashion shop|fashion brand|online boutique|storefront|web ?store|shopify|woocommerce|magento|bigcommerce|shopping cart|cart and checkout|checkout flow|product catalog|(?:sell|buy|shop)\s+(?:our\s+|my\s+|[\w-]+\s+){0,3}(?:products?|clothes|clothing|apparel|fashion|goods|items|merchandise)?\s*online)\b/i.test(
      analysisText
    ) ||
    (/\b(?:clothing|apparel|fashion|merchandise|retail|boutique|clothes)\b/i.test(
      analysisText
    ) &&
      /\b(?:store|shop|sell|selling|buy|buying|checkout|cart|catalog|online payments?)\b/i.test(
        analysisText
      ));
  const hasMobileAppSignal =
    /\b(?:mobile app(?:lication)?|ios app|android app|iphone app|ipad app|react native|flutter|cross[- ]platform app)\b/i.test(
      analysisText
    ) ||
    (/\bmobile\b/i.test(analysisText) && /\bapp(?:lication)?\b/i.test(analysisText));
  const hasPortfolioSignal =
    /\b(?:portfolio(?:\s+(?:website|site|page))?|(?:personal|photography|design|creative|freelance)\s+portfolio|work showcase)\b/i.test(
      analysisText
    );
  const hasRedesignSignal =
    /\b(?:redesign|revamp|refresh|rebuild|overhaul|modernize)\b/i.test(analysisText);
  const hasBookingSignal =
    hasBookingItem ||
    /\b(?:booking|appointment|reservation|scheduling)\b/i.test(analysisText);
  const hasClientPortalSignal =
    /\b(?:client|customer|member|patient|student)\s+portal\b/i.test(analysisText);
  const hasBookingPortalSignal = /\bbooking\s+portal\b/i.test(analysisText);
  const hasDashboardSignal =
    /\b(?:dashboard|admin panel|crm|erp|inventory system)\b/i.test(analysisText);
  const hasWebAppSignal =
    hasWebAppItem ||
    /\b(?:saas|web ?app(?:lication)?|custom web software)\b/i.test(analysisText);
  const hasLandingPageSignal =
    hasLandingPageItem ||
    /\b(?:landing page|sales page|waitlist page|promotional page|product launch page)\b/i.test(
      analysisText
    );
  const hasBlogSignal =
    /\b(?:blog(?:ging)?\s+(?:website|site|platform)|editorial\s+(?:website|site)|news portal|magazine\s+(?:website|site))\b/i.test(
      analysisText
    );
  const hasWebsiteSignal =
    hasWebsiteItem ||
    /\b(?:web ?site|web ?design|web development|company site|business site|marketing site|brochure site|corporate site)\b/i.test(
      analysisText
    ) ||
    (/\b\d+[\s-]+pages?\b/i.test(analysisText) &&
      /\b(?:contact form|gallery|about|home|services)\b/i.test(analysisText));

  if (hasMobileAppSignal && hasEcommerceSignal) {
    return 'E-commerce Mobile App Development';
  }

  if (hasEcommerceSignal) {
    return 'E-commerce Website Development';
  }

  if (hasMobileAppSignal) {
    if (hasRedesignSignal) return 'Mobile Application Redesign';
    if (hasBookingSignal) return 'Mobile Booking App Development';
    return 'Mobile Application Development';
  }

  if (hasPortfolioSignal) {
    return hasRedesignSignal
      ? 'Portfolio Website Redesign'
      : 'Personal Portfolio Website';
  }

  if (hasBookingPortalSignal) {
    return 'Online Booking Web Portal';
  }

  if (hasClientPortalSignal) {
    return 'Client Portal Web Application';
  }

  if (hasDashboardSignal) {
    return 'Custom Dashboard Web Application';
  }

  if (hasWebAppSignal) {
    return 'Custom Web Application Development';
  }

  if (hasLandingPageSignal) {
    if (/\bproduct launch\b/i.test(analysisText)) {
      return 'Product Launch Landing Page';
    }
    return hasRedesignSignal
      ? 'Landing Page Redesign'
      : 'Marketing Landing Page Development';
  }

  if (hasWebsiteSignal && hasBookingSignal) {
    return 'Online Booking Website Development';
  }

  if (hasWebsiteSignal && hasBlogSignal) {
    return 'Editorial Blog Website Development';
  }

  if (hasWebsiteSignal && hasRedesignSignal) {
    return 'Business Website Redesign';
  }

  if (hasWebsiteSignal) {
    return 'Responsive Business Website';
  }

  if (
    /\b(?:ui\/ux|ux design|ui design|figma|wireframes?|prototypes?|design system)\b/i.test(
      analysisText
    )
  ) {
    return 'UI/UX Interface Design';
  }

  if (/\b(?:brand identity|logo design|branding package|visual identity)\b/i.test(analysisText)) {
    return 'Brand Identity & Logo Design';
  }

  if (
    /\b(?:api integration|webhook|payment integration|crm integration|rest api|graphql|backend integration)\b/i.test(
      analysisText
    )
  ) {
    return 'Backend API Integration Project';
  }

  if (
    /\b(?:bug fix|performance optimization|speed optimization|website maintenance|site maintenance|security audit)\b/i.test(
      analysisText
    )
  ) {
    return 'Website Maintenance & Optimization';
  }

  if (/\b(?:seo audit|seo optimization|search engine optimization)\b/i.test(analysisText)) {
    return 'SEO Optimization Project';
  }

  const fallbackPhrase = extractFallbackPhraseFromEmail(cleanedBody);
  if (fallbackPhrase && isMeaningfulEmailSubject(fallbackPhrase)) {
    return fallbackPhrase;
  }

  return DEFAULT_EMAIL_PROJECT_TITLE;
}

export function deriveProjectTitle(
  text: string,
  reviewItems: ReviewItem[],
  subject?: string,
  options?: { source?: RequestSource }
): string {
  const isEmailSource = options?.source === 'gmail' || subject !== undefined;

  if (subject !== undefined) {
    const normalizedSubject = normalizeEmailSubjectForTitle(subject);
    if (normalizedSubject && !isPlaceholderProjectTitle(normalizedSubject)) {
      return normalizedSubject;
    }
  }

  if (isEmailSource) {
    const emailTitle = deriveSmartEmailProjectTitle(text, reviewItems);
    return isPlaceholderProjectTitle(emailTitle)
      ? DEFAULT_EMAIL_PROJECT_TITLE
      : emailTitle;
  }

  // Manual request naming behavior (preserved untouched)
  // 1. Check multi-word deliverable quote first if rich (e.g. "Build a modern website")
  const deliverable = reviewItems.find(
    (item) => item.category === 'Deliverable' && item.status !== 'removed'
  );
  if (deliverable?.evidence?.quote) {
    const cleanQuote = normalizeProjectTitleWhitespace(deliverable.evidence.quote);
    if (cleanQuote.split(/\s+/).length >= 2) {
      const formattedDeliverable = formatAutoTitleCandidate(cleanQuote, false);
      if (formattedDeliverable) {
        return formattedDeliverable;
      }
    }
  }

  // 2. Otherwise inspect the first meaningful line/sentence of the original request
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;
    // If a line starts with a greeting prefix and nothing meaningful remains, skip to next line
    const firstSentence = trimmedLine.split(/(?<=[.!?])\s+/)[0] ?? trimmedLine;
    const formattedLine =
      formatAutoTitleCandidate(firstSentence, true) ??
      formatAutoTitleCandidate(trimmedLine, true);
    if (formattedLine) {
      return formattedLine;
    }
  }

  // 3. Fall back to single-word deliverable quote (e.g. "Website") or extracted item title
  if (deliverable?.evidence?.quote) {
    const fallbackQuote = formatAutoTitleCandidate(deliverable.evidence.quote, false);
    if (fallbackQuote) {
      return fallbackQuote;
    }
  }

  const fallbackItem = reviewItems.find(
    (item) => item.status !== 'removed' && item.label !== 'Missing'
  );
  if (fallbackItem) {
    const fallbackTitle = formatAutoTitleCandidate(
      fallbackItem.evidence?.quote || fallbackItem.title,
      false
    );
    if (fallbackTitle) {
      return fallbackTitle;
    }
  }

  return DEFAULT_PROJECT_TITLE;
}

export function deriveDuplicateProjectTitle(
  sourceTitle: string,
  existingTitles: readonly string[] = []
): string {
  const normalizedBase =
    normalizeProjectTitleWhitespace(sourceTitle) || DEFAULT_PROJECT_TITLE;
  const taken = new Set(
    existingTitles.map((t) => normalizeProjectTitleWhitespace(t).toLowerCase())
  );

  // Strip an existing trailing "(Copy)" or "(Copy N)" when forming clean sequential names
  const cleanBase =
    normalizedBase.replace(/\s+\(Copy(?:\s+\d+)?\)$/i, '').trim() ||
    DEFAULT_PROJECT_TITLE;

  const formatWithSuffix = (suffix: string): string => {
    const maxBaseLength = Math.max(1, MAX_PROJECT_TITLE_LENGTH - suffix.length);
    const trimmedBase =
      cleanBase.length > maxBaseLength
        ? cleanBase.slice(0, maxBaseLength).trimEnd()
        : cleanBase;
    return `${trimmedBase}${suffix}`;
  };

  const firstCandidate = formatWithSuffix(' (Copy)');
  if (!taken.has(firstCandidate.toLowerCase())) {
    return firstCandidate;
  }

  let copyNumber = 2;
  while (copyNumber < 1000) {
    const candidate = formatWithSuffix(` (Copy ${copyNumber})`);
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
    copyNumber += 1;
  }

  return formatWithSuffix(` (Copy ${Date.now().toString().slice(-4)})`);
}

function cloneDiffEntryForDuplicate(
  entry: VersionDiffEntry,
  entryIndex: number,
  newProjectId: string,
  mapItemId: (oldId: string) => string
): VersionDiffEntry {
  const cloneItemWithMappedId = (item?: ReviewItem): ReviewItem | undefined => {
    if (!item) return undefined;
    const cloned = cloneReviewItem(item);
    cloned.id = mapItemId(item.id);
    if (item.parentId) cloned.parentId = mapItemId(item.parentId);
    if (item.childIds) cloned.childIds = item.childIds.map(mapItemId);
    if (item.subsumedById) cloned.subsumedById = mapItemId(item.subsumedById);
    if (item.subsumesIds) cloned.subsumesIds = item.subsumesIds.map(mapItemId);
    if (item.conflictWithIds) cloned.conflictWithIds = item.conflictWithIds.map(mapItemId);
    return cloned;
  };

  return {
    ...entry,
    id: `diff-${newProjectId.slice(0, 8)}-${entryIndex + 1}`,
    baseItem: cloneItemWithMappedId(entry.baseItem),
    targetItem: cloneItemWithMappedId(entry.targetItem),
    ...(entry.metadataChanges ? { metadataChanges: [...entry.metadataChanges] } : {}),
  };
}

function clonePendingProposalForDuplicate(
  proposal: PendingReplyProposal | null | undefined,
  newProjectId: string,
  mapItemId: (oldId: string) => string
): PendingReplyProposal | null {
  if (!proposal) return null;

  const clonedEntries = proposal.diff.entries.map((entry, idx) =>
    cloneDiffEntryForDuplicate(entry, idx, newProjectId, mapItemId)
  );
  const entryByOldId = new Map<string, VersionDiffEntry>();
  proposal.diff.entries.forEach((orig, idx) => {
    entryByOldId.set(orig.id, clonedEntries[idx]);
  });

  const pickEntries = (list?: VersionDiffEntry[]) =>
    (list ?? []).map(
      (orig, idx) =>
        entryByOldId.get(orig.id) ??
        cloneDiffEntryForDuplicate(orig, idx, newProjectId, mapItemId)
    );

  const clonedDiff: VersionDiffResult = {
    baseVersionNumber: proposal.diff.baseVersionNumber,
    targetVersionNumber: proposal.diff.targetVersionNumber,
    entries: clonedEntries,
    added: pickEntries(proposal.diff.added),
    removed: pickEntries(proposal.diff.removed),
    changed: pickEntries(proposal.diff.changed),
    unchanged: pickEntries(proposal.diff.unchanged),
    notRepeated: pickEntries(proposal.diff.notRepeated),
    conflicts: pickEntries(proposal.diff.conflicts),
    newlyConfirmed: pickEntries(proposal.diff.newlyConfirmed),
    newlyUnclear: pickEntries(proposal.diff.newlyUnclear),
    newlyExcluded: pickEntries(proposal.diff.newlyExcluded),
    domainChanges: pickEntries(proposal.diff.domainChanges),
    relationshipChanges: pickEntries(proposal.diff.relationshipChanges),
    subsumptionChanges: pickEntries(proposal.diff.subsumptionChanges),
    contradictionChanges: pickEntries(proposal.diff.contradictionChanges),
    budgetChanges: pickEntries(proposal.diff.budgetChanges),
    timelineChanges: pickEntries(proposal.diff.timelineChanges),
    resolvedGaps: [...proposal.diff.resolvedGaps],
    remainingGaps: [...proposal.diff.remainingGaps],
    counts: { ...proposal.diff.counts },
  };

  const clonedChanges: ProposedReplyChange[] = proposal.changes.map((change, idx) => ({
    ...change,
    id: `chg-${newProjectId.slice(0, 8)}-${idx + 1}`,
    entry:
      entryByOldId.get(change.entry.id) ??
      cloneDiffEntryForDuplicate(change.entry, idx, newProjectId, mapItemId),
  }));

  return {
    id: `prop-${newProjectId}`,
    createdAt: proposal.createdAt,
    targetVersionId: `ver-${proposal.targetVersionNumber}-${newProjectId}`,
    targetVersionNumber: proposal.targetVersionNumber,
    replyText: proposal.replyText,
    diff: clonedDiff,
    changes: clonedChanges,
  };
}

/**
 * Produces a genuinely independent ScopeProject copy with fresh UUID/item/version IDs
 * and zero shared mutable references with the source project.
 */
export function cloneScopeProjectForDuplicate(
  source: ScopeProject,
  options: {
    newId: string;
    existingTitles?: readonly string[];
    now?: string;
  }
): ScopeProject {
  const newId = options.newId;
  const now = options.now ?? new Date().toISOString();
  const shortPrefix = newId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'copy';
  const itemIdMap = new Map<string, string>();
  let nextSeq = 1;

  const mapItemId = (oldId: string): string => {
    const existing = itemIdMap.get(oldId);
    if (existing) return existing;
    const freshId = `item-${shortPrefix}-${nextSeq}`;
    nextSeq += 1;
    itemIdMap.set(oldId, freshId);
    return freshId;
  };

  const cloneMappedItems = (items: readonly ReviewItem[]): ReviewItem[] =>
    normalizeReviewItemRelationships(
      items.map((item) => {
        const cloned = cloneReviewItem(item);
        cloned.id = mapItemId(item.id);
        if (item.parentId) cloned.parentId = mapItemId(item.parentId);
        if (item.childIds) cloned.childIds = item.childIds.map(mapItemId);
        if (item.subsumedById) cloned.subsumedById = mapItemId(item.subsumedById);
        if (item.subsumesIds) cloned.subsumesIds = item.subsumesIds.map(mapItemId);
        if (item.conflictWithIds) cloned.conflictWithIds = item.conflictWithIds.map(mapItemId);
        return cloned;
      })
    );

  const cloneMappedVagueResolutions = (
    resolutions?: Readonly<Record<string, VagueTermResolution>>
  ): Record<string, VagueTermResolution> => {
    const out: Record<string, VagueTermResolution> = {};
    if (!resolutions) return out;
    for (const [key, res] of Object.entries(resolutions)) {
      const mappedKey = mapItemId(key);
      out[mappedKey] = {
        ...res,
        itemId: mapItemId(res.itemId || key),
      };
    }
    return out;
  };

  const clonedReviewItems = cloneMappedItems(source.reviewItems);

  const clonedCheckedDeliverables: Record<string, boolean> = {};
  for (const [key, checked] of Object.entries(source.checkedDeliverables)) {
    clonedCheckedDeliverables[mapItemId(key)] = Boolean(checked);
  }

  const clonedCustomQuestions: Record<string, string> = {};
  for (const [key, question] of Object.entries(source.customQuestions)) {
    clonedCustomQuestions[mapItemId(key)] = question;
  }

  const clonedVagueResolutions = cloneMappedVagueResolutions(source.vagueResolutions);

  const clonedVersions: ProjectVersion[] | undefined = source.versions
    ? source.versions.map((version) =>
        createImmutableVersion({
          id: `ver-${version.versionNumber}-${newId}`,
          versionNumber: version.versionNumber,
          createdAt: version.createdAt,
          sourceText: version.sourceText,
          origin: version.origin,
          description: version.description,
          items: cloneMappedItems(version.items),
          vagueResolutions: cloneMappedVagueResolutions(version.vagueResolutions),
        })
      )
    : undefined;

  const clonedProposal = clonePendingProposalForDuplicate(
    source.pendingReplyProposal,
    newId,
    mapItemId
  );

  return {
    id: newId,
    title: deriveDuplicateProjectTitle(source.title, options.existingTitles),
    source: source.source,
    sourceMeta: source.sourceMeta ? { ...source.sourceMeta } : undefined,
    rawInput: source.rawInput,
    analysedText: source.analysedText,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    reviewItems: clonedReviewItems,
    checkedDeliverables: clonedCheckedDeliverables,
    customQuestions: clonedCustomQuestions,
    manualBriefText: source.manualBriefText,
    vagueResolutions: clonedVagueResolutions,
    versions: clonedVersions,
    pendingReplyProposal: clonedProposal,
  };
}

export interface DeleteConfirmationState {
  target: ScopeProject | null;
  isDeleting: boolean;
  error: string | null;
}

export const INITIAL_DELETE_CONFIRMATION_STATE: DeleteConfirmationState = {
  target: null,
  isDeleting: false,
  error: null,
};

export function requestDeleteConfirmation(
  project: ScopeProject
): DeleteConfirmationState {
  return {
    target: project,
    isDeleting: false,
    error: null,
  };
}

export function cancelDeleteConfirmation(
  state: DeleteConfirmationState
): DeleteConfirmationState {
  if (state.isDeleting) return state;
  return INITIAL_DELETE_CONFIRMATION_STATE;
}

export function prepareDeleteConfirmation(state: DeleteConfirmationState): {
  preFlightState: DeleteConfirmationState;
  loadingState: DeleteConfirmationState;
} | null {
  if (!state.target || state.isDeleting) {
    return null;
  }
  return {
    preFlightState: {
      target: state.target,
      isDeleting: false,
      error: null,
    },
    loadingState: {
      target: state.target,
      isDeleting: true,
      error: null,
    },
  };
}

export async function confirmDeleteExecution(
  state: DeleteConfirmationState,
  executeDelete: (projectId: string) => Promise<{ ok: boolean; error?: string } | void>
): Promise<{ nextState: DeleteConfirmationState; deletedProjectId: string | null }> {
  if (!state.target || state.isDeleting) {
    return { nextState: state, deletedProjectId: null };
  }

  const targetId = state.target.id;
  try {
    const res = await executeDelete(targetId);
    if (res && typeof res === 'object' && !res.ok) {
      return {
        nextState: {
          target: state.target,
          isDeleting: false,
          error: res.error ?? 'Unable to delete project.',
        },
        deletedProjectId: null,
      };
    }

    return {
      nextState: INITIAL_DELETE_CONFIRMATION_STATE,
      deletedProjectId: targetId,
    };
  } catch (err) {
    return {
      nextState: {
        target: state.target,
        isDeleting: false,
        error: err instanceof Error ? err.message : 'Unable to delete project.',
      },
      deletedProjectId: null,
    };
  }
}
