-- ScopeWise Phase 4D: Gmail Integration Backend Schema (Additive & Non-Destructive)
-- Preserves all existing public.profiles and public.projects tables, data, and RLS policies.
-- Do NOT weaken or disable RLS on any table.

-- ---------------------------------------------------------------------------
-- 1. Ensure shared updated_at trigger helper exists with expected signature
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'set_updated_at'
      AND p.pronargs = 0
      AND p.prorettype = 'trigger'::regtype
  ) THEN
    CREATE FUNCTION public.set_updated_at()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $fn$
    BEGIN
      NEW.updated_at = now();
      RETURN NEW;
    END;
    $fn$;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Server-managed integration connection status (read-only for owning user)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.integration_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gmail', 'outlook', 'slack', 'linear')),
  status text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('disconnected', 'connected', 'error')),
  connected_email text,
  selected_label text NOT NULL DEFAULT 'ScopeWise',
  available_labels jsonb NOT NULL DEFAULT '["ScopeWise","Client Requests","New Leads","Project Inquiries"]'::jsonb,
  granted_scopes text[] NOT NULL DEFAULT '{}'::text[],
  last_checked_at timestamptz,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT integration_connections_user_provider_unique UNIQUE (user_id, provider)
);

DROP TRIGGER IF EXISTS integration_connections_set_updated_at ON public.integration_connections;
CREATE TRIGGER integration_connections_set_updated_at
  BEFORE UPDATE ON public.integration_connections
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.integration_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read only their own integration connections"
  ON public.integration_connections;
CREATE POLICY "Users can read only their own integration connections"
  ON public.integration_connections
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Server-managed: authenticated users can only SELECT their own rows; no frontend writes allowed.
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
REVOKE ALL ON TABLE public.integration_connections FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.integration_connections TO authenticated;
GRANT ALL ON TABLE public.integration_connections TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Server-only encrypted OAuth token vault (zero PUBLIC/anon/authenticated access)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.integration_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gmail', 'outlook', 'slack', 'linear')),
  access_token_encrypted text NOT NULL,
  refresh_token_encrypted text,
  expires_at timestamptz NOT NULL,
  scopes text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT integration_tokens_user_provider_unique UNIQUE (user_id, provider)
);

DROP TRIGGER IF EXISTS integration_tokens_set_updated_at ON public.integration_tokens;
CREATE TRIGGER integration_tokens_set_updated_at
  BEFORE UPDATE ON public.integration_tokens
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.integration_tokens ENABLE ROW LEVEL SECURITY;

-- Zero RLS policies and all privileges revoked from PUBLIC, anon & authenticated:
-- Only Edge Functions using service_role may access this table.
REVOKE ALL ON TABLE public.integration_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.integration_tokens TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Server-only single-use OAuth PKCE & CSRF states (zero PUBLIC/anon/authenticated access)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.oauth_states (
  state text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gmail', 'outlook', 'slack', 'linear')),
  code_verifier text NOT NULL,
  return_origin text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS oauth_states_user_provider_idx
  ON public.oauth_states (user_id, provider);

CREATE INDEX IF NOT EXISTS oauth_states_expires_at_idx
  ON public.oauth_states (expires_at);

ALTER TABLE public.oauth_states ENABLE ROW LEVEL SECURITY;

-- Zero RLS policies and all privileges revoked from PUBLIC, anon & authenticated:
-- Only Edge Functions using service_role may access this table.
REVOKE ALL ON TABLE public.oauth_states FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.oauth_states TO service_role;
