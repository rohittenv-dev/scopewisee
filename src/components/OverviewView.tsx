import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileEdit,
  FolderKanban,
  HelpCircle,
  Mail,
  Plug,
  Sparkles,
} from 'lucide-react';
import type { GmailIntegrationConfig } from '../lib/integrations';
import { isProjectArchived, type ScopeProject } from '../lib/projects';
import { ProjectSourceBadge } from './ProjectSourceBadge';
import { SectionHeader } from './SectionHeader';

interface OverviewViewProps {
  projects: ScopeProject[];
  activeProject: ScopeProject | null;
  gmailConfig: GmailIntegrationConfig;
  sampleText: string;
  onStartManualRequest: () => void;
  onLoadSample: () => void;
  onOpenProject: (projectId: string, destination: 'review' | 'documents') => void;
  onGoToAllProjects: () => void;
  onGoToIntegrations: () => void;
}

export function OverviewView({
  projects,
  activeProject,
  gmailConfig,
  sampleText,
  onStartManualRequest,
  onLoadSample,
  onOpenProject,
  onGoToAllProjects,
  onGoToIntegrations,
}: OverviewViewProps) {
  const activeProjects = projects.filter((p) => !isProjectArchived(p));
  const archivedCount = projects.length - activeProjects.length;

  const activeStats = activeProject
    ? {
        confirmed: activeProject.reviewItems.filter(
          (i) => i.status !== 'removed' && i.label === 'Confirmed'
        ).length,
        unclear: activeProject.reviewItems.filter(
          (i) => i.status !== 'removed' && i.label === 'Unclear'
        ).length,
        missing: activeProject.reviewItems.filter(
          (i) => i.status !== 'removed' && i.label === 'Missing'
        ).length,
      }
    : null;

  return (
    <div className="space-y-6">
      <SectionHeader
        headingId="overview-heading"
        title="Workspace Overview"
        description="Turn unclear client requests into structured, quote-backed project briefs and prioritised client questions."
        actions={
          <button
            type="button"
            onClick={onStartManualRequest}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <span>New Request</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        }
      />

      {/* Dual Input Options */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#4F46E5]/10 text-[#4F46E5]">
                <FileEdit className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                Available now
              </span>
            </div>
            <h2 className="mt-4 text-base font-semibold text-[#101828]">
              Manual Client Request
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#667085]">
              Paste an email, Slack message, or discovery note directly. Runs local rule-based analysis in your browser with zero setup.
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onStartManualRequest}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <span>Paste Request</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] transition-colors hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
              <span>Try sample: &ldquo;{sampleText}&rdquo;</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#F5F7FB] text-[#14213D]">
                <Mail className="h-4 w-4" aria-hidden="true" />
              </span>
              {gmailConfig.status === 'connected' ? (
                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  Connected · {gmailConfig.connectedEmail}
                </span>
              ) : (
                <span className="rounded-md border border-[#E7EAF0] bg-[#F5F7FB] px-2.5 py-0.5 text-xs font-semibold text-[#475467]">
                  Disconnected · OAuth required
                </span>
              )}
            </div>
            <h2 className="mt-4 text-base font-semibold text-[#101828]">
              Import from Gmail
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#667085]">
              Authorize read-only OAuth access to import messages under your{' '}
              <span className="font-mono text-xs font-medium text-[#101828]">
                {gmailConfig.selectedLabel}
              </span>{' '}
              label into the same review workflow.
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onGoToIntegrations}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] shadow-xs transition-colors hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <Plug className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
              <span>
                {gmailConfig.status === 'connected'
                  ? 'Manage Gmail integration'
                  : 'Configure Gmail integration'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Active Project Snapshot or Session Projects */}
      <div className="rounded-xl border border-[#E7EAF0] bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EAF0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FolderKanban className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#101828]">
              Your Projects ({activeProjects.length})
            </h2>
            {archivedCount > 0 && (
              <span className="rounded bg-[#F5F7FB] px-2 py-0.5 text-[11px] font-medium text-[#667085] border border-[#E7EAF0]">
                {archivedCount} archived
              </span>
            )}
          </div>
          {projects.length > 0 && (
            <button
              type="button"
              onClick={onGoToAllProjects}
              className="text-xs font-semibold text-[#4F46E5] hover:text-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] rounded"
            >
              View all projects
            </button>
          )}
        </div>

        {activeProjects.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-[#667085]">
              {archivedCount > 0
                ? 'All saved requests are currently archived. Open All Projects or Archived to restore one.'
                : 'No saved requests in your account yet. Paste a client request or try the sample request to begin.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E7EAF0]">
            {activeProjects.slice(0, 5).map((project) => {
              const isActive = activeProject?.id === project.id;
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
                <div
                  key={project.id}
                  className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
                    isActive ? 'bg-[#F5F7FB]/70' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[#101828]">
                        {project.title}
                      </span>
                      <ProjectSourceBadge source={project.source} />
                      {isActive && (
                        <span className="rounded bg-[#4F46E5]/10 px-2 py-0.5 text-[11px] font-semibold text-[#4F46E5]">
                          Active
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#667085] tabular-nums">
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {confirmed} Confirmed
                      </span>
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {unclear} Unclear
                      </span>
                      <span className="inline-flex items-center gap-1 text-red-700">
                        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {missing} Missing
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id, 'review')}
                      className="min-h-9 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-semibold text-[#101828] transition-colors hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                    >
                      Open Review
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id, 'documents')}
                      className="min-h-9 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                    >
                      Documents
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {activeProject && activeStats && (
          <div className="border-t border-[#E7EAF0] bg-[#F5F7FB]/60 px-5 py-3 text-xs text-[#667085] rounded-b-xl">
            Active project: <strong className="font-semibold text-[#101828]">{activeProject.title}</strong> ·{' '}
            {activeStats.confirmed} confirmed, {activeStats.unclear} unclear, {activeStats.missing} missing.
          </div>
        )}
      </div>
    </div>
  );
}
