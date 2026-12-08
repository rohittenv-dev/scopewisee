import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  GitCompare,
  History,
} from 'lucide-react';
import { getProjectVersions, type ProjectVersion, type ScopeProject } from '../lib/projects';
import { compareVersions, type DiffKind, type VersionDiffEntry } from '../lib/versionDiff';
import { StatusTag } from './StatusTag';

interface VersionHistoryPanelProps {
  project: ScopeProject;
}

function kindBadge(kind: DiffKind): { label: string; className: string } {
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

export function VersionHistoryPanel({ project }: VersionHistoryPanelProps) {
  const versions = useMemo(() => getProjectVersions(project), [project]);
  const [expandedVersionId, setExpandedVersionId] = useState<string | null>(null);

  const [selectedBaseNumber, setSelectedBaseNumber] = useState<number>(
    versions[0]?.versionNumber ?? 1
  );
  const [selectedTargetNumber, setSelectedTargetNumber] = useState<number>(
    versions[versions.length - 1]?.versionNumber ?? 1
  );

  // Keep selected comparison versions valid when new versions are added
  const effectiveBase =
    versions.find((v) => v.versionNumber === selectedBaseNumber) ?? versions[0];
  const effectiveTarget =
    versions.find((v) => v.versionNumber === selectedTargetNumber) ??
    versions[versions.length - 1];

  const versionSummaries = useMemo(() => {
    return versions.map((version, index) => {
      const nonMissing = version.items.filter(
        (i) => i.label !== 'Missing' && i.status !== 'removed'
      );
      const unresolvedCount = version.items.filter(
        (i) => i.status !== 'removed' && (i.label === 'Unclear' || i.label === 'Missing')
      ).length;

      if (index === 0) {
        return {
          version,
          added: nonMissing.length,
          changed: 0,
          unresolved: unresolvedCount,
        };
      }

      const prev = versions[index - 1];
      const delta = compareVersions(prev, version);
      return {
        version,
        added: delta.counts.added,
        changed: delta.counts.changed + delta.counts.conflicts,
        unresolved: unresolvedCount,
      };
    });
  }, [versions]);

  const comparisonDiff = useMemo(() => {
    if (versions.length < 2 || !effectiveBase || !effectiveTarget) {
      return null;
    }
    return compareVersions(effectiveBase, effectiveTarget);
  }, [versions.length, effectiveBase, effectiveTarget]);

  const renderDiffEntry = (entry: VersionDiffEntry) => {
    const badge = kindBadge(entry.kind);
    return (
      <div
        key={entry.id}
        className={`rounded-lg border p-3 text-xs ${
          entry.kind === 'conflict'
            ? 'border-red-200 bg-red-50/35'
            : 'border-[#E7EAF0] bg-white'
        }`}
      >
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
              Newly unclear
            </span>
          )}
          {entry.newlyExcluded && (
            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-800">
              Newly excluded
            </span>
          )}
        </div>
        <p className="mt-1.5 text-[#475467]">{entry.summary}</p>
        {entry.metadataChanges && entry.metadataChanges.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {entry.metadataChanges.map((metaChange) => (
              <span
                key={metaChange}
                className="rounded border border-[#E7EAF0] bg-[#F5F7FB] px-2 py-0.5 text-[11px] font-medium text-[#344054]"
              >
                {metaChange}
              </span>
            ))}
          </div>
        )}
        {(entry.baseItem?.evidence?.quote || entry.targetItem?.evidence?.quote) && (
          <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-[#667085]">
            {entry.baseItem?.evidence?.quote && (
              <span>
                v{effectiveBase.versionNumber}:{' '}
                <span className="font-mono text-[#101828]">
                  &ldquo;{entry.baseItem.evidence.quote}&rdquo;
                </span>
              </span>
            )}
            {entry.targetItem?.evidence?.quote && (
              <span>
                v{effectiveTarget.versionNumber}:{' '}
                <span className="font-mono text-[#101828]">
                  &ldquo;{entry.targetItem.evidence.quote}&rdquo;
                </span>
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderVersionSnapshot = (version: ProjectVersion) => {
    const scopeItems = version.items.filter((i) => i.label !== 'Missing');
    const missingItems = version.items.filter((i) => i.label === 'Missing');
    return (
      <div className="mt-3 space-y-3 border-t border-[#E7EAF0] pt-3">
        <div>
          <div className="text-[11px] font-semibold text-[#344054]">
            Source text snapshot ({version.origin === 'initial_request' ? 'Initial request' : 'Client reply'})
          </div>
          <p className="mt-1 whitespace-pre-wrap rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-3 py-2 font-mono text-xs text-[#101828]">
            {version.sourceText}
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[#344054]">
            Captured requirements ({scopeItems.length})
          </div>
          {scopeItems.length === 0 ? (
            <p className="text-xs text-[#667085]">No scope items matched in this text.</p>
          ) : (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {scopeItems.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-1 rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusTag label={item.label} category={item.category} />
                    <span className="font-semibold text-[#101828]">{item.title}</span>
                  </div>
                  {item.evidence?.quote && (
                    <span className="font-mono text-[11px] text-[#667085]">
                      &ldquo;{item.evidence.quote}&rdquo;
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}

          {missingItems.length > 0 && (
            <p className="text-[11px] text-[#667085]">
              Missing categories in this text alone: {missingItems.map((m) => m.title).join(', ')}.
            </p>
          )}
        </div>
      </div>
    );
  };

  return (
    <section
      aria-labelledby="version-history-heading"
      className="rounded-xl border border-[#E7EAF0] bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EAF0] px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F5F7FB] text-[#14213D] border border-[#E7EAF0]">
            <History className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2
              id="version-history-heading"
              className="text-sm font-semibold text-[#101828]"
            >
              Version History &amp; Comparison
            </h2>
            <p className="text-xs text-[#667085]">
              Immutable snapshots of the initial request and every client reply. Historical versions are never overwritten when you edit the active brief.
            </p>
          </div>
        </div>

        <span className="rounded-md bg-[#F5F7FB] px-2.5 py-1 font-mono text-xs font-medium text-[#667085] tabular-nums">
          {versions.length} {versions.length === 1 ? 'version' : 'versions'}
        </span>
      </div>

      {/* Version List */}
      <div className="divide-y divide-[#E7EAF0]">
        {versionSummaries.map(({ version, added, changed, unresolved }) => {
          const isExpanded = expandedVersionId === version.id;
          return (
            <div key={version.id} className="px-5 py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#14213D] px-2 py-0.5 font-mono text-xs font-semibold text-white">
                      v{version.versionNumber}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        version.origin === 'initial_request'
                          ? 'border-[#E7EAF0] bg-[#F5F7FB] text-[#344054]'
                          : 'border-indigo-200 bg-indigo-50 text-[#4F46E5]'
                      }`}
                    >
                      {version.origin === 'initial_request'
                        ? 'Initial request'
                        : 'Client reply'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-[#667085]">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {new Date(version.createdAt).toLocaleString([], {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>

                  <p className="text-xs text-[#475467]">
                    {version.description ||
                      (version.origin === 'initial_request'
                        ? 'Original client request'
                        : 'Client reply analysis')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                    <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                      +{added} added
                    </span>
                    <span className="rounded bg-indigo-50 px-2 py-0.5 font-medium text-[#4F46E5]">
                      {changed} changed
                    </span>
                    <span className="rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                      {unresolved} unresolved
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedVersionId(isExpanded ? null : version.id)
                    }
                    aria-expanded={isExpanded}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1 text-xs font-medium text-[#344054] hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                  >
                    <span>{isExpanded ? 'Hide snapshot' : 'Inspect snapshot'}</span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {isExpanded && renderVersionSnapshot(version)}
            </div>
          );
        })}
      </div>

      {/* Version Diff Comparison */}
      <div className="border-t border-[#E7EAF0] bg-[#F5F7FB]/60 p-5 rounded-b-xl space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#101828]">
              Compare Two Versions
            </h3>
          </div>

          {versions.length >= 2 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label htmlFor="compare-base-select" className="font-medium text-[#475467]">
                From
              </label>
              <select
                id="compare-base-select"
                value={effectiveBase?.versionNumber ?? 1}
                onChange={(e) => setSelectedBaseNumber(Number(e.target.value))}
                className="rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.versionNumber}>
                    v{v.versionNumber} ({v.origin === 'initial_request' ? 'Initial' : 'Reply'})
                  </option>
                ))}
              </select>

              <label htmlFor="compare-target-select" className="font-medium text-[#475467]">
                to
              </label>
              <select
                id="compare-target-select"
                value={effectiveTarget?.versionNumber ?? 1}
                onChange={(e) => setSelectedTargetNumber(Number(e.target.value))}
                className="rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.versionNumber}>
                    v{v.versionNumber} ({v.origin === 'initial_request' ? 'Initial' : 'Reply'})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {versions.length < 2 ? (
          <p className="text-xs text-[#667085]">
            Analyse a client reply above to create Version 2 and compare requirement changes side by side.
          </p>
        ) : comparisonDiff ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs tabular-nums">
              <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
                {comparisonDiff.counts.added} Added
              </span>
              <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-medium text-[#4F46E5]">
                {comparisonDiff.counts.changed} Changed
              </span>
              <span className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-800">
                {comparisonDiff.counts.notRepeated} Not repeated
              </span>
              <span className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 font-medium text-red-700">
                {comparisonDiff.counts.conflicts} Potential conflict
              </span>
              <span className="rounded-md border border-[#E7EAF0] bg-white px-2.5 py-1 font-medium text-[#475467]">
                {comparisonDiff.counts.unchanged} Unchanged
              </span>
            </div>

            {comparisonDiff.counts.conflicts > 0 && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>
                  {comparisonDiff.counts.conflicts} potential contradiction{comparisonDiff.counts.conflicts === 1 ? '' : 's'} flagged for human review.
                </span>
              </div>
            )}

            <div className="space-y-2">
              {comparisonDiff.entries.map(renderDiffEntry)}
            </div>

            {comparisonDiff.resolvedGaps.length > 0 && (
              <p className="text-xs text-emerald-800">
                Missing categories covered in v{effectiveTarget.versionNumber}:{' '}
                <strong>{comparisonDiff.resolvedGaps.join(', ')}</strong> (gap resolution is not treated as a removed requirement).
              </p>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
