import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  FileDown,
  HelpCircle,
  Loader2,
  Pencil,
  RefreshCw,
  Square,
} from 'lucide-react';
import type { ChecklistItem, ClientQuestion, ReviewItem } from '../lib/briefBuilder';
import {
  buildActiveItemMap,
  getActiveDomainLabels,
  getActiveSubsumer,
  isItemContradictory,
} from '../lib/itemRelationships';
import { SectionHeader } from './SectionHeader';

interface BriefOutputPanelProps {
  mode: 'brief' | 'questions';
  items?: ReviewItem[];
  briefText: string;
  isBriefManuallyEdited: boolean;
  onChangeBriefText: (next: string) => void;
  onResetBriefText: () => void;
  deliverables: ChecklistItem[];
  exclusions: ChecklistItem[];
  onToggleChecklistItem: (id: string) => void;
  questions: ClientQuestion[];
  onUpdateQuestion: (itemId: string, nextQuestion: string) => void;
  onCopyAll: () => void;
  onCopyQuestionsOnly: () => void;
  onDownloadPdf?: () => void;
  pdfDownloadStatus?: 'idle' | 'generating' | 'downloaded' | 'error';
  onGoToQuestions?: () => void;
  copyState: 'idle' | 'all' | 'questions';
}

export function BriefOutputPanel({
  mode,
  items = [],
  briefText,
  isBriefManuallyEdited,
  onChangeBriefText,
  onResetBriefText,
  deliverables,
  exclusions,
  onToggleChecklistItem,
  questions,
  onUpdateQuestion,
  onCopyAll,
  onCopyQuestionsOnly,
  onDownloadPdf,
  pdfDownloadStatus = 'idle',
  onGoToQuestions,
  copyState,
}: BriefOutputPanelProps) {
  const isGeneratingPdf = pdfDownloadStatus === 'generating';
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionDraft, setQuestionDraft] = useState('');

  const startEditingQuestion = (q: ClientQuestion) => {
    setEditingQuestionId(q.itemId);
    setQuestionDraft(q.question);
  };

  const saveQuestion = (itemId: string) => {
    const trimmed = questionDraft.trim();
    if (trimmed) {
      onUpdateQuestion(itemId, trimmed);
    }
    setEditingQuestionId(null);
  };

  const grouped = useMemo(() => {
    const active = items.filter((i) => i.status !== 'removed');
    const activeById = buildActiveItemMap(items);
    const confirmedAll = active.filter(
      (i) => i.label === 'Confirmed' && i.category !== 'Exclusion'
    );
    const unclearAll = active.filter((i) => i.label === 'Unclear');
    return {
      domains: getActiveDomainLabels(items),
      activeById,
      confirmed: confirmedAll.filter((i) => {
        const sub = getActiveSubsumer(i, activeById);
        return !(sub && sub.label === 'Confirmed' && sub.category !== 'Exclusion');
      }),
      exclusions: active.filter((i) => i.label === 'Confirmed' && i.category === 'Exclusion'),
      unclear: unclearAll.filter((i) => {
        const sub = getActiveSubsumer(i, activeById);
        return !(sub && sub.label === 'Unclear');
      }),
      missing: active.filter((i) => i.label === 'Missing'),
    };
  }, [items]);

  if (mode === 'questions') {
    return (
      <section aria-labelledby="questions-heading" className="space-y-6">
        <SectionHeader
          headingId="questions-heading"
          title="Prioritised Client Questions"
          description="Clarification prompts generated strictly from Unclear and Missing items so no assumptions are treated as facts."
          actions={
            <>
              <button
                type="button"
                onClick={onCopyQuestionsOnly}
                disabled={questions.length === 0}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
              >
                {copyState === 'questions' ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    <span>Questions copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-[#667085]" aria-hidden="true" />
                    <span>Copy questions</span>
                  </>
                )}
              </button>

              {onDownloadPdf && (
                <button
                  type="button"
                  onClick={onDownloadPdf}
                  disabled={isGeneratingPdf}
                  aria-busy={isGeneratingPdf}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
                >
                  {isGeneratingPdf ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" aria-hidden="true" />
                      <span>Generating PDF...</span>
                    </>
                  ) : pdfDownloadStatus === 'downloaded' ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      <span>PDF downloaded</span>
                    </>
                  ) : (
                    <>
                      <FileDown className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />
                      <span>Download PDF</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={onCopyAll}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
              >
                {copyState === 'all' ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Copied brief</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Copy complete brief</span>
                  </>
                )}
              </button>
            </>
          }
        />

        <div className="rounded-xl border border-[#E7EAF0] bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EAF0] px-5 py-4">
            <div>
              <h3 className="text-sm font-semibold text-[#101828]">
                Questions to confirm before quoting or starting
              </h3>
              <p className="text-xs text-[#667085]">
                High-priority questions address missing core scope, timeline, ownership, or completion criteria.
              </p>
            </div>
            <span className="rounded-md bg-[#F5F7FB] px-2.5 py-1 font-mono text-xs font-medium text-[#667085] tabular-nums">
              {questions.length} open
            </span>
          </div>

          {questions.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-[#667085]">
              No unclear or missing items remaining. Every scope area has been clarified.
            </div>
          ) : (
            <ol className="divide-y divide-[#E7EAF0]">
              {questions.map((q, index) => {
                const isEditingThis = editingQuestionId === q.itemId;
                return (
                  <li
                    key={q.id}
                    className="px-5 py-4 transition-colors duration-150 hover:bg-[#F5F7FB]/60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#667085] tabular-nums">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        {q.priority === 'High' ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                            <AlertCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                            <span>High priority</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                            <HelpCircle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                            <span>Medium priority</span>
                          </span>
                        )}
                        <span className="font-medium text-[#475467]">{q.category}</span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#667085]">
                          {q.title}
                          {q.parentTitle ? ` · Part of ${q.parentTitle}` : ''}
                          {q.accepted ? ' · Accepted' : ''}
                        </span>
                        {q.isContradiction && (
                          <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">
                            Contradiction
                          </span>
                        )}
                      </div>

                      {!isEditingThis && (
                        <button
                          type="button"
                          onClick={() => startEditingQuestion(q)}
                          aria-label={`Edit question ${index + 1}`}
                          className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[#667085] transition-colors duration-150 hover:bg-[#F5F7FB] hover:text-[#101828] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] shrink-0"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                      )}
                    </div>

                    {isEditingThis ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          saveQuestion(q.itemId);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingQuestionId(null);
                          }
                        }}
                        className="mt-3 space-y-2.5"
                      >
                        <label htmlFor={`question-input-${q.id}`} className="sr-only">
                          Edit question
                        </label>
                        <textarea
                          id={`question-input-${q.id}`}
                          value={questionDraft}
                          onChange={(e) => setQuestionDraft(e.target.value)}
                          rows={2}
                          className="w-full rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-sm text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingQuestionId(null)}
                            className="min-h-9 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1 text-xs font-medium text-[#344054] hover:bg-[#F5F7FB]"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="min-h-9 rounded-lg bg-[#4F46E5] px-3.5 py-1 text-xs font-semibold text-white hover:bg-[#4338CA]"
                          >
                            Save
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <p className="mt-2 text-sm leading-relaxed text-[#101828]">
                          {q.question}
                        </p>
                        {(q.quote || q.reason) && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                            {q.quote && (
                              <span className="rounded bg-[#F5F7FB] px-2 py-0.5 font-mono text-[#101828]">
                                Evidence: &ldquo;{q.quote}&rdquo;
                              </span>
                            )}
                            {q.reason && <span>{q.reason}</span>}
                          </div>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </section>
    );
  }

  return (
    <section id="brief-output" aria-labelledby="brief-output-heading" className="space-y-6">
      <SectionHeader
        headingId="brief-output-heading"
        title="Project Brief & Deliverables"
        description="Structured overview, deliverables checklist, explicit exclusions, and editable brief ready to share."
        actions={
          <>
            {onGoToQuestions && (
              <button
                type="button"
                onClick={onGoToQuestions}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
              >
                <span>Client Questions ({questions.length})</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            {onDownloadPdf && (
              <button
                type="button"
                onClick={onDownloadPdf}
                disabled={isGeneratingPdf}
                aria-busy={isGeneratingPdf}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
              >
                {isGeneratingPdf ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" aria-hidden="true" />
                    <span>Generating PDF...</span>
                  </>
                ) : pdfDownloadStatus === 'downloaded' ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    <span>PDF downloaded</span>
                  </>
                ) : (
                  <>
                    <FileDown className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />
                    <span>Download PDF</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onCopyAll}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
            >
              {copyState === 'all' ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Copied brief</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copy complete brief</span>
                </>
              )}
            </button>
          </>
        }
      />

      {/* Project Overview Card */}
      <div className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#101828]">Project overview</h3>
            <p className="mt-1 text-xs text-[#667085]">
              Live snapshot of reviewed items. Unconfirmed and missing details remain explicitly separated from confirmed deliverables.
            </p>
          </div>
          {grouped.domains.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {grouped.domains.map((domain) => (
                <span
                  key={domain}
                  className="rounded-md border border-[#E7EAF0] bg-[#F5F7FB] px-2.5 py-1 text-[11px] font-medium text-[#344054]"
                >
                  {domain}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Confirmed requirements</span>
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-900 tabular-nums">
              {deliverables.length}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Ban className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
              <span>Explicit exclusions</span>
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
              {exclusions.length}
            </div>
          </div>

          <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
              <HelpCircle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              <span>Unclear items</span>
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-amber-900 tabular-nums">
              {grouped.unclear.length}
            </div>
          </div>

          <div className="rounded-lg border border-red-200 bg-red-50/60 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-red-800">
              <AlertCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              <span>Missing information</span>
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-red-900 tabular-nums">
              {grouped.missing.length}
            </div>
          </div>
        </div>

        {/* Structured Confirmed / Unclear / Missing breakdown when items are provided */}
        {items.length > 0 && (
          <div className="mt-4 grid gap-4 border-t border-[#E7EAF0] pt-4 md:grid-cols-3">
            <div>
              <h4 className="text-xs font-semibold text-emerald-800">Confirmed requirements</h4>
              {grouped.confirmed.length === 0 ? (
                <p className="mt-1.5 text-xs text-[#667085]">None confirmed yet.</p>
              ) : (
                <ul className="mt-1.5 space-y-1 text-xs text-[#101828]">
                  {grouped.confirmed.map((i) => (
                    <li key={i.id} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                      <span>
                        <span className="font-medium">{i.title}</span>
                        {i.evidence?.quote ? (
                          <span className="text-[#667085]"> ({i.evidence.quote})</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-amber-800">Unclear items</h4>
              {grouped.unclear.length === 0 ? (
                <p className="mt-1.5 text-xs text-[#667085]">No unclear items.</p>
              ) : (
                <ul className="mt-1.5 space-y-1 text-xs text-[#101828]">
                  {grouped.unclear.map((i) => (
                    <li key={i.id} className="flex items-start gap-1.5">
                      <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                      <span>
                        <span className="font-medium">{i.title}</span>
                        {isItemContradictory(i, grouped.activeById) && (
                          <span className="ml-1.5 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                            Contradiction
                          </span>
                        )}
                        {i.evidence?.quote ? (
                          <span className="text-[#667085]"> (&ldquo;{i.evidence.quote}&rdquo;)</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-red-800">Missing information</h4>
              {grouped.missing.length === 0 ? (
                <p className="mt-1.5 text-xs text-[#667085]">No missing core gaps.</p>
              ) : (
                <ul className="mt-1.5 space-y-1 text-xs text-[#101828]">
                  {grouped.missing.map((i) => (
                    <li key={i.id} className="flex items-start gap-1.5">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                      <span className="font-medium">{i.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Editable project brief */}
        <div className="flex flex-col rounded-xl border border-[#E7EAF0] bg-white shadow-xs lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EAF0] px-5 py-3.5">
            <div>
              <label
                htmlFor="editable-draft-brief"
                className="text-sm font-semibold text-[#101828]"
              >
                Editable project brief
              </label>
              <p className="text-xs text-[#667085]">
                {isBriefManuallyEdited
                  ? 'Custom edits active — review changes will not overwrite your text unless you sync.'
                  : 'Automatically reflects accepted, edited, and removed review items.'}
              </p>
            </div>
            {isBriefManuallyEdited && (
              <button
                type="button"
                onClick={onResetBriefText}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-medium text-[#101828] transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sync from review items</span>
              </button>
            )}
          </div>

          <div className="flex flex-1 flex-col p-5">
            <textarea
              id="editable-draft-brief"
              value={briefText}
              onChange={(e) => onChangeBriefText(e.target.value)}
              rows={18}
              className="w-full flex-1 resize-y rounded-lg border border-[#E7EAF0] bg-[#F5F7FB]/70 p-4 font-mono text-[13px] leading-6 text-[#101828] focus:border-[#4F46E5] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
            />
          </div>
        </div>

        {/* Deliverables checklist & exclusions */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-[#E7EAF0] bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-[#E7EAF0] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-[#101828]">
                  Deliverables checklist
                </h3>
                <p className="text-xs text-[#667085]">
                  Only confirmed items appear here.
                </p>
              </div>
              <span className="rounded-md bg-[#F5F7FB] px-2 py-1 font-mono text-xs font-medium text-[#667085] tabular-nums">
                {deliverables.filter((d) => d.checked).length}/{deliverables.length} checked
              </span>
            </div>

            {deliverables.length === 0 ? (
              <div className="px-5 py-6 text-sm text-[#667085]">
                No confirmed deliverables yet. Confirm or edit items in Request Review to include them here.
              </div>
            ) : (
              <ul className="divide-y divide-[#E7EAF0]">
                {deliverables.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onToggleChecklistItem(item.id)}
                      aria-pressed={item.checked}
                      className={`flex w-full min-h-11 items-start gap-3 py-3 text-left transition-colors duration-150 hover:bg-[#F5F7FB]/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#4F46E5] ${
                        item.isChildTask ? 'pl-10 pr-5 bg-[#F5F7FB]/35' : 'px-5'
                      }`}
                    >
                      {item.checked ? (
                        <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" aria-hidden="true" />
                      ) : (
                        <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#98A2B3]" aria-hidden="true" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-medium ${
                              item.checked ? 'text-[#98A2B3] line-through' : 'text-[#101828]'
                            }`}
                          >
                            {item.title}
                          </span>
                          <span className="text-xs text-[#667085]">
                            {item.category}
                            {item.accepted ? ' · Accepted' : ''}
                          </span>
                        </div>
                        {item.quote && (
                          <p className="mt-0.5 font-mono text-xs text-[#667085]">
                            &ldquo;{item.quote}&rdquo;
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {exclusions.length > 0 && (
              <div className="border-t border-[#E7EAF0] bg-[#F5F7FB]/70 px-5 py-4 rounded-b-xl">
                <h4 className="text-xs font-semibold text-[#101828]">
                  Explicit exclusions (out of scope)
                </h4>
                <ul className="mt-2 space-y-1.5">
                  {exclusions.map((ex) => (
                    <li key={ex.id} className="flex items-start gap-2 text-xs text-[#344054]">
                      <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#667085]" aria-hidden="true" />
                      <span>
                        <strong className="font-medium text-[#101828]">{ex.title}</strong>
                        {ex.quote ? (
                          <span className="font-mono text-[#667085]"> · &ldquo;{ex.quote}&rdquo;</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
