import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Tag,
  Unplug,
  X,
} from 'lucide-react';
import {
  FUTURE_INTEGRATIONS,
  GMAIL_REQUIRED_SCOPES,
  MAX_GMAIL_LABEL_LENGTH,
  type GmailIntegrationConfig,
} from '../lib/integrations';
import { SectionHeader } from './SectionHeader';

interface IntegrationsViewProps {
  gmailConfig: GmailIntegrationConfig;
  isLoadingStatus?: boolean;
  isDisconnecting?: boolean;
  isRefreshingLabels?: boolean;
  isSavingLabel?: boolean;
  labelExists?: boolean | null;
  labelError?: string | null;
  oauthNotice: string | null;
  oauthSuccessNotice?: string | null;
  onDismissNotices?: () => void;
  onConnectGmail: () => void;
  onDisconnectGmail: () => void;
  onUpdateGmailLabel: (label: string) => void;
  onRefreshGmailLabels?: () => void;
  onGoToImportFromGmail?: () => void;
}

function formatLastChecked(value: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function IntegrationsView({
  gmailConfig,
  isLoadingStatus = false,
  isDisconnecting = false,
  isRefreshingLabels = false,
  isSavingLabel = false,
  labelExists = null,
  labelError = null,
  oauthNotice,
  oauthSuccessNotice = null,
  onDismissNotices,
  onConnectGmail,
  onDisconnectGmail,
  onUpdateGmailLabel,
  onRefreshGmailLabels,
  onGoToImportFromGmail,
}: IntegrationsViewProps) {
  const [customLabelInput, setCustomLabelInput] = useState('');
  const isConnected = gmailConfig.status === 'connected';
  const isConnecting = gmailConfig.status === 'connecting';
  const isErrorState = gmailConfig.status === 'error';
  const lastCheckedFormatted = formatLastChecked(gmailConfig.lastCheckedAt);

  const handleAddCustomLabel = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customLabelInput.trim();
    if (!trimmed) return;
    onUpdateGmailLabel(trimmed);
    setCustomLabelInput('');
  };

  return (
    <div className="space-y-8">
      <SectionHeader
        headingId="integrations-heading"
        title="Integrations Marketplace"
        description="Connect external request sources cleanly. Imported emails run through the exact same local rule engine as manual requests."
      />

      {/* Featured Provider: Gmail */}
      <section
        aria-labelledby="gmail-integration-heading"
        className="rounded-xl border border-[#E7EAF0] bg-white shadow-xs"
      >
        <div className="flex flex-col gap-4 border-b border-[#E7EAF0] p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E7EAF0] bg-[#F5F7FB] text-[#14213D]">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="gmail-integration-heading"
                  className="text-base font-semibold text-[#101828]"
                >
                  Gmail
                </h2>
                <span className="rounded-md bg-[#4F46E5]/10 px-2 py-0.5 text-[11px] font-semibold text-[#4F46E5]">
                  First supported provider
                </span>
                {isLoadingStatus ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#E7EAF0] bg-[#F5F7FB] px-2.5 py-0.5 text-xs font-semibold text-[#475467]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F46E5]" aria-hidden="true" />
                    <span>Checking status...</span>
                  </span>
                ) : isConnected ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Connected</span>
                  </span>
                ) : isErrorState ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                    <span>Reconnect required</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#E7EAF0] bg-[#F5F7FB] px-2.5 py-0.5 text-xs font-semibold text-[#475467]">
                    <AlertCircle className="h-3.5 w-3.5 text-[#667085]" aria-hidden="true" />
                    <span>Disconnected</span>
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[#667085]">
                Import client request emails from a single chosen Gmail label via Google OAuth 2.0.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isConnected ? (
              <button
                type="button"
                onClick={onDisconnectGmail}
                disabled={isDisconnecting || isLoadingStatus}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                {isDisconnecting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Unplug className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{isDisconnecting ? 'Disconnecting...' : 'Disconnect Gmail'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onConnectGmail}
                disabled={isConnecting || isLoadingStatus}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                {isConnecting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {isConnecting
                    ? 'Authorizing...'
                    : isErrorState
                      ? 'Reconnect Gmail'
                      : 'Connect Gmail'}
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-6 p-5 lg:grid-cols-12">
          {/* Left: Connection state, OAuth notice, Permissions */}
          <div className="space-y-5 lg:col-span-7">
            {/* Connected Account / Error / OAuth Prompt */}
            {isConnected ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-950 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold">Connected Google Account</div>
                  {lastCheckedFormatted && (
                    <span className="text-[11px] text-emerald-800">
                      Last checked {lastCheckedFormatted}
                    </span>
                  )}
                </div>
                <p className="font-mono text-xs">
                  {gmailConfig.connectedEmail ?? 'Authorized Google account'}
                </p>
                {onGoToImportFromGmail && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={onGoToImportFromGmail}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                    >
                      <span>Import emails from Gmail</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ) : isErrorState ? (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50/90 p-4 text-xs leading-relaxed text-amber-950"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <div className="space-y-1">
                  <div className="font-semibold">Gmail reconnection needed</div>
                  <p>
                    {gmailConfig.errorMessage ??
                      'Your Gmail authorization expired or was revoked. Click Reconnect Gmail to authorize read-only access again.'}
                  </p>
                  {gmailConfig.connectedEmail && (
                    <p className="font-mono text-[11px] text-amber-900">
                      Previous account: {gmailConfig.connectedEmail}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] p-4 text-xs leading-relaxed text-[#475467]">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" aria-hidden="true" />
                <div>
                  <div className="font-semibold text-[#101828]">
                    OAuth authorization required
                  </div>
                  <p className="mt-1">
                    Connecting Gmail uses standard Google OAuth 2.0 with PKCE. ScopeWise never asks for or stores your Gmail password, encrypts tokens server-side, and only reads emails matching your chosen label.
                  </p>
                </div>
              </div>
            )}

            {oauthSuccessNotice && (
              <div
                role="status"
                className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/80 p-4 text-xs leading-relaxed text-emerald-950"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">Gmail connected</div>
                    <p className="mt-1">{oauthSuccessNotice}</p>
                  </div>
                </div>
                {onDismissNotices && (
                  <button
                    type="button"
                    onClick={onDismissNotices}
                    aria-label="Dismiss notice"
                    className="rounded p-0.5 text-emerald-800 hover:bg-emerald-200/50"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {oauthNotice && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/80 p-4 text-xs leading-relaxed text-amber-950"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">Gmail integration notice</div>
                    <p className="mt-1">{oauthNotice}</p>
                  </div>
                </div>
                {onDismissNotices && (
                  <button
                    type="button"
                    onClick={onDismissNotices}
                    aria-label="Dismiss notice"
                    className="rounded p-0.5 text-amber-800 hover:bg-amber-200/50"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {/* Clear Permissions Breakdown */}
            <div>
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#344054] uppercase">
                <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>Requested Gmail OAuth permissions</span>
              </h3>
              <div className="mt-2.5 space-y-2.5">
                {GMAIL_REQUIRED_SCOPES.map((item) => (
                  <div
                    key={item.scope}
                    className="rounded-lg border border-[#E7EAF0] bg-white p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#101828]">
                        {item.title}
                      </span>
                      <code className="rounded bg-[#F5F7FB] px-2 py-0.5 font-mono text-[11px] text-[#475467]">
                        {item.scope}
                      </code>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#667085]">
                      {item.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Label Configuration & Import Scope */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-xl border border-[#E7EAF0] bg-[#F5F7FB]/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Tag className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[#101828]">
                    Selected Gmail label
                  </h3>
                </div>
                {isConnected && onRefreshGmailLabels && (
                  <button
                    type="button"
                    onClick={onRefreshGmailLabels}
                    disabled={isRefreshingLabels || isSavingLabel}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E7EAF0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#344054] hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isRefreshingLabels ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{isRefreshingLabels ? 'Loading...' : 'Refresh labels'}</span>
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#667085]">
                Only emails tagged with this label will be listed for import. Because ScopeWise uses read-only Gmail access, it never creates or modifies labels in your Gmail mailbox.
              </p>

              <div className="mt-3">
                <label
                  htmlFor="gmail-label-select"
                  className="mb-1.5 block text-xs font-medium text-[#344054]"
                >
                  Active import label
                </label>
                <select
                  id="gmail-label-select"
                  value={gmailConfig.selectedLabel}
                  onChange={(e) => onUpdateGmailLabel(e.target.value)}
                  disabled={isSavingLabel || isLoadingStatus}
                  className="w-full rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-sm text-[#101828] disabled:cursor-not-allowed disabled:opacity-60 focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
                >
                  {gmailConfig.availableLabels.map((label) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <form onSubmit={handleAddCustomLabel} className="mt-3 flex gap-2">
                <label htmlFor="custom-gmail-label" className="sr-only">
                  Add custom Gmail label
                </label>
                <input
                  id="custom-gmail-label"
                  type="text"
                  maxLength={MAX_GMAIL_LABEL_LENGTH}
                  value={customLabelInput}
                  onChange={(e) => setCustomLabelInput(e.target.value)}
                  placeholder="Or enter custom label..."
                  disabled={isSavingLabel || isLoadingStatus}
                  className="min-w-0 flex-1 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs text-[#101828] placeholder:text-[#98A2B3] disabled:cursor-not-allowed disabled:opacity-60 focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
                />
                <button
                  type="submit"
                  disabled={isSavingLabel || isLoadingStatus || !customLabelInput.trim()}
                  className="min-h-9 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-semibold text-[#101828] transition-colors hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                >
                  {isSavingLabel ? 'Saving...' : 'Set label'}
                </button>
              </form>

              {isConnected && labelExists === false && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                  The label <strong className="font-mono">{gmailConfig.selectedLabel}</strong> was not found in Gmail yet. When checking emails, ScopeWise will fall back to Inbox or All Mail unless you choose an existing label or create it in Gmail.
                </p>
              )}

              {labelError && (
                <p role="alert" className="mt-2.5 text-xs font-medium text-red-700">
                  {labelError}
                </p>
              )}
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-[#E7EAF0] bg-white p-3.5 text-xs text-[#667085]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <p className="leading-relaxed">
                Imported email bodies are passed into the exact same local <code className="font-mono text-[#101828]">analyse()</code> engine as manual requests.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Future Integrations (Coming Soon) */}
      <section aria-labelledby="coming-soon-heading" className="space-y-4">
        <div>
          <h2 id="coming-soon-heading" className="text-base font-semibold text-[#101828]">
            Future Integrations
          </h2>
          <p className="text-xs text-[#667085]">
            Additional providers planned for upcoming releases. Not yet active.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {FUTURE_INTEGRATIONS.map((provider) => (
            <div
              key={provider.id}
              className="flex flex-col justify-between rounded-xl border border-[#E7EAF0] bg-white p-5 shadow-xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#F5F7FB] text-[#667085]">
                    {provider.id === 'outlook' ? (
                      <Mail className="h-4 w-4" aria-hidden="true" />
                    ) : provider.id === 'slack' ? (
                      <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Clock className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="rounded-md border border-[#E7EAF0] bg-[#F5F7FB] px-2.5 py-0.5 text-[11px] font-semibold text-[#667085]">
                    Coming Soon
                  </span>
                </div>

                <h3 className="mt-4 text-sm font-semibold text-[#101828]">
                  {provider.name}
                </h3>
                <p className="mt-0.5 text-xs font-medium text-[#667085]">
                  {provider.category}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-[#667085]">
                  {provider.description}
                </p>
              </div>

              <button
                type="button"
                disabled
                aria-disabled="true"
                className="mt-5 min-h-9 w-full cursor-not-allowed rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-3 py-1.5 text-xs font-medium text-[#98A2B3]"
              >
                Coming Soon
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
