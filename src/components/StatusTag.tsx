import { AlertCircle, Ban, CheckCircle2, HelpCircle } from 'lucide-react';
import type { Category, Label } from '../engine/types';

interface StatusTagProps {
  label: Label;
  category: Category;
}

export function StatusTag({ label, category }: StatusTagProps) {
  if (category === 'Exclusion' && label === 'Confirmed') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0">
        <Ban className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
        <span>Confirmed · Exclusion</span>
      </span>
    );
  }

  if (label === 'Confirmed') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
        <span>Confirmed</span>
      </span>
    );
  }

  if (label === 'Unclear') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 whitespace-nowrap shrink-0">
        <HelpCircle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
        <span>Unclear</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 whitespace-nowrap shrink-0">
      <AlertCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
      <span>Missing</span>
    </span>
  );
}
