-- ScopeWise Phase 4A Part 2: Additive archive timestamp column
-- Non-destructive migration: preserves all existing rows, RLS policies, and grants.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS projects_user_id_archived_at_updated_at_idx
  ON public.projects (user_id, archived_at, updated_at DESC);
