import type { Item } from './types';

function stripExcludedPrefix(title: string): string {
  return title.replace(/^excluded:\s*/i, '').trim();
}

function normTitle(title: string): string {
  return stripExcludedPrefix(title).toLowerCase().replace(/\s+/g, ' ').trim();
}

function isPositiveEligible(item: Item): boolean {
  if (item.label === 'Missing') return false;
  if (item.category === 'Exclusion') return false;
  if (item.modality === 'excluded' || item.modality === 'unclear_negated') return false;
  if (item.modality === 'contradiction' || (item.conflictWithIds?.length ?? 0) > 0) return false;
  return item.category === 'Deliverable' || item.category === 'Pages' || item.category === 'Feature';
}

function hasExplicitStandaloneGuard(item: Item): boolean {
  const s = `${item.evidence?.sentence ?? ''} ${item.evidence?.quote ?? ''}`.toLowerCase();
  return /\b(?:unrelated|separate\s+project|independent\s+(?:system|app|tool)|completely\s+different)\b/i.test(
    s
  );
}

// ---------------- 1. PARENT-CHILD REQUIREMENT LINKING ----------------

interface ParentChildPattern {
  parentMatch: (item: Item) => boolean;
  childMatch: (item: Item) => boolean;
  /** Higher affinity wins when multiple candidate parents exist (tie-broken by same-sentence proximity). */
  affinity: number;
}

const PARENT_CHILD_PATTERNS: ParentChildPattern[] = [
  // User authentication -> Login, Customer registration, Password reset, Two-factor / SSO
  {
    parentMatch: (p) => {
      const t = normTitle(p.title);
      return (
        t === 'authentication' ||
        t === 'user authentication' ||
        t === 'account authentication'
      );
    },
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'login' ||
        t === 'customer registration' ||
        t === 'registration' ||
        t === 'password reset' ||
        t === 'reset password' ||
        t === 'forgot password' ||
        t === 'email verification' ||
        t === 'two-factor authentication' ||
        t === 'multi-factor authentication'
      );
    },
    affinity: 10,
  },
  // E-commerce store / website -> Product catalog, Product pages, Product details, Shopping cart, Checkout, Payment gateway, Online payments, Order management, Order confirmation emails, Inventory, Shipping, Customer registration
  {
    parentMatch: (p) => {
      const t = normTitle(p.title);
      if (t === 'online store') return true;
      if (p.category === 'Deliverable' && (t === 'website' || t === 'web app')) {
        const text = `${p.evidence?.quote ?? ''} ${p.evidence?.sentence ?? ''}`.toLowerCase();
        return p.domain === 'ecommerce' || /\b(?:e-?commerce|online\s+store|online\s+shop|storefront)\b/.test(text);
      }
      return false;
    },
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'product catalog' ||
        t === 'product pages' ||
        t === 'product details' ||
        t === 'shopping cart' ||
        t === 'checkout' ||
        t === 'payment gateway' ||
        t === 'online payments' ||
        t === 'order management' ||
        t === 'order confirmation emails' ||
        t === 'inventory management' ||
        t === 'shipping' ||
        t === 'customer registration' ||
        (t === 'homepage' && c.domain === 'ecommerce')
      );
    },
    affinity: 7,
  },
  // Admin dashboard -> User management, Analytics, Charts, Permissions, Reports, Product management, Audit logs, Order management
  {
    parentMatch: (p) => normTitle(p.title) === 'admin dashboard',
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'user management' ||
        t === 'analytics' ||
        t === 'charts & visualizations' ||
        t === 'permissions' ||
        t === 'reports' ||
        t === 'product management' ||
        t === 'audit logs' ||
        t === 'order management'
      );
    },
    affinity: 9,
  },
  // Booking system / Booking -> Availability, Calendar, Reservations, Scheduling, Cancellations, Reminders
  {
    parentMatch: (p) => {
      const t = normTitle(p.title);
      return t === 'booking system' || t === 'booking';
    },
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'availability' ||
        t === 'calendar' ||
        t === 'reservations' ||
        t === 'scheduling' ||
        t === 'cancellations' ||
        t === 'reminders'
      );
    },
    affinity: 9,
  },
  // CRM / ERP system -> Lead management, Customer management, Sales pipeline, Employee management, Finance & invoicing, Operations management, Inventory management
  {
    parentMatch: (p) => normTitle(p.title) === 'crm / erp system',
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'lead management' ||
        t === 'customer management' ||
        t === 'sales pipeline' ||
        t === 'employee management' ||
        t === 'finance & invoicing' ||
        t === 'operations management' ||
        t === 'inventory management'
      );
    },
    affinity: 8,
  },
  // SaaS application -> Subscription plans, Billing, Multi-tenancy, User onboarding, User workspace, Authentication
  {
    parentMatch: (p) => normTitle(p.title) === 'saas application',
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'subscription plans' ||
        t === 'billing' ||
        t === 'multi-tenancy' ||
        t === 'user onboarding' ||
        t === 'user workspace' ||
        t === 'authentication'
      );
    },
    affinity: 8,
  },
  // API / Backend system -> API endpoints, Webhooks, Integrations, Database, Authentication
  {
    parentMatch: (p) => normTitle(p.title) === 'api / backend system',
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'api endpoints' ||
        t === 'webhooks' ||
        t === 'integrations' ||
        t === 'database' ||
        t === 'authentication'
      );
    },
    affinity: 8,
  },
  // Mobile app -> Android support, iOS support, Push notifications, Device features
  {
    parentMatch: (p) => normTitle(p.title) === 'mobile app',
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'android support' ||
        t === 'ios support' ||
        t === 'push notifications' ||
        t === 'device features'
      );
    },
    affinity: 9,
  },
  // Portfolio website -> Project showcase, Case studies, Gallery, Skills section, Resume / CV, Testimonials
  {
    parentMatch: (p) => {
      const t = normTitle(p.title);
      if (t === 'portfolio website') return true;
      if (t === 'website') {
        const text = `${p.evidence?.quote ?? ''} ${p.evidence?.sentence ?? ''}`.toLowerCase();
        return /\bportfolio\b/.test(text);
      }
      return false;
    },
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'project showcase' ||
        t === 'case studies' ||
        t === 'gallery' ||
        t === 'skills section' ||
        t === 'resume / cv' ||
        (t === 'testimonials' && c.domain === 'portfolio')
      );
    },
    affinity: 8,
  },
  // AI application -> LLM integration, AI chatbot, AI-generated content, Document understanding, Semantic search, AI recommendations
  {
    parentMatch: (p) => normTitle(p.title) === 'ai application',
    childMatch: (c) => {
      const t = normTitle(c.title);
      return (
        t === 'llm integration' ||
        t === 'ai chatbot' ||
        t === 'ai-generated content' ||
        t === 'document understanding' ||
        t === 'semantic search' ||
        t === 'ai recommendations'
      );
    },
    affinity: 8,
  },
];

const PARENT_INTRO_WITH_RE = /\b(?:with|including|featuring|that\s+(?:supports?|includes?|has|have)|to)\b/i;
const CONTRAST_BOUNDARY_RE = /[;]|\b(?:but|however|although|whereas|instead|rather)\b/i;

function hasIncompatibleParentChildContext(parent: Item, child: Item): boolean {
  return hasIncompatibleContext(parent, child, 'parent_child');
}

function linkExplicitSameSentenceDeliverableParent(
  child: Item,
  items: Item[],
  wouldCreateCycle: (parentId: string, childId: string) => boolean
): Item | null {
  if (child.category !== 'Feature' && child.category !== 'Pages') return null;
  const childSentence = child.evidence?.sentence;
  if (!childSentence) return null;

  // Only link unknown-domain or unparented features to an explicit Deliverable in the same sentence
  // when that sentence introduces sub-capabilities using "with / including / featuring / to".
  const sameSentenceDeliverables = items.filter((p) => {
    if (
      p.id === child.id ||
      p.category !== 'Deliverable' ||
      !isPositiveEligible(p) ||
      hasExplicitStandaloneGuard(p) ||
      p.evidence?.sentence !== childSentence ||
      (p.evidence?.start ?? Number.MAX_SAFE_INTEGER) >= (child.evidence?.start ?? 0) ||
      hasIncompatibleParentChildContext(p, child) ||
      wouldCreateCycle(p.id, child.id)
    ) {
      return false;
    }
    const pIdx = childSentence.toLowerCase().indexOf((p.evidence?.quote ?? '').toLowerCase());
    const cIdx =
      pIdx >= 0
        ? childSentence
            .toLowerCase()
            .indexOf((child.evidence?.quote ?? '').toLowerCase(), pIdx + (p.evidence?.quote.length ?? 0))
        : -1;
    const betweenParentAndChild =
      pIdx >= 0 && cIdx > pIdx
        ? childSentence.slice(pIdx + (p.evidence?.quote.length ?? 0), cIdx)
        : childSentence;
    if (CONTRAST_BOUNDARY_RE.test(betweenParentAndChild)) {
      return false;
    }
    return PARENT_INTRO_WITH_RE.test(betweenParentAndChild);
  });

  if (sameSentenceDeliverables.length === 0) return null;
  // Nearest preceding Deliverable in the exact same sentence (not generic Website unless no specialized Deliverable exists)
  const specialized = sameSentenceDeliverables.filter((d) => normTitle(d.title) !== 'website');
  const pool = specialized.length > 0 ? specialized : sameSentenceDeliverables;
  return pool[pool.length - 1];
}

// ---------------- 2. REQUIREMENT SUBSUMPTION ----------------

const ACTOR_TOKENS = [
  'customer',
  'user',
  'client',
  'admin',
  'administrator',
  'staff',
  'employee',
  'vendor',
  'seller',
  'buyer',
  'doctor',
  'patient',
  'student',
  'teacher',
  'instructor',
  'manager',
  'driver',
  'guest',
];

const PLATFORM_TOKENS = ['ios', 'android', 'web', 'mobile', 'desktop', 'tablet'];

const CHANNEL_TOKENS = ['email', 'sms', 'push', 'in-app', 'whatsapp', 'slack'];

const ENTITY_TOKENS = [
  'product',
  'order',
  'user',
  'customer',
  'invoice',
  'payment',
  'document',
  'course',
  'patient',
  'ticket',
  'property',
  'blog',
  'video',
  'report',
];

function extractTokens(text: string, vocab: ReadonlyArray<string>): Set<string> {
  const found = new Set<string>();
  const lower = text.toLowerCase();
  for (const token of vocab) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}s?\\b`, 'i');
    if (re.test(lower)) {
      found.add(token);
    }
  }
  return found;
}

function setsConflict(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  for (const item of a) {
    if (!b.has(item)) return true;
  }
  for (const item of b) {
    if (!a.has(item)) return true;
  }
  return false;
}

function extractScopePhase(text: string): string | null {
  const m = /\b(phase\s*(?:1|2|3|one|two|three)|mvp|v1|v2|v3)\b/i.exec(text);
  return m ? m[1].toLowerCase().replace(/\s+/g, '') : null;
}

const ENTITY_COMPOUND_ACTOR_PHRASES_RE =
  /\b(?:(?:user|customer|client|employee|staff|member|patient|student|vendor|seller|buyer)\s+(?:management|registration|onboarding|workspace|authentication|records?|profiles?|database|interactions?|directory|accounts?|relationship\s+management))\b/gi;

function stripActorObjectCompounds(text: string): string {
  return text.replace(ENTITY_COMPOUND_ACTOR_PHRASES_RE, ' ');
}

function platformsConflict(a: Set<string>, b: Set<string>, mode: 'parent_child' | 'subsumption'): boolean {
  if (a.size === 0 || b.size === 0) return false;
  if (mode === 'subsumption') {
    return setsConflict(a, b);
  }
  const webDesktopA = a.has('web') || a.has('desktop');
  const webDesktopB = b.has('web') || b.has('desktop');
  const mobileFamilyA = a.has('mobile') || a.has('ios') || a.has('android');
  const mobileFamilyB = b.has('mobile') || b.has('ios') || b.has('android');
  if ((webDesktopA && mobileFamilyB) || (webDesktopB && mobileFamilyA)) {
    return true;
  }
  // Parent "ios"-only should not adopt "android"-only child (and vice versa) unless parent also has "mobile" or both
  if (
    a.has('ios') &&
    !a.has('android') &&
    !a.has('mobile') &&
    b.has('android') &&
    !b.has('ios')
  ) {
    return true;
  }
  if (
    a.has('android') &&
    !a.has('ios') &&
    !a.has('mobile') &&
    b.has('ios') &&
    !b.has('android')
  ) {
    return true;
  }
  return false;
}

function findQuoteIndexInSentence(
  sentenceLower: string,
  quoteLower: string,
  otherQuoteLower: string,
  offsetDiff: number
): number {
  if (!quoteLower) return -1;
  const matches: number[] = [];
  let pos = 0;
  while (pos <= sentenceLower.length) {
    const idx = sentenceLower.indexOf(quoteLower, pos);
    if (idx < 0) break;
    matches.push(idx);
    pos = idx + 1;
  }
  if (matches.length <= 1) return matches[0] ?? -1;

  // Disambiguate repeated quotes using the relative UTF-16 distance to the other item
  if (otherQuoteLower) {
    for (const idx of matches) {
      const expectedOtherIdx = idx + offsetDiff;
      if (
        expectedOtherIdx >= 0 &&
        sentenceLower.slice(expectedOtherIdx, expectedOtherIdx + otherQuoteLower.length) === otherQuoteLower
      ) {
        return idx;
      }
    }
  }
  return matches[0];
}

function getLocalClauseSlice(sentence: string, item: Item, otherItem: Item): string {
  const sentenceLower = sentence.toLowerCase();
  const quoteLower = (item.evidence?.quote ?? '').toLowerCase();
  const otherQuoteLower = (otherItem.evidence?.quote ?? '').toLowerCase();
  const offsetDiff = (otherItem.evidence?.start ?? 0) - (item.evidence?.start ?? 0);
  const idx = findQuoteIndexInSentence(sentenceLower, quoteLower, otherQuoteLower, offsetDiff);
  if (idx < 0) {
    return `${item.title} ${item.evidence?.quote ?? ''}`;
  }
  const endIdx = idx + quoteLower.length;

  // Find nearest clause boundary before idx and after endIdx within the same sentence
  const boundaryRe = /[,;]|\b(?:and|or|but|however|although|whereas|while)\b/gi;
  let segStart = 0;
  let segEnd = sentence.length;
  for (const m of sentence.matchAll(boundaryRe)) {
    const mStart = m.index ?? 0;
    const mEnd = mStart + m[0].length;
    if (mEnd <= idx) {
      segStart = mEnd;
    } else if (mStart >= endIdx) {
      segEnd = mStart;
      break;
    }
  }
  return `${item.title} ${sentence.slice(segStart, segEnd)}`;
}

function hasIncompatibleContext(
  a: Item,
  b: Item,
  mode: 'parent_child' | 'subsumption' = 'subsumption'
): boolean {
  const sameSentence =
    Boolean(a.evidence?.sentence) && a.evidence?.sentence === b.evidence?.sentence;
  const textA = sameSentence
    ? getLocalClauseSlice(a.evidence!.sentence, a, b)
    : `${a.title} ${a.evidence?.quote ?? ''} ${a.evidence?.sentence ?? ''}`;
  const textB = sameSentence
    ? getLocalClauseSlice(b.evidence!.sentence, b, a)
    : `${b.title} ${b.evidence?.quote ?? ''} ${b.evidence?.sentence ?? ''}`;

  const actorTextA = mode === 'parent_child' ? stripActorObjectCompounds(textA) : textA;
  const actorTextB = mode === 'parent_child' ? stripActorObjectCompounds(textB) : textB;
  if (setsConflict(extractTokens(actorTextA, ACTOR_TOKENS), extractTokens(actorTextB, ACTOR_TOKENS))) {
    return true;
  }
  if (platformsConflict(extractTokens(textA, PLATFORM_TOKENS), extractTokens(textB, PLATFORM_TOKENS), mode)) {
    return true;
  }
  if (setsConflict(extractTokens(textA, CHANNEL_TOKENS), extractTokens(textB, CHANNEL_TOKENS))) {
    return true;
  }

  const phaseA = extractScopePhase(textA);
  const phaseB = extractScopePhase(textB);
  if (phaseA && phaseB && phaseA !== phaseB) {
    return true;
  }

  return false;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordPhrase(haystack: string, needle: string): boolean {
  if (!needle) return false;
  return new RegExp(`\\b${escapeRegExp(needle)}\\b`, 'i').test(haystack);
}

const SAME_TITLE_UMBRELLA_QUOTES = new Set([
  'cms',
  'payment gateway',
  'authentication',
  'orders',
  'order',
  'analytics',
  'reports',
  'report',
  'billing',
  'calendar',
  'availability',
  'scheduling',
  'reminders',
  'reminder',
  'shipping',
  'workspace',
  'workspaces',
  'database',
  'integrations',
  'integration',
  'search',
  'dashboard',
  'lead management',
  'product details',
  'llm',
  'llms',
  'large language models',
]);

function isSameConceptSubsumptionCandidate(specific: Item, generic: Item): { eligible: boolean; rank: number } {
  const sTitle = normTitle(specific.title);
  const gTitle = normTitle(generic.title);
  const sQuote = (specific.evidence?.quote ?? '').toLowerCase();
  const gQuote = (generic.evidence?.quote ?? '').toLowerCase();
  const sSentence = (specific.evidence?.sentence ?? '').toLowerCase();
  const gSentence = (generic.evidence?.sentence ?? '').toLowerCase();

  // Check entity tokens when comparing search / dashboard / management variants
  const sEntities = extractTokens(`${sTitle} ${sQuote}`, ENTITY_TOKENS);
  const gEntities = extractTokens(`${gTitle} ${gQuote}`, ENTITY_TOKENS);
  if (setsConflict(sEntities, gEntities)) {
    return { eligible: false, rank: 0 };
  }

  // Case A: Exact same normalized title where specific carries a genuinely richer specialization of generic
  if (sTitle === gTitle) {
    // Same-sentence items sharing the exact same expanded start offset (e.g. inheritedHedgeStart/inheritedNegationStart lists)
    // are sibling occurrences, not one specializing the other.
    if (
      specific.evidence?.sentence &&
      generic.evidence?.sentence &&
      specific.evidence.sentence === generic.evidence.sentence &&
      specific.evidence.start === generic.evidence.start
    ) {
      return { eligible: false, rank: 0 };
    }
    if (sQuote.length > gQuote.length + 2) {
      const gStem = gQuote.endsWith('s') && gQuote.length > 4 ? gQuote.slice(0, -1) : gQuote;
      const sharesConceptPhrase =
        hasWordPhrase(sQuote, gQuote) ||
        (gStem !== gQuote && hasWordPhrase(sQuote, gStem)) ||
        SAME_TITLE_UMBRELLA_QUOTES.has(gQuote);
      if (sharesConceptPhrase) {
        return { eligible: true, rank: 5 };
      }
      return { eligible: false, rank: 0 };
    }
    if (
      sQuote === gQuote &&
      sSentence.length > gSentence.length + 10 &&
      sSentence.includes(gQuote)
    ) {
      return { eligible: true, rank: 2 };
    }
    return { eligible: false, rank: 0 };
  }

  // Case B: Specific qualified search subsumes generic Search / Product search
  if (
    (gTitle === 'search' || gTitle === 'product search') &&
    (sTitle === 'semantic search' ||
      (sTitle.endsWith('search') || /\bsearch\b/.test(sTitle)) &&
        sTitle.length > gTitle.length &&
        !sTitle.includes('research'))
  ) {
    if (gTitle === 'product search' && !sTitle.includes('product')) {
      return { eligible: false, rank: 0 };
    }
    return { eligible: true, rank: 6 };
  }

  // Case C: Specific specialized dashboard (Admin dashboard, Analytics dashboard) subsumes generic Dashboard
  if (
    gTitle === 'dashboard' &&
    (sTitle === 'admin dashboard' || sTitle.endsWith('dashboard'))
  ) {
    return { eligible: true, rank: 6 };
  }

  // Case D: Qualified authentication phrase ("User authentication with login and password reset") subsumes bare generic Authentication
  if (
    gTitle === 'authentication' &&
    (sTitle === 'user authentication' ||
      (sTitle.includes('authentication') &&
        !sTitle.includes('two-factor') &&
        !sTitle.includes('multi-factor') &&
        sTitle.length > gTitle.length))
  ) {
    return { eligible: true, rank: 6 };
  }

  // Case E: Specific enriched sentence describing authentication ("User authentication with login and password reset")
  // vs separately extracted generic "Authentication" ("authentication" in a short plain sentence)
  if (
    sTitle === 'authentication' &&
    gTitle === 'authentication' &&
    sSentence.length > gSentence.length
  ) {
    return { eligible: true, rank: 3 };
  }

  // Case F: Overlapping span inside the same clause where one match strictly encloses a generic rule match of the same concept
  const sEv = specific.evidence;
  const gEv = generic.evidence;
  if (
    sEv &&
    gEv &&
    sEv.start <= gEv.start &&
    sEv.end >= gEv.end &&
    sEv.end - sEv.start > gEv.end - gEv.start &&
    hasWordPhrase(sTitle, gTitle) &&
    (sTitle === gTitle ||
      new RegExp(`\\b${escapeRegExp(gTitle)}$`, 'i').test(sTitle) ||
      new RegExp(`\\b${escapeRegExp(gTitle)}\\s+(?:with|for|including|featuring)\\b`, 'i').test(sTitle))
  ) {
    return { eligible: true, rank: 7 };
  }

  return { eligible: false, rank: 0 };
}

function sharesSubsumptionTarget(specific: Item, generic: Item): boolean {
  // For deliverables/features across separate sentences, ensure they belong to the same project/feature scope
  if (hasIncompatibleContext(specific, generic)) return false;

  // Never subsume if either explicitly says it's separate or unrelated
  if (hasExplicitStandaloneGuard(specific) || hasExplicitStandaloneGuard(generic)) {
    return false;
  }

  // Never subsume across different categories
  if (specific.category !== generic.category) {
    // Allow Deliverable "Admin dashboard" to subsume unknown-domain Deliverable "Dashboard" (same category),
    // and Feature "Dashboard" if both refer to dashboard
    if (
      !(
        (normTitle(generic.title) === 'dashboard' && normTitle(specific.title) === 'admin dashboard')
      )
    ) {
      return false;
    }
  }

  return true;
}

export function resolveRelationshipsAndSubsumption(items: Item[]): Item[] {
  const cloned: Item[] = items.map((item) => ({
    ...item,
    ...(item.evidence ? { evidence: { ...item.evidence } } : {}),
    ...(item.childIds ? { childIds: [...item.childIds] } : {}),
    ...(item.conflictWithIds ? { conflictWithIds: [...item.conflictWithIds] } : {}),
    ...(item.subsumesIds ? { subsumesIds: [...item.subsumesIds] } : {}),
  }));

  const byId = new Map<string, Item>(cloned.map((i) => [i.id, i]));

  const wouldCreateCycle = (candidateParentId: string, candidateChildId: string): boolean => {
    if (candidateParentId === candidateChildId) return true;
    const visited = new Set<string>([candidateChildId]);
    let cursor: string | undefined = candidateParentId;
    while (cursor) {
      if (visited.has(cursor)) return true;
      visited.add(cursor);
      cursor = byId.get(cursor)?.parentId;
    }
    return false;
  };

  // ---------------- STEP 1: PARENT-CHILD RESOLUTION ----------------
  for (const child of cloned) {
    if (!isPositiveEligible(child) || hasExplicitStandaloneGuard(child)) continue;

    let bestParent: Item | null = null;
    let bestScore = -1;

    for (const pattern of PARENT_CHILD_PATTERNS) {
      if (!pattern.childMatch(child)) continue;

      for (const candidate of cloned) {
        if (candidate.id === child.id) continue;
        if (!isPositiveEligible(candidate) || hasExplicitStandaloneGuard(candidate)) continue;
        if (!pattern.parentMatch(candidate)) continue;
        if (hasIncompatibleParentChildContext(candidate, child)) continue;
        if (wouldCreateCycle(candidate.id, child.id)) continue;

        const sameSentenceBonus =
          candidate.evidence?.sentence &&
          child.evidence?.sentence &&
          candidate.evidence.sentence === child.evidence.sentence
            ? 100
            : 0;
        const score = pattern.affinity + sameSentenceBonus;

        if (score > bestScore) {
          bestScore = score;
          bestParent = candidate;
        }
      }
    }

    if (!bestParent) {
      bestParent = linkExplicitSameSentenceDeliverableParent(child, cloned, wouldCreateCycle);
    }

    if (bestParent && !wouldCreateCycle(bestParent.id, child.id)) {
      child.parentId = bestParent.id;
      const existingChildren = new Set(bestParent.childIds ?? []);
      existingChildren.add(child.id);
      bestParent.childIds = Array.from(existingChildren);
    }
  }

  // ---------------- STEP 2: SUBSUMPTION RESOLUTION ----------------
  const isParentChildRelated = (a: Item, b: Item): boolean => {
    // Check direct or transitive ancestor relation
    let cur: Item | undefined = a;
    const seenA = new Set<string>();
    while (cur?.parentId && !seenA.has(cur.parentId)) {
      if (cur.parentId === b.id) return true;
      seenA.add(cur.parentId);
      cur = byId.get(cur.parentId);
    }
    cur = b;
    const seenB = new Set<string>();
    while (cur?.parentId && !seenB.has(cur.parentId)) {
      if (cur.parentId === a.id) return true;
      seenB.add(cur.parentId);
      cur = byId.get(cur.parentId);
    }
    return false;
  };

  for (const generic of cloned) {
    if (!isPositiveEligible(generic)) continue;
    if (generic.subsumedById) continue;
    // If generic already subsumes something else, flatten/avoid chained hierarchies
    if ((generic.subsumesIds?.length ?? 0) > 0) continue;

    let bestSpecific: Item | null = null;
    let bestRank = 0;

    for (const specific of cloned) {
      if (specific.id === generic.id) continue;
      if (!isPositiveEligible(specific)) continue;
      if (specific.subsumedById) continue;
      // Preserve strict modality matching: never subsume Unclear into Confirmed or vice versa
      if (specific.label !== generic.label || specific.modality !== generic.modality) {
        continue;
      }
      // Do not treat parent-child relationships as subsumption
      if (isParentChildRelated(specific, generic)) continue;
      if (!sharesSubsumptionTarget(specific, generic)) continue;

      const { eligible, rank } = isSameConceptSubsumptionCandidate(specific, generic);
      if (!eligible) continue;

      if (rank > bestRank) {
        bestRank = rank;
        bestSpecific = specific;
      }
    }

    if (bestSpecific && !bestSpecific.subsumedById) {
      generic.subsumedById = bestSpecific.id;
      const subsumedSet = new Set(bestSpecific.subsumesIds ?? []);
      subsumedSet.add(generic.id);
      bestSpecific.subsumesIds = Array.from(subsumedSet);
    }
  }

  // Break any pre-existing cycles and normalize reciprocal parent-child & subsumption integrity
  for (const item of cloned) {
    if (item.parentId) {
      const seen = new Set<string>([item.id]);
      let curId: string | undefined = item.parentId;
      let hasCycle = false;
      while (curId) {
        if (seen.has(curId) || !byId.has(curId)) {
          hasCycle = true;
          break;
        }
        seen.add(curId);
        curId = byId.get(curId)?.parentId;
      }
      if (hasCycle) {
        delete item.parentId;
      } else {
        const parent = byId.get(item.parentId)!;
        const set = new Set(parent.childIds ?? []);
        set.add(item.id);
        parent.childIds = Array.from(set);
      }
    }
    if (item.subsumedById) {
      const seenSub = new Set<string>([item.id]);
      let curSubId: string | undefined = item.subsumedById;
      let hasSubCycle = false;
      while (curSubId) {
        if (seenSub.has(curSubId) || !byId.has(curSubId)) {
          hasSubCycle = true;
          break;
        }
        seenSub.add(curSubId);
        curSubId = byId.get(curSubId)?.subsumedById;
      }
      if (hasSubCycle) {
        delete item.subsumedById;
      } else {
        const specific = byId.get(item.subsumedById)!;
        const subSet = new Set(specific.subsumesIds ?? []);
        subSet.add(item.id);
        specific.subsumesIds = Array.from(subSet);
      }
    }
  }

  for (const item of cloned) {
    if (item.parentId && !byId.has(item.parentId)) {
      delete item.parentId;
    }
    if (item.childIds) {
      item.childIds = item.childIds.filter((cid) => byId.get(cid)?.parentId === item.id);
      if (item.childIds.length === 0) delete item.childIds;
    }
    if (item.subsumedById && !byId.has(item.subsumedById)) {
      delete item.subsumedById;
    }
    if (item.subsumesIds) {
      item.subsumesIds = item.subsumesIds.filter(
        (gid) => byId.get(gid)?.subsumedById === item.id
      );
      if (item.subsumesIds.length === 0) delete item.subsumesIds;
    }
  }

  return cloned;
}
