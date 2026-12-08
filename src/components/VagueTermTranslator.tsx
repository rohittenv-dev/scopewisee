import { useState } from 'react';
import { Check, HelpCircle, RotateCcw, Sparkles } from 'lucide-react';
import type { ReviewItem } from '../lib/briefBuilder';
import {
  getSuggestionsForItem,
  SELECTED_INTERPRETATION_BADGE,
  WORKING_ASSUMPTION_EXPLANATION,
  type VagueTermResolution,
} from '../lib/vagueTermTranslator';

interface VagueTermTranslatorProps {
  item: ReviewItem;
  resolution?: VagueTermResolution;
  onSelectOption: (originalTerm: string, optionId: string) => void;
  onSaveCustom: (originalTerm: string, customText: string) => void;
  onClear: () => void;
}

export function VagueTermTranslator({
  item,
  resolution,
  onSelectOption,
  onSaveCustom,
  onClear,
}: VagueTermTranslatorProps) {
  const suggestionMatch =
    item.label === 'Unclear' ? getSuggestionsForItem(item) : null;

  const [customDraft, setCustomDraft] = useState(
    resolution?.customInterpretation ?? ''
  );
  const [showCustomInput, setShowCustomInput] = useState(false);

  if (!suggestionMatch) {
    return null;
  }

  const { originalTerm, group } = suggestionMatch;
  const isSelected = resolution?.status === 'selected';
  const isCustomActive = isSelected && Boolean(resolution?.customInterpretation);

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customDraft.trim();
    if (!trimmed) return;
    onSaveCustom(originalTerm, trimmed);
    setShowCustomInput(false);
  };

  return (
    <div
      className="mt-3 rounded-lg border border-amber-200/90 bg-amber-50/50 p-3.5 text-xs"
      aria-label={`Vague-term translator for ${originalTerm}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-amber-950">
            <Sparkles className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
            <span>Vague-Term Translator</span>
          </span>
          <span className="rounded border border-amber-300/80 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-amber-900">
            Word: &ldquo;{originalTerm}&rdquo;
          </span>
          {item.evidence?.quote && (
            <span className="text-[11px] text-[#667085]">
              Quote: <span className="font-mono text-[#101828]">&ldquo;{item.evidence.quote}&rdquo;</span>
            </span>
          )}
        </div>

        {isSelected && (
          <button
            type="button"
            onClick={() => {
              onClear();
              setCustomDraft('');
            }}
            className="inline-flex min-h-7 items-center gap-1 rounded-md border border-[#E7EAF0] bg-white px-2 py-1 text-[11px] font-medium text-[#475467] transition-colors hover:bg-[#F5F7FB] hover:text-[#101828] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Leave unresolved</span>
          </button>
        )}
      </div>

      <p className="mt-1.5 text-[11px] leading-relaxed text-[#475467]">
        Suggested meanings to clarify what the client might intend. Pick a working interpretation or enter your own — it remains <strong>Unclear</strong> until the client confirms.
      </p>

      {/* 2–3 Selectable Interpretation Cards */}
      <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
        {group.options.map((option) => {
          const active =
            isSelected && resolution?.selectedOptionId === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => onSelectOption(originalTerm, option.id)}
              aria-pressed={active}
              className={`flex flex-col justify-between rounded-lg border p-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                active
                  ? 'border-[#4F46E5] bg-white ring-1 ring-[#4F46E5]/30 shadow-xs'
                  : 'border-[#E7EAF0] bg-white hover:border-amber-300 hover:bg-amber-50/30'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-semibold text-[#101828]">
                    {option.label}
                  </span>
                  {active && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#667085]">
                  {option.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Custom Interpretation Toggle & Form */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        {!showCustomInput ? (
          <button
            type="button"
            onClick={() => {
              setCustomDraft(resolution?.customInterpretation ?? '');
              setShowCustomInput(true);
            }}
            className="inline-flex min-h-7 items-center gap-1 rounded-md border border-[#E7EAF0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#344054] transition-colors hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <span>
              {isCustomActive
                ? 'Edit custom interpretation'
                : 'Enter custom interpretation'}
            </span>
          </button>
        ) : (
          <form
            onSubmit={handleCustomSubmit}
            className="flex w-full flex-col gap-2 sm:flex-row sm:items-center"
          >
            <label htmlFor={`custom-interp-${item.id}`} className="sr-only">
              Custom interpretation for {originalTerm}
            </label>
            <input
              id={`custom-interp-${item.id}`}
              type="text"
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
              placeholder={`e.g. Specific meaning for "${originalTerm}"...`}
              className="flex-1 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
            />
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                className="min-h-8 rounded-lg bg-[#4F46E5] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                Save interpretation
              </button>
              <button
                type="button"
                onClick={() => setShowCustomInput(false)}
                className="min-h-8 rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#475467] hover:bg-[#F5F7FB]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {!isSelected && !showCustomInput && (
          <span className="text-[11px] font-medium text-amber-800">
            Status: Unresolved (awaiting clarification)
          </span>
        )}
      </div>

      {/* Selected Working Assumption Safeguard Banner */}
      {isSelected && (
        <div className="mt-2.5 rounded-lg border border-[#4F46E5]/25 bg-white px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <HelpCircle
              className="h-3.5 w-3.5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
              {SELECTED_INTERPRETATION_BADGE}
            </span>
          </div>
          <p className="mt-1.5 text-xs font-medium text-[#101828]">
            {resolution?.customInterpretation || resolution?.selectedDescription}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-[#667085]">
            {WORKING_ASSUMPTION_EXPLANATION}
          </p>
        </div>
      )}
    </div>
  );
}
