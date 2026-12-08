import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  Eraser,
  FileEdit,
  HelpCircle,
  KeyRound,
  Layers,
  Loader2,
  Mail,
  Plug,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { analyse } from './engine/analyse';
import type { Category, Label } from './engine/types';
import { AllProjectsView, type ProjectActionResult } from './components/AllProjectsView';
import { AuthScreen } from './components/AuthScreen';
import {
  AppSidebar,
  type NavItemConfig,
  type WorkspacePage,
} from './components/AppSidebar';
import { BriefOutputPanel } from './components/BriefOutputPanel';
import { ClientReplyPanel } from './components/ClientReplyPanel';
import { EmptyState } from './components/EmptyState';
import { IntegrationsView } from './components/IntegrationsView';
import { OriginalTextView } from './components/OriginalTextView';
import { OverviewView } from './components/OverviewView';
import { ProfileView, type ProfileUpdateResult } from './components/ProfileView';
import { ReviewItemCard } from './components/ReviewItemCard';
import { SectionHeader } from './components/SectionHeader';
import {
  type EmailChangeActionResult,
  type PasswordChangeActionResult,
} from './components/AccountSecuritySection';
import { type AccountDeleteActionResult } from './components/ConfirmAccountDeleteModal';
import { SettingsView } from './components/SettingsView';
import { SummaryStatCard } from './components/SummaryStatCard';
import { TopBar, type PdfDownloadStatus, type ProjectSaveStatus } from './components/TopBar';
import { VersionHistoryPanel } from './components/VersionHistoryPanel';
import { WorkflowStepper } from './components/WorkflowStepper';
import {
  changeUserPassword,
  fetchUserProfile,
  getVerifiedAuthenticatedUser,
  normalizeAuthError,
  requestAccountDeletion,
  requestEmailChange,
  signOutUser,
  updateUserProfile,
  type AuthUserProfile,
} from './lib/auth';
import {
  archiveProject,
  createProject,
  deleteAllUserProjects,
  deleteProject,
  duplicateProject,
  fetchProjects,
  generateProjectUuid,
  renameProjectTitle,
  restoreProject,
  updateProject,
} from './lib/projectRepository';
import { getSupabaseConfigStatus, supabase } from './lib/supabase';
import {
  clearPersistedWorkspaceNav,
  resolveRestoredWorkspaceSelection,
  savePersistedWorkspaceNav,
} from './lib/workspaceState';
import {
  buildChecklist,
  buildClientQuestions,
  formatFullCopyOutput,
  LONG_INPUT_THRESHOLD,
  MAX_INPUT_CHARS,
  SAMPLE_REQUEST,
  synthesizeDraftBrief,
  toReviewItems,
  type ReviewItem,
} from './lib/briefBuilder';
import {
  applyEditToReviewItems,
  buildActiveItemMap,
  getActiveConflicts,
  getActiveParent,
  getActiveSubsumedItems,
  getActiveSubsumer,
  normalizeReviewItemRelationships,
  removeReviewItemSafely,
} from './lib/itemRelationships';
import {
  createSupabaseGmailAdapter,
  findDuplicateImportedGmailProject,
  formatGmailOAuthCallbackMessage,
  GmailIntegrationError,
  INITIAL_GMAIL_CONFIG,
  parseGmailOAuthCallback,
  stripGmailOAuthCallbackParams,
  type GmailIntegrationConfig,
  type GmailOAuthCallbackParams,
  type ImportedEmailDraft,
} from './lib/integrations';
import { downloadProjectBriefPdf } from './lib/pdfExport';
import {
  createImmutableVersion,
  deriveProjectTitle,
  getProjectVersions,
  isPlaceholderProjectTitle,
  isProjectArchived,
  validateProjectTitle,
  type ProjectSourceMeta,
  type RequestSource,
  type ScopeProject,
} from './lib/projects';
import {
  clearVagueInterpretation,
  selectVagueInterpretation,
  setCustomVagueInterpretation,
} from './lib/vagueTermTranslator';
import {
  analyzeClientReply,
  applyApprovedReplyProposal,
  setProposalChangeApproval,
  setProposalConflictResolution,
  type ConflictResolutionChoice,
} from './lib/versionDiff';

type FilterTab = 'all' | 'confirmed' | 'unclear' | 'missing' | 'removed';
type InputMethodTab = 'manual' | 'gmail';
type DocumentTab = 'brief' | 'questions' | 'versions';

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const supabaseConfig = useMemo(() => getSupabaseConfigStatus(), []);

  // Auth & session state
  const [authLoading, setAuthLoading] = useState<boolean>(
    () => supabaseConfig.configured && Boolean(supabase)
  );
  const [session, setSession] = useState<Session | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserProfile | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.hash.includes('type=recovery');
  });
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [activePage, setActivePage] = useState<WorkspacePage>('new-request');
  const [documentTab, setDocumentTab] = useState<DocumentTab>('brief');
  const [inputMethod, setInputMethod] = useState<InputMethodTab>('manual');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Request draft input state
  const [rawInput, setRawInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);

  // Account-persisted projects state (backed by Supabase PostgreSQL + RLS)
  const [projects, setProjects] = useState<ScopeProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsLoadError, setProjectsLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<ProjectSaveStatus>('idle');
  const [saveErrorMessage, setSaveErrorMessage] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');

  // Gmail integration frontend state & adapter
  const gmailAdapter = useMemo(() => createSupabaseGmailAdapter(), []);
  const [gmailConfig, setGmailConfig] = useState<GmailIntegrationConfig>(INITIAL_GMAIL_CONFIG);
  const [gmailStatusLoading, setGmailStatusLoading] = useState(false);
  const [gmailDisconnecting, setGmailDisconnecting] = useState(false);
  const [gmailLabelSaving, setGmailLabelSaving] = useState(false);
  const [gmailLabelsLoading, setGmailLabelsLoading] = useState(false);
  const [gmailLabelExists, setGmailLabelExists] = useState<boolean | null>(null);
  const [gmailLabelError, setGmailLabelError] = useState<string | null>(null);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);
  const [oauthSuccessNotice, setOauthSuccessNotice] = useState<string | null>(null);
  const [availableEmails, setAvailableEmails] = useState<ImportedEmailDraft[]>([]);
  const [gmailMessagesLoading, setGmailMessagesLoading] = useState(false);
  const [gmailMessagesError, setGmailMessagesError] = useState<string | null>(null);
  const [gmailMessagesNotice, setGmailMessagesNotice] = useState<string | null>(null);
  const [gmailEffectiveLabel, setGmailEffectiveLabel] = useState<string | null>(null);
  const [gmailNextPageToken, setGmailNextPageToken] = useState<string | null>(null);
  const [gmailSearchAllMail, setGmailSearchAllMail] = useState(false);
  const [gmailSearchInput, setGmailSearchInput] = useState('');
  const [gmailAppliedSearchQuery, setGmailAppliedSearchQuery] = useState('');
  const [importingMessageId, setImportingMessageId] = useState<string | null>(null);
  const [gmailImportError, setGmailImportError] = useState<string | null>(null);
  const [pendingOAuthCallback, setPendingOAuthCallback] =
    useState<GmailOAuthCallbackParams | null>(() =>
      typeof window !== 'undefined'
        ? parseGmailOAuthCallback(window.location.search)
        : null
    );

  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'all' | 'questions'>('idle');
  const [pdfDownloadStatus, setPdfDownloadStatus] = useState<PdfDownloadStatus>('idle');
  const [pdfDownloadMessage, setPdfDownloadMessage] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const activeUserIdRef = useRef<string | null>(null);
  const hydratedUserIdRef = useRef<string | null>(null);
  const hydratingUserIdRef = useRef<string | null>(null);
  const gmailHydratedUserIdRef = useRef<string | null>(null);
  const gmailHydratingUserIdRef = useRef<string | null>(null);
  const gmailMessagesLoadedKeyRef = useRef<string | null>(null);
  const importingMessageIdRef = useRef<string | null>(null);
  const processedOAuthCallbackRef = useRef(false);
  const preserveIntegrationsPageRef = useRef(
    typeof window !== 'undefined' &&
      Boolean(parseGmailOAuthCallback(window.location.search))
  );
  const activePageRef = useRef<WorkspacePage>(activePage);
  const activeProjectIdRef = useRef<string | null>(activeProjectId);
  const persistedIdsRef = useRef<Set<string>>(new Set());
  const pendingTimersRef = useRef<Map<string, number>>(new Map());
  const saveSeqRef = useRef<Map<string, number>>(new Map());
  const latestProjectsRef = useRef<ScopeProject[]>([]);
  const failedSaveProjectIdRef = useRef<string | null>(null);
  const savedBadgeTimerRef = useRef<number | null>(null);
  const pdfNoticeTimerRef = useRef<number | null>(null);
  const pdfInFlightRef = useRef(false);

  activePageRef.current = activePage;
  activeProjectIdRef.current = activeProjectId;

  const clearPendingTimers = useCallback(() => {
    pendingTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    pendingTimersRef.current.clear();
    if (savedBadgeTimerRef.current !== null) {
      window.clearTimeout(savedBadgeTimerRef.current);
      savedBadgeTimerRef.current = null;
    }
    if (pdfNoticeTimerRef.current !== null) {
      window.clearTimeout(pdfNoticeTimerRef.current);
      pdfNoticeTimerRef.current = null;
    }
  }, []);

  const resetWorkspaceForUserChange = useCallback(
    (notice?: string | null, clearedUserId?: string | null) => {
      clearPendingTimers();
      if (clearedUserId) {
        clearPersistedWorkspaceNav(clearedUserId);
      }
      saveSeqRef.current.clear();
      persistedIdsRef.current.clear();
      failedSaveProjectIdRef.current = null;
      hydratedUserIdRef.current = null;
      hydratingUserIdRef.current = null;
      latestProjectsRef.current = [];
      setProjects([]);
      setActiveProjectId(null);
      setSelectedItemId(null);
      setRawInput('');
      setInputError(null);
      setProjectsLoading(false);
      setProjectsLoadError(null);
      setSaveStatus('idle');
      setSaveErrorMessage(null);
      setActiveFilter('all');
      setActivePage('new-request');
      pdfInFlightRef.current = false;
      setPdfDownloadStatus('idle');
      setPdfDownloadMessage(null);

      // Clear all Gmail-specific state on sign-out or account switch
      gmailHydratedUserIdRef.current = null;
      gmailHydratingUserIdRef.current = null;
      gmailMessagesLoadedKeyRef.current = null;
      importingMessageIdRef.current = null;
      setGmailConfig(INITIAL_GMAIL_CONFIG);
      setGmailStatusLoading(false);
      setGmailDisconnecting(false);
      setGmailLabelSaving(false);
      setGmailLabelsLoading(false);
      setGmailLabelExists(null);
      setGmailLabelError(null);
      setOauthNotice(null);
      setOauthSuccessNotice(null);
      setAvailableEmails([]);
      setGmailMessagesLoading(false);
      setGmailMessagesError(null);
      setGmailMessagesNotice(null);
      setGmailEffectiveLabel(null);
      setGmailNextPageToken(null);
      setGmailSearchAllMail(false);
      setGmailSearchInput('');
      setGmailAppliedSearchQuery('');
      setImportingMessageId(null);
      setGmailImportError(null);
      preserveIntegrationsPageRef.current = false;

      if (notice !== undefined) {
        setSessionNotice(notice);
      }
    },
    [clearPendingTimers]
  );

  // Restore session and subscribe to Supabase Auth events
  useEffect(() => {
    const sb = supabase;
    if (!supabaseConfig.configured || !sb) {
      setAuthLoading(false);
      return;
    }

    let isMounted = true;

    const {
      data: { subscription },
    } = sb.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;

      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        setSession(nextSession);
        setSessionNotice(null);
        return;
      }

      if (event === 'SIGNED_OUT' || !nextSession?.user) {
        const previousUid = activeUserIdRef.current;
        const hadPreviousUser = previousUid !== null;
        activeUserIdRef.current = null;
        setSession(null);
        setAuthUser(null);
        setIsPasswordRecovery(false);
        resetWorkspaceForUserChange(
          hadPreviousUser && event === 'TOKEN_REFRESHED'
            ? 'Your session expired. Please sign in again.'
            : null,
          event === 'SIGNED_OUT' ? previousUid : null
        );
        return;
      }

      const nextUid = nextSession.user.id;
      if (activeUserIdRef.current && activeUserIdRef.current !== nextUid) {
        resetWorkspaceForUserChange(null, activeUserIdRef.current);
      }
      activeUserIdRef.current = nextUid;
      setSession(nextSession);
      setSessionNotice(null);

      if (event === 'USER_UPDATED') {
        setAuthUser((prev) =>
          prev && prev.id === nextUid
            ? {
                ...prev,
                email: nextSession.user.email ?? prev.email,
                pendingEmail: nextSession.user.new_email ?? null,
                emailConfirmedAt:
                  nextSession.user.email_confirmed_at ?? prev.emailConfirmedAt ?? null,
                lastSignInAt:
                  nextSession.user.last_sign_in_at ?? prev.lastSignInAt ?? null,
                createdAt: prev.createdAt ?? nextSession.user.created_at ?? null,
              }
            : prev
        );
      }
    });

    sb.auth
      .getSession()
      .then(({ data, error }) => {
        if (!isMounted) return;
        if (error) {
          activeUserIdRef.current = null;
          setSession(null);
          setAuthUser(null);
          setSessionNotice(normalizeAuthError(error));
          return;
        }
        if (data.session?.user) {
          activeUserIdRef.current = data.session.user.id;
          setSession(data.session);
        } else {
          activeUserIdRef.current = null;
          setSession(null);
          setAuthUser(null);
        }
      })
      .finally(() => {
        if (isMounted) {
          setAuthLoading(false);
        }
      });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      clearPendingTimers();
    };
  }, [supabaseConfig.configured, clearPendingTimers, resetWorkspaceForUserChange]);

  const loadUserWorkspace = useCallback(
    async (user: User) => {
      const uid = user.id;
      if (hydratingUserIdRef.current === uid) {
        return;
      }
      hydratingUserIdRef.current = uid;
      setProjectsLoading(true);
      setProjectsLoadError(null);

      try {
        const verifiedUser = await getVerifiedAuthenticatedUser();
        if (activeUserIdRef.current !== verifiedUser.id) return;

        const [profile, loadedProjects] = await Promise.all([
          fetchUserProfile(verifiedUser),
          fetchProjects(verifiedUser.id),
        ]);

        if (activeUserIdRef.current !== verifiedUser.id) return;

        clearPendingTimers();
        saveSeqRef.current.clear();
        failedSaveProjectIdRef.current = null;
        persistedIdsRef.current = new Set(loadedProjects.map((p) => p.id));
        latestProjectsRef.current = loadedProjects;
        hydratedUserIdRef.current = verifiedUser.id;

        const preferredPageOverride = preserveIntegrationsPageRef.current
          ? 'integrations'
          : undefined;
        const restored = resolveRestoredWorkspaceSelection({
          userId: verifiedUser.id,
          loadedProjects,
          currentActivePage: activePageRef.current,
          currentActiveProjectId: activeProjectIdRef.current,
          preferredPageOverride,
        });
        preserveIntegrationsPageRef.current = false;

        setAuthUser(profile);
        setProjects(loadedProjects);
        setActiveProjectId(restored.activeProjectId);
        setSelectedItemId(restored.selectedItemId);
        setActivePage(restored.activePage);
        setSaveStatus('idle');
        setSaveErrorMessage(null);
      } catch (err) {
        if (activeUserIdRef.current !== uid) return;
        setAuthUser((prev) =>
          prev ?? {
            id: uid,
            email: user.email ?? '',
            fullName:
              typeof user.user_metadata?.full_name === 'string'
                ? user.user_metadata.full_name
                : null,
          }
        );
        setProjectsLoadError(
          err instanceof Error ? err.message : 'Unable to load your saved projects.'
        );
      } finally {
        if (hydratingUserIdRef.current === uid) {
          hydratingUserIdRef.current = null;
        }
        if (activeUserIdRef.current === uid) {
          setProjectsLoading(false);
        }
      }
    },
    [clearPendingTimers]
  );

  useEffect(() => {
    const user = session?.user;
    if (authLoading || !user || isPasswordRecovery) return;
    if (hydratedUserIdRef.current === user.id || hydratingUserIdRef.current === user.id) {
      return;
    }
    void loadUserWorkspace(user);
  }, [authLoading, session?.user, isPasswordRecovery, loadUserWorkspace]);

  const hydrateGmailForUser = useCallback(
    async (uid: string) => {
      if (
        !uid ||
        activeUserIdRef.current !== uid ||
        gmailHydratingUserIdRef.current === uid
      ) {
        return;
      }
      gmailHydratingUserIdRef.current = uid;
      setGmailStatusLoading(true);
      setGmailLabelError(null);

      try {
        const status = await gmailAdapter.getStatus();
        if (activeUserIdRef.current !== uid) return;

        setGmailConfig(status);
        gmailHydratedUserIdRef.current = uid;

        if (status.status === 'connected') {
          try {
            const labelInfo = await gmailAdapter.listAvailableLabels();
            if (activeUserIdRef.current !== uid) return;
            setGmailConfig(labelInfo.connection);
            setGmailLabelExists(labelInfo.labelExists);
          } catch (labelErr) {
            if (activeUserIdRef.current !== uid) return;
            if (
              labelErr instanceof GmailIntegrationError &&
              labelErr.reconnectRequired
            ) {
              setGmailConfig((prev) => ({
                ...prev,
                status: 'error',
                errorMessage: labelErr.message,
              }));
              setAvailableEmails([]);
            } else {
              setGmailLabelError(
                labelErr instanceof Error
                  ? labelErr.message
                  : 'Unable to load Gmail labels.'
              );
            }
          }
        } else {
          setGmailLabelExists(null);
          setAvailableEmails([]);
        }
      } catch (err) {
        if (activeUserIdRef.current !== uid) return;
        setOauthNotice(
          err instanceof Error
            ? err.message
            : 'Unable to check Gmail connection status.'
        );
      } finally {
        if (gmailHydratingUserIdRef.current === uid) {
          gmailHydratingUserIdRef.current = null;
        }
        if (activeUserIdRef.current === uid) {
          setGmailStatusLoading(false);
        }
      }
    },
    [gmailAdapter]
  );

  // Handle Google OAuth callback redirect once per redirect (React StrictMode safe)
  useEffect(() => {
    const user = session?.user;
    if (!pendingOAuthCallback || authLoading || !user || isPasswordRecovery) {
      return;
    }
    if (processedOAuthCallbackRef.current) {
      return;
    }
    processedOAuthCallbackRef.current = true;
    preserveIntegrationsPageRef.current = true;

    const callback = pendingOAuthCallback;
    const targetUid = user.id;
    setPendingOAuthCallback(null);

    if (typeof window !== 'undefined') {
      const cleanedPath = stripGmailOAuthCallbackParams(window.location.href);
      window.history.replaceState({}, document.title, cleanedPath);
    }

    setActivePage('integrations');
    gmailHydratingUserIdRef.current = targetUid;
    setGmailStatusLoading(true);
    setOauthNotice(null);
    setOauthSuccessNotice(null);
    setGmailLabelError(null);

    void (async () => {
      try {
        const status = await gmailAdapter.getStatus();
        if (activeUserIdRef.current !== targetUid) return;

        setGmailConfig(status);
        gmailHydratedUserIdRef.current = targetUid;

        if (callback.status === 'connected') {
          if (status.status === 'connected') {
            const successMsg = status.connectedEmail
              ? `Connected Gmail account ${status.connectedEmail}.`
              : 'Gmail account connected successfully.';
            setOauthSuccessNotice(successMsg);
            setLiveAnnouncement(successMsg);

            try {
              const labelInfo = await gmailAdapter.listAvailableLabels();
              if (activeUserIdRef.current !== targetUid) return;
              setGmailConfig(labelInfo.connection);
              setGmailLabelExists(labelInfo.labelExists);
            } catch (labelErr) {
              if (activeUserIdRef.current !== targetUid) return;
              setGmailLabelError(
                labelErr instanceof Error
                  ? labelErr.message
                  : 'Unable to refresh Gmail labels.'
              );
            }
          } else {
            const fallbackMsg =
              status.errorMessage ??
              'Gmail authorization returned, but no active connection was established. Please try connecting again.';
            setOauthNotice(fallbackMsg);
            setLiveAnnouncement(fallbackMsg);
          }
        } else {
          const msg =
            formatGmailOAuthCallbackMessage(callback) ??
            status.errorMessage ??
            'Gmail authorization did not complete.';
          setOauthNotice(msg);
          setLiveAnnouncement(msg);
        }
      } catch (err) {
        if (activeUserIdRef.current !== targetUid) return;
        const baseMsg = formatGmailOAuthCallbackMessage(callback);
        const errMsg =
          err instanceof Error
            ? err.message
            : 'Unable to verify Gmail connection status.';
        setOauthNotice(baseMsg ? `${baseMsg} (${errMsg})` : errMsg);
      } finally {
        if (gmailHydratingUserIdRef.current === targetUid) {
          gmailHydratingUserIdRef.current = null;
        }
        if (activeUserIdRef.current === targetUid) {
          setGmailStatusLoading(false);
        }
      }
    })();
  }, [
    pendingOAuthCallback,
    authLoading,
    session?.user,
    isPasswordRecovery,
    gmailAdapter,
  ]);

  // Restore real Gmail connection status on initial load or user switch
  useEffect(() => {
    const user = session?.user;
    if (
      authLoading ||
      !user ||
      isPasswordRecovery ||
      pendingOAuthCallback ||
      gmailHydratedUserIdRef.current === user.id ||
      gmailHydratingUserIdRef.current === user.id
    ) {
      return;
    }
    void hydrateGmailForUser(user.id);
  }, [
    authLoading,
    session?.user,
    isPasswordRecovery,
    pendingOAuthCallback,
    hydrateGmailForUser,
  ]);

  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid || hydratedUserIdRef.current !== uid) return;
    savePersistedWorkspaceNav(uid, { activePage, activeProjectId });
  }, [session?.user?.id, activePage, activeProjectId]);

  const persistProjectSnapshot = useCallback(
    async (project: ScopeProject, userId: string) => {
      if (
        !userId ||
        activeUserIdRef.current !== userId ||
        hydratedUserIdRef.current !== userId
      ) {
        return;
      }

      const nextSeq = (saveSeqRef.current.get(project.id) ?? 0) + 1;
      saveSeqRef.current.set(project.id, nextSeq);

      if (savedBadgeTimerRef.current !== null) {
        window.clearTimeout(savedBadgeTimerRef.current);
        savedBadgeTimerRef.current = null;
      }

      setSaveStatus('saving');
      setSaveErrorMessage(null);

      try {
        if (persistedIdsRef.current.has(project.id)) {
          await updateProject(project, userId);
        } else {
          await createProject(project, userId);
          persistedIdsRef.current.add(project.id);
        }

        if (
          activeUserIdRef.current !== userId ||
          saveSeqRef.current.get(project.id) !== nextSeq
        ) {
          return;
        }

        if (failedSaveProjectIdRef.current === project.id) {
          failedSaveProjectIdRef.current = null;
        }

        setSaveStatus('saved');
        savedBadgeTimerRef.current = window.setTimeout(() => {
          setSaveStatus((current) => (current === 'saved' ? 'idle' : current));
          savedBadgeTimerRef.current = null;
        }, 2500);
      } catch (err) {
        if (
          activeUserIdRef.current !== userId ||
          saveSeqRef.current.get(project.id) !== nextSeq
        ) {
          return;
        }

        const msg =
          err instanceof Error ? err.message : 'Failed to save project changes.';
        failedSaveProjectIdRef.current = project.id;
        setSaveStatus('error');
        setSaveErrorMessage(msg);
      }
    },
    []
  );

  const scheduleProjectSave = useCallback(
    (projectId: string, delayMs = 600) => {
      const existingTimer = pendingTimersRef.current.get(projectId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        pendingTimersRef.current.delete(projectId);
      }

      const uid = activeUserIdRef.current;
      if (!uid || hydratedUserIdRef.current !== uid) return;

      if (delayMs <= 0) {
        const latest = latestProjectsRef.current.find((p) => p.id === projectId);
        if (latest) {
          void persistProjectSnapshot(latest, uid);
        }
        return;
      }

      const timerId = window.setTimeout(() => {
        pendingTimersRef.current.delete(projectId);
        const currentUid = activeUserIdRef.current;
        const latest = latestProjectsRef.current.find((p) => p.id === projectId);
        if (currentUid && hydratedUserIdRef.current === currentUid && latest) {
          void persistProjectSnapshot(latest, currentUid);
        }
      }, delayMs);

      pendingTimersRef.current.set(projectId, timerId);
    },
    [persistProjectSnapshot]
  );

  const handleRetrySave = useCallback(() => {
    if (projectsLoadError && session?.user) {
      void loadUserWorkspace(session.user);
      return;
    }
    const uid = activeUserIdRef.current;
    if (!uid) return;
    const targetId = failedSaveProjectIdRef.current ?? activeProjectId;
    if (!targetId) return;
    const latest = latestProjectsRef.current.find((p) => p.id === targetId);
    if (latest) {
      void persistProjectSnapshot(latest, uid);
    }
  }, [projectsLoadError, session?.user, loadUserWorkspace, activeProjectId, persistProjectSnapshot]);

  const handleSignOut = useCallback(async () => {
    const previousUid = activeUserIdRef.current;
    try {
      await signOutUser();
    } catch {
      // Even if remote revoke fails (e.g., offline), clear local session state
    } finally {
      activeUserIdRef.current = null;
      setSession(null);
      setAuthUser(null);
      setIsPasswordRecovery(false);
      resetWorkspaceForUserChange(null, previousUid);
    }
  }, [resetWorkspaceForUserChange]);

  const handleUpdateProfile = useCallback(
    async (nextDisplayName: string): Promise<ProfileUpdateResult> => {
      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again to update your profile.',
        };
      }

      try {
        const updatedProfile = await updateUserProfile({
          userId: uid,
          fullName: nextDisplayName,
        });

        if (activeUserIdRef.current !== uid) {
          return {
            ok: false,
            error: 'Account session changed while saving profile changes.',
          };
        }

        setAuthUser(updatedProfile);
        setLiveAnnouncement(`Updated profile display name to ${updatedProfile.fullName ?? ''}.`);
        return { ok: true, profile: updatedProfile };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to save profile changes.';
        setLiveAnnouncement(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const handleChangeEmail = useCallback(
    async (params: {
      newEmail: string;
      currentPassword: string;
    }): Promise<EmailChangeActionResult> => {
      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again before changing your email.',
        };
      }

      try {
        const result = await requestEmailChange({
          userId: uid,
          newEmail: params.newEmail,
          currentPassword: params.currentPassword,
        });

        if (activeUserIdRef.current !== uid) {
          return {
            ok: false,
            error: 'Account session changed while updating your email.',
          };
        }

        setAuthUser((prev) =>
          prev && prev.id === uid
            ? {
                ...prev,
                email: result.currentEmail,
                pendingEmail: result.pendingEmail,
                emailConfirmedAt:
                  result.user.email_confirmed_at ?? prev.emailConfirmedAt ?? null,
              }
            : prev
        );

        setLiveAnnouncement(
          result.status === 'updated'
            ? `Updated registered email to ${result.currentEmail}.`
            : `Email verification sent for ${result.pendingEmail ?? params.newEmail}.`
        );

        return {
          ok: true,
          status: result.status,
          currentEmail: result.currentEmail,
          pendingEmail: result.pendingEmail,
        };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to update email address.';
        setLiveAnnouncement(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const handleChangePassword = useCallback(
    async (params: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<PasswordChangeActionResult> => {
      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again before changing your password.',
        };
      }

      try {
        await changeUserPassword({
          userId: uid,
          currentPassword: params.currentPassword,
          newPassword: params.newPassword,
          confirmPassword: params.confirmPassword,
        });

        if (activeUserIdRef.current !== uid) {
          return {
            ok: false,
            error: 'Account session changed while updating your password.',
          };
        }

        setLiveAnnouncement('Your password has been updated.');
        return { ok: true };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to update password.';
        setLiveAnnouncement(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const handleRequestAccountDeletion = useCallback(
    async (params: {
      currentPassword: string;
      confirmationText: string;
    }): Promise<AccountDeleteActionResult> => {
      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again to continue.',
        };
      }

      try {
        // Explicit safeguard: retentionStrategyApproved stays false until the data-retention
        // policy is reviewed/approved and the delete-account Edge Function is deployed.
        const outcome = await requestAccountDeletion({
          userId: uid,
          currentPassword: params.currentPassword,
          confirmationText: params.confirmationText,
          retentionStrategyApproved: false,
        });

        if (outcome.status === 'deleted') {
          await handleSignOut();
        }

        setLiveAnnouncement(outcome.message);
        return { ok: true, outcome };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to process account deletion.';
        setLiveAnnouncement(msg);
        return { ok: false, error: msg };
      }
    },
    [handleSignOut]
  );

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  useEffect(() => {
    if (pdfNoticeTimerRef.current !== null) {
      window.clearTimeout(pdfNoticeTimerRef.current);
      pdfNoticeTimerRef.current = null;
    }
    setPdfDownloadStatus('idle');
    setPdfDownloadMessage(null);
  }, [activeProjectId]);

  const updateActiveProject = useCallback(
    (updater: (project: ScopeProject) => ScopeProject) => {
      if (!activeProjectId) return;
      const now = new Date().toISOString();
      const next = latestProjectsRef.current.map((p) =>
        p.id === activeProjectId ? { ...updater(p), updatedAt: now } : p
      );
      latestProjectsRef.current = next;
      setProjects(next);
      scheduleProjectSave(activeProjectId, 600);
    },
    [activeProjectId, scheduleProjectSave]
  );

  const runAnalysis = useCallback(
    (
      textToAnalyse: string,
      source: RequestSource = 'manual',
      sourceMeta?: ProjectSourceMeta
    ) => {
      const trimmed = textToAnalyse.trim();
      if (!trimmed) {
        setInputError('Paste a client request or email first, or load the sample request.');
        setLiveAnnouncement('Analysis skipped: request text is empty.');
        textareaRef.current?.focus();
        return;
      }

      if (textToAnalyse.length > MAX_INPUT_CHARS) {
        setInputError(
          `Request is ${textToAnalyse.length.toLocaleString()} characters. Please keep input under ${MAX_INPUT_CHARS.toLocaleString()} characters.`
        );
        setLiveAnnouncement('Request exceeds maximum length.');
        textareaRef.current?.focus();
        return;
      }

      setInputError(null);
      // Common analysis engine for both manual requests and imported emails
      const results = analyse(textToAnalyse);
      const items = toReviewItems(results, {
        sourceOrigin: 'initial_request',
        sourceVersionNumber: 1,
      });
      const now = new Date().toISOString();
      const projectId = generateProjectUuid();
      const initialVersion = createImmutableVersion({
        id: `ver-1-${projectId}`,
        versionNumber: 1,
        createdAt: now,
        sourceText: textToAnalyse,
        origin: 'initial_request',
        description: 'Initial client request',
        items,
        vagueResolutions: {},
      });

      const newProject: ScopeProject = {
        id: projectId,
        title: deriveProjectTitle(textToAnalyse, items, sourceMeta?.subject, { source }),
        source,
        sourceMeta,
        rawInput: textToAnalyse,
        analysedText: textToAnalyse,
        createdAt: now,
        updatedAt: now,
        reviewItems: items,
        checkedDeliverables: {},
        customQuestions: {},
        manualBriefText: null,
        vagueResolutions: {},
        versions: [initialVersion],
        pendingReplyProposal: null,
      };

      const nextProjects = [newProject, ...latestProjectsRef.current];
      latestProjectsRef.current = nextProjects;
      setProjects(nextProjects);
      setActiveProjectId(projectId);
      setActiveFilter('all');

      const firstWithEvidence = items.find((i) => i.evidence);
      setSelectedItemId(firstWithEvidence?.id ?? items[0]?.id ?? null);
      setActivePage('review');

      const uid = activeUserIdRef.current;
      if (uid && hydratedUserIdRef.current === uid) {
        void persistProjectSnapshot(newProject, uid);
      }

      const confirmedCount = items.filter((i) => i.label === 'Confirmed').length;
      const unclearCount = items.filter((i) => i.label === 'Unclear').length;
      const missingCount = items.filter((i) => i.label === 'Missing').length;
      setLiveAnnouncement(
        sourceMeta?.bodyTruncated
          ? `Analysed truncated Gmail email (first 30,000 characters): ${confirmedCount} confirmed, ${unclearCount} unclear, ${missingCount} missing.`
          : `Analysed request: ${confirmedCount} confirmed, ${unclearCount} unclear, ${missingCount} missing.`
      );
    },
    [persistProjectSnapshot]
  );

  const handleLoadSample = () => {
    setInputMethod('manual');
    setRawInput(SAMPLE_REQUEST);
    setInputError(null);
    runAnalysis(SAMPLE_REQUEST, 'manual');
  };

  const handleClearInput = () => {
    setRawInput('');
    setInputError(null);
    setLiveAnnouncement('Cleared input text.');
    textareaRef.current?.focus();
  };

  const handleStartNewRequest = () => {
    setRawInput('');
    setInputError(null);
    setInputMethod('manual');
    setActivePage('new-request');
    setLiveAnnouncement('Ready for a new request.');
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const handleOpenProject = (projectId: string, destination: 'review' | 'documents') => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    setActiveProjectId(projectId);
    setActiveFilter('all');
    const firstWithEvidence = target.reviewItems.find(
      (i) => i.status !== 'removed' && i.evidence
    );
    setSelectedItemId(firstWithEvidence?.id ?? target.reviewItems[0]?.id ?? null);
    setActivePage(destination);
  };

  const handleRenameProject = useCallback(
    async (
      projectId: string,
      nextTitle: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const validation = validateProjectTitle(nextTitle);
      if (!validation.ok) {
        return { ok: false, error: validation.error };
      }

      const target = latestProjectsRef.current.find((p) => p.id === projectId);
      if (!target) {
        return { ok: false, error: 'Project could not be found.' };
      }

      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again to rename this project.',
        };
      }

      setSaveStatus('saving');
      setSaveErrorMessage(null);

      try {
        const renamed = persistedIdsRef.current.has(projectId)
          ? await renameProjectTitle(projectId, validation.title, uid)
          : await createProject({ ...target, title: validation.title }, uid).then(
              (created) => {
                persistedIdsRef.current.add(created.id);
                return created;
              }
            );

        if (activeUserIdRef.current !== uid) {
          return { ok: false, error: 'Account session changed while saving.' };
        }

        // Update local state only after the Supabase update succeeds, preserving analysis & versions
        const nextProjects = latestProjectsRef.current.map((p) =>
          p.id === projectId
            ? { ...p, title: renamed.title, updatedAt: renamed.updatedAt }
            : p
        );
        latestProjectsRef.current = nextProjects;
        setProjects(nextProjects);

        if (savedBadgeTimerRef.current !== null) {
          window.clearTimeout(savedBadgeTimerRef.current);
          savedBadgeTimerRef.current = null;
        }
        setSaveStatus('saved');
        savedBadgeTimerRef.current = window.setTimeout(() => {
          setSaveStatus((current) => (current === 'saved' ? 'idle' : current));
          savedBadgeTimerRef.current = null;
        }, 2500);

        setLiveAnnouncement(`Renamed project to ${renamed.title}.`);
        return { ok: true };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to rename project.';
        setSaveStatus('error');
        setSaveErrorMessage(msg);
        setLiveAnnouncement(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const handleDuplicateProject = useCallback(
    async (projectId: string): Promise<ProjectActionResult> => {
      const target = latestProjectsRef.current.find((p) => p.id === projectId);
      if (!target) {
        return { ok: false, error: 'Project could not be found.' };
      }

      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again to duplicate this project.',
        };
      }

      if (!persistedIdsRef.current.has(projectId)) {
        return {
          ok: false,
          error: 'Please wait for this project to finish saving before duplicating it.',
        };
      }

      setSaveStatus('saving');
      setSaveErrorMessage(null);

      try {
        const duplicated = await duplicateProject(projectId, uid, {
          existingTitles: latestProjectsRef.current.map((p) => p.title),
        });

        if (activeUserIdRef.current !== uid) {
          return { ok: false, error: 'Account session changed while duplicating.' };
        }

        persistedIdsRef.current.add(duplicated.id);
        const nextProjects = [duplicated, ...latestProjectsRef.current];
        latestProjectsRef.current = nextProjects;
        setProjects(nextProjects);

        if (savedBadgeTimerRef.current !== null) {
          window.clearTimeout(savedBadgeTimerRef.current);
          savedBadgeTimerRef.current = null;
        }
        setSaveStatus('saved');
        savedBadgeTimerRef.current = window.setTimeout(() => {
          setSaveStatus((current) => (current === 'saved' ? 'idle' : current));
          savedBadgeTimerRef.current = null;
        }, 2500);

        setLiveAnnouncement(`Duplicated project as ${duplicated.title}.`);
        return { ok: true, project: duplicated };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to duplicate project.';
        setSaveStatus('error');
        setSaveErrorMessage(msg);
        setLiveAnnouncement(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const handleArchiveProject = useCallback(
    async (projectId: string): Promise<ProjectActionResult> => {
      const existingTimer = pendingTimersRef.current.get(projectId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        pendingTimersRef.current.delete(projectId);
      }

      const target = latestProjectsRef.current.find((p) => p.id === projectId);
      if (!target) {
        return { ok: false, error: 'Project could not be found.' };
      }

      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again to archive this project.',
        };
      }

      if (!persistedIdsRef.current.has(projectId)) {
        return {
          ok: false,
          error: 'Please save this project before archiving it.',
        };
      }

      setSaveStatus('saving');
      setSaveErrorMessage(null);

      try {
        const archived = await archiveProject(projectId, uid);

        if (activeUserIdRef.current !== uid) {
          return { ok: false, error: 'Account session changed while archiving.' };
        }

        const nextProjects = latestProjectsRef.current.map((p) =>
          p.id === projectId
            ? {
                ...p,
                archivedAt: archived.archivedAt ?? new Date().toISOString(),
                updatedAt: archived.updatedAt,
              }
            : p
        );
        latestProjectsRef.current = nextProjects;
        setProjects(nextProjects);

        if (activeProjectIdRef.current === projectId) {
          const nextActive =
            nextProjects.find((p) => !isProjectArchived(p)) ?? null;
          setActiveProjectId(nextActive?.id ?? null);
          setSelectedItemId(
            nextActive?.reviewItems.find((i) => i.status !== 'removed' && i.evidence)
              ?.id ??
              nextActive?.reviewItems[0]?.id ??
              null
          );
        }

        if (savedBadgeTimerRef.current !== null) {
          window.clearTimeout(savedBadgeTimerRef.current);
          savedBadgeTimerRef.current = null;
        }
        setSaveStatus('saved');
        savedBadgeTimerRef.current = window.setTimeout(() => {
          setSaveStatus((current) => (current === 'saved' ? 'idle' : current));
          savedBadgeTimerRef.current = null;
        }, 2500);

        setLiveAnnouncement(`Archived ${target.title}.`);
        return { ok: true, project: archived };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to archive project.';
        setSaveStatus('error');
        setSaveErrorMessage(msg);
        setLiveAnnouncement(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const handleRestoreProject = useCallback(
    async (projectId: string): Promise<ProjectActionResult> => {
      const target = latestProjectsRef.current.find((p) => p.id === projectId);
      if (!target) {
        return { ok: false, error: 'Project could not be found.' };
      }

      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again to restore this project.',
        };
      }

      setSaveStatus('saving');
      setSaveErrorMessage(null);

      try {
        const restored = await restoreProject(projectId, uid);

        if (activeUserIdRef.current !== uid) {
          return { ok: false, error: 'Account session changed while restoring.' };
        }

        const nextProjects = latestProjectsRef.current.map((p) =>
          p.id === projectId
            ? { ...p, archivedAt: null, updatedAt: restored.updatedAt }
            : p
        );
        latestProjectsRef.current = nextProjects;
        setProjects(nextProjects);

        if (!activeProjectIdRef.current) {
          setActiveProjectId(projectId);
        }

        if (savedBadgeTimerRef.current !== null) {
          window.clearTimeout(savedBadgeTimerRef.current);
          savedBadgeTimerRef.current = null;
        }
        setSaveStatus('saved');
        savedBadgeTimerRef.current = window.setTimeout(() => {
          setSaveStatus((current) => (current === 'saved' ? 'idle' : current));
          savedBadgeTimerRef.current = null;
        }, 2500);

        setLiveAnnouncement(`Restored ${target.title} to Active projects.`);
        return { ok: true, project: restored };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to restore project.';
        setSaveStatus('error');
        setSaveErrorMessage(msg);
        setLiveAnnouncement(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const handleDeleteProject = useCallback(
    async (projectId: string): Promise<ProjectActionResult> => {
      const existingTimer = pendingTimersRef.current.get(projectId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        pendingTimersRef.current.delete(projectId);
      }

      const target = latestProjectsRef.current.find((p) => p.id === projectId);
      const uid = activeUserIdRef.current;
      if (!uid) {
        return {
          ok: false,
          error: 'Your session is not active. Please sign in again to delete this project.',
        };
      }

      // Invalidate any in-flight autosave for this project so it cannot resurrect status/state
      saveSeqRef.current.set(projectId, (saveSeqRef.current.get(projectId) ?? 0) + 1);

      if (persistedIdsRef.current.has(projectId)) {
        try {
          await deleteProject(projectId, uid);
          if (activeUserIdRef.current !== uid) {
            return { ok: false, error: 'Account session changed while deleting.' };
          }
          persistedIdsRef.current.delete(projectId);
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Unable to delete project from database.';
          setSaveStatus('error');
          setSaveErrorMessage(msg);
          setLiveAnnouncement(msg);
          return { ok: false, error: msg };
        }
      }

      if (failedSaveProjectIdRef.current === projectId) {
        failedSaveProjectIdRef.current = null;
      }
      setSaveStatus((prev) => (prev === 'error' ? 'idle' : prev));
      setSaveErrorMessage(null);

      const remaining = latestProjectsRef.current.filter((p) => p.id !== projectId);
      latestProjectsRef.current = remaining;
      setProjects(remaining);
      if (activeProjectIdRef.current === projectId) {
        const nextActive = remaining.find((p) => !isProjectArchived(p)) ?? null;
        setActiveProjectId(nextActive?.id ?? null);
        setSelectedItemId(
          nextActive?.reviewItems.find((i) => i.status !== 'removed' && i.evidence)?.id ??
            nextActive?.reviewItems[0]?.id ??
            null
        );
      }
      setLiveAnnouncement(
        target
          ? `Permanently deleted ${target.title} from your account.`
          : 'Permanently deleted project from your account.'
      );
      return { ok: true };
    },
    []
  );

  const handleClearAllProjects = async () => {
    const uid = activeUserIdRef.current;
    clearPendingTimers();

    if (uid) {
      try {
        await deleteAllUserProjects(uid);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to delete all projects from database.';
        setSaveStatus('error');
        setSaveErrorMessage(msg);
        setLiveAnnouncement(msg);
        return;
      }
    }

    persistedIdsRef.current.clear();
    saveSeqRef.current.clear();
    failedSaveProjectIdRef.current = null;
    latestProjectsRef.current = [];
    setProjects([]);
    setActiveProjectId(null);
    setSelectedItemId(null);
    setSaveStatus('idle');
    setSaveErrorMessage(null);
    setLiveAnnouncement('Deleted all saved projects from your account.');
  };

  // Review item handlers on active project
  const reviewItems: ReviewItem[] = activeProject?.reviewItems ?? [];

  const handleToggleAccept = (id: string) => {
    updateActiveProject((project) => ({
      ...project,
      reviewItems: project.reviewItems.map((item) =>
        item.id === id
          ? { ...item, status: item.status === 'accepted' ? 'pending' : 'accepted' }
          : item
      ),
    }));
  };

  const handleAcceptAllConfirmed = () => {
    updateActiveProject((project) => ({
      ...project,
      reviewItems: project.reviewItems.map((item) =>
        item.status !== 'removed' && item.label === 'Confirmed'
          ? { ...item, status: 'accepted' }
          : item
      ),
    }));
    setLiveAnnouncement('Accepted all confirmed items.');
  };

  const handleSaveEdit = (
    id: string,
    updates: { title: string; category: Category; label: Label; note: string }
  ) => {
    updateActiveProject((project) => ({
      ...project,
      reviewItems: applyEditToReviewItems(project.reviewItems, id, updates),
    }));
    setLiveAnnouncement(`Updated ${updates.title}.`);
  };

  const handleRemoveItem = (id: string) => {
    updateActiveProject((project) => ({
      ...project,
      reviewItems: removeReviewItemSafely(project.reviewItems, id),
    }));
    if (selectedItemId === id) {
      setSelectedItemId(null);
    }
    setLiveAnnouncement('Item removed from review.');
  };

  const handleRestoreItem = (id: string) => {
    updateActiveProject((project) => ({
      ...project,
      reviewItems: normalizeReviewItemRelationships(
        project.reviewItems.map((item) =>
          item.id === id ? { ...item, status: 'pending' } : item
        )
      ),
    }));
    setSelectedItemId(id);
    setLiveAnnouncement('Item restored to review.');
  };

  // Vague-Term Translator & Client Reply handlers
  const handleSelectVagueOption = (
    item: ReviewItem,
    originalTerm: string,
    optionId: string
  ) => {
    updateActiveProject((project) => ({
      ...project,
      vagueResolutions: selectVagueInterpretation(project.vagueResolutions ?? {}, {
        item,
        originalTerm,
        optionId,
      }),
    }));
    setLiveAnnouncement(`Selected working interpretation for "${originalTerm}".`);
  };

  const handleSaveCustomVagueInterpretation = (
    item: ReviewItem,
    originalTerm: string,
    customText: string
  ) => {
    updateActiveProject((project) => ({
      ...project,
      vagueResolutions: setCustomVagueInterpretation(project.vagueResolutions ?? {}, {
        item,
        originalTerm,
        customText,
      }),
    }));
    setLiveAnnouncement(`Saved custom interpretation for "${originalTerm}".`);
  };

  const handleClearVagueInterpretation = (itemId: string) => {
    updateActiveProject((project) => ({
      ...project,
      vagueResolutions: clearVagueInterpretation(project.vagueResolutions ?? {}, itemId),
    }));
    setLiveAnnouncement('Cleared working interpretation; term remains unresolved.');
  };

  const handleAnalyzeClientReply = (
    replyText: string
  ): { ok: boolean; error?: string } => {
    if (!activeProject) {
      return { ok: false, error: 'Select or create a project first.' };
    }
    const result = analyzeClientReply(activeProject, replyText);
    if (!result.ok) {
      setLiveAnnouncement(result.error);
      return { ok: false, error: result.error };
    }
    const next = latestProjectsRef.current.map((p) =>
      p.id === activeProject.id ? result.nextProject : p
    );
    latestProjectsRef.current = next;
    setProjects(next);
    scheduleProjectSave(activeProject.id, 0);
    setLiveAnnouncement(
      `Analysed client reply and created Version ${result.newVersion.versionNumber}. Review proposed changes before applying.`
    );
    return { ok: true };
  };

  const handleToggleProposalChangeApproval = (changeId: string, approved: boolean) => {
    updateActiveProject((project) => ({
      ...project,
      pendingReplyProposal: project.pendingReplyProposal
        ? setProposalChangeApproval(project.pendingReplyProposal, changeId, approved)
        : null,
    }));
  };

  const handleResolveProposalConflict = (
    changeId: string,
    choice: ConflictResolutionChoice
  ) => {
    updateActiveProject((project) => ({
      ...project,
      pendingReplyProposal: project.pendingReplyProposal
        ? setProposalConflictResolution(project.pendingReplyProposal, changeId, choice)
        : null,
    }));
    setLiveAnnouncement('Updated conflict decision.');
  };

  const handleApplyApprovedChanges = (): { ok: boolean; error?: string } => {
    if (!activeProject) {
      return { ok: false, error: 'No active project selected.' };
    }
    const result = applyApprovedReplyProposal(activeProject);
    if (!result.ok) {
      setLiveAnnouncement(result.error);
      return { ok: false, error: result.error };
    }
    const next = latestProjectsRef.current.map((p) =>
      p.id === activeProject.id ? result.nextProject : p
    );
    latestProjectsRef.current = next;
    setProjects(next);
    scheduleProjectSave(activeProject.id, 0);
    setLiveAnnouncement(
      'Applied approved changes and regenerated brief and client questions while preserving historical versions.'
    );
    return { ok: true };
  };

  const handleDismissProposal = () => {
    updateActiveProject((project) => ({
      ...project,
      pendingReplyProposal: null,
    }));
    setLiveAnnouncement('Dismissed pending reply update proposal.');
  };

  const activeVersions = useMemo(
    () => (activeProject ? getProjectVersions(activeProject) : []),
    [activeProject]
  );

  const activeItemMap = useMemo(
    () => buildActiveItemMap(reviewItems),
    [reviewItems]
  );

  // Derived brief, checklist & questions for active project
  const { deliverables, exclusions } = useMemo(
    () =>
      buildChecklist(
        reviewItems,
        activeProject?.checkedDeliverables ?? {}
      ),
    [reviewItems, activeProject?.checkedDeliverables]
  );

  const clientQuestions = useMemo(
    () =>
      buildClientQuestions(
        reviewItems,
        activeProject?.customQuestions ?? {}
      ),
    [reviewItems, activeProject?.customQuestions]
  );

  const generatedBriefText = useMemo(
    () =>
      synthesizeDraftBrief(
        reviewItems,
        clientQuestions,
        activeProject?.vagueResolutions
      ),
    [reviewItems, clientQuestions, activeProject?.vagueResolutions]
  );

  const effectiveBriefText = activeProject?.manualBriefText ?? generatedBriefText;

  const counts = useMemo(() => {
    const active = reviewItems.filter((i) => i.status !== 'removed');
    return {
      all: active.length,
      confirmedTotal: active.filter((i) => i.label === 'Confirmed').length,
      unclear: active.filter((i) => i.label === 'Unclear').length,
      missing: active.filter((i) => i.label === 'Missing').length,
      removed: reviewItems.filter((i) => i.status === 'removed').length,
      accepted: active.filter((i) => i.status === 'accepted').length,
    };
  }, [reviewItems]);

  const filteredItems = useMemo(() => {
    switch (activeFilter) {
      case 'confirmed':
        return reviewItems.filter((i) => i.status !== 'removed' && i.label === 'Confirmed');
      case 'unclear':
        return reviewItems.filter((i) => i.status !== 'removed' && i.label === 'Unclear');
      case 'missing':
        return reviewItems.filter((i) => i.status !== 'removed' && i.label === 'Missing');
      case 'removed':
        return reviewItems.filter((i) => i.status === 'removed');
      case 'all':
      default:
        return reviewItems.filter((i) => i.status !== 'removed');
    }
  }, [reviewItems, activeFilter]);

  const handleCopyAll = async () => {
    const fullText = formatFullCopyOutput(
      effectiveBriefText,
      deliverables,
      exclusions,
      clientQuestions
    );
    const ok = await copyTextToClipboard(fullText);
    if (ok) {
      setCopyState('all');
      setLiveAnnouncement('Complete brief, checklist, and questions copied to clipboard.');
      window.setTimeout(() => setCopyState('idle'), 2400);
    }
  };

  const handleCopyQuestionsOnly = async () => {
    const text = clientQuestions
      .map((q, idx) => `${idx + 1}. [${q.priority}] ${q.question}${q.quote ? ` ("${q.quote}")` : ''}`)
      .join('\n');
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopyState('questions');
      setLiveAnnouncement('Prioritised client questions copied to clipboard.');
      window.setTimeout(() => setCopyState('idle'), 2400);
    }
  };

  const handleDownloadPdf = useCallback(async () => {
    if (pdfInFlightRef.current || !activeProject) return;

    const targetProject = activeProject;
    const expectedUserId = activeUserIdRef.current;
    const expectedProjectId = targetProject.id;

    if (pdfNoticeTimerRef.current !== null) {
      window.clearTimeout(pdfNoticeTimerRef.current);
      pdfNoticeTimerRef.current = null;
    }

    pdfInFlightRef.current = true;
    setPdfDownloadStatus('generating');
    setPdfDownloadMessage(null);

    try {
      // Allow UI to paint loading state before synchronous PDF layout/rendering
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

      if (
        activeUserIdRef.current !== expectedUserId ||
        activeProjectIdRef.current !== expectedProjectId
      ) {
        return;
      }

      const result = downloadProjectBriefPdf(targetProject, {
        freelancerName: authUser?.fullName ?? null,
        freelancerEmail: authUser?.email ?? session?.user?.email ?? null,
      });

      const msg = `Downloaded ${result.filename} (${result.pageCount} ${
        result.pageCount === 1 ? 'page' : 'pages'
      })`;
      setPdfDownloadStatus('downloaded');
      setPdfDownloadMessage(msg);
      setLiveAnnouncement(msg);

      pdfNoticeTimerRef.current = window.setTimeout(() => {
        setPdfDownloadStatus((current) => (current === 'downloaded' ? 'idle' : current));
        setPdfDownloadMessage(null);
        pdfNoticeTimerRef.current = null;
      }, 4000);
    } catch (err) {
      if (activeUserIdRef.current !== expectedUserId) return;
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Could not generate PDF brief. Please try again.';
      setPdfDownloadStatus('error');
      setPdfDownloadMessage(errMsg);
      setLiveAnnouncement(errMsg);

      pdfNoticeTimerRef.current = window.setTimeout(() => {
        setPdfDownloadStatus((current) => (current === 'error' ? 'idle' : current));
        setPdfDownloadMessage(null);
        pdfNoticeTimerRef.current = null;
      }, 6000);
    } finally {
      pdfInFlightRef.current = false;
    }
  }, [activeProject, authUser?.fullName, authUser?.email, session?.user?.email]);

  // Gmail integration handlers (backed by deployed Edge Functions; never fake state)
  const handleConnectGmail = async () => {
    const uid = activeUserIdRef.current;
    if (!uid) return;

    setOauthNotice(null);
    setOauthSuccessNotice(null);
    setGmailConfig((prev) => ({
      ...prev,
      status: 'connecting',
      errorMessage: null,
    }));

    try {
      const result = await gmailAdapter.startOAuthFlow(
        typeof window !== 'undefined' ? window.location.origin : undefined
      );
      if (activeUserIdRef.current !== uid) return;

      if (result.authorizationUrl) {
        window.location.assign(result.authorizationUrl);
        return;
      }

      const status = await gmailAdapter.getStatus();
      if (activeUserIdRef.current !== uid) return;
      setGmailConfig(status);
      setOauthNotice(result.message);
    } catch (err) {
      if (activeUserIdRef.current !== uid) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to start Google OAuth authorization.';
      setOauthNotice(msg);
      setLiveAnnouncement(msg);
      try {
        const status = await gmailAdapter.getStatus();
        if (activeUserIdRef.current === uid) {
          setGmailConfig(status);
        }
      } catch {
        if (activeUserIdRef.current === uid) {
          setGmailConfig((prev) => ({
            ...prev,
            status: prev.status === 'connecting' ? 'disconnected' : prev.status,
          }));
        }
      }
    }
  };

  const handleDisconnectGmail = async () => {
    const uid = activeUserIdRef.current;
    if (!uid || gmailDisconnecting) return;

    setGmailDisconnecting(true);
    setOauthNotice(null);
    setOauthSuccessNotice(null);
    setGmailLabelError(null);

    try {
      const next = await gmailAdapter.disconnect();
      if (activeUserIdRef.current !== uid) return;

      gmailMessagesLoadedKeyRef.current = null;
      importingMessageIdRef.current = null;
      setGmailConfig(next);
      setGmailLabelExists(null);
      setAvailableEmails([]);
      setGmailMessagesError(null);
      setGmailMessagesNotice(null);
      setGmailEffectiveLabel(null);
      setGmailNextPageToken(null);
      setGmailSearchAllMail(false);
      setGmailSearchInput('');
      setGmailAppliedSearchQuery('');
      setImportingMessageId(null);
      setGmailImportError(null);
      setLiveAnnouncement('Disconnected Gmail integration.');
    } catch (err) {
      if (activeUserIdRef.current !== uid) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to disconnect Gmail integration. Please try again.';
      setOauthNotice(msg);
      setLiveAnnouncement(msg);
    } finally {
      if (activeUserIdRef.current === uid) {
        setGmailDisconnecting(false);
      }
    }
  };

  const handleUpdateGmailLabel = async (label: string) => {
    const uid = activeUserIdRef.current;
    if (!uid || gmailLabelSaving) return;

    setGmailLabelSaving(true);
    setGmailLabelError(null);
    setGmailMessagesError(null);

    try {
      const next = await gmailAdapter.updateSelectedLabel(label);
      if (activeUserIdRef.current !== uid) return;
      gmailMessagesLoadedKeyRef.current = null;
      setGmailConfig(next);

      if (next.status === 'connected') {
        try {
          const labelInfo = await gmailAdapter.listAvailableLabels();
          if (activeUserIdRef.current !== uid) return;
          setGmailConfig(labelInfo.connection);
          setGmailLabelExists(labelInfo.labelExists);
        } catch (labelErr) {
          if (activeUserIdRef.current !== uid) return;
          setGmailLabelExists(null);
          if (
            labelErr instanceof GmailIntegrationError &&
            labelErr.reconnectRequired
          ) {
            setGmailConfig((prev) => ({
              ...prev,
              status: 'error',
              errorMessage: labelErr.message,
            }));
            setAvailableEmails([]);
          }
          const verifyMsg =
            labelErr instanceof Error
              ? labelErr.message
              : 'Updated default label, but could not verify whether it exists in Gmail.';
          setGmailLabelError(verifyMsg);
        }
      } else {
        setGmailLabelExists(null);
      }

      setLiveAnnouncement(`Updated selected Gmail label to ${next.selectedLabel}.`);
    } catch (err) {
      if (activeUserIdRef.current !== uid) return;
      const msg =
        err instanceof Error ? err.message : 'Unable to update Gmail label.';
      setGmailLabelError(msg);
      setLiveAnnouncement(msg);
    } finally {
      if (activeUserIdRef.current !== uid) return;
      setGmailLabelSaving(false);
    }
  };

  const handleRefreshGmailLabels = async () => {
    const uid = activeUserIdRef.current;
    if (!uid || gmailLabelsLoading || gmailConfig.status !== 'connected') return;

    setGmailLabelsLoading(true);
    setGmailLabelError(null);

    try {
      const result = await gmailAdapter.listAvailableLabels();
      if (activeUserIdRef.current !== uid) return;
      setGmailConfig(result.connection);
      setGmailLabelExists(result.labelExists);
      setLiveAnnouncement(`Loaded ${result.labels.length} Gmail labels.`);
    } catch (err) {
      if (activeUserIdRef.current !== uid) return;
      if (err instanceof GmailIntegrationError && err.reconnectRequired) {
        setGmailConfig((prev) => ({
          ...prev,
          status: 'error',
          errorMessage: err.message,
        }));
        setAvailableEmails([]);
      }
      const msg =
        err instanceof Error ? err.message : 'Unable to refresh Gmail labels.';
      setGmailLabelError(msg);
      setLiveAnnouncement(msg);
    } finally {
      if (activeUserIdRef.current === uid) {
        setGmailLabelsLoading(false);
      }
    }
  };

  const fetchGmailMessagesForActiveUser = useCallback(
    async (options?: {
      pageToken?: string;
      append?: boolean;
      searchAllMailOverride?: boolean;
      queryOverride?: string;
    }) => {
      const uid = activeUserIdRef.current;
      if (!uid || gmailConfig.status !== 'connected') return;

      const useSearchAllMail =
        options?.searchAllMailOverride !== undefined
          ? options.searchAllMailOverride
          : gmailSearchAllMail;
      const activeQuery = (
        options?.queryOverride !== undefined
          ? options.queryOverride
          : gmailAppliedSearchQuery
      ).trim();

      setGmailMessagesLoading(true);
      setGmailMessagesError(null);
      setGmailImportError(null);

      try {
        const result = await gmailAdapter.listMessagesWithMeta(
          gmailConfig.selectedLabel,
          {
            searchAllMail: useSearchAllMail,
            query: activeQuery || undefined,
            pageToken: options?.pageToken,
          }
        );

        if (activeUserIdRef.current !== uid) return;

        setGmailConfig(result.connection);
        setGmailLabelExists(result.labelExists);
        setGmailMessagesNotice(result.notice);
        setGmailEffectiveLabel(result.effectiveLabel);
        setGmailNextPageToken(result.nextPageToken);
        gmailMessagesLoadedKeyRef.current = `${uid}:${result.connection.selectedLabel}:${useSearchAllMail}:${activeQuery}`;

        setAvailableEmails((prev) => {
          if (!options?.append) return result.emails;
          const existingIds = new Set(prev.map((m) => m.id));
          const uniqueNext = result.emails.filter((m) => !existingIds.has(m.id));
          return [...prev, ...uniqueNext];
        });

        setLiveAnnouncement(
          `Loaded ${result.emails.length} Gmail ${
            result.emails.length === 1 ? 'message' : 'messages'
          } from ${result.effectiveLabel}.`
        );
      } catch (err) {
        if (activeUserIdRef.current !== uid) return;
        if (err instanceof GmailIntegrationError && err.reconnectRequired) {
          setGmailConfig((prev) => ({
            ...prev,
            status: 'error',
            errorMessage: err.message,
          }));
          setAvailableEmails([]);
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to fetch messages from Gmail.';
        setGmailMessagesError(msg);
        setLiveAnnouncement(msg);
      } finally {
        if (activeUserIdRef.current === uid) {
          setGmailMessagesLoading(false);
        }
      }
    },
    [
      gmailAdapter,
      gmailConfig.status,
      gmailConfig.selectedLabel,
      gmailSearchAllMail,
      gmailAppliedSearchQuery,
    ]
  );

  useEffect(() => {
    const uid = activeUserIdRef.current;
    if (
      !uid ||
      activePage !== 'new-request' ||
      inputMethod !== 'gmail' ||
      gmailConfig.status !== 'connected' ||
      gmailMessagesLoading
    ) {
      return;
    }
    const loadKey = `${uid}:${gmailConfig.selectedLabel}:${gmailSearchAllMail}:${gmailAppliedSearchQuery.trim()}`;
    if (gmailMessagesLoadedKeyRef.current === loadKey) {
      return;
    }
    void fetchGmailMessagesForActiveUser();
  }, [
    activePage,
    inputMethod,
    gmailConfig.status,
    gmailConfig.selectedLabel,
    gmailSearchAllMail,
    gmailAppliedSearchQuery,
    gmailMessagesLoading,
    fetchGmailMessagesForActiveUser,
  ]);

  const handleImportGmailMessage = async (email: ImportedEmailDraft) => {
    const uid = activeUserIdRef.current;
    if (!uid) return;

    const existingProject = findDuplicateImportedGmailProject(
      latestProjectsRef.current,
      email.id
    );
    if (existingProject) {
      let targetTitle = existingProject.title;
      if (isPlaceholderProjectTitle(existingProject.title)) {
        targetTitle = deriveProjectTitle(
          existingProject.analysedText || existingProject.rawInput,
          existingProject.reviewItems,
          undefined,
          { source: existingProject.source }
        );
        const now = new Date().toISOString();
        const repairedProject: ScopeProject = {
          ...existingProject,
          title: targetTitle,
          updatedAt: now,
        };
        const nextList = latestProjectsRef.current.map((p) =>
          p.id === existingProject.id ? repairedProject : p
        );
        latestProjectsRef.current = nextList;
        setProjects(nextList);
        if (hydratedUserIdRef.current === uid) {
          void persistProjectSnapshot(repairedProject, uid);
        }
      }
      handleOpenProject(existingProject.id, 'review');
      setLiveAnnouncement(
        `Opened previously imported project "${targetTitle}".`
      );
      return;
    }

    if (importingMessageIdRef.current) {
      return;
    }

    importingMessageIdRef.current = email.id;
    setImportingMessageId(email.id);
    setGmailImportError(null);

    try {
      const detail = await gmailAdapter.getEmailDetail(email.id, email.label);
      if (activeUserIdRef.current !== uid) return;

      const textToAnalyse = (detail.body || detail.snippet || '').trim();
      if (!textToAnalyse) {
        setGmailImportError(
          'This email did not contain extractable plain-text content to analyze.'
        );
        return;
      }

      runAnalysis(textToAnalyse, 'gmail', {
        sender: detail.sender,
        subject: detail.subject,
        label: detail.label,
        messageId: detail.id,
        threadId: detail.threadId,
        receivedAt: detail.receivedAt,
        bodyTruncated: detail.bodyTruncated ? true : undefined,
      });
    } catch (err) {
      if (activeUserIdRef.current !== uid) return;
      if (err instanceof GmailIntegrationError && err.reconnectRequired) {
        setGmailConfig((prev) => ({
          ...prev,
          status: 'error',
          errorMessage: err.message,
        }));
        setAvailableEmails([]);
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load the selected Gmail message body.';
      setGmailImportError(msg);
      setLiveAnnouncement(msg);
    } finally {
      if (importingMessageIdRef.current === email.id) {
        importingMessageIdRef.current = null;
      }
      if (activeUserIdRef.current === uid) {
        setImportingMessageId(null);
      }
    }
  };

  const wordCount = useMemo(() => {
    const trimmed = rawInput.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [rawInput]);

  const isLongInput = rawInput.length >= LONG_INPUT_THRESHOLD && rawInput.length <= MAX_INPUT_CHARS;
  const isOverLimit = rawInput.length > MAX_INPUT_CHARS;

  const activeProjectsCount = useMemo(
    () => projects.filter((p) => !isProjectArchived(p)).length,
    [projects]
  );
  const archivedProjectsCount = projects.length - activeProjectsCount;

  const navItems: NavItemConfig[] = [
    { id: 'overview', label: 'Overview', shortLabel: 'Overview', group: 'workspace' },
    {
      id: 'new-request',
      label: 'New Request',
      shortLabel: 'New',
      group: 'workspace',
    },
    {
      id: 'projects',
      label: 'All Projects',
      shortLabel: 'Projects',
      group: 'workspace',
      badge: activeProjectsCount,
    },
    {
      id: 'archived',
      label: 'Archived',
      shortLabel: 'Archived',
      group: 'workspace',
      badge: archivedProjectsCount,
    },
    {
      id: 'review',
      label: 'Project Review',
      shortLabel: 'Review',
      group: 'project',
      badge: counts.all,
    },
    {
      id: 'documents',
      label: 'Documents',
      shortLabel: 'Docs',
      group: 'project',
      badge: deliverables.length + exclusions.length + clientQuestions.length,
    },
    {
      id: 'integrations',
      label: 'Integrations',
      shortLabel: 'Integrations',
      group: 'config',
      badge: gmailConfig.status === 'connected' ? '1' : '0',
    },
    {
      id: 'profile',
      label: 'Profile',
      shortLabel: 'Profile',
      group: 'config',
    },
    {
      id: 'settings',
      label: 'Settings',
      shortLabel: 'Settings',
      group: 'config',
    },
  ];

  const pageMeta: Record<WorkspacePage, { title: string; subtitle: string }> = {
    overview: {
      title: 'Overview',
      subtitle: 'Workspace summary, input channels, and saved projects',
    },
    'new-request': {
      title: 'New Request',
      subtitle: 'Paste a request manually or connect Gmail to import labeled emails',
    },
    projects: {
      title: 'All Projects',
      subtitle: 'Active and saved client requests in your account',
    },
    archived: {
      title: 'Archived Projects',
      subtitle: 'Archived requests you can restore or permanently delete',
    },
    review: {
      title: 'Project Review',
      subtitle: activeProject ? activeProject.title : 'Verify quotes and extracted scope',
    },
    documents: {
      title: 'Documents',
      subtitle: activeProject
        ? `${activeProject.title} · Brief, checklist, and client questions`
        : 'Generated brief, deliverables checklist, and client questions',
    },
    integrations: {
      title: 'Integrations',
      subtitle: 'Connect email and messaging providers via OAuth',
    },
    profile: {
      title: 'Freelancer Profile',
      subtitle: 'Manage your display name and review your ScopeWise account details',
    },
    settings: {
      title: 'Settings',
      subtitle: 'Account authentication, Supabase sync, and rule engine preferences',
    },
  };

  const toggleFilter = (tab: FilterTab) => {
    setActiveFilter((prev) => (prev === tab ? 'all' : tab));
  };

  const showActiveSourceInTopBar =
    (activePage === 'review' || activePage === 'documents') && activeProject !== null;

  if (!supabaseConfig.configured || !supabase) {
    return <AuthScreen configStatus={supabaseConfig} />;
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F5F7FB] px-4 text-[#101828]">
        <div className="flex items-center gap-3 rounded-xl border border-[#E7EAF0] bg-white px-5 py-4 shadow-xs">
          <Loader2 className="h-5 w-5 animate-spin text-[#4F46E5]" aria-hidden="true" />
          <span className="text-sm font-medium text-[#344054]">
            Restoring your ScopeWise session...
          </span>
        </div>
      </div>
    );
  }

  if (!session || isPasswordRecovery) {
    return (
      <AuthScreen
        configStatus={supabaseConfig}
        initialMode={isPasswordRecovery ? 'reset-password' : 'login'}
        sessionNotice={sessionNotice}
        onPasswordResetComplete={() => {
          setIsPasswordRecovery(false);
          setSessionNotice(null);
        }}
      />
    );
  }

  const currentAccountEmail = authUser?.email ?? session.user.email ?? null;

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-[#101828]">
      {/* Screen-reader live announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <AppSidebar
        items={navItems}
        activePage={activePage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onSelectPage={setActivePage}
        onNewRequest={handleStartNewRequest}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        user={
          authUser ?? {
            id: session.user.id,
            email: session.user.email ?? '',
            fullName: null,
          }
        }
        onSignOut={handleSignOut}
      />

      <div
        className={`flex min-h-screen flex-col transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-64'
        }`}
      >
        <TopBar
          title={pageMeta[activePage].title}
          subtitle={pageMeta[activePage].subtitle}
          activeProjectTitle={showActiveSourceInTopBar ? activeProject?.title ?? null : null}
          activeProjectSubtitleSuffix={
            showActiveSourceInTopBar && activePage === 'documents'
              ? 'Brief, checklist, and client questions'
              : undefined
          }
          onRenameActiveProject={
            showActiveSourceInTopBar && activeProject
              ? (nextTitle) => handleRenameProject(activeProject.id, nextTitle)
              : undefined
          }
          activeProjectSource={showActiveSourceInTopBar ? activeProject?.source : null}
          hasActiveProject={activeProject !== null}
          onOpenMobileMenu={() => setMobileNavOpen(true)}
          onCopyAll={handleCopyAll}
          onDownloadPdf={activeProject ? () => void handleDownloadPdf() : undefined}
          pdfDownloadStatus={pdfDownloadStatus}
          onLoadSample={handleLoadSample}
          copyState={copyState}
          saveStatus={saveStatus}
          saveErrorMessage={saveErrorMessage}
          onRetrySave={handleRetrySave}
          userEmail={currentAccountEmail}
          onSignOut={handleSignOut}
        />

        <WorkflowStepper
          items={navItems}
          activePage={activePage}
          onSelectPage={setActivePage}
        />

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {projectsLoading && projects.length === 0 && (
            <div
              role="status"
              className="mb-6 flex items-center gap-2.5 rounded-xl border border-[#E7EAF0] bg-white px-4 py-3 text-xs font-medium text-[#475467] shadow-xs"
            >
              <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" aria-hidden="true" />
              <span>Loading your saved projects from Supabase...</span>
            </div>
          )}

          {projectsLoadError && (
            <div
              role="alert"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{projectsLoadError}</span>
              </div>
              <button
                type="button"
                onClick={() => session.user && void loadUserWorkspace(session.user)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* OVERVIEW */}
          {activePage === 'overview' && (
            <OverviewView
              projects={projects}
              activeProject={activeProject}
              gmailConfig={gmailConfig}
              sampleText={SAMPLE_REQUEST}
              onStartManualRequest={handleStartNewRequest}
              onLoadSample={handleLoadSample}
              onOpenProject={handleOpenProject}
              onGoToAllProjects={() => setActivePage('projects')}
              onGoToIntegrations={() => setActivePage('integrations')}
            />
          )}

          {/* NEW REQUEST (DUAL INPUT SYSTEM) */}
          {activePage === 'new-request' && (
            <div className="space-y-6">
              <SectionHeader
                headingId="step1-heading"
                title="Create a new project brief"
                description="Choose how you want to bring in the client request. Both manual requests and imported emails run through the exact same local rule engine."
              />

              {/* Dual Input Method Switcher */}
              <div
                role="tablist"
                aria-label="Request input method"
                className="inline-flex flex-wrap gap-1.5 rounded-xl border border-[#E7EAF0] bg-white p-1.5 shadow-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMethod === 'manual'}
                  onClick={() => setInputMethod('manual')}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                    inputMethod === 'manual'
                      ? 'bg-[#4F46E5] text-white shadow-xs'
                      : 'text-[#475467] hover:bg-[#F5F7FB] hover:text-[#101828]'
                  }`}
                >
                  <FileEdit className="h-4 w-4" aria-hidden="true" />
                  <span>Method A: Manual Request</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMethod === 'gmail'}
                  onClick={() => setInputMethod('gmail')}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                    inputMethod === 'gmail'
                      ? 'bg-[#4F46E5] text-white shadow-xs'
                      : 'text-[#475467] hover:bg-[#F5F7FB] hover:text-[#101828]'
                  }`}
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  <span>Method B: Import from Gmail</span>
                </button>
              </div>

              {/* METHOD A: MANUAL REQUEST */}
              {inputMethod === 'manual' && (
                <>
                  {/* Privacy & rule-based warning */}
                  <div
                    role="note"
                    className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 text-sm text-amber-950"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                    <p className="leading-relaxed">
                      <strong className="font-semibold">Rule-based analysis (local only):</strong> All checks run deterministically in your browser with no AI or external data transmission. Pattern rules can miss context or nuance — always verify every quote and label before sharing with a client.
                    </p>
                  </div>

                  {/* Paste Workspace Card */}
                  <section
                    aria-labelledby="paste-card-heading"
                    className="rounded-xl border border-[#E7EAF0] bg-white shadow-xs"
                  >
                    <div className="flex flex-col gap-3 border-b border-[#E7EAF0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h3
                          id="paste-card-heading"
                          className="text-sm font-semibold text-[#101828]"
                        >
                          Manual client request input
                        </h3>
                        <p className="text-xs text-[#667085]">
                          Paste an email, message, or discovery call note below. Works completely offline without Gmail.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleLoadSample}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-3 py-1.5 text-xs font-medium text-[#101828] transition-colors duration-150 hover:bg-slate-200/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
                          <span>Load Sample Request</span>
                        </button>

                        {rawInput.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearInput}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-medium text-[#667085] transition-colors duration-150 hover:bg-[#F5F7FB] hover:text-[#101828] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
                          >
                            <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="p-5">
                      <label htmlFor="client-request-input" className="sr-only">
                        Client request text
                      </label>
                      <textarea
                        ref={textareaRef}
                        id="client-request-input"
                        value={rawInput}
                        onChange={(e) => {
                          setRawInput(e.target.value);
                          if (inputError) setInputError(null);
                        }}
                        placeholder="Paste a client request here...&#10;Example: Hi, we need a simple 5-page website with a contact form and gallery. I will write the text. No online payments. Need it by 20 January."
                        rows={8}
                        aria-invalid={Boolean(inputError || isOverLimit)}
                        aria-describedby="request-input-meta"
                        className="w-full resize-y rounded-lg border border-[#E7EAF0] bg-[#F5F7FB]/60 px-4 py-3 text-[15px] leading-relaxed text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
                      />

                      {inputError && (
                        <p role="alert" className="mt-2.5 text-sm font-medium text-red-700">
                          {inputError}
                        </p>
                      )}

                      {isLongInput && !inputError && (
                        <p className="mt-2.5 text-xs text-amber-700">
                          Long request ({rawInput.length.toLocaleString()} characters). Analysis still runs locally, though reviewing a focused excerpt may be faster.
                        </p>
                      )}

                      {isOverLimit && !inputError && (
                        <p role="alert" className="mt-2.5 text-xs font-medium text-red-700">
                          Input exceeds the {MAX_INPUT_CHARS.toLocaleString()}-character safety limit. Please trim before analysing.
                        </p>
                      )}

                      <div
                        id="request-input-meta"
                        className="mt-4 flex flex-col gap-3 border-t border-[#E7EAF0] pt-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085] tabular-nums">
                          <span>{wordCount.toLocaleString()} words</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {rawInput.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()} characters
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {activeProject && (
                            <button
                              type="button"
                              onClick={() => setActivePage('review')}
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-4 py-2 text-sm font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                            >
                              <span>Open Active Review</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => runAnalysis(rawInput, 'manual')}
                            disabled={isOverLimit}
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#4F46E5] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
                          >
                            <span>Analyze Request</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>

                  {projects.length === 0 && (
                    <EmptyState
                      sampleText={SAMPLE_REQUEST}
                      onLoadSample={handleLoadSample}
                    />
                  )}
                </>
              )}

              {/* METHOD B: IMPORT FROM GMAIL */}
              {inputMethod === 'gmail' && (
                <section
                  aria-labelledby="gmail-import-heading"
                  className="rounded-xl border border-[#E7EAF0] bg-white p-6 shadow-xs space-y-5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F5F7FB] text-[#14213D] border border-[#E7EAF0]">
                        <Mail className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3
                            id="gmail-import-heading"
                            className="text-base font-semibold text-[#101828]"
                          >
                            Import client request from Gmail
                          </h3>
                          {gmailConfig.status === 'connected' ? (
                            <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                              Connected · {gmailConfig.connectedEmail ?? 'Authorized'}
                            </span>
                          ) : gmailConfig.status === 'error' ? (
                            <span className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                              Reconnect required
                            </span>
                          ) : (
                            <span className="rounded-md border border-[#E7EAF0] bg-[#F5F7FB] px-2.5 py-0.5 text-xs font-semibold text-[#475467]">
                              Disconnected
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm text-[#667085]">
                          {gmailSearchAllMail ? (
                            <>
                              Searching <strong className="text-[#101828]">All Mail</strong> (up to 20 recent messages per page).
                            </>
                          ) : (
                            <>
                              Selected label:{' '}
                              <code className="font-mono text-xs text-[#101828]">
                                {gmailConfig.selectedLabel}
                              </code>
                              {gmailEffectiveLabel &&
                              gmailEffectiveLabel !== gmailConfig.selectedLabel ? (
                                <span>
                                  {' '}
                                  · Showing <strong className="text-[#101828]">{gmailEffectiveLabel}</strong>
                                </span>
                              ) : null}
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    {gmailConfig.status === 'connected' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-[#E7EAF0] bg-[#F5F7FB] px-3 py-1.5 text-xs font-medium text-[#344054]">
                          <input
                            type="checkbox"
                            checked={gmailSearchAllMail}
                            onChange={(e) => {
                              const nextVal = e.target.checked;
                              gmailMessagesLoadedKeyRef.current = null;
                              setGmailSearchAllMail(nextVal);
                              void fetchGmailMessagesForActiveUser({
                                searchAllMailOverride: nextVal,
                              });
                            }}
                            disabled={gmailMessagesLoading}
                            className="h-3.5 w-3.5 rounded border-[#D0D5DD] text-[#4F46E5] focus:ring-[#4F46E5]"
                          />
                          <span>Search All Mail</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => void fetchGmailMessagesForActiveUser()}
                          disabled={gmailMessagesLoading}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${gmailMessagesLoading ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{gmailMessagesLoading ? 'Loading...' : 'Refresh emails'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {gmailConfig.status !== 'connected' ? (
                    <div className="rounded-xl border border-[#E7EAF0] bg-[#F5F7FB] p-5 space-y-4">
                      <div className="flex items-start gap-3">
                        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#4F46E5]" aria-hidden="true" />
                        <div className="space-y-1">
                          <div className="text-sm font-semibold text-[#101828]">
                            {gmailConfig.status === 'error'
                              ? 'Gmail reconnection required before importing'
                              : 'Gmail OAuth authorization required before importing'}
                          </div>
                          <p className="text-xs leading-relaxed text-[#475467]">
                            {gmailConfig.status === 'error' && gmailConfig.errorMessage
                              ? gmailConfig.errorMessage
                              : 'ScopeWise never asks for your Gmail password and never displays unverified email imports. Authorize read-only Gmail access via Google OAuth 2.0 on the Integrations page.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setActivePage('integrations')}
                          className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                        >
                          <Plug className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {gmailConfig.status === 'error'
                              ? 'Reconnect Gmail on Integrations'
                              : 'Open Gmail Integration'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setInputMethod('manual')}
                          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#E7EAF0] bg-white px-4 py-2 text-xs font-semibold text-[#101828] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
                        >
                          <span>Use Manual Request instead</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = gmailSearchInput.trim();
                          gmailMessagesLoadedKeyRef.current = null;
                          setGmailAppliedSearchQuery(trimmed);
                          void fetchGmailMessagesForActiveUser({
                            queryOverride: trimmed,
                          });
                        }}
                        className="flex flex-col gap-2 sm:flex-row sm:items-center"
                      >
                        <div className="relative flex-1">
                          <Search
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]"
                            aria-hidden="true"
                          />
                          <input
                            type="search"
                            value={gmailSearchInput}
                            onChange={(e) => setGmailSearchInput(e.target.value)}
                            maxLength={200}
                            placeholder="Search Gmail subject, sender, or keywords..."
                            aria-label="Search Gmail messages"
                            disabled={gmailMessagesLoading}
                            className="min-h-10 w-full rounded-lg border border-[#E7EAF0] bg-[#F5F7FB]/60 pl-9 pr-3 py-1.5 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#4F46E5] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:opacity-60"
                          />
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="submit"
                            disabled={gmailMessagesLoading}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <Search className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Search</span>
                          </button>
                          {(gmailSearchInput || gmailAppliedSearchQuery) && (
                            <button
                              type="button"
                              disabled={gmailMessagesLoading}
                              onClick={() => {
                                setGmailSearchInput('');
                                setGmailAppliedSearchQuery('');
                                gmailMessagesLoadedKeyRef.current = null;
                                void fetchGmailMessagesForActiveUser({
                                  queryOverride: '',
                                });
                              }}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-2 text-xs font-semibold text-[#344054] hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Clear</span>
                            </button>
                          )}
                        </div>
                      </form>

                      {gmailMessagesNotice && (
                        <div
                          role="status"
                          className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-950"
                        >
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                          <span>{gmailMessagesNotice}</span>
                        </div>
                      )}

                      {(gmailMessagesError || gmailImportError) && (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
                        >
                          <div className="flex items-start gap-2">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                            <span>{gmailImportError ?? gmailMessagesError}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void fetchGmailMessagesForActiveUser()}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Retry</span>
                          </button>
                        </div>
                      )}

                      {gmailMessagesLoading && availableEmails.length === 0 ? (
                        <div
                          role="status"
                          className="flex items-center justify-center gap-2.5 rounded-xl border border-[#E7EAF0] bg-[#F5F7FB] p-8 text-sm text-[#475467]"
                        >
                          <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" aria-hidden="true" />
                          <span>Fetching emails from Gmail...</span>
                        </div>
                      ) : availableEmails.length === 0 ? (
                        <div className="rounded-xl border border-[#E7EAF0] bg-[#F5F7FB] p-6 text-center text-sm text-[#667085] space-y-2">
                          <p>
                            {gmailAppliedSearchQuery ? (
                              <>
                                No emails matching{' '}
                                <strong className="text-[#101828]">
                                  &ldquo;{gmailAppliedSearchQuery}&rdquo;
                                </strong>{' '}
                                found for{' '}
                                <strong className="text-[#101828]">
                                  {gmailSearchAllMail
                                    ? 'All Mail'
                                    : gmailEffectiveLabel || gmailConfig.selectedLabel}
                                </strong>
                                .
                              </>
                            ) : (
                              <>
                                No emails found for{' '}
                                <strong className="text-[#101828]">
                                  {gmailSearchAllMail
                                    ? 'All Mail'
                                    : gmailEffectiveLabel || gmailConfig.selectedLabel}
                                </strong>
                                .
                              </>
                            )}
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {gmailAppliedSearchQuery && (
                              <button
                                type="button"
                                onClick={() => {
                                  setGmailSearchInput('');
                                  setGmailAppliedSearchQuery('');
                                  gmailMessagesLoadedKeyRef.current = null;
                                  void fetchGmailMessagesForActiveUser({
                                    queryOverride: '',
                                  });
                                }}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-semibold text-[#101828] hover:bg-slate-50"
                              >
                                <span>Clear search</span>
                              </button>
                            )}
                            {!gmailSearchAllMail && (
                              <button
                                type="button"
                                onClick={() => {
                                  gmailMessagesLoadedKeyRef.current = null;
                                  setGmailSearchAllMail(true);
                                  void fetchGmailMessagesForActiveUser({
                                    searchAllMailOverride: true,
                                  });
                                }}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3 py-1.5 text-xs font-semibold text-[#101828] hover:bg-slate-50"
                              >
                                <span>Search All Mail instead</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="divide-y divide-[#E7EAF0] rounded-xl border border-[#E7EAF0]">
                            {availableEmails.map((email) => {
                              const existingProject = findDuplicateImportedGmailProject(
                                projects,
                                email.id
                              );
                              const isImportingThis = importingMessageId === email.id;
                              const formattedDate = (() => {
                                const parsed = new Date(email.receivedAt);
                                return Number.isNaN(parsed.getTime())
                                  ? email.receivedAt
                                  : parsed.toLocaleDateString(undefined, {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric',
                                    });
                              })();

                              return (
                                <div
                                  key={email.id}
                                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-[#101828]">
                                        {email.subject}
                                      </span>
                                      {existingProject && (
                                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                                          Imported
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-[#667085]">
                                      From {email.sender} · {formattedDate} · Label: {email.label}
                                    </div>
                                    {(email.snippet || email.body) && (
                                      <p className="line-clamp-2 text-xs leading-relaxed text-[#475467]">
                                        {email.snippet || email.body}
                                      </p>
                                    )}
                                  </div>

                                  <div className="shrink-0">
                                    {existingProject ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleOpenProject(existingProject.id, 'review')
                                        }
                                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#101828] hover:bg-[#F5F7FB]"
                                      >
                                        <span>Open Project</span>
                                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => void handleImportGmailMessage(email)}
                                        disabled={Boolean(importingMessageId)}
                                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60"
                                      >
                                        {isImportingThis && (
                                          <Loader2
                                            className="h-3.5 w-3.5 animate-spin"
                                            aria-hidden="true"
                                          />
                                        )}
                                        <span>
                                          {isImportingThis
                                            ? 'Importing...'
                                            : 'Import & Analyze'}
                                        </span>
                                        {!isImportingThis && (
                                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {gmailNextPageToken && (
                            <div className="flex justify-center">
                              <button
                                type="button"
                                onClick={() =>
                                  void fetchGmailMessagesForActiveUser({
                                    pageToken: gmailNextPageToken,
                                    append: true,
                                  })
                                }
                                disabled={gmailMessagesLoading}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-4 py-1.5 text-xs font-semibold text-[#101828] hover:bg-[#F5F7FB] disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {gmailMessagesLoading ? 'Loading more...' : 'Load older messages'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}
            </div>
          )}

          {/* ALL PROJECTS & ARCHIVED */}
          {(activePage === 'projects' || activePage === 'archived') && (
            <AllProjectsView
              projects={projects}
              activeProjectId={activeProjectId}
              viewMode={activePage === 'archived' ? 'archived' : 'projects'}
              onChangeViewMode={(mode) => setActivePage(mode)}
              sampleText={SAMPLE_REQUEST}
              onOpenProject={handleOpenProject}
              onRenameProject={handleRenameProject}
              onDuplicateProject={handleDuplicateProject}
              onArchiveProject={handleArchiveProject}
              onRestoreProject={handleRestoreProject}
              onDeleteProject={handleDeleteProject}
              onNewRequest={handleStartNewRequest}
              onLoadSample={handleLoadSample}
            />
          )}

          {/* PROJECT REVIEW */}
          {activePage === 'review' && (
            activeProject === null ? (
              <EmptyState
                sampleText={SAMPLE_REQUEST}
                onLoadSample={handleLoadSample}
                showGoToRequest
                onGoToRequest={() => setActivePage('new-request')}
              />
            ) : (
              <div className="space-y-6">
                <SectionHeader
                  headingId="review-heading"
                  title="Review extracted requirements against the source text"
                  description="Verify quotes, accept confirmed scope, edit unclear details, or remove irrelevant matches before generating your brief."
                  actions={
                    <>
                      {counts.confirmedTotal > 0 && (
                        <button
                          type="button"
                          onClick={handleAcceptAllConfirmed}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#E7EAF0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
                        >
                          <CheckCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                          <span>Accept all confirmed</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setDocumentTab('brief');
                          setActivePage('documents');
                        }}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] whitespace-nowrap shrink-0"
                      >
                        <span>Open Documents</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </>
                  }
                />

                {activeProject.source === 'gmail' &&
                  activeProject.sourceMeta?.bodyTruncated && (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs leading-relaxed text-amber-950"
                    >
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                        aria-hidden="true"
                      />
                      <div>
                        <strong className="font-semibold">
                          Imported email truncated at 30,000 characters:
                        </strong>{' '}
                        This Gmail message exceeded ScopeWise&apos;s 30,000-character limit, so only the first 30,000 characters were imported and analyzed. Check the original email in Gmail if any later sections need manual review.
                      </div>
                    </div>
                  )}

                {/* Summary Stat Filter Cards */}
                <div
                  role="group"
                  aria-label="Filter requirements by label"
                  className={`grid gap-3 sm:grid-cols-2 ${
                    counts.removed > 0 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
                  }`}
                >
                  <SummaryStatCard
                    label="All active"
                    count={counts.all}
                    icon={<Layers className="h-4 w-4" aria-hidden="true" />}
                    tone="neutral"
                    active={activeFilter === 'all'}
                    onClick={() => setActiveFilter('all')}
                  />
                  <SummaryStatCard
                    label="Confirmed"
                    count={counts.confirmedTotal}
                    icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                    tone="emerald"
                    active={activeFilter === 'confirmed'}
                    onClick={() => toggleFilter('confirmed')}
                  />
                  <SummaryStatCard
                    label="Unclear"
                    count={counts.unclear}
                    icon={<HelpCircle className="h-4 w-4" aria-hidden="true" />}
                    tone="amber"
                    active={activeFilter === 'unclear'}
                    onClick={() => toggleFilter('unclear')}
                  />
                  <SummaryStatCard
                    label="Missing"
                    count={counts.missing}
                    icon={<AlertCircle className="h-4 w-4" aria-hidden="true" />}
                    tone="red"
                    active={activeFilter === 'missing'}
                    onClick={() => toggleFilter('missing')}
                  />
                  {counts.removed > 0 && (
                    <SummaryStatCard
                      label="Removed"
                      count={counts.removed}
                      icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                      tone="slate"
                      active={activeFilter === 'removed'}
                      onClick={() => toggleFilter('removed')}
                    />
                  )}
                </div>

                {/* Filter Tabs Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7EAF0] bg-white px-4 py-2.5 shadow-xs">
                  <div
                    role="tablist"
                    aria-label="Requirement filter tabs"
                    className="flex flex-wrap items-center gap-1"
                  >
                    {(
                      [
                        ['all', `All (${counts.all})`],
                        ['confirmed', `Confirmed (${counts.confirmedTotal})`],
                        ['unclear', `Unclear (${counts.unclear})`],
                        ['missing', `Missing (${counts.missing})`],
                        ['removed', `Removed (${counts.removed})`],
                      ] as [FilterTab, string][]
                    ).map(([tab, label]) => (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={activeFilter === tab}
                        onClick={() => setActiveFilter(tab)}
                        className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 tabular-nums whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                          activeFilter === tab
                            ? 'bg-[#4F46E5] text-white shadow-xs'
                            : 'text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <span className="text-xs text-[#667085] tabular-nums">
                    <strong className="font-semibold text-[#101828]">{counts.accepted}</strong> of{' '}
                    {counts.all} accepted
                  </span>
                </div>

                {/* Side-by-side comparison: Original Request left, Cards right */}
                <div className="grid items-start gap-6 lg:grid-cols-12">
                  <div className="lg:col-span-5 lg:sticky lg:top-24">
                    <OriginalTextView
                      text={activeProject.analysedText}
                      items={reviewItems}
                      selectedItemId={selectedItemId}
                      onSelectItem={(id) => setSelectedItemId(id)}
                      isTruncated={Boolean(activeProject.sourceMeta?.bodyTruncated)}
                    />
                  </div>

                  <div className="space-y-3 lg:col-span-7">
                    {filteredItems.length === 0 ? (
                      <div className="rounded-xl border border-[#E7EAF0] bg-white px-5 py-10 text-center text-sm text-[#667085] shadow-xs">
                        {activeFilter === 'removed'
                          ? 'No removed items.'
                          : 'No requirement items match this filter.'}
                      </div>
                    ) : (
                      filteredItems.map((item) => {
                        const parent = getActiveParent(item, activeItemMap);
                        const subsumer = getActiveSubsumer(item, activeItemMap);
                        const subsumedItems = getActiveSubsumedItems(item, activeItemMap);
                        const conflicts = getActiveConflicts(item, activeItemMap);
                        return (
                          <ReviewItemCard
                            key={item.id}
                            item={item}
                            isSelected={selectedItemId === item.id}
                            onSelect={() => setSelectedItemId(item.id)}
                            onToggleAccept={() => handleToggleAccept(item.id)}
                            onSaveEdit={(updates) => handleSaveEdit(item.id, updates)}
                            onRemove={() => handleRemoveItem(item.id)}
                            onRestore={() => handleRestoreItem(item.id)}
                            vagueResolution={activeProject.vagueResolutions?.[item.id]}
                            onSelectVagueOption={(term, optionId) =>
                              handleSelectVagueOption(item, term, optionId)
                            }
                            onSaveCustomVagueInterpretation={(term, customText) =>
                              handleSaveCustomVagueInterpretation(item, term, customText)
                            }
                            onClearVagueInterpretation={() =>
                              handleClearVagueInterpretation(item.id)
                            }
                            parentTitle={parent?.title}
                            subsumedByTitle={subsumer?.title}
                            subsumesTitles={subsumedItems.map((g) => g.title)}
                            conflictTitles={conflicts.map((c) => c.title)}
                          />
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Client Reply Re-analysis & Version History */}
                <div className="space-y-6 pt-2">
                  <ClientReplyPanel
                    activeProject={activeProject}
                    onAnalyzeReply={handleAnalyzeClientReply}
                    onToggleChangeApproval={handleToggleProposalChangeApproval}
                    onResolveConflict={handleResolveProposalConflict}
                    onApplyApprovedChanges={handleApplyApprovedChanges}
                    onDismissProposal={handleDismissProposal}
                  />
                  <VersionHistoryPanel project={activeProject} />
                </div>
              </div>
            )
          )}

          {/* DOCUMENTS (PROJECT BRIEF + CLIENT QUESTIONS) */}
          {activePage === 'documents' && (
            activeProject === null ? (
              <EmptyState
                sampleText={SAMPLE_REQUEST}
                onLoadSample={handleLoadSample}
                showGoToRequest
                onGoToRequest={() => setActivePage('new-request')}
              />
            ) : (
              <div className="space-y-6">
                <div
                  role="tablist"
                  aria-label="Project documents"
                  className="inline-flex flex-wrap gap-1.5 rounded-xl border border-[#E7EAF0] bg-white p-1.5 shadow-xs"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={documentTab === 'brief'}
                    onClick={() => setDocumentTab('brief')}
                    className={`min-h-9 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                      documentTab === 'brief'
                        ? 'bg-[#4F46E5] text-white shadow-xs'
                        : 'text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]'
                    }`}
                  >
                    Project Brief &amp; Checklist ({deliverables.length + exclusions.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={documentTab === 'questions'}
                    onClick={() => setDocumentTab('questions')}
                    className={`min-h-9 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                      documentTab === 'questions'
                        ? 'bg-[#4F46E5] text-white shadow-xs'
                        : 'text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]'
                    }`}
                  >
                    Client Questions ({clientQuestions.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={documentTab === 'versions'}
                    onClick={() => setDocumentTab('versions')}
                    className={`min-h-9 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                      documentTab === 'versions'
                        ? 'bg-[#4F46E5] text-white shadow-xs'
                        : 'text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]'
                    }`}
                  >
                    Client Reply &amp; Versions (v{activeVersions.length})
                  </button>
                </div>

                {documentTab === 'versions' ? (
                  <div className="space-y-6">
                    <ClientReplyPanel
                      activeProject={activeProject}
                      onAnalyzeReply={handleAnalyzeClientReply}
                      onToggleChangeApproval={handleToggleProposalChangeApproval}
                      onResolveConflict={handleResolveProposalConflict}
                      onApplyApprovedChanges={handleApplyApprovedChanges}
                      onDismissProposal={handleDismissProposal}
                    />
                    <VersionHistoryPanel project={activeProject} />
                  </div>
                ) : (
                  <BriefOutputPanel
                    mode={documentTab}
                    items={reviewItems}
                    briefText={effectiveBriefText}
                    isBriefManuallyEdited={activeProject.manualBriefText !== null}
                    onChangeBriefText={(next) =>
                      updateActiveProject((p) => ({ ...p, manualBriefText: next }))
                    }
                    onResetBriefText={() =>
                      updateActiveProject((p) => ({ ...p, manualBriefText: null }))
                    }
                    deliverables={deliverables}
                    exclusions={exclusions}
                    onToggleChecklistItem={(id) =>
                      updateActiveProject((p) => ({
                        ...p,
                        checkedDeliverables: {
                          ...p.checkedDeliverables,
                          [id]: !p.checkedDeliverables[id],
                        },
                      }))
                    }
                    questions={clientQuestions}
                    onUpdateQuestion={(itemId, nextQ) =>
                      updateActiveProject((p) => ({
                        ...p,
                        customQuestions: { ...p.customQuestions, [itemId]: nextQ },
                      }))
                    }
                    onCopyAll={handleCopyAll}
                    onCopyQuestionsOnly={handleCopyQuestionsOnly}
                    onDownloadPdf={() => void handleDownloadPdf()}
                    pdfDownloadStatus={pdfDownloadStatus}
                    onGoToQuestions={() => setDocumentTab('questions')}
                    copyState={copyState}
                  />
                )}
              </div>
            )
          )}

          {/* INTEGRATIONS MARKETPLACE */}
          {activePage === 'integrations' && (
            <IntegrationsView
              gmailConfig={gmailConfig}
              isLoadingStatus={gmailStatusLoading}
              isDisconnecting={gmailDisconnecting}
              isRefreshingLabels={gmailLabelsLoading}
              isSavingLabel={gmailLabelSaving}
              labelExists={gmailLabelExists}
              labelError={gmailLabelError}
              oauthNotice={oauthNotice}
              oauthSuccessNotice={oauthSuccessNotice}
              onDismissNotices={() => {
                setOauthNotice(null);
                setOauthSuccessNotice(null);
              }}
              onConnectGmail={() => void handleConnectGmail()}
              onDisconnectGmail={() => void handleDisconnectGmail()}
              onUpdateGmailLabel={(label) => void handleUpdateGmailLabel(label)}
              onRefreshGmailLabels={() => void handleRefreshGmailLabels()}
              onGoToImportFromGmail={() => {
                setInputMethod('gmail');
                setActivePage('new-request');
              }}
            />
          )}

          {/* FREELANCER PROFILE */}
          {activePage === 'profile' && (
            <ProfileView
              profile={
                authUser ?? {
                  id: session.user.id,
                  email: session.user.email ?? '',
                  fullName:
                    typeof session.user.user_metadata?.full_name === 'string' &&
                    session.user.user_metadata.full_name.trim()
                      ? session.user.user_metadata.full_name.trim()
                      : null,
                  createdAt: null,
                  updatedAt: null,
                }
              }
              isHydratingProfile={projectsLoading && !authUser}
              onSaveProfile={handleUpdateProfile}
            />
          )}

          {/* SETTINGS */}
          {activePage === 'settings' && (
            <SettingsView
              gmailConfig={gmailConfig}
              projectCount={projects.length}
              isLoadingGmailStatus={gmailStatusLoading}
              isSavingGmailLabel={gmailLabelSaving}
              gmailLabelExists={gmailLabelExists}
              gmailLabelError={gmailLabelError}
              user={
                authUser ?? {
                  id: session.user.id,
                  email: session.user.email ?? '',
                  fullName: null,
                  createdAt: session.user.created_at ?? null,
                  pendingEmail: session.user.new_email ?? null,
                  emailConfirmedAt: session.user.email_confirmed_at ?? null,
                  lastSignInAt: session.user.last_sign_in_at ?? null,
                }
              }
              saveStatus={saveStatus}
              sessionExpiresAt={session.expires_at ?? null}
              onOpenProfile={() => setActivePage('profile')}
              onSignOut={handleSignOut}
              onChangeEmail={handleChangeEmail}
              onChangePassword={handleChangePassword}
              onRequestAccountDeletion={handleRequestAccountDeletion}
              onUpdateGmailLabel={(label) => void handleUpdateGmailLabel(label)}
              onClearAllProjects={handleClearAllProjects}
              onGoToIntegrations={() => setActivePage('integrations')}
            />
          )}
        </main>
      </div>

      {pdfDownloadMessage &&
        (pdfDownloadStatus === 'downloaded' || pdfDownloadStatus === 'error') && (
          <div
            role={pdfDownloadStatus === 'error' ? 'alert' : 'status'}
            className={`fixed right-4 bottom-4 z-50 flex max-w-md items-start gap-2.5 rounded-xl border px-4 py-3 text-xs shadow-lg ${
              pdfDownloadStatus === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-emerald-200 bg-white text-[#101828]'
            }`}
          >
            {pdfDownloadStatus === 'error' ? (
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
            )}
            <span className="flex-1 leading-relaxed font-medium">
              {pdfDownloadMessage}
            </span>
            <button
              type="button"
              onClick={() => {
                if (pdfNoticeTimerRef.current !== null) {
                  window.clearTimeout(pdfNoticeTimerRef.current);
                  pdfNoticeTimerRef.current = null;
                }
                setPdfDownloadStatus('idle');
                setPdfDownloadMessage(null);
              }}
              aria-label="Dismiss PDF notification"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#667085] hover:bg-black/5 hover:text-[#101828]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
    </div>
  );
}
