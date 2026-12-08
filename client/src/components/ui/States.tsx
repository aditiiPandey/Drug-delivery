import React from 'react';
import { AlertCircle, Inbox, X } from 'lucide-react';

export function LoadingState({ message = 'Loading clinical records...' }: { message?: string }) {
  return (
    <div className="rounded-[4px] border border-[#E6E2DB] bg-white p-8 text-center">
      <div className="mx-auto mb-2.5 h-5 w-5 animate-spin rounded-full border-2 border-[#E6E2DB] border-t-[#1F3A5F]" />
      <p className="text-sm text-[#6B7280]">{message}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-[4px] border border-[#E6E2DB] bg-white px-6 py-10 text-center">
      <Inbox className="mx-auto mb-2.5 h-7 w-7 text-[#9CA3AF]" strokeWidth={1.5} />
      <h3 className="text-sm font-medium text-[#1E2630]">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-xs text-[#6B7280]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-[4px] border border-[#E6BABA] bg-[#FBEEEE] px-4 py-3 text-sm text-[#7C2626]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B83A3A]" strokeWidth={1.5} />
          <span>{message}</span>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 rounded-[4px] border border-[#D4A4A4] bg-white px-2.5 py-1 text-xs font-medium text-[#7C2626] hover:bg-[#FAF8F5]"
          >
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E2630]/35 p-4">
      <div className={`max-h-[90vh] w-full ${maxWidth} overflow-y-auto rounded-[6px] border border-[#E6E2DB] bg-white`}>
        <div className="flex items-start justify-between border-b border-[#E6E2DB] px-5 py-3.5">
          <div>
            <h3 className="font-serif-heading text-lg font-semibold text-[#1F3A5F]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-[#6B7280]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[4px] p-1 text-[#6B7280] hover:bg-[#FAF8F5] hover:text-[#1E2630]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
