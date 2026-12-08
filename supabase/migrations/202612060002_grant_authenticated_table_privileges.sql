-- ScopeWise Phase 3: Additive, non-destructive privilege grant migration
-- Ensures the Supabase `authenticated` role has schema and table privileges
-- required for PostgreSQL to reach and evaluate Row Level Security policies.
-- Does NOT disable RLS, modify ownership policies, or alter/delete existing data.

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.projects TO authenticated;

REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE ALL ON TABLE public.projects FROM anon;
