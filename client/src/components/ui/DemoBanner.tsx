export function DemoBadge() {
  return (
    <span className="inline-flex items-center rounded-[4px] border border-[#D8C59B] bg-[#FDF6E9] px-1.5 py-0.5 text-[11px] font-medium tracking-wide text-[#8F5E0C]">
      DEMO DATA
    </span>
  );
}

export function DemoBanner({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#E6D6B8] bg-[#FDF9F1] px-3.5 py-2 text-xs text-[#7A5210]">
      <div className="flex items-center gap-2">
        <DemoBadge />
        <span>
          Illustrative demonstration patient record and reference intervals. Validate all intervals and calculations in an accredited laboratory before clinical use.
        </span>
      </div>
    </div>
  );
}
