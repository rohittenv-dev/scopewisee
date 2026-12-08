import { importAes256GcmKey } from './crypto.ts';
import { parseAllowedAppOrigins } from './origins.ts';
import type { GmailBackendEnv } from './types.ts';

export type EnvGetter = (name: string) => string | undefined;

function readRequiredSecret(getEnv: EnvGetter, name: string): string {
  const value = getEnv(name);
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing required environment secret: ${name}.`);
  }
  return value.trim();
}

function validateRedirectUri(rawUri: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUri);
  } catch {
    throw new Error('GOOGLE_OAUTH_REDIRECT_URI must be a valid URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('GOOGLE_OAUTH_REDIRECT_URI must use https or http.');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('GOOGLE_OAUTH_REDIRECT_URI must not include query or hash fragments.');
  }
  return parsed.toString();
}

export async function loadGmailBackendEnv(
  getEnv: EnvGetter
): Promise<GmailBackendEnv> {
  const supabaseUrl = readRequiredSecret(getEnv, 'SUPABASE_URL');
  const supabaseAnonKey = readRequiredSecret(getEnv, 'SUPABASE_ANON_KEY');
  const supabaseServiceRoleKey = readRequiredSecret(
    getEnv,
    'SUPABASE_SERVICE_ROLE_KEY'
  );
  const googleClientId = readRequiredSecret(getEnv, 'GOOGLE_CLIENT_ID');
  const googleClientSecret = readRequiredSecret(getEnv, 'GOOGLE_CLIENT_SECRET');
  const rawRedirectUri = readRequiredSecret(
    getEnv,
    'GOOGLE_OAUTH_REDIRECT_URI'
  );
  const rawEncryptionKey = readRequiredSecret(
    getEnv,
    'INTEGRATION_TOKEN_ENCRYPTION_KEY'
  );
  const rawAllowedOrigins = readRequiredSecret(getEnv, 'ALLOWED_APP_ORIGINS');

  const googleOAuthRedirectUri = validateRedirectUri(rawRedirectUri);
  const encryptionKey = await importAes256GcmKey(rawEncryptionKey);
  const allowedAppOrigins = parseAllowedAppOrigins(rawAllowedOrigins);

  return {
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    googleClientId,
    googleClientSecret,
    googleOAuthRedirectUri,
    encryptionKey,
    allowedAppOrigins,
  };
}
