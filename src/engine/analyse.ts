import type { Item } from './types';
import {
  FACT_RULES,
  VAGUE_RULES,
  GAPS,
  type Rule,
} from './rules';
import {
  getUrlAndEmailSpans,
  isInsideAnySpan,
  parseSentencesAndClauses,
  trimEvidenceSpan,
} from './textParser';
import { extractBudgetItems, extractTimelineItems } from './constraints';
import { detectAndLinkContradictions, evaluateMatchModality } from './modalityContext';
import { detectDomains } from './domainDetector';
import { DOMAIN_RULES, type DomainRule } from './domainRules';
import { extractUnknownDomainItems, type CoveredSpan } from './unknownDomainExtractor';
import { resolveRelationshipsAndSubsumption } from './relationshipResolver';

function toGlobalRegex(pattern: RegExp): RegExp {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  return new RegExp(pattern.source, flags);
}

function spansOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return !(aEnd <= bStart || aStart >= bEnd);
}

export function analyse(input: string): Item[] {
  if (typeof input !== 'string' || input.trim().length === 0) {
    return [];
  }

  const items: Item[] = [];
  const seenIds = new Set<string>();
  const parsedSentences = parseSentencesAndClauses(input);
  const protectedSpans = getUrlAndEmailSpans(input);
  const domainDetection = detectDomains(input, parsedSentences);

  const pushUnique = (item: Item) => {
    if (seenIds.has(item.id)) return;
    seenIds.add(item.id);
    items.push(item);
  };

  const buildRuleItem = (params: {
    rule: Rule;
    vague: boolean;
    clause: (typeof parsedSentences)[number]['clauses'][number];
    sentenceTrimmed: string;
    fullClauseEnd: number;
    trailingQualifierText: string;
    matchIndex: number;
    matchLength: number;
    domain?: string;
  }): Item => {
    const {
      rule,
      vague,
      clause,
      sentenceTrimmed,
      fullClauseEnd,
      trailingQualifierText,
      matchIndex,
      matchLength,
      domain,
    } = params;

    const matchStart = clause.start + matchIndex;
    const matchEnd = matchStart + matchLength;
    const before = clause.text.slice(0, matchIndex);
    const after = clause.text.slice(matchIndex + matchLength);

    const evaluated = evaluateMatchModality({
      clause,
      trailingQualifierText,
      before,
      after,
      rule,
      vague,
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

    return {
      id: `${rule.title}-${matchStart}`,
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
      ...(domain ? { domain } : {}),
    };
  };

  for (const { sentence, clauses } of parsedSentences) {
    if (sentence.isSectionHeader) continue;
    const sentenceTrimmed = sentence.text.trim();
    if (!sentenceTrimmed) continue;

    for (const clause of clauses) {
      if (clause.isTrailingQualifier) continue;

      const clauseCoveredSpans: CoveredSpan[] = [];

      for (const budgetItem of extractBudgetItems(input, sentenceTrimmed, clause)) {
        if (budgetItem.evidence) {
          clauseCoveredSpans.push({
            start: budgetItem.evidence.start,
            end: budgetItem.evidence.end,
            title: budgetItem.title,
          });
        }
        pushUnique(budgetItem);
      }

      for (const timelineItem of extractTimelineItems(input, sentenceTrimmed, clause)) {
        if (timelineItem.evidence) {
          clauseCoveredSpans.push({
            start: timelineItem.evidence.start,
            end: timelineItem.evidence.end,
            title: timelineItem.title,
          });
        }
        pushUnique(timelineItem);
      }

      const fullClauseEnd = Math.max(clause.end, clause.extendedEnd);
      const trailingQualifierText =
        fullClauseEnd > clause.end ? input.slice(clause.end, fullClauseEnd) : '';

      const factMatches: Array<{
        ruleTitle: string;
        matchStart: number;
        matchEnd: number;
        item: Item;
      }> = [];

      for (const rule of FACT_RULES) {
        const globalPattern = toGlobalRegex(rule.pattern);
        for (const m of clause.text.matchAll(globalPattern)) {
          const matchIndex = m.index ?? 0;
          const matchStart = clause.start + matchIndex;
          const matchEnd = matchStart + m[0].length;
          const item = buildRuleItem({
            rule,
            vague: false,
            clause,
            sentenceTrimmed,
            fullClauseEnd,
            trailingQualifierText,
            matchIndex,
            matchLength: m[0].length,
          });
          factMatches.push({
            ruleTitle: rule.title,
            matchStart,
            matchEnd,
            item,
          });
        }
      }

      const domainMatches: Array<{
        matchStart: number;
        matchEnd: number;
        item: Item;
      }> = [];

      const isDomainRuleActive = (rule: DomainRule): boolean => {
        if (!rule.requiresDomainMatch) return true;
        if (rule.domain && domainDetection.detectedDomainSet.has(rule.domain)) {
          return true;
        }
        return Boolean(
          rule.alsoForDomains?.some((d) => domainDetection.detectedDomainSet.has(d))
        );
      };

      const resolveRuleDomain = (rule: DomainRule): string | undefined => {
        if (rule.domain && domainDetection.detectedDomainSet.has(rule.domain)) {
          return rule.domain;
        }
        return rule.alsoForDomains?.find((d) =>
          domainDetection.detectedDomainSet.has(d)
        );
      };

      for (const rule of DOMAIN_RULES) {
        if (!isDomainRuleActive(rule)) continue;
        const globalPattern = toGlobalRegex(rule.pattern);

        for (const m of clause.text.matchAll(globalPattern)) {
          const matchIndex = m.index ?? 0;
          const localEnd = matchIndex + m[0].length;
          if (rule.excludeMatch?.(clause.text, matchIndex, localEnd)) {
            continue;
          }

          const matchStart = clause.start + matchIndex;
          const matchEnd = clause.start + localEnd;

          if (isInsideAnySpan(protectedSpans, matchStart, matchEnd)) {
            continue;
          }

          if (
            rule.skipIfOverlapsFactTitles?.length &&
            factMatches.some(
              (fm) =>
                rule.skipIfOverlapsFactTitles!.includes(fm.ruleTitle) &&
                spansOverlap(matchStart, matchEnd, fm.matchStart, fm.matchEnd)
            )
          ) {
            continue;
          }

          if (
            domainMatches.some((dm) =>
              spansOverlap(matchStart, matchEnd, dm.matchStart, dm.matchEnd)
            )
          ) {
            continue;
          }

          if (rule.subsumesFactTitles?.length) {
            for (let i = factMatches.length - 1; i >= 0; i--) {
              const fm = factMatches[i];
              if (
                rule.subsumesFactTitles.includes(fm.ruleTitle) &&
                matchStart <= fm.matchStart &&
                matchEnd >= fm.matchEnd
              ) {
                factMatches.splice(i, 1);
              }
            }
          }

          const item = buildRuleItem({
            rule,
            vague: false,
            clause,
            sentenceTrimmed,
            fullClauseEnd,
            trailingQualifierText,
            matchIndex,
            matchLength: m[0].length,
            domain: resolveRuleDomain(rule),
          });
          domainMatches.push({ matchStart, matchEnd, item });
        }
      }

      for (const fm of factMatches) {
        clauseCoveredSpans.push({
          start: fm.matchStart,
          end: fm.matchEnd,
          title: fm.ruleTitle,
        });
        if (
          fm.ruleTitle !== 'Search' &&
          fm.item.evidence &&
          (fm.item.evidence.start !== fm.matchStart || fm.item.evidence.end !== fm.matchEnd)
        ) {
          clauseCoveredSpans.push({
            start: fm.item.evidence.start,
            end: fm.item.evidence.end,
            title: fm.ruleTitle,
          });
        }
        pushUnique(fm.item);
      }
      for (const dm of domainMatches) {
        clauseCoveredSpans.push({
          start: dm.matchStart,
          end: dm.matchEnd,
          title: dm.item.title,
        });
        if (
          dm.item.evidence &&
          (dm.item.evidence.start !== dm.matchStart || dm.item.evidence.end !== dm.matchEnd)
        ) {
          clauseCoveredSpans.push({
            start: dm.item.evidence.start,
            end: dm.item.evidence.end,
            title: dm.item.title,
          });
        }
        pushUnique(dm.item);
      }

      for (const rule of VAGUE_RULES) {
        const globalPattern = toGlobalRegex(rule.pattern);
        for (const m of clause.text.matchAll(globalPattern)) {
          const matchIndex = m.index ?? 0;
          const matchStart = clause.start + matchIndex;
          const matchEnd = matchStart + m[0].length;
          const item = buildRuleItem({
            rule,
            vague: true,
            clause,
            sentenceTrimmed,
            fullClauseEnd,
            trailingQualifierText,
            matchIndex,
            matchLength: m[0].length,
          });
          clauseCoveredSpans.push({
            start: matchStart,
            end: matchEnd,
            title: rule.title,
          });
          if (
            item.evidence &&
            (item.evidence.start !== matchStart || item.evidence.end !== matchEnd)
          ) {
            clauseCoveredSpans.push({
              start: item.evidence.start,
              end: item.evidence.end,
              title: rule.title,
            });
          }
          pushUnique(item);
        }
      }

      // Deterministic unknown-domain / uncovered requirement fallback (explicitly domain: undefined)
      for (const fallbackItem of extractUnknownDomainItems({
        input,
        sentenceText: sentenceTrimmed,
        clause,
        protectedSpans,
        existingSpans: clauseCoveredSpans,
      })) {
        if (
          fallbackItem.evidence &&
          /\bsearch\b/i.test(fallbackItem.title) &&
          fallbackItem.title !== 'Search'
        ) {
          const fbStart = fallbackItem.evidence.start;
          const fbEnd = fallbackItem.evidence.end;
          const fbMatchStart = Number.parseInt(
            fallbackItem.id.slice(fallbackItem.id.lastIndexOf('-') + 1),
            10
          );
          for (let i = items.length - 1; i >= 0; i--) {
            const existing = items[i];
            if (existing.title === 'Search' && existing.evidence) {
              const exMatchStart = Number.parseInt(
                existing.id.slice(existing.id.lastIndexOf('-') + 1),
                10
              );
              const rawMatchEnclosed =
                Number.isFinite(fbMatchStart) &&
                Number.isFinite(exMatchStart) &&
                exMatchStart >= clause.start &&
                exMatchStart < clause.end &&
                exMatchStart >= fbMatchStart &&
                exMatchStart < fbMatchStart + fallbackItem.title.length;
              const evidenceEnclosed =
                existing.evidence.start >= clause.start &&
                existing.evidence.end <= clause.end &&
                fbStart <= existing.evidence.start &&
                fbEnd >= existing.evidence.end &&
                fbEnd - fbStart > existing.evidence.end - existing.evidence.start;

              if (rawMatchEnclosed || evidenceEnclosed) {
                seenIds.delete(existing.id);
                items.splice(i, 1);
              }
            }
          }
        }
        pushUnique(fallbackItem);
      }
    }
  }

  // Enforce Budget non-duplication invariant:
  // Never output both Missing Budget and Unclear/Confirmed Budget, nor duplicate Missing Budget items.
  const hasNonMissingBudget = items.some(
    (i) => i.category === 'Budget' && i.label !== 'Missing'
  );
  let seenMissingBudget = false;
  const normalizedItems = items.filter((item) => {
    if (item.category === 'Budget' && item.label === 'Missing') {
      if (hasNonMissingBudget || seenMissingBudget) {
        return false;
      }
      seenMissingBudget = true;
    }
    return true;
  });

  // Detect and link intra-document contradictions without silencing either side or rewriting titles/offsets
  const contradictionItems = detectAndLinkContradictions(normalizedItems);
  // Resolve deterministic parent-child hierarchy and same-scope subsumption links
  const finalItems: Item[] = resolveRelationshipsAndSubsumption(contradictionItems);
  const finalIds = new Set(finalItems.map((i) => i.id));

  for (const gap of GAPS) {
    if (!finalItems.some((i) => gap.covers.includes(i.category))) {
      const gapId = `missing-${gap.title}`;
      if (!finalIds.has(gapId)) {
        finalIds.add(gapId);
        finalItems.push({
          id: gapId,
          category: gap.category,
          label: 'Missing',
          title: gap.title,
          note: 'Not mentioned',
        });
      }
    }
  }

  return finalItems;
}
