import {
  decryptToken,
  encryptToken,
  deriveS256CodeChallenge,
  generateOAuthState,
  generatePkceCodeVerifier,
} from './crypto.ts';
import {
  createGmailLabel,
  DEFAULT_GMAIL_LABEL,
  exchangeGoogleAuthCode,
  fetchGmailLabels,
  fetchGoogleUserEmail,
  findMatchingGmailLabel,
  getGmailMessageDetail,
  getGmailMessageSummary,
  GoogleApiError,
  hasGmailLabelWriteScope,
  hasGmailReadScope,
  listGmailMessageIds,
  refreshGoogleAccessToken,
  revokeGoogleToken,
  buildGoogleOAuthAuthorizeUrl,
  type FetchLike,
} from './gmailClient.ts';
import {
  buildCorsHeaders,
  buildOAuthFrontendRedirectUrl,
  resolveAllowlistedOrigin,
} from './origins.ts';
import type {
  AuthVerifier,
  GmailBackendEnv,
  IntegrationConnectionRow,
  IntegrationStore,
  SanitizedConnectionResponse,
} from './types.ts';

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const MAX_AVAILABLE_LABELS = 100;
export const MAX_LABEL_LENGTH = 60;
export const GMAIL_METADATA_BATCH_SIZE = 5;
const METADATA_FETCH_MAX_ATTEMPTS = 3;
const METADATA_RETRY_BASE_DELAY_MS = 25;
const TOKEN_REFRESH_SKEW_MS = 60 * 1000;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const DEFAULT_LABELS = [
  'ScopeWise',
  'Client Requests',
  'New Leads',
  'Project Inquiries',
];
const MESSAGE_ID_REGEX = /^[A-Za-z0-9_-]{4,128}$/;

export interface HandlerDeps {
  env: GmailBackendEnv;
  auth: AuthVerifier;
  store: IntegrationStore;
  fetchImpl?: FetchLike;
  now?: () => number;
  retryDelayMs?: number;
}

function jsonResponse(
  status: number,
  body: unknown,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

function redirectResponse(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeConnectionRow(
  row: IntegrationConnectionRow | null
): SanitizedConnectionResponse {
  if (!row) {
    return {
      status: 'disconnected',
      connectedEmail: null,
      selectedLabel: DEFAULT_GMAIL_LABEL,
      availableLabels: DEFAULT_LABELS,
      grantedScopes: [],
      lastCheckedAt: null,
      errorMessage: null,
    };
  }
  return {
    status: row.status,
    connectedEmail: row.connected_email,
    selectedLabel: row.selected_label || DEFAULT_GMAIL_LABEL,
    availableLabels:
      Array.isArray(row.available_labels) && row.available_labels.length > 0
        ? row.available_labels
        : DEFAULT_LABELS,
    grantedScopes: Array.isArray(row.granted_scopes) ? row.granted_scopes : [],
    lastCheckedAt: row.last_checked_at,
    errorMessage: row.error_message,
  };
}

export function validateLabelName(
  raw: unknown
): { ok: true; label: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Gmail label must be a non-empty string.' };
  }
  if (CONTROL_CHAR_REGEX.test(raw)) {
    return {
      ok: false,
      error: 'Gmail label cannot contain control characters.',
    };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_LABEL_LENGTH) {
    return {
      ok: false,
      error: `Gmail label must be between 1 and ${MAX_LABEL_LENGTH} characters.`,
    };
  }
  return { ok: true, label: trimmed };
}

export function mergeAvailableLabels(
  gmailLabelNames: readonly string[],
  selectedLabel: string
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const pushUnique = (label: string) => {
    if (result.length >= MAX_AVAILABLE_LABELS) return;
    if (typeof label !== 'string' || CONTROL_CHAR_REGEX.test(label)) return;
    const clean = label.trim();
    if (!clean || clean.length > MAX_LABEL_LENGTH) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  pushUnique(selectedLabel);
  for (const def of DEFAULT_LABELS) {
    pushUnique(def);
  }
  for (const name of gmailLabelNames) {
    pushUnique(name);
  }
  return result;
}

function isFatalBatchFetchError(err: unknown): boolean {
  if (err instanceof GoogleApiError) {
    return (
      err.isInvalidGrant ||
      err.isInsufficientScope ||
      err.status === 401 ||
      err.status === 403 ||
      err.status === 429
    );
  }
  return false;
}

function isUnavailableMessageError(err: unknown): boolean {
  return (
    err instanceof GoogleApiError && (err.status === 404 || err.status === 410)
  );
}

function isRetryableTransientError(err: unknown): boolean {
  if (isFatalBatchFetchError(err) || isUnavailableMessageError(err)) {
    return false;
  }
  if (err instanceof GoogleApiError) {
    return err.status >= 500 && err.status < 600;
  }
  if (err instanceof Error) {
    // Retry transient network/fetch failures, never programming errors
    if (
      err.name === 'ReferenceError' ||
      err.name === 'SyntaxError' ||
      err.name === 'RangeError'
    ) {
      return false;
    }
    return true;
  }
  return false;
}

function waitMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithBoundedRetry<R>(
  worker: () => Promise<R>,
  options: { maxAttempts: number; baseDelayMs: number }
): Promise<R> {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await worker();
    } catch (err) {
      if (attempt >= options.maxAttempts || !isRetryableTransientError(err)) {
        throw err;
      }
      const backoffMs = options.baseDelayMs * 2 ** (attempt - 1);
      await waitMs(backoffMs);
    }
  }
}

async function mapInBatchesSettled<T, R>(
  items: readonly T[],
  batchSize: number,
  worker: (item: T) => Promise<R>,
  options?: { maxAttempts?: number; baseDelayMs?: number }
): Promise<{ results: R[]; skippedCount: number }> {
  const results: R[] = [];
  let skippedCount = 0;
  const size = Math.max(1, batchSize);
  const maxAttempts = Math.max(1, options?.maxAttempts ?? METADATA_FETCH_MAX_ATTEMPTS);
  const baseDelayMs = Math.max(0, options?.baseDelayMs ?? METADATA_RETRY_BASE_DELAY_MS);

  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    const settledChunk = await Promise.allSettled(
      chunk.map((item) =>
        runWithBoundedRetry(() => worker(item), { maxAttempts, baseDelayMs })
      )
    );

    // 1. Fail immediately on auth, insufficient scope, or rate-limit errors.
    for (const outcome of settledChunk) {
      if (outcome.status === 'rejected' && isFatalBatchFetchError(outcome.reason)) {
        throw outcome.reason;
      }
    }

    // 2. Fail on any remaining non-unavailable error (e.g., persistent 5xx or network exhaustion).
    for (const outcome of settledChunk) {
      if (
        outcome.status === 'rejected' &&
        !isUnavailableMessageError(outcome.reason)
      ) {
        throw outcome.reason;
      }
    }

    // 3. Collect fulfilled items and skip only genuinely unavailable (404/410) messages.
    for (const outcome of settledChunk) {
      if (outcome.status === 'fulfilled') {
        results.push(outcome.value);
      } else {
        skippedCount += 1;
      }
    }
  }

  return { results, skippedCount };
}

async function parseRequestJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const text = await request.text();
    if (!text.trim()) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function extractBearerJwt(request: Request): string | null {
  const authHeader =
    request.headers.get('authorization') ?? request.headers.get('Authorization');
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match?.[1]?.trim() || null;
}

async function authenticateRequest(
  request: Request,
  auth: AuthVerifier
): Promise<{ userId: string } | { errorResponse: { status: number; error: string } }> {
  const jwt = extractBearerJwt(request);
  if (!jwt) {
    return {
      errorResponse: {
        status: 401,
        error: 'Authentication required. Missing Bearer session token.',
      },
    };
  }

  const { user, errorMessage } = await auth.getUserFromToken(jwt);
  if (!user?.id) {
    return {
      errorResponse: {
        status: 401,
        error: errorMessage || 'Invalid or expired session. Please sign in again.',
      },
    };
  }

  return { userId: user.id };
}

async function ensureValidGmailAccessToken(params: {
  userId: string;
  deps: HandlerDeps;
  nowMs: number;
}): Promise<{ accessToken: string; scopes: string[] }> {
  const { userId, deps, nowMs } = params;
  const tokenRow = await deps.store.getTokenRow(userId, 'gmail');
  if (!tokenRow) {
    throw new GoogleApiError({
      message: 'Gmail is not connected for this account.',
      status: 409,
    });
  }

  const expiresAtMs = new Date(tokenRow.expires_at).getTime();
  const needsRefresh =
    !Number.isFinite(expiresAtMs) || expiresAtMs - nowMs <= TOKEN_REFRESH_SKEW_MS;

  if (!needsRefresh) {
    try {
      const accessToken = await decryptToken(
        tokenRow.access_token_encrypted,
        deps.env.encryptionKey
      );
      return { accessToken, scopes: tokenRow.scopes };
    } catch {
      await deps.store.deleteTokenRow(userId, 'gmail');
      await deps.store.upsertConnection({
        user_id: userId,
        provider: 'gmail',
        status: 'error',
        connected_email: null,
        error_message:
          'Stored Gmail credentials could not be verified. Please reconnect Gmail.',
      });
      throw new GoogleApiError({
        message: 'Stored Gmail credentials could not be verified. Please reconnect Gmail.',
        status: 401,
        isInvalidGrant: true,
      });
    }
  }

  if (!tokenRow.refresh_token_encrypted) {
    await deps.store.deleteTokenRow(userId, 'gmail');
    await deps.store.upsertConnection({
      user_id: userId,
      provider: 'gmail',
      status: 'error',
      error_message:
        'Gmail authorization expired and cannot be refreshed automatically. Please reconnect Gmail.',
    });
    throw new GoogleApiError({
      message:
        'Gmail authorization expired and cannot be refreshed automatically. Please reconnect Gmail.',
      status: 401,
      isInvalidGrant: true,
    });
  }

  let decryptedRefreshToken: string;
  try {
    decryptedRefreshToken = await decryptToken(
      tokenRow.refresh_token_encrypted,
      deps.env.encryptionKey
    );
  } catch {
    await deps.store.deleteTokenRow(userId, 'gmail');
    await deps.store.upsertConnection({
      user_id: userId,
      provider: 'gmail',
      status: 'error',
      error_message:
        'Stored Gmail refresh token is invalid. Please reconnect Gmail.',
    });
    throw new GoogleApiError({
      message: 'Stored Gmail refresh token is invalid. Please reconnect Gmail.',
      status: 401,
      isInvalidGrant: true,
    });
  }

  try {
    const refreshed = await refreshGoogleAccessToken({
      refreshToken: decryptedRefreshToken,
      clientId: deps.env.googleClientId,
      clientSecret: deps.env.googleClientSecret,
      fetchImpl: deps.fetchImpl,
    });

    const nextAccessEncrypted = await encryptToken(
      refreshed.accessToken,
      deps.env.encryptionKey
    );
    const nextRefreshEncrypted = refreshed.refreshToken
      ? await encryptToken(refreshed.refreshToken, deps.env.encryptionKey)
      : tokenRow.refresh_token_encrypted;
    const nextScopes =
      refreshed.scopes.length > 0 ? refreshed.scopes : tokenRow.scopes;
    const nextExpiresAt = new Date(
      nowMs + refreshed.expiresInSeconds * 1000
    ).toISOString();

    await deps.store.upsertTokenRow({
      user_id: userId,
      provider: 'gmail',
      access_token_encrypted: nextAccessEncrypted,
      refresh_token_encrypted: nextRefreshEncrypted,
      expires_at: nextExpiresAt,
      scopes: nextScopes,
    });

    return { accessToken: refreshed.accessToken, scopes: nextScopes };
  } catch (err) {
    if (err instanceof GoogleApiError && err.isInvalidGrant) {
      await deps.store.deleteTokenRow(userId, 'gmail');
      await deps.store.upsertConnection({
        user_id: userId,
        provider: 'gmail',
        status: 'error',
        error_message: err.message,
      });
    }
    throw err;
  }
}

export async function handleGmailOAuthStart(
  request: Request,
  deps: HandlerDeps
): Promise<Response> {
  const corsHeaders = buildCorsHeaders(
    request.headers.get('origin'),
    deps.env.allowedAppOrigins
  );

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' }, corsHeaders);
  }

  const authResult = await authenticateRequest(request, deps.auth);
  if ('errorResponse' in authResult) {
    return jsonResponse(
      authResult.errorResponse.status,
      { error: authResult.errorResponse.error },
      corsHeaders
    );
  }

  const body = await parseRequestJson(request);
  const candidateOrigin =
    (typeof body.returnOrigin === 'string' && body.returnOrigin) ||
    request.headers.get('origin') ||
    '';

  const validatedOrigin = resolveAllowlistedOrigin(
    candidateOrigin,
    deps.env.allowedAppOrigins
  );
  if (!validatedOrigin) {
    return jsonResponse(
      400,
      {
        error:
          'Unsupported application origin for Gmail OAuth callback redirect.',
      },
      corsHeaders
    );
  }

  const nowMs = deps.now ? deps.now() : Date.now();
  await deps.store.deleteExpiredOAuthStates(new Date(nowMs).toISOString());

  const state = generateOAuthState();
  const codeVerifier = generatePkceCodeVerifier();
  const codeChallenge = await deriveS256CodeChallenge(codeVerifier);
  const expiresAt = new Date(nowMs + OAUTH_STATE_TTL_MS).toISOString();

  await deps.store.insertOAuthState({
    state,
    user_id: authResult.userId,
    provider: 'gmail',
    code_verifier: codeVerifier,
    return_origin: validatedOrigin,
    expires_at: expiresAt,
  });

  const authorizationUrl = buildGoogleOAuthAuthorizeUrl({
    clientId: deps.env.googleClientId,
    redirectUri: deps.env.googleOAuthRedirectUri,
    state,
    codeChallenge,
  });

  return jsonResponse(200, { authorizationUrl }, corsHeaders);
}

export async function handleGmailOAuthCallback(
  request: Request,
  deps: HandlerDeps
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed.' }, {});
  }

  const url = new URL(request.url);
  const state = url.searchParams.get('state')?.trim() || '';
  const code = url.searchParams.get('code')?.trim() || '';
  const oauthError = url.searchParams.get('error')?.trim() || '';

  if (!state) {
    return jsonResponse(
      400,
      { error: 'Missing OAuth state parameter.' },
      { 'Cache-Control': 'no-store' }
    );
  }

  // Atomic one-time consumption: deletes & returns state row only once.
  const stateRow = await deps.store.consumeOAuthState(state);
  if (!stateRow || stateRow.provider !== 'gmail' || !stateRow.user_id) {
    return jsonResponse(
      400,
      { error: 'Invalid, expired, or already used OAuth state.' },
      { 'Cache-Control': 'no-store' }
    );
  }

  const safeReturnOrigin = resolveAllowlistedOrigin(
    stateRow.return_origin,
    deps.env.allowedAppOrigins
  );
  if (!safeReturnOrigin) {
    return jsonResponse(
      400,
      { error: 'OAuth state contains a non-allowlisted redirect origin.' },
      { 'Cache-Control': 'no-store' }
    );
  }

  const nowMs = deps.now ? deps.now() : Date.now();
  const expiresMs = new Date(stateRow.expires_at).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    const redirectUrl = buildOAuthFrontendRedirectUrl({
      returnOrigin: safeReturnOrigin,
      allowedOrigins: deps.env.allowedAppOrigins,
      status: 'error',
      reason: 'state_expired',
    });
    return redirectResponse(redirectUrl);
  }

  if (oauthError) {
    const isCancelled = oauthError === 'access_denied';
    if (!isCancelled) {
      await deps.store.upsertConnection({
        user_id: stateRow.user_id,
        provider: 'gmail',
        status: 'error',
        error_message: 'Google OAuth authorization did not complete.',
      });
    }
    const redirectUrl = buildOAuthFrontendRedirectUrl({
      returnOrigin: safeReturnOrigin,
      allowedOrigins: deps.env.allowedAppOrigins,
      status: isCancelled ? 'cancelled' : 'error',
      reason: isCancelled ? 'access_denied' : 'oauth_error',
    });
    return redirectResponse(redirectUrl);
  }

  if (!code) {
    const redirectUrl = buildOAuthFrontendRedirectUrl({
      returnOrigin: safeReturnOrigin,
      allowedOrigins: deps.env.allowedAppOrigins,
      status: 'error',
      reason: 'missing_code',
    });
    return redirectResponse(redirectUrl);
  }

  try {
    const tokenRes = await exchangeGoogleAuthCode({
      code,
      codeVerifier: stateRow.code_verifier,
      clientId: deps.env.googleClientId,
      clientSecret: deps.env.googleClientSecret,
      redirectUri: deps.env.googleOAuthRedirectUri,
      fetchImpl: deps.fetchImpl,
    });

    if (!hasGmailReadScope(tokenRes.scopes)) {
      await revokeGoogleToken({
        token: tokenRes.accessToken,
        fetchImpl: deps.fetchImpl,
      });
      await deps.store.upsertConnection({
        user_id: stateRow.user_id,
        provider: 'gmail',
        status: 'error',
        connected_email: null,
        error_message:
          'Read-only Gmail permission was not granted. Please authorize Gmail access to continue.',
      });
      const redirectUrl = buildOAuthFrontendRedirectUrl({
        returnOrigin: safeReturnOrigin,
        allowedOrigins: deps.env.allowedAppOrigins,
        status: 'error',
        reason: 'missing_scope',
      });
      return redirectResponse(redirectUrl);
    }

    const connectedEmail = await fetchGoogleUserEmail({
      accessToken: tokenRes.accessToken,
      fetchImpl: deps.fetchImpl,
    });

    const existingToken = await deps.store.getTokenRow(stateRow.user_id, 'gmail');
    const accessEncrypted = await encryptToken(
      tokenRes.accessToken,
      deps.env.encryptionKey
    );
    const refreshEncrypted = tokenRes.refreshToken
      ? await encryptToken(tokenRes.refreshToken, deps.env.encryptionKey)
      : existingToken?.refresh_token_encrypted ?? null;

    const expiresAt = new Date(
      nowMs + tokenRes.expiresInSeconds * 1000
    ).toISOString();

    await deps.store.upsertTokenRow({
      user_id: stateRow.user_id,
      provider: 'gmail',
      access_token_encrypted: accessEncrypted,
      refresh_token_encrypted: refreshEncrypted,
      expires_at: expiresAt,
      scopes: tokenRes.scopes,
    });

    await deps.store.upsertConnection({
      user_id: stateRow.user_id,
      provider: 'gmail',
      status: 'connected',
      connected_email: connectedEmail,
      granted_scopes: tokenRes.scopes,
      error_message: null,
    });

    const redirectUrl = buildOAuthFrontendRedirectUrl({
      returnOrigin: safeReturnOrigin,
      allowedOrigins: deps.env.allowedAppOrigins,
      status: 'connected',
    });
    return redirectResponse(redirectUrl);
  } catch {
    await deps.store.upsertConnection({
      user_id: stateRow.user_id,
      provider: 'gmail',
      status: 'error',
      error_message:
        'Unable to complete Google OAuth authorization. Please try connecting again.',
    });
    const redirectUrl = buildOAuthFrontendRedirectUrl({
      returnOrigin: safeReturnOrigin,
      allowedOrigins: deps.env.allowedAppOrigins,
      status: 'error',
      reason: 'exchange_failed',
    });
    return redirectResponse(redirectUrl);
  }
}

export async function handleGmailMessages(
  request: Request,
  deps: HandlerDeps
): Promise<Response> {
  const corsHeaders = buildCorsHeaders(
    request.headers.get('origin'),
    deps.env.allowedAppOrigins
  );

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' }, corsHeaders);
  }

  const authResult = await authenticateRequest(request, deps.auth);
  if ('errorResponse' in authResult) {
    return jsonResponse(
      authResult.errorResponse.status,
      { error: authResult.errorResponse.error },
      corsHeaders
    );
  }

  const userId = authResult.userId;
  const nowMs = deps.now ? deps.now() : Date.now();
  const body = await parseRequestJson(request);
  const action = typeof body.action === 'string' ? body.action.trim() : 'status';

  try {
    if (action === 'status') {
      const existing = await deps.store.getConnection(userId, 'gmail');
      return jsonResponse(
        200,
        { connection: sanitizeConnectionRow(existing) },
        corsHeaders
      );
    }

    if (action === 'setLabel') {
      const labelCheck = validateLabelName(body.label);
      if (!labelCheck.ok) {
        return jsonResponse(400, { error: labelCheck.error }, corsHeaders);
      }
      const existing = await deps.store.getConnection(userId, 'gmail');
      const nextLabels = mergeAvailableLabels(
        existing?.available_labels ?? DEFAULT_LABELS,
        labelCheck.label
      );
      const updated = await deps.store.upsertConnection({
        user_id: userId,
        provider: 'gmail',
        selected_label: labelCheck.label,
        available_labels: nextLabels,
      });
      return jsonResponse(
        200,
        { connection: sanitizeConnectionRow(updated) },
        corsHeaders
      );
    }

    const { accessToken, scopes } = await ensureValidGmailAccessToken({
      userId,
      deps,
      nowMs,
    });

    if (action === 'listLabels') {
      const labels = await fetchGmailLabels({
        accessToken,
        fetchImpl: deps.fetchImpl,
      });
      const existing = await deps.store.getConnection(userId, 'gmail');
      const selectedLabel = existing?.selected_label || DEFAULT_GMAIL_LABEL;
      const mergedNames = mergeAvailableLabels(
        labels.map((l) => l.name),
        selectedLabel
      );
      const matched = findMatchingGmailLabel(labels, selectedLabel);
      const updated = await deps.store.upsertConnection({
        user_id: userId,
        provider: 'gmail',
        available_labels: mergedNames,
      });
      return jsonResponse(
        200,
        {
          labels: mergedNames,
          labelExists: Boolean(matched),
          selectedLabel,
          connection: sanitizeConnectionRow(updated),
        },
        corsHeaders
      );
    }

    if (action === 'listMessages') {
      const existing = await deps.store.getConnection(userId, 'gmail');
      let requestedLabel = existing?.selected_label || DEFAULT_GMAIL_LABEL;
      if (body.label !== undefined) {
        const labelCheck = validateLabelName(body.label);
        if (!labelCheck.ok) {
          return jsonResponse(400, { error: labelCheck.error }, corsHeaders);
        }
        requestedLabel = labelCheck.label;
      }
      const searchAllMail = body.searchAllMail === true;
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      const pageToken =
        typeof body.pageToken === 'string' ? body.pageToken.trim() : undefined;
      const maxResults =
        typeof body.maxResults === 'number' ? body.maxResults : 20;

      const labels = await fetchGmailLabels({
        accessToken,
        fetchImpl: deps.fetchImpl,
      });
      const mergedNames = mergeAvailableLabels(
        labels.map((l) => l.name),
        requestedLabel
      );

      let matchedLabel = findMatchingGmailLabel(labels, requestedLabel);
      let labelCreated = false;
      let fallbackUsed = false;
      let scopeMode: 'label' | 'all_mail' | 'fallback_inbox' | 'fallback_all_mail' =
        searchAllMail ? 'all_mail' : 'label';
      let effectiveLabel = searchAllMail ? 'All Mail' : requestedLabel;
      let labelIdToQuery: string | null = null;
      let notice: string | null = null;

      if (searchAllMail) {
        labelIdToQuery = null;
      } else if (matchedLabel) {
        labelIdToQuery = matchedLabel.id;
        effectiveLabel = matchedLabel.name;
      } else if (hasGmailLabelWriteScope(scopes)) {
        matchedLabel = await createGmailLabel({
          accessToken,
          name: requestedLabel,
          fetchImpl: deps.fetchImpl,
        });
        labelCreated = true;
        labelIdToQuery = matchedLabel.id;
        effectiveLabel = matchedLabel.name;
      } else {
        // Read-only scope cannot create missing labels; never silently return 0 messages.
        const inboxLabel = findMatchingGmailLabel(labels, 'INBOX');
        fallbackUsed = true;
        if (inboxLabel) {
          scopeMode = 'fallback_inbox';
          labelIdToQuery = inboxLabel.id;
          effectiveLabel = 'INBOX';
          notice = `Gmail label "${requestedLabel}" does not exist yet (read-only access cannot create labels). Showing recent Inbox messages instead — select an existing label, create "${requestedLabel}" in Gmail, or use Search All Mail.`;
        } else {
          scopeMode = 'fallback_all_mail';
          labelIdToQuery = null;
          effectiveLabel = 'All Mail';
          notice = `Gmail label "${requestedLabel}" does not exist yet (read-only access cannot create labels). Showing recent messages from All Mail instead.`;
        }
      }

      const { messageIds, nextPageToken } = await listGmailMessageIds({
        accessToken,
        labelId: labelIdToQuery,
        query,
        maxResults,
        pageToken,
        fetchImpl: deps.fetchImpl,
      });

      const { results: summaries, skippedCount } = await mapInBatchesSettled(
        messageIds,
        GMAIL_METADATA_BATCH_SIZE,
        (id) =>
          getGmailMessageSummary({
            accessToken,
            messageId: id,
            labelDisplayName: effectiveLabel,
            fetchImpl: deps.fetchImpl,
          }),
        {
          maxAttempts: METADATA_FETCH_MAX_ATTEMPTS,
          baseDelayMs: deps.retryDelayMs ?? METADATA_RETRY_BASE_DELAY_MS,
        }
      );

      if (skippedCount > 0) {
        const skippedNotice = `${skippedCount} unavailable email${
          skippedCount === 1 ? '' : 's'
        } could not be loaded and ${skippedCount === 1 ? 'was' : 'were'} skipped.`;
        notice = notice ? `${notice} ${skippedNotice}` : skippedNotice;
      }

      const updated = await deps.store.upsertConnection({
        user_id: userId,
        provider: 'gmail',
        selected_label: requestedLabel,
        available_labels: mergedNames,
        last_checked_at: new Date(nowMs).toISOString(),
        error_message: null,
      });

      return jsonResponse(
        200,
        {
          messages: summaries,
          nextPageToken,
          labelExists: Boolean(matchedLabel),
          labelCreated,
          fallbackUsed,
          scopeMode,
          effectiveLabel,
          notice,
          connection: sanitizeConnectionRow(updated),
        },
        corsHeaders
      );
    }

    if (action === 'getMessage') {
      const messageId =
        typeof body.messageId === 'string' ? body.messageId.trim() : '';
      if (!MESSAGE_ID_REGEX.test(messageId)) {
        return jsonResponse(
          400,
          { error: 'A valid Gmail messageId is required.' },
          corsHeaders
        );
      }
      const existing = await deps.store.getConnection(userId, 'gmail');
      let labelDisplayName = existing?.selected_label || DEFAULT_GMAIL_LABEL;
      if (body.label !== undefined) {
        const labelCheck = validateLabelName(body.label);
        if (!labelCheck.ok) {
          return jsonResponse(400, { error: labelCheck.error }, corsHeaders);
        }
        labelDisplayName = labelCheck.label;
      }

      const message = await getGmailMessageDetail({
        accessToken,
        messageId,
        labelDisplayName,
        fetchImpl: deps.fetchImpl,
      });

      return jsonResponse(200, { message }, corsHeaders);
    }

    return jsonResponse(
      400,
      { error: `Unsupported action "${action}".` },
      corsHeaders
    );
  } catch (err) {
    if (err instanceof GoogleApiError) {
      if (err.isInvalidGrant || err.status === 401) {
        const reconnectMessage =
          'Gmail authorization expired or was revoked. Please reconnect Gmail.';
        await deps.store.deleteTokenRow(userId, 'gmail');
        await deps.store.upsertConnection({
          user_id: userId,
          provider: 'gmail',
          status: 'error',
          error_message: reconnectMessage,
        });
        return jsonResponse(
          401,
          { error: reconnectMessage, reconnectRequired: true },
          corsHeaders
        );
      }
      return jsonResponse(err.status || 502, { error: err.message }, corsHeaders);
    }
    return jsonResponse(
      500,
      { error: 'Unable to complete Gmail request.' },
      corsHeaders
    );
  }
}

export async function handleGmailDisconnect(
  request: Request,
  deps: HandlerDeps
): Promise<Response> {
  const corsHeaders = buildCorsHeaders(
    request.headers.get('origin'),
    deps.env.allowedAppOrigins
  );

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' }, corsHeaders);
  }

  const authResult = await authenticateRequest(request, deps.auth);
  if ('errorResponse' in authResult) {
    return jsonResponse(
      authResult.errorResponse.status,
      { error: authResult.errorResponse.error },
      corsHeaders
    );
  }

  const userId = authResult.userId;
  const tokenRow = await deps.store.getTokenRow(userId, 'gmail');

  let revokedAtGoogle = false;
  if (tokenRow) {
    const tokenToRevokeEncrypted =
      tokenRow.refresh_token_encrypted || tokenRow.access_token_encrypted;
    try {
      const decrypted = await decryptToken(
        tokenToRevokeEncrypted,
        deps.env.encryptionKey
      );
      revokedAtGoogle = await revokeGoogleToken({
        token: decrypted,
        fetchImpl: deps.fetchImpl,
      });
    } catch {
      revokedAtGoogle = false;
    }
  }

  await deps.store.deleteTokenRow(userId, 'gmail');
  await deps.store.deleteOAuthStatesForUser(userId, 'gmail');

  const existing = await deps.store.getConnection(userId, 'gmail');
  const updated = await deps.store.upsertConnection({
    user_id: userId,
    provider: 'gmail',
    status: 'disconnected',
    connected_email: null,
    selected_label: existing?.selected_label || DEFAULT_GMAIL_LABEL,
    available_labels: DEFAULT_LABELS,
    granted_scopes: [],
    last_checked_at: null,
    error_message: null,
  });

  return jsonResponse(
    200,
    {
      disconnected: true,
      revokedAtGoogle,
      connection: sanitizeConnectionRow(updated),
    },
    corsHeaders
  );
}
