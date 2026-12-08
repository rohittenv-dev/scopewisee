import type { ReactNode } from 'react';

type StatTone = 'neutral' | 'emerald' | 'amber' | 'red' | 'slate';

interface SummaryStatCardProps {
  label: string;
  count: number;
  icon: ReactNode;
  tone: StatTone;
  active: boolean;
  onClick: () => void;
}

const TONE_STYLES: Record<
  StatTone,
  {
    base: string;
    active: string;
    iconBox: string;
    countText: string;
  }
> = {
  neutral: {
    base: 'border-[#E7EAF0] bg-white text-[#101828] hover:border-slate-300',
    active: 'border-[#14213D] bg-[#14213D] text-white shadow-xs',
    iconBox: 'bg-[#F5F7FB] text-[#14213D]',
    countText: 'text-[#101828]',
  },
  emerald: {
    base: 'border-[#E7EAF0] bg-white text-[#101828] hover:border-emerald-300',
    active: 'border-emerald-600 bg-emerald-50/70 text-emerald-950 ring-2 ring-emerald-500/20',
    iconBox: 'bg-emerald-50 text-emerald-700',
    countText: 'text-emerald-700',
  },
  amber: {
    base: 'border-[#E7EAF0] bg-white text-[#101828] hover:border-amber-300',
    active: 'border-amber-500 bg-amber-50/70 text-amber-950 ring-2 ring-amber-500/20',
    iconBox: 'bg-amber-50 text-amber-700',
    countText: 'text-amber-700',
  },
  red: {
    base: 'border-[#E7EAF0] bg-white text-[#101828] hover:border-red-300',
    active: 'border-red-500 bg-red-50/70 text-red-950 ring-2 ring-red-500/20',
    iconBox: 'bg-red-50 text-red-700',
    countText: 'text-red-700',
  },
  slate: {
    base: 'border-[#E7EAF0] bg-white text-[#101828] hover:border-slate-300',
    active: 'border-slate-600 bg-slate-100 text-slate-900 ring-2 ring-slate-500/20',
    iconBox: 'bg-slate-100 text-slate-600',
    countText: 'text-slate-700',
  },
};

export function SummaryStatCard({
  label,
  count,
  icon,
  tone,
  active,
  onClick,
}: SummaryStatCardProps) {
  const styles = TONE_STYLES[tone];
  const isDarkActive = tone === 'neutral' && active;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex min-h-[72px] w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left shadow-xs transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
        active ? styles.active : styles.base
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
            isDarkActive ? 'bg-white/15 text-white' : styles.iconBox
          }`}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <div
            className={`truncate text-xs font-medium ${
              isDarkActive ? 'text-slate-200' : 'text-[#667085]'
            }`}
          >
            {label}
          </div>
          <div
            className={`font-mono text-xl font-bold leading-tight tabular-nums ${
              isDarkActive ? 'text-white' : styles.countText
            }`}
          >
            {count}
          </div>
        </div>
      </div>
    </button>
  );
}
