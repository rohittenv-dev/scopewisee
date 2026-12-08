# ScopeWise Phase 4D — Gmail Integration Edge Functions

Server-side OAuth 2.0 (Authorization Code + PKCE) and read-only Gmail proxy functions for ScopeWise.

## Required Supabase Edge Function Secrets

Configure these secrets **only** in Supabase Edge Functions (`supabase secrets set ...`). Never place them in `.env` or `VITE_*` frontend variables:

* `GOOGLE_CLIENT_ID` — Google Cloud OAuth 2.0 Web Client ID
* `GOOGLE_CLIENT_SECRET` — Google Cloud OAuth 2.0 Client Secret
* `GOOGLE_OAUTH_REDIRECT_URI` — Exact Edge Function callback URL (`https://<project-ref>.supabase.co/functions/v1/gmail-oauth-callback`)
* `INTEGRATION_TOKEN_ENCRYPTION_KEY` — Base64-encoded **32-byte** random key for AES-256-GCM token encryption (`openssl rand -base64 32`)
* `ALLOWED_APP_ORIGINS` — Comma-separated exact frontend origins allowed for CORS & OAuth return redirects (e.g. `https://ais-dev-....run.app,https://ais-pre-....run.app`)

(`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase Edge Runtime.)

## OAuth Scopes

ScopeWise requests the minimum read-only scopes:
* `openid`
* `email`
* `https://www.googleapis.com/auth/gmail.readonly`

## Testing vs. Live Google OAuth Limitation

### 1. Mocked Backend Unit Tests (`src/lib/gmailBackend.test.ts`)
* Run locally with `npm run test` (Vitest) using mocked `fetch` and an in-memory `IntegrationStore`.
* Verify cryptographic correctness (Base64 32-byte key validation, AES-256-GCM encryption/decryption), PKCE (`S256`), atomic one-time `oauth_states` validation/expiry, JWT authentication (`401`), cross-user isolation, auto-refresh + `invalid_grant` revocation handling, Gmail `"ScopeWise"` label fallback, HTML sanitization + 30,000-char limit, and disconnect/revocation.
* **Mocked unit tests do not talk to Google's live OAuth or Gmail servers.**

### 2. Google OAuth Testing Mode Refresh-Token Expiration Limitation
* Because `https://www.googleapis.com/auth/gmail.readonly` is a Google **Restricted Scope**, an unverified Google Cloud OAuth app in **Testing** publishing mode is subject to two strict limits:
  1. Only explicitly listed Test Users (up to 100 Google accounts) can complete consent.
  2. Google automatically expires issued OAuth **refresh tokens after 7 days** (`invalid_grant` on refresh). ScopeWise detects `invalid_grant`, deletes stale tokens, marks `integration_connections.status = 'error'`, and prompts the freelancer to reconnect.
* Public **In Production** rollout without the 7-day refresh limit requires Google OAuth App Verification (domain ownership, Privacy Policy, demo video, and CASA Tier 2 security assessment).
