import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACCOUNT_DELETE_CONFIRMATION_PHRASE,
  type AccountDeletionOutcome,
} from '../lib/auth';

export interface AccountDeleteActionResult {
  ok: boolean;
  outcome?: AccountDeletionOutcome;
  error?: string;
}

interface ConfirmAccountDeleteModalProps {
  userEmail: string;
  projectCount: number;
  onConfirmDelete: (params: {
    currentPassword: string;
    confirmationText: string;
  }) => Promise<AccountDeleteActionResult>;
  onCancel: () => void;
}

export function ConfirmAccountDeleteModal({
  userEmail,
  projectCount,
  onConfirmDelete,
  onCancel,
}: ConfirmAccountDeleteModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmationText, setConfirmationText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [safeguardNotice, setSafeguardNotice] = useState<string | null>(null);

  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    cancelButtonRef.current?.focus();
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [submitting, onCancel]);

  const phraseMatches =
    confirmationText.trim() === ACCOUNT_DELETE_CONFIRMATION_PHRASE;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setError(null);
    setSafeguardNotice(null);

    if (!currentPassword) {
      setError('Please enter your current password to re-authenticate.');
      return;
    }

    if (!phraseMatches) {
      setError(
        `Please type "${ACCOUNT_DELETE_CONFIRMATION_PHRASE}" exactly to confirm.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await onConfirmDelete({
        currentPassword,
        confirmationText,
      });
      if (!isMountedRef.current) return;

      if (!result.ok) {
        setError(result.error ?? 'Unable to verify account deletion request.');
        return;
      }

      if (result.outcome?.status === 'blocked_pending_retention_review') {
        setSafeguardNotice(result.outcome.message);
        setCurrentPassword('');
        return;
      }

      onCancel();
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to process account deletion request.'
      );
    } finally {
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-account-delete-title"
      aria-describedby="confirm-account-delete-description"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        onClick={() => {
          if (!submitting) onCancel();
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-lg rounded-xl border border-[#E7EAF0] bg-white p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="confirm-account-delete-title"
                className="text-base font-semibold text-[#101828]"
              >
                Permanent account deletion
              </h2>
              <p
                id="confirm-account-delete-description"
                className="mt-1 text-xs leading-relaxed text-[#475467]"
              >
                Re-authenticate for{' '}
                <strong className="font-semibold text-[#101828]">
                  {userEmail}
                </strong>{' '}
                before requesting permanent account removal.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Close account deletion dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#667085] transition-colors hover:bg-[#F5F7FB] hover:text-[#101828] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-lg border border-red-200 bg-red-50/70 p-3.5 text-xs text-red-950 space-y-1.5">
          <div className="font-semibold">Consequences of permanent deletion:</div>
          <ul className="list-disc pl-4 space-y-1 text-red-900">
            <li>
              Your authentication credentials and access to ScopeWise will be permanently removed.
            </li>
            <li>
              Your profile record (<code className="font-mono">public.profiles</code>) will be erased.
            </li>
            <li>
              You currently have{' '}
              <strong className="font-semibold">
                {projectCount} {projectCount === 1 ? 'saved project' : 'saved projects'}
              </strong>
              . Because <code className="font-mono">public.projects</code> uses{' '}
              <code className="font-mono">ON DELETE CASCADE</code>, live account deletion is paused until the project data-retention policy and Edge Function are approved and deployed.
            </li>
          </ul>
        </div>

        {safeguardNotice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>{safeguardNotice}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="delete-account-password"
              className="mb-1.5 block text-xs font-medium text-[#344054]"
            >
              Current password (required to re-authenticate)
            </label>
            <div className="relative">
              <KeyRound
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#98A2B3]"
                aria-hidden="true"
              />
              <input
                id="delete-account-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (error) setError(null);
                }}
                disabled={submitting}
                placeholder="Enter your current password"
                className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white pr-10 pl-9 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:bg-[#F5F7FB] disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="delete-account-confirmation"
              className="mb-1.5 block text-xs font-medium text-[#344054]"
            >
              Type{' '}
              <code className="rounded bg-[#F5F7FB] px-1.5 py-0.5 font-mono font-semibold text-red-700">
                {ACCOUNT_DELETE_CONFIRMATION_PHRASE}
              </code>{' '}
              to confirm
            </label>
            <input
              id="delete-account-confirmation"
              type="text"
              value={confirmationText}
              onChange={(e) => {
                setConfirmationText(e.target.value);
                if (error) setError(null);
              }}
              disabled={submitting}
              placeholder={ACCOUNT_DELETE_CONFIRMATION_PHRASE}
              className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm font-mono text-[#101828] placeholder:text-[#98A2B3] focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:bg-[#F5F7FB] disabled:opacity-60"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E7EAF0] pt-4">
            <button
              ref={cancelButtonRef}
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[#E7EAF0] bg-white px-4 py-2 text-xs font-semibold text-[#101828] transition-colors hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !currentPassword || !phraseMatches}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Verify &amp; delete account</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
