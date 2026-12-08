import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import { requireSupabaseClient } from './supabase';

export interface AuthUserProfile {
  id: string;
  email: string;
  fullName: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  pendingEmail?: string | null;
  emailConfirmedAt?: string | null;
  lastSignInAt?: string | null;
}

export const MAX_DISPLAY_NAME_LENGTH = 80;
export const DEFAULT_PROFILE_TIMEOUT_MS = 15_000;
export const ACCOUNT_DELETE_CONFIRMATION_PHRASE = 'DELETE MY ACCOUNT';

export function normalizeDisplayName(input: string): string {
  return input.trim().replace(/\s+/g, ' ');
}

export function validateDisplayName(
  input: string
): { ok: true; fullName: string } | { ok: false; error: string } {
  const normalized = normalizeDisplayName(input);
  if (!normalized) {
    return { ok: false, error: 'Display name cannot be empty.' };
  }
  if (normalized.length < 2) {
    return { ok: false, error: 'Display name must be at least 2 characters long.' };
  }
  if (normalized.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      ok: false,
      error: `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, fullName: normalized };
}

export type SignUpOutcome =
  | {
      status: 'signed_in';
      user: User;
      session: Session;
    }
  | {
      status: 'confirmation_required';
      email: string;
    };

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) {
    return 'Please enter your email address.';
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return 'Please enter a valid email address.';
  }
  return null;
}

export function validatePassword(
  password: string,
  mode: 'login' | 'signup' | 'reset' = 'login'
): string | null {
  if (!password) {
    return 'Please enter your password.';
  }
  if ((mode === 'signup' || mode === 'reset') && password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  return null;
}

export function normalizeAuthError(error: unknown): string {
  const rawMessage =
    error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
      ? error.message
      : typeof error === 'string'
        ? error
        : '';

  const lower = rawMessage.toLowerCase();

  if (!rawMessage) {
    return 'Authentication failed. Please try again.';
  }
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (
    lower.includes('already registered') ||
    lower.includes('already exists') ||
    lower.includes('user_already_exists')
  ) {
    return 'An account with this email already exists. Try signing in or resetting your password.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address using the link sent to your inbox before signing in.';
  }
  if (lower.includes('jwt expired') || lower.includes('session_not_found') || lower.includes('refresh_token')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (lower.includes('otp_expired') || lower.includes('expired') || lower.includes('invalid token')) {
    return 'This reset link is invalid or has expired. Request a new password reset email.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'Permission denied: you can only view and update your own profile.';
  }
  if (lower.includes('relation "public.profiles" does not exist') || lower.includes('could not find the table')) {
    return 'Profile storage table is missing. Ensure the ScopeWise database migration has been applied.';
  }
  if (
    lower.includes('aborterror') ||
    lower.includes('signal is aborted') ||
    lower.includes('timed out')
  ) {
    return 'The request timed out. Please check your connection and try again.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network')) {
    return 'Unable to reach Supabase. Check your internet connection and Supabase configuration.';
  }
  if (lower.includes('password should be at least')) {
    return 'Password must be at least 8 characters long.';
  }
  if (lower.includes('same_password') || lower.includes('different from the old password') || lower.includes('new password should be different')) {
    return 'New password must be different from your current password.';
  }
  if (lower.includes('weak_password')) {
    return 'Please choose a stronger password (at least 8 characters).';
  }
  if (lower.includes('same_email') || lower.includes('new email should be different')) {
    return 'New email address must be different from your current registered email.';
  }
  if (lower.includes('email_address_invalid') || lower.includes('unable to validate email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('reauthentication') || lower.includes('requires recent login')) {
    return 'Please re-enter your current password to verify your identity before continuing.';
  }

  return rawMessage;
}

export async function signUpWithEmail(
  params: { email: string; password: string; fullName?: string },
  client?: SupabaseClient
): Promise<SignUpOutcome> {
  const sb = requireSupabaseClient(client);
  const email = params.email.trim();
  const fullName = params.fullName?.trim() || undefined;

  const { data, error } = await sb.auth.signUp({
    email,
    password: params.password,
    options: {
      data: fullName ? { full_name: fullName } : undefined,
      emailRedirectTo:
        typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  });

  if (error) {
    throw new Error(normalizeAuthError(error));
  }

  if (data.session && data.user) {
    return {
      status: 'signed_in',
      user: data.user,
      session: data.session,
    };
  }

  return {
    status: 'confirmation_required',
    email,
  };
}

export async function signInWithEmail(
  params: { email: string; password: string },
  client?: SupabaseClient
): Promise<{ user: User; session: Session }> {
  const sb = requireSupabaseClient(client);
  const { data, error } = await sb.auth.signInWithPassword({
    email: params.email.trim(),
    password: params.password,
  });

  if (error || !data.session || !data.user) {
    throw new Error(normalizeAuthError(error ?? 'Invalid login credentials.'));
  }

  return { user: data.user, session: data.session };
}

export async function signOutUser(client?: SupabaseClient): Promise<void> {
  const sb = requireSupabaseClient(client);
  const { error } = await sb.auth.signOut();
  if (error) {
    throw new Error(normalizeAuthError(error));
  }
}

export async function requestPasswordReset(
  email: string,
  client?: SupabaseClient
): Promise<void> {
  const sb = requireSupabaseClient(client);
  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/` : undefined;
  const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
    redirectTo,
  });
  if (error) {
    throw new Error(normalizeAuthError(error));
  }
}

export async function updatePassword(
  newPassword: string,
  client?: SupabaseClient
): Promise<void> {
  const sb = requireSupabaseClient(client);
  const { error } = await sb.auth.updateUser({ password: newPassword });
  if (error) {
    throw new Error(normalizeAuthError(error));
  }
}

export async function getVerifiedAuthenticatedUser(
  client?: SupabaseClient
): Promise<User> {
  const sb = requireSupabaseClient(client);
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user?.id) {
    throw new Error(
      normalizeAuthError(
        error ?? 'Your session is missing or expired. Please sign in again.'
      )
    );
  }
  return data.user;
}

export async function fetchUserProfile(
  user: User,
  client?: SupabaseClient
): Promise<AuthUserProfile> {
  const sb = requireSupabaseClient(client);
  const fallbackName =
    typeof user.user_metadata?.full_name === 'string' &&
    user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : null;

  const { data, error } = await sb
    .from('profiles')
    .select('id, full_name, created_at, updated_at')
    .eq('id', user.id)
    .maybeSingle();

  const baseMetadata = {
    pendingEmail: user.new_email ?? null,
    emailConfirmedAt: user.email_confirmed_at ?? null,
    lastSignInAt: user.last_sign_in_at ?? null,
  };

  if (error) {
    return {
      id: user.id,
      email: user.email ?? '',
      fullName: fallbackName,
      createdAt: user.created_at ?? null,
      updatedAt: null,
      ...baseMetadata,
    };
  }

  // If a profiles row exists for this user, it is authoritative over auth metadata
  if (data && typeof data === 'object') {
    const row = data as {
      id?: unknown;
      full_name?: unknown;
      created_at?: unknown;
      updated_at?: unknown;
    };
    if (typeof row.id === 'string' && row.id !== user.id) {
      return {
        id: user.id,
        email: user.email ?? '',
        fullName: fallbackName,
        createdAt: user.created_at ?? null,
        updatedAt: null,
        ...baseMetadata,
      };
    }

    return {
      id: user.id,
      email: user.email ?? '',
      fullName:
        typeof row.full_name === 'string' && row.full_name.trim()
          ? row.full_name.trim()
          : null,
      createdAt:
        typeof row.created_at === 'string' ? row.created_at : (user.created_at ?? null),
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
      ...baseMetadata,
    };
  }

  return {
    id: user.id,
    email: user.email ?? '',
    fullName: fallbackName,
    createdAt: user.created_at ?? null,
    updatedAt: null,
    ...baseMetadata,
  };
}

class ProfileTimeoutError extends Error {
  constructor(
    message = 'Saving your profile timed out. Please check your connection and try again.'
  ) {
    super(message);
    this.name = 'ProfileTimeoutError';
  }
}

async function withProfileTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  const effectiveTimeoutMs =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : DEFAULT_PROFILE_TIMEOUT_MS;

  let timerId: ReturnType<typeof globalThis.setTimeout> | null = null;
  let timedOut = false;

  const operationPromise = Promise.resolve().then(() => operation(controller.signal));
  operationPromise.catch(() => {});

  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new ProfileTimeoutError());
    }, effectiveTimeoutMs);
  });

  try {
    return await Promise.race([operationPromise, timeoutPromise]);
  } catch (err) {
    if (timedOut || err instanceof ProfileTimeoutError) {
      throw err instanceof ProfileTimeoutError ? err : new ProfileTimeoutError();
    }
    throw err;
  } finally {
    if (timerId !== null) {
      globalThis.clearTimeout(timerId);
    }
  }
}

export async function updateUserProfile(
  params: { userId: string; fullName: string },
  client?: SupabaseClient,
  options?: { timeoutMs?: number }
): Promise<AuthUserProfile> {
  const validation = validateDisplayName(params.fullName);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const expectedUserId = typeof params.userId === 'string' ? params.userId.trim() : '';
  if (!expectedUserId) {
    throw new Error('Authentication required: user ID is missing.');
  }

  const sb = requireSupabaseClient(client);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROFILE_TIMEOUT_MS;

  return withProfileTimeout(async (signal) => {
    const verifiedUser = await getVerifiedAuthenticatedUser(sb);
    if (signal.aborted) {
      throw new ProfileTimeoutError();
    }

    if (verifiedUser.id !== expectedUserId) {
      throw new Error('Permission denied: you can only update your own profile.');
    }

    const now = new Date().toISOString();

    // Never include email in profiles upsert; email is managed solely by Supabase Auth
    let query = sb
      .from('profiles')
      .upsert(
        {
          id: verifiedUser.id,
          full_name: validation.fullName,
          updated_at: now,
        },
        { onConflict: 'id' }
      )
      .select('id, full_name, created_at, updated_at');

    if (typeof (query as { abortSignal?: unknown }).abortSignal === 'function') {
      query = (query as { abortSignal: (s: AbortSignal) => typeof query }).abortSignal(signal);
    }

    const { data, error } = await query.single();

    if (signal.aborted) {
      throw new ProfileTimeoutError();
    }

    if (error) {
      throw new Error(normalizeAuthError(error));
    }

    if (!data || (data as { id?: unknown }).id !== verifiedUser.id) {
      throw new Error('Permission denied: you can only update your own profile.');
    }

    const row = data as {
      id: string;
      full_name?: unknown;
      created_at?: unknown;
      updated_at?: unknown;
    };

    return {
      id: verifiedUser.id,
      email: verifiedUser.email ?? '',
      fullName:
        typeof row.full_name === 'string' && row.full_name.trim()
          ? row.full_name.trim()
          : validation.fullName,
      createdAt: typeof row.created_at === 'string' ? row.created_at : null,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : now,
    };
  }, timeoutMs);
}

export async function upsertUserProfile(
  userId: string,
  fullName: string | null,
  client?: SupabaseClient
): Promise<void> {
  const sb = requireSupabaseClient(client);
  const { error } = await sb.from('profiles').upsert(
    {
      id: userId,
      full_name: fullName?.trim() ? fullName.trim() : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  if (error) {
    throw new Error(normalizeAuthError(error));
  }
}

export async function reauthenticateWithPassword(
  params: { expectedUserId: string; currentPassword: string },
  client?: SupabaseClient
): Promise<User> {
  const expectedUserId =
    typeof params.expectedUserId === 'string' ? params.expectedUserId.trim() : '';
  if (!expectedUserId) {
    throw new Error('Authentication required: user ID is missing.');
  }

  if (!params.currentPassword) {
    throw new Error('Please enter your current password to verify your identity.');
  }

  const sb = requireSupabaseClient(client);
  const verifiedUser = await getVerifiedAuthenticatedUser(sb);

  if (verifiedUser.id !== expectedUserId) {
    throw new Error(
      'Permission denied: you can only modify security settings for your own account.'
    );
  }

  const verifiedEmail = verifiedUser.email?.trim();
  if (!verifiedEmail) {
    throw new Error('Your account does not have a verified email address.');
  }

  const { data, error } = await sb.auth.signInWithPassword({
    email: verifiedEmail,
    password: params.currentPassword,
  });

  if (error) {
    const rawMsg =
      typeof error.message === 'string' ? error.message.toLowerCase() : '';
    if (
      rawMsg.includes('invalid login credentials') ||
      rawMsg.includes('invalid_credentials')
    ) {
      throw new Error('Current password is incorrect. Please check it and try again.');
    }
    throw new Error(normalizeAuthError(error));
  }

  if (!data.user?.id || data.user.id !== verifiedUser.id) {
    throw new Error(
      'Permission denied: account verification did not match the signed-in user.'
    );
  }

  return data.user;
}

export interface EmailChangeResult {
  status: 'verification_pending' | 'updated';
  currentEmail: string;
  pendingEmail: string | null;
  user: User;
}

export async function requestEmailChange(
  params: { userId: string; newEmail: string; currentPassword: string },
  client?: SupabaseClient,
  options?: { timeoutMs?: number; emailRedirectTo?: string }
): Promise<EmailChangeResult> {
  const emailError = validateEmail(params.newEmail);
  if (emailError) {
    throw new Error(emailError);
  }

  if (!params.currentPassword) {
    throw new Error('Please enter your current password to authorize an email change.');
  }

  const normalizedEmail = params.newEmail.trim();
  const sb = requireSupabaseClient(client);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROFILE_TIMEOUT_MS;

  return withProfileTimeout(async (signal) => {
    const verifiedUser = await reauthenticateWithPassword(
      { expectedUserId: params.userId, currentPassword: params.currentPassword },
      sb
    );
    if (signal.aborted) {
      throw new ProfileTimeoutError('Email update timed out. Please try again.');
    }

    const currentEmail = (verifiedUser.email ?? '').trim();
    if (currentEmail.toLowerCase() === normalizedEmail.toLowerCase()) {
      throw new Error(
        'New email address must be different from your current registered email.'
      );
    }

    const redirectTo =
      options?.emailRedirectTo ??
      (typeof window !== 'undefined' ? window.location.origin : undefined);

    // Email changes are handled exclusively by Supabase Auth (never stored or edited in public.profiles)
    const { data, error } = await sb.auth.updateUser(
      { email: normalizedEmail },
      redirectTo ? { emailRedirectTo: redirectTo } : undefined
    );

    if (signal.aborted) {
      throw new ProfileTimeoutError('Email update timed out. Please try again.');
    }

    if (error) {
      throw new Error(normalizeAuthError(error));
    }

    const updatedUser = data.user ?? verifiedUser;
    if (updatedUser.id !== verifiedUser.id) {
      throw new Error(
        'Permission denied: you can only change the email address on your own account.'
      );
    }

    const pendingEmail = updatedUser.new_email?.trim() || null;
    const confirmedNow =
      !pendingEmail &&
      (updatedUser.email ?? '').trim().toLowerCase() === normalizedEmail.toLowerCase();

    return {
      status: confirmedNow ? 'updated' : 'verification_pending',
      currentEmail: updatedUser.email ?? currentEmail,
      pendingEmail: confirmedNow ? null : (pendingEmail ?? normalizedEmail),
      user: updatedUser,
    };
  }, timeoutMs);
}

export async function changeUserPassword(
  params: {
    userId: string;
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  },
  client?: SupabaseClient,
  options?: { timeoutMs?: number }
): Promise<User> {
  if (!params.currentPassword) {
    throw new Error('Please enter your current password.');
  }

  const newPassError = validatePassword(params.newPassword, 'reset');
  if (newPassError) {
    throw new Error(newPassError);
  }

  if (params.newPassword !== params.confirmPassword) {
    throw new Error('New password and confirmation do not match.');
  }

  if (params.newPassword === params.currentPassword) {
    throw new Error('New password must be different from your current password.');
  }

  const sb = requireSupabaseClient(client);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROFILE_TIMEOUT_MS;

  return withProfileTimeout(async (signal) => {
    const verifiedUser = await reauthenticateWithPassword(
      { expectedUserId: params.userId, currentPassword: params.currentPassword },
      sb
    );
    if (signal.aborted) {
      throw new ProfileTimeoutError('Password update timed out. Please try again.');
    }

    const { data, error } = await sb.auth.updateUser({
      password: params.newPassword,
    });

    if (signal.aborted) {
      throw new ProfileTimeoutError('Password update timed out. Please try again.');
    }

    if (error) {
      throw new Error(normalizeAuthError(error));
    }

    const updatedUser = data.user ?? verifiedUser;
    if (updatedUser.id !== verifiedUser.id) {
      throw new Error(
        'Permission denied: you can only update the password for your own account.'
      );
    }

    return updatedUser;
  }, timeoutMs);
}

export type AccountDeletionOutcome =
  | {
      status: 'blocked_pending_retention_review';
      message: string;
    }
  | {
      status: 'deleted';
      message: string;
    };

export async function requestAccountDeletion(
  params: {
    userId: string;
    currentPassword: string;
    confirmationText: string;
    retentionStrategyApproved?: boolean;
  },
  client?: SupabaseClient,
  options?: { timeoutMs?: number }
): Promise<AccountDeletionOutcome> {
  if (params.confirmationText.trim() !== ACCOUNT_DELETE_CONFIRMATION_PHRASE) {
    throw new Error(
      `Type "${ACCOUNT_DELETE_CONFIRMATION_PHRASE}" exactly to confirm permanent account deletion.`
    );
  }

  if (!params.currentPassword) {
    throw new Error(
      'Please enter your current password to re-authenticate before deleting your account.'
    );
  }

  const sb = requireSupabaseClient(client);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROFILE_TIMEOUT_MS;

  return withProfileTimeout(async (signal) => {
    const verifiedUser = await reauthenticateWithPassword(
      { expectedUserId: params.userId, currentPassword: params.currentPassword },
      sb
    );
    if (signal.aborted) {
      throw new ProfileTimeoutError('Account deletion request timed out. Please try again.');
    }

    // Safeguard: never delete auth.users (or trigger ON DELETE CASCADE on public.projects)
    // until the data-retention strategy is approved and the server-side Edge Function is deployed.
    if (!params.retentionStrategyApproved) {
      return {
        status: 'blocked_pending_retention_review',
        message:
          'Identity verified. Permanent account deletion is currently paused until the project data-retention strategy is approved and the server-side delete-account Edge Function is deployed. None of your projects or account data were deleted.',
      };
    }

    const { error } = await sb.functions.invoke('delete-account', {
      body: {
        userId: verifiedUser.id,
        confirmation: ACCOUNT_DELETE_CONFIRMATION_PHRASE,
      },
    });

    if (signal.aborted) {
      throw new ProfileTimeoutError('Account deletion request timed out. Please try again.');
    }

    if (error) {
      const msg =
        typeof error === 'object' && error !== null && 'message' in error
          ? String((error as { message: unknown }).message)
          : 'Account deletion service is unavailable.';
      if (msg.toLowerCase().includes('not found') || msg.toLowerCase().includes('404')) {
        throw new Error(
          'Account deletion Edge Function (delete-account) is not deployed yet. No data was deleted.'
        );
      }
      throw new Error(normalizeAuthError(error));
    }

    return {
      status: 'deleted',
      message: 'Your account deletion request has been completed.',
    };
  }, timeoutMs);
}
