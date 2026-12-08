export function normalizeOrigin(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    // Enforce pure origin format when normalizing allowlist entries or return_origin
    if (parsed.pathname !== '/' && parsed.pathname !== '') {
      return null;
    }
    if (parsed.search || parsed.hash) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function parseAllowedAppOrigins(rawOrigins: string): string[] {
  if (typeof rawOrigins !== 'string' || !rawOrigins.trim()) {
    throw new Error('Missing ALLOWED_APP_ORIGINS secret.');
  }

  const parsed: string[] = [];
  for (const entry of rawOrigins.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const normalized = normalizeOrigin(trimmed);
    if (!normalized) {
      throw new Error(
        `Invalid origin entry in ALLOWED_APP_ORIGINS: "${trimmed}". Expected exact scheme://host[:port] origins.`
      );
    }
    if (!parsed.includes(normalized)) {
      parsed.push(normalized);
    }
  }

  if (parsed.length === 0) {
    throw new Error('ALLOWED_APP_ORIGINS must include at least one valid origin.');
  }

  return parsed;
}

export function resolveAllowlistedOrigin(
  candidate: string | null | undefined,
  allowedOrigins: readonly string[]
): string | null {
  if (!candidate) return null;
  const normalized = normalizeOrigin(candidate);
  if (!normalized) return null;
  return allowedOrigins.includes(normalized) ? normalized : null;
}

export function buildCorsHeaders(
  requestOrigin: string | null,
  allowedOrigins: readonly string[]
): Record<string, string> {
  const matchedOrigin = resolveAllowlistedOrigin(requestOrigin, allowedOrigins);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    Vary: 'Origin',
  };
  if (matchedOrigin) {
    headers['Access-Control-Allow-Origin'] = matchedOrigin;
  }
  return headers;
}

/**
 * Builds a clean frontend redirect URL after OAuth completion.
 * Never appends tokens, authorization codes, or secrets to the URL.
 */
export function buildOAuthFrontendRedirectUrl(params: {
  returnOrigin: string;
  allowedOrigins: readonly string[];
  status: 'connected' | 'cancelled' | 'error';
  reason?: string;
}): string {
  const safeOrigin = resolveAllowlistedOrigin(
    params.returnOrigin,
    params.allowedOrigins
  );
  if (!safeOrigin) {
    throw new Error('Refusing redirect to non-allowlisted origin.');
  }

  const url = new URL(safeOrigin);
  url.searchParams.set('integration', 'gmail');
  url.searchParams.set('status', params.status);
  if (params.reason && params.status !== 'connected') {
    url.searchParams.set('reason', params.reason.slice(0, 80));
  }
  return url.toString();
}
