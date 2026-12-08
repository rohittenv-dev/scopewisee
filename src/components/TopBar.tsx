import {
  AlertCircle,
  Check,
  CloudCheck,
  Copy,
  FileDown,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Sparkles,
} from 'lucide-react';
import type { RequestSource } from '../lib/projects';
import { InlineProjectTitle, type RenameResult } from './InlineProjectTitle';
import { ProjectSourceBadge } from './ProjectSourceBadge';

export type ProjectSaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type PdfDownloadStatus = 'idle' | 'generating' | 'downloaded' | 'error';

interface TopBarProps {
  title: string;
  subtitle: string;
  activeProjectTitle?: string | null;
  activeProjectSubtitleSuffix?: string;
  onRenameActiveProject?: (nextTitle: string) => Promise<RenameResult>;
  activeProjectSource?: RequestSource | null;
  hasActiveProject: boolean;
  onOpenMobileMenu: () => void;
  onCopyAll: () => void;
  onDownloadPdf?: () => void;
  pdfDownloadStatus?: PdfDownloadStatus;
  onLoadSample: () => void;
  copyState: 'idle' | 'all' | 'questions';
  saveStatus?: ProjectSaveStatus;
  saveErrorMessage?: string | null;
  onRetrySave?: () => void;
  userEmail?: string | null;
  onSignOut?: () => void;
}

export function TopBar({
  title,
  subtitle,
  activeProjectTitle = null,
  activeProjectSubtitleSuffix,
  onRenameActiveProject,
  activeProjectSource,
  hasActiveProject,
  onOpenMobileMenu,
  onCopyAll,
  onDownloadPdf,
  pdfDownloadStatus = 'idle',
  onLoadSample,
  copyState,
  saveStatus = 'idle',
  saveErrorMessage = null,
  onRetrySave,
  userEmail,
  onSignOut,
}: TopBarProps) {
  const isGeneratingPdf = pdfDownloadStatus === 'generating';
  return (
    <header className="sticky top-0 z-20 border-b border-[#E7EAF0] bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E7EAF0] bg-white text-[#101828] hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-lg font-semibold tracking-tight text-[#101828] sm:text-xl">
                {title}
              </h1>
              {activeProjectSource && <ProjectSourceBadge source={activeProjectSource} />}
            </div>
            {activeProjectTitle ? (
              <InlineProjectTitle
                title={activeProjectTitle}
                suffix={activeProjectSubtitleSuffix}
                onSave={onRenameActiveProject}
                variant="topbar"
              />
            ) : (
              <p className="truncate text-xs text-[#667085]">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {saveStatus === 'saving' && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-[#4F46E5]"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span className="hidden sm:inline">Saving...</span>
            </span>
          )}

          {saveStatus === 'saved' && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700"
            >
              <CloudCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Saved</span>
            </span>
          )}

          {saveStatus === 'error' && (
            <div
              role="alert"
              title={saveErrorMessage ?? 'Failed to save project changes'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Save failed</span>
              {onRetrySave && (
                <button
                  type="button"
                  onClick={onRetrySave}
                  className="ml-1 underline font-semibold hover:text-red-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          <div className="hidden xl:inline-flex items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-3 py-1.5 text-xs font-medium text-[#475467]">
            <Lock className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>Local rules · Synced per account</span>
          </div>

          {hasActiveProject ? (
            <>
              {onDownloadPdf && (
                <button
                  type="button"
                  onClick={onDownloadPdf}
                  disabled={isGeneratingPdf}
                  aria-busy={isGeneratingPdf}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-xs font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
                >
                  {isGeneratingPdf ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" aria-hidden="true" />
                      <span className="hidden sm:inline">Generating...</span>
                      <span className="sm:hidden">PDF...</span>
                    </>
                  ) : pdfDownloadStatus === 'downloaded' ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      <span className="hidden sm:inline">Downloaded</span>
                      <span className="sm:hidden">Saved</span>
                    </>
                  ) : (
                    <>
                      <FileDown className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />
                      <span className="hidden sm:inline">Download PDF</span>
                      <span className="sm:hidden">PDF</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={onCopyAll}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
              >
                {copyState === 'all' ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Copied brief</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Copy brief</span>
                    <span className="sm:hidden">Copy</span>
                  </>
                )}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
              <span>Try sample</span>
            </button>
          )}

          {userEmail && onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              title={`Signed in as ${userEmail} — Click to log out`}
              aria-label={`Log out (${userEmail})`}
              className="hidden md:inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-xs font-medium text-[#475467] transition-colors hover:bg-[#F5F7FB] hover:text-[#101828] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Log out</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
