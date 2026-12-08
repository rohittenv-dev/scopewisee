export type IntegrationProvider = 'gmail' | 'outlook' | 'slack' | 'linear';
export type ConnectionStatus = 'disconnected' | 'connected' | 'error';

export interface IntegrationConnectionRow {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  status: ConnectionStatus;
  connected_email: string | null;
  selected_label: string;
  available_labels: string[];
  granted_scopes: string[];
  last_checked_at: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface IntegrationTokenRow {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  expires_at: string;
  scopes: string[];
  created_at: string;
  updated_at: string;
}

export interface OAuthStateRow {
  state: string;
  user_id: string;
  provider: IntegrationProvider;
  code_verifier: string;
  return_origin: string;
  expires_at: string;
  created_at: string;
}

export interface AuthenticatedUser {
  id: string;
  email?: string | null;
}

export interface GmailBackendEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  googleClientId: string;
  googleClientSecret: string;
  googleOAuthRedirectUri: string;
  encryptionKey: CryptoKey;
  allowedAppOrigins: readonly string[];
}

export interface DbErrorLike {
  message: string;
  code?: string;
}

export interface AuthVerifier {
  getUserFromToken: (jwt: string) => Promise<{
    user: AuthenticatedUser | null;
    errorMessage?: string | null;
  }>;
}

export interface IntegrationStore {
  deleteExpiredOAuthStates: (nowIso: string) => Promise<void>;
  insertOAuthState: (row: {
    state: string;
    user_id: string;
    provider: IntegrationProvider;
    code_verifier: string;
    return_origin: string;
    expires_at: string;
  }) => Promise<void>;
  consumeOAuthState: (state: string) => Promise<OAuthStateRow | null>;
  deleteOAuthStatesForUser: (
    userId: string,
    provider: IntegrationProvider
  ) => Promise<void>;
  getConnection: (
    userId: string,
    provider: IntegrationProvider
  ) => Promise<IntegrationConnectionRow | null>;
  upsertConnection: (
    values: {
      user_id: string;
      provider: IntegrationProvider;
      status?: ConnectionStatus;
      connected_email?: string | null;
      selected_label?: string;
      available_labels?: string[];
      granted_scopes?: string[];
      last_checked_at?: string | null;
      error_message?: string | null;
    }
  ) => Promise<IntegrationConnectionRow>;
  getTokenRow: (
    userId: string,
    provider: IntegrationProvider
  ) => Promise<IntegrationTokenRow | null>;
  upsertTokenRow: (values: {
    user_id: string;
    provider: IntegrationProvider;
    access_token_encrypted: string;
    refresh_token_encrypted: string | null;
    expires_at: string;
    scopes: string[];
  }) => Promise<void>;
  deleteTokenRow: (
    userId: string,
    provider: IntegrationProvider
  ) => Promise<void>;
}

export interface SanitizedConnectionResponse {
  status: ConnectionStatus;
  connectedEmail: string | null;
  selectedLabel: string;
  availableLabels: string[];
  grantedScopes: string[];
  lastCheckedAt: string | null;
  errorMessage: string | null;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  sender: string;
  receivedAt: string;
  label: string;
  snippet: string;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  body: string;
  bodyTruncated: boolean;
}
