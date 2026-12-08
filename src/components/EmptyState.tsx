import { ArrowLeft, FileText, Sparkles } from 'lucide-react';

interface EmptyStateProps {
  sampleText: string;
  onLoadSample: () => void;
  showGoToRequest?: boolean;
  onGoToRequest?: () => void;
}

export function EmptyState({
  sampleText,
  onLoadSample,
  showGoToRequest = false,
  onGoToRequest,
}: EmptyStateProps) {
  return (
    <div className="rounded-xl border border-[#E7EAF0] bg-white px-6 py-12 text-center shadow-xs">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#4F46E5]/10 text-[#4F46E5]">
        <FileText className="h-6 w-6" aria-hidden="true" />
      </div>
      <h2 className="mt-4 text-lg font-semibold text-[#101828]">
        No client request analysed yet
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#667085]">
        Paste a client email, message, or rough project note to extract confirmed requirements, unclear phrasing, and missing scope details — or load the sample request.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onLoadSample}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#4338CA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          <span>Load sample: &ldquo;{sampleText}&rdquo;</span>
        </button>

        {showGoToRequest && onGoToRequest && (
          <button
            type="button"
            onClick={onGoToRequest}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#E7EAF0] bg-white px-4 py-2.5 text-sm font-semibold text-[#101828] shadow-xs transition-colors duration-150 hover:bg-[#F5F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Go to New Request</span>
          </button>
        )}
      </div>
    </div>
  );
}
