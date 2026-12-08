import { createClient } from '@supabase/supabase-js';
import { loadGmailBackendEnv } from '../_shared/env.ts';
import { handleGmailOAuthCallback } from '../_shared/handlers.ts';
import {
  createSupabaseAuthVerifier,
  createSupabaseIntegrationStore,
} from '../_shared/supabaseAdapter.ts';

Deno.serve(async (request: Request) => {
  try {
    const env = await loadGmailBackendEnv((name) => Deno.env.get(name));

    const userClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const adminClient = createClient(
      env.supabaseUrl,
      env.supabaseServiceRoleKey,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    return await handleGmailOAuthCallback(request, {
      env,
      auth: createSupabaseAuthVerifier(userClient),
      store: createSupabaseIntegrationStore(adminClient),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Server configuration error.';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
});
