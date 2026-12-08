import type { ResultStatus } from '../../types';

export function RangeBar({
  value,
  lower,
  upper,
  status,
  unit,
}: {
  value: number;
  lower: number | null;
  upper: number | null;
  status: ResultStatus;
  unit: string;
}) {
  if (lower === null && upper === null) {
    return <span className="text-xs text-[#6B7280]">No configured reference interval</span>;
  }

  const minBound = lower ?? 0;
  const maxBound = upper ?? value * 1.5;
  const span = Math.max(maxBound - minBound, 0.001);
  const pad = span * 0.45;
  const domainMin = Math.max(0, minBound - pad);
  const domainMax = maxBound + pad;
  const domainSpan = Math.max(domainMax - domainMin, 0.001);

  const lowPct = ((minBound - domainMin) / domainSpan) * 100;
  const highPct = ((maxBound - domainMin) / domainSpan) * 100;
  const rawValPct = ((value - domainMin) / domainSpan) * 100;
  const valPct = Math.max(2, Math.min(98, rawValPct));

  const markerColor =
    status === 'critical_low' || status === 'critical_high'
      ? 'bg-[#B83A3A]'
      : status === 'below_range' || status === 'above_range'
      ? 'bg-[#C98A1B]'
      : status === 'normal'
      ? 'bg-[#2F7D5B]'
      : 'bg-[#6B7280]';

  return (
    <div className="w-full min-w-[140px]">
      <div className="relative h-2.5 w-full rounded-[3px] border border-[#E6E2DB] bg-[#F5F3EE]">
        <div
          className="absolute top-0 bottom-0 bg-[#DFEDE6]"
          style={{
            left: `${Math.max(0, lowPct)}%`,
            width: `${Math.max(4, Math.min(100, highPct) - Math.max(0, lowPct))}%`,
          }}
        />
        <div
          className={`absolute -top-0.5 h-3.5 w-1.5 -translate-x-1/2 rounded-[2px] ${markerColor}`}
          style={{ left: `${valPct}%` }}
          title={`${value} ${unit}`}
        />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-[#6B7280] tabular-nums">
        <span>{lower !== null ? lower : '0'}</span>
        <span>{upper !== null ? upper : '—'}</span>
      </div>
    </div>
  );
}
