import { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, FileSearch } from 'lucide-react';
import type { ReviewItem } from '../lib/briefBuilder';

interface OriginalTextViewProps {
  text: string;
  items: ReviewItem[];
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
  isTruncated?: boolean;
}

interface TextSegment {
  start: number;
  end: number;
  text: string;
  coveringItems: ReviewItem[];
}

export function OriginalTextView({
  text,
  items,
  selectedItemId,
  onSelectItem,
  isTruncated = false,
}: OriginalTextViewProps) {
  const activeMarkRef = useRef<HTMLButtonElement | null>(null);

  const evidenceItems = useMemo(
    () =>
      items.filter(
        (item) =>
          item.status !== 'removed' &&
          item.evidence !== undefined &&
          item.evidence.end > item.evidence.start &&
          item.sourceOrigin !== 'client_reply'
      ),
    [items]
  );

  const segments = useMemo<TextSegment[]>(() => {
    if (!text) return [];
    const boundaries = new Set<number>([0, text.length]);
    for (const item of evidenceItems) {
      const start = Math.max(0, Math.min(text.length, item.evidence!.start));
      const end = Math.max(0, Math.min(text.length, item.evidence!.end));
      boundaries.add(start);
      boundaries.add(end);
    }

    const sorted = Array.from(boundaries).sort((a, b) => a - b);
    const result: TextSegment[] = [];

    for (let i = 0; i < sorted.length - 1; i++) {
      const start = sorted[i];
      const end = sorted[i + 1];
      if (start >= end) continue;
      const coveringItems = evidenceItems.filter(
        (item) => item.evidence!.start <= start && item.evidence!.end >= end
      );
      result.push({
        start,
        end,
        text: text.slice(start, end),
        coveringItems,
      });
    }
    return result;
  }, [text, evidenceItems]);

  useEffect(() => {
    if (selectedItemId && activeMarkRef.current) {
      activeMarkRef.current.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  }, [selectedItemId]);

  const selectedItem = items.find((i) => i.id === selectedItemId) ?? null;

  let hasAttachedRef = false;

  const handleSegmentClick = (covering: ReviewItem[]) => {
    if (covering.length === 0) return;
    if (covering.length === 1) {
      onSelectItem(covering[0].id);
      return;
    }
    const currentIndex = covering.findIndex((i) => i.id === selectedItemId);
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % covering.length;
    onSelectItem(covering[nextIndex].id);
  };

  return (
    <section
      aria-labelledby="original-text-heading"
      className="flex flex-col rounded-xl border border-[#E7EAF0] bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EAF0] px-5 py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F7FB] text-[#4F46E5]">
            <FileSearch className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2
              id="original-text-heading"
              className="text-sm font-semibold text-[#101828]"
            >
              Original Client Request
            </h2>
            <p className="text-xs text-[#667085]">
              Click any highlighted phrase or requirement card to compare.
            </p>
          </div>
        </div>
        <span className="rounded-md bg-[#F5F7FB] px-2 py-1 font-mono text-xs font-medium text-[#667085] tabular-nums">
          {text.length.toLocaleString()} chars
        </span>
      </div>

      {isTruncated && (
        <div
          role="note"
          className="flex items-start gap-2 border-b border-amber-200 bg-amber-50/80 px-5 py-2.5 text-xs leading-relaxed text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
          <span>
            This imported email exceeded 30,000 characters, so only the first 30,000 characters were imported and analyzed.
          </span>
        </div>
      )}

      <div className="max-h-[520px] overflow-y-auto px-5 py-5">
        <div className="whitespace-pre-wrap break-words text-[15px] leading-8 text-[#101828]">
          {segments.map((seg) => {
            if (seg.coveringItems.length === 0) {
              return <span key={`${seg.start}-${seg.end}`}>{seg.text}</span>;
            }

            const isSelected = seg.coveringItems.some((i) => i.id === selectedItemId);
            const primary =
              seg.coveringItems.find((i) => i.id === selectedItemId) ??
              seg.coveringItems.find((i) => i.label === 'Unclear') ??
              seg.coveringItems[0];

            let markerClass =
              'bg-emerald-50 text-emerald-950 border-b-2 border-emerald-500/70 hover:bg-emerald-100';
            let selectedMarkerClass =
              'bg-emerald-200/80 text-emerald-950 border-b-2 border-emerald-700 ring-2 ring-[#4F46E5] ring-offset-1 font-medium';

            if (primary.category === 'Exclusion') {
              markerClass =
                'bg-slate-100 text-slate-900 border-b-2 border-slate-500/70 hover:bg-slate-200';
              selectedMarkerClass =
                'bg-slate-200 text-slate-950 border-b-2 border-slate-700 ring-2 ring-[#4F46E5] ring-offset-1 font-medium';
            } else if (primary.label === 'Unclear') {
              markerClass =
                'bg-amber-50 text-amber-950 border-b-2 border-amber-500/75 hover:bg-amber-100';
              selectedMarkerClass =
                'bg-amber-200/80 text-amber-950 border-b-2 border-amber-700 ring-2 ring-[#4F46E5] ring-offset-1 font-medium';
            } else if (primary.label === 'Missing') {
              markerClass =
                'bg-red-50 text-red-950 border-b-2 border-red-500/70 hover:bg-red-100';
              selectedMarkerClass =
                'bg-red-200/80 text-red-950 border-b-2 border-red-700 ring-2 ring-[#4F46E5] ring-offset-1 font-medium';
            }

            const attachRef = isSelected && !hasAttachedRef;
            if (attachRef) {
              hasAttachedRef = true;
            }

            const titles = seg.coveringItems.map((i) => `${i.label}: ${i.title}`).join(' · ');

            return (
              <button
                key={`${seg.start}-${seg.end}`}
                ref={attachRef ? activeMarkRef : undefined}
                type="button"
                onClick={() => handleSegmentClick(seg.coveringItems)}
                title={titles}
                aria-pressed={isSelected}
                className={`inline cursor-pointer rounded-[3px] px-1 py-0.5 text-left transition-colors duration-150 box-decoration-clone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                  isSelected ? selectedMarkerClass : markerClass
                }`}
              >
                {seg.text}
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-[#E7EAF0] bg-[#F5F7FB]/70 px-5 py-3 text-xs text-[#667085] rounded-b-xl">
        {selectedItem ? (
          selectedItem.sourceOrigin === 'client_reply' ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                Selected <strong className="font-semibold text-[#101828]">{selectedItem.title}</strong>
                <span aria-hidden="true"> · </span>
                <span>
                  From Client Reply v{selectedItem.sourceVersionNumber ?? 2}:{' '}
                </span>
                {selectedItem.evidence?.quote && (
                  <span className="font-mono text-[#101828]">
                    &ldquo;{selectedItem.evidence.quote}&rdquo;
                  </span>
                )}
              </span>
            </div>
          ) : selectedItem.evidence ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                Selected <strong className="font-semibold text-[#101828]">{selectedItem.title}</strong>
                <span aria-hidden="true"> · </span>
                <span className="font-mono text-[#101828]">
                  &ldquo;{selectedItem.evidence.quote}&rdquo;
                </span>
              </span>
              <span className="font-mono text-[#667085] tabular-nums shrink-0">
                chars {selectedItem.evidence.start}–{selectedItem.evidence.end}
              </span>
            </div>
          ) : (
            <span>
              <strong className="font-semibold text-[#101828]">{selectedItem.title}</strong> is marked{' '}
              <strong className="font-semibold text-red-700">Missing</strong> — no quote exists in the pasted text.
            </span>
          )
        ) : (
          <span>
            Highlighted text matches exact slices from the local rules engine.
          </span>
        )}
      </div>
    </section>
  );
}
