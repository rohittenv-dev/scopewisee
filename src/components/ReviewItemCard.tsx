import { useState } from 'react';
import { Check, Pencil, Quote, RotateCcw, Trash2, Undo2, X } from 'lucide-react';
import type { Category, Label } from '../engine/types';
import type { ReviewItem } from '../lib/briefBuilder';
import { getDomainDisplayLabel } from '../lib/itemRelationships';
import type { VagueTermResolution } from '../lib/vagueTermTranslator';
import { StatusTag } from './StatusTag';
import { VagueTermTranslator } from './VagueTermTranslator';

const CATEGORIES: Category[] = [
  'Deliverable',
  'Pages',
  'Feature',
  'Exclusion',
  'Style',
  'Timeline',
  'Budget',
  'Content owner',
  'Definition of done',
];

const LABELS: Label[] = ['Confirmed', 'Unclear', 'Missing'];

interface ReviewItemCardProps {
  item: ReviewItem;
  isSelected: boolean;
  onSelect: () => void;
  onToggleAccept: () => void;
  onSaveEdit: (updates: {
    title: string;
    category: Category;
    label: Label;
    note: string;
  }) => void;
  onRemove: () => void;
  onRestore: () => void;
  vagueResolution?: VagueTermResolution;
  onSelectVagueOption?: (originalTerm: string, optionId: string) => void;
  onSaveCustomVagueInterpretation?: (originalTerm: string, customText: string) => void;
  onClearVagueInterpretation?: () => void;
  parentTitle?: string;
  subsumedByTitle?: string;
  subsumesTitles?: string[];
  conflictTitles?: string[];
}

function selectedCardAccent(item: ReviewItem): string {
  if (item.category === 'Exclusion' && item.label === 'Confirmed') {
    return 'border-l-4 border-l-slate-600 ring-1 ring-[#4F46E5]/20 bg-slate-50/40';
  }
  if (item.label === 'Confirmed') {
    return 'border-l-4 border-l-emerald-600 ring-1 ring-emerald-500/20 bg-emerald-50/25';
  }
  if (item.label === 'Unclear') {
    return 'border-l-4 border-l-amber-500 ring-1 ring-amber-500/20 bg-amber-50/25';
  }
  return 'border-l-4 border-l-red-600 ring-1 ring-red-500/20 bg-red-50/25';
}

export function ReviewItemCard({
  item,
  isSelected,
  onSelect,
  onToggleAccept,
  onSaveEdit,
  onRemove,
  onRestore,
  vagueResolution,
  onSelectVagueOption,
  onSaveCustomVagueInterpretation,
  onClearVagueInterpretation,
  parentTitle,
  subsumedByTitle,
  subsumesTitles,
  conflictTitles,
}: ReviewItemCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(item.title);
  const [draftCategory, setDraftCategory] = useState<Category>(item.category);
  const [draftLabel, setDraftLabel] = useState<Label>(item.label);
  const [draftNote, setDraftNote] = useState(item.note ?? '');

  const startEdit = () => {
    setDraftTitle(item.title);
    setDraftCategory(item.category);
    setDraftLabel(item.label);
    setDraftNote(item.note ?? '');
    setIsEditing(true);
    onSelect();
  };

  const cancelEdit = () => {
    setIsEditing(false);
  };

  const handleSubmitEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = draftTitle.trim();
    if (!trimmedTitle) return;
    onSaveEdit({
      title: trimmedTitle,
      category: draftCategory,
      label: draftLabel,
      note: draftNote.trim(),
    });
    setIsEditing(false);
  };

  const isAccepted = item.status === 'accepted';
  const isRemoved = item.status === 'removed';
  const domainLabel = getDomainDisplayLabel(item.domain);
  const isContradiction =
    item.modality === 'contradiction' || (conflictTitles?.length ?? 0) > 0;

  if (isEditing) {
    return (
      <form
        onSubmit={handleSubmitEdit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            cancelEdit();
          }
        }}
        className={`rounded-xl border border-[#E7EAF0] bg-white p-4 shadow-xs transition-colors duration-150 sm:p-5 ${selectedCardAccent(
          item
        )}`}
      >
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#101828]">Edit requirement item</span>
          <button
            type="button"
            onClick={cancelEdit}
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancel</span>
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor={`edit-title-${item.id}`}
              className="mb-1 block text-xs font-medium text-[#344054]"
            >
              Item title
            </label>
            <input
              id={`edit-title-${item.id}`}
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              required
              className="w-full rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-sm text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
            />
          </div>

          <div>
            <label
              htmlFor={`edit-label-${item.id}`}
              className="mb-1 block text-xs font-medium text-[#344054]"
            >
              Status label
            </label>
            <select
              id={`edit-label-${item.id}`}
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value as Label)}
              className="w-full rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-sm text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
            >
              {LABELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={`edit-category-${item.id}`}
              className="mb-1 block text-xs font-medium text-[#344054]"
            >
              Category
            </label>
            <select
              id={`edit-category-${item.id}`}
              value={draftCategory}
              onChange={(e) => setDraftCategory(e.target.value as Category)}
              className="w-full rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-sm text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor={`edit-note-${item.id}`}
              className="mb-1 block text-xs font-medium text-[#344054]"
            >
              Clarification note (optional)
            </label>
            <input
              id={`edit-note-${item.id}`}
              type="text"
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              placeholder="Add verified detail or reason for review..."
              className="w-full rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
            />
          </div>
        </div>

        {item.label !== 'Confirmed' && draftLabel === 'Confirmed' && (
          <p className="mt-2.5 text-xs text-amber-700">
            Only mark an item <strong>Confirmed</strong> if the client explicitly verified it — never present assumptions as facts.
          </p>
        )}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={cancelEdit}
            className="min-h-10 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-1.5 text-xs font-medium text-[#344054] transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="min-h-10 rounded-lg bg-[#4F46E5] px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            Save changes
          </button>
        </div>
      </form>
    );
  }

  return (
    <div
      className={`rounded-xl border border-[#E7EAF0] shadow-xs transition-all duration-150 ${
        isSelected
          ? selectedCardAccent(item)
          : 'bg-white hover:border-slate-300'
      }`}
    >
      <div className="p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <button
            type="button"
            onClick={onSelect}
            aria-pressed={isSelected}
            className="flex-1 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <div className="flex flex-wrap items-center gap-2">
              <StatusTag label={item.label} category={item.category} />
              <span className="text-xs font-medium text-[#667085]">
                {item.category}
              </span>
              {isAccepted && !isRemoved && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-[#4F46E5]/10 px-2 py-0.5 text-xs font-semibold text-[#4F46E5]">
                    <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
                    <span>Accepted</span>
                  </span>
                </>
              )}
              {item.edited && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs text-[#667085]">Edited</span>
                </>
              )}
              {item.sourceOrigin === 'client_reply' && (
                <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-[#4F46E5]">
                  Reply v{item.sourceVersionNumber ?? 2}
                </span>
              )}
              {item.notRepeatedInLatestReply && (
                <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  Not repeated in latest reply
                </span>
              )}
              {domainLabel && (
                <span className="rounded border border-[#E7EAF0] bg-[#F5F7FB] px-2 py-0.5 text-[11px] font-medium text-[#475467]">
                  {domainLabel}
                </span>
              )}
              {isContradiction && (
                <span className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                  Contradiction
                </span>
              )}
              {subsumedByTitle && (
                <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-[#475467]">
                  Covered by: {subsumedByTitle}
                </span>
              )}
            </div>

            <h3 className="mt-2.5 text-sm font-semibold text-[#101828]">
              {item.title}
            </h3>

            {(parentTitle || (subsumesTitles && subsumesTitles.length > 0) || (conflictTitles && conflictTitles.length > 0)) && (
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#667085]">
                {parentTitle && (
                  <span>
                    <strong className="font-medium text-[#475467]">Part of:</strong> {parentTitle}
                  </span>
                )}
                {subsumesTitles && subsumesTitles.length > 0 && (
                  <span>
                    <strong className="font-medium text-[#475467]">Covers generic:</strong>{' '}
                    {subsumesTitles.join(', ')}
                  </span>
                )}
                {conflictTitles && conflictTitles.length > 0 && (
                  <span className="text-red-700">
                    <strong className="font-semibold">Conflicts with:</strong>{' '}
                    {conflictTitles.join(', ')}
                  </span>
                )}
              </div>
            )}

            {item.evidence ? (
              <div className="mt-2.5 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB]/80 px-3 py-2.5 text-xs">
                <div className="flex items-start gap-2">
                  <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#667085]" aria-hidden="true" />
                  <div className="min-w-0 space-y-1">
                    <div className="font-mono font-medium text-[#101828]">
                      &ldquo;{item.evidence.quote}&rdquo;
                    </div>
                    {item.evidence.sentence && (
                      <p className="text-[#667085] leading-relaxed">
                        <span className="font-medium text-[#475467]">Full sentence:</span>{' '}
                        &ldquo;{item.evidence.sentence}&rdquo;
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-[#667085]">
                Not mentioned in the pasted request.
              </p>
            )}

            {item.note && (
              <p className="mt-2 text-xs text-[#667085]">
                <span className="font-medium text-[#475467]">Note:</span> {item.note}
              </p>
            )}
          </button>

          <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
            {isRemoved ? (
              <button
                type="button"
                onClick={onRestore}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-medium text-[#101828] transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restore</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onToggleAccept}
                  aria-pressed={isAccepted}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0 ${
                    isAccepted
                      ? 'border-[#4F46E5]/30 bg-[#4F46E5]/10 text-[#4F46E5] hover:bg-[#4F46E5]/15'
                      : 'border-[#4F46E5] bg-[#4F46E5] text-white shadow-xs hover:bg-[#4338CA]'
                  }`}
                >
                  {isAccepted ? (
                    <>
                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Undo accept</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Accept</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={startEdit}
                  aria-label={`Edit ${item.title}`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </button>

                <button
                  type="button"
                  onClick={onRemove}
                  aria-label={`Remove ${item.title}`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#667085] transition-colors duration-150 hover:border-red-200 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">Remove</span>
                </button>
              </>
            )}
          </div>
        </div>

        {!isRemoved &&
          onSelectVagueOption &&
          onSaveCustomVagueInterpretation &&
          onClearVagueInterpretation && (
            <VagueTermTranslator
              item={item}
              resolution={vagueResolution}
              onSelectOption={onSelectVagueOption}
              onSaveCustom={onSaveCustomVagueInterpretation}
              onClear={onClearVagueInterpretation}
            />
          )}
      </div>
    </div>
  );
}
