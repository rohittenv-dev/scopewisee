import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import {
  MAX_DISPLAY_NAME_LENGTH,
  normalizeDisplayName,
  validateDisplayName,
  type AuthUserProfile,
} from '../lib/auth';
import { SectionHeader } from './SectionHeader';

export interface ProfileUpdateResult {
  ok: boolean;
  profile?: AuthUserProfile;
  error?: string;
}

interface ProfileViewProps {
  profile: AuthUserProfile;
  isHydratingProfile?: boolean;
  onSaveProfile: (nextDisplayName: string) => Promise<ProfileUpdateResult>;
}

export function ProfileView({
  profile,
  isHydratingProfile = false,
  onSaveProfile,
}: ProfileViewProps) {
  const savedDisplayName = profile.fullName ?? '';
  const [draftName, setDraftName] = useState(savedDisplayName);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isSavingRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastSyncedRef = useRef<{ id: string; fullName: string | null }>({
    id: profile.id,
    fullName: profile.fullName,
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const normalizedDraft = normalizeDisplayName(draftName);
  const normalizedSaved = normalizeDisplayName(savedDisplayName);
  const isDirty = normalizedDraft !== normalizedSaved || draftName.trim() !== savedDisplayName.trim();

  // Sync draft when user switches or when initial profile fetch hydrates from Supabase
  useEffect(() => {
    const prev = lastSyncedRef.current;
    if (prev.id !== profile.id) {
      lastSyncedRef.current = { id: profile.id, fullName: profile.fullName };
      setDraftName(profile.fullName ?? '');
      setErrorMessage(null);
      setSuccessMessage(null);
      return;
    }

    if (prev.fullName !== profile.fullName) {
      lastSyncedRef.current = { id: profile.id, fullName: profile.fullName };
      if (!isSavingRef.current && !isDirty) {
        setDraftName(profile.fullName ?? '');
      }
    }
  }, [profile.id, profile.fullName, isDirty]);

  const avatarSource = normalizedDraft || profile.fullName || profile.email || '?';
  const avatarInitial = avatarSource.charAt(0).toUpperCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isSavingRef.current) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    const validation = validateDisplayName(draftName);
    if (!validation.ok) {
      setErrorMessage(validation.error);
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);

    try {
      const result = await onSaveProfile(validation.fullName);
      if (!isMountedRef.current) return;

      if (!result.ok) {
        setErrorMessage(result.error ?? 'Unable to save profile changes.');
        return;
      }

      const persistedName = result.profile?.fullName ?? validation.fullName;
      lastSyncedRef.current = { id: profile.id, fullName: persistedName };
      setDraftName(persistedName);
      setSuccessMessage('Profile updated. Your display name has been saved.');
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save profile changes.'
      );
    } finally {
      isSavingRef.current = false;
      if (isMountedRef.current) {
        setIsSaving(false);
      }
    }
  };

  const handleCancel = () => {
    if (isSaving) return;
    setDraftName(savedDisplayName);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const formatTimestamp = (iso?: string | null): string => {
    if (!iso) return 'Not recorded';
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return 'Not recorded';
    return parsed.toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        headingId="profile-heading"
        title="Freelancer Profile"
        description="View your account identity and update your display name stored in your private ScopeWise profile."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Main Profile Form Card */}
        <section
          aria-labelledby="profile-details-heading"
          className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs sm:p-6 lg:col-span-7 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7EAF0] pb-4">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#4F46E5] text-base font-bold text-white shadow-xs"
                aria-hidden="true"
              >
                {avatarInitial}
              </span>
              <div className="min-w-0">
                <h2
                  id="profile-details-heading"
                  className="truncate text-base font-semibold text-[#101828]"
                >
                  {profile.fullName || 'Freelancer Account'}
                </h2>
                <p className="truncate text-xs text-[#667085]">{profile.email}</p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Authenticated</span>
            </span>
          </div>

          {isHydratingProfile && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-3.5 py-2.5 text-xs text-[#475467]"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F46E5]" aria-hidden="true" />
              <span>Loading your latest profile details...</span>
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800"
            >
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>{successMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                aria-label="Dismiss success message"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="profile-display-name"
                className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#344054]"
              >
                <span>Display name</span>
                <span className="font-mono text-[11px] text-[#667085] tabular-nums">
                  {draftName.trim().length} / {MAX_DISPLAY_NAME_LENGTH}
                </span>
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]"
                  aria-hidden="true"
                />
                <input
                  id="profile-display-name"
                  type="text"
                  value={draftName}
                  maxLength={MAX_DISPLAY_NAME_LENGTH}
                  disabled={isSaving}
                  onChange={(e) => {
                    setDraftName(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                    if (successMessage) setSuccessMessage(null);
                  }}
                  placeholder="Enter your name or studio display name"
                  aria-invalid={Boolean(errorMessage)}
                  className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white pl-9 pr-3 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:cursor-not-allowed disabled:bg-[#F5F7FB] disabled:text-[#667085]"
                />
              </div>
              <p className="mt-1.5 text-xs text-[#667085]">
                Shown in your ScopeWise sidebar and workspace account summary. Must be between 2 and {MAX_DISPLAY_NAME_LENGTH} characters.
              </p>
            </div>

            <div>
              <label
                htmlFor="profile-registered-email"
                className="mb-1.5 block text-xs font-medium text-[#344054]"
              >
                Registered email address
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]"
                  aria-hidden="true"
                />
                <input
                  id="profile-registered-email"
                  type="email"
                  value={profile.email}
                  readOnly
                  disabled
                  aria-readonly="true"
                  className="h-10 w-full cursor-not-allowed rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] pl-9 pr-9 text-sm text-[#475467]"
                />
                <Lock
                  className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#98A2B3]"
                  aria-hidden="true"
                />
              </div>
              <p className="mt-1.5 text-xs text-[#667085]">
                Your sign-in email is managed by Supabase Authentication and cannot be changed from profile settings.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E7EAF0] pt-4">
              <button
                type="button"
                onClick={handleCancel}
                disabled={isSaving || !isDirty}
                className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[#E7EAF0] bg-white px-4 py-2 text-xs font-semibold text-[#344054] transition-colors hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving || !isDirty}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Saving changes...</span>
                  </>
                ) : (
                  <span>Save changes</span>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* Account Protection & Sync Card */}
        <section
          aria-labelledby="profile-security-heading"
          className="rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs sm:p-6 lg:col-span-5 space-y-4 self-start"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#14213D] text-white">
              <Lock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="profile-security-heading"
                className="text-sm font-semibold text-[#101828]"
              >
                Account Access &amp; Privacy
              </h2>
              <p className="text-xs text-[#667085]">
                Strict per-user isolation enforced by Row Level Security.
              </p>
            </div>
          </div>

          <dl className="divide-y divide-[#E7EAF0] rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-4 text-xs">
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="text-[#667085]">Current display name</dt>
              <dd className="font-medium text-[#101828] truncate max-w-[60%]">
                {profile.fullName || 'Not set'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="text-[#667085]">Profile storage</dt>
              <dd className="font-mono font-semibold text-emerald-700">
                Supabase profiles (RLS)
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="text-[#667085]">Last updated</dt>
              <dd className="font-medium text-[#101828] tabular-nums">
                {formatTimestamp(profile.updatedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="text-[#667085]">Account created</dt>
              <dd className="font-medium text-[#101828] tabular-nums">
                {formatTimestamp(profile.createdAt)}
              </dd>
            </div>
          </dl>

          <p className="text-xs leading-relaxed text-[#667085]">
            Only your active authenticated session can read or update your own profile record. Other users cannot view or modify your profile or projects.
          </p>
        </section>
      </div>
    </div>
  );
}
