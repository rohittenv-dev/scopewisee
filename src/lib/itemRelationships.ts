import { DOMAIN_LABELS, type ProjectDomain } from '../engine/domainDetector';
import type { Category, Item, Label } from '../engine/types';
import type { ReviewItem } from './briefBuilder';

function normTitle(title: string): string {
  return title
    .replace(/^excluded:\s*/i, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function getDomainDisplayLabel(domain?: string): string | null {
  if (!domain) return null;
  if (domain in DOMAIN_LABELS) {
    return DOMAIN_LABELS[domain as ProjectDomain];
  }
  return domain;
}

export function getActiveDomainLabels(items: readonly ReviewItem[]): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const item of items) {
    if (item.status === 'removed') continue;
    const label = getDomainDisplayLabel(item.domain);
    if (label && !seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels;
}

/**
 * Deep-clones an Item or ReviewItem including relationship arrays.
 */
export function cloneItemWithRelationships<T extends Item>(item: T): T {
  return {
    ...item,
    ...(item.evidence ? { evidence: { ...item.evidence } } : {}),
    ...(item.childIds ? { childIds: [...item.childIds] } : {}),
    ...(item.conflictWithIds ? { conflictWithIds: [...item.conflictWithIds] } : {}),
    ...(item.subsumesIds ? { subsumesIds: [...item.subsumesIds] } : {}),
  };
}

/**
 * Remaps all internal relationship IDs when an idPrefix is applied (e.g. "v2-").
 */
export function remapItemRelationshipIds(items: Item[], idPrefix?: string): Item[] {
  if (!idPrefix) {
    return items.map((item) => cloneItemWithRelationships(item));
  }
  const idMap = new Map<string, string>();
  for (const item of items) {
    idMap.set(item.id, `${idPrefix}-${item.id}`);
  }
  const mapId = (id?: string): string | undefined => {
    if (!id) return undefined;
    return idMap.get(id) ?? `${idPrefix}-${id}`;
  };
  const mapIds = (ids?: string[]): string[] | undefined => {
    if (!ids || ids.length === 0) return undefined;
    return ids.map((id) => idMap.get(id) ?? `${idPrefix}-${id}`);
  };

  return items.map((item) => ({
    ...cloneItemWithRelationships(item),
    id: idMap.get(item.id)!,
    ...(item.parentId ? { parentId: mapId(item.parentId) } : {}),
    ...(item.childIds ? { childIds: mapIds(item.childIds) } : {}),
    ...(item.subsumedById ? { subsumedById: mapId(item.subsumedById) } : {}),
    ...(item.subsumesIds ? { subsumesIds: mapIds(item.subsumesIds) } : {}),
    ...(item.conflictWithIds ? { conflictWithIds: mapIds(item.conflictWithIds) } : {}),
  }));
}

/**
 * Normalizes parent-child, subsumption, and contradiction relationships across items:
 * - Drops dangling references and self-references
 * - Breaks circular parentId and subsumedById chains
 * - Enforces reciprocal symmetry across parentId<->childIds, subsumedById<->subsumesIds, and conflictWithIds
 */
export function normalizeReviewItemRelationships<T extends Item>(items: readonly T[]): T[] {
  const cloned = items.map((item) => cloneItemWithRelationships(item));
  const byId = new Map<string, T>();
  for (const item of cloned) {
    byId.set(item.id, item);
  }

  // First pass: validate parentId & subsumedById chains, break cycles, populate reciprocals
  for (const item of cloned) {
    if (item.parentId) {
      if (item.parentId === item.id || !byId.has(item.parentId)) {
        delete item.parentId;
      } else {
        const seen = new Set<string>([item.id]);
        let cur: string | undefined = item.parentId;
        let hasCycle = false;
        while (cur) {
          if (seen.has(cur) || !byId.has(cur)) {
            hasCycle = true;
            break;
          }
          seen.add(cur);
          cur = byId.get(cur)?.parentId;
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
    }

    if (item.subsumedById) {
      if (item.subsumedById === item.id || !byId.has(item.subsumedById)) {
        delete item.subsumedById;
      } else {
        const seen = new Set<string>([item.id]);
        let cur: string | undefined = item.subsumedById;
        let hasCycle = false;
        while (cur) {
          if (seen.has(cur) || !byId.has(cur)) {
            hasCycle = true;
            break;
          }
          seen.add(cur);
          cur = byId.get(cur)?.subsumedById;
        }
        if (hasCycle) {
          delete item.subsumedById;
        } else {
          const specific = byId.get(item.subsumedById)!;
          const set = new Set(specific.subsumesIds ?? []);
          set.add(item.id);
          specific.subsumesIds = Array.from(set);
        }
      }
    }

    if (item.conflictWithIds) {
      const validConflicts: string[] = [];
      for (const cid of item.conflictWithIds) {
        if (cid === item.id || !byId.has(cid)) continue;
        validConflicts.push(cid);
        const peer = byId.get(cid)!;
        const peerSet = new Set(peer.conflictWithIds ?? []);
        peerSet.add(item.id);
        peer.conflictWithIds = Array.from(peerSet);
      }
      if (validConflicts.length > 0) {
        item.conflictWithIds = Array.from(new Set(validConflicts));
      } else {
        delete item.conflictWithIds;
      }
    }
  }

  // Second pass: reconstruct childIds/subsumesIds/conflictWithIds purely from validated links
  for (const item of cloned) {
    if (item.childIds) {
      item.childIds = item.childIds.filter(
        (cid) => cid !== item.id && byId.get(cid)?.parentId === item.id
      );
      if (item.childIds.length === 0) delete item.childIds;
    }

    if (item.subsumesIds) {
      item.subsumesIds = item.subsumesIds.filter(
        (gid) => gid !== item.id && byId.get(gid)?.subsumedById === item.id
      );
      if (item.subsumesIds.length === 0) delete item.subsumesIds;
    }

    if (item.conflictWithIds) {
      item.conflictWithIds = Array.from(
        new Set(item.conflictWithIds.filter((cid) => cid !== item.id && byId.has(cid)))
      );
      if (item.conflictWithIds.length === 0) delete item.conflictWithIds;
    }
  }

  return cloned;
}

export function buildActiveItemMap(items: readonly ReviewItem[]): Map<string, ReviewItem> {
  const map = new Map<string, ReviewItem>();
  for (const item of items) {
    if (item.status !== 'removed') {
      map.set(item.id, item);
    }
  }
  return map;
}

export function isParentChildPair(
  a: ReviewItem,
  b: ReviewItem,
  byId: Map<string, ReviewItem>
): boolean {
  let cur: ReviewItem | undefined = a;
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
}

export function getActiveSubsumer(
  item: ReviewItem,
  activeById: Map<string, ReviewItem>
): ReviewItem | undefined {
  if (!item.subsumedById) return undefined;
  const specific = activeById.get(item.subsumedById);
  if (!specific) return undefined;
  if (specific.label === 'Missing' || specific.category === 'Exclusion') return undefined;
  if (specific.modality === 'contradiction' || item.modality === 'contradiction') return undefined;
  if (isParentChildPair(item, specific, activeById)) return undefined;
  return specific;
}

export function getActiveSubsumedItems(
  item: ReviewItem,
  activeById: Map<string, ReviewItem>
): ReviewItem[] {
  if (!item.subsumesIds || item.subsumesIds.length === 0) return [];
  const result: ReviewItem[] = [];
  for (const gid of item.subsumesIds) {
    const generic = activeById.get(gid);
    if (!generic) continue;
    if (getActiveSubsumer(generic, activeById)?.id === item.id) {
      result.push(generic);
    }
  }
  return result;
}

export function getActiveParent(
  item: ReviewItem,
  activeById: Map<string, ReviewItem>
): ReviewItem | undefined {
  if (!item.parentId) return undefined;
  const parent = activeById.get(item.parentId);
  if (!parent || parent.label === 'Missing' || parent.category === 'Exclusion') {
    return undefined;
  }
  return parent;
}

export function getActiveConflicts(
  item: ReviewItem,
  activeById: Map<string, ReviewItem>
): ReviewItem[] {
  if (!item.conflictWithIds || item.conflictWithIds.length === 0) return [];
  const seen = new Set<string>();
  const conflicts: ReviewItem[] = [];
  for (const cid of item.conflictWithIds) {
    if (seen.has(cid)) continue;
    seen.add(cid);
    const peer = activeById.get(cid);
    if (peer) {
      conflicts.push(peer);
    }
  }
  return conflicts;
}

export function isItemContradictory(
  item: ReviewItem,
  activeById: Map<string, ReviewItem>
): boolean {
  return (
    item.modality === 'contradiction' ||
    getActiveConflicts(item, activeById).length > 0
  );
}

function isHierarchyEligibleCategory(category: Category): boolean {
  return category === 'Deliverable' || category === 'Pages' || category === 'Feature';
}

/**
 * Applies a manual requirement edit while preserving ID and original source evidence,
 * and safely revalidates/normalizes affected parent-child, subsumption, and conflict metadata.
 */
export function applyEditToReviewItems(
  items: readonly ReviewItem[],
  id: string,
  updates: { title: string; category: Category; label: Label; note: string }
): ReviewItem[] {
  const cloned = items.map((item) => cloneItemWithRelationships(item));
  const targetIdx = cloned.findIndex((i) => i.id === id);
  if (targetIdx === -1) return cloned;

  const prev = cloned[targetIdx];
  const titleChanged = normTitle(prev.title) !== normTitle(updates.title);
  const hierarchyIneligible =
    !isHierarchyEligibleCategory(updates.category) || updates.label === 'Missing';

  const updated: ReviewItem = {
    ...prev,
    title: updates.title,
    category: updates.category,
    label: updates.label,
    note: updates.note || undefined,
    edited: true,
  };

  if (hierarchyIneligible) {
    delete updated.parentId;
    delete updated.childIds;
    delete updated.subsumedById;
    delete updated.subsumesIds;
  } else if (titleChanged) {
    // Meaning changed: do not blindly retain stale subsumption equivalence
    delete updated.subsumedById;
    delete updated.subsumesIds;
  }

  if (updates.label === 'Missing') {
    delete updated.conflictWithIds;
    if (updated.modality === 'contradiction') {
      delete updated.modality;
    }
  } else if (
    updated.label === 'Confirmed' &&
    updated.modality &&
    updated.modality !== 'contradiction' &&
    updated.modality !== 'confirmed' &&
    updated.modality !== 'excluded'
  ) {
    updated.modality = updated.category === 'Exclusion' ? 'excluded' : 'confirmed';
  }

  cloned[targetIdx] = updated;

  // Clean up any neighbors whose back-pointers referenced the invalidated links on `updated`
  for (const item of cloned) {
    if (item.id === updated.id) continue;
    if (hierarchyIneligible && item.parentId === updated.id) {
      delete item.parentId;
    }
    if ((hierarchyIneligible || titleChanged) && item.subsumedById === updated.id) {
      delete item.subsumedById;
    }
    if (updates.label === 'Missing' && item.conflictWithIds) {
      item.conflictWithIds = item.conflictWithIds.filter((cid) => cid !== updated.id);
      if (item.conflictWithIds.length === 0) delete item.conflictWithIds;
    }
  }

  return normalizeReviewItemRelationships(cloned);
}

/**
 * Marks an item removed without deleting it (preserving Restore), while ensuring active
 * relationship views never treat removed items as active parents/subsumers/conflicts.
 */
export function removeReviewItemSafely(
  items: readonly ReviewItem[],
  id: string
): ReviewItem[] {
  return items.map((item) =>
    item.id === id ? { ...cloneItemWithRelationships(item), status: 'removed' } : cloneItemWithRelationships(item)
  );
}

/**
 * Permanently deletes an item and normalizes all reciprocal links so no dangling IDs remain.
 */
export function deleteReviewItemAndNormalize(
  items: readonly ReviewItem[],
  id: string
): ReviewItem[] {
  return normalizeReviewItemRelationships(
    items.filter((item) => item.id !== id)
  );
}
