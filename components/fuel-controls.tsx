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
  const selectedTone = value === null ? null : fuelTone(value);

  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-bold text-slate-800">ガソリン残量 <span className="text-xs font-medium text-slate-600">（おおよそで構いません）</span></legend>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="relative mx-6 mt-1.5 h-32 sm:mx-8">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[52px] z-10 h-1 overflow-hidden rounded-full bg-slate-300">
            {value !== null ? <span
              className={cn("absolute inset-y-0 right-0 rounded-full transition-[width] motion-reduce:transition-none", selectedTone === "low" ? "bg-amber-600" : "bg-blue-600")}
              style={{ width: `${fuelLevelEighths(value) * 12.5}%` }}
            /> : null}
          </div>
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
                  "absolute flex h-14 w-[clamp(2.75rem,calc(25%-4px),3.5rem)] -translate-x-1/2 touch-manipulation items-center justify-center rounded-lg text-base font-bold tabular-nums transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-blue-700",
                  intermediate ? "top-16 pt-3" : "top-1 pb-2",
                  selected ? { empty: "text-rose-800", low: "text-amber-800", normal: "text-blue-800" }[fuelTone(level)] : "text-slate-600",
                )}
              >
                <span className={cn("grid size-9 place-items-center rounded-full border-2", selected ? "border-current" : "border-transparent")}>{label}</span>
                {intermediate ? <span aria-hidden className="pointer-events-none absolute -top-3 h-4 w-px bg-slate-300" /> : null}
                <span aria-hidden className={cn(
                  "pointer-events-none absolute z-20 border-2 border-current",
                  intermediate ? "top-1 size-3.5 rounded-full" : "bottom-0 h-3 w-2 rounded-sm",
                  selected || !intermediate ? "bg-current" : "bg-white",
                )} />
              </button>
            );
          })}
        </div>
        <output aria-live="polite" className={cn(
          "flex min-h-10 items-center gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium sm:text-sm",
          selectedTone === "empty" ? "text-rose-800" : selectedTone === "low" ? "text-amber-800" : selectedTone === "normal" ? "text-blue-800" : "text-slate-600",
        )}>
          <Fuel aria-hidden className="size-4 shrink-0" />
          {value === null ? emptyHint : `選択中のガソリン残量 ${formatFuelLevel(value)}`}
        </output>
      </div>
    </fieldset>
  );
}
