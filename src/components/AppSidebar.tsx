import { useEffect } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FilePlus2,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  Lock,
  LogOut,
  Plug,
  Plus,
  Settings,
  User,
  X,
} from 'lucide-react';
import type { AuthUserProfile } from '../lib/auth';

export type WorkspacePage =
  | 'overview'
  | 'new-request'
  | 'projects'
  | 'archived'
  | 'review'
  | 'documents'
  | 'integrations'
  | 'profile'
  | 'settings';

export interface NavItemConfig {
  id: WorkspacePage;
  label: string;
  shortLabel: string;
  group: 'workspace' | 'project' | 'config';
  badge?: string | number;
}

interface AppSidebarProps {
  items: NavItemConfig[];
  activePage: WorkspacePage;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectPage: (page: WorkspacePage) => void;
  onNewRequest: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  user?: AuthUserProfile | null;
  onSignOut?: () => void;
}

function NavIcon({ id }: { id: WorkspacePage }) {
  switch (id) {
    case 'overview':
      return <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'new-request':
      return <FilePlus2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'projects':
      return <FolderKanban className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'archived':
      return <Archive className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'review':
      return <ListChecks className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'documents':
      return <FileCheck2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'integrations':
      return <Plug className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'profile':
      return <User className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'settings':
      return <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

const GROUPS: { key: NavItemConfig['group']; label: string }[] = [
  { key: 'workspace', label: 'Workspace' },
  { key: 'project', label: 'Active Project' },
  { key: 'config', label: 'Connections & App' },
];

export function AppSidebar({
  items,
  activePage,
  collapsed,
  onToggleCollapse,
  onSelectPage,
  onNewRequest,
  mobileOpen,
  onCloseMobile,
  user,
  onSignOut,
}: AppSidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const renderBrand = (isCollapsed: boolean) => (
    <div className="flex items-start justify-between gap-2 border-b border-white/10 px-4 py-4">
      <div
        className={`flex items-center gap-3 min-w-0 ${
          isCollapsed ? 'justify-center w-full' : ''
        }`}
      >
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#4F46E5] text-white shadow-xs"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            className="h-5 w-5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 11l3 3L22 4" />
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
          </svg>
        </div>
        {!isCollapsed && (
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-white">ScopeWise</div>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
              Turn unclear requests into clear project briefs.
            </p>
          </div>
        )}
      </div>
    </div>
  );

  const renderNav = (isCollapsed: boolean, onAfterSelect?: () => void) => (
    <nav aria-label="Workspace navigation" className="flex-1 space-y-5 px-3 py-4">
      {GROUPS.map((group) => {
        const groupItems = items.filter((item) => item.group === group.key);
        return (
          <div key={group.key} className="space-y-1">
            {!isCollapsed && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                {group.label}
              </div>
            )}
            {groupItems.map((item) => {
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectPage(item.id);
                    onAfterSelect?.();
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  title={
                    isCollapsed
                      ? item.badge !== undefined
                        ? `${item.label} (${item.badge})`
                        : item.label
                      : undefined
                  }
                  className={`group flex w-full min-h-10 items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    isCollapsed ? 'justify-center' : 'justify-between gap-2'
                  } ${
                    isActive
                      ? 'bg-white/12 text-white shadow-xs ring-1 ring-white/15'
                      : 'text-slate-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors ${
                        isActive
                          ? 'bg-[#4F46E5] text-white'
                          : 'bg-white/10 text-slate-300 group-hover:text-white'
                      }`}
                    >
                      <NavIcon id={item.id} />
                    </span>
                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                  </span>

                  {!isCollapsed && item.badge !== undefined && (
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-[11px] tabular-nums ${
                        isActive
                          ? 'bg-white/15 text-white'
                          : 'bg-white/5 text-slate-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  const renderFooter = (isCollapsed: boolean, onAfterAction?: () => void) => (
    <div className="space-y-3 border-t border-white/10 p-3">
      <button
        type="button"
        onClick={() => {
          onNewRequest();
          onAfterAction?.();
        }}
        title={isCollapsed ? 'Start new request' : undefined}
        className="flex w-full min-h-10 items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
        {!isCollapsed && <span>New Request</span>}
      </button>

      {user && (
        <div
          className={`rounded-lg border border-white/10 bg-white/5 ${
            isCollapsed ? 'p-1.5 flex flex-col items-center gap-1.5' : 'px-3 py-2.5 space-y-2'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onSelectPage('profile');
              onAfterAction?.();
            }}
            title={
              isCollapsed
                ? `Freelancer Profile (${user.fullName || user.email})`
                : 'Open Freelancer Profile'
            }
            aria-label={`Open Freelancer Profile (${user.fullName || user.email})`}
            className={`flex w-full items-center gap-2.5 min-w-0 rounded-md text-left transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
              isCollapsed ? 'justify-center p-1' : 'p-1 -m-1'
            }`}
          >
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#4F46E5] text-xs font-semibold text-white"
              aria-hidden="true"
            >
              {(user.fullName || user.email || '?').charAt(0).toUpperCase()}
            </span>
            {!isCollapsed && (
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold text-white">
                  {user.fullName || user.email}
                </div>
                {user.fullName ? (
                  <div className="truncate text-[11px] text-slate-300">
                    {user.email}
                  </div>
                ) : (
                  <div className="truncate text-[11px] text-slate-300">
                    Edit profile
                  </div>
                )}
              </div>
            )}
          </button>

          {onSignOut && (
            <button
              type="button"
              onClick={() => {
                onSignOut();
                onAfterAction?.();
              }}
              title={isCollapsed ? `Log out (${user.email})` : undefined}
              aria-label={`Log out (${user.email})`}
              className={`flex items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                isCollapsed ? 'h-8 w-8' : 'min-h-8 w-full px-2.5 py-1'
              }`}
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {!isCollapsed && <span>Log out</span>}
            </button>
          )}
        </div>
      )}

      {!isCollapsed && (
        <div className="flex items-start gap-2 rounded-lg bg-white/5 px-3 py-2 text-[11px] leading-relaxed text-slate-300">
          {user ? (
            <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
          <span>Local rule analysis · Account projects synced with Supabase.</span>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Collapsible Sidebar */}
      <aside
        aria-label="Workspace sidebar"
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:flex-col bg-[#14213D] text-white transition-[width] duration-200 border-r border-slate-900/20 ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-64'
        }`}
      >
        <div className="relative flex flex-1 flex-col overflow-y-auto">
          {renderBrand(collapsed)}

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="mx-3 mt-3 flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <>
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Collapse sidebar</span>
              </>
            )}
          </button>

          {renderNav(collapsed)}
        </div>

        {renderFooter(collapsed)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative flex w-72 max-w-[85vw] flex-col justify-between bg-[#14213D] text-white shadow-xl">
            <div className="flex flex-1 flex-col overflow-y-auto">
              <div className="flex items-start justify-between border-b border-white/10 px-4 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#4F46E5] text-white"
                    aria-hidden="true"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      className="h-5 w-5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M9 11l3 3L22 4" />
                      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <div className="text-base font-bold tracking-tight text-white">ScopeWise</div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
                      Turn unclear requests into clear project briefs.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Close navigation menu"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {renderNav(false, onCloseMobile)}
            </div>

            {renderFooter(false, onCloseMobile)}
          </aside>
        </div>
      )}
    </>
  );
}
