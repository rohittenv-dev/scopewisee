import type { ReactNode } from 'react';

interface SectionHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  headingId?: string;
}

export function SectionHeader({
  title,
  description,
  actions,
  headingId,
}: SectionHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h2
          id={headingId}
          className="text-lg font-semibold tracking-tight text-[#101828] sm:text-xl"
        >
          {title}
        </h2>
        {description && (
          <p className="mt-1 text-sm text-[#667085] leading-relaxed">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  );
}
