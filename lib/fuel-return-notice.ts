import { z } from "zod";
import { FUEL_LEVELS_DESCENDING, formatFuelLevel, needsReturnFuelReminder, needsStartFuelReminder } from "./fuel-level";

export const FUEL_NOTICE_AUDIO_MAX_BYTES = 2 * 1024 * 1024;
export const FUEL_NOTICE_LEVELS = FUEL_LEVELS_DESCENDING;
export type FuelNoticeLevel = (typeof FUEL_NOTICE_LEVELS)[number];
export const isFuelNoticeLevel = (value: number): value is FuelNoticeLevel => FUEL_NOTICE_LEVELS.some((level) => level === value);
export const fuelNoticeLevel = z.literal(FUEL_NOTICE_LEVELS);
export const fuelNoticeMessage = z.string().trim().min(1).max(500);
export const FUEL_NOTICE_DISPLAY_MODES = ["NONE", "MESSAGE", "EMPHASIZED", "MODAL"] as const;
export const fuelNoticeDisplayMode = z.enum(FUEL_NOTICE_DISPLAY_MODES);
export type FuelNoticeDisplayMode = z.infer<typeof fuelNoticeDisplayMode>;
export const fuelNoticePhase = z.enum(["START", "RETURN"]);
export type FuelNoticePhase = z.infer<typeof fuelNoticePhase>;
export const fuelNoticeDisplayModeLabel: Record<FuelNoticeDisplayMode, string> = { NONE: "表示なし", MESSAGE: "メッセージ", EMPHASIZED: "強調表示", MODAL: "ポップ表示" };
export const fuelNoticeLegacyFlags = (displayMode: FuelNoticeDisplayMode) => ({ enabled: displayMode !== "NONE", animated: displayMode === "EMPHASIZED" || displayMode === "MODAL" });
export type FuelReturnNotice = { phase: FuelNoticePhase; level: FuelNoticeLevel; displayMode: FuelNoticeDisplayMode; enabled: boolean; animated: boolean; audioEnabled: boolean; parkingAnimationEnabled: boolean; parkingAnimationRefueledOnly: boolean; message: string; version: number; audioName: string | null; audioUrl: string | null };
const fuelReturnMessages: Partial<Record<FuelNoticeLevel, string>> = {
  0: "ガソリンありません。次回から、給油してから返却をお願いします。",
  1: "ガソリン残量が1/2未満です。次回から、可能な範囲で給油してから返却をお願いします。",
  5: "ガソリンほとんどありません。次回から、給油してから返却をお願いします。",
  6: "ガソリン残量が1/2未満です。次回から、可能な範囲で給油してから返却をお願いします。",
};
export const defaultFuelReturnNotice = (level: FuelNoticeLevel, phase: FuelNoticePhase = "RETURN"): FuelReturnNotice => ({
  phase,
  level,
  displayMode: phase === "START" ? needsReturnFuelReminder(level) ? "EMPHASIZED" : needsStartFuelReminder(level) ? "MESSAGE" : "NONE" : needsReturnFuelReminder(level) ? "MODAL" : "NONE",
  enabled: phase === "START" ? needsStartFuelReminder(level) : needsReturnFuelReminder(level),
  animated: phase === "RETURN" || needsReturnFuelReminder(level),
  audioEnabled: phase === "RETURN",
  parkingAnimationEnabled: phase === "RETURN" && level === 4,
  parkingAnimationRefueledOnly: true,
  message: phase === "START"
    ? level === 0 ? "ガソリンがほとんどありません。可能な範囲で給油をお願いします。" : needsStartFuelReminder(level) ? `ガソリン残量は${formatFuelLevel(level)}です。可能な範囲で給油をお願いします。` : `ガソリン残量は${formatFuelLevel(level)}です。`
    : fuelReturnMessages[level] ?? `ガソリン残量は${formatFuelLevel(level)}です。`,
  version: 0,
  audioName: null,
  audioUrl: null,
});
export const noticeAudioSchema = z.object({ fileName: z.string().trim().min(1).max(100), base64: z.string().min(1).max(Math.ceil(FUEL_NOTICE_AUDIO_MAX_BYTES / 3) * 4) }).strict();
export const fuelNoticeUpdateSchema = z.object({ phase: fuelNoticePhase.default("RETURN"), level: fuelNoticeLevel, displayMode: fuelNoticeDisplayMode, audioEnabled: z.boolean().default(true), parkingAnimationEnabled: z.boolean().default(false), parkingAnimationRefueledOnly: z.boolean().default(true), message: fuelNoticeMessage, version: z.number().int().nonnegative(), audio: noticeAudioSchema.nullable().optional() }).strict();
