import { describe, it, expect } from 'vitest';
import { analyse } from '../engine/analyse';
import {
  buildClientQuestions,
  synthesizeDraftBrief,
  toReviewItems,
} from './briefBuilder';
import {
  clearVagueInterpretation,
  getSuggestionsForItem,
  getVagueTermSuggestions,
  selectVagueInterpretation,
  setCustomVagueInterpretation,
  type VagueTermResolution,
} from './vagueTermTranslator';

describe('Vague-Term Translator', () => {
  it('returns suggestion groups for every supported VAGUE_RULES term', () => {
    const styleTerms = ['modern', 'simple', 'clean', 'professional', 'attractive', 'nice'];
    for (const term of styleTerms) {
      const group = getVagueTermSuggestions(term);
      expect(group).not.toBeNull();
      expect(group?.category).toBe('Style');
      expect(group?.options.length).toBeGreaterThanOrEqual(2);
      expect(group?.options.length).toBeLessThanOrEqual(3);
    }

    const timelineTerms = ['quickly', 'ASAP', 'soon', 'urgently', 'fast'];
    for (const term of timelineTerms) {
      const group = getVagueTermSuggestions(term);
      expect(group).not.toBeNull();
      expect(group?.category).toBe('Timeline');
      expect(group?.options).toHaveLength(3);
      expect(group?.options.map((o) => o.description)).toEqual([
        'Within 3–5 business days.',
        'Within 1–2 weeks.',
        'A specific deadline that the client must confirm.',
      ]);
    }
  });

  it('returns null for unknown terms and never invents interpretations', () => {
    expect(getVagueTermSuggestions('wordpress')).toBeNull();
    expect(getVagueTermSuggestions('enterprise')).toBeNull();
    expect(getVagueTermSuggestions('')).toBeNull();
    expect(getVagueTermSuggestions('   ')).toBeNull();
  });

  it('detects vague terms directly from engine evidence without duplicating detection', () => {
    const items = toReviewItems(analyse('Build a modern website quickly.'));
    const styleItem = items.find((i) => i.title === 'Visual style');
    const timelineItem = items.find((i) => i.title === 'Timeline');
    const websiteItem = items.find((i) => i.title === 'Website');

    expect(styleItem).toBeDefined();
    expect(timelineItem).toBeDefined();
    expect(websiteItem).toBeDefined();

    const styleMatch = getSuggestionsForItem(styleItem!);
    expect(styleMatch?.originalTerm.toLowerCase()).toBe('modern');
    expect(styleMatch?.group.options[0].description).toContain('Minimalist layout');

    const timelineMatch = getSuggestionsForItem(timelineItem!);
    expect(timelineMatch?.originalTerm.toLowerCase()).toBe('quickly');

    expect(getSuggestionsForItem(websiteItem!)).toBeNull();
  });

  it('stores, changes, customizes, and clears interpretations safely', () => {
    const items = toReviewItems(analyse('Build a modern website quickly.'));
    const styleItem = items.find((i) => i.title === 'Visual style')!;

    let resolutions: Record<string, VagueTermResolution> = {};

    // Unresolved initially
    expect(resolutions[styleItem.id]).toBeUndefined();

    // Select first option
    resolutions = selectVagueInterpretation(resolutions, {
      item: styleItem,
      originalTerm: 'modern',
      optionId: 'modern-minimalist',
    });
    expect(resolutions[styleItem.id]?.status).toBe('selected');
    expect(resolutions[styleItem.id]?.selectedOptionId).toBe('modern-minimalist');
    expect(resolutions[styleItem.id]?.selectedDescription).toContain('Minimalist layout');

    // Change selection to another preset
    resolutions = selectVagueInterpretation(resolutions, {
      item: styleItem,
      originalTerm: 'modern',
      optionId: 'modern-bold',
    });
    expect(resolutions[styleItem.id]?.selectedOptionId).toBe('modern-bold');
    expect(resolutions[styleItem.id]?.selectedDescription).toContain('Bold visual identity');

    // Set custom interpretation
    resolutions = setCustomVagueInterpretation(resolutions, {
      item: styleItem,
      originalTerm: 'modern',
      customText: 'Inspired by Stripe docs with high-contrast headings',
    });
    expect(resolutions[styleItem.id]?.status).toBe('selected');
    expect(resolutions[styleItem.id]?.selectedOptionId).toBeNull();
    expect(resolutions[styleItem.id]?.customInterpretation).toBe(
      'Inspired by Stripe docs with high-contrast headings'
    );

    // Blank custom text leaves term unresolved
    const clearedByEmpty = setCustomVagueInterpretation(resolutions, {
      item: styleItem,
      originalTerm: 'modern',
      customText: '   ',
    });
    expect(clearedByEmpty[styleItem.id]).toBeUndefined();

    // Explicit clear leaves term unresolved
    resolutions = clearVagueInterpretation(resolutions, styleItem.id);
    expect(resolutions[styleItem.id]).toBeUndefined();
  });

  it('never alters the original Unclear label or source evidence when an interpretation is selected', () => {
    const input = 'Build a modern website.';
    const items = toReviewItems(analyse(input));
    const styleItem = items.find((i) => i.title === 'Visual style')!;
    const originalEvidence = { ...styleItem.evidence! };

    const resolutions = selectVagueInterpretation({}, {
      item: styleItem,
      originalTerm: 'modern',
      optionId: 'modern-minimalist',
    });

    // Item label and evidence remain strictly Unclear and unmodified
    expect(styleItem.label).toBe('Unclear');
    expect(styleItem.evidence).toEqual(originalEvidence);

    // Draft brief keeps it under Unclear Requirements as a working assumption, never Confirmed Scope
    const questions = buildClientQuestions(items, {});
    const brief = synthesizeDraftBrief(items, questions, resolutions);
    const [confirmedSection, unclearSection] = brief.split('3. Unclear Requirements');
    expect(confirmedSection).not.toContain('Minimalist layout');
    expect(unclearSection).toContain('Working assumption — needs client confirmation');
    expect(unclearSection).toContain('Minimalist layout');
  });
});
