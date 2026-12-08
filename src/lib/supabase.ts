import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConfigStatus {
  configured: boolean;
  url: string | null;
  anonKey: string | null;
  missingVars: string[];
  errorMessage: string | null;
}

type EnvRecord = Record<string, unknown>;

function parseAndNormalizeSupabaseUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    // Strip accidental API gateway paths (e.g. /rest/v1 or /auth/v1) and trailing slashes
    let pathname = parsed.pathname.replace(/\/+$/, '');
    pathname = pathname.replace(/\/(?:rest|auth|storage|realtime)\/v1$/i, '');
    return `${parsed.origin}${pathname}`;
  } catch {
    return null;
  }
}

function isPlaceholderValue(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.includes('my_supabase') ||
    lower.includes('your-project') ||
    lower.includes('your_anon_key') ||
    lower === 'placeholder'
  );
}

export function getSupabaseConfigStatus(
  env: EnvRecord = (import.meta.env as unknown as EnvRecord) ?? {}
): SupabaseConfigStatus {
  const rawUrl = typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : '';
  const rawAnonKey =
    typeof env.VITE_SUPABASE_ANON_KEY === 'string' ? env.VITE_SUPABASE_ANON_KEY.trim() : '';

  const missingVars: string[] = [];
  if (!rawUrl || isPlaceholderValue(rawUrl)) {
    missingVars.push('VITE_SUPABASE_URL');
  }
  if (!rawAnonKey || isPlaceholderValue(rawAnonKey)) {
    missingVars.push('VITE_SUPABASE_ANON_KEY');
  }

  if (missingVars.length > 0) {
    return {
      configured: false,
      url: null,
      anonKey: null,
      missingVars,
      errorMessage: `Supabase is not configured. Set ${missingVars.join(' and ')} in your .env file to enable authentication and persistent storage.`,
    };
  }

  const normalizedUrl = parseAndNormalizeSupabaseUrl(rawUrl);
  if (!normalizedUrl) {
    return {
      configured: false,
      url: null,
      anonKey: null,
      missingVars: [],
      errorMessage:
        'VITE_SUPABASE_URL must be a valid http(s) URL (for example, https://your-project-ref.supabase.co).',
    };
  }

  return {
    configured: true,
    url: normalizedUrl,
    anonKey: rawAnonKey,
    missingVars: [],
    errorMessage: null,
  };
}

const config = getSupabaseConfigStatus();

export const supabase: SupabaseClient | null =
  config.configured && config.url && config.anonKey
    ? createClient(config.url, config.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;

export function requireSupabaseClient(
  overrideClient?: SupabaseClient | null
): SupabaseClient {
  const client = overrideClient ?? supabase;
  if (!client) {
    const status = getSupabaseConfigStatus();
    throw new Error(
      status.errorMessage ??
        'Supabase client is unavailable. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
    );
  }
  return client;
}
