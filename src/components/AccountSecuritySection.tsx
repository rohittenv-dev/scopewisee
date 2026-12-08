import { useState, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import {
  validateEmail,
  validatePassword,
  type AuthUserProfile,
} from '../lib/auth';
import {
  ConfirmAccountDeleteModal,
  type AccountDeleteActionResult,
} from './ConfirmAccountDeleteModal';
import type { ProjectSaveStatus } from './TopBar';

export interface EmailChangeActionResult {
  ok: boolean;
  status?: 'verification_pending' | 'updated';
  pendingEmail?: string | null;
  currentEmail?: string;
  error?: string;
}

export interface PasswordChangeActionResult {
  ok: boolean;
  error?: string;
}

interface AccountSecuritySectionProps {
  user: AuthUserProfile;
  projectCount: number;
  saveStatus: ProjectSaveStatus;
  sessionExpiresAt?: number | null;
  onOpenProfile?: () => void;
  onSignOut?: () => void;
  onChangeEmail: (params: {
    newEmail: string;
    currentPassword: string;
  }) => Promise<EmailChangeActionResult>;
  onChangePassword: (params: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<PasswordChangeActionResult>;
  onRequestAccountDeletion: (params: {
    currentPassword: string;
    confirmationText: string;
  }) => Promise<AccountDeleteActionResult>;
  children?: ReactNode;
}

function formatDateTime(value?: string | number | null): string {
  if (value === null || value === undefined || value === '') {
    return 'Not recorded';
  }
  const date =
    typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Not recorded';
  }
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AccountSecuritySection({
  user,
  projectCount,
  saveStatus,
  sessionExpiresAt,
  onOpenProfile,
  onSignOut,
  onChangeEmail,
  onChangePassword,
  onRequestAccountDeletion,
  children,
}: AccountSecuritySectionProps) {
  // Email change state
  const [newEmail, setNewEmail] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailSuccess, setEmailSuccess] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  // Session & Delete Account modal state
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emailSaving) return;

    setEmailError(null);
    setEmailSuccess(null);

    const emailErr = validateEmail(newEmail);
    if (emailErr) {
      setEmailError(emailErr);
      return;
    }

    if (newEmail.trim().toLowerCase() === user.email.trim().toLowerCase()) {
      setEmailError(
        'New email address must be different from your current registered email.'
      );
      return;
    }

    if (!emailCurrentPassword) {
      setEmailError(
        'Please enter your current password to verify your identity before changing your email.'
      );
      return;
    }

    setEmailSaving(true);
    try {
      const result = await onChangeEmail({
        newEmail: newEmail.trim(),
        currentPassword: emailCurrentPassword,
      });

      if (!result.ok) {
        setEmailError(result.error ?? 'Unable to initiate email change.');
        return;
      }

      setNewEmail('');
      setEmailCurrentPassword('');

      if (result.status === 'updated') {
        setEmailSuccess(
          `Your sign-in email has been updated to ${result.currentEmail ?? newEmail.trim()}.`
        );
      } else {
        const target = result.pendingEmail ?? newEmail.trim();
        setEmailSuccess(
          `Verification link sent for ${target}. Check your inbox (and your current email inbox if confirmation on both addresses is enabled) to complete the change.`
        );
      }
    } catch (err) {
      setEmailError(
        err instanceof Error ? err.message : 'Unable to update email address.'
      );
    } finally {
      setEmailSaving(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordSaving) return;

    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }

    const newPassErr = validatePassword(newPassword, 'reset');
    if (newPassErr) {
      setPasswordError(newPassErr);
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    if (newPassword === currentPassword) {
      setPasswordError(
        'New password must be different from your current password.'
      );
      return;
    }

    setPasswordSaving(true);
    try {
      const result = await onChangePassword({
        currentPassword,
        newPassword,
        confirmPassword: confirmNewPassword,
      });

      if (!result.ok) {
        setPasswordError(result.error ?? 'Unable to update password.');
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordSuccess('Your password has been updated successfully.');
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : 'Unable to update password.'
      );
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleLogoutClick = async () => {
    if (!onSignOut || isSigningOut) return;
    setIsSigningOut(true);
    try {
      await Promise.resolve(onSignOut());
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. ACCOUNT INFORMATION */}
      <section
        aria-labelledby="settings-account-heading"
        className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#14213D] text-white">
              <User className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="settings-account-heading"
                className="text-sm font-semibold text-[#101828]"
              >
                Account Information
              </h2>
              <p className="text-xs text-[#667085]">
                Signed in via Supabase Auth · Profile and project records are isolated with Row Level Security.
              </p>
            </div>
          </div>

          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg bg-[#4F46E5] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Freelancer Profile</span>
            </button>
          )}
        </div>

        <div className="grid gap-4 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label
              htmlFor="settings-registered-email"
              className="block text-[#667085]"
            >
              Registered email (read-only)
            </label>
            <div className="relative mt-1">
              <input
                id="settings-registered-email"
                type="email"
                value={user.email}
                readOnly
                disabled
                aria-readonly="true"
                className="h-9 w-full cursor-not-allowed rounded-lg border border-[#E7EAF0] bg-white px-3 pr-8 text-xs font-medium text-[#101828]"
              />
              <Lock
                className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#98A2B3]"
                aria-hidden="true"
              />
            </div>
          </div>

          <div>
            <div className="text-[#667085]">Account created</div>
            <div className="mt-2 font-medium text-[#101828] tabular-nums">
              {formatDateTime(user.createdAt)}
            </div>
          </div>

          <div>
            <div className="text-[#667085]">Account status</div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {user.emailConfirmedAt
                    ? 'Active · Email verified'
                    : 'Active · Authenticated'}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#667085]">
          <div>
            Profile name:{' '}
            <strong className="font-medium text-[#101828]">
              {user.fullName || 'Not set'}
            </strong>
          </div>
          <div>
            Sync status:{' '}
            <strong className="font-medium text-[#101828]">
              {saveStatus === 'saving'
                ? 'Saving changes...'
                : saveStatus === 'error'
                  ? 'Save error — retry in top bar'
                  : 'Synced to Supabase'}
            </strong>
          </div>
        </div>
      </section>

      {/* 2. EMAIL MANAGEMENT & 3. PASSWORD MANAGEMENT */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Email Management */}
        <section
          aria-labelledby="settings-email-heading"
          className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#F5F7FB] border border-[#E7EAF0] text-[#4F46E5]">
              <Mail className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="settings-email-heading"
                className="text-sm font-semibold text-[#101828]"
              >
                Email Management
              </h2>
              <p className="text-xs text-[#667085]">
                Change your Supabase Auth sign-in email with email verification.
              </p>
            </div>
          </div>

          {user.pendingEmail && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
            >
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                Pending verification: confirm the link sent for{' '}
                <strong className="font-semibold">{user.pendingEmail}</strong>{' '}
                to complete your email update.
              </span>
            </div>
          )}

          {emailSuccess && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{emailSuccess}</span>
            </div>
          )}

          {emailError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{emailError}</span>
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
            <div>
              <label
                htmlFor="settings-new-email"
                className="mb-1.5 block text-xs font-medium text-[#344054]"
              >
                New email address
              </label>
              <input
                id="settings-new-email"
                type="email"
                autoComplete="email"
                value={newEmail}
                onChange={(e) => {
                  setNewEmail(e.target.value);
                  if (emailError) setEmailError(null);
                  if (emailSuccess) setEmailSuccess(null);
                }}
                disabled={emailSaving}
                placeholder="new-email@studio.com"
                className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:bg-[#F5F7FB] disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="settings-email-current-password"
                className="mb-1.5 block text-xs font-medium text-[#344054]"
              >
                Current password
              </label>
              <div className="relative">
                <input
                  id="settings-email-current-password"
                  type={showEmailPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={emailCurrentPassword}
                  onChange={(e) => {
                    setEmailCurrentPassword(e.target.value);
                    if (emailError) setEmailError(null);
                  }}
                  disabled={emailSaving}
                  placeholder="Re-enter your current password"
                  className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white pl-3 pr-10 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:bg-[#F5F7FB] disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowEmailPassword((v) => !v)}
                  aria-label={
                    showEmailPassword
                      ? 'Hide current password'
                      : 'Show current password'
                  }
                  className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]"
                >
                  {showEmailPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-[#667085]">
              Supabase Auth handles email verification and only updates your sign-in address after confirmation. Profile records in{' '}
              <code className="font-mono">public.profiles</code> do not store or edit email addresses.
            </p>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={emailSaving || !newEmail.trim() || !emailCurrentPassword}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                {emailSaving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Updating email...</span>
                  </>
                ) : (
                  <span>Update email</span>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* Password Management */}
        <section
          aria-labelledby="settings-password-heading"
          className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#F5F7FB] border border-[#E7EAF0] text-[#4F46E5]">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="settings-password-heading"
                className="text-sm font-semibold text-[#101828]"
              >
                Password Management
              </h2>
              <p className="text-xs text-[#667085]">
                Verify your current password before setting a new one (minimum 8 characters).
              </p>
            </div>
          </div>

          {passwordSuccess && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{passwordSuccess}</span>
            </div>
          )}

          {passwordError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{passwordError}</span>
            </div>
          )}

          <form onSubmit={handlePasswordSubmit} className="space-y-3.5" noValidate>
            <div>
              <label
                htmlFor="settings-current-password"
                className="mb-1.5 block text-xs font-medium text-[#344054]"
              >
                Current password
              </label>
              <div className="relative">
                <input
                  id="settings-current-password"
                  type={showCurrentPass ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (passwordError) setPasswordError(null);
                    if (passwordSuccess) setPasswordSuccess(null);
                  }}
                  disabled={passwordSaving}
                  placeholder="Enter your current password"
                  className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white pl-3 pr-10 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:bg-[#F5F7FB] disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPass((v) => !v)}
                  aria-label={
                    showCurrentPass
                      ? 'Hide current password'
                      : 'Show current password'
                  }
                  className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]"
                >
                  {showCurrentPass ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="settings-new-password"
                className="mb-1.5 block text-xs font-medium text-[#344054]"
              >
                New password
              </label>
              <div className="relative">
                <input
                  id="settings-new-password"
                  type={showNewPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (passwordError) setPasswordError(null);
                  }}
                  disabled={passwordSaving}
                  placeholder="Minimum 8 characters"
                  className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white pl-3 pr-10 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:bg-[#F5F7FB] disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass((v) => !v)}
                  aria-label={showNewPass ? 'Hide new password' : 'Show new password'}
                  className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]"
                >
                  {showNewPass ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="settings-confirm-password"
                className="mb-1.5 block text-xs font-medium text-[#344054]"
              >
                Confirm new password
              </label>
              <div className="relative">
                <input
                  id="settings-confirm-password"
                  type={showConfirmPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => {
                    setConfirmNewPassword(e.target.value);
                    if (passwordError) setPasswordError(null);
                  }}
                  disabled={passwordSaving}
                  placeholder="Re-enter your new password"
                  className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white pl-3 pr-10 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:bg-[#F5F7FB] disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPass((v) => !v)}
                  aria-label={
                    showConfirmPass
                      ? 'Hide confirm password'
                      : 'Show confirm password'
                  }
                  className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]"
                >
                  {showConfirmPass ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={
                  passwordSaving ||
                  !currentPassword ||
                  !newPassword ||
                  !confirmNewPassword
                }
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                {passwordSaving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Updating password...</span>
                  </>
                ) : (
                  <span>Update password</span>
                )}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* 4. SESSION MANAGEMENT */}
      <section
        aria-labelledby="settings-sessions-heading"
        className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="settings-sessions-heading"
                className="text-sm font-semibold text-[#101828]"
              >
                Session Management
              </h2>
              <p className="text-xs text-[#667085]">
                Current browser authentication state and secure sign-out.
              </p>
            </div>
          </div>

          {onSignOut && (
            <button
              type="button"
              onClick={handleLogoutClick}
              disabled={isSigningOut}
              className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#101828] transition-colors hover:bg-[#F5F7FB] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              {isSigningOut ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-3.5 w-3.5 text-[#475467]" aria-hidden="true" />
              )}
              <span>{isSigningOut ? 'Signing out...' : 'Log out'}</span>
            </button>
          )}
        </div>

        <div className="grid gap-3 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] p-4 text-xs sm:grid-cols-3">
          <div>
            <div className="text-[#667085]">Current session</div>
            <div className="mt-1 font-semibold text-emerald-700">
              Authenticated (this browser)
            </div>
          </div>
          <div>
            <div className="text-[#667085]">Last sign-in</div>
            <div className="mt-1 font-medium text-[#101828] tabular-nums">
              {formatDateTime(user.lastSignInAt)}
            </div>
          </div>
          <div>
            <div className="text-[#667085]">Token refresh window</div>
            <div className="mt-1 font-medium text-[#101828] tabular-nums">
              {sessionExpiresAt
                ? `Auto-refresh before ${formatDateTime(sessionExpiresAt)}`
                : 'Automatic token refresh enabled'}
            </div>
          </div>
        </div>

        <p className="text-xs text-[#667085]">
          Your active session is restored automatically on browser refresh via Supabase Auth. ScopeWise only inspects this browser&apos;s active session and does not claim to list remote devices.
        </p>
      </section>

      {children}

      {/* 5. DANGER ZONE — PERMANENT ACCOUNT DELETION */}
      <section
        aria-labelledby="settings-danger-zone-heading"
        className="rounded-xl border border-red-200 bg-white p-5 shadow-xs space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h2
                id="settings-danger-zone-heading"
                className="text-sm font-semibold text-red-900"
              >
                Danger Zone · Permanent Account Deletion
              </h2>
              <p className="text-xs leading-relaxed text-[#475467]">
                Permanently close your ScopeWise freelancer account. Recent password re-authentication and explicit typed confirmation are required, and a user can only request deletion of their own account.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setDeleteModalOpen(true)}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 self-start rounded-lg border border-red-300 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Delete account...</span>
          </button>
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-3 text-xs text-amber-950">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            <strong className="font-semibold">Data-retention safeguard active:</strong>{' '}
            Because <code className="font-mono">public.projects</code> currently links to{' '}
            <code className="font-mono">auth.users</code> with{' '}
            <code className="font-mono">ON DELETE CASCADE</code>, permanent account removal requires server-side Edge Function deployment and explicit approval of the project data-retention policy so existing projects are never destroyed unintentionally.
          </p>
        </div>
      </section>

      {deleteModalOpen && (
        <ConfirmAccountDeleteModal
          userEmail={user.email}
          projectCount={projectCount}
          onConfirmDelete={onRequestAccountDeletion}
          onCancel={() => setDeleteModalOpen(false)}
        />
      )}
    </div>
  );
}
