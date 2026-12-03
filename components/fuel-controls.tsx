import { Fuel } from "lucide-react";
import { FUEL_LEVELS_DESCENDING, formatFuelLevel, fuelLevelEighths, fuelTone } from "@/lib/fuel-level";
import { cn } from "./ui";

export function FuelLevelLabel({ level }: { level: number; compact?: boolean }) {
  return <span className="whitespace-nowrap">ガソリン残量 {formatFuelLevel(level)}</span>;
}

export function FuelReminder({ context, compact = false, attention = false }: { context: "start" | "return"; compact?: boolean; attention?: boolean }) {
  return <div role="note" className={cn("flex items-start gap-2 text-amber-950", compact ? "max-w-xl" : "rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5", attention && "fuel-reminder-attention")}><Fuel className="mt-0.5 size-4 shrink-0 text-amber-700" /><div><p className="text-xs font-black">{context === "start" ? "ガソリン残量が1/2以下です" : "ガソリン残量が1/2未満です"}</p><p className="mt-0.5 text-[11px] leading-relaxed text-amber-900">{context === "start" ? "可能であれば、利用中の給油をお願いします。" : "次回から、可能な範囲で給油してから返却をお願いします。"}</p></div></div>;
}

export function FuelLevelPicker({ value, onChange, emptyHint = "選ばずに返却すると、ガソリン残量は記録されません" }: { value: number | null; onChange: (level: number) => void; emptyHint?: string }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-bold text-slate-600">ガソリン残量（おおよそで構いません）</legend>
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-6">
        <div className="relative h-[88px]">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[43px] h-0.5 bg-slate-400" />
          {FUEL_LEVELS_DESCENDING.map((level) => {
            const eighths = fuelLevelEighths(level);
            const intermediate = eighths % 2 !== 0;
            const selected = value === level;
            const label = formatFuelLevel(level);
            return (
              <button
                key={level}
                type="button"
                aria-pressed={selected}
                aria-label={`ガソリン残量 ${label}`}
                onClick={() => onChange(level)}
                style={{ left: `${(8 - eighths) * 12.5}%` }}
                className={cn(
                  "absolute flex h-11 w-11 -translate-x-1/2 items-center justify-center rounded-lg text-sm font-bold focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-700",
                  intermediate ? "top-11 pt-2" : "top-0 pb-2",
                  selected ? { empty: "bg-red-100 text-red-800", low: "bg-amber-100 text-amber-900", normal: "bg-cyan-100 text-cyan-900" }[fuelTone(level)] : "text-slate-700 hover:bg-slate-200",
                )}
              >
                <span>{label}</span>
                <span aria-hidden className={cn(
                  "pointer-events-none absolute border-2 border-current",
                  intermediate ? "-top-[5px] z-10 size-2.5 rounded-full" : "-bottom-1.5 z-10 h-3 w-1.5 rounded-sm",
                  selected || !intermediate ? "bg-current" : "bg-white",
                )} />
              </button>
            );
          })}
        </div>
      </div>
      <output aria-live="polite" className="mt-1.5 block text-xs text-slate-600">
        {value === null ? emptyHint : `選択中のガソリン残量 ${formatFuelLevel(value)}`}
      </output>
    </fieldset>
  );
}
