import { analyse } from '../engine/analyse';
import { resolveRelationshipsAndSubsumption } from '../engine/relationshipResolver';
import { GAPS } from '../engine/rules';
import type { Category, ItemModality } from '../engine/types';
import {
  MAX_INPUT_CHARS,
  toReviewItems,
  type ReviewItem,
} from './briefBuilder';
import {
  cloneItemWithRelationships,
  getDomainDisplayLabel,
  normalizeReviewItemRelationships,
} from './itemRelationships';
import {
  cloneReviewItem,
  cloneReviewItems,
  cloneVagueResolutions,
  createImmutableVersion,
  getProjectVersions,
  type ProjectVersion,
  type ScopeProject,
} from './projects';

export type DiffKind =
  | 'added'
  | 'changed'
  | 'not_repeated'
  | 'conflict'
  | 'unchanged'
  | 'removed';

export type ConflictResolutionChoice =
  | 'unresolved'
  | 'keep_existing'
  | 'use_reply'
  | 'mark_unclear';

export interface VersionDiffEntry {
  id: string;
  kind: DiffKind;
  subjectKey: string;
  title: string;
  category: Category;
  baseItem?: ReviewItem;
  targetItem?: ReviewItem;
  summary: string;
  newlyConfirmed: boolean;
  newlyUnclear: boolean;
  newlyExcluded: boolean;
  requiresReview: boolean;
  metadataChanges?: string[];
}

export interface VersionDiffCounts {
  added: number;
  changed: number;
  notRepeated: number;
  conflicts: number;
  unchanged: number;
  removed: number;
  unresolved: number;
  domainChanges?: number;
  relationshipChanges?: number;
  subsumptionChanges?: number;
  contradictionChanges?: number;
  budgetChanges?: number;
  timelineChanges?: number;
}

export interface VersionDiffResult {
  baseVersionNumber: number;
  targetVersionNumber: number;
  entries: VersionDiffEntry[];
  added: VersionDiffEntry[];
  removed: VersionDiffEntry[];
  changed: VersionDiffEntry[];
  unchanged: VersionDiffEntry[];
  notRepeated: VersionDiffEntry[];
  conflicts: VersionDiffEntry[];
  newlyConfirmed: VersionDiffEntry[];
  newlyUnclear: VersionDiffEntry[];
  newlyExcluded: VersionDiffEntry[];
  domainChanges: VersionDiffEntry[];
  relationshipChanges: VersionDiffEntry[];
  subsumptionChanges: VersionDiffEntry[];
  contradictionChanges: VersionDiffEntry[];
  budgetChanges: VersionDiffEntry[];
  timelineChanges: VersionDiffEntry[];
  resolvedGaps: string[];
  remainingGaps: string[];
  counts: VersionDiffCounts;
}

export interface ProposedReplyChange {
  id: string;
  entry: VersionDiffEntry;
  approved: boolean;
  protectsManualEdit: boolean;
  protectsAcceptedItem: boolean;
  conflictResolution: ConflictResolutionChoice;
}

export interface PendingReplyProposal {
  id: string;
  createdAt: string;
  targetVersionId: string;
  targetVersionNumber: number;
  replyText: string;
  diff: VersionDiffResult;
  changes: ProposedReplyChange[];
}

const SINGLE_VALUE_CONFLICT_TITLES = new Set([
  'deadline',
  'duration',
  'budget',
  'page count',
  'content responsibility',
]);

function stripExcludedPrefix(title: string): string {
  return title.replace(/^excluded:\s*/i, '').trim();
}

function normalizeTitle(title: string): string {
  return stripExcludedPrefix(title).toLowerCase().replace(/\s+/g, ' ').trim();
}

function normalizeQuote(quote?: string): string {
  if (!quote) return '';
  return quote.toLowerCase().replace(/\s+/g, ' ').trim();
}

function isScopeSubjectCategory(category: Category): boolean {
  return (
    category === 'Deliverable' ||
    category === 'Feature' ||
    category === 'Pages' ||
    category === 'Exclusion'
  );
}

export function getSemanticSubjectKey(item: Pick<ReviewItem, 'category' | 'title'>): string {
  const normalizedTitle = normalizeTitle(item.title);
  const categoryFamily = isScopeSubjectCategory(item.category)
    ? 'scope-subject'
    : item.category.toLowerCase();
  return `${categoryFamily}:${normalizedTitle}`;
}

function isPotentialConflict(baseItem: ReviewItem, targetItem: ReviewItem): boolean {
  const baseIsExclusion = baseItem.category === 'Exclusion';
  const targetIsExclusion = targetItem.category === 'Exclusion';

  // Exclusion vs positive scope contradiction
  if (baseIsExclusion !== targetIsExclusion) {
    if (baseIsExclusion) {
      // Previously excluded, now requested (confirmed or tentative)
      return targetItem.label === 'Confirmed' || targetItem.label === 'Unclear';
    }
    // Previously confirmed/accepted positive requirement, now excluded
    return baseItem.label === 'Confirmed' || baseItem.status === 'accepted';
  }

  // Both are Confirmed single-valued facts with different concrete values
  if (
    !baseIsExclusion &&
    baseItem.label === 'Confirmed' &&
    targetItem.label === 'Confirmed' &&
    baseItem.category === targetItem.category &&
    SINGLE_VALUE_CONFLICT_TITLES.has(normalizeTitle(baseItem.title))
  ) {
    const baseQuote = normalizeQuote(baseItem.evidence?.quote);
    const targetQuote = normalizeQuote(targetItem.evidence?.quote);
    if (baseQuote && targetQuote && baseQuote !== targetQuote) {
      return true;
    }
  }

  return false;
}

interface SemanticItemContext {
  byId: Map<string, ReviewItem>;
  isLegacySnapshot: boolean;
}

function buildSemanticItemContext(version: ProjectVersion): SemanticItemContext {
  const byId = new Map<string, ReviewItem>();
  let hasEngine2Meta = false;
  for (const item of version.items) {
    byId.set(item.id, item);
    if (
      item.modality !== undefined ||
      item.domain !== undefined ||
      item.parentId !== undefined ||
      (item.childIds?.length ?? 0) > 0 ||
      item.subsumedById !== undefined ||
      (item.subsumesIds?.length ?? 0) > 0 ||
      (item.conflictWithIds?.length ?? 0) > 0
    ) {
      hasEngine2Meta = true;
    }
  }
  return { byId, isLegacySnapshot: !hasEngine2Meta };
}

function resolveSemanticParentTitle(
  item: ReviewItem,
  byId: Map<string, ReviewItem>
): string | null {
  if (!item.parentId) return null;
  const parent = byId.get(item.parentId);
  return parent ? normalizeTitle(parent.title) : null;
}

function resolveSemanticSubsumerTitle(
  item: ReviewItem,
  byId: Map<string, ReviewItem>
): string | null {
  if (!item.subsumedById) return null;
  const specific = byId.get(item.subsumedById);
  return specific ? normalizeTitle(specific.title) : null;
}

function isIntraDocContradiction(item: ReviewItem): boolean {
  return item.modality === 'contradiction' || (item.conflictWithIds?.length ?? 0) > 0;
}

function effectiveModality(item: ReviewItem): ItemModality | 'unclear' {
  if (item.modality) return item.modality;
  if (item.category === 'Exclusion') return 'excluded';
  if (item.label === 'Confirmed') return 'confirmed';
  return 'unclear';
}

function detectMetadataChanges(
  baseItem: ReviewItem,
  targetItem: ReviewItem,
  baseCtx: SemanticItemContext,
  targetCtx: SemanticItemContext
): {
  changes: string[];
  domainChanged: boolean;
  relationshipChanged: boolean;
  subsumptionChanged: boolean;
  contradictionChanged: boolean;
} {
  const changes: string[] = [];
  let domainChanged = false;
  let relationshipChanged = false;
  let subsumptionChanged = false;
  let contradictionChanged = false;

  const skipOptionalCompare = baseCtx.isLegacySnapshot || targetCtx.isLegacySnapshot;

  // Domain comparison (safely skip if comparing against pre-Engine-2.0 legacy snapshots)
  const baseDomain = baseItem.domain ?? null;
  const targetDomain = targetItem.domain ?? null;
  if (!skipOptionalCompare && baseDomain !== targetDomain) {
    domainChanged = true;
    const fromLabel = getDomainDisplayLabel(baseItem.domain) ?? 'General / Unassigned';
    const toLabel = getDomainDisplayLabel(targetItem.domain) ?? 'General / Unassigned';
    changes.push(`Domain changed (${fromLabel} -> ${toLabel})`);
  }

  // Modality comparison (avoid false diffs when modality is omitted in legacy snapshots)
  if (
    !skipOptionalCompare &&
    baseItem.modality !== undefined &&
    targetItem.modality !== undefined &&
    baseItem.modality !== targetItem.modality &&
    baseItem.label === targetItem.label
  ) {
    changes.push(`Modality changed (${baseItem.modality} -> ${targetItem.modality})`);
  }

  // Parent-child semantic comparison (resolved by parent title, never raw ID)
  const baseParent = resolveSemanticParentTitle(baseItem, baseCtx.byId);
  const targetParent = resolveSemanticParentTitle(targetItem, targetCtx.byId);
  if (!skipOptionalCompare && baseParent !== targetParent) {
    relationshipChanged = true;
    const targetParentDisplay = targetItem.parentId
      ? targetCtx.byId.get(targetItem.parentId)?.title ?? targetParent
      : null;
    const baseParentDisplay = baseItem.parentId
      ? baseCtx.byId.get(baseItem.parentId)?.title ?? baseParent
      : null;
    if (!baseParentDisplay && targetParentDisplay) {
      changes.push(`Linked under ${targetParentDisplay}`);
    } else if (baseParentDisplay && !targetParentDisplay) {
      changes.push(`Unlinked from ${baseParentDisplay}`);
    } else if (baseParentDisplay && targetParentDisplay) {
      changes.push(`Parent changed (${baseParentDisplay} -> ${targetParentDisplay})`);
    }
  }

  // Subsumption semantic comparison (resolved by subsumer title, never raw ID)
  const baseSubsumer = resolveSemanticSubsumerTitle(baseItem, baseCtx.byId);
  const targetSubsumer = resolveSemanticSubsumerTitle(targetItem, targetCtx.byId);
  if (!skipOptionalCompare && baseSubsumer !== targetSubsumer) {
    subsumptionChanged = true;
    const targetSubDisplay = targetItem.subsumedById
      ? targetCtx.byId.get(targetItem.subsumedById)?.title ?? targetSubsumer
      : null;
    const baseSubDisplay = baseItem.subsumedById
      ? baseCtx.byId.get(baseItem.subsumedById)?.title ?? baseSubsumer
      : null;
    if (!baseSubDisplay && targetSubDisplay) {
      changes.push(`Subsumed by ${targetSubDisplay}`);
    } else if (baseSubDisplay && !targetSubDisplay) {
      changes.push(`No longer subsumed by ${baseSubDisplay}`);
    } else if (baseSubDisplay && targetSubDisplay) {
      changes.push(`Subsumption changed (${baseSubDisplay} -> ${targetSubDisplay})`);
    }
  }

  // Intra-document contradiction additions and resolutions
  const baseContradicts = isIntraDocContradiction(baseItem);
  const targetContradicts = isIntraDocContradiction(targetItem);
  if (baseContradicts !== targetContradicts) {
    contradictionChanged = true;
    changes.push(
      targetContradicts ? 'Contradiction flagged' : 'Contradiction resolved'
    );
  }

  // Keep effectiveModality referenced cleanly for type safety
  void effectiveModality;

  return {
    changes,
    domainChanged,
    relationshipChanged,
    subsumptionChanged,
    contradictionChanged,
  };
}

function hasItemChanged(
  baseItem: ReviewItem,
  targetItem: ReviewItem,
  metadataChanges: string[]
): boolean {
  if (baseItem.label !== targetItem.label) return true;
  if (baseItem.category !== targetItem.category) return true;
  if (normalizeTitle(baseItem.title) !== normalizeTitle(targetItem.title)) return true;
  if ((baseItem.note ?? '').trim() !== (targetItem.note ?? '').trim()) return true;
  if (normalizeQuote(baseItem.evidence?.quote) !== normalizeQuote(targetItem.evidence?.quote)) {
    return true;
  }
  if (metadataChanges.length > 0) return true;
  return false;
}

function describeMatchedChange(
  kind: DiffKind,
  baseItem: ReviewItem,
  targetItem: ReviewItem,
  metadataChanges: string[] = []
): string {
  if (kind === 'conflict') {
    const baseQuote = baseItem.evidence?.quote ? `"${baseItem.evidence.quote}"` : baseItem.title;
    const targetQuote = targetItem.evidence?.quote
      ? `"${targetItem.evidence.quote}"`
      : targetItem.title;
    return `Previous (${baseItem.label} ${baseItem.category}: ${baseQuote}) conflicts with latest (${targetItem.label} ${targetItem.category}: ${targetQuote}).`;
  }
  if (kind === 'removed') {
    return `${baseItem.title} was removed during review.`;
  }
  if (kind === 'unchanged') {
    return `${targetItem.title} remains ${targetItem.label}.`;
  }
  const parts: string[] = [];
  if (baseItem.label !== targetItem.label) {
    parts.push(`${targetItem.title} changed from ${baseItem.label} to ${targetItem.label}.`);
  } else if (baseItem.category !== targetItem.category) {
    parts.push(`${targetItem.title} changed from ${baseItem.category} to ${targetItem.category}.`);
  } else if (normalizeQuote(baseItem.evidence?.quote) !== normalizeQuote(targetItem.evidence?.quote)) {
    parts.push(`${targetItem.title} updated with new wording.`);
  }
  if (metadataChanges.length > 0) {
    parts.push(metadataChanges.join('; ') + '.');
  }
  return parts.length > 0 ? parts.join(' ') : `${targetItem.title} updated.`;
}

function titlesMatchSemantic(baseItem: ReviewItem, targetItem: ReviewItem): boolean {
  const targetNorm = normalizeTitle(targetItem.title);
  if (normalizeTitle(baseItem.title) === targetNorm) {
    return true;
  }
  if (baseItem.originalTitle && normalizeTitle(baseItem.originalTitle) === targetNorm) {
    return true;
  }
  return false;
}

/**
 * Compares two immutable ProjectVersion snapshots using 1-to-1 multi-pass
 * semantic matching (category, normalized title, and quote) rather than IDs alone.
 * Missing items are never treated as confirmed scope or marked as removed.
 */
export function compareVersions(
  baseVersion: ProjectVersion,
  targetVersion: ProjectVersion
): VersionDiffResult {
  const baseCtx = buildSemanticItemContext(baseVersion);
  const targetCtx = buildSemanticItemContext(targetVersion);
  const baseScope = baseVersion.items.filter(
    (item) => item.label !== 'Missing' && item.status !== 'removed'
  );
  const targetAllScope = targetVersion.items.filter((item) => item.label !== 'Missing');
  const targetActiveScope = targetAllScope.filter((item) => item.status !== 'removed');

  const usedBase = new Set<number>();
  const usedTarget = new Set<number>();
  const matchedPairs: Array<{ baseIndex: number; targetIndex: number }> = [];

  // Pass 1: Exact category + normalized title + normalized quote (protects duplicates like home page vs pricing page)
  for (let b = 0; b < baseScope.length; b++) {
    if (usedBase.has(b)) continue;
    const baseItem = baseScope[b];
    const baseQuote = normalizeQuote(baseItem.evidence?.quote);
    if (!baseQuote) continue;

    for (let t = 0; t < targetAllScope.length; t++) {
      if (usedTarget.has(t)) continue;
      const targetItem = targetAllScope[t];
      if (
        baseItem.category === targetItem.category &&
        normalizeTitle(baseItem.title) === normalizeTitle(targetItem.title) &&
        baseQuote === normalizeQuote(targetItem.evidence?.quote)
      ) {
        usedBase.add(b);
        usedTarget.add(t);
        matchedPairs.push({ baseIndex: b, targetIndex: t });
        break;
      }
    }
  }

  // Pass 2: Same category + same normalized title (or originalTitle for edited items)
  for (let b = 0; b < baseScope.length; b++) {
    if (usedBase.has(b)) continue;
    const baseItem = baseScope[b];

    for (let t = 0; t < targetAllScope.length; t++) {
      if (usedTarget.has(t)) continue;
      const targetItem = targetAllScope[t];
      if (
        baseItem.category === targetItem.category &&
        titlesMatchSemantic(baseItem, targetItem)
      ) {
        usedBase.add(b);
        usedTarget.add(t);
        matchedPairs.push({ baseIndex: b, targetIndex: t });
        break;
      }
    }
  }

  // Pass 3: Cross-category Exclusion <-> Feature/Pages match on same normalized subject
  for (let b = 0; b < baseScope.length; b++) {
    if (usedBase.has(b)) continue;
    const baseItem = baseScope[b];
    if (!isScopeSubjectCategory(baseItem.category)) continue;

    for (let t = 0; t < targetAllScope.length; t++) {
      if (usedTarget.has(t)) continue;
      const targetItem = targetAllScope[t];
      if (!isScopeSubjectCategory(targetItem.category)) continue;

      if (titlesMatchSemantic(baseItem, targetItem)) {
        usedBase.add(b);
        usedTarget.add(t);
        matchedPairs.push({ baseIndex: b, targetIndex: t });
        break;
      }
    }
  }

  const entries: VersionDiffEntry[] = [];
  const domainChangeEntries: VersionDiffEntry[] = [];
  const relationshipChangeEntries: VersionDiffEntry[] = [];
  const subsumptionChangeEntries: VersionDiffEntry[] = [];
  const contradictionChangeEntries: VersionDiffEntry[] = [];
  let entryCounter = 0;

  for (const { baseIndex, targetIndex } of matchedPairs) {
    const baseItem = cloneReviewItem(baseScope[baseIndex]);
    const targetItem = cloneReviewItem(targetAllScope[targetIndex]);
    const subjectKey = getSemanticSubjectKey(targetItem);

    const metaDiff = detectMetadataChanges(baseItem, targetItem, baseCtx, targetCtx);

    let kind: DiffKind;
    if (targetItem.status === 'removed') {
      kind = 'removed';
    } else if (isPotentialConflict(baseItem, targetItem)) {
      kind = 'conflict';
    } else if (hasItemChanged(baseItem, targetItem, metaDiff.changes)) {
      kind = 'changed';
    } else {
      kind = 'unchanged';
    }

    const newlyConfirmed =
      kind === 'changed' &&
      baseItem.label !== 'Confirmed' &&
      targetItem.label === 'Confirmed' &&
      targetItem.category !== 'Exclusion';

    const newlyUnclear =
      kind === 'changed' &&
      baseItem.label !== 'Unclear' &&
      targetItem.label === 'Unclear';

    const newlyExcluded =
      kind === 'changed' &&
      baseItem.category !== 'Exclusion' &&
      targetItem.category === 'Exclusion';

    const entry: VersionDiffEntry = {
      id: `diff-${entryCounter++}-${subjectKey}`,
      kind,
      subjectKey,
      title: targetItem.title,
      category: targetItem.category,
      baseItem,
      targetItem,
      summary: describeMatchedChange(kind, baseItem, targetItem, metaDiff.changes),
      newlyConfirmed,
      newlyUnclear,
      newlyExcluded,
      requiresReview:
        kind === 'conflict' ||
        newlyUnclear ||
        metaDiff.contradictionChanged ||
        Boolean(baseItem.edited && kind === 'changed'),
      ...(metaDiff.changes.length > 0 ? { metadataChanges: metaDiff.changes } : {}),
    };

    entries.push(entry);
    if (metaDiff.domainChanged) domainChangeEntries.push(entry);
    if (metaDiff.relationshipChanged) relationshipChangeEntries.push(entry);
    if (metaDiff.subsumptionChanged) subsumptionChangeEntries.push(entry);
    if (kind === 'conflict' || metaDiff.contradictionChanged) {
      contradictionChangeEntries.push(entry);
    }
  }

  // Unmatched base items -> Not repeated (never classified as Removed merely for absence in reply)
  for (let b = 0; b < baseScope.length; b++) {
    if (usedBase.has(b)) continue;
    const baseItem = cloneReviewItem(baseScope[b]);
    const subjectKey = getSemanticSubjectKey(baseItem);
    entries.push({
      id: `diff-${entryCounter++}-${subjectKey}`,
      kind: 'not_repeated',
      subjectKey,
      title: baseItem.title,
      category: baseItem.category,
      baseItem,
      summary: `${baseItem.title} was not repeated in v${targetVersion.versionNumber}; kept for human review.`,
      newlyConfirmed: false,
      newlyUnclear: false,
      newlyExcluded: false,
      requiresReview: true,
    });
  }

  // Unmatched active target items -> Added
  for (let t = 0; t < targetAllScope.length; t++) {
    if (usedTarget.has(t)) continue;
    const targetItem = cloneReviewItem(targetAllScope[t]);
    if (targetItem.status === 'removed') continue;
    const subjectKey = getSemanticSubjectKey(targetItem);

    const newlyConfirmed =
      targetItem.label === 'Confirmed' && targetItem.category !== 'Exclusion';
    const newlyUnclear = targetItem.label === 'Unclear';
    const newlyExcluded = targetItem.category === 'Exclusion';

    const entry: VersionDiffEntry = {
      id: `diff-${entryCounter++}-${subjectKey}`,
      kind: 'added',
      subjectKey,
      title: targetItem.title,
      category: targetItem.category,
      targetItem,
      summary: newlyExcluded
        ? `New exclusion detected: ${targetItem.title}.`
        : newlyUnclear
          ? `New unclear requirement detected: ${targetItem.title}.`
          : `New confirmed requirement detected: ${targetItem.title}.`,
      newlyConfirmed,
      newlyUnclear,
      newlyExcluded,
      requiresReview: newlyUnclear,
    };
    entries.push(entry);
    if (targetItem.domain) domainChangeEntries.push(entry);
    if (targetItem.parentId) relationshipChangeEntries.push(entry);
    if (targetItem.subsumedById) subsumptionChangeEntries.push(entry);
    if (isIntraDocContradiction(targetItem)) contradictionChangeEntries.push(entry);
  }

  // Track Missing gaps without ever treating them as confirmed scope or removed items
  const baseMissingTitles = new Set(
    baseVersion.items
      .filter((i) => i.label === 'Missing' && i.status !== 'removed')
      .map((i) => i.title)
  );
  const targetActiveCategories = new Set(
    targetActiveScope.map((i) => i.category)
  );
  const resolvedGaps = Array.from(baseMissingTitles).filter((gapTitle) => {
    const gapDef = GAPS.find((g) => g.title === gapTitle);
    return gapDef ? gapDef.covers.some((cat) => targetActiveCategories.has(cat)) : false;
  });
  const remainingGaps = targetVersion.items
    .filter((i) => i.label === 'Missing' && i.status !== 'removed')
    .map((i) => i.title);

  const added = entries.filter((e) => e.kind === 'added');
  const removed = entries.filter((e) => e.kind === 'removed');
  const changed = entries.filter((e) => e.kind === 'changed');
  const unchanged = entries.filter((e) => e.kind === 'unchanged');
  const notRepeated = entries.filter((e) => e.kind === 'not_repeated');
  const conflicts = entries.filter((e) => e.kind === 'conflict');
  const newlyConfirmed = entries.filter((e) => e.newlyConfirmed);
  const newlyUnclear = entries.filter((e) => e.newlyUnclear);
  const newlyExcluded = entries.filter((e) => e.newlyExcluded);
  const budgetChanges = entries.filter(
    (e) => e.kind !== 'unchanged' && e.kind !== 'not_repeated' && e.category === 'Budget'
  );
  const timelineChanges = entries.filter(
    (e) => e.kind !== 'unchanged' && e.kind !== 'not_repeated' && e.category === 'Timeline'
  );

  const unresolvedCount =
    conflicts.length +
    added.filter((e) => e.targetItem?.label === 'Unclear').length +
    changed.filter((e) => e.targetItem?.label === 'Unclear').length +
    notRepeated.filter((e) => e.baseItem?.label === 'Unclear').length;

  return {
    baseVersionNumber: baseVersion.versionNumber,
    targetVersionNumber: targetVersion.versionNumber,
    entries,
    added,
    removed,
    changed,
    unchanged,
    notRepeated,
    conflicts,
    newlyConfirmed,
    newlyUnclear,
    newlyExcluded,
    domainChanges: domainChangeEntries,
    relationshipChanges: relationshipChangeEntries,
    subsumptionChanges: subsumptionChangeEntries,
    contradictionChanges: contradictionChangeEntries,
    budgetChanges,
    timelineChanges,
    resolvedGaps,
    remainingGaps,
    counts: {
      added: added.length,
      changed: changed.length,
      notRepeated: notRepeated.length,
      conflicts: conflicts.length,
      unchanged: unchanged.length,
      removed: removed.length,
      unresolved: unresolvedCount,
      domainChanges: domainChangeEntries.length,
      relationshipChanges: relationshipChangeEntries.length,
      subsumptionChanges: subsumptionChangeEntries.length,
      contradictionChanges: contradictionChangeEntries.length,
      budgetChanges: budgetChanges.length,
      timelineChanges: timelineChanges.length,
    },
  };
}

export function buildReplyMergeProposal(
  currentItems: readonly ReviewItem[],
  currentVersionNumber: number,
  replyVersion: ProjectVersion,
  replyText: string
): PendingReplyProposal {
  const activeBaseline = createImmutableVersion({
    id: `baseline-${currentVersionNumber}`,
    versionNumber: currentVersionNumber,
    sourceText: '',
    origin: 'initial_request',
    items: currentItems,
  });

  const diff = compareVersions(activeBaseline, replyVersion);
  const changes: ProposedReplyChange[] = [];

  for (const entry of diff.entries) {
    if (entry.kind === 'unchanged') continue;

    if (entry.kind === 'conflict') {
      changes.push({
        id: `prop-${entry.id}`,
        entry,
        approved: false,
        protectsManualEdit: Boolean(entry.baseItem?.edited),
        protectsAcceptedItem: entry.baseItem?.status === 'accepted',
        conflictResolution: 'unresolved',
      });
      continue;
    }

    if (entry.kind === 'changed') {
      const protectsManualEdit = Boolean(entry.baseItem?.edited);
      const protectsAcceptedItem =
        entry.baseItem?.status === 'accepted' &&
        entry.baseItem?.label === 'Confirmed' &&
        entry.targetItem?.label !== 'Confirmed';

      changes.push({
        id: `prop-${entry.id}`,
        entry,
        approved: !protectsManualEdit && !protectsAcceptedItem,
        protectsManualEdit,
        protectsAcceptedItem,
        conflictResolution: 'keep_existing',
      });
      continue;
    }

    if (entry.kind === 'added') {
      changes.push({
        id: `prop-${entry.id}`,
        entry,
        approved: true,
        protectsManualEdit: false,
        protectsAcceptedItem: false,
        conflictResolution: 'use_reply',
      });
      continue;
    }

    if (entry.kind === 'not_repeated') {
      changes.push({
        id: `prop-${entry.id}`,
        entry,
        approved: true, // Preserves existing item safely
        protectsManualEdit: Boolean(entry.baseItem?.edited),
        protectsAcceptedItem: entry.baseItem?.status === 'accepted',
        conflictResolution: 'keep_existing',
      });
    }
  }

  return {
    id: `proposal-${replyVersion.versionNumber}-${Date.now()}`,
    createdAt: replyVersion.createdAt,
    targetVersionId: replyVersion.id,
    targetVersionNumber: replyVersion.versionNumber,
    replyText,
    diff,
    changes,
  };
}

export type AnalyzeClientReplyResult =
  | {
      ok: true;
      nextProject: ScopeProject;
      newVersion: ProjectVersion;
      proposal: PendingReplyProposal;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Analyses a pasted client reply using the existing rule-based analyse() engine,
 * records a new immutable ProjectVersion snapshot, and attaches a pending proposal
 * without overwriting the active project review items, original text, or brief.
 */
export function analyzeClientReply(
  project: ScopeProject,
  replyText: string
): AnalyzeClientReplyResult {
  const trimmed = typeof replyText === 'string' ? replyText.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      error: 'Paste a client reply before running re-analysis.',
    };
  }

  if (replyText.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Client reply is ${replyText.length.toLocaleString()} characters. Please keep input under ${MAX_INPUT_CHARS.toLocaleString()} characters.`,
    };
  }

  const existingVersions = getProjectVersions(project);
  const nextVersionNumber =
    existingVersions.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;

  // Reuse the existing deterministic rule engine directly
  const engineItems = analyse(replyText);
  const replyReviewItems = toReviewItems(engineItems, {
    sourceOrigin: 'client_reply',
    sourceVersionNumber: nextVersionNumber,
    idPrefix: `v${nextVersionNumber}`,
  });

  const newVersion = createImmutableVersion({
    versionNumber: nextVersionNumber,
    sourceText: replyText,
    origin: 'client_reply',
    description: `Client reply #${nextVersionNumber - 1}`,
    items: replyReviewItems,
    vagueResolutions: project.vagueResolutions,
  });

  const proposal = buildReplyMergeProposal(
    project.reviewItems,
    existingVersions[existingVersions.length - 1]?.versionNumber ?? 1,
    newVersion,
    replyText
  );

  // Do NOT overwrite project.reviewItems, project.rawInput, project.analysedText, or manualBriefText
  const nextProject: ScopeProject = {
    ...project,
    updatedAt: new Date().toISOString(),
    versions: [...existingVersions, newVersion],
    pendingReplyProposal: proposal,
  };

  return {
    ok: true,
    nextProject,
    newVersion,
    proposal,
  };
}

export function setProposalChangeApproval(
  proposal: PendingReplyProposal,
  changeId: string,
  approved: boolean
): PendingReplyProposal {
  return {
    ...proposal,
    changes: proposal.changes.map((c) =>
      c.id === changeId ? { ...c, approved } : c
    ),
  };
}

export function setProposalConflictResolution(
  proposal: PendingReplyProposal,
  changeId: string,
  resolution: ConflictResolutionChoice
): PendingReplyProposal {
  return {
    ...proposal,
    changes: proposal.changes.map((c) =>
      c.id === changeId
        ? {
            ...c,
            conflictResolution: resolution,
            approved: resolution !== 'unresolved',
          }
        : c
    ),
  };
}

export function hasUnresolvedProposalConflicts(
  proposal: PendingReplyProposal | null | undefined
): boolean {
  if (!proposal) return false;
  return proposal.changes.some(
    (c) => c.entry.kind === 'conflict' && c.conflictResolution === 'unresolved'
  );
}

export type ApplyProposalResult =
  | { ok: true; nextProject: ScopeProject }
  | { ok: false; error: string };

/**
 * Applies user-approved reply changes to the active project while keeping all
 * historical versions immutable and preserving existing accepted/edited/exclusion items.
 */
export function applyApprovedReplyProposal(
  project: ScopeProject
): ApplyProposalResult {
  const proposal = project.pendingReplyProposal;
  if (!proposal) {
    return { ok: false, error: 'There is no pending client reply update to apply.' };
  }

  if (hasUnresolvedProposalConflicts(proposal)) {
    return {
      ok: false,
      error:
        'Please resolve all conflicting requirements before applying changes to your project.',
    };
  }

  const nextItems = cloneReviewItems(project.reviewItems);
  const nextResolutions = cloneVagueResolutions(project.vagueResolutions);

  const findItemIndexByBase = (baseItem?: ReviewItem): number => {
    if (!baseItem) return -1;
    const byId = nextItems.findIndex((item) => item.id === baseItem.id);
    if (byId !== -1) return byId;
    return nextItems.findIndex(
      (item) =>
        item.status !== 'removed' &&
        item.label !== 'Missing' &&
        getSemanticSubjectKey(item) === getSemanticSubjectKey(baseItem)
    );
  };

  const replyIdToMergedId = new Map<string, string>();
  const supersededIds = new Set<string>();

  // Clear notRepeated flags on items that WERE repeated unchanged in the reply
  for (const unchangedEntry of proposal.diff.unchanged) {
    const idx = findItemIndexByBase(unchangedEntry.baseItem);
    if (idx !== -1) {
      if (unchangedEntry.targetItem) {
        replyIdToMergedId.set(unchangedEntry.targetItem.id, nextItems[idx].id);
      }
      nextItems[idx] = {
        ...nextItems[idx],
        notRepeatedInLatestReply: false,
      };
    }
  }

  for (const change of proposal.changes) {
    const { entry } = change;

    if (entry.kind === 'not_repeated') {
      const idx = findItemIndexByBase(entry.baseItem);
      if (idx !== -1) {
        // Preserve accepted status, manual edits, exclusions, evidence, and vague resolutions
        nextItems[idx] = {
          ...nextItems[idx],
          notRepeatedInLatestReply: true,
        };
      }
      continue;
    }

    if (entry.kind === 'changed') {
      const idx = findItemIndexByBase(entry.baseItem);
      if (idx === -1 || !entry.targetItem) continue;

      if (!change.approved) {
        // User opted to keep existing accepted or manually edited item untouched
        continue;
      }

      const existing = nextItems[idx];
      const meaningChanged =
        existing.label !== entry.targetItem.label ||
        existing.category !== entry.targetItem.category;
      const clearedConflict =
        isIntraDocContradiction(existing) &&
        !isIntraDocContradiction(entry.targetItem);

      replyIdToMergedId.set(entry.targetItem.id, existing.id);

      const updatedItem: ReviewItem = {
        ...existing,
        title: entry.targetItem.title,
        category: entry.targetItem.category,
        label: entry.targetItem.label,
        evidence: entry.targetItem.evidence
          ? { ...entry.targetItem.evidence }
          : existing.evidence,
        note: entry.targetItem.note,
        domain: entry.targetItem.domain ?? existing.domain,
        modality: entry.targetItem.modality ?? existing.modality,
        ...(entry.targetItem.parentId ? { parentId: entry.targetItem.parentId } : {}),
        ...(entry.targetItem.subsumedById
          ? { subsumedById: entry.targetItem.subsumedById }
          : {}),
        // Never auto-accept a requirement whose label/category just changed
        status: meaningChanged ? 'pending' : existing.status,
        sourceOrigin: 'client_reply',
        sourceVersionNumber: proposal.targetVersionNumber,
        notRepeatedInLatestReply: false,
      };

      if (clearedConflict) {
        delete updatedItem.conflictWithIds;
      }

      nextItems[idx] = updatedItem;
      continue;
    }

    if (entry.kind === 'added') {
      if (!change.approved || !entry.targetItem) continue;

      replyIdToMergedId.set(entry.targetItem.id, entry.targetItem.id);
      nextItems.push({
        ...cloneReviewItem(entry.targetItem),
        // Never automatically accept newly detected requirements
        status: 'pending',
        sourceOrigin: 'client_reply',
        sourceVersionNumber: proposal.targetVersionNumber,
        notRepeatedInLatestReply: false,
      });
      continue;
    }

    if (entry.kind === 'conflict') {
      const idx = findItemIndexByBase(entry.baseItem);
      if (idx === -1) continue;
      const existing = nextItems[idx];

      if (change.conflictResolution === 'keep_existing') {
        continue;
      }

      if (change.conflictResolution === 'use_reply' && entry.targetItem) {
        if (
          replyIdToMergedId.has(entry.targetItem.id) &&
          replyIdToMergedId.get(entry.targetItem.id) !== existing.id
        ) {
          // Reply target already superseded an inclusion/exclusion twin; drop duplicate conflict partner
          supersededIds.add(existing.id);
        } else {
          replyIdToMergedId.set(entry.targetItem.id, existing.id);
          const replaced: ReviewItem = {
            ...cloneReviewItem(entry.targetItem),
            id: existing.id,
            status: 'pending',
            sourceOrigin: 'client_reply',
            sourceVersionNumber: proposal.targetVersionNumber,
            notRepeatedInLatestReply: false,
          };
          nextItems[idx] = replaced;
        }
      } else if (change.conflictResolution === 'mark_unclear') {
        const prevQuote = existing.evidence?.quote ?? existing.title;
        const replyQuote = entry.targetItem?.evidence?.quote ?? entry.targetItem?.title ?? '';
        nextItems[idx] = {
          ...existing,
          label: 'Unclear',
          modality: 'contradiction',
          status: 'pending',
          note: `Conflict flagged for review: previous "${prevQuote}" vs latest reply "${replyQuote}".`,
          notRepeatedInLatestReply: false,
        };
      }
    }
  }

  // Filter any superseded conflict twin and remap reply-scoped relationship IDs to merged IDs
  const remapMergedId = (id?: string): string | undefined => {
    if (!id) return undefined;
    return replyIdToMergedId.get(id) ?? id;
  };
  const remapMergedIds = (ids?: string[]): string[] | undefined => {
    if (!ids || ids.length === 0) return undefined;
    return Array.from(new Set(ids.map((id) => replyIdToMergedId.get(id) ?? id)));
  };

  const mergedWithRemappedIds = nextItems
    .filter((item) => !supersededIds.has(item.id))
    .map((item) => {
      const cloned = cloneItemWithRelationships(item);
      if (cloned.parentId) cloned.parentId = remapMergedId(cloned.parentId);
      if (cloned.childIds) cloned.childIds = remapMergedIds(cloned.childIds);
      if (cloned.subsumedById) cloned.subsumedById = remapMergedId(cloned.subsumedById);
      if (cloned.subsumesIds) cloned.subsumesIds = remapMergedIds(cloned.subsumesIds);
      if (cloned.conflictWithIds) cloned.conflictWithIds = remapMergedIds(cloned.conflictWithIds);
      return cloned;
    });

  // Reconcile Missing gap items against the updated active non-Missing items
  const activeNonMissing = mergedWithRemappedIds.filter(
    (item) => item.status !== 'removed' && item.label !== 'Missing'
  );

  // Re-evaluate parent-child & subsumption across merged active items while respecting edited items
  const resolvedActive = resolveRelationshipsAndSubsumption(activeNonMissing) as ReviewItem[];
  const resolvedById = new Map<string, ReviewItem>(resolvedActive.map((i) => [i.id, i]));
  const mergedRelinked = mergedWithRemappedIds.map((item) => {
    if (item.status === 'removed' || item.label === 'Missing') {
      return item;
    }
    if (item.edited) {
      return item;
    }
    return resolvedById.get(item.id) ?? item;
  });

  const existingMissingByTitle = new Map<string, ReviewItem>();
  for (const item of mergedRelinked) {
    if (item.label === 'Missing') {
      existingMissingByTitle.set(item.title, item);
    }
  }

  const reconciledWithoutMissing = mergedRelinked.filter((item) => item.label !== 'Missing');
  for (const gap of GAPS) {
    const isCovered = activeNonMissing.some((item) => gap.covers.includes(item.category));
    if (!isCovered) {
      const priorMissing = existingMissingByTitle.get(gap.title);
      if (priorMissing) {
        reconciledWithoutMissing.push(priorMissing);
      } else {
        reconciledWithoutMissing.push({
          id: `missing-${gap.title}`,
          category: gap.category,
          label: 'Missing',
          title: gap.title,
          note: 'Not mentioned',
          status: 'pending',
          originalTitle: gap.title,
          originalLabel: 'Missing',
        });
      }
    }
  }

  const normalizedFinalItems = normalizeReviewItemRelationships(reconciledWithoutMissing);

  const nextProject: ScopeProject = {
    ...project,
    updatedAt: new Date().toISOString(),
    reviewItems: normalizedFinalItems,
    vagueResolutions: nextResolutions,
    // Regenerate brief automatically from the approved merged state while preserving historical versions
    manualBriefText: null,
    pendingReplyProposal: null,
  };

  return { ok: true, nextProject };
}
