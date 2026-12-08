import { VAGUE_RULES } from '../engine/rules';
import type { Category, Item } from '../engine/types';

export interface VagueTermOption {
  id: string;
  label: string;
  description: string;
}

export interface VagueTermSuggestionGroup {
  term: string;
  normalizedTerm: string;
  category: Category;
  options: VagueTermOption[];
}

export interface VagueTermResolution {
  itemId: string;
  originalTerm: string;
  normalizedTerm: string;
  quote: string;
  selectedOptionId: string | null;
  selectedLabel: string | null;
  selectedDescription: string | null;
  customInterpretation: string;
  status: 'unresolved' | 'selected';
  updatedAt: string;
}

export const SELECTED_INTERPRETATION_BADGE =
  'Selected interpretation — needs client confirmation';

export const WORKING_ASSUMPTION_EXPLANATION =
  'This selected meaning is a working assumption until confirmed by the client. It never alters your original quote or marks an Unclear item as Confirmed.';

const TIMELINE_OPTIONS: VagueTermOption[] = [
  {
    id: 'timeline-3-5-days',
    label: '3–5 business days',
    description: 'Within 3–5 business days.',
  },
  {
    id: 'timeline-1-2-weeks',
    label: '1–2 weeks',
    description: 'Within 1–2 weeks.',
  },
  {
    id: 'timeline-client-deadline',
    label: 'Client-confirmed deadline',
    description: 'A specific deadline that the client must confirm.',
  },
];

const SUGGESTION_BANK: Record<string, VagueTermSuggestionGroup> = {
  modern: {
    term: 'Modern',
    normalizedTerm: 'modern',
    category: 'Style',
    options: [
      {
        id: 'modern-minimalist',
        label: 'Minimalist & spacious',
        description:
          'Minimalist layout with generous whitespace and simple typography.',
      },
      {
        id: 'modern-contemporary',
        label: 'Contemporary patterns',
        description:
          'Contemporary visual design with subtle animations and current design patterns.',
      },
      {
        id: 'modern-bold',
        label: 'Bold & editorial',
        description:
          'Bold visual identity with distinctive typography and strong imagery.',
      },
    ],
  },
  simple: {
    term: 'Simple',
    normalizedTerm: 'simple',
    category: 'Style',
    options: [
      {
        id: 'simple-minimal-pages',
        label: 'Minimal scope & pages',
        description:
          'Minimal pages with basic navigation and limited functionality.',
      },
      {
        id: 'simple-easy-to-use',
        label: 'Clear & accessible UX',
        description:
          'Easy-to-use interface with clear navigation and accessible controls.',
      },
      {
        id: 'simple-basic-visuals',
        label: 'Low-complexity visuals',
        description:
          'Basic visual design without complex animations or advanced interactions.',
      },
    ],
  },
  clean: {
    term: 'Clean',
    normalizedTerm: 'clean',
    category: 'Style',
    options: [
      {
        id: 'clean-uncluttered',
        label: 'Uncluttered hierarchy',
        description:
          'Uncluttered layout with clear visual hierarchy and generous spacing.',
      },
      {
        id: 'clean-restrained',
        label: 'Restrained palette',
        description:
          'Crisp, restrained color palette with readable typography and minimal decorative elements.',
      },
      {
        id: 'clean-structured-grid',
        label: 'Structured grid',
        description:
          'Structured grid layout prioritizing scannability and content clarity.',
      },
    ],
  },
  professional: {
    term: 'Professional',
    normalizedTerm: 'professional',
    category: 'Style',
    options: [
      {
        id: 'professional-corporate',
        label: 'Corporate & formal',
        description: 'Corporate and formal visual style.',
      },
      {
        id: 'professional-polished-brand',
        label: 'Polished brand system',
        description:
          'Polished brand-focused design with consistent typography and colors.',
      },
      {
        id: 'professional-trust',
        label: 'Trust & credibility',
        description:
          'Business-oriented layout emphasizing trust, credibility and clarity.',
      },
    ],
  },
  attractive: {
    term: 'Attractive',
    normalizedTerm: 'attractive',
    category: 'Style',
    options: [
      {
        id: 'attractive-hero-imagery',
        label: 'Visual storytelling',
        description:
          'High-impact hero section with curated photography or custom illustrations.',
      },
      {
        id: 'attractive-editorial',
        label: 'Refined editorial',
        description:
          'Refined editorial aesthetic with balanced typography and cohesive color accents.',
      },
      {
        id: 'attractive-first-impression',
        label: 'Polished presentation',
        description:
          'Strong visual first impression with styled cards and balanced layout rhythm.',
      },
    ],
  },
  nice: {
    term: 'Nice',
    normalizedTerm: 'nice',
    category: 'Style',
    options: [
      {
        id: 'nice-approachable',
        label: 'Warm & approachable',
        description:
          'Friendly, approachable visual design with warm colors and readable typography.',
      },
      {
        id: 'nice-organized',
        label: 'Neat & organized',
        description:
          'Neat, well-organized layout with balanced spacing and consistent UI components.',
      },
      {
        id: 'nice-brand-aligned',
        label: 'Brand-aligned polish',
        description:
          'Cohesive, pleasant aesthetic aligned with existing brand materials.',
      },
    ],
  },
  quickly: {
    term: 'Quickly',
    normalizedTerm: 'quickly',
    category: 'Timeline',
    options: TIMELINE_OPTIONS,
  },
  asap: {
    term: 'ASAP',
    normalizedTerm: 'asap',
    category: 'Timeline',
    options: TIMELINE_OPTIONS,
  },
  soon: {
    term: 'Soon',
    normalizedTerm: 'soon',
    category: 'Timeline',
    options: TIMELINE_OPTIONS,
  },
  urgently: {
    term: 'Urgently',
    normalizedTerm: 'urgently',
    category: 'Timeline',
    options: TIMELINE_OPTIONS,
  },
  fast: {
    term: 'Fast',
    normalizedTerm: 'fast',
    category: 'Timeline',
    options: TIMELINE_OPTIONS,
  },
};

/**
 * Looks up interpretation suggestions for a single vague word.
 * Unknown terms return null so assumptions are never invented.
 */
export function getVagueTermSuggestions(term: string): VagueTermSuggestionGroup | null {
  if (typeof term !== 'string') return null;
  const normalized = term.trim().toLowerCase();
  if (!normalized) return null;
  const group = SUGGESTION_BANK[normalized];
  if (!group) return null;
  return {
    ...group,
    options: group.options.map((opt) => ({ ...opt })),
  };
}

/**
 * Uses the existing VAGUE_RULES patterns and item evidence to identify the
 * detected vague term for a review/engine item without duplicating detection logic.
 */
export function detectVagueTermForItem(
  item: Pick<Item, 'title' | 'category' | 'label' | 'evidence'>
): { originalTerm: string; normalizedTerm: string } | null {
  if (item.label === 'Missing' || !item.evidence?.quote) {
    return null;
  }

  const quote = item.evidence.quote;
  const matchingRule = VAGUE_RULES.find(
    (rule) => rule.category === item.category && rule.title === item.title
  );

  if (!matchingRule) {
    return null;
  }

  const match = matchingRule.pattern.exec(quote);
  if (match && match[0]) {
    const normalizedTerm = match[0].trim().toLowerCase();
    if (SUGGESTION_BANK[normalizedTerm]) {
      return {
        originalTerm: match[0].trim(),
        normalizedTerm,
      };
    }
  }

  return null;
}

export function getSuggestionsForItem(
  item: Pick<Item, 'title' | 'category' | 'label' | 'evidence'>
): { originalTerm: string; group: VagueTermSuggestionGroup } | null {
  const detected = detectVagueTermForItem(item);
  if (!detected) return null;
  const group = getVagueTermSuggestions(detected.normalizedTerm);
  if (!group) return null;
  return {
    originalTerm: detected.originalTerm,
    group: {
      ...group,
      term: detected.originalTerm,
    },
  };
}

export function selectVagueInterpretation(
  resolutions: Record<string, VagueTermResolution>,
  params: {
    item: Pick<Item, 'id' | 'evidence'>;
    originalTerm: string;
    optionId: string;
  }
): Record<string, VagueTermResolution> {
  const normalized = params.originalTerm.trim().toLowerCase();
  const group = SUGGESTION_BANK[normalized];
  if (!group) return resolutions;

  const option = group.options.find((opt) => opt.id === params.optionId);
  if (!option) return resolutions;

  return {
    ...resolutions,
    [params.item.id]: {
      itemId: params.item.id,
      originalTerm: params.originalTerm,
      normalizedTerm: normalized,
      quote: params.item.evidence?.quote ?? params.originalTerm,
      selectedOptionId: option.id,
      selectedLabel: option.label,
      selectedDescription: option.description,
      customInterpretation: '',
      status: 'selected',
      updatedAt: new Date().toISOString(),
    },
  };
}

export function setCustomVagueInterpretation(
  resolutions: Record<string, VagueTermResolution>,
  params: {
    item: Pick<Item, 'id' | 'evidence'>;
    originalTerm: string;
    customText: string;
  }
): Record<string, VagueTermResolution> {
  const trimmed = params.customText.trim();
  if (!trimmed) {
    return clearVagueInterpretation(resolutions, params.item.id);
  }

  const normalized = params.originalTerm.trim().toLowerCase();

  return {
    ...resolutions,
    [params.item.id]: {
      itemId: params.item.id,
      originalTerm: params.originalTerm,
      normalizedTerm: normalized,
      quote: params.item.evidence?.quote ?? params.originalTerm,
      selectedOptionId: null,
      selectedLabel: 'Custom interpretation',
      selectedDescription: trimmed,
      customInterpretation: trimmed,
      status: 'selected',
      updatedAt: new Date().toISOString(),
    },
  };
}

export function clearVagueInterpretation(
  resolutions: Record<string, VagueTermResolution>,
  itemId: string
): Record<string, VagueTermResolution> {
  if (!(itemId in resolutions)) {
    return resolutions;
  }
  const next = { ...resolutions };
  delete next[itemId];
  return next;
}

export function getSelectedInterpretationText(
  resolution: VagueTermResolution | undefined
): string | null {
  if (!resolution || resolution.status !== 'selected') {
    return null;
  }
  if (resolution.customInterpretation.trim()) {
    return resolution.customInterpretation.trim();
  }
  return resolution.selectedDescription ?? null;
}
