import type { ResultStatus } from '../../types';

const RESULT_META: Record<
  ResultStatus,
  { label: string; dot: string; text: string; bg: string; border: string }
> = {
  normal: {
    label: 'Normal',
    dot: 'bg-[#2F7D5B]',
    text: 'text-[#246347]',
    bg: 'bg-[#F0F7F4]',
    border: 'border-[#C6DFD3]',
  },
  below_range: {
    label: 'Below range',
    dot: 'bg-[#C98A1B]',
    text: 'text-[#8F5E0C]',
    bg: 'bg-[#FDF6E9]',
    border: 'border-[#ECD4A6]',
  },
  above_range: {
    label: 'Above range',
    dot: 'bg-[#C98A1B]',
    text: 'text-[#8F5E0C]',
    bg: 'bg-[#FDF6E9]',
    border: 'border-[#ECD4A6]',
  },
  critical_low: {
    label: 'Critical low',
    dot: 'bg-[#B83A3A]',
    text: 'text-[#922B2B]',
    bg: 'bg-[#FBEEEE]',
    border: 'border-[#E6BABA]',
  },
  critical_high: {
    label: 'Critical high',
    dot: 'bg-[#B83A3A]',
    text: 'text-[#922B2B]',
    bg: 'bg-[#FBEEEE]',
    border: 'border-[#E6BABA]',
  },
  unverified: {
    label: 'Unverified',
    dot: 'bg-[#C98A1B]',
    text: 'text-[#8F5E0C]',
    bg: 'bg-[#FAF6EE]',
    border: 'border-[#E6D6B8]',
  },
  no_applicable_range: {
    label: 'No applicable range',
    dot: 'bg-[#6B7280]',
    text: 'text-[#4B5563]',
    bg: 'bg-[#F4F3F0]',
    border: 'border-[#E0DDD6]',
  },
};

export function ResultStatusBadge({ status }: { status: ResultStatus }) {
  const m = RESULT_META[status] ?? RESULT_META.no_applicable_range;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-xs font-medium ${m.bg} ${m.border} ${m.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {m.label}
    </span>
  );
}

export function VerificationBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  if (normalized === 'verified') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#C6DFD3] bg-[#F0F7F4] px-2 py-0.5 text-xs font-medium text-[#246347]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#2F7D5B]" />
        Verified
      </span>
    );
  }
  if (normalized === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#E6BABA] bg-[#FBEEEE] px-2 py-0.5 text-xs font-medium text-[#922B2B]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#B83A3A]" />
        Rejected
      </span>
    );
  }
  if (normalized === 'partial') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#ECD4A6] bg-[#FDF6E9] px-2 py-0.5 text-xs font-medium text-[#8F5E0C]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#C98A1B]" />
        Partial
      </span>
    );
  }
  const label =
    normalized === 'corrected'
      ? 'Corrected (Unverified)'
      : normalized === 'pending'
      ? 'Pending'
      : 'Unverified';
  return (
    <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#E6D6B8] bg-[#FAF6EE] px-2 py-0.5 text-xs font-medium text-[#8F5E0C]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#C98A1B]" />
      {label}
    </span>
  );
}
