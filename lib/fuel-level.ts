// 保存済みのコードは履歴やバックアップで使うため、新しい残量は末尾に追加する。
export const FUEL_LEVEL_LABELS = ["E", "1/4", "1/2", "3/4", "F", "1/8", "3/8", "5/8", "7/8"] as const;
export const FUEL_LEVEL_MAX = FUEL_LEVEL_LABELS.length - 1;
export const FUEL_START_REMINDER_MAX_LEVEL = 2;
export const FUEL_RETURN_REMINDER_MAX_LEVEL = 1;
const FUEL_LEVEL_EIGHTHS = [0, 2, 4, 6, 8, 1, 3, 5, 7] as const;
export const FUEL_LEVELS_DESCENDING = [4, 8, 3, 7, 2, 6, 1, 5, 0] as const;

export const formatFuelLevel = (level: number) => FUEL_LEVEL_LABELS[level] ?? "";
export const fuelLevelEighths = (level: number) => FUEL_LEVEL_EIGHTHS[level];
export const isLowFuel = (level: number) => fuelLevelEighths(level) <= fuelLevelEighths(FUEL_RETURN_REMINDER_MAX_LEVEL);
// 残量の色分け。Eは赤、1/8と1/4は黄色にする。
export type FuelTone = "empty" | "low" | "normal";
export const fuelTone = (level: number): FuelTone => level === 0 ? "empty" : isLowFuel(level) ? "low" : "normal";
export const needsStartFuelReminder = (level: number | null) => level !== null && fuelLevelEighths(level) <= fuelLevelEighths(FUEL_START_REMINDER_MAX_LEVEL);
export const needsReturnFuelReminder = (level: number | null) => level !== null && isLowFuel(level);
