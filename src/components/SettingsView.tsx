import { useState } from 'react';
import { AlertCircle, AlertTriangle, Database, Loader2, Lock, Plug, ShieldCheck, Trash2 } from 'lucide-react';
import type { AuthUserProfile } from '../lib/auth';
import type { GmailIntegrationConfig } from '../lib/integrations';
import {
  AccountSecuritySection,
  type EmailChangeActionResult,
  type PasswordChangeActionResult,
} from './AccountSecuritySection';
import type { AccountDeleteActionResult } from './ConfirmAccountDeleteModal';
import { SectionHeader } from './SectionHeader';
import type { ProjectSaveStatus } from './TopBar';

interface SettingsViewProps {
  gmailConfig: GmailIntegrationConfig;
  projectCount: number;
  isLoadingGmailStatus?: boolean;
  isSavingGmailLabel?: boolean;
  gmailLabelExists?: boolean | null;
  gmailLabelError?: string | null;
  user?: AuthUserProfile | null;
  saveStatus?: ProjectSaveStatus;
  sessionExpiresAt?: number | null;
  onOpenProfile?: () => void;
  onSignOut?: () => void;
  onChangeEmail?: (params: {
    newEmail: string;
    currentPassword: string;
  }) => Promise<EmailChangeActionResult>;
  onChangePassword?: (params: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<PasswordChangeActionResult>;
  onRequestAccountDeletion?: (params: {
    currentPassword: string;
    confirmationText: string;
  }) => Promise<AccountDeleteActionResult>;
  onUpdateGmailLabel: (label: string) => void;
  onClearAllProjects: () => void;
  onGoToIntegrations: () => void;
}

export function SettingsView({
  gmailConfig,
  projectCount,
  isLoadingGmailStatus = false,
  isSavingGmailLabel = false,
  gmailLabelExists = null,
  gmailLabelError = null,
  user,
  saveStatus = 'idle',
  sessionExpiresAt,
  onOpenProfile,
  onSignOut,
  onChangeEmail,
  onChangePassword,
  onRequestAccountDeletion,
  onUpdateGmailLabel,
  onClearAllProjects,
  onGoToIntegrations,
}: SettingsViewProps) {
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  const workspaceCards = (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Analysis & Privacy */}
      <section
        aria-labelledby="settings-engine-heading"
        className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="settings-engine-heading" className="text-sm font-semibold text-[#101828]">
              Rule Engine &amp; Privacy
            </h2>
            <p className="text-xs text-[#667085]">
              Deterministic local processing combined with per-user database storage.
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] p-4 text-xs leading-relaxed text-[#475467] space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-[#101828]">Active engine</span>
            <span className="font-mono text-emerald-700 font-semibold">
              Local Rule Engine
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-medium text-[#101828]">External AI APIs</span>
            <span className="font-mono text-[#667085]">Disabled</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-medium text-[#101828]">Database persistence</span>
            <span className="inline-flex items-center gap-1 font-mono text-emerald-700 font-semibold">
              <Database className="h-3 w-3" aria-hidden="true" />
              Supabase PostgreSQL (RLS)
            </span>
          </div>
        </div>

        <div className="flex items-start gap-2 text-xs text-[#667085]">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>
            Both manual requests and future Gmail imports use the exact same local rule engine and save strictly under your authenticated user ID.
          </span>
        </div>
      </section>

      {/* Gmail Default Label & Saved Projects */}
      <section
        aria-labelledby="settings-gmail-heading"
        className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="settings-gmail-heading" className="text-sm font-semibold text-[#101828]">
              Email Import Defaults
            </h2>
            <p className="text-xs text-[#667085]">
              Configure the default Gmail label used when importing requests.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToIntegrations}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-semibold text-[#101828] hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <Plug className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
            <span>Integrations</span>
          </button>
        </div>

        <div>
          <label
            htmlFor="settings-gmail-label"
            className="mb-1.5 block text-xs font-medium text-[#344054]"
          >
            Default Gmail label
          </label>
          <select
            id="settings-gmail-label"
            value={gmailConfig.selectedLabel}
            onChange={(e) => onUpdateGmailLabel(e.target.value)}
            disabled={isSavingGmailLabel || isLoadingGmailStatus}
            aria-busy={isSavingGmailLabel || isLoadingGmailStatus || undefined}
            className="w-full rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-sm text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:cursor-not-allowed disabled:bg-[#F5F7FB] disabled:opacity-70"
          >
            {gmailConfig.availableLabels.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>

          {isLoadingGmailStatus && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#667085]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F46E5]" aria-hidden="true" />
              <span>Checking Gmail connection and labels...</span>
            </p>
          )}

          {isSavingGmailLabel && (
            <p role="status" className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#4F46E5] font-medium">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Saving default Gmail label...</span>
            </p>
          )}

          {gmailLabelError && (
            <p role="alert" className="mt-2 flex items-start gap-1.5 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
              <span>{gmailLabelError}</span>
            </p>
          )}

          {!isSavingGmailLabel &&
            !isLoadingGmailStatus &&
            !gmailLabelError &&
            gmailConfig.status === 'connected' &&
            gmailLabelExists === false && (
              <p
                role="status"
                className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-xs text-amber-900"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                <span>
                  Label &ldquo;{gmailConfig.selectedLabel}&rdquo; does not exist in Gmail yet. Method B will fall back to Inbox or All Mail unless you pick an existing label or create it in Gmail.
                </span>
              </p>
            )}
        </div>

        <div className="border-t border-[#E7EAF0] pt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#101828]">
              Saved projects ({projectCount})
            </div>
            <p className="text-xs text-[#667085]">
              Permanently delete all projects owned by your account.
            </p>
          </div>
          {confirmDeleteAll ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearAllProjects();
                  setConfirmDeleteAll(false);
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                Confirm delete all
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteAll(false)}
                className="inline-flex min-h-9 items-center rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F5F7FB]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDeleteAll(true)}
              disabled={projectCount === 0}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete all projects</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        headingId="settings-heading"
        title="Account & Workspace Settings"
        description="Manage your ScopeWise account credentials, active session, database sync, and Gmail import defaults."
      />

      {user ? (
        <AccountSecuritySection
          user={user}
          projectCount={projectCount}
          saveStatus={saveStatus}
          sessionExpiresAt={sessionExpiresAt}
          onOpenProfile={onOpenProfile}
          onSignOut={onSignOut}
          onChangeEmail={
            onChangeEmail ??
            (async () => ({ ok: false, error: 'Email change handler is not available.' }))
          }
          onChangePassword={
            onChangePassword ??
            (async () => ({ ok: false, error: 'Password change handler is not available.' }))
          }
          onRequestAccountDeletion={
            onRequestAccountDeletion ??
            (async () => ({
              ok: false,
              error: 'Account deletion handler is not available.',
            }))
          }
        >
          {workspaceCards}
        </AccountSecuritySection>
      ) : (
        workspaceCards
      )}
    </div>
  );
}
