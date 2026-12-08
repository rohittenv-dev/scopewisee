import type { SupabaseClient } from '@supabase/supabase-js';
import { isProjectArchived, type ScopeProject } from './projects';
import { requireSupabaseClient } from './supabase';

export type IntegrationProviderId = 'gmail' | 'outlook' | 'slack' | 'linear';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export type GmailScopeMode =
  | 'label'
  | 'all_mail'
  | 'fallback_inbox'
  | 'fallback_all_mail';

export interface GmailIntegrationConfig {
  status: ConnectionStatus;
  connectedEmail: string | null;
  selectedLabel: string;
  availableLabels: string[];
  grantedScopes?: string[];
  lastCheckedAt: string | null;
  errorMessage: string | null;
}

export interface ImportedEmailDraft {
  id: string;
  provider: 'gmail';
  threadId?: string;
  subject: string;
  sender: string;
  receivedAt: string;
  label: string;
  snippet?: string;
  body: string;
  bodyTruncated?: boolean;
}

export interface GmailListMessagesOptions {
  searchAllMail?: boolean;
  query?: string;
  pageToken?: string;
  maxResults?: number;
}

export interface GmailListMessagesResult {
  emails: ImportedEmailDraft[];
  nextPageToken: string | null;
  labelExists: boolean;
  labelCreated: boolean;
  fallbackUsed: boolean;
  scopeMode: GmailScopeMode;
  effectiveLabel: string;
  notice: string | null;
  connection: GmailIntegrationConfig;
}

export interface GmailAvailableLabelsResult {
  labels: string[];
  labelExists: boolean;
  selectedLabel: string;
  connection: GmailIntegrationConfig;
}

export interface OAuthInitiationResult {
  authorizationUrl?: string;
  requiresBackend: boolean;
  message: string;
}

export interface EmailIntegrationAdapter {
  getStatus: () => Promise<GmailIntegrationConfig>;
  startOAuthFlow: (returnOrigin?: string) => Promise<OAuthInitiationResult>;
  disconnect: () => Promise<GmailIntegrationConfig>;
  updateSelectedLabel: (label: string) => Promise<GmailIntegrationConfig>;
  listAvailableLabels: () => Promise<GmailAvailableLabelsResult>;
  listLabeledEmails: (
    label: string,
    options?: GmailListMessagesOptions
  ) => Promise<ImportedEmailDraft[]>;
  listMessagesWithMeta: (
    label: string,
    options?: GmailListMessagesOptions
  ) => Promise<GmailListMessagesResult>;
  getEmailDetail: (messageId: string, label?: string) => Promise<ImportedEmailDraft>;
}

export const MAX_GMAIL_LABEL_LENGTH = 60;
export const MAX_GMAIL_MESSAGES_PER_FETCH = 20;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

export const GMAIL_REQUIRED_SCOPES = [
  {
    scope: 'https://www.googleapis.com/auth/gmail.readonly',
    title: 'Read-only access to selected messages',
    description:
      'Allows ScopeWise to read only emails matching your chosen Gmail label. Never grants permission to send, edit, or delete emails.',
  },
  {
    scope: 'openid email',
    title: 'Connected email address',
    description:
      'Displays which Google account is authorized so you can verify and disconnect it at any time.',
  },
] as const;

export const DEFAULT_GMAIL_LABELS = [
  'ScopeWise',
  'Client Requests',
  'New Leads',
  'Project Inquiries',
];

export const INITIAL_GMAIL_CONFIG: GmailIntegrationConfig = {
  status: 'disconnected',
  connectedEmail: null,
  selectedLabel: 'ScopeWise',
  availableLabels: DEFAULT_GMAIL_LABELS,
  grantedScopes: [],
  lastCheckedAt: null,
  errorMessage: null,
};

export type GmailIntegrationErrorCode =
  | 'session_expired'
  | 'reconnect_required'
  | 'insufficient_scope'
  | 'rate_limited'
  | 'validation_error'
  | 'backend_error';

export class GmailIntegrationError extends Error {
  readonly status: number;
  readonly code: GmailIntegrationErrorCode;
  readonly reconnectRequired: boolean;

  constructor(params: {
    message: string;
    status: number;
    code: GmailIntegrationErrorCode;
    reconnectRequired?: boolean;
  }) {
    super(params.message);
    this.name = 'GmailIntegrationError';
    this.status = params.status;
    this.code = params.code;
    this.reconnectRequired = Boolean(params.reconnectRequired);
  }
}

export function validateGmailLabelInput(
  raw: string
): { ok: true; label: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Gmail label must be a non-empty string.' };
  }
  if (CONTROL_CHAR_REGEX.test(raw)) {
    return { ok: false, error: 'Gmail label cannot contain control characters.' };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_GMAIL_LABEL_LENGTH) {
    return {
      ok: false,
      error: `Gmail label must be between 1 and ${MAX_GMAIL_LABEL_LENGTH} characters.`,
    };
  }
  return { ok: true, label: trimmed };
}

interface BackendSanitizedConnection {
  status?: unknown;
  connectedEmail?: unknown;
  selectedLabel?: unknown;
  availableLabels?: unknown;
  grantedScopes?: unknown;
  lastCheckedAt?: unknown;
  errorMessage?: unknown;
}

interface BackendMessageSummary {
  id?: unknown;
  threadId?: unknown;
  subject?: unknown;
  sender?: unknown;
  receivedAt?: unknown;
  label?: unknown;
  snippet?: unknown;
}

interface BackendMessageDetail extends BackendMessageSummary {
  body?: unknown;
  bodyTruncated?: unknown;
}

export function mapBackendConnectionToConfig(
  raw: BackendSanitizedConnection | null | undefined
): GmailIntegrationConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...INITIAL_GMAIL_CONFIG };
  }

  const status: ConnectionStatus =
    raw.status === 'connected' || raw.status === 'error' || raw.status === 'disconnected'
      ? raw.status
      : 'disconnected';

  const selectedLabel =
    typeof raw.selectedLabel === 'string' && raw.selectedLabel.trim()
      ? raw.selectedLabel.trim()
      : INITIAL_GMAIL_CONFIG.selectedLabel;

  const availableLabels = Array.isArray(raw.availableLabels)
    ? raw.availableLabels.filter(
        (l): l is string => typeof l === 'string' && l.trim().length > 0
      )
    : [];

  return {
    status,
    connectedEmail:
      typeof raw.connectedEmail === 'string' && raw.connectedEmail.trim()
        ? raw.connectedEmail.trim()
        : null,
    selectedLabel,
    availableLabels:
      availableLabels.length > 0 ? availableLabels : [...DEFAULT_GMAIL_LABELS],
    grantedScopes: Array.isArray(raw.grantedScopes)
      ? raw.grantedScopes.filter((s): s is string => typeof s === 'string')
      : [],
    lastCheckedAt:
      typeof raw.lastCheckedAt === 'string' ? raw.lastCheckedAt : null,
    errorMessage:
      typeof raw.errorMessage === 'string' && raw.errorMessage.trim()
        ? raw.errorMessage.trim()
        : null,
  };
}

function sanitizeEmailSubjectMetadata(rawSubject: unknown): string {
  if (typeof rawSubject !== 'string') return '(No subject)';
  const trimmed = rawSubject.trim();
  if (!trimmed || /^(?:undefined|null)$/i.test(trimmed)) {
    return '(No subject)';
  }
  return trimmed;
}

function mapSummaryToDraft(
  msg: BackendMessageSummary,
  fallbackLabel: string
): ImportedEmailDraft | null {
  if (typeof msg.id !== 'string' || !msg.id.trim()) {
    return null;
  }
  const snippet = typeof msg.snippet === 'string' ? msg.snippet : '';
  return {
    id: msg.id,
    provider: 'gmail',
    threadId: typeof msg.threadId === 'string' ? msg.threadId : msg.id,
    subject: sanitizeEmailSubjectMetadata(msg.subject),
    sender:
      typeof msg.sender === 'string' && msg.sender.trim()
        ? msg.sender
        : 'Unknown sender',
    receivedAt:
      typeof msg.receivedAt === 'string' && msg.receivedAt
        ? msg.receivedAt
        : new Date().toISOString(),
    label:
      typeof msg.label === 'string' && msg.label.trim()
        ? msg.label
        : fallbackLabel,
    snippet,
    body: snippet,
  };
}

function mapDetailToDraft(
  msg: BackendMessageDetail,
  fallbackLabel: string
): ImportedEmailDraft {
  const snippet = typeof msg.snippet === 'string' ? msg.snippet : '';
  const body = typeof msg.body === 'string' ? msg.body : '';
  return {
    id: typeof msg.id === 'string' ? msg.id : '',
    provider: 'gmail',
    threadId: typeof msg.threadId === 'string' ? msg.threadId : undefined,
    subject: sanitizeEmailSubjectMetadata(msg.subject),
    sender:
      typeof msg.sender === 'string' && msg.sender.trim()
        ? msg.sender
        : 'Unknown sender',
    receivedAt:
      typeof msg.receivedAt === 'string' && msg.receivedAt
        ? msg.receivedAt
        : new Date().toISOString(),
    label:
      typeof msg.label === 'string' && msg.label.trim()
        ? msg.label
        : fallbackLabel,
    snippet,
    body: body || snippet,
    bodyTruncated: msg.bodyTruncated === true,
  };
}

async function extractEdgeFunctionError(error: unknown): Promise<GmailIntegrationError> {
  if (error instanceof GmailIntegrationError) {
    return error;
  }

  const errObj =
    error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
  const ctx = errObj?.context as
    | {
        status?: unknown;
        json?: () => Promise<unknown>;
        clone?: () => { json?: () => Promise<unknown> };
      }
    | undefined;

  const status = typeof ctx?.status === 'number' ? ctx.status : 500;
  let payload: Record<string, unknown> | null = null;

  try {
    if (ctx && typeof ctx.clone === 'function') {
      const cloned = ctx.clone();
      if (cloned && typeof cloned.json === 'function') {
        const parsed = await cloned.json();
        if (parsed && typeof parsed === 'object') {
          payload = parsed as Record<string, unknown>;
        }
      }
    } else if (ctx && typeof ctx.json === 'function') {
      const parsed = await ctx.json();
      if (parsed && typeof parsed === 'object') {
        payload = parsed as Record<string, unknown>;
      }
    }
  } catch {
    payload = null;
  }

  const backendMessage =
    typeof payload?.error === 'string' && payload.error.trim()
      ? payload.error.trim()
      : typeof errObj?.message === 'string' && errObj.message.trim()
        ? errObj.message.trim()
        : 'Gmail integration request failed.';

  const reconnectRequired = payload?.reconnectRequired === true;

  if (
    reconnectRequired ||
    (status === 401 && /reconnect gmail/i.test(backendMessage))
  ) {
    return new GmailIntegrationError({
      message: backendMessage,
      status: 401,
      code: 'reconnect_required',
      reconnectRequired: true,
    });
  }

  if (status === 401) {
    return new GmailIntegrationError({
      message:
        backendMessage ||
        'Your ScopeWise session has expired. Please sign in again.',
      status: 401,
      code: 'session_expired',
    });
  }

  if (status === 403) {
    return new GmailIntegrationError({
      message: backendMessage,
      status: 403,
      code: 'insufficient_scope',
    });
  }

  if (status === 409) {
    return new GmailIntegrationError({
      message: backendMessage,
      status: 409,
      code: 'reconnect_required',
      reconnectRequired: true,
    });
  }

  if (status === 429) {
    return new GmailIntegrationError({
      message: backendMessage,
      status: 429,
      code: 'rate_limited',
    });
  }

  if (status === 400) {
    return new GmailIntegrationError({
      message: backendMessage,
      status: 400,
      code: 'validation_error',
    });
  }

  return new GmailIntegrationError({
    message: backendMessage,
    status,
    code: 'backend_error',
  });
}

async function invokeGmailFunction<TResponse>(
  client: SupabaseClient,
  functionName: 'gmail-oauth-start' | 'gmail-messages' | 'gmail-disconnect',
  body: Record<string, unknown>
): Promise<TResponse> {
  const { data: sessionData, error: sessionError } =
    await client.auth.getSession();
  if (sessionError || !sessionData.session?.access_token) {
    throw new GmailIntegrationError({
      message: 'Your ScopeWise session has expired. Please sign in again.',
      status: 401,
      code: 'session_expired',
    });
  }

  const { data, error } = await client.functions.invoke<TResponse>(functionName, {
    body,
  });

  if (error) {
    throw await extractEdgeFunctionError(error);
  }

  if (!data || typeof data !== 'object') {
    throw new GmailIntegrationError({
      message: `Unexpected empty response from ${functionName}.`,
      status: 502,
      code: 'backend_error',
    });
  }

  return data;
}

/**
 * Production Gmail adapter backed by ScopeWise's deployed Supabase Edge Functions:
 * - gmail-oauth-start
 * - gmail-messages (status, setLabel, listLabels, listMessages, getMessage)
 * - gmail-disconnect
 *
 * Never stores OAuth tokens or secrets in the browser and never returns fake connections.
 */
export function createSupabaseGmailAdapter(
  overrideClient?: SupabaseClient | null
): EmailIntegrationAdapter {
  const getClient = () => requireSupabaseClient(overrideClient);

  const listMessagesWithMeta = async (
    label: string,
    options?: GmailListMessagesOptions
  ): Promise<GmailListMessagesResult> => {
    const client = getClient();
    const trimmedLabel = label.trim();
    const requestBody: Record<string, unknown> = {
      action: 'listMessages',
      maxResults: Math.min(
        Math.max(
          typeof options?.maxResults === 'number' && Number.isFinite(options.maxResults)
            ? Math.floor(options.maxResults)
            : MAX_GMAIL_MESSAGES_PER_FETCH,
          1
        ),
        MAX_GMAIL_MESSAGES_PER_FETCH
      ),
    };

    if (trimmedLabel) {
      const labelCheck = validateGmailLabelInput(trimmedLabel);
      if (!labelCheck.ok) {
        throw new GmailIntegrationError({
          message: labelCheck.error,
          status: 400,
          code: 'validation_error',
        });
      }
      requestBody.label = labelCheck.label;
    }

    if (options?.searchAllMail === true) {
      requestBody.searchAllMail = true;
    }
    if (typeof options?.query === 'string' && options.query.trim()) {
      requestBody.query = options.query.trim();
    }
    if (typeof options?.pageToken === 'string' && options.pageToken.trim()) {
      requestBody.pageToken = options.pageToken.trim();
    }

    const res = await invokeGmailFunction<{
      messages?: BackendMessageSummary[];
      nextPageToken?: string | null;
      labelExists?: boolean;
      labelCreated?: boolean;
      fallbackUsed?: boolean;
      scopeMode?: GmailScopeMode;
      effectiveLabel?: string;
      notice?: string | null;
      connection?: BackendSanitizedConnection;
    }>(client, 'gmail-messages', requestBody);

    const effectiveLabel =
      typeof res.effectiveLabel === 'string' && res.effectiveLabel.trim()
        ? res.effectiveLabel.trim()
        : trimmedLabel || INITIAL_GMAIL_CONFIG.selectedLabel;

    const emails = (Array.isArray(res.messages) ? res.messages : [])
      .map((item) => mapSummaryToDraft(item, effectiveLabel))
      .filter((item): item is ImportedEmailDraft => item !== null);

    const scopeMode: GmailScopeMode =
      res.scopeMode === 'all_mail' ||
      res.scopeMode === 'fallback_inbox' ||
      res.scopeMode === 'fallback_all_mail' ||
      res.scopeMode === 'label'
        ? res.scopeMode
        : 'label';

    return {
      emails,
      nextPageToken:
        typeof res.nextPageToken === 'string' ? res.nextPageToken : null,
      labelExists: res.labelExists === true,
      labelCreated: res.labelCreated === true,
      fallbackUsed: res.fallbackUsed === true,
      scopeMode,
      effectiveLabel,
      notice: typeof res.notice === 'string' && res.notice.trim() ? res.notice : null,
      connection: mapBackendConnectionToConfig(res.connection),
    };
  };

  return {
    async getStatus() {
      const client = getClient();
      const res = await invokeGmailFunction<{
        connection?: BackendSanitizedConnection;
      }>(client, 'gmail-messages', { action: 'status' });
      return mapBackendConnectionToConfig(res.connection);
    },

    async startOAuthFlow(returnOrigin?: string) {
      const client = getClient();
      const origin =
        returnOrigin ??
        (typeof window !== 'undefined' ? window.location.origin : '');
      const res = await invokeGmailFunction<{ authorizationUrl?: unknown }>(
        client,
        'gmail-oauth-start',
        { returnOrigin: origin }
      );

      if (
        typeof res.authorizationUrl !== 'string' ||
        !res.authorizationUrl.startsWith('https://')
      ) {
        throw new GmailIntegrationError({
          message: 'Backend did not return a valid Google OAuth authorization URL.',
          status: 502,
          code: 'backend_error',
        });
      }

      return {
        authorizationUrl: res.authorizationUrl,
        requiresBackend: false,
        message: 'Redirecting to Google consent screen...',
      };
    },

    async disconnect() {
      const client = getClient();
      const res = await invokeGmailFunction<{
        disconnected?: boolean;
        connection?: BackendSanitizedConnection;
      }>(client, 'gmail-disconnect', {});
      return mapBackendConnectionToConfig(res.connection);
    },

    async updateSelectedLabel(label: string) {
      const labelCheck = validateGmailLabelInput(label);
      if (!labelCheck.ok) {
        throw new GmailIntegrationError({
          message: labelCheck.error,
          status: 400,
          code: 'validation_error',
        });
      }

      const client = getClient();
      const res = await invokeGmailFunction<{
        connection?: BackendSanitizedConnection;
      }>(client, 'gmail-messages', {
        action: 'setLabel',
        label: labelCheck.label,
      });
      return mapBackendConnectionToConfig(res.connection);
    },

    async listAvailableLabels() {
      const client = getClient();
      const res = await invokeGmailFunction<{
        labels?: unknown;
        labelExists?: boolean;
        selectedLabel?: string;
        connection?: BackendSanitizedConnection;
      }>(client, 'gmail-messages', { action: 'listLabels' });

      const connection = mapBackendConnectionToConfig(res.connection);
      const labels = Array.isArray(res.labels)
        ? res.labels.filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
        : connection.availableLabels;

      return {
        labels: labels.length > 0 ? labels : connection.availableLabels,
        labelExists: res.labelExists === true,
        selectedLabel:
          typeof res.selectedLabel === 'string' && res.selectedLabel.trim()
            ? res.selectedLabel.trim()
            : connection.selectedLabel,
        connection,
      };
    },

    listMessagesWithMeta,

    async listLabeledEmails(label: string, options?: GmailListMessagesOptions) {
      const result = await listMessagesWithMeta(label, options);
      return result.emails;
    },

    async getEmailDetail(messageId: string, label?: string) {
      const cleanId = messageId.trim();
      if (!cleanId) {
        throw new GmailIntegrationError({
          message: 'A valid Gmail message ID is required.',
          status: 400,
          code: 'validation_error',
        });
      }

      const client = getClient();
      const body: Record<string, unknown> = {
        action: 'getMessage',
        messageId: cleanId,
      };
      if (label && label.trim()) {
        const labelCheck = validateGmailLabelInput(label);
        if (labelCheck.ok) {
          body.label = labelCheck.label;
        }
      }

      const res = await invokeGmailFunction<{
        message?: BackendMessageDetail;
      }>(client, 'gmail-messages', body);

      if (!res.message || typeof res.message !== 'object') {
        throw new GmailIntegrationError({
          message: 'Gmail message details were unavailable.',
          status: 502,
          code: 'backend_error',
        });
      }

      return mapDetailToDraft(
        res.message,
        label?.trim() || INITIAL_GMAIL_CONFIG.selectedLabel
      );
    },
  };
}

export interface GmailOAuthCallbackParams {
  provider: 'gmail';
  status: 'connected' | 'cancelled' | 'error';
  reason: string | null;
}

export function parseGmailOAuthCallback(
  search: string
): GmailOAuthCallbackParams | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  if (params.get('integration') !== 'gmail') {
    return null;
  }
  const status = params.get('status');
  if (status !== 'connected' && status !== 'cancelled' && status !== 'error') {
    return null;
  }
  const reason = params.get('reason')?.trim() || null;
  return {
    provider: 'gmail',
    status,
    reason,
  };
}

export function stripGmailOAuthCallbackParams(href: string): string {
  try {
    const url = new URL(href);
    url.searchParams.delete('integration');
    url.searchParams.delete('status');
    url.searchParams.delete('reason');
    const search = url.searchParams.toString();
    return `${url.pathname}${search ? `?${search}` : ''}${url.hash}`;
  } catch {
    return '/';
  }
}

export function formatGmailOAuthCallbackMessage(
  callback: GmailOAuthCallbackParams
): string | null {
  if (callback.status === 'connected') {
    return null;
  }
  if (callback.status === 'cancelled' || callback.reason === 'access_denied') {
    return 'Google authorization was cancelled. Your Gmail account remains disconnected.';
  }
  switch (callback.reason) {
    case 'state_expired':
      return 'Your Gmail authorization request expired before completion. Please click Connect Gmail to try again.';
    case 'missing_scope':
      return 'Read-only Gmail permission (gmail.readonly) was not granted. Please approve read-only Gmail access to continue.';
    case 'missing_code':
      return 'Google did not return an authorization code. Please try connecting again.';
    case 'oauth_error':
    case 'exchange_failed':
    default:
      return 'Unable to complete Gmail OAuth connection. Please verify your Google consent screen permissions and try again.';
  }
}

export function findDuplicateImportedGmailProject(
  projects: readonly ScopeProject[],
  messageId: string
): ScopeProject | null {
  const cleanId = messageId.trim();
  if (!cleanId) return null;
  return (
    projects.find(
      (project) =>
        !isProjectArchived(project) &&
        project.source === 'gmail' &&
        project.sourceMeta?.messageId === cleanId
    ) ?? null
  );
}

export interface FutureIntegrationInfo {
  id: Exclude<IntegrationProviderId, 'gmail'>;
  name: string;
  category: string;
  description: string;
  status: 'coming_soon';
}

export const FUTURE_INTEGRATIONS: FutureIntegrationInfo[] = [
  {
    id: 'outlook',
    name: 'Microsoft Outlook',
    category: 'Email',
    description:
      'Import client project threads from a dedicated Outlook or Microsoft 365 folder via OAuth.',
    status: 'coming_soon',
  },
  {
    id: 'slack',
    name: 'Slack',
    category: 'Messaging',
    description:
      'Send saved messages or client channel threads directly into ScopeWise for scope review.',
    status: 'coming_soon',
  },
  {
    id: 'linear',
    name: 'Linear',
    category: 'Project Tracking',
    description:
      'Export confirmed deliverables and exclusions into scoped issues after client sign-off.',
    status: 'coming_soon',
  },
];
