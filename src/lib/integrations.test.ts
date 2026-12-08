/**
 * ScopeWise Phase 4D — Gmail Frontend Adapter & Workflow Tests
 *
 * TEST SCOPE DISTINCTION:
 * - These automated Vitest tests validate `src/lib/integrations.ts` (`createSupabaseGmailAdapter`,
 *   OAuth callback parsing/cleanup, label validation, error mapping, and duplicate import
 *   prevention) as well as request/response contract compatibility with the Edge Function
 *   handlers and local `analyse()` engine.
 * - All Supabase `functions.invoke` / Google OAuth / Gmail API calls are mocked or routed to
 *   in-memory handler doubles. Live Google OAuth consent, hosted Supabase Edge Function runtime,
 *   and real Gmail mailbox fetches require manual verification against deployed infrastructure.
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { analyse } from '../engine/analyse';
import { toReviewItems } from './briefBuilder';
import {
  createSupabaseGmailAdapter,
  DEFAULT_GMAIL_LABELS,
  findDuplicateImportedGmailProject,
  formatGmailOAuthCallbackMessage,
  GmailIntegrationError,
  INITIAL_GMAIL_CONFIG,
  MAX_GMAIL_LABEL_LENGTH,
  MAX_GMAIL_MESSAGES_PER_FETCH,
  parseGmailOAuthCallback,
  stripGmailOAuthCallbackParams,
  validateGmailLabelInput,
} from './integrations';
import { deriveProjectTitle, type ScopeProject } from './projects';

interface MockInvokeResponse {
  data: unknown;
  error: unknown;
}

function makeHttpError(status: number, body: Record<string, unknown>) {
  return {
    name: 'FunctionsHttpError',
    message: 'Edge Function returned a non-2xx status code',
    context: new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  };
}

function makeMockSupabaseClient(params: {
  accessToken?: string | null;
  invokeImpl?: (
    fnName: string,
    options?: { body?: Record<string, unknown> }
  ) => Promise<MockInvokeResponse>;
}): SupabaseClient {
  return {
    auth: {
      getSession: vi.fn(async () => ({
        data: {
          session: params.accessToken
            ? { access_token: params.accessToken }
            : null,
        },
        error: null,
      })),
    },
    functions: {
      invoke: vi.fn(async (fnName: string, options?: { body?: Record<string, unknown> }) => {
        if (!params.invokeImpl) {
          return { data: null, error: new Error('No mock invoke handler') };
        }
        return params.invokeImpl(fnName, options);
      }),
    },
  } as unknown as SupabaseClient;
}

function makeSampleProject(overrides: Partial<ScopeProject> = {}): ScopeProject {
  return {
    id: 'proj-1',
    title: 'Sample Project',
    source: 'gmail',
    sourceMeta: {
      sender: 'client@acme.test',
      subject: 'Website Redesign',
      label: 'ScopeWise',
      messageId: 'msg_100',
    },
    rawInput: 'We need a 5 page website.',
    analysedText: 'We need a 5 page website.',
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
    archivedAt: null,
    reviewItems: [],
    checkedDeliverables: {},
    customQuestions: {},
    manualBriefText: null,
    ...overrides,
  };
}

describe('Phase 4D Gmail Frontend Adapter & Workflows', () => {
  it('starts from an explicit disconnected initial state and fetches real disconnected status from gmail-messages', async () => {
    expect(INITIAL_GMAIL_CONFIG).toEqual({
      status: 'disconnected',
      connectedEmail: null,
      selectedLabel: 'ScopeWise',
      availableLabels: DEFAULT_GMAIL_LABELS,
      grantedScopes: [],
      lastCheckedAt: null,
      errorMessage: null,
    });

    const invokeImpl = vi.fn(async () => ({
      data: {
        connection: {
          status: 'disconnected',
          connectedEmail: null,
          selectedLabel: 'ScopeWise',
          availableLabels: DEFAULT_GMAIL_LABELS,
          grantedScopes: [],
          lastCheckedAt: null,
          errorMessage: null,
        },
      },
      error: null,
    }));

    const adapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({ accessToken: 'jwt-user-1', invokeImpl })
    );

    const status = await adapter.getStatus();
    expect(invokeImpl).toHaveBeenCalledWith('gmail-messages', {
      body: { action: 'status' },
    });
    expect(status.status).toBe('disconnected');
    expect(status.connectedEmail).toBeNull();
  });

  it('initiates OAuth via gmail-oauth-start with exact returnOrigin and rejects invalid authorization URLs', async () => {
    const invokeImpl = vi.fn(async () => ({
      data: {
        authorizationUrl:
          'https://accounts.google.com/o/oauth2/v2/auth?client_id=test&state=abc&code_challenge=xyz',
      },
      error: null,
    }));

    const adapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({ accessToken: 'jwt-user-1', invokeImpl })
    );

    const result = await adapter.startOAuthFlow('https://app.scopewise.test');
    expect(invokeImpl).toHaveBeenCalledWith('gmail-oauth-start', {
      body: { returnOrigin: 'https://app.scopewise.test' },
    });
    expect(result.requiresBackend).toBe(false);
    expect(result.authorizationUrl).toContain(
      'https://accounts.google.com/o/oauth2/v2/auth'
    );

    const badAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async () => ({
          data: { authorizationUrl: 'javascript:alert(1)' },
          error: null,
        }),
      })
    );
    await expect(badAdapter.startOAuthFlow('https://app.scopewise.test')).rejects.toThrow(
      /valid Google OAuth authorization URL/i
    );
  });

  it('parses Gmail OAuth callback params, distinguishes from password recovery, strips callback params cleanly, and formats error/cancel states', () => {
    // Success callback
    const okCb = parseGmailOAuthCallback('?integration=gmail&status=connected');
    expect(okCb).toEqual({
      provider: 'gmail',
      status: 'connected',
      reason: null,
    });
    expect(formatGmailOAuthCallbackMessage(okCb!)).toBeNull();

    // Cancelled callback
    const cancelledCb = parseGmailOAuthCallback(
      '?integration=gmail&status=cancelled&reason=access_denied'
    );
    expect(cancelledCb).toEqual({
      provider: 'gmail',
      status: 'cancelled',
      reason: 'access_denied',
    });
    expect(formatGmailOAuthCallbackMessage(cancelledCb!)).toMatch(/cancelled/i);

    // Error callback variants
    const expiredCb = parseGmailOAuthCallback(
      '?integration=gmail&status=error&reason=state_expired'
    );
    expect(formatGmailOAuthCallbackMessage(expiredCb!)).toMatch(/expired/i);

    const missingScopeCb = parseGmailOAuthCallback(
      '?integration=gmail&status=error&reason=missing_scope'
    );
    expect(formatGmailOAuthCallbackMessage(missingScopeCb!)).toMatch(/gmail\.readonly/i);

    // Must ignore Supabase password recovery / non-Gmail query params
    expect(parseGmailOAuthCallback('?type=recovery')).toBeNull();
    expect(parseGmailOAuthCallback('?code=supabase-auth-code')).toBeNull();

    // Strip only Gmail OAuth params while preserving unrelated query params & hash
    expect(
      stripGmailOAuthCallbackParams(
        'https://app.scopewise.test/?foo=bar&integration=gmail&status=connected&reason=none#section'
      )
    ).toBe('/?foo=bar#section');
  });

  it('restores connected status and real Gmail labels after refresh and persists selected labels via setLabel', async () => {
    const serverState = {
      status: 'connected' as const,
      connectedEmail: 'freelancer@studio.test',
      selectedLabel: 'Client Requests',
      availableLabels: ['ScopeWise', 'Client Requests', 'INBOX'],
      grantedScopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly'],
      lastCheckedAt: '2026-12-07T03:00:00.000Z',
      errorMessage: null,
    };

    const makeClientForSession = () =>
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async (fnName, options) => {
          expect(fnName).toBe('gmail-messages');
          const action = options?.body?.action;
          if (action === 'status') {
            return { data: { connection: { ...serverState } }, error: null };
          }
          if (action === 'listLabels') {
            return {
              data: {
                labels: ['Client Requests', 'ScopeWise', 'INBOX', 'VIP Leads'],
                labelExists: true,
                selectedLabel: serverState.selectedLabel,
                connection: {
                  ...serverState,
                  availableLabels: ['Client Requests', 'ScopeWise', 'INBOX', 'VIP Leads'],
                },
              },
              error: null,
            };
          }
          if (action === 'setLabel') {
            const nextLabel = String(options?.body?.label ?? '');
            serverState.selectedLabel = nextLabel;
            if (!serverState.availableLabels.includes(nextLabel)) {
              serverState.availableLabels.push(nextLabel);
            }
            return { data: { connection: { ...serverState } }, error: null };
          }
          return { data: null, error: makeHttpError(400, { error: 'Unknown action' }) };
        },
      });

    // Update label before refresh
    const adapterBeforeRefresh = createSupabaseGmailAdapter(makeClientForSession());
    const updated = await adapterBeforeRefresh.updateSelectedLabel('VIP Leads');
    expect(updated.selectedLabel).toBe('VIP Leads');

    // Simulate full page refresh with a brand-new adapter instance
    const adapterAfterRefresh = createSupabaseGmailAdapter(makeClientForSession());
    const restoredStatus = await adapterAfterRefresh.getStatus();
    expect(restoredStatus.status).toBe('connected');
    expect(restoredStatus.connectedEmail).toBe('freelancer@studio.test');
    expect(restoredStatus.selectedLabel).toBe('VIP Leads');

    const labelInfo = await adapterAfterRefresh.listAvailableLabels();
    expect(labelInfo.labels).toContain('VIP Leads');
    expect(labelInfo.labelExists).toBe(true);

    // Client-side validation blocks empty, control chars, and > 60-char labels
    expect(validateGmailLabelInput('   ').ok).toBe(false);
    expect(validateGmailLabelInput('Bad\nLabel').ok).toBe(false);
    expect(validateGmailLabelInput('a'.repeat(MAX_GMAIL_LABEL_LENGTH + 1)).ok).toBe(false);
    await expect(adapterAfterRefresh.updateSelectedLabel('   ')).rejects.toThrow(
      /between 1 and 60/i
    );
  });

  it('loads labeled messages with fallback notices, handles empty labels, fetches full body via getMessage, and feeds local analyse()', async () => {
    const adapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async (_fnName, options) => {
          const action = options?.body?.action;
          if (action === 'listMessages') {
            if (options?.body?.label === 'EmptyLabel') {
              return {
                data: {
                  messages: [],
                  nextPageToken: null,
                  labelExists: true,
                  labelCreated: false,
                  fallbackUsed: false,
                  scopeMode: 'label',
                  effectiveLabel: 'EmptyLabel',
                  notice: null,
                  connection: {
                    status: 'connected',
                    connectedEmail: 'freelancer@studio.test',
                    selectedLabel: 'EmptyLabel',
                    availableLabels: ['ScopeWise', 'EmptyLabel'],
                  },
                },
                error: null,
              };
            }
            return {
              data: {
                messages: [
                  {
                    id: 'msg_abc123',
                    threadId: 'thr_abc123',
                    subject: 'Need a 5-page marketing website',
                    sender: 'Client <client@brand.test>',
                    receivedAt: '2026-12-07T02:00:00.000Z',
                    label: 'INBOX',
                    snippet: 'Hi, we need a 5-page website by March 15.',
                  },
                ],
                nextPageToken: null,
                labelExists: false,
                labelCreated: false,
                fallbackUsed: true,
                scopeMode: 'fallback_inbox',
                effectiveLabel: 'INBOX',
                notice:
                  'Gmail label "ScopeWise" does not exist yet (read-only access cannot create labels). Showing recent Inbox messages instead.',
                connection: {
                  status: 'connected',
                  connectedEmail: 'freelancer@studio.test',
                  selectedLabel: 'ScopeWise',
                  availableLabels: ['ScopeWise', 'INBOX'],
                  lastCheckedAt: '2026-12-07T03:10:00.000Z',
                },
              },
              error: null,
            };
          }

          if (action === 'getMessage') {
            expect(options?.body?.messageId).toBe('msg_abc123');
            return {
              data: {
                message: {
                  id: 'msg_abc123',
                  threadId: 'thr_abc123',
                  subject: 'Need a 5-page marketing website',
                  sender: 'Client <client@brand.test>',
                  receivedAt: '2026-12-07T02:00:00.000Z',
                  label: 'INBOX',
                  snippet: 'Hi, we need a 5-page website by March 15.',
                  body: 'Hi, we need a 5-page website with a contact form. I will write the text. No online payments. Need it by 20 January.',
                  bodyTruncated: false,
                },
              },
              error: null,
            };
          }

          return { data: null, error: makeHttpError(400, { error: 'Bad request' }) };
        },
      })
    );

    // Empty label returns empty list cleanly (no fake emails)
    const emptyResult = await adapter.listMessagesWithMeta('EmptyLabel');
    expect(emptyResult.emails).toEqual([]);
    expect(emptyResult.fallbackUsed).toBe(false);

    // Missing label preserves backend INBOX fallback notice
    const listed = await adapter.listMessagesWithMeta('ScopeWise', { maxResults: 999 });
    expect(listed.fallbackUsed).toBe(true);
    expect(listed.scopeMode).toBe('fallback_inbox');
    expect(listed.effectiveLabel).toBe('INBOX');
    expect(listed.notice).toMatch(/read-only access cannot create labels/i);
    expect(listed.emails).toHaveLength(1);
    expect(listed.emails[0].subject).toBe('Need a 5-page marketing website');

    // Fetch full plain-text body and feed into existing local analyse() engine
    const detail = await adapter.getEmailDetail(listed.emails[0].id, listed.emails[0].label);
    const items = toReviewItems(analyse(detail.body), {
      sourceOrigin: 'initial_request',
      sourceVersionNumber: 1,
    });
    expect(items.some((i) => i.label === 'Confirmed')).toBe(true);
    expect(deriveProjectTitle(detail.body, items, detail.subject)).toBe(
      'Need a 5-page marketing website'
    );
    expect(MAX_GMAIL_MESSAGES_PER_FETCH).toBe(20);
  });

  it('surfaces backend HTTP errors cleanly (401 session expired, 401 reconnectRequired, 403 scope, 429 rate limit) without swallowing', async () => {
    // Missing Supabase session -> immediate session_expired error
    const noSessionAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({ accessToken: null })
    );
    await expect(noSessionAdapter.getStatus()).rejects.toMatchObject({
      name: 'GmailIntegrationError',
      status: 401,
      code: 'session_expired',
      reconnectRequired: false,
    });

    // Backend 401 reconnectRequired (Google token revoked)
    const revokedAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async () => ({
          data: null,
          error: makeHttpError(401, {
            error: 'Gmail authorization expired or was revoked. Please reconnect Gmail.',
            reconnectRequired: true,
          }),
        }),
      })
    );
    await expect(revokedAdapter.listLabeledEmails('ScopeWise')).rejects.toMatchObject({
      name: 'GmailIntegrationError',
      status: 401,
      code: 'reconnect_required',
      reconnectRequired: true,
    });

    // Backend 403 insufficient scope
    const scopeAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async () => ({
          data: null,
          error: makeHttpError(403, {
            error: 'Gmail read-only permission is missing or insufficient.',
          }),
        }),
      })
    );
    await expect(scopeAdapter.listAvailableLabels()).rejects.toMatchObject({
      code: 'insufficient_scope',
      status: 403,
      reconnectRequired: false,
    });

    // Backend 429 rate limit
    const rateAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async () => ({
          data: null,
          error: makeHttpError(429, {
            error: 'Gmail API rate limit reached. Please wait a moment and try again.',
          }),
        }),
      })
    );
    await expect(rateAdapter.listLabeledEmails('ScopeWise')).rejects.toMatchObject({
      code: 'rate_limited',
      status: 429,
    });
  });

  it('disconnects Gmail via gmail-disconnect and never fakes disconnection on backend failure', async () => {
    const adapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async (fnName) => {
          expect(fnName).toBe('gmail-disconnect');
          return {
            data: {
              disconnected: true,
              revokedAtGoogle: true,
              connection: {
                status: 'disconnected',
                connectedEmail: null,
                selectedLabel: 'ScopeWise',
                availableLabels: DEFAULT_GMAIL_LABELS,
                grantedScopes: [],
                lastCheckedAt: null,
                errorMessage: null,
              },
            },
            error: null,
          };
        },
      })
    );

    const disconnected = await adapter.disconnect();
    expect(disconnected.status).toBe('disconnected');
    expect(disconnected.connectedEmail).toBeNull();

    const failingAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async () => ({
          data: null,
          error: makeHttpError(500, { error: 'Database disconnect error.' }),
        }),
      })
    );
    await expect(failingAdapter.disconnect()).rejects.toBeInstanceOf(
      GmailIntegrationError
    );
  });

  it('isolates accounts on sign-out and account switching and prevents duplicate Gmail imports', async () => {
    // Account switching: User A and User B receive strictly separate status payloads
    const userAAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-a',
        invokeImpl: async () => ({
          data: {
            connection: {
              status: 'connected',
              connectedEmail: 'alice@studio.test',
              selectedLabel: 'Client Requests',
              availableLabels: ['ScopeWise', 'Client Requests'],
            },
          },
          error: null,
        }),
      })
    );
    const userBAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-b',
        invokeImpl: async () => ({
          data: {
            connection: {
              status: 'disconnected',
              connectedEmail: null,
              selectedLabel: 'ScopeWise',
              availableLabels: DEFAULT_GMAIL_LABELS,
            },
          },
          error: null,
        }),
      })
    );

    const statusA = await userAAdapter.getStatus();
    const statusB = await userBAdapter.getStatus();
    expect(statusA.connectedEmail).toBe('alice@studio.test');
    expect(statusB.status).toBe('disconnected');
    expect(statusB.connectedEmail).toBeNull();

    // Sign-out: once session token is cleared, adapter cannot fetch any Gmail state
    let currentToken: string | null = 'jwt-user-a';
    const sessionAwareAdapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        get accessToken() {
          return currentToken;
        },
        invokeImpl: async () => ({
          data: {
            connection: {
              status: 'connected',
              connectedEmail: 'alice@studio.test',
              selectedLabel: 'ScopeWise',
              availableLabels: DEFAULT_GMAIL_LABELS,
            },
          },
          error: null,
        }),
      })
    );
    expect((await sessionAwareAdapter.getStatus()).status).toBe('connected');
    currentToken = null;
    await expect(sessionAwareAdapter.getStatus()).rejects.toMatchObject({
      code: 'session_expired',
    });

    // Duplicate import prevention: active project with matching sourceMeta.messageId is detected
    const existingActive = makeSampleProject({
      id: 'proj-active',
      source: 'gmail',
      sourceMeta: { messageId: 'msg_100', sender: 'client@acme.test', subject: 'Site', label: 'ScopeWise' },
      archivedAt: null,
    });
    const archivedSameEmail = makeSampleProject({
      id: 'proj-archived',
      source: 'gmail',
      sourceMeta: { messageId: 'msg_200' },
      archivedAt: '2026-12-06T12:00:00.000Z',
    });

    expect(
      findDuplicateImportedGmailProject([existingActive, archivedSameEmail], 'msg_100')?.id
    ).toBe('proj-active');
    expect(
      findDuplicateImportedGmailProject([existingActive, archivedSameEmail], 'msg_200')
    ).toBeNull();
  });

  it('handles missing, placeholder, or literal "undefined" subjects in Gmail drafts and generates smart project names while keeping metadata', async () => {
    const adapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async (_fnName, options) => {
          const msgId = String(options?.body?.messageId ?? '');
          if (msgId === 'msg_no_subj') {
            return {
              data: {
                message: {
                  id: 'msg_no_subj',
                  threadId: 'thr_no_subj',
                  subject: '(No subject)',
                  sender: 'Alice <alice@client.test>',
                  receivedAt: '2026-12-07T02:00:00.000Z',
                  label: 'ScopeWise',
                  body: 'Hi! I am a photographer and need a portfolio website to showcase my gallery.',
                },
              },
              error: null,
            };
          }
          return {
            data: {
              message: {
                id: 'msg_undef_subj',
                threadId: 'thr_undef_subj',
                subject: 'undefined',
                sender: 'Bob <bob@client.test>',
                receivedAt: '2026-12-07T02:30:00.000Z',
                label: 'ScopeWise',
                body: 'Hello, we need a mobile application for iOS and Android.',
              },
            },
            error: null,
          };
        },
      })
    );

    const portfolioDetail = await adapter.getEmailDetail('msg_no_subj', 'ScopeWise');
    expect(portfolioDetail.subject).toBe('(No subject)');
    const portfolioItems = toReviewItems(analyse(portfolioDetail.body));
    expect(
      deriveProjectTitle(portfolioDetail.body, portfolioItems, portfolioDetail.subject, {
        source: 'gmail',
      })
    ).toBe('Personal Portfolio Website');

    const mobileDetail = await adapter.getEmailDetail('msg_undef_subj', 'ScopeWise');
    expect(mobileDetail.subject).toBe('(No subject)');
    const mobileItems = toReviewItems(analyse(mobileDetail.body));
    expect(
      deriveProjectTitle(mobileDetail.body, mobileItems, mobileDetail.subject, {
        source: 'gmail',
      })
    ).toBe('Mobile Application Development');
  });

  it('forwards keyword query with searchAllMail and preserves bodyTruncated metadata from email detail', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const adapter = createSupabaseGmailAdapter(
      makeMockSupabaseClient({
        accessToken: 'jwt-user-1',
        invokeImpl: async (_fnName, options) => {
          const body = options?.body ?? {};
          capturedBodies.push(body);
          if (body.action === 'listMessages') {
            return {
              data: {
                messages: [
                  {
                    id: 'msg_search_1',
                    threadId: 'thr_1',
                    subject: 'Clothing Store',
                    sender: 'founder@brand.test',
                    receivedAt: '2026-12-07T03:00:00.000Z',
                    label: 'All Mail',
                    snippet: 'Online clothing store inquiry',
                  },
                ],
                nextPageToken: 'page_2',
                labelExists: false,
                fallbackUsed: false,
                scopeMode: 'all_mail',
                effectiveLabel: 'All Mail',
                notice: null,
                connection: {
                  status: 'connected',
                  connectedEmail: 'dev@studio.test',
                  selectedLabel: 'CustomMissingLabel',
                  availableLabels: ['ScopeWise', 'CustomMissingLabel'],
                },
              },
              error: null,
            };
          }
          if (body.action === 'getMessage') {
            return {
              data: {
                message: {
                  id: 'msg_search_1',
                  threadId: 'thr_1',
                  subject: '(No subject)',
                  sender: 'founder@brand.test',
                  receivedAt: '2026-12-07T03:00:00.000Z',
                  label: 'All Mail',
                  body: 'A'.repeat(30000),
                  bodyTruncated: true,
                },
              },
              error: null,
            };
          }
          return {
            data: {
              labels: ['ScopeWise', 'CustomMissingLabel'],
              labelExists: false,
              selectedLabel: 'CustomMissingLabel',
              connection: {
                status: 'connected',
                connectedEmail: 'dev@studio.test',
                selectedLabel: 'CustomMissingLabel',
                availableLabels: ['ScopeWise', 'CustomMissingLabel'],
              },
            },
            error: null,
          };
        },
      })
    );

    const listRes = await adapter.listMessagesWithMeta('CustomMissingLabel', {
      searchAllMail: true,
      query: 'clothing store',
      pageToken: 'prev_token',
    });
    expect(capturedBodies[0]).toMatchObject({
      action: 'listMessages',
      label: 'CustomMissingLabel',
      searchAllMail: true,
      query: 'clothing store',
      pageToken: 'prev_token',
    });
    expect(listRes.nextPageToken).toBe('page_2');
    expect(listRes.emails).toHaveLength(1);

    const labelsRes = await adapter.listAvailableLabels();
    expect(labelsRes.labelExists).toBe(false);

    const detail = await adapter.getEmailDetail('msg_search_1', 'All Mail');
    expect(detail.bodyTruncated).toBe(true);
    expect(detail.subject).toBe('(No subject)');
  });

  it('removes placeholder adapter and keeps secrets out of frontend source files', () => {
    const integrationsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/integrations.ts'),
      'utf8'
    );
    const appSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8'
    );

    expect(integrationsSrc).not.toMatch(/createUnconfiguredGmailAdapter/);
    expect(appSrc).not.toMatch(/createUnconfiguredGmailAdapter/);
    expect(integrationsSrc).not.toMatch(/GOOGLE_CLIENT_SECRET/);
    expect(integrationsSrc).not.toMatch(/INTEGRATION_TOKEN_ENCRYPTION_KEY/);
    expect(integrationsSrc).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});
