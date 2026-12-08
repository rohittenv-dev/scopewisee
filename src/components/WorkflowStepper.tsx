import type { NavItemConfig, WorkspacePage } from './AppSidebar';

interface WorkflowStepperProps {
  items: NavItemConfig[];
  activePage: WorkspacePage;
  onSelectPage: (page: WorkspacePage) => void;
}

export function WorkflowStepper({
  items,
  activePage,
  onSelectPage,
}: WorkflowStepperProps) {
  return (
    <nav
      aria-label="Quick workspace navigation"
      className="border-b border-[#E7EAF0] bg-white px-4 py-2 lg:hidden"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {items.map((item) => {
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectPage(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
                isActive
                  ? 'border-[#4F46E5] bg-[#4F46E5]/10 text-[#4F46E5] font-semibold'
                  : 'border-[#E7EAF0] bg-[#F5F7FB] text-[#667085] hover:text-[#101828]'
              }`}
            >
              <span>{item.shortLabel}</span>
              {item.badge !== undefined && (
                <span className="font-mono text-[11px] tabular-nums opacity-80">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
