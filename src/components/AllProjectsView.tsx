import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Copy,
  FolderKanban,
  HelpCircle,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  cancelDeleteConfirmation,
  confirmDeleteExecution,
  filterProjects,
  INITIAL_DELETE_CONFIRMATION_STATE,
  isProjectArchived,
  prepareDeleteConfirmation,
  requestDeleteConfirmation,
  type DeleteConfirmationState,
  type ProjectStatusFilter,
  type RequestSource,
  type ScopeProject,
} from '../lib/projects';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { InlineProjectTitle, type RenameResult } from './InlineProjectTitle';
import { ProjectSourceBadge } from './ProjectSourceBadge';
import { SectionHeader } from './SectionHeader';

export interface ProjectActionResult {
  ok: boolean;
  project?: ScopeProject;
  error?: string;
}

interface AllProjectsViewProps {
  projects: ScopeProject[];
  activeProjectId: string | null;
  viewMode?: 'projects' | 'archived';
  onChangeViewMode?: (mode: 'projects' | 'archived') => void;
  sampleText: string;
  onOpenProject: (projectId: string, destination: 'review' | 'documents') => void;
  onRenameProject?: (projectId: string, nextTitle: string) => Promise<RenameResult>;
  onDuplicateProject?: (projectId: string) => Promise<ProjectActionResult>;
  onArchiveProject?: (projectId: string) => Promise<ProjectActionResult>;
  onRestoreProject?: (projectId: string) => Promise<ProjectActionResult>;
  onDeleteProject: (projectId: string) => Promise<ProjectActionResult | void>;
  onNewRequest: () => void;
  onLoadSample: () => void;
}

type SourceFilter = 'all' | RequestSource;

export function AllProjectsView({
  projects,
  activeProjectId,
  viewMode = 'projects',
  onChangeViewMode,
  sampleText,
  onOpenProject,
  onRenameProject,
  onDuplicateProject,
  onArchiveProject,
  onRestoreProject,
  onDeleteProject,
  onNewRequest,
  onLoadSample,
}: AllProjectsViewProps) {
  const [statusFilter, setStatusFilter] = useState<ProjectStatusFilter>(
    viewMode === 'archived' ? 'archived' : 'active'
  );
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyActionById, setBusyActionById] = useState<
    Record<string, 'duplicate' | 'archive' | 'restore'>
  >({});
  const [actionFeedback, setActionFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
    openProjectId?: string;
  } | null>(null);
  const [deleteState, setDeleteState] = useState<DeleteConfirmationState>(
    INITIAL_DELETE_CONFIRMATION_STATE
  );
  const isConfirmingDeleteRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setStatusFilter(viewMode === 'archived' ? 'archived' : 'active');
  }, [viewMode]);

  const effectiveStatusFilter: ProjectStatusFilter =
    viewMode === 'archived' ? 'archived' : statusFilter;

  const activeCount = useMemo(
    () => projects.filter((p) => !isProjectArchived(p)).length,
    [projects]
  );
  const archivedCount = projects.length - activeCount;

  const statusScopedProjects = useMemo(
    () =>
      filterProjects({
        projects,
        statusFilter: effectiveStatusFilter,
        sourceFilter: 'all',
        searchQuery: '',
      }),
    [projects, effectiveStatusFilter]
  );

  const manualCount = statusScopedProjects.filter((p) => p.source === 'manual').length;
  const gmailCount = statusScopedProjects.filter((p) => p.source === 'gmail').length;

  const filtered = useMemo(
    () =>
      filterProjects({
        projects,
        statusFilter: effectiveStatusFilter,
        sourceFilter,
        searchQuery,
      }),
    [projects, effectiveStatusFilter, sourceFilter, searchQuery]
  );

  const switchToTab = (mode: 'projects' | 'archived') => {
    setActionFeedback(null);
    if (onChangeViewMode) {
      onChangeViewMode(mode);
    } else {
      setStatusFilter(mode === 'archived' ? 'archived' : 'active');
    }
  };

  const handleDuplicate = async (project: ScopeProject) => {
    if (!onDuplicateProject || busyActionById[project.id]) return;
    setActionFeedback(null);
    setBusyActionById((prev) => ({ ...prev, [project.id]: 'duplicate' }));
    try {
      const res = await onDuplicateProject(project.id);
      if (res.ok && res.project) {
        setActionFeedback({
          tone: 'success',
          message: `Duplicated as "${res.project.title}".`,
          openProjectId: res.project.id,
        });
      } else {
        setActionFeedback({
          tone: 'error',
          message: res.error ?? 'Unable to duplicate project.',
        });
      }
    } catch (err) {
      setActionFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to duplicate project.',
      });
    } finally {
      setBusyActionById((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
    }
  };

  const handleArchive = async (project: ScopeProject) => {
    if (!onArchiveProject || busyActionById[project.id]) return;
    setActionFeedback(null);
    setBusyActionById((prev) => ({ ...prev, [project.id]: 'archive' }));
    try {
      const res = await onArchiveProject(project.id);
      if (res.ok) {
        setActionFeedback({
          tone: 'success',
          message: `Archived "${project.title}". You can restore it anytime from Archived.`,
        });
      } else {
        setActionFeedback({
          tone: 'error',
          message: res.error ?? 'Unable to archive project.',
        });
      }
    } catch (err) {
      setActionFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to archive project.',
      });
    } finally {
      setBusyActionById((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
    }
  };

  const handleRestore = async (project: ScopeProject) => {
    if (!onRestoreProject || busyActionById[project.id]) return;
    setActionFeedback(null);
    setBusyActionById((prev) => ({ ...prev, [project.id]: 'restore' }));
    try {
      const res = await onRestoreProject(project.id);
      if (res.ok) {
        setActionFeedback({
          tone: 'success',
          message: `Restored "${project.title}" to Active projects.`,
          openProjectId: project.id,
        });
      } else {
        setActionFeedback({
          tone: 'error',
          message: res.error ?? 'Unable to restore project.',
        });
      }
    } catch (err) {
      setActionFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to restore project.',
      });
    } finally {
      setBusyActionById((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
    }
  };

  const handleConfirmDelete = async () => {
    const prepared = prepareDeleteConfirmation(deleteState);
    if (!prepared || isConfirmingDeleteRef.current) {
      return;
    }

    const targetTitle = prepared.preFlightState.target!.title;
    isConfirmingDeleteRef.current = true;
    setDeleteState(prepared.loadingState);

    try {
      const { nextState, deletedProjectId } = await confirmDeleteExecution(
        prepared.preFlightState,
        onDeleteProject
      );
      if (!isMountedRef.current) return;

      setDeleteState(nextState);
      if (deletedProjectId) {
        setActionFeedback({
          tone: 'success',
          message: `Permanently deleted "${targetTitle}".`,
        });
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setDeleteState({
        target: prepared.preFlightState.target,
        isDeleting: false,
        error: err instanceof Error ? err.message : 'Unable to delete project.',
      });
    } finally {
      isConfirmingDeleteRef.current = false;
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        headingId="all-projects-heading"
        title={viewMode === 'archived' ? 'Archived Projects' : 'All Projects'}
        description={
          viewMode === 'archived'
            ? 'Projects you have archived out of your active workspace. Restore a project anytime or delete it permanently.'
            : 'Organise active requests, search by title, duplicate templates, archive completed scopes, or manage archived projects.'
        }
        actions={
          <button
            type="button"
            onClick={onNewRequest}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Request</span>
          </button>
        }
      />

      {/* Primary Organization Tabs: All Projects vs Archived */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Project organization views"
          className="inline-flex flex-wrap gap-1.5 rounded-xl border border-[#E7EAF0] bg-white p-1.5 shadow-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'projects'}
            onClick={() => switchToTab('projects')}
            className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
              viewMode === 'projects'
                ? 'bg-[#4F46E5] text-white shadow-xs'
                : 'text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]'
            }`}
          >
            <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
            <span>All Projects ({projects.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'archived'}
            onClick={() => switchToTab('archived')}
            className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
              viewMode === 'archived'
                ? 'bg-[#4F46E5] text-white shadow-xs'
                : 'text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]'
            }`}
          >
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Archived ({archivedCount})</span>
          </button>
        </div>
      </div>

      {actionFeedback && (
        <div
          role={actionFeedback.tone === 'error' ? 'alert' : 'status'}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            actionFeedback.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {actionFeedback.tone === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            )}
            <span>{actionFeedback.message}</span>
          </div>

          <div className="flex items-center gap-2">
            {actionFeedback.openProjectId && (
              <button
                type="button"
                onClick={() => onOpenProject(actionFeedback.openProjectId!, 'review')}
                className="rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                Open Review
              </button>
            )}
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              aria-label="Dismiss notification"
              className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-black/5"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {projects.length === 0 ? (
        <div className="rounded-xl border border-[#E7EAF0] bg-white px-6 py-12 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#4F46E5]/10 text-[#4F46E5]">
            <FolderKanban className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-[#101828]">
            No saved projects yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#667085]">
            Projects you create are saved privately to your ScopeWise account. Analyse a manual request or load the sample request to get started.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onNewRequest}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create Manual Request</span>
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-4 py-2 text-sm font-semibold text-[#101828] shadow-xs transition-colors hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <Sparkles className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />
              <span>Try sample: &ldquo;{sampleText}&rdquo;</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Search + Status Filters (All / Active / Archived) + Source Filters */}
          <div className="space-y-3 rounded-xl border border-[#E7EAF0] bg-white p-4 shadow-xs">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              {/* Search by title */}
              <div className="relative flex-1 lg:max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]"
                  aria-hidden="true"
                />
                <label htmlFor="project-search-input" className="sr-only">
                  Search projects by title
                </label>
                <input
                  id="project-search-input"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search projects by title..."
                  className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white pl-9 pr-8 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear project search"
                    className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Status filters on All Projects view */}
              {viewMode === 'projects' && (
                <div
                  role="group"
                  aria-label="Filter projects by status"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      ['all', `All (${projects.length})`],
                      ['active', `Active (${activeCount})`],
                      ['archived', `Archived (${archivedCount})`],
                    ] as [ProjectStatusFilter, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatusFilter(key)}
                      aria-pressed={statusFilter === key}
                      className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                        statusFilter === key
                          ? 'bg-[#14213D] text-white shadow-xs'
                          : 'bg-[#F5F7FB] text-[#475467] hover:bg-[#E7EAF0] hover:text-[#101828]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Source Filters */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E7EAF0] pt-3">
              <span className="mr-1 text-xs font-medium text-[#667085]">Source:</span>
              {(
                [
                  ['all', `All (${statusScopedProjects.length})`],
                  ['manual', `Manually added (${manualCount})`],
                  ['gmail', `Imported from Gmail (${gmailCount})`],
                ] as [SourceFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSourceFilter(key)}
                  aria-pressed={sourceFilter === key}
                  className={`min-h-8 rounded-lg px-3 py-1 text-xs font-medium transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                    sourceFilter === key
                      ? 'bg-[#4F46E5] text-white shadow-xs'
                      : 'text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-[#E7EAF0] bg-white px-5 py-10 text-center shadow-xs space-y-3">
              <p className="text-sm font-medium text-[#101828]">
                {effectiveStatusFilter === 'archived' && !searchQuery && sourceFilter === 'all'
                  ? 'No archived projects'
                  : 'No projects match your current search or filters.'}
              </p>
              <p className="text-xs text-[#667085]">
                {effectiveStatusFilter === 'archived' && !searchQuery && sourceFilter === 'all'
                  ? 'Projects you archive from All Projects will appear here so you can restore or permanently delete them later.'
                  : 'Try clearing your search term or switching filters.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-semibold text-[#101828] hover:bg-[#F5F7FB]"
                  >
                    Clear search
                  </button>
                )}
                {viewMode === 'archived' && activeCount > 0 && (
                  <button
                    type="button"
                    onClick={() => switchToTab('projects')}
                    className="rounded-lg bg-[#4F46E5] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4338CA]"
                  >
                    View Active Projects ({activeCount})
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((project) => {
                const archived = isProjectArchived(project);
                const isCurrentOpen = project.id === activeProjectId && !archived;
                const busyAction = busyActionById[project.id];
                const isBusy = Boolean(busyAction);

                const confirmed = project.reviewItems.filter(
                  (i) => i.status !== 'removed' && i.label === 'Confirmed'
                ).length;
                const unclear = project.reviewItems.filter(
                  (i) => i.status !== 'removed' && i.label === 'Unclear'
                ).length;
                const missing = project.reviewItems.filter(
                  (i) => i.status !== 'removed' && i.label === 'Missing'
                ).length;

                return (
                  <article
                    key={project.id}
                    className={`rounded-xl border bg-white p-5 shadow-xs transition-colors ${
                      isCurrentOpen
                        ? 'border-[#4F46E5]/50 ring-1 ring-[#4F46E5]/15'
                        : archived
                          ? 'border-[#E7EAF0] bg-slate-50/50'
                          : 'border-[#E7EAF0]'
                    }`}
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <InlineProjectTitle
                            title={project.title}
                            variant="card"
                            onSave={
                              onRenameProject && !archived
                                ? (nextTitle) => onRenameProject(project.id, nextTitle)
                                : undefined
                            }
                          />

                          {archived ? (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                              <Archive className="h-3 w-3" aria-hidden="true" />
                              Archived
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                              Active
                            </span>
                          )}

                          <ProjectSourceBadge source={project.source} />

                          {isCurrentOpen && (
                            <span className="rounded bg-[#4F46E5]/10 px-2 py-0.5 text-xs font-semibold text-[#4F46E5]">
                              Open
                            </span>
                          )}
                        </div>

                        <p className="line-clamp-2 text-sm text-[#667085]">
                          {project.analysedText}
                        </p>

                        {project.source === 'gmail' && project.sourceMeta && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                            {project.sourceMeta.sender && (
                              <span>From: {project.sourceMeta.sender}</span>
                            )}
                            {project.sourceMeta.label && (
                              <span>Label: {project.sourceMeta.label}</span>
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            {confirmed} Confirmed
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            {unclear} Unclear
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-red-700">
                            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            {missing} Missing
                          </span>
                          <span className="text-[#667085]">
                            {archived && project.archivedAt
                              ? `Archived ${new Date(project.archivedAt).toLocaleDateString()}`
                              : `Updated ${new Date(project.updatedAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}`}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {archived ? (
                          <>
                            {onRestoreProject && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRestore(project)}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                              >
                                {busyAction === 'restore' ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span>Restore</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setDeleteState(requestDeleteConfirmation(project))}
                              aria-label={`Delete project ${project.title}`}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:border-red-200 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Delete</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenProject(project.id, 'review')}
                              className="min-h-9 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-semibold text-[#101828] transition-colors hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                            >
                              Review
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenProject(project.id, 'documents')}
                              className="min-h-9 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                            >
                              Documents
                            </button>
                            {onDuplicateProject && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDuplicate(project)}
                                aria-label={`Duplicate project ${project.title}`}
                                title="Duplicate project"
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#475467] transition-colors hover:bg-[#F5F7FB] hover:text-[#101828] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                              >
                                {busyAction === 'duplicate' ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span className="hidden sm:inline">Duplicate</span>
                              </button>
                            )}
                            {onArchiveProject && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleArchive(project)}
                                aria-label={`Archive project ${project.title}`}
                                title="Archive project"
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#475467] transition-colors hover:border-amber-200 hover:bg-amber-50 hover:text-amber-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                              >
                                {busyAction === 'archive' ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span className="hidden sm:inline">Archive</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setDeleteState(requestDeleteConfirmation(project))}
                              aria-label={`Delete project ${project.title}`}
                              title="Delete project"
                              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1.5 text-xs text-[#667085] transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {deleteState.target && (
        <ConfirmDeleteModal
          projectTitle={deleteState.target.title}
          isDeleting={deleteState.isDeleting}
          error={deleteState.error}
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setDeleteState((prev) => cancelDeleteConfirmation(prev))}
        />
      )}
    </div>
  );
}
