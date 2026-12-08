# ScopeWise

**Turn unclear requests into clear project briefs.**

ScopeWise converts vague client requests into structured, evidence-backed project briefs. It runs a deterministic local rule engine in your browser (with clause-scoped negation and uncertainty detection, a Vague-Term Translator, client reply re-analysis, and immutable version diffs) while storing each freelancer's projects privately in **Supabase Auth + PostgreSQL with Row Level Security (RLS)**.

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **Analysis Engine:** Deterministic local rule engine (`src/engine/`) — no external AI APIs
- **Authentication & Database:** Supabase Auth + PostgreSQL + Row Level Security (`supabase/migrations/`)
- **Testing:** Vitest

---

## Supabase Setup Guide

### 1. Create a Supabase project

1. Sign in at [supabase.com](https://supabase.com/) and click **New project**.
2. Choose an organization, enter a project name (e.g., `scopewise`), set a database password, and pick your closest region.
3. Wait for the database provisioning to finish.

### 2. Find your Project URL and Anon / Publishable Key

1. Open your project in the Supabase Dashboard.
2. Go to **Project Settings** → **API** (or **Data API** / **API Keys**).
3. Copy:
   - **Project URL** (looks like `https://your-project-ref.supabase.co`)
   - **anon / public** key (or **Publishable** key)

> **Security note:** Never place your `service_role` or secret key in `.env` or anywhere in frontend code. Only `VITE_SUPABASE_URL` and the public `VITE_SUPABASE_ANON_KEY` belong in the browser.

### 3. Configure `.env`

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Set your Supabase credentials in `.env`:
   ```env
   VITE_SUPABASE_URL="https://your-project-ref.supabase.co"
   VITE_SUPABASE_ANON_KEY="your-public-anon-key"
   ```
3. `.env` is ignored by `.gitignore` and must never be committed.

### 4. Run the SQL Migration

Apply the database schema, Row Level Security policies, and `authenticated` role privileges from:

```
supabase/migrations/202612060001_initial_scopewise_schema.sql
```

Using the Supabase Dashboard:
1. Open **SQL Editor** → **New query**.
2. Paste the full contents of `supabase/migrations/202612060001_initial_scopewise_schema.sql`.
3. Click **Run**.

> **Already ran an earlier version of `202612060001`?** Run the non-destructive additive migration `supabase/migrations/202612060002_grant_authenticated_table_privileges.sql` in **SQL Editor** to ensure the `authenticated` role has schema/table `GRANT` privileges without altering tables, data, or RLS policies.

What this migration creates:
- `public.profiles` — user profile table linked to `auth.users(id)` (`ON DELETE CASCADE`) with an automatic signup trigger (`handle_new_user`).
- `public.projects` — stores each project's metadata (`id`, `user_id`, `title`, `source`, `created_at`, `updated_at`) and full serialized ScopeWise state (`project_data jsonb`, preserving review items, vague-term resolutions, immutable versions, and pending client reply proposals).
- Ownership protection trigger (`prevent_project_user_reassignment`) preventing `user_id` changes on update.
- **Row Level Security (RLS)** enabled on both tables with `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies strictly enforcing `auth.uid() = user_id` (and `auth.uid() = id` on `profiles`), plus explicit `GRANT` privileges for `authenticated` and `REVOKE ALL` for `anon`.

### 5. Configure Email Confirmation & Password Reset URLs

1. In Supabase Dashboard, go to **Authentication** → **URL Configuration**.
2. Set **Site URL** to your local dev URL (for example `http://localhost:3000`).
3. Add `http://localhost:3000/**` (and your deployed origin if applicable) under **Redirect URLs**.
4. Under **Authentication** → **Providers** → **Email**:
   - **Confirm email enabled (recommended for production):** New users see a confirmation notice in ScopeWise after signup until they click the verification link in their inbox.
   - **Confirm email disabled (convenient for local testing):** New users are signed in immediately after creating an account.

---

## Running Locally

Install dependencies and start the development server:

```bash
npm install
npm run dev
```

Open the app at `http://localhost:3000`.

### Running Tests, Typecheck & Build

```bash
npm run test     # Runs Vitest suite (engine + Phase 2 + auth/repository unit tests)
npm run lint     # Runs TypeScript compiler check (tsc --noEmit)
npm run build    # Builds production bundle via Vite
```

> **Note on test scope:** Automated tests in `src/lib/auth.test.ts` and `src/lib/projectRepository.test.ts` validate serialization, validation rules, error handling, and user-scoping against mocked Supabase clients. Live database persistence and RLS enforcement require running the SQL migration and configuring valid `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` values in `.env`.

---

## Verifying Multi-User Isolation (Two-Account Test)

Once `.env` is configured and the SQL migration has been applied:

1. Start the app (`npm run dev`) and sign up as **Account A** (e.g., `freelancer-a@example.com`).
2. Create a project (e.g., click **Load Sample Request**), accept or edit an item, select a Vague-Term Translator option, and analyze a client reply. Wait for the **Saved** badge in the top bar.
3. Reload the browser page (`F5` / `Cmd+R`) and verify Account A's session restores and the project, edits, vague interpretations, and version history remain intact.
4. Click **Log out** in the sidebar or top bar.
5. Sign up and sign in as **Account B** (e.g., `freelancer-b@example.com`).
6. Confirm **All Projects** is empty for Account B and Account A's projects do not appear anywhere in Account B's workspace.
7. Create a project as Account B, then log out and log back into Account A to verify Account A sees only Account A's projects and Account B sees only Account B's projects.
