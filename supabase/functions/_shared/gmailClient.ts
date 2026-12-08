import type { GmailMessageDetail, GmailMessageSummary } from './types.ts';

export const GMAIL_OAUTH_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.readonly',
] as const;

export const MAX_EMAIL_BODY_CHARS = 30_000;
export const DEFAULT_GMAIL_LABEL = 'ScopeWise';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export type FetchLike = typeof fetch;

export class GoogleApiError extends Error {
  readonly status: number;
  readonly oauthErrorCode?: string;
  readonly isInvalidGrant: boolean;
  readonly isInsufficientScope: boolean;

  constructor(params: {
    message: string;
    status: number;
    oauthErrorCode?: string;
    isInvalidGrant?: boolean;
    isInsufficientScope?: boolean;
  }) {
    super(params.message);
    this.name = 'GoogleApiError';
    this.status = params.status;
    this.oauthErrorCode = params.oauthErrorCode;
    this.isInvalidGrant = Boolean(params.isInvalidGrant);
    this.isInsufficientScope = Boolean(params.isInsufficientScope);
  }
}

export interface GoogleTokenResponse {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  scopes: string[];
}

export interface GmailLabelInfo {
  id: string;
  name: string;
  type?: string;
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailMessagePart {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: {
    data?: string;
    size?: number;
  };
  parts?: GmailMessagePart[];
}

interface GmailRawMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailMessagePart;
}

export function buildGoogleOAuthAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GMAIL_OAUTH_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'false');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

function parseScopes(rawScope: unknown): string[] {
  if (typeof rawScope !== 'string') return [];
  return rawScope
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function hasGmailReadScope(scopes: readonly string[]): boolean {
  return scopes.some(
    (s) =>
      s === 'https://www.googleapis.com/auth/gmail.readonly' ||
      s === 'https://www.googleapis.com/auth/gmail.modify' ||
      s === 'https://mail.google.com/'
  );
}

export function hasGmailLabelWriteScope(scopes: readonly string[]): boolean {
  return scopes.some(
    (s) =>
      s === 'https://www.googleapis.com/auth/gmail.labels' ||
      s === 'https://www.googleapis.com/auth/gmail.modify' ||
      s === 'https://mail.google.com/'
  );
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const parsed = await res.json();
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function exchangeGoogleAuthCode(params: {
  code: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: FetchLike;
}): Promise<GoogleTokenResponse> {
  const fetchFn = params.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    code: params.code,
    code_verifier: params.codeVerifier,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code',
  });

  const res = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const errCode = typeof data.error === 'string' ? data.error : undefined;
    throw new GoogleApiError({
      message: 'Google OAuth authorization code exchange failed.',
      status: res.status,
      oauthErrorCode: errCode,
      isInvalidGrant: errCode === 'invalid_grant',
    });
  }

  const accessToken =
    typeof data.access_token === 'string' ? data.access_token : '';
  if (!accessToken) {
    throw new GoogleApiError({
      message: 'Google OAuth token response did not include an access token.',
      status: 502,
    });
  }

  const refreshToken =
    typeof data.refresh_token === 'string' && data.refresh_token.length > 0
      ? data.refresh_token
      : null;
  const expiresIn =
    typeof data.expires_in === 'number' && Number.isFinite(data.expires_in)
      ? Math.max(60, Math.floor(data.expires_in))
      : 3600;

  return {
    accessToken,
    refreshToken,
    expiresInSeconds: expiresIn,
    scopes: parseScopes(data.scope),
  };
}

export async function refreshGoogleAccessToken(params: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: FetchLike;
}): Promise<GoogleTokenResponse> {
  const fetchFn = params.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    refresh_token: params.refreshToken,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    grant_type: 'refresh_token',
  });

  const res = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const errCode = typeof data.error === 'string' ? data.error : undefined;
    throw new GoogleApiError({
      message:
        errCode === 'invalid_grant'
          ? 'Gmail authorization expired or was revoked. Please reconnect Gmail.'
          : 'Unable to refresh Gmail authorization token.',
      status: res.status,
      oauthErrorCode: errCode,
      isInvalidGrant: errCode === 'invalid_grant',
    });
  }

  const accessToken =
    typeof data.access_token === 'string' ? data.access_token : '';
  if (!accessToken) {
    throw new GoogleApiError({
      message: 'Google OAuth refresh response did not include an access token.',
      status: 502,
    });
  }

  const nextRefresh =
    typeof data.refresh_token === 'string' && data.refresh_token.length > 0
      ? data.refresh_token
      : null;
  const expiresIn =
    typeof data.expires_in === 'number' && Number.isFinite(data.expires_in)
      ? Math.max(60, Math.floor(data.expires_in))
      : 3600;

  return {
    accessToken,
    refreshToken: nextRefresh,
    expiresInSeconds: expiresIn,
    scopes: parseScopes(data.scope),
  };
}

export async function revokeGoogleToken(params: {
  token: string;
  fetchImpl?: FetchLike;
}): Promise<boolean> {
  const fetchFn = params.fetchImpl ?? fetch;
  const body = new URLSearchParams({ token: params.token });
  try {
    const res = await fetchFn(GOOGLE_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchGoogleUserEmail(params: {
  accessToken: string;
  fetchImpl?: FetchLike;
}): Promise<string | null> {
  const fetchFn = params.fetchImpl ?? fetch;

  const userinfoRes = await fetchFn(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });

  if (userinfoRes.ok) {
    const info = await parseJsonSafe(userinfoRes);
    if (typeof info.email === 'string' && info.email.trim()) {
      return info.email.trim();
    }
  }

  const profileRes = await fetchFn(`${GMAIL_API_BASE}/profile`, {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });

  if (profileRes.ok) {
    const profile = await parseJsonSafe(profileRes);
    if (typeof profile.emailAddress === 'string' && profile.emailAddress.trim()) {
      return profile.emailAddress.trim();
    }
  }

  return null;
}

function buildGmailApiError(status: number, data: Record<string, unknown>): GoogleApiError {
  const errObj =
    data.error && typeof data.error === 'object'
      ? (data.error as Record<string, unknown>)
      : {};
  const msg =
    typeof errObj.message === 'string'
      ? errObj.message
      : `Gmail API request failed (${status}).`;
  const lower = msg.toLowerCase();
  const isInsufficientScope =
    status === 403 &&
    (lower.includes('insufficient') ||
      lower.includes('permission') ||
      lower.includes('scope'));
  return new GoogleApiError({
    message: isInsufficientScope
      ? 'Gmail read-only permission is missing or insufficient. Please reconnect Gmail and grant read access.'
      : status === 401
        ? 'Gmail access token is no longer valid. Please reconnect Gmail.'
        : status === 429
          ? 'Gmail API rate limit reached. Please wait a moment and try again.'
          : msg,
    status,
    isInvalidGrant: status === 401,
    isInsufficientScope,
  });
}

export async function fetchGmailLabels(params: {
  accessToken: string;
  fetchImpl?: FetchLike;
}): Promise<GmailLabelInfo[]> {
  const fetchFn = params.fetchImpl ?? fetch;
  const res = await fetchFn(`${GMAIL_API_BASE}/labels`, {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw buildGmailApiError(res.status, data);
  }

  const rawLabels = Array.isArray(data.labels) ? data.labels : [];
  const labels: GmailLabelInfo[] = [];
  for (const item of rawLabels) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id === 'string' && typeof obj.name === 'string') {
      labels.push({
        id: obj.id,
        name: obj.name,
        type: typeof obj.type === 'string' ? obj.type : undefined,
      });
    }
  }
  return labels;
}

export async function createGmailLabel(params: {
  accessToken: string;
  name: string;
  fetchImpl?: FetchLike;
}): Promise<GmailLabelInfo> {
  const fetchFn = params.fetchImpl ?? fetch;
  const res = await fetchFn(`${GMAIL_API_BASE}/labels`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: params.name.trim(),
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show',
    }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw buildGmailApiError(res.status, data);
  }
  if (typeof data.id !== 'string' || typeof data.name !== 'string') {
    throw new GoogleApiError({
      message: 'Gmail label creation returned an unexpected response.',
      status: 502,
    });
  }
  return {
    id: data.id,
    name: data.name,
    type: typeof data.type === 'string' ? data.type : 'user',
  };
}

export function findMatchingGmailLabel(
  labels: readonly GmailLabelInfo[],
  targetName: string
): GmailLabelInfo | null {
  const normalizedTarget = targetName.trim().toLowerCase();
  if (!normalizedTarget) return null;

  const exact = labels.find((l) => l.name.trim() === targetName.trim());
  if (exact) return exact;

  const caseInsensitive = labels.find(
    (l) => l.name.trim().toLowerCase() === normalizedTarget
  );
  if (caseInsensitive) return caseInsensitive;

  const byId = labels.find(
    (l) => l.id.trim().toLowerCase() === normalizedTarget
  );
  return byId ?? null;
}

export async function listGmailMessageIds(params: {
  accessToken: string;
  labelId?: string | null;
  query?: string;
  maxResults?: number;
  pageToken?: string;
  fetchImpl?: FetchLike;
}): Promise<{ messageIds: string[]; nextPageToken: string | null }> {
  const fetchFn = params.fetchImpl ?? fetch;
  const url = new URL(`${GMAIL_API_BASE}/messages`);
  const clampedMax = Math.min(Math.max(params.maxResults ?? 20, 1), 20);
  url.searchParams.set('maxResults', String(clampedMax));
  if (params.labelId) {
    url.searchParams.append('labelIds', params.labelId);
  }
  if (params.query && params.query.trim()) {
    url.searchParams.set('q', params.query.trim().slice(0, 200));
  }
  if (params.pageToken && params.pageToken.trim()) {
    url.searchParams.set('pageToken', params.pageToken.trim());
  }

  const res = await fetchFn(url.toString(), {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw buildGmailApiError(res.status, data);
  }

  const rawMessages = Array.isArray(data.messages) ? data.messages : [];
  const messageIds: string[] = [];
  for (const m of rawMessages) {
    if (m && typeof m === 'object' && typeof (m as { id?: unknown }).id === 'string') {
      messageIds.push((m as { id: string }).id);
    }
  }

  const nextPageToken =
    typeof data.nextPageToken === 'string' && data.nextPageToken.trim()
      ? data.nextPageToken.trim()
      : null;

  return { messageIds, nextPageToken };
}

function getHeaderValue(
  headers: readonly GmailHeader[] | undefined,
  headerName: string
): string {
  if (!headers) return '';
  const target = headerName.toLowerCase();
  const match = headers.find(
    (h) => typeof h.name === 'string' && h.name.toLowerCase() === target
  );
  return typeof match?.value === 'string' ? match.value.trim() : '';
}

function formatMessageDate(
  dateHeader: string,
  internalDate?: string
): string {
  if (dateHeader) {
    const parsed = new Date(dateHeader);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  if (internalDate && /^\d+$/.test(internalDate)) {
    const ms = Number(internalDate);
    if (Number.isFinite(ms)) {
      return new Date(ms).toISOString();
    }
  }
  return new Date().toISOString();
}

export function decodeBase64UrlUtf8(data: string): string {
  if (typeof data !== 'string' || !data) return '';
  let b64 = data.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!b64) return '';
  if (!/^[A-Za-z0-9+/=]*$/.test(b64)) {
    return '';
  }
  const mod = b64.length % 4;
  if (mod === 1) {
    return '';
  }
  if (mod > 0) {
    b64 += '='.repeat(4 - mod);
  }
  try {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function decodeHtmlEntities(text: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    '#39': "'",
    nbsp: ' ',
    ndash: '-',
    mdash: '—',
    hellip: '...',
  };

  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z0-9]+);/g,
    (full, entity: string) => {
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : full;
      }
      if (entity.startsWith('#')) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : full;
      }
      const lower = entity.toLowerCase();
      return lower in named ? named[lower] : full;
    }
  );
}

/**
 * Strips all active/unsafe markup (scripts, styles, iframes, SVGs, tags, comments)
 * and extracts safe plain text. Entities are decoded AFTER tag stripping so encoded
 * tags remain inert literal text and are never executed.
 */
export function sanitizeHtmlToPlainText(html: string): string {
  if (!html) return '';
  let text = html;

  // Strip HTML comments
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');

  // Strip dangerous embedded blocks completely (including contents)
  text = text.replace(
    /<\s*(script|style|head|noscript|iframe|object|embed|svg|template|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ' '
  );
  // Strip any unclosed dangerous opening tags to end/next boundary
  text = text.replace(
    /<\s*(script|style|head|noscript|iframe|object|embed|svg|template|math)\b[^>]*>/gi,
    ' '
  );

  // Preserve readable structure for line breaks & blocks
  text = text.replace(/<\s*br\s*\/?>/gi, '\n');
  text = text.replace(
    /<\s*\/\s*(p|div|li|tr|h[1-6]|blockquote|section|article)\s*>/gi,
    '\n'
  );
  text = text.replace(/<\s*li\b[^>]*>/gi, '\n• ');

  // Strip all remaining HTML tags
  text = text.replace(/<[^>]*>/g, '');

  // Decode entities after tag removal so literal "<script>" stays plain text
  text = decodeHtmlEntities(text);

  return normalizeEmailPlainText(text);
}

export function normalizeEmailPlainText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Strip unsafe ASCII control chars while keeping \n and \t
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isAttachmentPart(part: GmailMessagePart): boolean {
  const disp = getHeaderValue(part.headers, 'content-disposition').toLowerCase();
  if (disp.startsWith('attachment')) return true;
  if (typeof part.filename === 'string' && part.filename.trim().length > 0) {
    const mime = (part.mimeType ?? '').toLowerCase();
    if (!mime.startsWith('text/')) return true;
  }
  return false;
}

function collectMimeBodies(
  part: GmailMessagePart | undefined,
  plainParts: string[],
  htmlParts: string[]
): void {
  if (!part || typeof part !== 'object' || isAttachmentPart(part)) return;

  const mime =
    typeof part.mimeType === 'string' ? part.mimeType.toLowerCase() : '';
  const bodyData =
    part.body && typeof part.body.data === 'string' ? part.body.data : '';

  if (mime === 'text/plain' && bodyData) {
    const decoded = decodeBase64UrlUtf8(bodyData);
    if (decoded.trim()) {
      plainParts.push(decoded);
    }
    return;
  }

  if (mime === 'text/html' && bodyData) {
    const decoded = decodeBase64UrlUtf8(bodyData);
    if (decoded.trim()) {
      htmlParts.push(decoded);
    }
    return;
  }

  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      collectMimeBodies(child, plainParts, htmlParts);
    }
  }
}

export function extractSafeEmailBody(
  rawMessage: GmailRawMessage,
  maxChars = MAX_EMAIL_BODY_CHARS
): { body: string; bodyTruncated: boolean } {
  const plainParts: string[] = [];
  const htmlParts: string[] = [];

  collectMimeBodies(rawMessage.payload, plainParts, htmlParts);

  let combined = '';
  if (plainParts.length > 0) {
    combined = normalizeEmailPlainText(plainParts.join('\n\n'));
  } else if (htmlParts.length > 0) {
    combined = sanitizeHtmlToPlainText(htmlParts.join('\n\n'));
  } else if (rawMessage.snippet) {
    combined = normalizeEmailPlainText(decodeHtmlEntities(rawMessage.snippet));
  }

  if (combined.length > maxChars) {
    return {
      body: combined.slice(0, maxChars),
      bodyTruncated: true,
    };
  }

  return {
    body: combined,
    bodyTruncated: false,
  };
}

export async function getGmailMessageSummary(params: {
  accessToken: string;
  messageId: string;
  labelDisplayName: string;
  fetchImpl?: FetchLike;
}): Promise<GmailMessageSummary> {
  const fetchFn = params.fetchImpl ?? fetch;
  const url = new URL(
    `${GMAIL_API_BASE}/messages/${encodeURIComponent(params.messageId)}`
  );
  url.searchParams.set('format', 'metadata');
  url.searchParams.append('metadataHeaders', 'Subject');
  url.searchParams.append('metadataHeaders', 'From');
  url.searchParams.append('metadataHeaders', 'Date');

  const res = await fetchFn(url.toString(), {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw buildGmailApiError(res.status, data);
  }

  const raw = data as unknown as GmailRawMessage;
  const headers = raw.payload?.headers;
  const subject = getHeaderValue(headers, 'Subject') || '(No subject)';
  const sender = getHeaderValue(headers, 'From') || 'Unknown sender';
  const receivedAt = formatMessageDate(
    getHeaderValue(headers, 'Date'),
    raw.internalDate
  );
  const snippet = normalizeEmailPlainText(
    decodeHtmlEntities(typeof raw.snippet === 'string' ? raw.snippet : '')
  );

  return {
    id: raw.id || params.messageId,
    threadId: typeof raw.threadId === 'string' ? raw.threadId : raw.id,
    subject,
    sender,
    receivedAt,
    label: params.labelDisplayName,
    snippet,
  };
}

export async function getGmailMessageDetail(params: {
  accessToken: string;
  messageId: string;
  labelDisplayName: string;
  fetchImpl?: FetchLike;
}): Promise<GmailMessageDetail> {
  const fetchFn = params.fetchImpl ?? fetch;
  const url = new URL(
    `${GMAIL_API_BASE}/messages/${encodeURIComponent(params.messageId)}`
  );
  url.searchParams.set('format', 'full');

  const res = await fetchFn(url.toString(), {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw buildGmailApiError(res.status, data);
  }

  const raw = data as unknown as GmailRawMessage;
  const headers = raw.payload?.headers;
  const subject = getHeaderValue(headers, 'Subject') || '(No subject)';
  const sender = getHeaderValue(headers, 'From') || 'Unknown sender';
  const receivedAt = formatMessageDate(
    getHeaderValue(headers, 'Date'),
    raw.internalDate
  );
  const snippet = normalizeEmailPlainText(
    decodeHtmlEntities(typeof raw.snippet === 'string' ? raw.snippet : '')
  );
  const { body, bodyTruncated } = extractSafeEmailBody(raw, MAX_EMAIL_BODY_CHARS);

  return {
    id: raw.id || params.messageId,
    threadId: typeof raw.threadId === 'string' ? raw.threadId : raw.id,
    subject,
    sender,
    receivedAt,
    label: params.labelDisplayName,
    snippet,
    body,
    bodyTruncated,
  };
}
