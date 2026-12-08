import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AlertCircle, Check, Loader2, Pencil, X } from 'lucide-react';
import { MAX_PROJECT_TITLE_LENGTH, validateProjectTitle } from '../lib/projects';

export interface RenameResult {
  ok: boolean;
  error?: string;
}

interface InlineProjectTitleProps {
  title: string;
  onSave?: (nextTitle: string) => Promise<RenameResult>;
  variant?: 'topbar' | 'card';
  suffix?: string;
}

export function InlineProjectTitle({
  title,
  onSave,
  variant = 'card',
  suffix,
}: InlineProjectTitleProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const successTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraft(title);
    }
  }, [title, isEditing]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  useEffect(() => {
    return () => {
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
    };
  }, []);

  const openEditor = () => {
    if (!onSave || isSaving) return;
    if (successTimerRef.current !== null) {
      window.clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
    setShowSuccess(false);
    setError(null);
    setDraft(title);
    setIsEditing(true);
  };

  const handleCancel = () => {
    if (isSaving) return;
    setDraft(title);
    setError(null);
    setIsEditing(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      handleCancel();
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onSave || isSaving) return;

    const validation = validateProjectTitle(draft);
    if (!validation.ok) {
      setError(validation.error);
      inputRef.current?.focus();
      return;
    }

    if (validation.title === title) {
      setError(null);
      setIsEditing(false);
      return;
    }

    setError(null);
    setIsSaving(true);

    try {
      const result = await onSave(validation.title);
      if (!result.ok) {
        setError(result.error ?? 'Unable to save project name.');
        inputRef.current?.focus();
        return;
      }

      setIsEditing(false);
      setShowSuccess(true);
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
      successTimerRef.current = window.setTimeout(() => {
        setShowSuccess(false);
        successTimerRef.current = null;
      }, 2800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save project name.');
      inputRef.current?.focus();
    } finally {
      setIsSaving(false);
    }
  };

  if (isEditing) {
    const isTopbar = variant === 'topbar';
    return (
      <div className={isTopbar ? 'mt-0.5 space-y-1' : 'w-full max-w-lg space-y-1.5'}>
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-1.5">
          <label className="sr-only" htmlFor={`rename-input-${variant}`}>
            Project name
          </label>
          <input
            id={`rename-input-${variant}`}
            ref={inputRef}
            type="text"
            value={draft}
            maxLength={MAX_PROJECT_TITLE_LENGTH}
            disabled={isSaving}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Enter project name..."
            aria-invalid={error ? 'true' : undefined}
            className={`min-w-[180px] flex-1 rounded-lg border bg-white text-[#101828] shadow-xs transition-colors focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 disabled:bg-[#F5F7FB] ${
              error
                ? 'border-red-300 focus:border-red-500'
                : 'border-[#D0D5DD] focus:border-[#4F46E5]'
            } ${
              isTopbar
                ? 'h-8 px-2.5 text-xs font-medium'
                : 'h-9 px-3 text-sm font-semibold'
            }`}
          />
          <button
            type="submit"
            disabled={isSaving}
            className={`inline-flex items-center gap-1 rounded-lg bg-[#4F46E5] font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
              isTopbar ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
            }`}
          >
            {isSaving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Saving</span>
              </>
            ) : (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleCancel}
            className={`inline-flex items-center gap-1 rounded-lg border border-[#E7EAF0] bg-white font-semibold text-[#475467] transition-colors hover:bg-[#F5F7FB] hover:text-[#101828] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${
              isTopbar ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
            }`}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancel</span>
          </button>
        </form>

        {error && (
          <p
            role="alert"
            className="inline-flex items-center gap-1 text-xs font-medium text-red-600"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
      </div>
    );
  }

  if (variant === 'topbar') {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-[#667085]">
        <span className="truncate font-medium text-[#344054]">{title}</span>
        {onSave && (
          <button
            type="button"
            onClick={openEditor}
            aria-label={`Rename project ${title}`}
            title="Rename project"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#667085] transition-colors hover:bg-[#F5F7FB] hover:text-[#4F46E5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
        {showSuccess && (
          <span
            role="status"
            className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 border border-emerald-200"
          >
            <Check className="h-3 w-3" aria-hidden="true" />
            <span>Renamed</span>
          </span>
        )}
        {suffix && <span className="truncate text-[#667085]">· {suffix}</span>}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <h3 className="truncate text-base font-semibold text-[#101828]">{title}</h3>
      {onSave && (
        <button
          type="button"
          onClick={openEditor}
          aria-label={`Rename project ${title}`}
          title="Rename project"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#667085] transition-colors hover:bg-[#F5F7FB] hover:text-[#4F46E5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      {showSuccess && (
        <span
          role="status"
          className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
        >
          <Check className="h-3 w-3" aria-hidden="true" />
          <span>Renamed</span>
        </span>
      )}
    </div>
  );
}
