import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ACCOUNT_DELETE_CONFIRMATION_PHRASE,
  changeUserPassword,
  fetchUserProfile,
  getVerifiedAuthenticatedUser,
  MAX_DISPLAY_NAME_LENGTH,
  normalizeAuthError,
  normalizeDisplayName,
  reauthenticateWithPassword,
  requestAccountDeletion,
  requestEmailChange,
  signInWithEmail,
  signUpWithEmail,
  updateUserProfile,
  validateDisplayName,
  validateEmail,
  validatePassword,
} from './auth';
import { getSupabaseConfigStatus } from './supabase';
import type { User } from '@supabase/supabase-js';

describe('Supabase config validation', () => {
  it('flags missing VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY', () => {
    const status = getSupabaseConfigStatus({});
    expect(status.configured).toBe(false);
    expect(status.missingVars).toEqual(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']);
    expect(status.errorMessage).toMatch(/VITE_SUPABASE_URL/);
    expect(status.errorMessage).toMatch(/VITE_SUPABASE_ANON_KEY/);
  });

  it('rejects placeholder values and invalid URLs', () => {
    const placeholder = getSupabaseConfigStatus({
      VITE_SUPABASE_URL: 'https://your-project-ref.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'your_anon_key_here',
    });
    expect(placeholder.configured).toBe(false);
    expect(placeholder.missingVars).toEqual([
      'VITE_SUPABASE_URL',
      'VITE_SUPABASE_ANON_KEY',
    ]);

    const invalidUrl = getSupabaseConfigStatus({
      VITE_SUPABASE_URL: 'not-a-valid-url',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid',
    });
    expect(invalidUrl.configured).toBe(false);
    expect(invalidUrl.errorMessage).toMatch(/valid http\(s\) URL/i);
  });

  it('accepts valid Supabase URL and anon key and strips accidental /rest/v1 suffix', () => {
    const status = getSupabaseConfigStatus({
      VITE_SUPABASE_URL: 'https://abcdefg.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_example_key',
    });
    expect(status.configured).toBe(true);
    expect(status.url).toBe('https://abcdefg.supabase.co');
    expect(status.missingVars).toEqual([]);
    expect(status.errorMessage).toBeNull();

    const withRestSuffix = getSupabaseConfigStatus({
      VITE_SUPABASE_URL: 'https://abcdefg.supabase.co/rest/v1/',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_example_key',
    });
    expect(withRestSuffix.configured).toBe(true);
    expect(withRestSuffix.url).toBe('https://abcdefg.supabase.co');
  });
});

describe('Auth validation & error normalization', () => {
  it('validates email addresses', () => {
    expect(validateEmail('')).toMatch(/enter your email/i);
    expect(validateEmail('invalid-email')).toMatch(/valid email/i);
    expect(validateEmail('freelancer@studio.com')).toBeNull();
  });

  it('validates login vs signup/reset passwords', () => {
    expect(validatePassword('', 'login')).toMatch(/enter your password/i);
    expect(validatePassword('1234', 'login')).toBeNull();
    expect(validatePassword('short', 'signup')).toMatch(/at least 8 characters/i);
    expect(validatePassword('strongpass123', 'signup')).toBeNull();
    expect(validatePassword('short', 'reset')).toMatch(/at least 8 characters/i);
  });

  it('normalizes Supabase auth error messages clearly', () => {
    expect(normalizeAuthError({ message: 'Invalid login credentials' })).toMatch(
      /Incorrect email or password/i
    );
    expect(normalizeAuthError({ message: 'User already registered' })).toMatch(
      /already exists/i
    );
    expect(normalizeAuthError({ message: 'Email not confirmed' })).toMatch(
      /confirm your email/i
    );
    expect(normalizeAuthError({ message: 'JWT expired' })).toMatch(/session has expired/i);
    expect(normalizeAuthError({ message: 'Failed to fetch' })).toMatch(
      /Unable to reach Supabase/i
    );
    expect(normalizeAuthError({ message: 'new row violates row-level security policy' })).toMatch(
      /only view and update your own profile/i
    );
  });
});

describe('Auth client flows with mocked Supabase client', () => {
  it('returns confirmation_required when signup returns no immediate session', async () => {
    const signUp = vi.fn().mockResolvedValue({
      data: { user: { id: 'u1', email: 'alex@studio.com' }, session: null },
      error: null,
    });
    const mockClient = { auth: { signUp } } as unknown as SupabaseClient;

    const outcome = await signUpWithEmail(
      { email: 'alex@studio.com', password: 'password123', fullName: 'Alex' },
      mockClient
    );

    expect(outcome).toEqual({
      status: 'confirmation_required',
      email: 'alex@studio.com',
    });
  });

  it('throws normalized error when signInWithEmail fails', async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials' },
    });
    const mockClient = { auth: { signInWithPassword } } as unknown as SupabaseClient;

    await expect(
      signInWithEmail({ email: 'alex@studio.com', password: 'wrong' }, mockClient)
    ).rejects.toThrow(/Incorrect email or password/i);
  });

  it('verifies current authenticated user via auth.getUser() and rejects expired/missing sessions', async () => {
    const validClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-uuid-1', email: 'alex@studio.com' } },
          error: null,
        }),
      },
    } as unknown as SupabaseClient;

    const user = await getVerifiedAuthenticatedUser(validClient);
    expect(user.id).toBe('user-uuid-1');

    const expiredClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: { message: 'JWT expired' },
        }),
      },
    } as unknown as SupabaseClient;

    await expect(getVerifiedAuthenticatedUser(expiredClient)).rejects.toThrow(
      /session has expired/i
    );
  });
});

describe('Freelancer Profile validation, fetching & updating', () => {
  it('normalizes and validates display names with length and blank rules', () => {
    expect(normalizeDisplayName('   Alex   Rivera  ')).toBe('Alex Rivera');
    expect(validateDisplayName('   ')).toEqual({
      ok: false,
      error: 'Display name cannot be empty.',
    });
    expect(validateDisplayName('A')).toEqual({
      ok: false,
      error: 'Display name must be at least 2 characters long.',
    });
    expect(validateDisplayName('X'.repeat(MAX_DISPLAY_NAME_LENGTH + 1))).toEqual({
      ok: false,
      error: `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
    });
    expect(validateDisplayName('  Studio   North  ')).toEqual({
      ok: true,
      fullName: 'Studio North',
    });
  });

  it('treats an existing public.profiles row as authoritative over stale auth metadata', async () => {
    const authUser = {
      id: 'user-1',
      email: 'alex@studio.com',
      user_metadata: { full_name: 'Old Metadata Name' },
    } as unknown as User;

    const existingNullClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: 'user-1',
                full_name: null,
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-06T01:00:00.000Z',
              },
              error: null,
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const profileWithNullRow = await fetchUserProfile(authUser, existingNullClient);
    expect(profileWithNullRow.fullName).toBeNull();
    expect(profileWithNullRow.createdAt).toBe('2026-12-01T00:00:00.000Z');

    const missingRowClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const fallbackProfile = await fetchUserProfile(authUser, missingRowClient);
    expect(fallbackProfile.fullName).toBe('Old Metadata Name');

    const mismatchedRowClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: 'other-user', full_name: 'Wrong Person' },
              error: null,
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const safeProfile = await fetchUserProfile(authUser, mismatchedRowClient);
    expect(safeProfile.fullName).toBe('Old Metadata Name');
  });

  it('updates only full_name for verified authenticated user, never sends email, and persists across re-fetch', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const storedRow = {
      id: userId,
      full_name: 'Initial Name',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    };

    const capturedPayloads: Array<Record<string, unknown>> = [];
    let capturedSignal: AbortSignal | null = null;

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: userId,
              email: 'freelancer@studio.com',
              user_metadata: { full_name: 'Initial Name' },
            },
          },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        upsert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          capturedPayloads.push(payload);
          storedRow.full_name = String(payload.full_name);
          storedRow.updated_at = String(payload.updated_at);
          return {
            select: vi.fn().mockReturnValue({
              abortSignal: vi.fn().mockImplementation((signal: AbortSignal) => {
                capturedSignal = signal;
                return {
                  single: vi.fn().mockResolvedValue({ data: { ...storedRow }, error: null }),
                };
              }),
            }),
          };
        }),
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockImplementation(async () => ({
              data: { ...storedRow },
              error: null,
            })),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const updated = await updateUserProfile(
      { userId, fullName: '  Northstar   Design Studio  ' },
      client
    );

    expect(capturedPayloads).toHaveLength(1);
    expect(capturedPayloads[0]).toMatchObject({
      id: userId,
      full_name: 'Northstar Design Studio',
    });
    expect('email' in capturedPayloads[0]).toBe(false);
    expect(capturedSignal).not.toBeNull();
    expect(updated).toMatchObject({
      id: userId,
      email: 'freelancer@studio.com',
      fullName: 'Northstar Design Studio',
    });

    // Simulate browser refresh / re-login reading from public.profiles
    const refetched = await fetchUserProfile(
      {
        id: userId,
        email: 'freelancer@studio.com',
        user_metadata: { full_name: 'Initial Name' },
      } as unknown as User,
      client
    );
    expect(refetched.fullName).toBe('Northstar Design Studio');
  });

  it('rejects invalid display names and mismatched user ownership before writing to Supabase', async () => {
    const fromSpy = vi.fn();
    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-a', email: 'a@studio.com' } },
          error: null,
        }),
      },
      from: fromSpy,
    } as unknown as SupabaseClient;

    await expect(
      updateUserProfile({ userId: 'user-a', fullName: '   ' }, client)
    ).rejects.toThrow(/cannot be empty/i);
    expect(fromSpy).not.toHaveBeenCalled();

    await expect(
      updateUserProfile({ userId: 'user-b', fullName: 'Valid Name' }, client)
    ).rejects.toThrow(/Permission denied/i);
    expect(fromSpy).not.toHaveBeenCalled();
  });

  it('surfaces RLS, network, and timeout errors cleanly and aborts hung requests', async () => {
    const rlsClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-a', email: 'a@studio.com' } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        upsert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: null,
              error: { message: 'new row violates row-level security policy for table "profiles"' },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      updateUserProfile({ userId: 'user-a', fullName: 'Alex Rivera' }, rlsClient)
    ).rejects.toThrow(/only view and update your own profile/i);

    const capturedSignals: AbortSignal[] = [];
    const hungClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-a', email: 'a@studio.com' } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        upsert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            abortSignal: vi.fn().mockImplementation((signal: AbortSignal) => {
              capturedSignals.push(signal);
              return {
                single: vi.fn().mockImplementation(() => new Promise(() => {})),
              };
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      updateUserProfile(
        { userId: 'user-a', fullName: 'Alex Rivera' },
        hungClient,
        { timeoutMs: 25 }
      )
    ).rejects.toThrow(/timed out/i);
    expect(capturedSignals).toHaveLength(1);
    expect(capturedSignals[0].aborted).toBe(true);
  });
});

describe('Phase 4B Part 2: Account Settings & Security Management', () => {
  it('reauthenticateWithPassword enforces ownership and rejects incorrect passwords', async () => {
    const clientWrongPass = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-a', email: 'a@studio.com' } },
          error: null,
        }),
        signInWithPassword: vi.fn().mockResolvedValue({
          data: { user: null, session: null },
          error: { message: 'Invalid login credentials' },
        }),
      },
    } as unknown as SupabaseClient;

    await expect(
      reauthenticateWithPassword(
        { expectedUserId: 'user-b', currentPassword: 'secret' },
        clientWrongPass
      )
    ).rejects.toThrow(/Permission denied/i);

    await expect(
      reauthenticateWithPassword(
        { expectedUserId: 'user-a', currentPassword: 'wrong-password' },
        clientWrongPass
      )
    ).rejects.toThrow(/Current password is incorrect/i);
  });

  it('requestEmailChange uses Supabase Auth only (never profiles), handles pending verification, and surfaces errors', async () => {
    const fromSpy = vi.fn();
    const updateUser = vi.fn().mockResolvedValue({
      data: {
        user: {
          id: 'user-a',
          email: 'old@studio.com',
          new_email: 'new@studio.com',
          email_confirmed_at: '2026-12-01T00:00:00.000Z',
        },
      },
      error: null,
    });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-a', email: 'old@studio.com' } },
          error: null,
        }),
        signInWithPassword: vi.fn().mockResolvedValue({
          data: {
            user: { id: 'user-a', email: 'old@studio.com' },
            session: { access_token: 'jwt' },
          },
          error: null,
        }),
        updateUser,
      },
      from: fromSpy,
    } as unknown as SupabaseClient;

    // Rejects invalid or unchanged email before touching Supabase
    await expect(
      requestEmailChange(
        { userId: 'user-a', newEmail: 'bad-email', currentPassword: 'pass' },
        client
      )
    ).rejects.toThrow(/valid email/i);

    await expect(
      requestEmailChange(
        { userId: 'user-a', newEmail: 'OLD@studio.com', currentPassword: 'pass' },
        client
      )
    ).rejects.toThrow(/must be different/i);

    // Ownership isolation check
    await expect(
      requestEmailChange(
        { userId: 'user-b', newEmail: 'new@studio.com', currentPassword: 'pass' },
        client
      )
    ).rejects.toThrow(/Permission denied/i);
    expect(updateUser).not.toHaveBeenCalled();

    const outcome = await requestEmailChange(
      { userId: 'user-a', newEmail: '  new@studio.com  ', currentPassword: 'valid-password' },
      client,
      { emailRedirectTo: 'https://scopewise.example/' }
    );

    expect(fromSpy).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith(
      { email: 'new@studio.com' },
      { emailRedirectTo: 'https://scopewise.example/' }
    );
    expect(outcome).toMatchObject({
      status: 'verification_pending',
      currentEmail: 'old@studio.com',
      pendingEmail: 'new@studio.com',
    });

    // Handles email validation/rate-limit failure from Supabase Auth
    updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'Unable to validate email address: invalid format' },
    });

    await expect(
      requestEmailChange(
        { userId: 'user-a', newEmail: 'other@studio.com', currentPassword: 'valid-password' },
        client
      )
    ).rejects.toThrow(/valid email address/i);
  });

  it('changeUserPassword validates confirmation, requires re-authentication, enforces ownership, and handles update failures', async () => {
    const updateUser = vi.fn().mockResolvedValue({
      data: { user: { id: 'user-a', email: 'a@studio.com' } },
      error: null,
    });
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: {
        user: { id: 'user-a', email: 'a@studio.com' },
        session: { access_token: 'jwt' },
      },
      error: null,
    });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-a', email: 'a@studio.com' } },
          error: null,
        }),
        signInWithPassword,
        updateUser,
      },
    } as unknown as SupabaseClient;

    await expect(
      changeUserPassword(
        {
          userId: 'user-a',
          currentPassword: 'old-password',
          newPassword: 'short',
          confirmPassword: 'short',
        },
        client
      )
    ).rejects.toThrow(/at least 8 characters/i);

    await expect(
      changeUserPassword(
        {
          userId: 'user-a',
          currentPassword: 'old-password',
          newPassword: 'new-strong-password',
          confirmPassword: 'mismatch-password',
        },
        client
      )
    ).rejects.toThrow(/do not match/i);

    await expect(
      changeUserPassword(
        {
          userId: 'user-a',
          currentPassword: 'same-password-123',
          newPassword: 'same-password-123',
          confirmPassword: 'same-password-123',
        },
        client
      )
    ).rejects.toThrow(/must be different/i);

    // Wrong current password must abort before updateUser
    signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials' },
    });
    await expect(
      changeUserPassword(
        {
          userId: 'user-a',
          currentPassword: 'wrong-password',
          newPassword: 'new-strong-password',
          confirmPassword: 'new-strong-password',
        },
        client
      )
    ).rejects.toThrow(/Current password is incorrect/i);
    expect(updateUser).not.toHaveBeenCalled();

    // Successful password update
    const updatedUser = await changeUserPassword(
      {
        userId: 'user-a',
        currentPassword: 'old-password',
        newPassword: 'new-strong-password',
        confirmPassword: 'new-strong-password',
      },
      client
    );
    expect(updatedUser.id).toBe('user-a');
    expect(updateUser).toHaveBeenCalledWith({ password: 'new-strong-password' });

    // Supabase error handling
    updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'weak_password: too common' },
    });
    await expect(
      changeUserPassword(
        {
          userId: 'user-a',
          currentPassword: 'old-password',
          newPassword: 'new-strong-password',
          confirmPassword: 'new-strong-password',
        },
        client
      )
    ).rejects.toThrow(/stronger password/i);
  });

  it('requestAccountDeletion enforces confirmation phrase, ownership, re-auth, retention safeguard, and Edge Function failure handling', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
    const fromSpy = vi.fn();

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-a', email: 'a@studio.com' } },
          error: null,
        }),
        signInWithPassword: vi.fn().mockResolvedValue({
          data: {
            user: { id: 'user-a', email: 'a@studio.com' },
            session: { access_token: 'jwt' },
          },
          error: null,
        }),
      },
      functions: { invoke },
      from: fromSpy,
    } as unknown as SupabaseClient;

    // 1. Rejects mismatched confirmation text
    await expect(
      requestAccountDeletion(
        {
          userId: 'user-a',
          currentPassword: 'valid-password',
          confirmationText: 'delete',
        },
        client
      )
    ).rejects.toThrow(ACCOUNT_DELETE_CONFIRMATION_PHRASE);
    expect(invoke).not.toHaveBeenCalled();

    // 2. Rejects cross-user attempt
    await expect(
      requestAccountDeletion(
        {
          userId: 'user-b',
          currentPassword: 'valid-password',
          confirmationText: ACCOUNT_DELETE_CONFIRMATION_PHRASE,
        },
        client
      )
    ).rejects.toThrow(/Permission denied/i);
    expect(invoke).not.toHaveBeenCalled();

    // 3. With retentionStrategyApproved=false (default), blocks destruction after re-auth and touches zero projects
    const safeguarded = await requestAccountDeletion(
      {
        userId: 'user-a',
        currentPassword: 'valid-password',
        confirmationText: ACCOUNT_DELETE_CONFIRMATION_PHRASE,
        retentionStrategyApproved: false,
      },
      client
    );
    expect(safeguarded.status).toBe('blocked_pending_retention_review');
    expect(safeguarded.message).toMatch(/paused until the project data-retention strategy/i);
    expect(invoke).not.toHaveBeenCalled();
    expect(fromSpy).not.toHaveBeenCalled();

    // 4. When explicitly enabled, invokes Edge Function and handles 404/failure safely
    invoke.mockResolvedValueOnce({
      data: null,
      error: { message: 'Edge Function returned 404 not found' },
    });
    await expect(
      requestAccountDeletion(
        {
          userId: 'user-a',
          currentPassword: 'valid-password',
          confirmationText: ACCOUNT_DELETE_CONFIRMATION_PHRASE,
          retentionStrategyApproved: true,
        },
        client
      )
    ).rejects.toThrow(/not deployed yet/i);

    const deleted = await requestAccountDeletion(
      {
        userId: 'user-a',
        currentPassword: 'valid-password',
        confirmationText: ACCOUNT_DELETE_CONFIRMATION_PHRASE,
        retentionStrategyApproved: true,
      },
      client
    );
    expect(deleted.status).toBe('deleted');
    expect(invoke).toHaveBeenCalledWith('delete-account', {
      body: {
        userId: 'user-a',
        confirmation: ACCOUNT_DELETE_CONFIRMATION_PHRASE,
      },
    });
    expect(fromSpy).not.toHaveBeenCalled();
  });
});
