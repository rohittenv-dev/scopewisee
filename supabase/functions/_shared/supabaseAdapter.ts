import type {
  AuthVerifier,
  ConnectionStatus,
  IntegrationConnectionRow,
  IntegrationProvider,
  IntegrationStore,
  IntegrationTokenRow,
  OAuthStateRow,
} from './types.ts';

export interface SupabaseQueryResult<T = unknown> {
  data: T | null;
  error: { message: string; code?: string } | null;
}

export interface SupabaseClientLike {
  auth: {
    getUser: (jwt?: string) => Promise<{
      data: { user: { id: string; email?: string | null } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: string) => any;
}

export function createSupabaseAuthVerifier(
  userClient: SupabaseClientLike
): AuthVerifier {
  return {
    async getUserFromToken(jwt: string) {
      const { data, error } = await userClient.auth.getUser(jwt);
      if (error || !data.user?.id) {
        return {
          user: null,
          errorMessage: error?.message ?? 'Invalid or expired session token.',
        };
      }
      return {
        user: {
          id: data.user.id,
          email: data.user.email ?? null,
        },
        errorMessage: null,
      };
    },
  };
}

export function createSupabaseIntegrationStore(
  adminClient: SupabaseClientLike
): IntegrationStore {
  return {
    async deleteExpiredOAuthStates(nowIso: string) {
      const { error } = await adminClient
        .from('oauth_states')
        .delete()
        .lt('expires_at', nowIso);
      if (error) {
        throw new Error(`Failed to prune expired OAuth states: ${error.message}`);
      }
    },

    async insertOAuthState(row) {
      const { error } = await adminClient.from('oauth_states').insert(row);
      if (error) {
        throw new Error(`Failed to store OAuth state: ${error.message}`);
      }
    },

    async consumeOAuthState(state: string): Promise<OAuthStateRow | null> {
      // Atomic single-use delete-and-return in PostgreSQL: concurrent calls cannot
      // both consume the same state row.
      const { data, error } = await adminClient
        .from('oauth_states')
        .delete()
        .eq('state', state)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to consume OAuth state: ${error.message}`);
      }
      return (data as OAuthStateRow | null) ?? null;
    },

    async deleteOAuthStatesForUser(
      userId: string,
      provider: IntegrationProvider
    ) {
      const { error } = await adminClient
        .from('oauth_states')
        .delete()
        .eq('user_id', userId)
        .eq('provider', provider);
      if (error) {
        throw new Error(`Failed to clear OAuth states: ${error.message}`);
      }
    },

    async getConnection(
      userId: string,
      provider: IntegrationProvider
    ): Promise<IntegrationConnectionRow | null> {
      const { data, error } = await adminClient
        .from('integration_connections')
        .select('*')
        .eq('user_id', userId)
        .eq('provider', provider)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to fetch integration connection: ${error.message}`);
      }
      return (data as IntegrationConnectionRow | null) ?? null;
    },

    async upsertConnection(values): Promise<IntegrationConnectionRow> {
      const patchFields: Record<string, unknown> = {};
      if (values.status !== undefined) patchFields.status = values.status;
      if (values.connected_email !== undefined) {
        patchFields.connected_email = values.connected_email;
      }
      if (values.selected_label !== undefined) {
        patchFields.selected_label = values.selected_label;
      }
      if (values.available_labels !== undefined) {
        patchFields.available_labels = values.available_labels;
      }
      if (values.granted_scopes !== undefined) {
        patchFields.granted_scopes = values.granted_scopes;
      }
      if (values.last_checked_at !== undefined) {
        patchFields.last_checked_at = values.last_checked_at;
      }
      if (values.error_message !== undefined) {
        patchFields.error_message = values.error_message;
      }

      const applyPartialUpdate =
        async (): Promise<IntegrationConnectionRow | null> => {
          const updatePayload =
            Object.keys(patchFields).length > 0
              ? patchFields
              : { updated_at: new Date().toISOString() };
          const { data, error } = await adminClient
            .from('integration_connections')
            .update(updatePayload)
            .eq('user_id', values.user_id)
            .eq('provider', values.provider)
            .select('*')
            .maybeSingle();
          if (error) {
            throw new Error(
              `Failed to update integration connection: ${error.message}`
            );
          }
          return (data as IntegrationConnectionRow | null) ?? null;
        };

      // Step 1: Atomic partial UPDATE on existing row (never clobbers unrelated columns).
      const updatedExisting = await applyPartialUpdate();
      if (updatedExisting) {
        return updatedExisting;
      }

      // Step 2: Row did not exist yet — insert with defaults + provided fields safely.
      const insertPayload: {
        user_id: string;
        provider: IntegrationProvider;
        status: ConnectionStatus;
        connected_email: string | null;
        selected_label: string;
        available_labels: string[];
        granted_scopes: string[];
        last_checked_at: string | null;
        error_message: string | null;
      } = {
        user_id: values.user_id,
        provider: values.provider,
        status: values.status ?? 'disconnected',
        connected_email: values.connected_email ?? null,
        selected_label: values.selected_label ?? 'ScopeWise',
        available_labels: values.available_labels ?? [
          'ScopeWise',
          'Client Requests',
          'New Leads',
          'Project Inquiries',
        ],
        granted_scopes: values.granted_scopes ?? [],
        last_checked_at: values.last_checked_at ?? null,
        error_message: values.error_message ?? null,
      };

      const { data: insertedRow, error: insertError } = await adminClient
        .from('integration_connections')
        .upsert(insertPayload, {
          onConflict: 'user_id,provider',
          ignoreDuplicates: true,
        })
        .select('*')
        .maybeSingle();

      if (insertError) {
        throw new Error(
          `Failed to save integration connection: ${insertError.message}`
        );
      }
      if (insertedRow) {
        return insertedRow as IntegrationConnectionRow;
      }

      // Concurrent writer inserted the row between Step 1 and Step 2; re-apply partial UPDATE.
      const afterRace = await applyPartialUpdate();
      if (!afterRace) {
        throw new Error('Failed to save integration connection.');
      }
      return afterRace;
    },

    async getTokenRow(
      userId: string,
      provider: IntegrationProvider
    ): Promise<IntegrationTokenRow | null> {
      const { data, error } = await adminClient
        .from('integration_tokens')
        .select('*')
        .eq('user_id', userId)
        .eq('provider', provider)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to read integration token state: ${error.message}`);
      }
      return (data as IntegrationTokenRow | null) ?? null;
    },

    async upsertTokenRow(values) {
      const { error } = await adminClient
        .from('integration_tokens')
        .upsert(values, { onConflict: 'user_id,provider' });

      if (error) {
        throw new Error(`Failed to persist encrypted OAuth tokens: ${error.message}`);
      }
    },

    async deleteTokenRow(userId: string, provider: IntegrationProvider) {
      const { error } = await adminClient
        .from('integration_tokens')
        .delete()
        .eq('user_id', userId)
        .eq('provider', provider);

      if (error) {
        throw new Error(`Failed to delete stored OAuth tokens: ${error.message}`);
      }
    },
  };
}
