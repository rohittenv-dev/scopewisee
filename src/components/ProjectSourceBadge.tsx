import { FileEdit, Mail } from 'lucide-react';
import { formatProjectSourceLabel, type RequestSource } from '../lib/projects';

interface ProjectSourceBadgeProps {
  source: RequestSource;
}

export function ProjectSourceBadge({ source }: ProjectSourceBadgeProps) {
  if (source === 'gmail') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#4F46E5]/25 bg-[#4F46E5]/10 px-2.5 py-0.5 text-xs font-medium text-[#4F46E5] whitespace-nowrap shrink-0">
        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{formatProjectSourceLabel(source)}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E7EAF0] bg-[#F5F7FB] px-2.5 py-0.5 text-xs font-medium text-[#475467] whitespace-nowrap shrink-0">
      <FileEdit className="h-3.5 w-3.5 text-[#667085]" aria-hidden="true" />
      <span>{formatProjectSourceLabel(source)}</span>
    </span>
  );
}
