import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import {
  requestPasswordReset,
  signInWithEmail,
  signUpWithEmail,
  updatePassword,
  validateEmail,
  validatePassword,
} from '../lib/auth';
import type { SupabaseConfigStatus } from '../lib/supabase';

export type AuthScreenMode = 'login' | 'signup' | 'forgot-password' | 'reset-password';

interface AuthScreenProps {
  configStatus: SupabaseConfigStatus;
  initialMode?: AuthScreenMode;
  sessionNotice?: string | null;
  onPasswordResetComplete?: () => void;
}

export function AuthScreen({
  configStatus,
  initialMode = 'login',
  sessionNotice = null,
  onPasswordResetComplete,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthScreenMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialMode === 'reset-password') {
      setMode('reset-password');
      setErrorMsg(null);
      setInfoMsg(null);
    }
  }, [initialMode]);

  const switchMode = (nextMode: AuthScreenMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    setInfoMsg(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  if (!configStatus.configured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F7FB] px-4 py-10">
        <div className="w-full max-w-lg rounded-2xl border border-[#E7EAF0] bg-white p-6 shadow-xs sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#14213D] text-white">
              <AlertTriangle className="h-5 w-5 text-amber-400" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#101828]">
                ScopeWise — Supabase Configuration Required
              </h1>
              <p className="text-xs text-[#667085]">
                Turn unclear requests into clear project briefs.
              </p>
            </div>
          </div>

          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-950 space-y-2"
          >
            <p className="font-semibold">Authentication and database persistence are not configured yet.</p>
            <p className="text-xs leading-relaxed">
              {configStatus.errorMessage}
            </p>
          </div>

          <div className="rounded-xl border border-[#E7EAF0] bg-[#F5F7FB] p-4 text-xs text-[#344054] space-y-2">
            <div className="font-semibold text-[#101828]">Required frontend environment variables:</div>
            <pre className="overflow-x-auto rounded-lg border border-[#E7EAF0] bg-white p-3 font-mono text-[11px] text-[#101828]">
{`VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key`}
            </pre>
            <p className="text-[#667085]">
              Also apply the SQL migration in{' '}
              <code className="font-mono text-[#101828]">
                supabase/migrations/202612060001_initial_scopewise_schema.sql
              </code>{' '}
              in your Supabase project, then restart the dev server. See{' '}
              <code className="font-mono text-[#101828]">README.md</code> for step-by-step instructions.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMsg(null);
    setInfoMsg(null);

    if (mode === 'login') {
      const emailErr = validateEmail(email);
      if (emailErr) {
        setErrorMsg(emailErr);
        return;
      }
      const passErr = validatePassword(password, 'login');
      if (passErr) {
        setErrorMsg(passErr);
        return;
      }

      setSubmitting(true);
      try {
        await signInWithEmail({ email, password });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'signup') {
      const emailErr = validateEmail(email);
      if (emailErr) {
        setErrorMsg(emailErr);
        return;
      }
      const passErr = validatePassword(password, 'signup');
      if (passErr) {
        setErrorMsg(passErr);
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }

      setSubmitting(true);
      try {
        const result = await signUpWithEmail({
          email,
          password,
          fullName,
        });
        if (result.status === 'confirmation_required') {
          setInfoMsg(
            `Account created for ${result.email}. Check your inbox to confirm your email address, then sign in.`
          );
          setMode('login');
          setPassword('');
          setConfirmPassword('');
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to create account.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'forgot-password') {
      const emailErr = validateEmail(email);
      if (emailErr) {
        setErrorMsg(emailErr);
        return;
      }

      setSubmitting(true);
      try {
        await requestPasswordReset(email);
        setInfoMsg(
          `If an account exists for ${email.trim()}, a password reset email has been sent. Open the link to choose a new password.`
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to send password reset email.'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'reset-password') {
      const passErr = validatePassword(password, 'reset');
      if (passErr) {
        setErrorMsg(passErr);
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }

      setSubmitting(true);
      try {
        await updatePassword(password);
        setInfoMsg('Your password has been updated.');
        setPassword('');
        setConfirmPassword('');
        onPasswordResetComplete?.();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to update password.'
        );
      } finally {
        setSubmitting(false);
      }
    }
  };

  const titleByMode: Record<AuthScreenMode, string> = {
    login: 'Sign in to ScopeWise',
    signup: 'Create your freelancer account',
    'forgot-password': 'Reset your password',
    'reset-password': 'Set a new password',
  };

  const subtitleByMode: Record<AuthScreenMode, string> = {
    login: 'Access your private client briefs, review history, and version snapshots.',
    signup: 'Keep every client request, revision diff, and brief isolated to your own account.',
    'forgot-password': 'Enter your account email and we will send a recovery link.',
    'reset-password': 'Choose a strong password (at least 8 characters) for your ScopeWise account.',
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#F5F7FB] px-4 py-10">
      <div className="mx-auto w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="flex items-center justify-center gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#14213D] text-white shadow-xs"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-5 w-5 text-[#4F46E5]"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 11l3 3L22 4" />
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            </svg>
          </div>
          <div>
            <div className="text-xl font-bold tracking-tight text-[#14213D]">ScopeWise</div>
            <p className="text-xs text-[#667085]">
              Turn unclear requests into clear project briefs.
            </p>
          </div>
        </div>

        {/* Auth Card */}
        <div className="rounded-2xl border border-[#E7EAF0] bg-white p-6 shadow-xs sm:p-7">
          {mode !== 'reset-password' && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-[#E7EAF0] bg-[#F5F7FB] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                  mode === 'login'
                    ? 'bg-white text-[#101828] shadow-xs'
                    : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                Log in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                  mode === 'signup'
                    ? 'bg-white text-[#101828] shadow-xs'
                    : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                Create account
              </button>
            </div>
          )}

          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-[#101828]">
              {titleByMode[mode]}
            </h1>
            <p className="text-xs leading-relaxed text-[#667085]">
              {subtitleByMode[mode]}
            </p>
          </div>

          {sessionNotice && !errorMsg && (
            <div
              role="status"
              className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>{sessionNotice}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{infoMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-full-name"
                  className="mb-1.5 block text-xs font-medium text-[#344054]"
                >
                  Full name <span className="text-[#667085]">(optional)</span>
                </label>
                <input
                  id="auth-full-name"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={submitting}
                  placeholder="Alex Rivera"
                  className="w-full rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2.5 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:opacity-60"
                />
              </div>
            )}

            {mode !== 'reset-password' && (
              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-xs font-medium text-[#344054]"
                >
                  Email address
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#98A2B3]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={submitting}
                    required
                    placeholder="you@studio.com"
                    className="w-full rounded-lg border border-[#E7EAF0] bg-white py-2.5 pr-3.5 pl-9 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:opacity-60"
                  />
                </div>
              </div>
            )}

            {mode !== 'forgot-password' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-[#344054]"
                  >
                    {mode === 'reset-password' ? 'New password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot-password')}
                      className="text-xs font-medium text-[#4F46E5] hover:text-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] rounded"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>

                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#98A2B3]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      mode === 'login' ? 'current-password' : 'new-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                    required
                    placeholder={
                      mode === 'login' ? 'Enter your password' : 'Minimum 8 characters'
                    }
                    className="w-full rounded-lg border border-[#E7EAF0] bg-white py-2.5 pr-10 pl-9 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {(mode === 'signup' || mode === 'reset-password') && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="mb-1.5 block text-xs font-medium text-[#344054]"
                >
                  Confirm password
                </label>
                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#98A2B3]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={submitting}
                    required
                    placeholder="Re-enter your password"
                    className="w-full rounded-lg border border-[#E7EAF0] bg-white py-2.5 pr-10 pl-9 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={
                      showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                    }
                    className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              {submitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>
                {mode === 'login' && (submitting ? 'Signing in...' : 'Sign in')}
                {mode === 'signup' &&
                  (submitting ? 'Creating account...' : 'Create account')}
                {mode === 'forgot-password' &&
                  (submitting ? 'Sending reset link...' : 'Send reset link')}
                {mode === 'reset-password' &&
                  (submitting ? 'Updating password...' : 'Update password')}
              </span>
            </button>
          </form>

          {mode === 'forgot-password' && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-xs font-medium text-[#4F46E5] hover:text-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] rounded"
              >
                Back to sign in
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-2 text-xs text-[#667085]">
          <Lock className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          <span>
            Rule-based analysis stays in your browser · Account projects isolated with Row Level Security.
          </span>
        </div>
      </div>
    </div>
  );
}
