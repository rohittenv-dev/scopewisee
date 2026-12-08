import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Eraser,
  GitPullRequest,
  HelpCircle,
  MessageSquarePlus,
  ShieldAlert,
  X,
} from 'lucide-react';
import { LONG_INPUT_THRESHOLD, MAX_INPUT_CHARS } from '../lib/briefBuilder';
import type { ScopeProject } from '../lib/projects';
import {
  hasUnresolvedProposalConflicts,
  type ConflictResolutionChoice,
  type DiffKind,
  type ProposedReplyChange,
} from '../lib/versionDiff';

interface ClientReplyPanelProps {
  activeProject: ScopeProject;
  onAnalyzeReply: (replyText: string) => { ok: boolean; error?: string };
  onToggleChangeApproval: (changeId: string, approved: boolean) => void;
  onResolveConflict: (changeId: string, choice: ConflictResolutionChoice) => void;
  onApplyApprovedChanges: () => { ok: boolean; error?: string };
  onDismissProposal: () => void;
}

const SAMPLE_REPLY =
  'Use a minimalist design. Yes, include the booking system. We need it before 15 February.';

function diffBadge(kind: DiffKind): { label: string; className: string } {
  switch (kind) {
    case 'added':
      return {
        label: 'Added',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      };
    case 'changed':
      return {
        label: 'Changed',
        className: 'border-indigo-200 bg-indigo-50 text-[#4F46E5]',
      };
    case 'not_repeated':
      return {
        label: 'Not repeated',
        className: 'border-amber-200 bg-amber-50 text-amber-800',
      };
    case 'conflict':
      return {
        label: 'Potential conflict',
        className: 'border-red-200 bg-red-50 text-red-700',
      };
    case 'removed':
      return {
        label: 'Removed',
        className: 'border-slate-200 bg-slate-100 text-slate-700',
      };
    case 'unchanged':
    default:
      return {
        label: 'Unchanged',
        className: 'border-[#E7EAF0] bg-[#F5F7FB] text-[#475467]',
      };
  }
}

export function ClientReplyPanel({
  activeProject,
  onAnalyzeReply,
  onToggleChangeApproval,
  onResolveConflict,
  onApplyApprovedChanges,
  onDismissProposal,
}: ClientReplyPanelProps) {
  const [replyText, setReplyText] = useState('');
  const [replyError, setReplyError] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  const proposal = activeProject.pendingReplyProposal ?? null;
  const unresolvedConflicts = hasUnresolvedProposalConflicts(proposal);
  const isLongReply =
    replyText.length >= LONG_INPUT_THRESHOLD && replyText.length <= MAX_INPUT_CHARS;
  const isOverLimit = replyText.length > MAX_INPUT_CHARS;

  const handleAnalyzeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setApplyError(null);
    const result = onAnalyzeReply(replyText);
    if (!result.ok) {
      setReplyError(result.error ?? 'Could not analyse client reply.');
      return;
    }
    setReplyError(null);
    setReplyText('');
  };

  const handleApply = () => {
    const res = onApplyApprovedChanges();
    if (!res.ok) {
      setApplyError(res.error ?? 'Could not apply changes.');
      return;
    }
    setApplyError(null);
  };

  const renderProposedChange = (change: ProposedReplyChange) => {
    const { entry } = change;
    const badge = diffBadge(entry.kind);

    return (
      <div
        key={change.id}
        className={`rounded-lg border p-3.5 text-xs ${
          entry.kind === 'conflict'
            ? 'border-red-200 bg-red-50/35'
            : 'border-[#E7EAF0] bg-white'
        }`}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
              <span className="font-semibold text-[#101828]">{entry.title}</span>
              <span className="text-[#667085]">{entry.category}</span>
              {entry.newlyConfirmed && (
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800">
                  Newly confirmed
                </span>
              )}
              {entry.newlyUnclear && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                  Needs clarification
                </span>
              )}
              {entry.newlyExcluded && (
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-800">
                  New exclusion
                </span>
              )}
            </div>

            <p className="text-[#475467] leading-relaxed">{entry.summary}</p>

            {(entry.baseItem?.evidence?.quote || entry.targetItem?.evidence?.quote) && (
              <div className="flex flex-wrap gap-3 text-[11px] text-[#667085]">
                {entry.baseItem?.evidence?.quote && (
                  <span>
                    Previous quote:{' '}
                    <span className="font-mono text-[#101828]">
                      &ldquo;{entry.baseItem.evidence.quote}&rdquo;
                    </span>
                  </span>
                )}
                {entry.targetItem?.evidence?.quote && (
                  <span>
                    Reply quote:{' '}
                    <span className="font-mono text-[#101828]">
                      &ldquo;{entry.targetItem.evidence.quote}&rdquo;
                    </span>
                  </span>
                )}
              </div>
            )}

            {(change.protectsManualEdit || change.protectsAcceptedItem) &&
              entry.kind === 'changed' && (
                <p className="text-[11px] font-medium text-amber-800">
                  Protected item ({change.protectsManualEdit ? 'manually edited' : 'previously accepted'}) — unchecked by default so your prior review is not overwritten silently.
                </p>
              )}
          </div>

          {/* Per-item action */}
          <div className="shrink-0">
            {(entry.kind === 'added' || entry.kind === 'changed') && (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-3 py-1.5 text-xs font-medium text-[#101828]">
                <input
                  type="checkbox"
                  checked={change.approved}
                  onChange={(e) =>
                    onToggleChangeApproval(change.id, e.target.checked)
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5]"
                />
                <span>{change.approved ? 'Include update' : 'Keep existing'}</span>
              </label>
            )}

            {entry.kind === 'not_repeated' && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Preserved for review</span>
              </span>
            )}
          </div>
        </div>

        {/* Conflict resolution selector */}
        {entry.kind === 'conflict' && (
          <div className="mt-3 border-t border-red-200/80 pt-2.5">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-red-800">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Human decision required before applying:</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['keep_existing', 'Keep existing requirement'],
                  ['use_reply', 'Use latest reply'],
                  ['mark_unclear', 'Flag as Unclear to clarify'],
                ] as [ConflictResolutionChoice, string][]
              ).map(([choice, label]) => {
                const active = change.conflictResolution === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => onResolveConflict(change.id, choice)}
                    aria-pressed={active}
                    className={`min-h-8 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                      active
                        ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                        : 'border-[#E7EAF0] bg-white text-[#344054] hover:bg-[#F5F7FB]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      id="client-reply-section"
      aria-labelledby="client-reply-heading"
      className="rounded-xl border border-[#E7EAF0] bg-white shadow-xs"
    >
      <div className="flex flex-col gap-3 border-b border-[#E7EAF0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#4F46E5]/10 text-[#4F46E5]">
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2
              id="client-reply-heading"
              className="text-sm font-semibold text-[#101828]"
            >
              Client Reply Re-analysis
            </h2>
            <p className="text-xs text-[#667085]">
              Paste your client&apos;s reply to the clarification questions. ScopeWise analyses it with the same local rule engine and preserves your existing approved scope until you confirm updates.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setReplyText(SAMPLE_REPLY);
            setReplyError(null);
          }}
          className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-3 py-1.5 text-xs font-medium text-[#101828] transition-colors hover:bg-slate-200/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
        >
          <span>Load sample reply</span>
        </button>
      </div>

      <form onSubmit={handleAnalyzeSubmit} className="p-5 space-y-3">
        <div>
          <label
            htmlFor="client-reply-input"
            className="mb-1.5 block text-xs font-medium text-[#344054]"
          >
            Paste client reply text
          </label>
          <textarea
            id="client-reply-input"
            value={replyText}
            onChange={(e) => {
              setReplyText(e.target.value);
              if (replyError) setReplyError(null);
            }}
            rows={4}
            placeholder="Example: Use a minimalist design. Yes, include the booking system. We need it before 15 February."
            aria-invalid={Boolean(replyError || isOverLimit)}
            className="w-full resize-y rounded-lg border border-[#E7EAF0] bg-[#F5F7FB]/60 px-4 py-3 text-sm leading-relaxed text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
          />
        </div>

        {replyError && (
          <p role="alert" className="text-xs font-medium text-red-700">
            {replyError}
          </p>
        )}

        {isLongReply && !replyError && (
          <p className="text-xs text-amber-700">
            Long reply ({replyText.length.toLocaleString()} characters). Analysis still runs locally in your browser.
          </p>
        )}

        {isOverLimit && !replyError && (
          <p role="alert" className="text-xs font-medium text-red-700">
            Reply exceeds the {MAX_INPUT_CHARS.toLocaleString()}-character safety limit.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-xs text-[#667085] tabular-nums">
            {replyText.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()} chars
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {replyText.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setReplyText('');
                  setReplyError(null);
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-medium text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]"
              >
                <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
            <button
              type="submit"
              disabled={isOverLimit}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <span>Analyze Reply</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </form>

      {/* Pending Reply Update Proposal */}
      {proposal && (
        <div className="border-t border-[#E7EAF0] bg-[#F5F7FB]/70 p-5 space-y-4 rounded-b-xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <GitPullRequest
                className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]"
                aria-hidden="true"
              />
              <div>
                <h3 className="text-sm font-semibold text-[#101828]">
                  Proposed Update from Reply (Version {proposal.targetVersionNumber})
                </h3>
                <p className="text-xs text-[#667085]">
                  Inspect every change below. Your active brief and accepted items stay unchanged until you click{' '}
                  <strong className="text-[#101828]">Apply approved changes</strong>.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onDismissProposal}
              className="inline-flex min-h-8 items-center gap-1 self-start rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1 text-xs font-medium text-[#667085] hover:bg-slate-50 hover:text-[#101828]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dismiss proposal</span>
            </button>
          </div>

          {/* Diff Summary Bar */}
          <div className="flex flex-wrap gap-2 text-xs tabular-nums">
            <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
              {proposal.diff.counts.added} Added
            </span>
            <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-medium text-[#4F46E5]">
              {proposal.diff.counts.changed} Changed
            </span>
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-800">
              {proposal.diff.counts.notRepeated} Not repeated
            </span>
            <span className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 font-medium text-red-700">
              {proposal.diff.counts.conflicts} Potential conflicts
            </span>
            <span className="rounded-md border border-[#E7EAF0] bg-white px-2.5 py-1 font-medium text-[#475467]">
              {proposal.diff.counts.unchanged} Unchanged
            </span>
          </div>

          {proposal.diff.resolvedGaps.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>
                Previously missing information addressed in reply:{' '}
                <strong>{proposal.diff.resolvedGaps.join(', ')}</strong>.
              </span>
            </div>
          )}

          {proposal.changes.length === 0 ? (
            <div className="rounded-lg border border-[#E7EAF0] bg-white p-4 text-xs text-[#667085]">
              No new, changed, or conflicting requirements were detected in this reply.
            </div>
          ) : (
            <div className="space-y-2.5">
              {proposal.changes.map(renderProposedChange)}
            </div>
          )}

          {unresolvedConflicts && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>
                Resolve every <strong>Potential conflict</strong> above before applying changes so ScopeWise never picks a side automatically.
              </span>
            </div>
          )}

          {applyError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {applyError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleApply}
              disabled={unresolvedConflicts}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Apply approved changes</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
