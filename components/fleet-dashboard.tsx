"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BookOpen, CalendarClock, CarFront, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock3, Fuel, Gift, GripVertical, LayoutGrid, List, LoaderCircle, LogOut, Map as MapIcon, MapPin, Move, Nfc, Play, Plus, Printer, QrCode, RefreshCw, UserRound, Utensils, Wrench, X } from "lucide-react";
import type { DashboardData, Employee, ParkingSpot, Trip, Vehicle, VehicleMaintenance } from "@/lib/types";
import { normalizeNfcUid } from "@/lib/nfc";
import { vehicleDotStyle, vehicleIconStyle } from "@/lib/vehicle-colors";
import { createOperationId } from "@/lib/operation-id";
import { getParkingReservations, PARKING_RESERVATION_NOTICE_MINUTES } from "@/lib/parking-reservations";
import { MaintenanceSendOutBadge, ParkingReservationBadge, ParkingReservations, UpcomingMaintenances } from "./parking-reservations";
import { resolveNfcUid } from "@/lib/resolve-nfc";
import { resolveQrCode } from "@/lib/resolve-qr";
import { printReturnReceipt } from "@/lib/print-return-receipt";
import { blockingFrontSpots, canUseSpot, formatSpotLabel, isCustomerSpot, isDashedSpot, needsParkingSpotWarning, PARKING_VEHICLE_CLASS_LABELS, spotRoleTag } from "@/lib/parking-spots";
import { ParkingSpotNotice } from "./customer-spot-notice";
import { FrontSpotNotice } from "./front-spot-notice";
import { RESERVATION_GRACE_MINUTES } from "@/lib/reservations";
import { formatFuelLevel, fuelLevelEighths, fuelTone, needsReturnFuelReminder } from "@/lib/fuel-level";
import { scannerBridgeStatusText, useNfcBridge, useNfcBridgeHealth, useQrBridgeHealth, useReaderMissing, useScannerBridge, type NfcBridgeStatus, type ScannerEvent } from "@/lib/use-nfc-bridge";
import { useKioskIdle, useKioskUserTimeout } from "@/lib/use-kiosk-idle";
import { playFuelLevelChangeSound, playNfcSound, prepareOperationSound } from "@/lib/nfc-sound";
import { FuelLevelLabel, FuelLevelPicker, FuelReminder } from "./fuel-controls";
export { FuelLevelLabel, FuelReminder } from "./fuel-controls";
import { clearSavedEmployee, forgetPersistentEmployee, readSavedEmployee, saveEmployee } from "@/lib/employee-session";
import { isKioskDevice, readDeviceMode, useDeviceMode, useIdleTrafficEnabled, useMinionAnimationEnabled, useUserTimeoutMinutes } from "@/lib/device-mode";
import { canSendOutMaintenance, formatMaintenanceStart, formatMaintenanceTime, getUpcomingMaintenances, MAINTENANCE_KIND_LABELS, MAINTENANCE_KIND_SHORT_LABELS } from "@/lib/maintenance";
import { AllDayDateSelector } from "./all-day-date-selector";
import { allDayDates, allDayStart } from "@/lib/all-day-reservation";
import { EmployeePicker } from "./employee-picker";
import { defaultFuelReturnNotice, FUEL_NOTICE_LEVELS, type FuelReturnNotice } from "@/lib/fuel-return-notice";
import { wasRefueled, type FuelThankYouSetting } from "@/lib/fuel-thank-you";
import { FuelReturnNoticeMessage } from "./fuel-return-notice-message";
import { Button, Card, cn, DialogActions } from "./ui";
import { ReservationTimeActions, ReservationTimeFields, useReservationTimeEdit } from "./reservation-time-editor";
import { IdleTraffic, reportActivity } from "./idle-traffic";
import { AppHeader, HeaderDeviceMode, HeaderSystemStatus, HeaderUserControl, Navigation, type HeaderSyncState } from "./app-header";
import { ParkingGuidanceKioskContext, useParkingGuidanceAnnouncement } from "@/lib/use-parking-guidance";

const MINUTES_PER_DAY = 24 * 60;
const DAY_VIEW_START_MINUTE = 6 * 60;
const DAY_VIEW_END_MINUTE = 22 * 60;
type Dialog = "start" | "end" | "parkingReturn" | "fuel" | "edit" | "nfc" | "user" | null;
type DashboardView = "parking" | "timeline" | "settingsEmployees" | "settingsDepartments" | "settingsVehicles" | "settingsSpots" | "settingsData" | "settingsSystem" | "settingsScanner" | "settingsReturnGuidance" | "settingsEmergency";
type SyncState = HeaderSyncState;
type StartContext = { vehicleId: string; employeeId: string };
type UndoReturn = { tripId: string; vehicleId: string; vehicleName: string; returnedBy: string; expiresAt: number };
type ReturnAnimation = { id: number; vehicleName: string; color: string; startX: number; startY: number; endX: number; endY: number };
type FuelWaveRequest = { vehicleId: string; nonce: number };
type FuelNoticeState = { operationId: string; notice: FuelReturnNotice; kiosk: boolean; kind: "notice" | "thankYou" };
// 返却の取り消し案内を出しておく秒数。共用端末で次の人の画面に残らないよう短めにする（サーバーは2分まで受け付ける）。
const UNDO_RETURN_SECONDS = 30;
// 日常画面では使わない管理機能を初回のJavaScriptから外し、設定画面を開いた時だけ読み込む。
const SettingsPanelV2 = dynamic(() => import("./settings-panel-v2").then((module) => module.SettingsPanelV2), { loading: SettingsSectionLoading });
const SpotRoleSettings = dynamic(() => import("./spot-role-settings").then((module) => module.SpotRoleSettings), { loading: SettingsSectionLoading });
const DepartmentSettings = dynamic(() => import("./department-settings").then((module) => module.DepartmentSettings), { loading: SettingsSectionLoading });
const DataBackupPanel = dynamic(() => import("./data-backup-panel").then((module) => module.DataBackupPanel), { loading: SettingsSectionLoading });
const GuidanceSettings = dynamic(() => import("./guidance-settings").then((module) => module.GuidanceSettings), { loading: SettingsSectionLoading });
const SystemStatusPanel = dynamic(() => import("./system-status-panel").then((module) => module.SystemStatusPanel), { loading: SettingsSectionLoading });
const ScannerGuide = dynamic(() => import("./scanner-guide").then((module) => module.ScannerGuide), { loading: SettingsSectionLoading });
// 操作時だけ必要なフォームを初期バンドルから外す。配置図とタイムラインの初回表示を軽くする。
const MaintenanceDialog = dynamic(() => import("./maintenance-dialog").then((module) => module.MaintenanceDialog));
const SendOutDialog = dynamic(() => import("./maintenance-dialog").then((module) => module.SendOutDialog));
const NfcBridgeHelp = dynamic(() => import("./nfc-bridge-help").then((module) => module.NfcBridgeHelp));
const ReaderMissingNote = dynamic(() => import("./nfc-bridge-help").then((module) => module.ReaderMissingNote));
// 私有の3Dモデルが配置されている端末だけで読み込む。モデル未配置時はThree.jsの追加チャンクも実行しない。
const MinionPerimeterRunners = dynamic(() => import("./minion-perimeter-runners").then((module) => module.MinionPerimeterRunners), { ssr: false });
const jpTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hour12: false });
const jpTimeSeconds = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const jpDate = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "long" });
const jpShortDate = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", weekday: "short" });
const jpDateTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const formatTime = (value: string | Date) => jpTime.format(new Date(value));
const formatDateTime = (value: string | Date) => jpDateTime.format(new Date(value));
// 一覧の時刻。今日なら時刻だけ、明日なら「翌」を付け、それ以降は日付も出す。
const formatShortTime = (value: string | Date, now: Date) => { const date = new Date(value); const days = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000); return days === 0 ? formatTime(date) : days === 1 ? `翌${formatTime(date)}` : formatDateTime(date); };
type Mutate = (body: object, success: string, onSuccess?: (result: { receiptTripId?: string }) => void) => Promise<boolean>;
const formatMinutes = (minutes: number) => minutes >= 60 ? `${Math.floor(minutes / 60)}時間${minutes % 60 ? `${minutes % 60}分` : ""}` : `${minutes}分`;
// 同じ車両の次の予約。延長できる上限と、超過が次の人へ響くかの判断に使う。
const nextReservationFor = (trip: Trip, reservations: Trip[]) => reservations.filter((item) => item.vehicleId === trip.vehicleId).sort((a, b) => a.plannedStart.localeCompare(b.plannedStart))[0] ?? null;
// 超過中は予定終了から延ばしても超過のままなので、今から指定時間後（5分単位で切り上げ）を新しい返却予定にする。
const extendedEnd = (trip: Trip, minutes: number, now: number) => { const end = new Date(trip.plannedEnd).getTime(); return end >= now ? end + minutes * 60_000 : Math.ceil((now + minutes * 60_000) / 300_000) * 300_000; };
const nextQuarterHour = (value = Date.now()) => new Date(Math.ceil((value + 1) / (15 * 60_000)) * 15 * 60_000);
const toLocalDateTimeInput = (value: Date) => new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const timelineStartOf = (trip: Trip) => trip.status !== "RESERVED" && trip.actualStart ? trip.actualStart : trip.plannedStart;
const timelineEndOf = (trip: Trip, now = Date.now()) => {
  if (trip.status === "COMPLETED" && trip.actualEnd) return trip.actualEnd;
  if (trip.status === "IN_USE" && new Date(trip.plannedEnd).getTime() < now) return new Date(now).toISOString();
  return trip.plannedEnd;
};
const activeMaintenanceOf = (data: Pick<DashboardData, "maintenances">, vehicleId: string) => data.maintenances.find((item) => item.vehicleId === vehicleId && item.status === "ACTIVE") ?? null;
const formatPlateShort = (value: string) => {
  const parts = value.trim().split(/\s+/);
  return parts[parts.length - 1] || value;
};
export const parkingSpotClass = (spot: ParkingSpot, offSite = false) => {
  const holding = spot.role === "HOLDING";
  // 以前の仕様で区画を持ったまま外出した車両は区画にいないため、破線で示す。
  if (offSite) return "border-[3px] border-dashed border-amber-400 bg-amber-50/70";
  // 残量を表示する区画では、液面より上に白い背景を見せる。
  const fuelBackground = spot.vehicle?.fuelLevel != null ? "bg-white" : null;
  // 一時区画も駐車中は通常区画と同じ実線にし、破線は空き区画と実在しない仮置きだけに残す。
  if (spot.vehicle?.status === "MAINTENANCE") return cn("border-slate-400", fuelBackground ?? "bg-slate-100", holding && "border-[3px] border-dashed");
  if (spot.vehicle) return cn("border-blue-400", fuelBackground ?? "bg-blue-50", holding && "border-[3px] border-dashed");
  // 空き区画は背景の不透明度だけ20ポイント下げる。文字・枠線・返却先の緑色強調は維持する。
  return isDashedSpot(spot) ? "border-[3px] border-dashed border-slate-300/70 bg-slate-50/50" : "border-slate-300 bg-white/70";
};

// 空き区画はピンだけにせず、状態と用途を文字で示す。専用区画や推奨車種も同時に読めるようにする。
export function EmptyParkingSpotLabel({ spot }: { spot: Pick<ParkingSpot, "role" | "vehicleClass" | "dedicatedVehicleName"> }) {
  const purpose = spot.role === "REGULAR" && spot.vehicleClass !== "ANY" ? null
    : spot.role === "HOLDING" ? "実在なし"
    : spot.role === "TEMPORARY" ? "一時駐車可"
      : spot.role === "CUSTOMER" ? "お客様用"
        : spot.role === "DEDICATED" ? `${spot.dedicatedVehicleName ?? "車両未設定"}専用`
          : "返却先";
  return <span className="flex max-w-full flex-col items-center gap-0.5 overflow-hidden text-[9px] font-bold leading-tight text-slate-600 @2xl:text-[11px] @5xl:text-[13px] @min-[87.5rem]:text-[16px]">
    <span className="max-w-full truncate">{spot.role === "HOLDING" ? "仮置き" : "空き"}</span>
    {purpose ? <span className="max-w-full truncate text-[8px] text-slate-500 @2xl:text-[9px] @5xl:text-[10px] @min-[87.5rem]:text-[13px]">{purpose}</span> : null}
    {spot.vehicleClass !== "ANY" ? <span title={PARKING_VEHICLE_CLASS_LABELS[spot.vehicleClass]} className="max-w-full truncate rounded bg-white/90 px-1 text-[8px] font-black text-slate-700 @2xl:text-[9px] @5xl:text-[10px] @min-[87.5rem]:text-[13px]">{spot.vehicleClass === "KEI" ? "軽用" : "普通車用"}</span> : null}
  </span>;
}

// 通常の配置図は利用中の区画だけを描く。設定画面では全区画を別コンポーネントで表示し、OFFから戻せるようにする。
export const visibleParkingSpots = <T extends { enabled: boolean }>(spots: T[]) => spots.filter((spot) => spot.enabled);
const tokyoDayStart = (value = new Date()) => {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  return new Date(`${day}T00:00:00+09:00`);
};

export function FleetDashboard({ view }: { view: DashboardView }) {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState("");
  const [parkingVehicleId, setParkingVehicleId] = useState<string | null>(null);
  const [returnTrip, setReturnTrip] = useState<Trip | null>(null);
  // 駐車場画面で利用中の車両タグをかざしたとき、配置図で返却先を選ぶよう伝える。nonceで同じ車両の再タッチも拾う。
  const [mapReturnRequest, setMapReturnRequest] = useState<{ tripId: string; nonce: number } | null>(null);
  const [returnSpot, setReturnSpot] = useState<ParkingSpot | null>(null);
  const [returnSpotId, setReturnSpotId] = useState("");
  const [changeReturnSpot, setChangeReturnSpot] = useState<(() => void) | null>(null);
  const [fuelVehicle, setFuelVehicle] = useState<Vehicle | null>(null);
  const [startIntent, setStartIntent] = useState<"now" | "scheduled">("now");
  const [editTrip, setEditTrip] = useState<Trip | null>(null);
  const [fuelNotice, setFuelNotice] = useState<FuelNoticeState | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: "success" | "error"; thanks?: string; brief?: boolean } | null>(null);
  const [undoReturn, setUndoReturn] = useState<UndoReturn | null>(null);
  const [returnAnimation, setReturnAnimation] = useState<ReturnAnimation | null>(null);
  const [fuelWaveRequest, setFuelWaveRequest] = useState<FuelWaveRequest | null>(null);
  const [undoSecondsLeft, setUndoSecondsLeft] = useState(UNDO_RETURN_SECONDS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>("loading");
  const [isOnline, setIsOnline] = useState(true);
  const [lastSuccessfulSync, setLastSuccessfulSync] = useState<Date | null>(null);
  const lastSuccessfulSyncRef = useRef<Date | null>(null);
  const dashboardEtags = useRef(new Map<string, string>());
  const loadInFlight = useRef(false);
  const dataRef = useRef<DashboardData | null>(null);
  const [pendingAction, setPendingAction] = useState(false);
  const pendingRef = useRef(false);
  const [timelineMode, setTimelineMode] = useState<"chart" | "list">("chart");
  const [changedVehicleIds, setChangedVehicleIds] = useState<string[]>([]);
  const vehicleVersions = useRef(new Map<string, number>());
  const [startContext, setStartContext] = useState<StartContext | null>(null);
  const [autoReturnSeconds, setAutoReturnSeconds] = useState<number | null>(null);
  const [stayOnTimeline, setStayOnTimeline] = useState(false);
  const [timelineDate, setTimelineDate] = useState(() => tokyoDayStart());
  const [timelineDays, setTimelineDays] = useState<1 | 3>(1);
  const [timelineListDays, setTimelineListDays] = useState<ScheduleListDays>(30);
  const nfcHealth = useNfcBridgeHealth(true);
  const qrHealth = useQrBridgeHealth(true);
  const scannerHealth: NfcBridgeStatus = nfcHealth === "ready" || qrHealth === "ready" ? "ready" : nfcHealth;
  const previousNfcHealth = useRef<NfcBridgeStatus | null>(null);
  // 入口の共用端末では、駐車場・タイムライン画面を開いている間ずっと社員証・車両タグを受け付ける。
  // ダイアログ表示中（各ダイアログが自分で読み取る）と設定画面（NFC登録と競合する）では止める。
  const nfcAvailable = scannerHealth === "ready" || scannerHealth === "no-reader";
  // 利用者を残すか（各自のPC）、操作ごとに破棄するか（共用端末）。NFCを使えるかとは別に、端末ごとの指定で決める。
  const kiosk = isKioskDevice(useDeviceMode(), scannerHealth);
  const nfcListening = view === "parking" || view === "timeline";
  const kioskScanHandler = useRef<((event: ScannerEvent) => void) | null>(null);
  useScannerBridge(nfcAvailable && nfcListening && dialog === null && data !== null, (event) => kioskScanHandler.current?.(event));
  // 社員証を読み直すたびに自動解除の残り時間を数え直す。
  const [authenticatedAt, setAuthenticatedAt] = useState(0);
  useEffect(() => {
    if (kiosk && forgetPersistentEmployee() && !readSavedEmployee()) setEmployee(null);
  }, [kiosk]);

  // 一時的な切断は監視機能が自動復旧する。状態が変わったときだけ通知し、初回接続では余計な通知を出さない。
  useEffect(() => {
    const previous = previousNfcHealth.current;
    previousNfcHealth.current = nfcHealth;
    if (previous === "ready" && nfcHealth === "offline") {
      setToast({ message: "NFC連携が停止しました。自動で再接続しています。手動選択は引き続き使えます", tone: "error", brief: true });
    } else if (previous === "ready" && nfcHealth === "no-reader") {
      setToast({ message: "NFCリーダーを確認できません。接続を確認してください", tone: "error", brief: true });
    } else if ((previous === "offline" || previous === "no-reader") && nfcHealth === "ready") {
      setToast({ message: "NFC接続が復旧しました。社員証と車両タグを読み取れます", tone: "success", brief: true });
    }
  }, [nfcHealth]);

  // 応答確認時刻は保持しつつ、表示更新は1分に1回までにして親画面の不要な再描画を避ける。
  const recordSuccessfulSync = useCallback((force = false) => {
    const syncedAt = new Date();
    lastSuccessfulSyncRef.current = syncedAt;
    setLastSuccessfulSync((current) => force || !current || syncedAt.getTime() - current.getTime() >= 60_000 ? syncedAt : current);
  }, []);

  const load = useCallback(async (quiet = false) => {
    if (loadInFlight.current) return true;
    loadInFlight.current = true;
    if (!quiet) setRefreshing(true);
    if (!dataRef.current) setLoading(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 4000);
    try {
      const query = new URLSearchParams();
      if (view === "timeline") {
        query.set("from", timelineDate.toISOString());
        query.set("days", String(timelineMode === "list" ? timelineListDays : timelineDays));
      } else if (view !== "parking") {
        query.set("scope", "settings");
      }
      const endpoint = `/api/dashboard${query.size > 0 ? `?${query}` : ""}`;
      const knownEtag = dashboardEtags.current.get(endpoint);
      const response = await fetch(endpoint, {
        cache: "no-store",
        headers: knownEtag ? { "If-None-Match": knownEtag } : undefined,
        signal: controller.signal,
      });
      if (response.status === 304) {
        recordSuccessfulSync();
        setSyncState("healthy");
        return true;
      }
      if (!response.ok) throw new Error();
      const nextEtag = response.headers.get("ETag");
      if (nextEtag) {
        if (!dashboardEtags.current.has(endpoint) && dashboardEtags.current.size >= 12) {
          const oldest = dashboardEtags.current.keys().next().value;
          if (oldest) dashboardEtags.current.delete(oldest);
        }
        dashboardEtags.current.set(endpoint, nextEtag);
      }
      const next = await response.json() as DashboardData;
      if (quiet && vehicleVersions.current.size > 0) {
        const changed = next.vehicles.filter((vehicle) => vehicleVersions.current.get(vehicle.id) !== vehicle.version).map((vehicle) => vehicle.id);
        if (changed.length > 0) {
          setChangedVehicleIds(changed);
          window.setTimeout(() => setChangedVehicleIds([]), 2200);
        }
      }
      vehicleVersions.current = new Map(next.vehicles.map((vehicle) => [vehicle.id, vehicle.version]));
      dataRef.current = next;
      setData(next);
      recordSuccessfulSync(true);
      setSyncState("healthy");
      return true;
    } catch {
      if (lastSuccessfulSyncRef.current) setLastSuccessfulSync(lastSuccessfulSyncRef.current);
      setSyncState("stale");
      if (!quiet) setToast({ message: "更新できませんでした。前回取得した情報を表示しています", tone: "error" });
      return false;
    } finally {
      window.clearTimeout(timeout);
      loadInFlight.current = false;
      setLoading(false);
      if (!quiet) setRefreshing(false);
    }
  }, [recordSuccessfulSync, timelineDate, timelineDays, timelineListDays, timelineMode, view]);

  useEffect(() => {
    load();
    setIsOnline(navigator.onLine);
    let cancelled = false;
    let timer = 0;
    let consecutiveFailures = 0;
    // 日常画面は即時性を優先する。設定画面は操作直後に再取得されるため、待機中の確認頻度を下げる。
    const normalDelay = view === "parking" || view === "timeline" ? 5_000 : 30_000;
    const poll = async () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        const ok = await load(true);
        consecutiveFailures = ok ? 0 : Math.min(consecutiveFailures + 1, 3);
      }
      if (!cancelled) {
        const delay = [normalDelay, Math.max(normalDelay, 10_000), 30_000, 60_000][consecutiveFailures];
        timer = window.setTimeout(poll, delay);
      }
    };
    timer = window.setTimeout(poll, normalDelay);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [load, view]);

  useEffect(() => {
    const handleOffline = () => { setIsOnline(false); setSyncState("stale"); };
    const handleOnline = () => { setIsOnline(true); void load(); };
    const handleVisibility = () => { if (document.visibilityState === "visible" && navigator.onLine) void load(true); };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [load]);

  useEffect(() => {
    if (!data) return;
    const stored = readSavedEmployee();
    const saved = stored ? data.employees.find((person) => person.id === stored.id && person.active) ?? null : null;
    setEmployee(saved);
    if (saved && stored) saveEmployee(saved, stored.persistent);
    if (!saved && stored) clearSavedEmployee();
  }, [data?.employees]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("nfc") === "1" ? "nfc" : params.get("user") === "1" ? "user" : null;
    if (!requested) return;
    setDialog(requested);
    window.history.replaceState({}, "", "/");
  }, []);

  useEffect(() => {
    if (view !== "timeline") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("started") !== "1") return;
    setStayOnTimeline(false);
    setStartContext({ vehicleId: params.get("vehicleId") ?? "", employeeId: params.get("employeeId") ?? "" });
    window.history.replaceState({}, "", "/timeline");
  }, [view]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("idle") !== "1") return;
    setToast({ message: "安全のため駐車場画面へ戻り、利用者選択を解除しました", tone: "success" });
    window.history.replaceState({}, "", "/");
  }, []);

  useEffect(() => {
    if (view !== "timeline" || !startContext || stayOnTimeline) { setAutoReturnSeconds(null); return; }
    const duration = 5_000;
    const startedAt = Date.now();
    setAutoReturnSeconds(5);
    const stopAutoReturn = () => setStayOnTimeline(true);
    window.addEventListener("pointerdown", stopAutoReturn, { once: true });
    window.addEventListener("keydown", stopAutoReturn, { once: true });
    const interval = window.setInterval(() => setAutoReturnSeconds(Math.max(0, Math.ceil((duration - (Date.now() - startedAt)) / 1000))), 250);
    const timeout = window.setTimeout(() => window.location.assign("/"), duration);
    return () => {
      window.removeEventListener("pointerdown", stopAutoReturn);
      window.removeEventListener("keydown", stopAutoReturn);
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [startContext, stayOnTimeline, view]);

  // 取り消せる残り秒数を数え、0になったら案内を消す。
  useEffect(() => {
    if (!undoReturn) return;
    const tick = () => {
      const left = Math.ceil((undoReturn.expiresAt - Date.now()) / 1000);
      if (left <= 0) setUndoReturn(null); else setUndoSecondsLeft(left);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [undoReturn]);

  useEffect(() => {
    // エラーは読み落とさないよう閉じるまで残す。ただしNFCをかざしたときの通知は、次の人の邪魔にならないよう6秒で消す。
    if (!toast || (toast.tone !== "success" && !toast.brief)) return;
    // お礼は読み切れるよう長めに残す。
    const timer = window.setTimeout(() => setToast(null), toast.thanks ? 7_000 : toast.brief ? 6_000 : 4_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const resetKioskSession = () => {
    setEmployee(null);
    clearSavedEmployee();
    setDialog(null);
    setReturnTrip(null);
    setReturnSpot(null);
    setEditTrip(null);
  };
  // 各自のPCでは入力途中の画面も利用者も残す。リセットするのは入口の共用端末だけ。
  const idleWarningSeconds = useKioskIdle({
    enabled: kiosk && view === "parking" && dialog === null && !pendingAction,
    onReset: () => {
      resetKioskSession();
      if (window.location.pathname !== "/") window.location.assign("/?idle=1");
      else setToast({ message: "安全のため利用者選択と入力画面をリセットしました", tone: "success" });
    },
  });
  // 入口の共用端末では、認証した利用者を操作が途切れたら（初期値3分、端末ごとに変更可）解除し、次の人が前の人のまま操作しないようにする。
  const userTimeoutMinutes = useUserTimeoutMinutes();
  const userRemainingSeconds = useKioskUserTimeout({
    enabled: kiosk && view === "parking" && employee !== null && dialog === null && !pendingAction,
    timeoutMs: userTimeoutMinutes * 60_000,
    resetKey: `${employee?.id ?? ""}:${authenticatedAt}`,
    onTimeout: () => {
      resetKioskSession();
      setToast({ message: "操作がなかったため、利用者の選択を自動で解除しました", tone: "success" });
    },
  });

  const mutate: Mutate = useCallback(async (body, success, onSuccess) => {
    if (pendingRef.current) return false;
    prepareOperationSound();
    pendingRef.current = true;
    setPendingAction(true);
    try {
      const operationId = createOperationId();
      const send = async () => {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 10_000);
        try {
          return await fetch("/api/dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operationId, actorEmployeeId: employee?.id, ...body }), signal: controller.signal });
        } finally {
          window.clearTimeout(timeout);
        }
      };
      let response: Response;
      try {
        response = await send();
      } catch {
        if (!navigator.onLine) throw new Error("OFFLINE");
        response = await send();
      }
      const result = await response.json().catch(() => ({ message: "サーバーから正しい応答を受信できませんでした" }));
      const operation = body as { action?: string; vehicleId?: string; fuelLevel?: number | null };
      const previousFuelLevel = operation.vehicleId ? data?.vehicles.find((vehicle) => vehicle.id === operation.vehicleId)?.fuelLevel : undefined;
      const returnedWithFuelLevel = response.ok && (operation.action === "end" || operation.action === "endMaintenance") && !!operation.vehicleId && typeof operation.fuelLevel === "number";
      const refueled = returnedWithFuelLevel && wasRefueled(previousFuelLevel, operation.fuelLevel!);
      setToast({ message: response.ok ? success : result.message, tone: response.ok ? "success" : "error" });
      if (!response.ok) playNfcSound("error");
      else if (operation.action === "start" || operation.action === "moveVehicle") playNfcSound("vehicleHorn");
      else if (operation.action === "end") playNfcSound("tripReturned");
      else if (operation.action === "reserve") playNfcSound("reservationCreated");
      else if (operation.action === "setFuelLevel" && typeof operation.fuelLevel === "number") playFuelLevelChangeSound(previousFuelLevel, operation.fuelLevel);
      else playNfcSound("complete");
      await load(true);
      if (returnedWithFuelLevel) setFuelWaveRequest({ vehicleId: operation.vehicleId!, nonce: Date.now() });
      if (refueled && result.fuelThankYou) {
        const thankYou = result.fuelThankYou as FuelThankYouSetting;
        setFuelNotice({ operationId, kiosk, kind: "thankYou", notice: { ...defaultFuelReturnNotice(operation.fuelLevel! as 0 | 1 | 2 | 3 | 4), displayMode: "MESSAGE", enabled: true, animated: false, audioEnabled: thankYou.audioEnabled, message: thankYou.message, version: thankYou.version, audioName: thankYou.audioName, audioUrl: thankYou.audioUrl } });
      } else if (response.ok && result.fuelReturnNotice) setFuelNotice({ operationId, notice: result.fuelReturnNotice, kiosk, kind: "notice" });
      if (response.ok) onSuccess?.(result);
      return response.ok;
    } catch (error) {
      playNfcSound("error");
      await load(true);
      setToast({ message: error instanceof Error && error.message === "OFFLINE" ? "オフラインのため操作できません。接続復旧後に再試行してください" : "通信結果を確認できませんでした。最新状態を再取得しました。内容を確認して再試行してください", tone: "error" });
      return false;
    } finally {
      pendingRef.current = false;
      setPendingAction(false);
    }
  }, [employee?.id, load, kiosk, data?.vehicles]);

  if (loading && !data) return <Loading view={view} />;
  if (!data) return <InitialLoadError view={view} refreshing={refreshing} onRetry={() => void load()} />;
  const activeTrips = data.trips.filter((trip) => trip.status === "IN_USE");
  const activeEmployees = data.employees.filter((person) => person.active);
  const activeVehicles = data.vehicles.filter((vehicle) => vehicle.active);
  const setupIncomplete = activeEmployees.length === 0 || activeVehicles.length === 0;
  const available = activeVehicles.filter((vehicle) => vehicle.status === "AVAILABLE");
  // 以前の仕様で区画を持ったまま外出中の車両は、駐車中に数えない。
  const offSiteVehicleIds = new Set(data.maintenances.filter((item) => item.status === "ACTIVE" && item.kind === "OFF_SITE").map((item) => item.vehicleId));
  const parkedCount = data.spots.reduce((count, spot) => count + (spot.vehicle && !offSiteVehicleIds.has(spot.vehicle.id) ? 1 : 0), 0);
  const confirmedTrip = startContext ? data.trips.find((trip) => trip.vehicleId === startContext.vehicleId && trip.employeeId === startContext.employeeId && trip.status === "IN_USE") : undefined;
  const openStart = (vehicle?: Vehicle) => { setStartIntent("now"); setSelectedVehicleId(vehicle?.id ?? ""); setDialog("start"); };
  const openReserve = (vehicle: Vehicle) => { setStartIntent("scheduled"); setSelectedVehicleId(vehicle.id); setDialog("start"); };
  const openEnd = (trip: Trip, spotId = "", changeSpot?: () => void) => { setReturnTrip(trip); setReturnSpotId(spotId); setChangeReturnSpot(changeSpot ? () => changeSpot : null); setDialog("end"); };
  const openParkingReturn = (spot: ParkingSpot) => { setReturnSpot(spot); setDialog("parkingReturn"); };
  const openFuel = (vehicle: Vehicle) => { setFuelVehicle(vehicle); setDialog("fuel"); };
  const openEdit = (trip: Trip) => { if (view === "timeline" && startContext) setStayOnTimeline(true); setEditTrip(trip); setDialog("edit"); };
  const completeReturn = async (trip: Trip, spotId: string, fuelLevel: number | null) => {
    const currentVehicle = data.vehicles.find((vehicle) => vehicle.id === trip.vehicleId);
    if (!currentVehicle) return false;
    // 登録前に出発点と到着点を記録する。登録後は利用中一覧から車両が消えるため、先に座標を確保する。
    const origin = document.querySelector<HTMLElement>(`[data-active-trip-id="${CSS.escape(trip.id)}"]`)?.getBoundingClientRect();
    const destination = document.querySelector<HTMLElement>(`[data-parking-spot-id="${CSS.escape(spotId)}"]`)?.getBoundingClientRect();
    const ok = await mutate({ action: "end", tripId: trip.id, tripVersion: trip.version, vehicleId: trip.vehicleId, vehicleVersion: currentVehicle.version, spotId, fuelLevel, actorName: employee?.name ?? "共用端末" }, "返却を登録しました。車両は利用可能です");
    if (ok) setUndoReturn({ tripId: trip.id, vehicleId: trip.vehicleId, vehicleName: trip.vehicle.name, returnedBy: employee?.id ?? trip.employeeId, expiresAt: Date.now() + UNDO_RETURN_SECONDS * 1000 });
    if (ok && origin && destination && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setReturnAnimation({ id: Date.now(), vehicleName: trip.vehicle.name, color: trip.vehicle.color, startX: origin.left + origin.width / 2, startY: origin.top + origin.height / 2, endX: destination.left + destination.width / 2, endY: destination.top + destination.height / 2 });
    }
    if (ok) finishKioskCheck();
    return ok;
  };
  const undoLastReturn = async () => {
    if (!undoReturn) return;
    const ok = await mutate({ action: "undoReturn", tripId: undoReturn.tripId, vehicleId: undoReturn.vehicleId, actorName: employee?.name ?? "共用端末" }, `${undoReturn.vehicleName}の返却を取り消し、利用中へ戻しました`);
    if (ok) setUndoReturn(null);
  };
  // 各自のPCでは「この端末の利用者」として残し、共用端末では社員証で確認した人を操作が終わるまでだけ持つ。
  const selectEmployee = (person: Employee) => {
    // 共用端末で別の人が社員証をかざしたり選んだりしたら、前の人の返却取消は出さない。
    if (kiosk && undoReturn && undoReturn.returnedBy !== person.id) setUndoReturn(null);
    setEmployee(person);
    saveEmployee(person, !kiosk);
  };
  // 共用端末で利用開始・予約・返却を終えたら、次の人が前の人のまま操作しないよう確認を破棄する。
  function finishKioskCheck() {
    if (!kiosk) return;
    setEmployee(null);
    clearSavedEmployee();
  }
  const clearEmployee = () => {
    setEmployee(null);
    clearSavedEmployee();
    setToast({ message: "利用者の選択を解除しました", tone: "success" });
  };
  const openVehicleFromNfc = (vehicle: Vehicle) => {
    if (vehicle.status === "MAINTENANCE") { setToast({ message: `${vehicle.name}は整備中のため利用開始できません`, tone: "error", brief: true }); return; }
    const trip = activeTrips.find((item) => item.vehicleId === vehicle.id);
    if (trip && view === "parking") setMapReturnRequest({ tripId: trip.id, nonce: Date.now() });
    else if (trip) openEnd(trip);
    else openStart(vehicle);
  };
  const startReturnFromReceipt = async (tripId: string) => {
    if (view === "parking") {
      if (!activeTrips.some((trip) => trip.id === tripId)) await load(true);
      setMapReturnRequest({ tripId, nonce: Date.now() });
    } else {
      router.push(`/?${new URLSearchParams({ returnTrip: tripId })}`);
    }
  };
  const authenticateEmployee = (person: Employee) => {
    setAuthenticatedAt(Date.now());
    setToast({ message: employee?.id === person.id ? `${person.name}さんで認証済みです` : employee ? `利用者を${person.name}さんに切り替えました` : `${person.name}さんを認証しました`, tone: "success" });
    selectEmployee(person);
  };
  kioskScanHandler.current = async (scan: ScannerEvent) => {
    reportActivity();
    try {
      const result = scan.kind === "nfc" ? await resolveNfcUid(scan.value) : await resolveQrCode(scan.value);
      if (result?.kind === "returnTrip") {
        playNfcSound("success");
        await startReturnFromReceipt(result.id);
        return;
      }
      const person = result?.kind === "employee" ? activeEmployees.find((item) => item.id === result.id) : undefined;
      if (person) { playNfcSound("success"); authenticateEmployee(person); return; }
      const vehicle = result?.kind === "vehicle" ? activeVehicles.find((item) => item.id === result.id) : undefined;
      if (vehicle) { playNfcSound(vehicle.status === "MAINTENANCE" ? "error" : "success"); openVehicleFromNfc(vehicle); return; }
      playNfcSound("error");
      setToast({ message: scan.kind === "nfc" ? `登録されていないカード・タグです（UID ${scan.value}）` : "登録されていないFleetFlow用QRコードです", tone: "error", brief: true });
    } catch (error) { playNfcSound("error"); setToast({ message: error instanceof Error ? error.message : `${scan.kind === "nfc" ? "NFCタグ" : "QRコード"}を確認できませんでした`, tone: "error", brief: true }); }
  };
  return (
    <ParkingGuidanceKioskContext value={kiosk}><div className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <AppHeader view={view} kiosk={kiosk} autoHomeBlocked={dialog !== null || pendingAction} actions={<>
            <HeaderSystemStatus syncState={syncState} lastSuccessfulSync={lastSuccessfulSync} nfcStatus={nfcHealth} qrStatus={qrHealth} showReceiptPrinter={view === "parking"} />
            <HeaderDeviceMode nfcStatus={scannerHealth} />
            <HeaderUserControl nfcStatus={scannerHealth} nfcListening={nfcListening} employeeName={employee?.name ?? null} remainingSeconds={userRemainingSeconds} onPick={() => setDialog("user")} onClear={clearEmployee} />
            <button aria-label="最新情報に更新" aria-busy={refreshing} disabled={refreshing} onClick={() => void load()} className="grid size-11 place-items-center rounded-xl border border-slate-200 bg-white disabled:opacity-50"><RefreshCw className={cn("size-4", refreshing && "animate-spin")} /></button>
      </>} />

      <main className="mx-auto max-w-[1840px] space-y-5 p-4 pb-28 md:p-8">
        {fuelNotice && fuelNotice.kind === "notice" && fuelNotice.notice.displayMode !== "MODAL" && dialog === null && !pendingAction ? <Card role="status" className="mx-auto w-full max-w-3xl border-slate-300 bg-white p-4 shadow-lg"><div className="flex items-start gap-3"><div className="min-w-0 flex-1"><p className="mb-2 text-xs font-black text-slate-500">返却完了・ガソリン残量 {formatFuelLevel(fuelNotice.notice.level)}</p><FuelReturnNoticeMessage key={fuelNotice.operationId} notice={fuelNotice.notice} kiosk={fuelNotice.kiosk} /></div><button type="button" aria-label="返却案内を閉じる" onClick={() => setFuelNotice(null)} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="size-4" /></button></div></Card> : null}
        {/* 配置図では通知を見出しバーの中央に出し、地図の位置がずれないようにする。 */}
        {view !== "parking" ? <>
          {!isOnline ? <Card role="alert" className="flex flex-wrap items-center gap-3 border-amber-300 bg-amber-50 p-3 text-amber-950"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-amber-500 text-white"><AlertTriangle className="size-4" /></span><div className="mr-auto"><p className="text-sm font-black">オフラインです</p><p className="text-xs text-amber-800">表示中の情報は更新されません。接続が戻ると自動的に再同期します。</p></div></Card> : null}
          {syncState === "stale" ? <Card role="alert" className="flex flex-wrap items-center gap-3 border-rose-300 bg-rose-50 p-3 text-rose-950"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-rose-600 text-white"><AlertTriangle className="size-4" /></span><div className="mr-auto min-w-0"><p className="text-sm font-black">自動更新が停止しています</p><p className="text-xs text-rose-800">{lastSuccessfulSync ? `最終更新 ${jpTimeSeconds.format(lastSuccessfulSync)}。前回取得した情報を表示しています。` : "最新情報を取得できていません。"}</p></div><Button variant="danger" disabled={refreshing} onClick={() => void load()}>{refreshing ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}{refreshing ? "再接続中…" : "再接続"}</Button></Card> : null}
          <OperationalAlerts data={data} />
          {undoReturn ? <Card className="flex flex-wrap items-center gap-3 border-amber-300 bg-amber-50 p-3 text-amber-950"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-amber-500 text-white"><AlertTriangle className="size-4" /></span><div className="mr-auto min-w-0"><p className="text-sm font-black">{undoReturn.vehicleName}を返却しました</p><p className="text-xs text-amber-800">間違えた場合は、あと{undoSecondsLeft}秒のうちに取り消せます</p></div><Button variant="secondary" className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100" disabled={pendingAction} onClick={undoLastReturn}>返却を取り消す<span className="tabular-nums text-amber-700">（{undoSecondsLeft}秒）</span></Button><button type="button" aria-label="返却取消の案内を閉じる" onClick={() => setUndoReturn(null)} className="grid size-9 place-items-center rounded-lg text-amber-700 hover:bg-amber-100"><X className="size-4" /></button></Card> : null}
        </> : null}
        {view === "parking" ? <section className="space-y-3 md:-mt-3">
          {setupIncomplete ? <InitialSetupGuide hasEmployees={activeEmployees.length > 0} hasVehicles={activeVehicles.length > 0} /> : null}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm md:px-4">
            <div className="flex min-h-6 flex-1 items-center md:basis-0"><div className="flex items-baseline gap-x-2 whitespace-nowrap"><h2 className="text-sm font-black">社屋隣接駐車場</h2><span aria-live="polite" className="text-xs font-bold text-emerald-700">駐車中 {parkedCount}台</span></div></div>
            <div className="flex min-w-0 flex-wrap items-center justify-center gap-1.5">
              {!isOnline ? <span role="alert" title="接続が戻ると自動的に再同期します" className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold border-amber-300 bg-amber-50 text-amber-950"><AlertTriangle className="size-3.5 shrink-0" />オフライン（表示は更新されません）</span> : null}
              {isOnline && syncState === "stale" ? <span role="alert" className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold border-rose-300 bg-rose-50 text-rose-900"><AlertTriangle className="size-3.5 shrink-0" />自動更新停止{lastSuccessfulSync ? `（最終 ${jpTimeSeconds.format(lastSuccessfulSync)}）` : ""}<button type="button" disabled={refreshing} onClick={() => void load()} className="ml-0.5 inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-white hover:bg-rose-700 disabled:opacity-60">{refreshing ? <LoaderCircle className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}{refreshing ? "再接続中…" : "再接続"}</button></span> : null}
              <OperationalAlerts data={data} compact />
              {undoReturn ? <span title={`間違えた場合は、あと${undoSecondsLeft}秒のうちに取り消せます`} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold border-amber-300 bg-amber-50 text-amber-950">{undoReturn.vehicleName}を返却しました<button type="button" disabled={pendingAction} onClick={undoLastReturn} className="ml-0.5 rounded-full border border-amber-300 bg-white px-2 py-0.5 text-amber-900 hover:bg-amber-100 disabled:opacity-60">取り消す<span className="tabular-nums text-amber-700">（{undoSecondsLeft}秒）</span></button><button type="button" aria-label="返却取消の案内を閉じる" onClick={() => setUndoReturn(null)} className="grid size-5 place-items-center rounded-full text-amber-700 hover:bg-amber-100"><X className="size-3.5" /></button></span> : null}
            </div>
            {/* 左の見出しと幅をそろえ、中央の案内を中央に保つ。 */}<div aria-hidden className="hidden flex-1 md:block md:basis-0" />
          </div>
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_240px]">
            <ParkingMap minionBlocked={dialog !== null || pendingAction || fuelNotice?.notice.displayMode === "MODAL"} selectedVehicleId={parkingVehicleId} setSelectedVehicleId={setParkingVehicleId} data={data} trips={activeTrips} changedVehicleIds={changedVehicleIds} fuelWaveRequest={fuelWaveRequest} fuelThankYou={fuelNotice?.kind === "thankYou" && dialog === null && !pendingAction ? fuelNotice : null} onCloseFuelThankYou={(operationId) => setFuelNotice((current) => current?.operationId === operationId ? null : current)} mutate={mutate} openStart={openStart} openReserve={openReserve} openReturn={openParkingReturn} openFuel={openFuel} openEdit={openEdit} openEnd={openEnd} actorName={employee?.name ?? "共用端末"} currentEmployeeId={employee?.id ?? null} returnRequest={mapReturnRequest} />
          </div>
        </section> : null}

        {view === "timeline" ? <>
          {startContext ? <Card className="flex flex-wrap items-center gap-3 border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><Check className="size-5" /></span>
            <div className="min-w-0 flex-1"><p className="font-black">利用開始を登録しました</p><p className="mt-0.5 text-sm text-emerald-700">{confirmedTrip ? `${confirmedTrip.vehicle.name} ・ ${confirmedTrip.employee.name} ・ ${formatDateTime(confirmedTrip.actualStart ?? confirmedTrip.plannedStart)}〜${formatDateTime(confirmedTrip.plannedEnd)}` : "登録内容がタイムラインに反映されています。"}</p><p className="mt-1 text-xs font-bold text-emerald-800">{stayOnTimeline ? "自動移動を停止しました。続けて予定を修正できます。" : `${autoReturnSeconds ?? 5}秒後に駐車場へ戻ります。画面を操作すると停止します。`}</p></div>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setStayOnTimeline(true)} disabled={stayOnTimeline} className="rounded-xl px-3 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:text-emerald-500">タイムラインに留まる</button><Link href="/" className="rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-bold text-emerald-800 transition hover:bg-emerald-100">今すぐ駐車場へ戻る</Link></div>
          </Card> : null}
          {activeVehicles.length === 0 ? <TimelineEmptyState /> : timelineMode === "chart" ? <Card className="min-w-0 overflow-hidden"><TimelinePanelHeader mode={timelineMode} onChange={setTimelineMode} /><Timeline data={data} openReserve={openReserve} openEdit={openEdit} mutate={mutate} actorName={employee?.name ?? "共用端末"} highlightTripId={confirmedTrip?.id} timelineDate={timelineDate} timelineDays={timelineDays} setTimelineDate={setTimelineDate} setTimelineDays={setTimelineDays} /></Card> : <TimelineList data={data} openEdit={openEdit} mutate={mutate} mode={timelineMode} onChange={setTimelineMode} timelineDate={timelineDate} listDays={timelineListDays} setTimelineDate={setTimelineDate} setListDays={setTimelineListDays} />}
        </> : null}

        {view === "settingsEmployees" || view === "settingsDepartments" || view === "settingsVehicles" || view === "settingsSpots" || view === "settingsData" || view === "settingsSystem" || view === "settingsScanner" || view === "settingsReturnGuidance" || view === "settingsEmergency" ? <div className="w-full min-w-0 space-y-5">
            <PageHeading eyebrow="管理設定" help={SETTINGS_HELP[view]} title={view === "settingsEmployees" ? "社員登録" : view === "settingsDepartments" ? "部署" : view === "settingsVehicles" ? "車両登録" : view === "settingsSpots" ? "駐車区画" : view === "settingsSystem" ? "システム状態" : view === "settingsScanner" ? "機器接続ガイド" : view === "settingsReturnGuidance" ? "案内設定" : view === "settingsEmergency" ? "緊急時" : "データ保存・復元"} description={view === "settingsEmployees" ? "利用者となる社員、社員証のNFCタグ、社員QRを管理します。" : view === "settingsDepartments" ? "社員が所属する部署の追加・名前の変更・並び順を管理します。" : view === "settingsVehicles" ? "利用する社用車、車両のNFCタグ、車両QRを管理します。" : view === "settingsSpots" ? "配置図で区画を選び、区画番号と用途（一時・お客様用・専用・仮置き）を変更します。" : view === "settingsSystem" ? "アプリ、データベース、バックアップ、NFC・QRとレシートプリンターの状態を確認します。" : view === "settingsScanner" ? "NFC・QRリーダーとレシートプリンターの設定・復旧手順を確認できます。" : view === "settingsReturnGuidance" ? "給油と駐車操作のメッセージ・音声を管理します。" : view === "settingsEmergency" ? "システム障害時に手書き運用へ切り替えるための用紙を印刷します。" : "FleetFlowの全データをJSONで保存し、必要なときに一括復元します。"} />
            <SettingsNavigation view={view} />
            {view === "settingsEmergency" ? <EmergencyToolsPanel /> : view === "settingsSystem" ? <SystemStatusPanel system={data.system} syncState={syncState} nfcStatus={nfcHealth} qrStatus={qrHealth} /> : view === "settingsReturnGuidance" ? <GuidanceSettings /> : view === "settingsScanner" ? <ScannerGuide /> : view === "settingsData" ? <DataBackupPanel /> : view === "settingsSpots" ? <SpotRoleSettings data={data} mutate={mutate} /> : view === "settingsDepartments" ? <DepartmentSettings data={data} mutate={mutate} /> : <><div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-xs font-bold text-blue-600">日常管理</p><h3 className="mt-0.5 text-lg font-black">{view === "settingsEmployees" ? "社員情報" : "車両情報"}</h3></div><p className="text-xs text-slate-500">検索・登録・変更をこの一覧から行えます</p></div><SettingsPanelV2 kind={view === "settingsEmployees" ? "employee" : "vehicle"} data={data} mutate={mutate} /></>}
          </div> : null}
      </main>

      {fuelNotice?.kind === "notice" && fuelNotice.notice.displayMode === "MODAL" && dialog === null && !pendingAction ? <FuelReturnNoticeDialog key={fuelNotice.operationId} notice={fuelNotice.notice} kiosk={fuelNotice.kiosk} onClose={() => setFuelNotice(null)} /> : null}
      {dialog === "nfc" && <NfcDialog employees={activeEmployees} vehicles={activeVehicles} onEmployee={(person) => { authenticateEmployee(person); setDialog(null); }} onVehicle={(vehicle) => { setDialog(null); openVehicleFromNfc(vehicle); }} onClose={() => setDialog(null)} />}
      {dialog === "user" && <UserPickerDialog kiosk={kiosk} employees={activeEmployees} currentId={employee?.id ?? null} nfcEnabled={kiosk && nfcAvailable} readerMissing={scannerHealth === "offline" || scannerHealth === "no-reader"} onSelect={(person) => { authenticateEmployee(person); setDialog(null); }} onClose={() => setDialog(null)} />}
      {dialog === "start" && <StartDialog
        key={`${startIntent}:${selectedVehicleId}`}
        intent={startIntent}
        kiosk={kiosk}
        readerMissing={scannerHealth === "offline" || scannerHealth === "no-reader"}
        submitting={pendingAction}
        employees={activeEmployees}
        vehicles={startIntent === "scheduled" ? activeVehicles : available}
        trips={data.trips}
        spots={data.spots}
        initialEmployee={employee?.active ? employee : null}
        initialVehicleId={selectedVehicleId}
        onClose={() => setDialog(null)}
        onSubmit={async (values) => {
          const identifiedEmployee = activeEmployees.find((person) => person.id === values.employeeId);
          const { employeeId, vehicleId, minutes, employeeName, plannedStart } = values;
          const operation = { employeeId, vehicleId, minutes, actorName: employeeName, actorEmployeeId: employeeId };
          let receiptTripId: string | undefined;
          const ok = plannedStart === null
            ? await mutate({ action: "start", ...operation }, "利用を開始しました", (result) => { receiptTripId = result.receiptTripId; })
            : await mutate({ action: "reserve", ...operation, plannedStart }, "予約を登録しました");
          if (!ok) return;
          setParkingVehicleId(null);
          setDialog(null);
          if (!identifiedEmployee) return;
          if (kiosk) finishKioskCheck();
          else if (!employee) selectEmployee(identifiedEmployee);
          if (plannedStart !== null) return;
          if (kiosk && receiptTripId) {
            try {
              await printReturnReceipt(receiptTripId, true);
            } catch (error) {
              setToast({ message: `利用開始は登録済みです。${error instanceof Error && error.name === "Error" ? error.message : "レシートの送信結果を確認できませんでした"}。「利用中」の車両からレシートを再印刷できます。`, tone: "error" });
              return;
            }
          }
          if (view === "timeline") {
            setStayOnTimeline(false);
            setStartContext({ vehicleId, employeeId });
          } else {
            const query = new URLSearchParams({ started: "1", vehicleId, employeeId });
            router.push(`/timeline?${query}`);
          }
        }}
      />}
      {dialog === "end" && returnTrip && <EndDialog submitting={pendingAction} trip={returnTrip} spots={data.spots} initialSpotId={returnSpotId} onChangeSpot={changeReturnSpot ? () => { setDialog(null); changeReturnSpot(); } : undefined} onClose={() => setDialog(null)} onSubmit={async (spotId, fuelLevel) => { const ok = await completeReturn(returnTrip, spotId, fuelLevel); if (ok) setDialog(null); }} />}
      {dialog === "parkingReturn" && returnSpot && <ParkingReturnDialog submitting={pendingAction} spot={returnSpot} spots={data.spots} trips={activeTrips} vehicles={data.vehicles} onClose={() => setDialog(null)} onSubmit={async (trip, fuelLevel) => { const ok = await completeReturn(trip, returnSpot.id, fuelLevel); if (ok) { setDialog(null); setReturnSpot(null); } }} />}
      {dialog === "fuel" && fuelVehicle && <FuelLevelDialog submitting={pendingAction} vehicle={fuelVehicle} onClose={() => setDialog(null)} onSubmit={async (fuelLevel) => { const ok = await mutate({ action: "setFuelLevel", vehicleId: fuelVehicle.id, version: fuelVehicle.version, fuelLevel, actorName: employee?.name ?? "共用端末" }, `${fuelVehicle.name}のガソリン残量を${formatFuelLevel(fuelLevel)}へ変更しました`); if (ok) setDialog(null); }} />}
      {dialog === "edit" && editTrip?.status === "RESERVED" && <EditTripDialog submitting={pendingAction} trip={editTrip} onClose={() => setDialog(null)} onSetPeriod={async (plannedStart, plannedEnd) => { const ok = await mutate({ action: "moveTrip", tripId: editTrip.id, version: editTrip.version, plannedStart, plannedEnd, actorName: employee?.name ?? "共用端末" }, "予約日時を変更しました"); if (ok) setDialog(null); return ok; }} onCancel={async () => { const ok = await mutate({ action: "cancelTrip", tripId: editTrip.id, version: editTrip.version, actorName: employee?.name ?? "共用端末" }, `${editTrip.vehicle.name}の予約を取り消しました`); if (ok) setDialog(null); }} />}
      {returnAnimation ? <ReturnDriveAnimation animation={returnAnimation} onDone={() => setReturnAnimation(null)} /> : null}
      {pendingAction ? <div className="fixed left-0 top-0 z-[80] h-1 w-full overflow-hidden bg-blue-100"><div className="h-full w-1/2 animate-pulse bg-blue-600" /></div> : null}
      {idleWarningSeconds !== null ? <div role="alert" className="fixed bottom-24 left-1/2 z-[75] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 shadow-2xl md:bottom-5"><AlertTriangle className="size-5 shrink-0 text-amber-600" /><div><p className="text-sm font-black">まもなく共用端末をリセットします</p><p className="text-xs text-amber-800">あと{idleWarningSeconds}秒。画面を操作すると継続できます。</p></div></div> : null}
      {toast ? <div role={toast.tone === "error" ? "alert" : "status"} className={cn("fixed bottom-24 left-1/2 z-[70] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white shadow-2xl md:bottom-5", toast.tone === "error" ? "bg-rose-700" : "bg-slate-950")} >{toast.tone === "error" ? <AlertTriangle className="size-4 shrink-0" /> : <Check className="size-4 shrink-0" />}<span className="flex flex-col gap-1"><span>{toast.message}</span>{toast.thanks ? <span className="flex items-center gap-1.5 text-base font-black text-emerald-300"><Fuel className="size-5 shrink-0" />{toast.thanks}</span> : null}</span><button type="button" aria-label={toast.tone === "error" ? "エラー通知を閉じる" : "完了通知を閉じる"} onClick={() => setToast(null)} className="ml-1 grid size-7 shrink-0 place-items-center rounded-lg bg-white/15 hover:bg-white/25"><X className="size-3.5" /></button></div> : null}
      <Navigation view={view} className="fixed inset-x-3 bottom-3 z-40 flex rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-2xl backdrop-blur lg:hidden" />
    </div></ParkingGuidanceKioskContext>
  );
}

function SettingsSectionLoading() {
  return <Card role="status" className="grid min-h-48 place-items-center"><div className="text-center"><LoaderCircle className="mx-auto size-7 animate-spin text-blue-600" /><p className="mt-2 text-sm font-bold text-slate-600">設定を読み込み中</p></div></Card>;
}

const FUEL_NOTICE_AUTO_CLOSE_SECONDS = 7;
const FUEL_THANK_YOU_AUTO_CLOSE_MS = 4_000;
export function FuelThankYouPopup({ state, onClose }: { state: FuelNoticeState; onClose: () => void }) {
  const [minimumTimeElapsed, setMinimumTimeElapsed] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const timer = window.setTimeout(() => setMinimumTimeElapsed(true), FUEL_THANK_YOU_AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => { if (minimumTimeElapsed && !audioPlaying) onCloseRef.current(); }, [audioPlaying, minimumTimeElapsed]);
  return <div className="pointer-events-none absolute inset-x-3 top-3 z-[65] flex justify-center">
    <div role="status" aria-live="polite" className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-[0_18px_48px_-18px_rgba(15,23,42,0.65)] backdrop-blur-sm">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Gift className="size-4" /></span>
      <div className="min-w-0 flex-1"><p className="mb-0.5 text-[11px] font-black text-emerald-700">給油のお礼</p><FuelReturnNoticeMessage notice={state.notice} kiosk={state.kiosk} compact onAudioPlaybackChange={setAudioPlaying} /></div>
      <button type="button" aria-label="給油のお礼を閉じる" onClick={onClose} className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X className="size-4" /></button>
    </div>
  </div>;
}
function FuelReturnNoticeDialog({ notice, kiosk, onClose }: { notice: FuelReturnNotice; kiosk: boolean; onClose: () => void }) {
  const [remaining, setRemaining] = useState(FUEL_NOTICE_AUTO_CLOSE_SECONDS);
  const [pointerPaused, setPointerPaused] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (pointerPaused || remaining === 0) return;
    const timer = window.setTimeout(() => setRemaining((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [pointerPaused, remaining]);
  useEffect(() => { if (remaining === 0 && !audioPlaying && !pointerPaused) onCloseRef.current(); }, [audioPlaying, pointerPaused, remaining]);
  const buttonLabel = remaining > 0 ? `確認しました（あと${remaining}秒）` : audioPlaying ? "音声終了後に閉じます" : "確認しました";
  return <DialogShell title={`返却完了・ガソリン残量 ${formatFuelLevel(notice.level)}`} subtitle="返却時のガソリン残量についてのご案内" onClose={onClose} onPointerPresenceChange={setPointerPaused} onUserInteraction={() => setRemaining(FUEL_NOTICE_AUTO_CLOSE_SECONDS)} footer={<Button className="min-h-12 w-full" onClick={onClose}>{buttonLabel}</Button>}><FuelReturnNoticeMessage notice={notice} kiosk={kiosk} onAudioPlaybackChange={setAudioPlaying} /></DialogShell>;
}

function ReturnDriveAnimation({ animation, onDone }: { animation: ReturnAnimation; onDone: () => void }) {
  const deltaX = animation.endX - animation.startX;
  const deltaY = animation.endY - animation.startY;
  const style = { left: animation.startX - 24, top: animation.startY - 24, "--drive-x": `${deltaX}px`, "--drive-y": `${deltaY}px`, "--drive-mid-x": `${deltaX * 0.5}px`, "--drive-mid-y": `${deltaY * 0.5 - Math.min(56, Math.abs(deltaX) * 0.08 + 20)}px` } as CSSProperties;
  return <div key={animation.id} aria-hidden className="pointer-events-none fixed inset-0 z-[90] overflow-hidden"><div className="return-drive-arrival fixed size-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-emerald-400" style={{ left: animation.endX, top: animation.endY }} /><div className="return-drive-car fixed grid size-12 place-items-center rounded-full border-2 border-white bg-white shadow-2xl" style={style} onAnimationEnd={onDone}><CarFront className="size-7" style={vehicleIconStyle(animation.color)} /><span className="absolute -bottom-5 left-1/2 max-w-24 -translate-x-1/2 truncate rounded-full bg-slate-950/80 px-2 py-0.5 text-[9px] font-black text-white">{animation.vehicleName}</span></div></div>;
}

function Loading({ view }: { view: DashboardView }) { return <div className="min-h-screen bg-[#f4f7fb]"><header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-[1840px] items-center justify-between gap-3 px-4 py-3 md:px-8"><div className="flex items-center gap-3"><div className="grid size-11 place-items-center rounded-2xl bg-blue-600 text-white"><CarFront /></div><div><p className="text-lg font-black">FleetFlow</p><p className="hidden text-xs text-slate-500 sm:block">社用車 利用・駐車管理</p></div></div><Navigation view={view} className="hidden lg:flex" /></div></header><main className="mx-auto max-w-[1840px] space-y-5 p-4 pb-28 md:p-8"><div className="h-7 w-52 animate-pulse rounded-lg bg-slate-200" /><div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white" />)}</div><div className="grid min-h-64 place-items-center rounded-2xl border border-slate-200 bg-white"><div className="text-center"><RefreshCw className="mx-auto size-8 animate-spin text-blue-600" /><p className="mt-3 text-sm font-bold text-slate-600">車両情報を読み込み中</p></div></div></main><Navigation view={view} className="fixed inset-x-3 bottom-3 z-40 flex rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-2xl backdrop-blur lg:hidden" /></div>; }

function InitialLoadError({ view, refreshing, onRetry }: { view: DashboardView; refreshing: boolean; onRetry: () => void }) {
  return <div className="min-h-screen bg-[#f4f7fb]"><header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-[1840px] items-center justify-between gap-3 px-4 py-3 md:px-8"><div className="flex items-center gap-3"><div className="grid size-11 place-items-center rounded-2xl bg-blue-600 text-white"><CarFront /></div><p className="text-lg font-black">FleetFlow</p></div><Navigation view={view} className="hidden lg:flex" /></div></header><main className="grid min-h-[calc(100vh-72px)] place-items-center p-4 pb-28"><Card role="alert" className="w-full max-w-lg p-6 text-center"><span className="mx-auto grid size-12 place-items-center rounded-full bg-rose-100 text-rose-700"><AlertTriangle className="size-6" /></span><h1 className="mt-4 text-xl font-black">FleetFlowに接続できません</h1><p className="mt-2 text-sm leading-6 text-slate-600">Dockerとデータベースの起動状態を確認してください。接続が戻ったら再試行できます。</p><Button className="mt-5 w-full" disabled={refreshing} onClick={onRetry}>{refreshing ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}{refreshing ? "接続中…" : "再接続"}</Button></Card></main><Navigation view={view} className="fixed inset-x-3 bottom-3 z-40 flex rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-2xl backdrop-blur lg:hidden" /></div>;
}

function OperationalAlerts({ data, compact = false }: { data: DashboardData; compact?: boolean }) {
  const now = Date.now();
  const overdue = data.trips.filter((trip) => trip.status === "IN_USE" && new Date(trip.plannedEnd).getTime() < now).length;
  const unlocated = data.vehicles.filter((vehicle) => vehicle.active && vehicle.status === "AVAILABLE" && !vehicle.parkingSpotId).length;
  const backupOld = !data.system.backupLatestAt || now - new Date(data.system.backupLatestAt).getTime() > 26 * 60 * 60_000;
  const verificationOld = !data.system.backupVerifiedAt || now - new Date(data.system.backupVerifiedAt).getTime() > 26 * 60 * 60_000;
  const alerts = [
    overdue ? { label: `返却予定を超過 ${overdue}台`, href: "/" } : null,
    unlocated ? { label: `駐車位置未確定 ${unlocated}台`, href: "/" } : null,
    backupOld || verificationOld ? { label: backupOld ? "DBバックアップを確認できません" : "バックアップ復元確認が古くなっています", href: "/settings/system" } : null,
  ].filter((item): item is { label: string; href: string } => item !== null);
  if (alerts.length === 0) return null;
  if (compact) return <>{alerts.map((alert) => <Link key={alert.label} role="status" href={alert.href} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold border-amber-300 bg-amber-50 text-amber-950 hover:border-amber-500"><AlertTriangle className="size-3.5 shrink-0" />{alert.label}</Link>)}</>;
  return <Card role="status" className="flex flex-wrap items-center gap-2 border-amber-300 bg-amber-50 p-3"><span className="mr-1 inline-flex items-center gap-2 text-sm font-black text-amber-950"><AlertTriangle className="size-4" />確認が必要</span>{alerts.map((alert) => <Link key={alert.label} href={alert.href} className="rounded-full border border-amber-200 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:border-amber-400">{alert.label}</Link>)}</Card>;
}

// 各設定画面から「使い方」ページの該当する説明へ移るための見出しの対応。
const SETTINGS_HELP: Record<"settingsEmployees" | "settingsDepartments" | "settingsVehicles" | "settingsSpots" | "settingsData" | "settingsSystem" | "settingsScanner" | "settingsReturnGuidance" | "settingsEmergency", string> = {
  settingsEmployees: "employee-add",
  settingsDepartments: "departments",
  settingsVehicles: "vehicle-add",
  settingsSpots: "spot-role",
  settingsReturnGuidance: "guidance",
  settingsData: "data",
  settingsEmergency: "emergency",
  settingsSystem: "reader",
  settingsScanner: "reader",
};

function PageHeading({ eyebrow, title, description, help }: { eyebrow: string; title: string; description: string; help?: string }) {
  return <div><p className="text-xs font-bold text-blue-600">{eyebrow}</p><div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-2xl font-black">{title}</h2>{help ? <Link href={`/help#${help}`} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-blue-100 bg-blue-50 px-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100"><BookOpen className="size-3.5" />この画面の使い方</Link> : null}</div><p className="mt-1 text-sm text-slate-500">{description}</p></div>;
}

function InitialSetupGuide({ hasEmployees, hasVehicles }: { hasEmployees: boolean; hasVehicles: boolean }) {
  const steps = [
    { done: hasEmployees, label: "社員を登録", href: "/settings/employees", icon: <UserRound className="size-4" /> },
    { done: hasVehicles, label: "車両を登録", href: "/settings/vehicles", icon: <CarFront className="size-4" /> },
    { done: hasEmployees && hasVehicles, label: "NFC・装備を確認", href: "/settings/vehicles", icon: <Nfc className="size-4" /> },
  ];
  return <Card className="flex flex-wrap items-center gap-3 border-blue-200 bg-blue-50/70 px-4 py-3"><div className="mr-auto min-w-56"><p className="text-sm font-black text-blue-950">最初に利用情報を登録してください</p><p className="text-[11px] text-blue-700">登録後、配置図とタイムラインから日常操作を開始できます。</p></div><ol className="flex flex-wrap gap-2">{steps.map((step, index) => <li key={step.label}><Link href={step.href} className={cn("inline-flex min-h-9 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition", step.done ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-blue-200 bg-white text-blue-800 hover:border-blue-400")}><span className={cn("grid size-5 place-items-center rounded-full text-[10px]", step.done ? "bg-emerald-600 text-white" : "bg-blue-100 text-blue-700")}>{step.done ? <Check className="size-3" /> : index + 1}</span>{step.icon}{step.label}</Link></li>)}</ol></Card>;
}

function TimelineEmptyState() {
  return <Card className="grid min-h-72 place-items-center p-6 text-center"><div><span className="mx-auto grid size-14 place-items-center rounded-2xl bg-blue-50 text-blue-600"><Clock3 className="size-7" /></span><h2 className="mt-4 text-lg font-black">表示する車両がありません</h2><p className="mt-1 text-sm text-slate-500">車両を登録すると、利用予定と現在の利用状況を確認できます。</p><div className="mt-5 flex flex-wrap justify-center gap-2"><Link href="/settings/vehicles" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700"><Plus className="size-4" />車両を登録</Link><Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"><LayoutGrid className="size-4" />駐車場を見る</Link></div></div></Card>;
}

// 返却予定の延長。30分〜3時間と、その日いっぱい（終日＝23:59）まで。次の予約や7日の上限を越える延長は選べない。
// 時間のボタンは選ぶだけで、「延長する」を押したときに確定する。同じボタンをもう一度押すと選択を外す。
// 時間の並び・変更後の時刻・確定ボタンは置き場所が画面ごとに違うので、部品を渡して並べてもらう。
const EXTEND_MINUTES = [30, 60, 120, 180] as const;
type TripExtendParts = { options: ReactNode; preview: ReactNode; confirm: ReactNode };
function TripExtend({ trip, reservations, mutate, actorName, buttonClassName, confirmClassName, children }: { trip: Trip; reservations: Trip[]; mutate: Mutate; actorName: string; buttonClassName?: string; confirmClassName?: string; children: (parts: TripExtendParts) => ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const now = Date.now();
  const current = new Date(trip.plannedEnd).getTime();
  const overdue = current < now;
  const next = nextReservationFor(trip, reservations);
  const limit = Math.min(new Date(trip.plannedStart).getTime() + 7 * 24 * 60 * 60_000, next ? new Date(next.plannedStart).getTime() : Infinity);
  const dayEnd = tokyoDayStart(new Date(now)).getTime() + 86_400_000 - 60_000;
  const options = [
    ...EXTEND_MINUTES.map((minutes) => ({ key: String(minutes), label: formatMinutes(minutes), minutes, end: extendedEnd(trip, minutes, now), title: overdue ? `返却予定を今から${formatMinutes(minutes)}後にする` : `返却予定を${formatMinutes(minutes)}延長` })),
    { key: "day", label: "終日", minutes: undefined, end: dayEnd, title: `返却予定を今日の${formatTime(new Date(dayEnd))}にする` },
  ].map((option) => ({ ...option, disabled: option.end <= Math.max(current, now) || option.end > limit }));
  const selected = options.find((option) => option.key === selectedKey && !option.disabled);
  const confirm = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const ok = await mutate(selected.minutes && !overdue ? { action: "adjustTrip", tripId: trip.id, version: trip.version, minutes: selected.minutes, actorName } : { action: "setTripEnd", tripId: trip.id, version: trip.version, plannedEnd: new Date(selected.end).toISOString(), actorName }, `${trip.vehicle.name}の返却予定を${formatDateTime(new Date(selected.end))}に延長しました`);
      if (ok) setSelectedKey(null);
    } finally { setBusy(false); }
  };
  const added = selected ? Math.round((selected.end - Math.max(current, now)) / 60_000) : 0;
  return children({
    options: <div role="group" aria-label="延長する時間" className="flex items-center gap-1.5"><span className="w-8 shrink-0 text-[11px] font-bold text-slate-500">{overdue ? "今から" : "延長"}</span><div className="grid min-w-0 flex-1 grid-cols-5 gap-1">{options.map((option) => { const active = option.key === selected?.key; return <Button key={option.key} variant="ghost" aria-pressed={active} className={cn("whitespace-nowrap px-0", buttonClassName, active && "border-blue-600 bg-blue-50 text-blue-700 ring-2 ring-blue-200 hover:bg-blue-50")} title={option.title} disabled={busy || option.disabled} onClick={() => setSelectedKey(active ? null : option.key)}>{option.label}</Button>; })}</div></div>,
    preview: selected ? <p aria-live="polite" className="text-xs font-bold leading-tight text-slate-500"><span className="whitespace-nowrap">変更後 <b className="text-sm font-black tabular-nums text-blue-700">{formatShortTime(new Date(selected.end), new Date(now))}</b></span><span className="whitespace-nowrap tabular-nums">（{overdue ? "今から" : "＋"}{formatMinutes(added)}）</span></p> : <p className="whitespace-nowrap text-xs text-slate-400">時間を選んでください</p>,
    confirm: <Button variant="ghost" className={cn("gap-1 text-xs", confirmClassName)} disabled={busy || !selected} title={selected ? `返却予定を${formatDateTime(new Date(selected.end))}にする` : "先に延長する時間を選んでください"} onClick={() => void confirm()}><Clock3 className="size-3.5" />{busy ? "延長中…" : "延長する"}</Button>,
  });
}

// 利用中の車の詳細。駐車場の配置図とタイムラインの利用中の帯から開く。置き場所は画面ごとに className で変える。
function ActiveTripPopover({ trip, reservations, mutate, actorName, onReturn, onClose, className }: { trip: Trip; reservations: Trip[]; mutate: Mutate; actorName: string; onReturn: () => void; onClose: () => void; className?: string }) {
  const [printing, setPrinting] = useState(false);
  const [printMessage, setPrintMessage] = useState("");
  const reprint = async () => {
    setPrinting(true);
    setPrintMessage("");
    try {
      await printReturnReceipt(trip.id);
      setPrintMessage("レシートを印刷キューに送りました");
    } catch (error) {
      setPrintMessage(error instanceof Error && error.name === "Error" ? error.message : "プリンター連携を確認してください");
    } finally { setPrinting(false); }
  };
  const now = Date.now();
  const end = new Date(trip.plannedEnd).getTime();
  const overdue = end < now;
  const next = nextReservationFor(trip, reservations);
  // 次の予約までの残り。超過中は今からの残り時間で見る。1時間を切ったら目立たせる。
  const gap = next ? Math.floor((new Date(next.plannedStart).getTime() - Math.max(end, now)) / 60_000) : null;
  const tight = gap !== null && gap < 60;
  return <div role="region" aria-label={`${trip.vehicle.name}の利用状況`} className={cn("absolute inset-x-2 bottom-2 z-30 mx-auto w-auto max-w-2xl rounded-2xl border border-slate-300 bg-white p-3 shadow-[0_18px_48px_-18px_rgba(15,23,42,0.55)] ring-1 ring-white/80", className)}>
    <div className="flex min-w-0 items-center gap-3 pr-9">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50"><CarFront className="size-5" style={vehicleIconStyle(trip.vehicle.color)} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5"><VehicleCodeBadge code={trip.vehicle.code} /><b className="truncate text-sm text-slate-900">{trip.vehicle.name}</b><span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-700">利用中</span></div>
        <p className="mt-0.5 truncate text-[11px] font-bold text-slate-500">利用者：{trip.employee.name}<span aria-hidden="true"> ・ </span>{trip.vehicle.plateNumber}</p>
      </div>
      <Button className="min-h-11 shrink-0 gap-1.5 px-4 text-sm" onClick={onReturn}><LogOut className="size-4" />返却する</Button>
    </div>
    <TripExtend key={trip.id} trip={trip} reservations={reservations} mutate={mutate} actorName={actorName} buttonClassName="min-h-10 text-xs" confirmClassName="min-h-10 shrink-0 gap-1.5 px-4 text-xs">
      {({ options, preview, confirm }) => <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
        <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[10px] font-bold text-slate-500">返却予定</span>
          <strong className={cn("text-sm font-black tabular-nums text-slate-800", overdue && "text-rose-700")}>{formatDateTime(trip.plannedEnd)}</strong>
          {overdue ? <span className="rounded-full border border-rose-200 bg-white px-2 py-0.5 text-[10px] font-black text-rose-700">予定を超過</span> : null}
          <span className="ml-auto text-[10px] text-slate-400">延長する時間を選択</span>
        </div>
        {next && gap !== null ? <p className={cn("mb-2 flex items-center gap-1 text-[11px] font-bold", tight ? "rounded-lg bg-amber-100 px-2 py-1 text-amber-900" : "text-slate-500")}><CalendarClock className="size-3.5 shrink-0" /><span className="truncate">次の予約 {formatDateTime(next.plannedStart)} {next.employee.name}{tight ? gap <= 0 ? "（次の予約と重複）" : `（次まで${formatMinutes(gap)}）` : ""}</span></p> : null}
        {options}
        <div className="mt-2 flex min-h-10 items-center justify-between gap-3 border-t border-slate-200 pt-2">
          <div className="min-w-0 flex-1 text-left">{preview}</div>
          {confirm}
        </div>
      </div>}
    </TripExtend>
    {trip.hasReturnReceipt ? <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button type="button" variant="ghost" className="text-xs" disabled={printing} onClick={() => void reprint()}><Printer className="size-4" />{printing ? "送信中…" : "レシートを再印刷"}</Button>
      {printMessage ? <p role="status" className="text-xs text-slate-700">{printMessage}</p> : null}
    </div> : null}
    <button type="button" aria-label="利用状況を閉じる" onClick={onClose} className="absolute right-2 top-2 grid size-8 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"><X className="size-4" /></button>
  </div>;
}

// 車検・修理で外出中の車の詳細。利用中の車（ActiveTripPopover）と同じ形で、車検終了と戻り予定の延長を出す。
// 延長の時間は選ぶだけで、「延長する」を押したときに確定する。日時の指定と備考は「設定 → 車両登録」の「整備」で直す。
// 駐車場とタイムラインの車検中の帯から開く。置き場所は画面ごとに className で変える。
const OFF_SITE_EXTEND_OPTIONS = [{ label: "半日", hours: 12 }, { label: "1日", hours: 24 }, { label: "2日", hours: 48 }] as const;
export function OffSiteMaintenancePopover({ maintenance, vehicle, reservations, mutate, onReturn, onClose, className }: { maintenance: VehicleMaintenance; vehicle: Vehicle; reservations: Trip[]; mutate: Mutate; onReturn: () => void; onClose: () => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [selectedHours, setSelectedHours] = useState<number | null>(null);
  const now = Date.now();
  const current = maintenance.plannedEnd ? new Date(maintenance.plannedEnd).getTime() : null;
  const overdue = current !== null && current < now;
  // 戻り予定を過ぎている・未定のときは今から延ばす。
  const fromNow = current === null || overdue;
  const base = fromNow ? now : current;
  // 次の予約と重なる延長は選べない（保存時にもサーバーで確かめる）。
  const next = reservations.filter((trip) => trip.vehicleId === vehicle.id && trip.status === "RESERVED" && new Date(trip.plannedStart).getTime() > now).sort((a, b) => a.plannedStart.localeCompare(b.plannedStart))[0];
  const options = OFF_SITE_EXTEND_OPTIONS.map((option) => {
    const end = Math.floor((base + option.hours * 3_600_000) / 60_000) * 60_000;
    return { ...option, end, disabled: !!next && end > new Date(next.plannedStart).getTime() };
  });
  const selected = options.find((option) => option.hours === selectedHours && !option.disabled);
  const confirm = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      if (await mutate({ action: "updateMaintenance", maintenanceId: maintenance.id, version: maintenance.version, note: maintenance.note, plannedEnd: new Date(selected.end).toISOString() }, `${vehicle.name}の戻り予定を${formatMaintenanceTime(new Date(selected.end))}に延長しました`)) setSelectedHours(null);
    } finally { setBusy(false); }
  };
  return <div role="region" aria-label={`${vehicle.name}の車検・整備状況`} className={cn("absolute inset-x-2 bottom-2 z-30 mx-auto w-auto max-w-2xl rounded-2xl border border-slate-300 bg-white p-3 shadow-[0_18px_48px_-18px_rgba(15,23,42,0.55)] ring-1 ring-white/80", className)}>
    <div className="flex min-w-0 items-center gap-3 pr-9">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50"><CarFront className="size-5" style={vehicleIconStyle(vehicle.color)} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5"><VehicleCodeBadge code={vehicle.code} /><b className="truncate text-sm text-slate-900">{vehicle.name}</b><span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-800">{MAINTENANCE_KIND_SHORT_LABELS.OFF_SITE}</span></div>
        <p className="mt-0.5 truncate text-[11px] font-bold text-slate-500">外出 {formatMaintenanceTime(maintenance.actualStart ?? maintenance.plannedStart)}<span aria-hidden="true"> ・ </span>{vehicle.plateNumber}{maintenance.note ? <><span aria-hidden="true"> ・ </span>{maintenance.note}</> : null}</p>
      </div>
      <Button className="min-h-11 shrink-0 gap-1.5 px-4 text-sm" onClick={onReturn}><Check className="size-4" />車検を終了</Button>
    </div>
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
      <div className="mb-2 flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[10px] font-bold text-slate-500">戻り予定</span>
        <strong className={cn("text-sm font-black tabular-nums text-slate-800", overdue && "text-rose-700")}>{maintenance.plannedEnd ? formatMaintenanceTime(maintenance.plannedEnd) : "未定"}</strong>
        {overdue ? <span className="rounded-full border border-rose-200 bg-white px-2 py-0.5 text-[10px] font-black text-rose-700">予定を超過</span> : null}
      </div>
      <div role="group" aria-label="延長する時間" className="flex items-center gap-1.5"><span className="w-8 shrink-0 text-[11px] font-bold text-slate-500">{fromNow ? "今から" : "延長"}</span><div className="grid min-w-0 flex-1 grid-cols-3 gap-1">{options.map((option) => { const active = option.hours === selected?.hours; return <Button key={option.hours} variant="ghost" aria-pressed={active} className={cn("min-h-10 whitespace-nowrap px-0 text-xs", active && "border-blue-600 bg-blue-50 text-blue-700 ring-2 ring-blue-200 hover:bg-blue-50")} title={option.disabled ? "次の予約と重なるため選べません" : `戻り予定を${formatMaintenanceTime(new Date(option.end))}にする`} disabled={busy || option.disabled} onClick={() => setSelectedHours(active ? null : option.hours)}>{option.label}</Button>; })}</div></div>
      <div className="mt-2 flex min-h-10 items-center justify-between gap-3 border-t border-slate-200 pt-2">
        <div className="min-w-0 flex-1 text-left">{selected ? <p aria-live="polite" className="text-xs font-bold leading-tight text-slate-500"><span className="whitespace-nowrap">変更後 <b className="text-sm font-black tabular-nums text-blue-700">{formatMaintenanceTime(new Date(selected.end))}</b></span><span className="whitespace-nowrap">（{fromNow ? "今から" : "＋"}{selected.label}）</span></p> : <p className="whitespace-nowrap text-xs text-slate-400">時間を選んでください</p>}</div>
        <Button variant="ghost" className="min-h-10 shrink-0 gap-1.5 px-4 text-xs" disabled={busy || !selected} title={selected ? `戻り予定を${formatMaintenanceTime(new Date(selected.end))}にする` : "先に延長する時間を選んでください"} onClick={() => void confirm()}><Clock3 className="size-3.5" />{busy ? "延長中…" : "延長する"}</Button>
      </div>
      <div className="mt-2 border-t border-slate-200 pt-2 text-right"><Link href={`/settings/vehicles?maintenanceVehicleId=${encodeURIComponent(vehicle.id)}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold text-slate-600 transition hover:bg-white hover:text-blue-700"><Clock3 className="size-3.5" />日時・備考を細かく変更</Link></div>
    </div>
    <button type="button" aria-label="車検・整備状況を閉じる" onClick={onClose} className="absolute right-2 top-2 grid size-8 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"><X className="size-4" /></button>
  </div>;
}

// 車検予約は日常画面では概要と当日の開始だけを扱い、細かな日時・備考は管理設定へ分離する。
// 駐車場とタイムラインの予定の帯から開く。置き場所は画面ごとに className で変える。
export function ScheduledMaintenancePopover({ maintenance, vehicle, now, onStart, onClose, className }: { maintenance: VehicleMaintenance; vehicle: Vehicle; now: number; onStart: () => void; onClose: () => void; className?: string }) {
  const due = canSendOutMaintenance(maintenance, now);
  const canStart = due && vehicle.status === "AVAILABLE";
  const startLabel = maintenance.kind === "OFF_SITE" ? "車検を開始" : "整備を開始";
  return <div role="region" aria-label={`${vehicle.name}の車検・整備予定`} className={cn("absolute inset-x-2 bottom-2 z-30 mx-auto w-auto max-w-2xl rounded-2xl border border-slate-300 bg-white p-3 shadow-[0_18px_48px_-18px_rgba(15,23,42,0.55)] ring-1 ring-white/80", className)}>
    <div className="flex min-w-0 items-center gap-3 pr-9">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50"><CarFront className="size-5" style={vehicleIconStyle(vehicle.color)} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5"><VehicleCodeBadge code={vehicle.code} /><b className="truncate text-sm text-slate-900">{vehicle.name}</b><span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-black text-slate-700">{MAINTENANCE_KIND_LABELS[maintenance.kind]}</span></div>
        <p className="mt-0.5 truncate text-[11px] font-bold text-slate-500">{vehicle.plateNumber}{maintenance.note ? <><span aria-hidden="true"> ・ </span>{maintenance.note}</> : null}</p>
      </div>
      {due ? <Button className="min-h-11 shrink-0 gap-1.5 px-4 text-sm" disabled={!canStart} title={canStart ? startLabel : "利用中または整備中のため開始できません"} onClick={onStart}><Wrench className="size-4" />{startLabel}</Button> : null}
    </div>
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
      <dl className="grid gap-2 sm:grid-cols-2">
        <div><dt className="text-[10px] font-bold text-slate-500">開始予定</dt><dd className="mt-0.5 text-sm font-black tabular-nums text-slate-800">{formatMaintenanceTime(maintenance.plannedStart)}</dd></div>
        <div><dt className="text-[10px] font-bold text-slate-500">戻り予定</dt><dd className="mt-0.5 text-sm font-black tabular-nums text-slate-800">{maintenance.plannedEnd ? formatMaintenanceTime(maintenance.plannedEnd) : "未定"}</dd></div>
      </dl>
      <div className="mt-2 flex min-h-9 items-center justify-between gap-3 border-t border-slate-200 pt-2">
        <p className="text-xs font-bold text-slate-500">{due ? (canStart ? "開始できます" : "車両の状態を確認してください") : "開始日までは予定の確認・変更ができます"}</p>
        <Link href={`/settings/vehicles?maintenanceVehicleId=${encodeURIComponent(vehicle.id)}&maintenancePlanId=${encodeURIComponent(maintenance.id)}`} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-bold text-slate-600 transition hover:bg-white hover:text-blue-700"><Clock3 className="size-3.5" />日時・備考を細かく変更</Link>
      </div>
    </div>
    <button type="button" aria-label="車検・整備予定を閉じる" onClick={onClose} className="absolute right-2 top-2 grid size-8 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"><X className="size-4" /></button>
  </div>;
}

function Legend({ color, label }: { color: string; label: string }) { return <span className="flex items-center gap-1.5"><i className={cn("size-2 rounded-full", color)} />{label}</span>; }
function VehicleCodeBadge({ code }: { code: string }) { return <span className="shrink-0 rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[9px] font-black tracking-wide text-slate-600">{code}</span>; }
function Empty({ label }: { label: string }) { return <div className="rounded-2xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-400">{label}</div>; }

function ViewSwitch<T extends string>({ value, onChange, first, second, compact = false }: { value: T; onChange: (value: T) => void; first: { value: T; label: string; icon: ReactNode }; second: { value: T; label: string; icon: ReactNode }; compact?: boolean }) {
  return <div className="inline-flex w-fit rounded-xl border border-slate-200 bg-white p-1 shadow-sm">{[first, second].map((item) => <button key={item.value} type="button" onClick={() => onChange(item.value)} aria-pressed={value === item.value} className={cn("inline-flex items-center gap-2 rounded-lg font-bold transition", compact ? "min-h-7 px-2.5 text-xs" : "min-h-10 px-4 text-sm", value === item.value ? "bg-slate-900 text-white shadow-sm" : "text-slate-500 hover:bg-slate-50")} >{item.icon}{item.label}</button>)}</div>;
}

function TimelinePanelHeader({ mode, onChange }: { mode: "chart" | "list"; onChange: (mode: "chart" | "list") => void }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-2.5"><ViewSwitch value={mode} onChange={onChange} first={{ value: "chart", label: "タイムライン", icon: <Clock3 className="size-4" /> }} second={{ value: "list", label: "予定一覧", icon: <List className="size-4" /> }} compact /><p className="mr-auto text-xs text-slate-500">{mode === "chart" ? "予約をクリックして日時を変更（保存前に確認できます）" : "利用予約と車検予定を日時順に確認できます"}</p>{mode === "chart" ? <div className="flex shrink-0 gap-3 text-xs"><Legend color="bg-blue-500" label="利用中" /><Legend color="bg-violet-500" label="予約" /><Legend color="bg-slate-400" label="完了" /><Legend color="bg-amber-400" label="車検" /></div> : null}</div>;
}

// タイムライン本体は細かな時刻を確認するため、1日・3日に絞る。
function TimelineDateNav({ timelineDate, timelineDays, setTimelineDate, setTimelineDays, children }: { timelineDate: Date; timelineDays: 1 | 3; setTimelineDate: React.Dispatch<React.SetStateAction<Date>>; setTimelineDays: React.Dispatch<React.SetStateAction<1 | 3>>; children?: ReactNode }) {
  const moveDay = (amount: number) => setTimelineDate((current) => new Date(current.getTime() + amount * 24 * 60 * 60_000));
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 p-3">
    <div className="flex items-center gap-1"><button aria-label="前日" onClick={() => moveDay(-1)} className="grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><ChevronLeft className="size-4" /></button><button onClick={() => setTimelineDate(tokyoDayStart())} className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50">今日</button><button aria-label="翌日" onClick={() => moveDay(1)} className="grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><ChevronRight className="size-4" /></button><span className="ml-2 text-sm font-black">{jpShortDate.format(timelineDate)}{timelineDays === 3 ? `〜${jpShortDate.format(new Date(timelineDate.getTime() + 2 * 24 * 60 * 60_000))}` : ""}</span></div>
    <div className="flex items-center gap-2">{children}<div className="flex rounded-xl bg-slate-200 p-1"><button onClick={() => setTimelineDays(1)} className={cn("min-h-8 rounded-lg px-3 text-xs font-bold", timelineDays === 1 ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}>1日</button><button onClick={() => setTimelineDays(3)} className={cn("min-h-8 rounded-lg px-3 text-xs font-bold", timelineDays === 3 ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}>3日</button></div></div>
  </div>;
}

type ScheduleListDays = 7 | 30 | 90;

// 予定一覧は車検を早めに把握できるよう、タイムラインより長い期間を表示する。
function ScheduleListDateNav({ timelineDate, listDays, setTimelineDate, setListDays }: { timelineDate: Date; listDays: ScheduleListDays; setTimelineDate: React.Dispatch<React.SetStateAction<Date>>; setListDays: React.Dispatch<React.SetStateAction<ScheduleListDays>> }) {
  const moveDay = (amount: number) => setTimelineDate((current) => new Date(current.getTime() + amount * 24 * 60 * 60_000));
  const end = new Date(timelineDate.getTime() + (listDays - 1) * 24 * 60 * 60_000);
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 p-3">
    <div className="flex items-center gap-1"><button aria-label="前日" onClick={() => moveDay(-1)} className="grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><ChevronLeft className="size-4" /></button><button onClick={() => setTimelineDate(tokyoDayStart())} className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50">今日から</button><button aria-label="翌日" onClick={() => moveDay(1)} className="grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><ChevronRight className="size-4" /></button><span className="ml-2 text-sm font-black">{jpShortDate.format(timelineDate)}〜{jpShortDate.format(end)}</span></div>
    <div className="flex rounded-xl bg-slate-200 p-1">{([7, 30, 90] as const).map((days) => <button key={days} type="button" onClick={() => setListDays(days)} aria-pressed={listDays === days} className={cn("min-h-8 rounded-lg px-3 text-xs font-bold", listDays === days ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}>{days}日</button>)}</div>
  </div>;
}

type OffSiteEntry = { maintenance: VehicleMaintenance; vehicle: Vehicle; spotCode: string | null };
// 配置図の右に常時表示する利用中の車両。タップで詳細を開き、配置図の空き区画へドラッグすると返却できる。
// 車検・修理で外出中の車両は「まもなく利用予定」の下に同じ形で並べ、タップで利用中と同じ形の詳細（返却・延長）を開く（空き区画へドラッグすると返却）。
// 「後で設定」で登録した車など位置未設定の車両も並べ、タップで置く区画を選ぶ（空き区画へドラッグも可）。
// 位置未設定でも利用開始はできるため、その場で利用開始もできる。
function ActiveVehicleSidebar({ trips, reservationPanel, maintenancePanel, maintenancePlannedCount, maintenanceNeedsAttention, mineEmployeeId, offSite, unplaced, selectedTripId, selectedOffSiteId, returningTripId, returningMaintenanceId, placingVehicleId, onSelect, onSelectOffSite, onPlace, onStart, onDragStart, onDragEnd, onDragOffSiteStart, onDragOffSiteEnd }: { trips: Trip[]; reservationPanel: ReactNode; maintenancePanel: ReactNode; maintenancePlannedCount: number; maintenanceNeedsAttention: boolean; mineEmployeeId: string | null; offSite: OffSiteEntry[]; unplaced: Vehicle[]; selectedTripId: string | null; selectedOffSiteId: string | null; returningTripId: string | null; returningMaintenanceId: string | null; placingVehicleId: string | null; onSelect: (trip: Trip) => void; onSelectOffSite: (maintenance: VehicleMaintenance) => void; onPlace: (vehicle: Vehicle) => void; onStart: (vehicle: Vehicle) => void; onDragStart: (trip: Trip) => void; onDragEnd: () => void; onDragOffSiteStart: (maintenance: VehicleMaintenance) => void; onDragOffSiteEnd: () => void }) {
  const [showAll, setShowAll] = useState(false);
  const [maintenanceOpen, setMaintenanceOpen] = useState(maintenanceNeedsAttention);
  const now = Date.now();
  // 選んでいる利用者の車両を一番上に出し、あとは返却予定が近い順（超過は上）に並べる。
  const isMine = (trip: Trip) => mineEmployeeId !== null && trip.employeeId === mineEmployeeId;
  const inUse = [...trips].sort((a, b) => Number(isMine(b)) - Number(isMine(a)) || a.plannedEnd.localeCompare(b.plannedEnd));
  return <><Card className="overflow-hidden lg:relative">
    <div className="flex flex-col lg:absolute lg:inset-0">
      <div className="flex items-center gap-1.5 border-b border-slate-100 px-3 py-2"><h3 className="mr-auto whitespace-nowrap text-xs font-black">利用中の車両</h3>{trips.length > 6 ? <button type="button" onClick={() => setShowAll(true)} className="inline-flex min-h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[10px] font-black text-slate-600 transition hover:bg-slate-100 hover:text-slate-900" title="利用中の車両を大きな一覧で表示"><LayoutGrid className="size-3.5" />拡大</button> : null}<span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-black text-blue-700">{trips.length}台</span></div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {trips.length === 0 ? <p className="px-3 py-6 text-center text-xs text-slate-400">現在利用中の車両はありません</p> : <ul className="divide-y divide-slate-100">{inUse.map((trip) => {
        const overdue = new Date(trip.plannedEnd).getTime() < now;
        const mine = isMine(trip);
        return <li key={trip.id}><button type="button" draggable data-active-trip-id={trip.id} aria-pressed={trip.id === selectedTripId} title={`${trip.vehicle.name}の詳細を表示（空き区画へドラッグすると返却）`} onClick={() => onSelect(trip)} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", trip.vehicle.name); onDragStart(trip); }} onDragEnd={onDragEnd} className={cn("flex w-full cursor-grab items-center gap-2 px-3 py-2 text-left transition hover:bg-slate-50 active:cursor-grabbing", overdue && "bg-rose-50/70", mine && "border-l-4 border-blue-500 bg-blue-50/50 pl-2", (trip.id === selectedTripId || trip.id === returningTripId) && "bg-blue-50 ring-2 ring-inset ring-blue-300")}>
          <CarFront className="size-4 shrink-0" style={vehicleIconStyle(trip.vehicle.color)} />
          <div className="min-w-0 flex-1"><p className="flex min-w-0 items-center gap-1.5 text-xs font-black"><VehicleCodeBadge code={trip.vehicle.code} /><span className="truncate">{trip.vehicle.name}</span>{mine ? <span className="shrink-0 rounded bg-blue-600 px-1 py-0.5 text-[9px] font-black text-white">あなたの利用</span> : null}</p><p className="truncate text-[10px] text-slate-500">{trip.employee.name} ・ <span className={cn(overdue && "font-black text-rose-700")}>{formatTime(trip.plannedEnd)}{overdue ? " 超過" : "まで"}</span></p></div>
          <GripVertical aria-hidden className="size-4 shrink-0 text-slate-300" />
        </button></li>;
      })}</ul>}
      {unplaced.length ? <section id="unplaced-vehicles" aria-label="位置未設定"><div className="flex items-center gap-2 border-y border-slate-200 bg-slate-50 px-3 py-1.5"><h3 className="text-xs font-black text-slate-700">位置未設定</h3><span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-black text-slate-700">{unplaced.length}台</span><span className="ml-auto text-[10px] font-bold text-slate-400">タップで区画を選ぶ</span></div><ul className="divide-y divide-slate-100">{unplaced.map((vehicle) => {
        const placing = vehicle.id === placingVehicleId;
        // 長い車名も2行まで出す。利用開始は小さなアイコンにして、行全体を「置く」操作にする。
        return <li key={vehicle.id} className={cn("flex items-center gap-1 pr-2 transition", placing && "bg-blue-50 ring-2 ring-inset ring-blue-300")}><button type="button" draggable aria-pressed={placing} title={`${vehicle.name}を置く区画を選ぶ（空き区画へドラッグも可）`} onClick={() => onPlace(vehicle)} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", vehicle.name); onPlace(vehicle); }} className="flex min-w-0 flex-1 cursor-grab items-center gap-2 py-2 pl-3 text-left hover:bg-slate-50 active:cursor-grabbing">
          <CarFront className="size-4 shrink-0" style={vehicleIconStyle(vehicle.color)} />
          <div className="min-w-0 flex-1"><p className="line-clamp-2 break-words text-xs font-black leading-snug">{vehicle.name}</p>{placing ? <p className="text-[10px] font-black text-blue-700">置く区画をタップ</p> : <p className="truncate text-[10px] text-slate-500">{vehicle.code} ・ {vehicle.plateNumber}</p>}</div>
        </button><button type="button" title={`${vehicle.name}の利用を開始`} aria-label={`${vehicle.name}の利用を開始`} onClick={() => onStart(vehicle)} className="grid size-8 shrink-0 place-items-center rounded-lg text-blue-600 hover:bg-blue-50"><Play className="size-4 fill-current" /></button></li>;
      })}</ul></section> : null}
      {reservationPanel}
      {offSite.length + maintenancePlannedCount > 0 ? <section aria-label="車検中"><button type="button" aria-expanded={maintenanceOpen} onClick={() => setMaintenanceOpen((open) => !open)} className={cn("flex min-h-10 w-full items-center gap-2 border-y border-slate-100 px-3 py-2 text-left transition hover:bg-slate-50", maintenanceNeedsAttention && "bg-amber-50/50")}><Wrench className={cn("size-3.5 shrink-0 text-slate-500", maintenanceNeedsAttention && "text-amber-700")} /><span className="mr-auto text-xs font-black text-slate-800">車検中</span>{offSite.length ? <span className="whitespace-nowrap text-[10px] font-bold text-slate-500">外出中 {offSite.length}</span> : null}{maintenancePlannedCount ? <span className="whitespace-nowrap text-[10px] font-bold text-slate-500">予定 {maintenancePlannedCount}</span> : null}{maintenanceOpen ? <ChevronUp className="size-3.5 shrink-0 text-slate-400" /> : <ChevronDown className="size-3.5 shrink-0 text-slate-400" />}</button>{maintenanceOpen ? <div>{offSite.length ? <section aria-label="車検で外出中"><div className="border-b border-slate-100 bg-slate-50/70 px-3 py-1.5 text-[10px] font-black text-slate-500">現在外出中</div><ul className="divide-y divide-slate-100">{offSite.map(({ maintenance, vehicle, spotCode }) => {
        const overdue = !!maintenance.plannedEnd && new Date(maintenance.plannedEnd).getTime() < now;
        // 利用中の車両と同じ形。タップで返却・延長の詳細を開き、空き区画へドラッグするとその区画への返却を開く。
        return <li key={maintenance.id}><button type="button" draggable data-off-site-vehicle-id={vehicle.id} aria-pressed={maintenance.id === selectedOffSiteId || maintenance.id === returningMaintenanceId} title={`${vehicle.name}の詳細を表示（空き区画へドラッグすると返却）`} onClick={() => onSelectOffSite(maintenance)} onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", vehicle.name); onDragOffSiteStart(maintenance); }} onDragEnd={onDragOffSiteEnd} className={cn("flex w-full cursor-grab items-center gap-2 px-3 py-2 text-left transition hover:bg-slate-50 active:cursor-grabbing", overdue && "bg-rose-50/70", (maintenance.id === selectedOffSiteId || maintenance.id === returningMaintenanceId) && "bg-blue-50 ring-2 ring-inset ring-blue-300")}>
          <CarFront className="size-4 shrink-0" style={vehicleIconStyle(vehicle.color)} />
          <div className="min-w-0 flex-1"><p className="flex min-w-0 items-center gap-1.5 text-xs font-black"><VehicleCodeBadge code={vehicle.code} /><span className="truncate">{vehicle.name}</span></p><p className="truncate text-[10px] text-slate-500"><span className={cn(overdue && "font-black text-rose-700")}>{maintenance.plannedEnd ? `${formatMaintenanceTime(maintenance.plannedEnd)}${overdue ? " 予定超過" : " 戻り予定"}` : "戻り予定 未定"}</span>{spotCode ? ` ・ ${spotCode}確保` : ""}{maintenance.note ? ` ・ ${maintenance.note}` : ""}</p></div>
          <GripVertical aria-hidden className="size-4 shrink-0 text-slate-300" />
        </button></li>;
      })}</ul></section> : null}{maintenancePanel}</div> : null}</section> : null}
      </div>
    </div>
  </Card>{showAll ? <ActiveVehiclesDialog trips={inUse} mineEmployeeId={mineEmployeeId} onSelect={(trip) => { setShowAll(false); onSelect(trip); }} onClose={() => setShowAll(false)} /> : null}</>;
}

function ActiveVehiclesDialog({ trips, mineEmployeeId, onSelect, onClose }: { trips: Trip[]; mineEmployeeId: string | null; onSelect: (trip: Trip) => void; onClose: () => void }) {
  const now = Date.now();
  return <DialogShell wide title="利用中の車両" subtitle={`${trips.length}台を返却予定が近い順に表示しています。車両を選ぶと、返却や予定延長ができます。`} onClose={onClose}>
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{trips.map((trip) => {
      const overdue = new Date(trip.plannedEnd).getTime() < now;
      const mine = mineEmployeeId !== null && trip.employeeId === mineEmployeeId;
      return <li key={trip.id}><button type="button" onClick={() => onSelect(trip)} className={cn("flex min-h-[76px] w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500", overdue && "border-rose-200 bg-rose-50/50", mine && "border-blue-300")}>
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-50"><CarFront className="size-4" style={vehicleIconStyle(trip.vehicle.color)} /></span>
        <span className="min-w-0 flex-1"><span className="flex min-w-0 items-center gap-1.5"><VehicleCodeBadge code={trip.vehicle.code} /><b className="truncate text-xs text-slate-900">{trip.vehicle.name}</b>{mine ? <span className="shrink-0 rounded bg-blue-600 px-1 py-0.5 text-[8px] font-black text-white">あなた</span> : null}</span><span className="mt-1 block truncate text-[10px] text-slate-500">{trip.employee.name} ・ <span className={cn("tabular-nums", overdue && "font-black text-rose-700")}>{formatTime(trip.plannedEnd)}{overdue ? " 超過" : "まで"}</span></span></span>
        <ChevronRight className="size-4 shrink-0 text-slate-300" />
      </button></li>;
    })}</ul>
  </DialogShell>;
}

type TimelineScheduleEntry =
  | { kind: "reservation"; id: string; start: string; end: string; trip: Trip }
  | { kind: "maintenance"; id: string; start: string; end: string | null; maintenance: VehicleMaintenance; vehicle: Vehicle };

// 選んだ期間の利用予約と車検を1件1行で並べる。完了した予定は履歴で見る。
function TimelineList({ data, openEdit, mutate, mode, onChange, timelineDate, listDays, setTimelineDate, setListDays }: { data: DashboardData; openEdit: (trip: Trip) => void; mutate: Mutate; mode: "chart" | "list"; onChange: (mode: "chart" | "list") => void; timelineDate: Date; listDays: ScheduleListDays; setTimelineDate: React.Dispatch<React.SetStateAction<Date>>; setListDays: React.Dispatch<React.SetStateAction<ScheduleListDays>> }) {
  const router = useRouter();
  const [now, setNow] = useState(0);
  const [selectedMaintenanceId, setSelectedMaintenanceId] = useState<string | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const today = now ? tokyoDayStart(new Date(now)).getTime() : null;
  const rangeStart = timelineDate.getTime();
  const rangeEnd = rangeStart + listDays * 86_400_000;
  const vehicleById = new Map(data.vehicles.map((vehicle) => [vehicle.id, vehicle] as const));
  const entries: TimelineScheduleEntry[] = [];
  for (const trip of data.trips) {
    const start = Date.parse(trip.plannedStart);
    const end = Date.parse(trip.plannedEnd);
    if (trip.status !== "RESERVED" || end <= rangeStart || start >= rangeEnd || (now && end <= now)) continue;
    entries.push({ kind: "reservation", id: trip.id, start: trip.plannedStart, end: trip.plannedEnd, trip });
  }
  for (const maintenance of data.maintenances) {
    if (maintenance.kind !== "OFF_SITE" || (maintenance.status !== "SCHEDULED" && maintenance.status !== "ACTIVE")) continue;
    const vehicle = vehicleById.get(maintenance.vehicleId);
    if (!vehicle) continue;
    const start = Date.parse(maintenance.actualStart ?? maintenance.plannedStart);
    const end = maintenance.plannedEnd ? Date.parse(maintenance.plannedEnd) : rangeEnd;
    if (end <= rangeStart || start >= rangeEnd) continue;
    entries.push({ kind: "maintenance", id: maintenance.id, start: maintenance.actualStart ?? maintenance.plannedStart, end: maintenance.plannedEnd, maintenance, vehicle });
  }
  entries.sort((left, right) => left.start.localeCompare(right.start) || left.kind.localeCompare(right.kind));
  const groups = new Map<number, TimelineScheduleEntry[]>();
  for (const entry of entries) {
    const actualDay = tokyoDayStart(new Date(entry.start)).getTime();
    const day = Math.max(rangeStart, actualDay);
    groups.set(day, [...(groups.get(day) ?? []), entry]);
  }
  const selectedMaintenance = selectedMaintenanceId ? data.maintenances.find((item) => item.id === selectedMaintenanceId && (item.status === "SCHEDULED" || (item.status === "ACTIVE" && item.kind === "OFF_SITE"))) ?? null : null;
  const selectedVehicle = selectedMaintenance ? vehicleById.get(selectedMaintenance.vehicleId) ?? null : null;
  const dayLabel = (day: number) => day === today ? "今日" : today !== null && day === today + 86_400_000 ? "明日" : null;
  return <><Card className="overflow-hidden"><TimelinePanelHeader mode={mode} onChange={onChange} /><ScheduleListDateNav timelineDate={timelineDate} listDays={listDays} setTimelineDate={setTimelineDate} setListDays={setListDays} />
    {entries.length === 0 ? <div className="p-5"><Empty label="この期間の利用予約・車検予定はありません" /></div> : [...groups].map(([day, items]) => <section key={day}>
      <h3 className="sticky top-0 flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-1.5 text-xs font-black text-slate-700"><span>{jpShortDate.format(new Date(day))}</span>{dayLabel(day) ? <span className="text-blue-700">{dayLabel(day)}</span> : null}<span className="ml-auto font-bold text-slate-400">{items.length}件</span></h3>
      <ul className="divide-y divide-slate-100">{items.map((entry) => {
        const end = entry.end;
        const sameDay = end ? tokyoDayStart(new Date(end)).getTime() === tokyoDayStart(new Date(entry.start)).getTime() : false;
        const period = `${formatTime(entry.start)}–${end ? sameDay ? formatTime(end) : formatDateTime(end) : "戻り未定"}`;
        if (entry.kind === "reservation") return <li key={`reservation-${entry.id}`}><button type="button" onClick={() => openEdit(entry.trip)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-violet-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500">
          <span className="w-32 shrink-0 text-xs font-bold tabular-nums text-slate-700">{period}</span>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white"><CarFront className="size-4" style={vehicleIconStyle(entry.trip.vehicle.color)} /></span>
          <span className="min-w-0 flex-1"><span className="flex min-w-0 items-center gap-2"><b className="truncate text-sm font-black">{entry.trip.vehicle.name}</b><span className="shrink-0 rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">利用予約</span></span><span className="mt-0.5 block truncate text-xs text-slate-500">{entry.trip.employee.name}{entry.trip.purpose ? ` ・ ${entry.trip.purpose}` : ""}</span></span>
          <ChevronRight className="size-4 shrink-0 text-slate-300" />
        </button></li>;
        const active = entry.maintenance.status === "ACTIVE";
        return <li key={`maintenance-${entry.id}`}><button type="button" onClick={() => setSelectedMaintenanceId((current) => current === entry.id ? null : entry.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-amber-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500">
          <span className="w-32 shrink-0 text-xs font-bold tabular-nums text-slate-700">{period}</span>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600"><Wrench className="size-4" /></span>
          <span className="min-w-0 flex-1"><span className="flex min-w-0 items-center gap-2"><b className="truncate text-sm font-black">{entry.vehicle.name}</b><span className={cn("shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold", active ? "border-amber-300 bg-amber-50 text-amber-800" : "border-slate-300 bg-white text-slate-600")}>{active ? "車検中" : "車検予定"}</span></span><span className="mt-0.5 block truncate text-xs text-slate-500">{entry.vehicle.code} ・ {entry.vehicle.plateNumber}{entry.maintenance.note ? ` ・ ${entry.maintenance.note}` : ""}</span></span>
          <ChevronRight className="size-4 shrink-0 text-slate-300" />
        </button></li>;
      })}</ul>
    </section>)}
  </Card>
  {selectedMaintenance && selectedVehicle && selectedMaintenance.status === "ACTIVE" ? <OffSiteMaintenancePopover key={selectedMaintenance.id} maintenance={selectedMaintenance} vehicle={selectedVehicle} reservations={data.nextReservations} mutate={mutate} onReturn={() => router.push(`/?returnMaintenance=${selectedMaintenance.id}`)} onClose={() => setSelectedMaintenanceId(null)} className="fixed inset-x-4 bottom-4 z-40" /> : null}
  {selectedMaintenance && selectedVehicle && selectedMaintenance.status === "SCHEDULED" ? <ScheduledMaintenancePopover key={selectedMaintenance.id} maintenance={selectedMaintenance} vehicle={selectedVehicle} now={now} onStart={() => router.push(`/?sendOutMaintenance=${selectedMaintenance.id}`)} onClose={() => setSelectedMaintenanceId(null)} className="fixed inset-x-4 bottom-4 z-40" /> : null}</>;
}

const SETTINGS_NAV_ITEMS = [
  { view: "settingsVehicles", href: "/settings/vehicles", label: "車両登録" },
  { view: "settingsEmployees", href: "/settings/employees", label: "社員登録" },
  { view: "settingsDepartments", href: "/settings/departments", label: "部署" },
  { view: "settingsSpots", href: "/settings/spots", label: "駐車区画" },
  { view: "settingsReturnGuidance", href: "/settings/return-guidance", label: "案内設定" },
  { view: "settingsSystem", href: "/settings/system", label: "システム" },
  { view: "settingsScanner", href: "/settings/scanner", label: "機器接続ガイド" },
  { view: "settingsData", href: "/settings/data", label: "データ保存・復元" },
  { view: "settingsEmergency", href: "/settings/emergency", label: "緊急時" },
] as const;

function SettingsNavigation({ view }: { view: (typeof SETTINGS_NAV_ITEMS)[number]["view"] }) {
  return <nav aria-label="設定メニュー" className="flex w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
    {SETTINGS_NAV_ITEMS.map(item => <Link
      key={item.view}
      href={item.href}
      aria-current={view === item.view ? "page" : undefined}
      className={cn(
        "flex min-h-10 flex-[1_0_auto] items-center justify-center whitespace-nowrap rounded-lg px-3 text-sm font-bold transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500",
        view === item.view ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
      )}
    >
      {item.label}
    </Link>)}
  </nav>;
}

function EmergencyToolsPanel() {
  return <Card className="w-full overflow-hidden border-slate-200 bg-white p-0">
    <div className="flex items-center gap-3 px-4 py-4 sm:px-5">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><Printer className="size-5" /></span>
      <div className="min-w-0">
        <h3 className="text-sm font-black text-slate-900">手書き運用用紙</h3>
        <p className="mt-0.5 text-xs leading-5 text-slate-500">障害時に使用する、日付・予定・駐車位置が空欄のA4横用紙です。</p>
      </div>
    </div>
    <div className="divide-y divide-slate-100 border-t border-slate-100">
      <Link href="/print/parking?print=1" target="_blank" rel="noreferrer" className="group flex min-h-[68px] items-center gap-3 px-4 py-3 outline-none transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600"><MapIcon className="size-4" /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-black text-slate-800">空白の配置図</span><span className="mt-0.5 block text-xs text-slate-500">駐車位置を手書きで記録</span></span>
        <span className="hidden text-xs font-bold text-slate-500 sm:block">印刷</span>
        <ChevronRight className="size-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500" />
      </Link>
      <Link href="/print/timeline?print=1" target="_blank" rel="noreferrer" className="group flex min-h-[68px] items-center gap-3 px-4 py-3 outline-none transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600"><Clock3 className="size-4" /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-black text-slate-800">空白のタイムライン</span><span className="mt-0.5 block text-xs text-slate-500">利用予定を手書きで記録</span></span>
        <span className="hidden text-xs font-bold text-slate-500 sm:block">印刷</span>
        <ChevronRight className="size-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500" />
      </Link>
    </div>
  </Card>;
}

function Timeline({ data, openReserve, openEdit, mutate, actorName, highlightTripId, timelineDate, timelineDays, setTimelineDate, setTimelineDays }: { data: DashboardData; openReserve: (v: Vehicle) => void; openEdit: (t: Trip) => void; mutate: Mutate; actorName: string; highlightTripId?: string; timelineDate: Date; timelineDays: 1 | 3; setTimelineDate: React.Dispatch<React.SetStateAction<Date>>; setTimelineDays: React.Dispatch<React.SetStateAction<1 | 3>> }) {
  const router = useRouter();
  const [now, setNow] = useState(() => new Date());
  // 利用中の帯を押したときの詳細。返却されたら一覧から消えるので自然に閉じる。
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const selectedTrip = data.trips.find((trip) => trip.id === selectedTripId && trip.status === "IN_USE");
  // 車検中・予定の帯を押したときの詳細。駐車場の「車検中」「車検の予定」と同じものを出す。
  const [selectedMaintenanceId, setSelectedMaintenanceId] = useState<string | null>(null);
  const selectedMaintenance = data.maintenances.find((item) => item.id === selectedMaintenanceId && (item.status === "SCHEDULED" || (item.status === "ACTIVE" && item.kind === "OFF_SITE")));
  const selectedMaintenanceVehicle = selectedMaintenance ? data.vehicles.find((vehicle) => vehicle.id === selectedMaintenance.vehicleId) : undefined;
  const highlightedTrip = useRef<HTMLButtonElement | null>(null);
  const highlightedRow = useRef<HTMLDivElement | null>(null);
  const scrollArea = useRef<HTMLDivElement | null>(null);
  // 表の横幅。広い画面では帯をこの幅いっぱいに広げる。
  const [areaWidth, setAreaWidth] = useState(0);
  const timelineStart = new Date(timelineDate.getTime() + (timelineDays === 1 ? DAY_VIEW_START_MINUTE : 0) * 60_000);
  const timelineEnd = new Date(timelineDate.getTime() + (timelineDays === 1 ? DAY_VIEW_END_MINUTE : timelineDays * MINUTES_PER_DAY) * 60_000);
  const timelineMinutes = timelineDays === 1 ? DAY_VIEW_END_MINUTE - DAY_VIEW_START_MINUTE : timelineDays * MINUTES_PER_DAY;
  // 今までの固定幅を下限にし、狭い画面では横スクロールのまま。左の車両名の列（w-32）と、右端の目盛り線の1pxを除いた幅で割る。
  const pxPerMinute = Math.max(timelineDays === 1 ? 1.08 : 0.24, (areaWidth - 129) / timelineMinutes);
  const timelineWidth = timelineMinutes * pxPerMinute;
  const days = Array.from({ length: timelineDays }, (_, index) => new Date(timelineDate.getTime() + index * 24 * 60 * 60_000));
  const timeTicks = timelineDays === 1
    ? Array.from({ length: timelineMinutes / 30 + 1 }, (_, index) => index * 30)
    : Array.from({ length: timelineDays * 4 + 1 }, (_, index) => index * 6 * 60);
  const rowGridStyle = timelineDays === 1
    ? {
        backgroundImage: "linear-gradient(to right, #cbd5e1 1px, transparent 1px), linear-gradient(to right, #e2e8f0 1px, transparent 1px)",
        backgroundSize: `${60 * pxPerMinute}px 100%, ${30 * pxPerMinute}px 100%`,
      }
    : {
        backgroundImage: "linear-gradient(to right, #e2e8f0 1px, transparent 1px)",
        backgroundSize: `${6 * 60 * pxPerMinute}px 100%`,
      };
  const visibleTripsByVehicle = new Map<string, Trip[]>();
  for (const trip of data.trips) {
    if (new Date(timelineEndOf(trip, now.getTime())) <= timelineStart || new Date(timelineStartOf(trip)) >= timelineEnd) continue;
    const current = visibleTripsByVehicle.get(trip.vehicleId);
    if (current) current.push(trip); else visibleTripsByVehicle.set(trip.vehicleId, [trip]);
  }
  // 整備は予定・整備中・その日に終わった記録を帯で出す。整備中で戻り予定が未定なら、表示の終わりまで伸ばす。
  const maintenanceRange = (item: VehicleMaintenance) => {
    const start = new Date(item.actualStart ?? item.plannedStart).getTime();
    const plannedEnd = item.plannedEnd ? new Date(item.plannedEnd).getTime() : null;
    const end = item.actualEnd ? new Date(item.actualEnd).getTime() : item.status === "ACTIVE" ? Math.max(plannedEnd ?? timelineEnd.getTime(), now.getTime()) : plannedEnd ?? start;
    return { start, end, open: item.status === "ACTIVE" && plannedEnd === null };
  };
  const visibleMaintenancesByVehicle = new Map<string, VehicleMaintenance[]>();
  for (const item of data.maintenances) {
    const range = maintenanceRange(item);
    if (range.end <= timelineStart.getTime() || range.start >= timelineEnd.getTime()) continue;
    visibleMaintenancesByVehicle.set(item.vehicleId, [...(visibleMaintenancesByVehicle.get(item.vehicleId) ?? []), item]);
  }
  const activeKindByVehicle = new Map(data.maintenances.filter((item) => item.status === "ACTIVE").map((item) => [item.vehicleId, item.kind] as const));
  const parkingSpotByVehicle = new Map(data.spots.flatMap((spot) => spot.vehicle ? [[spot.vehicle.id, spot] as const] : []));
  const getMinute = (iso: string) => (new Date(iso).getTime() - timelineStart.getTime()) / 60_000;
  const todayStart = tokyoDayStart(now);
  const includesNow = now >= timelineStart && now < timelineEnd;
  const nowMinute = (now.getTime() - timelineStart.getTime()) / 60_000;
  const scrollToNow = (smooth = true) => {
    const area = scrollArea.current;
    if (!area || !includesNow) return;
    area.scrollTo({ left: Math.max(0, nowMinute * pxPerMinute - area.clientWidth / 2 + 64), behavior: smooth ? "smooth" : "auto" });
  };
  useEffect(() => {
    if (!highlightTripId) return;
    highlightedRow.current?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    highlightedTrip.current?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, [highlightTripId]);

  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    const area = scrollArea.current;
    if (!area) return;
    const observer = new ResizeObserver(() => setAreaWidth(area.clientWidth));
    observer.observe(area);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (includesNow) scrollToNow(false); }, [timelineDate, timelineDays]);

  return <><TimelineDateNav timelineDate={timelineDate} timelineDays={timelineDays} setTimelineDate={setTimelineDate} setTimelineDays={setTimelineDays}>{includesNow ? <button onClick={() => scrollToNow()} className="min-h-9 rounded-lg px-3 text-xs font-bold text-blue-700 hover:bg-blue-50">現在時刻へ</button> : null}</TimelineDateNav>
  <div ref={scrollArea} className="overflow-x-auto">
    <div className="min-w-max">
      <div className="sticky top-0 z-10 ml-32 bg-white" style={{ width: timelineWidth }}><div className="flex h-7 border-b border-slate-200">{days.map((day) => { const isToday = day.getTime() === todayStart.getTime(); return <div key={day.toISOString()} className={cn("border-l px-2 py-1 text-xs font-black", isToday ? "border-blue-400 bg-blue-50 text-blue-700" : "border-slate-300 bg-slate-50 text-slate-600")} style={{ width: (timelineDays === 1 ? timelineMinutes : MINUTES_PER_DAY) * pxPerMinute }}>{isToday ? "今日 " : ""}{jpShortDate.format(day)}</div>; })}</div><div className="relative h-7 border-b border-slate-100">{timeTicks.map((minute) => { const isHour = minute % 60 === 0; const isEnd = minute === timelineMinutes; const displayMinute = minute + (timelineDays === 1 ? DAY_VIEW_START_MINUTE : 0); return <span key={minute} className={cn("absolute inset-y-0 border-l", isHour ? "border-slate-300" : "border-slate-200")} style={{ left: minute * pxPerMinute }}>{isHour && !isEnd ? <span className="absolute left-1 top-1 whitespace-nowrap text-[9px] font-bold text-slate-500">{Math.floor(displayMinute / 60) % 24}:00</span> : null}</span>; })}{includesNow ? <span className="absolute inset-y-0 z-20 w-0.5 bg-rose-500" style={{ left: nowMinute * pxPerMinute }}><i className="absolute -left-1 top-0 size-2.5 rounded-full bg-rose-500" /></span> : null}</div></div>
      {data.vehicles.map((vehicle) => {
        const trips = visibleTripsByVehicle.get(vehicle.id) ?? [];
        const isHighlightedVehicle = trips.some((trip) => trip.id === highlightTripId);
        const parkingSpot = parkingSpotByVehicle.get(vehicle.id);
        const locationLabel = vehicle.status === "IN_USE" ? "利用中" : vehicle.status === "MAINTENANCE" ? activeKindByVehicle.get(vehicle.id) === "OFF_SITE" ? "車検中" : MAINTENANCE_KIND_SHORT_LABELS.ON_SITE : parkingSpot ? `区画 ${parkingSpot.code}` : "位置未設定";
        // 狭い車両名の欄では用途まで入らないので区画番号だけを出し、押さえたときに用途も出す。
        const locationTitle = parkingSpot && locationLabel.startsWith("区画") ? formatSpotLabel(parkingSpot) : locationLabel;
        return <div ref={isHighlightedVehicle ? highlightedRow : undefined} key={vehicle.id} className={cn("flex h-[38px] border-b border-slate-100 [content-visibility:auto] [contain-intrinsic-size:38px] last:border-0", isHighlightedVehicle && "bg-amber-50 ring-2 ring-inset ring-amber-300")}>
          <button type="button" disabled={!vehicle.active} title={vehicle.active ? `${vehicle.name}を予約する` : undefined} onClick={() => openReserve(vehicle)} className={cn("sticky left-0 z-20 flex w-32 shrink-0 items-center gap-2 border-r border-slate-200 bg-white px-3 text-left hover:bg-slate-50", isHighlightedVehicle && "bg-amber-100", !vehicle.active && "opacity-50")}>
            <span className="size-2.5 shrink-0 rounded-full" style={vehicleDotStyle(vehicle.color)} /><span className="min-w-0 flex-1"><span className="flex min-w-0 items-center gap-1"><b className="min-w-0 flex-1 truncate text-xs leading-[15px]">{vehicle.name}</b>{isHighlightedVehicle ? <small className="shrink-0 rounded bg-amber-500 px-1 py-0.5 text-[8px] font-black text-white">登録</small> : null}</span><small title={`${formatPlateShort(vehicle.plateNumber)} ・ ${locationTitle}`} className={cn("block truncate text-[10px] leading-[13px] font-bold", vehicle.status === "IN_USE" ? "text-blue-600" : vehicle.status === "MAINTENANCE" ? "text-amber-700" : parkingSpot ? "text-emerald-600" : "text-slate-500")}>{formatPlateShort(vehicle.plateNumber)} ・ {locationLabel}</small></span>
          </button>
          <div className="relative" style={{ width: timelineWidth, ...rowGridStyle }}>
            {includesNow ? <span className="pointer-events-none absolute inset-y-0 z-[1] w-0.5 bg-rose-400/70" style={{ left: nowMinute * pxPerMinute }} /> : null}
            {(visibleMaintenancesByVehicle.get(vehicle.id) ?? []).map((item) => {
              const range = maintenanceRange(item);
              const start = (range.start - timelineStart.getTime()) / 60_000;
              const end = (range.end - timelineStart.getTime()) / 60_000;
              const visibleStart = Math.max(0, start);
              const visibleDuration = Math.max(15, Math.min(timelineMinutes, end) - visibleStart);
              const label = item.status === "SCHEDULED" ? `${MAINTENANCE_KIND_SHORT_LABELS[item.kind]}の予定` : item.status === "COMPLETED" ? `${MAINTENANCE_KIND_SHORT_LABELS[item.kind]}（済）` : MAINTENANCE_KIND_SHORT_LABELS[item.kind];
              const sameDay = tokyoDayStart(new Date(range.start)).getTime() === tokyoDayStart(new Date(range.end)).getTime();
              const period = `${formatTime(new Date(range.start))}～${range.open ? "戻り未定" : sameDay ? formatTime(new Date(range.end)) : formatDateTime(new Date(range.end))}`;
              // 車検中と予定は押すと詳細を開く。済と構内の整備中は見るだけ。
              const clickable = item.status === "SCHEDULED" || (item.status === "ACTIVE" && item.kind === "OFF_SITE");
              const title = `${label} ${formatDateTime(new Date(range.start))}–${range.open ? "戻り未定" : formatDateTime(new Date(range.end))}${item.note ? `\n${item.note}` : ""}${clickable ? item.status === "SCHEDULED" ? "\n（押すと予定の確認・開始）" : "\n（押すと延長・終了）" : ""}`;
              const className = cn("pointer-events-auto absolute top-0.5 z-[1] h-[33px] overflow-hidden rounded-lg border-2 px-2.5 text-left", item.status === "COMPLETED" ? "border-slate-300 bg-slate-100 text-slate-500" : "border-amber-400 text-amber-900", item.status === "SCHEDULED" && "border-dashed", clickable && "cursor-pointer hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600", item.id === selectedMaintenanceId && "ring-4 ring-amber-300");
              const style = { left: visibleStart * pxPerMinute, width: visibleDuration * pxPerMinute, ...(item.status === "COMPLETED" ? {} : { backgroundImage: "repeating-linear-gradient(135deg, #fef3c7 0 8px, #fde68a 8px 16px)" }) };
              const content = <><span className="flex items-center gap-1 truncate text-xs font-black leading-[15px]"><Wrench className="size-3 shrink-0" />{start < 0 ? "◀ " : ""}{label}{end > timelineMinutes ? " ▶" : ""}</span><span className="block truncate text-[10px] leading-[13px] opacity-80">{period}{item.note ? ` ・ ${item.note}` : ""}</span></>;
              return clickable
                ? <button key={item.id} type="button" aria-pressed={item.id === selectedMaintenanceId} title={title} onClick={() => { setSelectedTripId(null); setSelectedMaintenanceId(item.id === selectedMaintenanceId ? null : item.id); }} className={className} style={style}>{content}</button>
                : <div key={item.id} title={title} className={className} style={style}>{content}</div>;
            })}
            {trips.map((trip) => {
              const displayStart = timelineStartOf(trip);
              const displayEnd = timelineEndOf(trip, now.getTime());
              const liveOverdue = trip.status === "IN_USE" && new Date(trip.plannedEnd).getTime() < now.getTime();
              const start = getMinute(displayStart);
              const duration = Math.max(15, (new Date(displayEnd).getTime() - new Date(displayStart).getTime()) / 60_000);
              const visibleStart = Math.max(0, start);
              const visibleEnd = Math.min(timelineMinutes, start + duration);
              const visibleDuration = Math.max(0, visibleEnd - visibleStart);
              const continuesBefore = start < 0;
              const continuesAfter = start + duration > timelineMinutes;
              const color = trip.status === "IN_USE" ? "bg-blue-500" : trip.status === "COMPLETED" ? "bg-slate-400" : "bg-violet-500";
              const isHighlighted = trip.id === highlightTripId;
              if (visibleDuration <= 0) return null;
              return <button ref={isHighlighted ? highlightedTrip : undefined} key={trip.id} aria-pressed={trip.status === "IN_USE" ? trip.id === selectedTripId : undefined} title={`${trip.employee.name} ${trip.status === "COMPLETED" ? "実績" : "予定"} ${formatDateTime(displayStart)}–${formatDateTime(displayEnd)}${trip.status === "IN_USE" ? "（押すと返却・延長）" : ""}`} onClick={() => { if (trip.status === "RESERVED") openEdit(trip); else if (trip.status === "IN_USE") { setSelectedMaintenanceId(null); setSelectedTripId(trip.id === selectedTripId ? null : trip.id); } }} className={cn("absolute top-0.5 z-[2] h-[33px] select-none overflow-hidden rounded-lg px-3 text-left text-white shadow-sm", color, trip.status === "RESERVED" && "cursor-pointer hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600", trip.status === "IN_USE" && "cursor-pointer hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600", trip.id === selectedTripId && "ring-4 ring-blue-300", isHighlighted && "z-10 ring-4 ring-amber-300 shadow-xl animate-pulse")} style={{ left: visibleStart * pxPerMinute, width: visibleDuration * pxPerMinute }}>
                <span className="block truncate text-xs font-black leading-[15px]">{continuesBefore ? "◀ 継続 ・ " : ""}{isHighlighted ? "登録済 ・ " : ""}{trip.employee.name}{continuesAfter ? " ・ 翌日へ ▶" : ""}</span><span className="block truncate text-[10px] leading-[13px] opacity-80">{trip.status === "COMPLETED" ? "実績 " : liveOverdue ? "超過中 " : ""}{formatTime(displayStart)}～{liveOverdue ? `現在 ${formatTime(displayEnd)}` : formatTime(displayEnd)}</span>
              </button>;
            })}
          </div>
        </div>;
      })}
    </div>
  </div>
  {selectedTrip ? <ActiveTripPopover key={selectedTrip.id} trip={selectedTrip} reservations={data.nextReservations} mutate={mutate} actorName={actorName} onReturn={() => router.push(`/?returnTrip=${selectedTrip.id}`)} onClose={() => setSelectedTripId(null)} className="fixed inset-x-4 bottom-4 z-40" /> : null}
  {selectedMaintenance && selectedMaintenanceVehicle && selectedMaintenance.status === "ACTIVE" ? <OffSiteMaintenancePopover key={selectedMaintenance.id} maintenance={selectedMaintenance} vehicle={selectedMaintenanceVehicle} reservations={data.nextReservations} mutate={mutate} onReturn={() => router.push(`/?returnMaintenance=${selectedMaintenance.id}`)} onClose={() => setSelectedMaintenanceId(null)} className="fixed inset-x-4 bottom-4 z-40" /> : null}
  {selectedMaintenance && selectedMaintenanceVehicle && selectedMaintenance.status === "SCHEDULED" ? <ScheduledMaintenancePopover key={selectedMaintenance.id} maintenance={selectedMaintenance} vehicle={selectedMaintenanceVehicle} now={now.getTime()} onStart={() => router.push(`/?sendOutMaintenance=${selectedMaintenance.id}`)} onClose={() => setSelectedMaintenanceId(null)} className="fixed inset-x-4 bottom-4 z-40" /> : null}</>;
}

// 装備は文字のタグで示し、押さえると正式な名前が出る。
// 配置図の区画では4つの置き場所を固定し、ない装備の場所は空けておく（どの車でも同じ装備が同じ位置に来る）。
// 縦向きの区画は2行2列で、大事なETC・ナビを上の行に置く。横向きの区画は高さが足りないので1行4列にする。
const equipmentTags = [
  { key: "hasEtc", label: "ETC", fullLabel: "ETC", tone: "bg-sky-100 text-sky-700" },
  { key: "hasNavigation", label: "ナビ", fullLabel: "ナビ", tone: "bg-violet-100 text-violet-700" },
  { key: "hasBackMonitor", label: "バック", fullLabel: "バックモニター", tone: "bg-emerald-100 text-emerald-700" },
  { key: "hasWinterTires", label: "冬", fullLabel: "冬タイヤ", tone: "bg-blue-600 text-white" },
] as const;
function VehicleEquipmentBadges({ vehicle, compact = false, row = false, className }: { vehicle: Pick<Vehicle, "hasEtc" | "hasNavigation" | "hasBackMonitor" | "hasWinterTires">; compact?: boolean; row?: boolean; className?: string }) {
  const tags = equipmentTags.filter((tag) => vehicle[tag.key]);
  if (!tags.length) return null;
  if (compact) return <span className={cn("mt-0.5 grid gap-px", row ? "grid-cols-[repeat(4,auto)]" : "grid-cols-[auto_auto]", className)} aria-label={`装備：${tags.map((item) => item.fullLabel).join("、")}`}>
    {equipmentTags.map((item) => <span key={item.key} title={vehicle[item.key] ? item.fullLabel : undefined} aria-hidden={vehicle[item.key] ? undefined : true} className={cn("whitespace-nowrap rounded text-center text-[6px]", row ? "px-px" : "px-0.5", "font-black leading-[7px] @2xl:text-[7px] @2xl:leading-[8px] @min-[87.5rem]:text-[10px] @min-[87.5rem]:leading-[13px]", vehicle[item.key] ? item.tone : "invisible")}>{item.label}</span>)}
  </span>;
  return <span className={cn("mt-1.5 flex flex-wrap items-center gap-1", className)} aria-label={`装備：${tags.map((item) => item.fullLabel).join("、")}`}>
    {tags.map((item) => <span key={item.key} className={cn("rounded px-1.5 py-0.5 text-[10px] font-black", item.tone)}>{item.fullLabel}</span>)}
  </span>;
}

function ParkingMap({ minionBlocked, selectedVehicleId, setSelectedVehicleId, data, trips, changedVehicleIds, fuelWaveRequest, fuelThankYou, onCloseFuelThankYou, mutate, openStart, openReserve, openReturn, openFuel, openEdit, openEnd, actorName, currentEmployeeId, returnRequest }: { minionBlocked: boolean; selectedVehicleId: string | null; setSelectedVehicleId: React.Dispatch<React.SetStateAction<string | null>>; data: DashboardData; trips: Trip[]; changedVehicleIds: string[]; fuelWaveRequest: FuelWaveRequest | null; fuelThankYou: FuelNoticeState | null; onCloseFuelThankYou: (operationId: string) => void; mutate: Mutate; openStart: (vehicle?: Vehicle) => void; openReserve: (vehicle: Vehicle) => void; openReturn: (spot: ParkingSpot) => void; openFuel: (vehicle: Vehicle) => void; openEdit: (trip: Trip) => void; openEnd: (trip: Trip, spotId?: string, changeSpot?: () => void) => void; actorName: string; currentEmployeeId: string | null; returnRequest: { tripId: string; nonce: number } | null }) {
  // 車両移動モードでドラッグ中、またはタップで選んだ移動元の車両。
  const [movingVehicleId, setMovingVehicleId] = useState<string | null>(null);
  const idleTrafficEnabled = useIdleTrafficEnabled();
  const minionAnimationEnabled = useMinionAnimationEnabled();
  // 位置未設定の車両も置けるよう、区画ではなく車両一覧から探す。
  const movingVehicle = movingVehicleId ? data.vehicles.find((vehicle) => vehicle.id === movingVehicleId && vehicle.active && vehicle.status === "AVAILABLE") ?? null : null;
  const unplacedVehicles = data.vehicles.filter((vehicle) => vehicle.active && vehicle.status === "AVAILABLE" && !vehicle.parkingSpotId);
  const [reservationNow, setReservationNow] = useState(() => Date.now());
  useEffect(() => {
    let timer = 0;
    const refresh = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      setReservationNow(now);
      // APIが304でも30分前・開始時刻・失効境界で必ず表示を更新する。
      const boundaries = data.trips.filter((trip) => trip.status === "RESERVED").flatMap((trip) => {
        const start = Date.parse(trip.plannedStart);
        return [start - PARKING_RESERVATION_NOTICE_MINUTES * 60_000, start, start + RESERVATION_GRACE_MINUTES * 60_000, Date.parse(trip.plannedEnd)];
      }).filter((value) => Number.isFinite(value) && value > now);
      const next = Math.min(Math.floor(now / 60_000) * 60_000 + 60_000, ...boundaries);
      timer = window.setTimeout(refresh, Math.max(25, next - now));
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [data.trips]);
  const parkingReservations = getParkingReservations(data.trips, data.vehicles, data.spots, reservationNow);
  const reservationByVehicle = new Map<string, (typeof parkingReservations)[number]>();
  for (const reservation of parkingReservations) {
    if (!reservationByVehicle.has(reservation.vehicle.id)) reservationByVehicle.set(reservation.vehicle.id, reservation);
  }
  // 今日の予定・開始予定を過ぎた予定で、出庫を待っている車検・整備。車両ごとに一番早い予定を使う。
  const sendOutByVehicle = new Map<string, VehicleMaintenance>();
  for (const item of [...data.maintenances].sort((a, b) => a.plannedStart.localeCompare(b.plannedStart))) {
    if (canSendOutMaintenance(item, reservationNow) && !sendOutByVehicle.has(item.vehicleId)) sendOutByVehicle.set(item.vehicleId, item);
  }
  // 予約の札がある区画は予約を優先し、出庫待ちの札は出さない。
  const sendOutBadgeOf = (vehicle: Vehicle | null) => vehicle && vehicle.status === "AVAILABLE" && !reservationByVehicle.has(vehicle.id) ? sendOutByVehicle.get(vehicle.id) ?? null : null;
  // 詳細欄の「位置変更」で車を選んでいる間だけ、車のドラッグと空き区画のタップで移動できる。
  const moveMode = movingVehicle !== null;
  const selectedSpot = selectedVehicleId ? data.spots.find((spot) => spot.vehicle?.id === selectedVehicleId) : undefined;
  const selectedVehicle = selectedSpot?.vehicle ?? null;
  // 車検・修理で外出中の車両の詳細。利用中の車両の詳細と同じ場所に出し、同時には開かない。
  const [selectedOffSiteId, setSelectedOffSiteId] = useState<string | null>(null);
  const selectedOffSite = selectedOffSiteId ? data.maintenances.find((item) => item.id === selectedOffSiteId && item.status === "ACTIVE" && item.kind === "OFF_SITE") ?? null : null;
  const selectedOffSiteVehicle = selectedOffSite ? data.vehicles.find((vehicle) => vehicle.id === selectedOffSite.vehicleId) ?? null : null;
  const [selectedScheduledId, setSelectedScheduledId] = useState<string | null>(null);
  const selectedScheduled = selectedScheduledId ? data.maintenances.find((item) => item.id === selectedScheduledId && item.status === "SCHEDULED") ?? null : null;
  const selectedScheduledVehicle = selectedScheduled ? data.vehicles.find((vehicle) => vehicle.id === selectedScheduled.vehicleId) ?? null : null;
  // 選んだ時点の版を覚えておき、位置変更・残量変更などで車両が更新されたら詳細を閉じる。
  const selectedVersion = useRef<number | null>(null);
  const selectVehicle = (vehicle: Vehicle | null) => { selectedVersion.current = vehicle?.version ?? null; setSelectedVehicleId(vehicle?.id ?? null); if (vehicle) { setSelectedTripId(null); setSelectedOffSiteId(null); setSelectedScheduledId(null); setReturningTripId(null); setReturningMaintenanceId(null); } };
  // 利用中の車両の詳細。駐車中の車両の詳細とは同時に開かない。
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const selectedTrip = selectedTripId ? trips.find((trip) => trip.id === selectedTripId) ?? null : null;
  // 返却する利用中の車両。一覧からドラッグ中、または詳細の「返却」で選んだ車両。
  const [returningTripId, setReturningTripId] = useState<string | null>(null);
  const returningTrip = returningTripId ? trips.find((trip) => trip.id === returningTripId) ?? null : null;
  const [returningMaintenanceId, setReturningMaintenanceId] = useState<string | null>(null);
  const returningMaintenance = returningMaintenanceId ? data.maintenances.find((item) => item.id === returningMaintenanceId && item.status === "ACTIVE" && item.kind === "OFF_SITE") ?? null : null;
  const returningMaintenanceVehicle = returningMaintenance ? data.vehicles.find((vehicle) => vehicle.id === returningMaintenance.vehicleId) ?? null : null;

  useEffect(() => {
    if (selectedVehicleId && selectedVehicle?.version !== selectedVersion.current) setSelectedVehicleId(null);
  }, [selectedVehicleId, selectedVehicle?.version]);
  const startMove = (vehicle: Vehicle) => { setSelectedVehicleId(null); setSelectedTripId(null); setSelectedOffSiteId(null); setSelectedScheduledId(null); setReturningTripId(null); setReturningMaintenanceId(null); setMovingVehicleId(vehicle.id); };
  const selectTrip = (trip: Trip) => { setSelectedVehicleId(null); setSelectedOffSiteId(null); setSelectedScheduledId(null); setMovingVehicleId(null); setReturningTripId(null); setReturningMaintenanceId(null); setSelectedTripId((current) => current === trip.id ? null : trip.id); };
  const startReturn = (trip: Trip) => { setSelectedVehicleId(null); setSelectedTripId(null); setSelectedOffSiteId(null); setSelectedScheduledId(null); setMovingVehicleId(null); setReturningMaintenanceId(null); setReturningTripId(trip.id); };
  const selectOffSite = (maintenance: VehicleMaintenance) => { setSelectedVehicleId(null); setSelectedTripId(null); setSelectedScheduledId(null); setMovingVehicleId(null); setReturningTripId(null); setReturningMaintenanceId(null); setSelectedOffSiteId((current) => current === maintenance.id ? null : maintenance.id); };
  const startMaintenanceReturn = (maintenance: VehicleMaintenance) => { setSelectedVehicleId(null); setSelectedTripId(null); setSelectedOffSiteId(null); setSelectedScheduledId(null); setMovingVehicleId(null); setReturningTripId(null); setReturningMaintenanceId(maintenance.id); };
  const selectScheduled = (maintenance: VehicleMaintenance) => { setSelectedVehicleId(null); setSelectedTripId(null); setSelectedOffSiteId(null); setMovingVehicleId(null); setReturningTripId(null); setReturningMaintenanceId(null); setSelectedScheduledId((current) => current === maintenance.id ? null : maintenance.id); };
  const wavingVehicleIds = useFuelChangeWave(fuelWaveRequest);
  const canDropOn = (spot: ParkingSpot) => !!movingVehicle && !spot.vehicle && canUseSpot(movingVehicle, spot);
  // 注意が必要な区画への移動は確認を挟む。
  const [moveWarningSpotId, setMoveWarningSpotId] = useState<string | null>(null);
  const moveWarningSpot = moveWarningSpotId ? data.spots.find((spot) => spot.id === moveWarningSpotId) ?? null : null;
  const moveTo = (spot: ParkingSpot, confirmed = false) => {
    if (!movingVehicle || !canDropOn(spot)) return;
    if (needsParkingSpotWarning(spot, movingVehicle) && !confirmed) { setMoveWarningSpotId(spot.id); return; }
    setMoveWarningSpotId(null);
    setMovingVehicleId(null);
    void mutate({ action: "moveVehicle", vehicleId: movingVehicle.id, version: movingVehicle.version, spotId: spot.id, actorName }, movingVehicle.parkingSpotId ? `${formatSpotLabel(spot)}へ移動しました` : `${movingVehicle.name}を${formatSpotLabel(spot)}に置きました`);
  };
  // 返却先の区画を決めたら、ガソリン残量を入力する返却画面を開く。
  const canReturnTo = (spot: ParkingSpot) => !!returningTrip && !spot.vehicle && canUseSpot(returningTrip.vehicle, spot);
  const returnTo = (spot: ParkingSpot) => {
    if (!returningTrip || !canReturnTo(spot)) return;
    setReturningTripId(null);
    openEnd(returningTrip, spot.id, () => startReturn(returningTrip));
  };
  const canReturnMaintenanceTo = (spot: ParkingSpot) => !!returningMaintenanceVehicle && !spot.vehicle && canUseSpot(returningMaintenanceVehicle, spot);
  // 車検から戻す区画を選んだら、利用中の返却と同じ小さな画面で駐車区画とガソリン残量を確かめる。
  const [maintenanceReturn, setMaintenanceReturn] = useState<{ maintenanceId: string; spotId: string } | null>(null);
  const maintenanceReturnItem = maintenanceReturn ? data.maintenances.find((item) => item.id === maintenanceReturn.maintenanceId && item.status === "ACTIVE" && item.kind === "OFF_SITE") ?? null : null;
  const maintenanceReturnVehicle = maintenanceReturnItem ? data.vehicles.find((vehicle) => vehicle.id === maintenanceReturnItem.vehicleId) ?? null : null;
  const maintenanceReturnSpot = maintenanceReturn ? data.spots.find((spot) => spot.id === maintenanceReturn.spotId) ?? null : null;
  const returnMaintenanceTo = (spot: ParkingSpot) => {
    if (!returningMaintenance || !returningMaintenanceVehicle || !canReturnMaintenanceTo(spot)) return;
    setReturningMaintenanceId(null);
    setMaintenanceReturn({ maintenanceId: returningMaintenance.id, spotId: spot.id });
  };
  const isTarget = (spot: ParkingSpot) => canDropOn(spot) || canReturnTo(spot) || canReturnMaintenanceTo(spot);
  const returnableCount = returningTrip ? data.spots.filter(canReturnTo).length : 0;
  const maintenanceReturnableCount = returningMaintenanceVehicle ? data.spots.filter(canReturnMaintenanceTo).length : 0;
  // 車両タグをかざして返却するときも、ドラッグや「返却」と同じく配置図で返却先を選ぶ。
  useEffect(() => {
    if (!returnRequest) return;
    const trip = trips.find((item) => item.id === returnRequest.tripId);
    if (trip) startReturn(trip);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- かざすたびに1回だけ始める。
  }, [returnRequest?.nonce]);
  const pickingVehicle = movingVehicle ?? returningTrip?.vehicle ?? returningMaintenanceVehicle ?? null;
  useParkingGuidanceAnnouncement(pickingVehicle ? "SELECT_SPOT" : null);
  useParkingGuidanceAnnouncement(moveWarningSpot && movingVehicle && isCustomerSpot(moveWarningSpot) ? "CUSTOMER_SPOT" : null);
  // 車検・修理で外出中の車両。区画は空けているので、右の一覧に出す。
  const offSiteMaintenances = data.maintenances.filter((item) => item.status === "ACTIVE" && item.kind === "OFF_SITE");
  const offSiteVehicleIds = new Set(offSiteMaintenances.map((item) => item.vehicleId));
  const selectedMaintenance = selectedVehicle?.status === "MAINTENANCE" ? activeMaintenanceOf(data, selectedVehicle.id) : null;
  const [maintenanceVehicleId, setMaintenanceVehicleId] = useState<string | null>(null);
  const maintenanceVehicle = maintenanceVehicleId ? data.vehicles.find((vehicle) => vehicle.id === maintenanceVehicleId) ?? null : null;
  // 予定どおり車検・整備に出す画面。予定と車両は最新のデータから引き直し、始まった予定なら閉じる。
  const [sendOutId, setSendOutId] = useState<string | null>(null);
  const sendOutMaintenance = sendOutId ? data.maintenances.find((item) => item.id === sendOutId && item.status === "SCHEDULED") ?? null : null;
  const sendOutVehicle = sendOutMaintenance ? data.vehicles.find((vehicle) => vehicle.id === sendOutMaintenance.vehicleId) ?? null : null;
  const selectedSendOut = selectedVehicle?.status === "AVAILABLE" ? data.maintenances.filter((item) => item.vehicleId === selectedVehicle.id && canSendOutMaintenance(item, reservationNow)).sort((a, b) => a.plannedStart.localeCompare(b.plannedStart))[0] ?? null : null;
  const offSiteEntries = offSiteMaintenances.flatMap((item) => { const vehicle = data.vehicles.find((candidate) => candidate.id === item.vehicleId); const spot = data.spots.find((candidate) => candidate.vehicle?.id === item.vehicleId); return vehicle ? [{ maintenance: item, vehicle, spotCode: spot?.code ?? null }] : []; });
  const upcomingMaintenances = getUpcomingMaintenances(data.maintenances, reservationNow);
  const maintenanceNeedsAttention = offSiteEntries.some(({ maintenance }) => !!maintenance.plannedEnd && Date.parse(maintenance.plannedEnd) < reservationNow) || upcomingMaintenances.some((maintenance) => canSendOutMaintenance(maintenance, reservationNow));
  // タイムラインの「駐車場で返却」から来たときは、その車の返却先選びから始める。
  useEffect(() => {
    const tripId = new URLSearchParams(window.location.search).get("returnTrip");
    if (!tripId) return;
    const trip = trips.find((item) => item.id === tripId);
    if (trip) startReturn(trip);
    window.history.replaceState({}, "", "/");
  }, [trips]);
  // タイムラインの「車検を終了」「車検を開始」から来たときは、戻す区画の選択・開始の画面から始める。
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returnId = params.get("returnMaintenance");
    const sendOutMaintenanceId = params.get("sendOutMaintenance");
    if (!returnId && !sendOutMaintenanceId) return;
    const returning = data.maintenances.find((item) => item.id === returnId && item.status === "ACTIVE" && item.kind === "OFF_SITE");
    if (returning) startMaintenanceReturn(returning);
    if (data.maintenances.some((item) => item.id === sendOutMaintenanceId && item.status === "SCHEDULED")) setSendOutId(sendOutMaintenanceId);
    window.history.replaceState({}, "", "/");
  }, [data.maintenances]);
  // 車両一覧の「配置図で置く」から来たときは、その車の置き場所選びから始める。
  useEffect(() => {
    const vehicleId = new URLSearchParams(window.location.search).get("placeVehicle");
    if (!vehicleId) return;
    const vehicle = data.vehicles.find((item) => item.id === vehicleId && item.active && item.status === "AVAILABLE");
    if (vehicle) startMove(vehicle);
    window.history.replaceState({}, "", "/");
  }, [data.vehicles]);
  return <><Card className="overflow-hidden">
    <div className="p-3 md:p-4">
      <div className="@container relative mx-auto aspect-[950/525] overflow-hidden rounded-xl border border-slate-200 bg-white" style={{ width: "min(100%, calc((100vh - 212px) * 1.81))" }}>
        <img src="/parking-layout.svg" alt="" className="pointer-events-none absolute inset-0 size-full select-none" draggable={false} />
        {fuelThankYou ? <FuelThankYouPopup key={fuelThankYou.operationId} state={fuelThankYou} onClose={() => onCloseFuelThankYou(fuelThankYou.operationId)} /> : null}
        {minionAnimationEnabled ? <MinionPerimeterRunners blocked={minionBlocked || Boolean(
          selectedVehicle || selectedTrip || selectedOffSite || selectedScheduled || returningTrip ||
          returningMaintenance || movingVehicleId || maintenanceVehicle || maintenanceReturn || sendOutMaintenance,
        )} /> : null}
        <IdleTraffic enabled={idleTrafficEnabled} colors={data.vehicles.filter((vehicle) => vehicle.active).map((vehicle) => vehicle.color)} />
        {visibleParkingSpots(data.spots).map((spot) => <div key={spot.id} data-parking-spot-id={spot.id} onDragOver={(e) => { if (isTarget(spot)) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (returningTrip) returnTo(spot); else if (returningMaintenance) returnMaintenanceTo(spot); else moveTo(spot); }} className={cn("absolute grid place-items-center rounded-[4px] border-2 transition", parkingSpotClass(spot, !!spot.vehicle && offSiteVehicleIds.has(spot.vehicle.id)), spot.vehicle && reservationByVehicle.has(spot.vehicle.id) && "border-violet-500", sendOutBadgeOf(spot.vehicle) && "border-amber-500", isTarget(spot) && "border-dashed border-emerald-400 bg-emerald-50", (canReturnTo(spot) || canReturnMaintenanceTo(spot)) && !needsParkingSpotWarning(spot, pickingVehicle) && "spot-beckon", pickingVehicle && !spot.vehicle && !canUseSpot(pickingVehicle, spot) && "cursor-not-allowed opacity-60", (spot.vehicle?.id === selectedVehicleId || spot.vehicle?.id === movingVehicleId) && "z-20 ring-4 ring-blue-700", spot.vehicle && changedVehicleIds.includes(spot.vehicle.id) && "z-10 ring-4 ring-amber-300 animate-pulse")} style={{ left: `${spot.x}%`, top: `${spot.y}%`, width: `${spot.width}%`, height: `${spot.height}%`, ...((canReturnTo(spot) || canReturnMaintenanceTo(spot)) ? { "--beckon-delay": `${(spot.x / 100) * 0.9}s` } as CSSProperties : {}) }}>
          {spot.vehicle && reservationByVehicle.has(spot.vehicle.id) ? <ParkingReservationBadge reservation={reservationByVehicle.get(spot.vehicle.id)!} /> : null}
          {sendOutBadgeOf(spot.vehicle) ? <MaintenanceSendOutBadge maintenance={sendOutBadgeOf(spot.vehicle)!} now={reservationNow} /> : null}
          {spot.vehicle && spot.vehicle.fuelLevel !== null && !offSiteVehicleIds.has(spot.vehicle.id) ? <FuelFill level={spot.vehicle.fuelLevel} waving={wavingVehicleIds.includes(spot.vehicle.id)} vehicleId={spot.vehicle.id} /> : null}
          <span className="absolute left-1 top-0.5 z-[1] text-[9px] font-black text-slate-500 @5xl:text-[10px] @min-[87.5rem]:text-[13px]">{spot.code}{spotRoleTag(spot) ? <small className={cn("ml-0.5 text-[7px] @5xl:text-[8px] @min-[87.5rem]:text-[10px]", spot.role !== "HOLDING" && "hidden @2xl:inline", spot.role === "TEMPORARY" && "text-slate-400")}>{spotRoleTag(spot)}</small> : null}</span>
          {spot.vehicle ? <div className="relative size-full" data-move-mode={moveMode || undefined}>{moveMode ? <button type="button" draggable aria-pressed={spot.vehicle.id === movingVehicleId} title={`${spot.vehicle.name}を移動`} onClick={() => setMovingVehicleId((current) => current === spot.vehicle?.id ? null : spot.vehicle?.id ?? null)} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setMovingVehicleId(spot.vehicle?.id ?? null); }} className="grid size-full cursor-grab place-content-center overflow-hidden text-center active:cursor-grabbing">{vehicleTileContent(spot.vehicle, spot.orientation === "horizontal", offSiteVehicleIds.has(spot.vehicle.id))}<GripVertical aria-hidden className="pointer-events-none absolute right-0.5 top-0.5 size-3.5 text-slate-400" /></button> : <button type="button" aria-pressed={spot.vehicle.id === selectedVehicleId} title={`${spot.vehicle.name}の詳細を表示`} onClick={() => selectVehicle(spot.vehicle?.id === selectedVehicleId ? null : spot.vehicle ?? null)} className={cn("grid size-full place-content-center overflow-hidden text-center", offSiteVehicleIds.has(spot.vehicle.id) && "opacity-60")}>{vehicleTileContent(spot.vehicle, spot.orientation === "horizontal", offSiteVehicleIds.has(spot.vehicle.id))}</button>}{spot.vehicle.fuelLevel !== null && !offSiteVehicleIds.has(spot.vehicle.id) ? <span className={cn("pointer-events-none absolute bottom-0.5 right-0.5 max-w-[calc(100%-0.25rem)] overflow-hidden whitespace-nowrap text-right text-[6px] font-black leading-none @2xl:text-[7px] @5xl:text-[9px] @min-[87.5rem]:text-[12px]", { empty: "text-red-700", low: "text-amber-800", normal: "text-emerald-800" }[fuelTone(spot.vehicle.fuelLevel)])}><FuelLevelLabel level={spot.vehicle.fuelLevel} compact /></span> : null}</div> : <button type="button" title={`${formatSpotLabel(spot)}へ返却`} onClick={() => { if (returningTrip) returnTo(spot); else if (returningMaintenance) returnMaintenanceTo(spot); else if (moveMode) moveTo(spot); else openReturn(spot); }} className={cn("grid size-full place-content-center overflow-hidden text-center transition", pickingVehicle ? !isTarget(spot) && "cursor-default" : "hover:bg-slate-100/70")}><EmptyParkingSpotLabel spot={spot} /></button>}
        </div>)}
        {selectedVehicle || selectedTrip || selectedOffSite || selectedScheduled ? <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[25] bg-slate-950/[0.07]" /> : null}
        {selectedVehicle && selectedSpot ? <div role="region" aria-label={`${selectedVehicle.name}の詳細`} className="absolute inset-x-2 bottom-2 z-30 mx-auto flex max-w-xl flex-col gap-3 rounded-2xl border border-slate-300 bg-white p-3 shadow-[0_18px_48px_-18px_rgba(15,23,42,0.55)] ring-1 ring-white/80">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-100"><CarFront className="size-5" style={vehicleIconStyle(selectedVehicle.color)} /></span>
            <div className="min-w-0 flex-1 pr-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-[11px] font-black text-slate-500">{selectedVehicle.code}</span><b className="break-words text-sm">{selectedVehicle.name}</b>{selectedVehicle.status === "MAINTENANCE" ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-800">{MAINTENANCE_KIND_SHORT_LABELS[selectedMaintenance?.kind ?? "ON_SITE"]}</span> : null}<span className="break-words text-[10px] font-bold text-slate-500">{selectedVehicle.plateNumber}</span><VehicleEquipmentBadges vehicle={selectedVehicle} className="mt-0 flex-wrap" /></div>
              {selectedMaintenance ? <p className="text-[10px] font-bold text-slate-500">戻り予定 {selectedMaintenance.plannedEnd ? formatMaintenanceTime(selectedMaintenance.plannedEnd) : "未定"}</p> : null}
              {selectedMaintenance?.note ? <p className="truncate text-[10px] text-slate-500">{selectedMaintenance.note}</p> : null}
            </div>
          </div>
          <div role="group" aria-label="車両の操作" className="space-y-2">
            {selectedSendOut ? <Button className="min-h-12 w-full whitespace-nowrap bg-amber-600 px-3 text-sm hover:bg-amber-700" onClick={() => { setSelectedVehicleId(null); setSendOutId(selectedSendOut.id); }}><Wrench className="size-3.5" />{selectedSendOut.kind === "OFF_SITE" ? "車検を開始" : "整備を開始"}（予定 {formatMaintenanceStart(selectedSendOut.plannedStart, reservationNow)}）</Button> : null}
            {selectedVehicle.status === "MAINTENANCE" ? <Button className="min-h-12 w-full whitespace-nowrap bg-emerald-600 px-3 text-sm hover:bg-emerald-700" onClick={() => { setSelectedVehicleId(null); setMaintenanceVehicleId(selectedVehicle.id); }}><Wrench className="size-3.5" />{selectedMaintenance?.kind === "OFF_SITE" ? "戻った" : "整備解除"}</Button> : <>
              <div className="grid grid-cols-2 gap-2">
                <Button className="min-h-12 gap-1.5 whitespace-nowrap px-2 text-sm" disabled={selectedVehicle.status !== "AVAILABLE"} onClick={() => openStart(selectedVehicle)}><CarFront className="size-4 shrink-0" />今すぐ利用</Button>
                <Button variant="ghost" className="min-h-12 gap-1.5 whitespace-nowrap border-violet-200 bg-violet-50 px-2 text-sm text-violet-800 hover:bg-violet-100" onClick={() => openReserve(selectedVehicle)}><CalendarClock className="size-4 shrink-0" />予約する</Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" className="min-h-9 gap-1 whitespace-nowrap px-2 text-xs" onClick={() => startMove(selectedVehicle)}><MapPin className="size-3.5 shrink-0" />位置変更</Button>
                <Button variant="ghost" className="min-h-9 gap-1 whitespace-nowrap px-2 text-xs" onClick={() => openFuel(selectedVehicle)}><Fuel className="size-3.5 shrink-0" />残量変更</Button>
              </div>
            </>}
          </div>
          <button type="button" aria-label="車両詳細を閉じる" onClick={() => setSelectedVehicleId(null)} className="absolute -right-2.5 -top-2.5 grid size-8 place-items-center rounded-full border border-slate-300 bg-white text-slate-500 shadow-lg hover:bg-slate-100 hover:text-slate-800"><X className="size-4" /></button>
        </div> : null}
        {selectedTrip ? <ActiveTripPopover trip={selectedTrip} reservations={data.nextReservations} mutate={mutate} actorName={actorName} onReturn={() => startReturn(selectedTrip)} onClose={() => setSelectedTripId(null)} /> : null}
        {selectedOffSite && selectedOffSiteVehicle ? <OffSiteMaintenancePopover key={selectedOffSite.id} maintenance={selectedOffSite} vehicle={selectedOffSiteVehicle} reservations={data.nextReservations} mutate={mutate} onReturn={() => startMaintenanceReturn(selectedOffSite)} onClose={() => setSelectedOffSiteId(null)} /> : null}
        {selectedScheduled && selectedScheduledVehicle ? <ScheduledMaintenancePopover key={selectedScheduled.id} maintenance={selectedScheduled} vehicle={selectedScheduledVehicle} now={reservationNow} onStart={() => { setSelectedScheduledId(null); setSendOutId(selectedScheduled.id); }} onClose={() => setSelectedScheduledId(null)} /> : null}
      </div>
      {returningTrip ? <div role="status" className="mx-auto mt-2 flex max-w-md items-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 p-2"><LogOut className="size-4 shrink-0 text-blue-600" /><p className="mr-auto text-xs font-bold"><b>{returningTrip.vehicle.name}</b>{returnableCount > 0 ? <>を返却する区画をタップ（点滅中の空き{returnableCount}区画・ドラッグも可）</> : "を返却できる空き区画がありません"}</p><Button variant="ghost" className="min-h-8 shrink-0 whitespace-nowrap px-3 text-xs" onClick={() => setReturningTripId(null)}>やめる</Button></div> : null}
      {returningMaintenance && returningMaintenanceVehicle ? <div role="status" className="mx-auto mt-2 flex max-w-md items-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 p-2"><Wrench className="size-4 shrink-0 text-blue-600" /><p className="mr-auto text-xs font-bold"><b>{returningMaintenanceVehicle.name}</b>{maintenanceReturnableCount > 0 ? <>を停める区画をタップ（点滅中の空き{maintenanceReturnableCount}区画・ドラッグも可）</> : "を停められる空き区画がありません"}</p><Button variant="ghost" className="min-h-8 shrink-0 whitespace-nowrap px-3 text-xs" onClick={() => setReturningMaintenanceId(null)}>やめる</Button></div> : null}
      {movingVehicle ? <div role="status" className="mx-auto mt-2 flex max-w-md items-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 p-2"><Move className="size-4 shrink-0 text-blue-600" /><p className="mr-auto text-xs font-bold"><b>{movingVehicle.name}</b>{movingVehicle.parkingSpotId ? "の移動先" : "を置く区画"}をタップ（ドラッグも可）</p><Button variant="ghost" className="min-h-8 shrink-0 whitespace-nowrap px-3 text-xs" onClick={() => setMovingVehicleId(null)}>やめる</Button></div> : null}
    </div>
  </Card>
  <ActiveVehicleSidebar trips={trips} reservationPanel={<ParkingReservations reservations={parkingReservations} onEdit={openEdit} />} maintenancePanel={<UpcomingMaintenances items={upcomingMaintenances} vehicles={data.vehicles} spots={data.spots} now={reservationNow} onOpen={(_vehicle, maintenance) => selectScheduled(maintenance)} />} maintenancePlannedCount={upcomingMaintenances.length} maintenanceNeedsAttention={maintenanceNeedsAttention} mineEmployeeId={currentEmployeeId} offSite={offSiteEntries} unplaced={unplacedVehicles} selectedTripId={selectedTripId} selectedOffSiteId={selectedOffSiteId} returningTripId={returningTripId} returningMaintenanceId={returningMaintenanceId} placingVehicleId={movingVehicle && !movingVehicle.parkingSpotId ? movingVehicle.id : null} onSelect={selectTrip} onSelectOffSite={selectOffSite} onPlace={(vehicle) => { if (movingVehicleId === vehicle.id) setMovingVehicleId(null); else startMove(vehicle); }} onStart={(vehicle) => { setMovingVehicleId(null); openStart(vehicle); }} onDragStart={startReturn} onDragEnd={() => setReturningTripId(null)} onDragOffSiteStart={startMaintenanceReturn} onDragOffSiteEnd={() => setReturningMaintenanceId(null)} />
  {maintenanceVehicle ? <MaintenanceDialog key={maintenanceVehicle.id} vehicle={maintenanceVehicle} data={data} mutate={mutate} currentEmployeeId={currentEmployeeId} onChooseSpot={() => { const activeItem = data.maintenances.find((item) => item.vehicleId === maintenanceVehicle.id && item.status === "ACTIVE" && item.kind === "OFF_SITE"); setMaintenanceVehicleId(null); if (activeItem) startMaintenanceReturn(activeItem); }} onClose={() => setMaintenanceVehicleId(null)} /> : null}
  {maintenanceReturn && maintenanceReturnItem && maintenanceReturnVehicle && maintenanceReturnSpot ? <MaintenanceReturnDialog key={`${maintenanceReturn.maintenanceId}:${maintenanceReturn.spotId}`} vehicle={maintenanceReturnVehicle} spot={maintenanceReturnSpot} spots={data.spots} mutate={mutate} currentEmployeeId={currentEmployeeId} onChangeSpot={() => { setMaintenanceReturn(null); startMaintenanceReturn(maintenanceReturnItem); }} onClose={() => setMaintenanceReturn(null)} /> : null}
  {moveWarningSpot && movingVehicle && canDropOn(moveWarningSpot) ? <DialogShell title={`${formatSpotLabel(moveWarningSpot)}に置きますか？`} subtitle={`${movingVehicle.name}の駐車先を確認してください`} onClose={() => setMoveWarningSpotId(null)}><div className="space-y-4">
    <ParkingSpotNotice spot={moveWarningSpot} spots={data.spots} vehicle={movingVehicle} />
    <div className="grid grid-cols-2 gap-2"><Button variant="ghost" onClick={() => moveTo(moveWarningSpot, true)}>このまま止める</Button><Button onClick={() => setMoveWarningSpotId(null)}>別の区画にする</Button></div>
  </div></DialogShell> : null}
  {sendOutMaintenance && sendOutVehicle ? <SendOutDialog vehicle={sendOutVehicle} maintenance={sendOutMaintenance} data={data} mutate={mutate} currentEmployeeId={currentEmployeeId} onClose={() => setSendOutId(null)} /> : null}
  </>;
}

function DialogShell({ title, subtitle, onClose, children, footer, wide = false, compact = false, busy = false, onPointerPresenceChange, onUserInteraction }: { title: string; subtitle: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; compact?: boolean; busy?: boolean; onPointerPresenceChange?: (inside: boolean) => void; onUserInteraction?: () => void }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = dialog?.querySelector<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])");
    focusable?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); if (!busyRef.current) onCloseRef.current(); return; }
      if (event.key !== "Tab" || !dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])")];
      if (items.length === 0) return;
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); returnFocus.current?.focus(); };
  }, []);
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-3 backdrop-blur-sm sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-busy={busy} onMouseEnter={() => onPointerPresenceChange?.(true)} onMouseLeave={() => onPointerPresenceChange?.(false)} onKeyDownCapture={onUserInteraction} className={cn("max-h-[94vh] w-full rounded-2xl bg-white shadow-2xl sm:rounded-3xl", footer ? "flex flex-col overflow-hidden" : "overflow-y-auto", compact ? (wide ? "max-w-7xl" : "max-w-5xl") : wide ? "max-w-3xl" : "max-w-lg")}><div className={cn("sticky top-0 z-10 flex shrink-0 justify-between border-b border-slate-100 bg-white p-4", compact ? "items-center sm:py-3" : "items-start sm:p-5")}><div><div className="flex flex-wrap items-center gap-2"><h2 id={titleId} className="text-lg font-black">{title}</h2>{busy ? <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold text-blue-700"><LoaderCircle className="size-3 animate-spin" />処理中</span> : null}</div>{subtitle ? <p className="mt-1 text-xs text-slate-500">{subtitle}</p> : null}</div><button aria-label={busy ? "処理中は閉じられません" : "閉じる"} disabled={busy} onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"><X className="size-4" /></button></div><div className={cn("p-4", compact ? "sm:py-3" : "sm:p-5", footer && "min-h-0 overflow-y-auto overscroll-contain")}>{children}</div>{footer ? <div className="shrink-0 border-t border-slate-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5">{footer}</div> : null}</div></div>;
}

function OperationSummary({ items, tone = "slate" }: { items: { label: string; value: ReactNode }[]; tone?: "slate" | "violet" | "emerald" }) {
  return <dl aria-label="登録内容の確認" className={cn("grid gap-px overflow-hidden rounded-xl border text-left sm:grid-cols-2", tone === "violet" ? "border-violet-200 bg-violet-100" : tone === "emerald" ? "border-emerald-200 bg-emerald-100" : "border-slate-200 bg-slate-200")}>{items.map((item) => <div key={item.label} className="min-w-0 bg-white px-3 py-2.5"><dt className={cn("text-[10px] font-bold", tone === "violet" ? "text-violet-600" : tone === "emerald" ? "text-emerald-700" : "text-slate-500")}>{item.label}</dt><dd className="mt-0.5 truncate text-sm font-black text-slate-900">{item.value}</dd></div>)}</dl>;
}

function OperationProgress({ labels, current, className, quiet = false }: { labels: [string, string, string]; current: 1 | 2 | 3; className?: string; quiet?: boolean }) {
  return <ol aria-label="操作の進行状況" className={cn("grid grid-cols-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-50", className)}>{labels.map((label, index) => {
    const step = (index + 1) as 1 | 2 | 3;
    const complete = step < current;
    const active = step === current;
    return <li key={label} aria-current={active ? "step" : undefined} className={cn("flex items-center justify-center gap-1.5 border-r border-slate-200 px-2 text-center text-[11px] font-bold last:border-r-0", quiet ? "min-h-9" : "min-h-11", active ? "bg-blue-600 text-white" : complete ? quiet ? "bg-white text-slate-600" : "bg-emerald-50 text-emerald-700" : "text-slate-400")}><span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-[10px]", active ? "bg-white text-blue-700" : complete ? quiet ? "bg-slate-200 text-slate-600" : "bg-emerald-600 text-white" : "bg-slate-200 text-slate-500")}>{complete ? <Check className="size-3" /> : step}</span><span>{label}</span></li>;
  })}</ol>;
}
const field = "min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50";
const NFC_SCAN_TIMEOUT_MS = 15_000;
function useNfcScanTimeout(active: boolean, onTimeout: () => void) {
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => onTimeoutRef.current(), NFC_SCAN_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [active]);
}
// 利用開始の手順。今やる手順は青、済んだ手順は緑、まだ先の手順は灰色で示す。
function StartStep({ step, label, state, children, compact = false, contentClassName }: { compact?: boolean; contentClassName?: string; step: 1 | 2 | 3; label: string; state: "done" | "active" | "upcoming"; children: ReactNode }) {
  return <section aria-current={state === "active" ? "step" : undefined} className={cn("flex flex-col rounded-2xl border transition", compact ? "gap-2 p-3" : "gap-3 p-4", state === "done" ? "border-emerald-200 bg-emerald-50/60" : state === "active" ? "border-blue-400 bg-white ring-4 ring-blue-50" : "border-dashed border-slate-300 bg-slate-50/60")}>
    <h3 className={cn("flex items-center gap-2 text-sm font-black", state === "done" ? "text-emerald-800" : state === "active" ? "text-blue-700" : "text-slate-400")}><span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-xs", state === "done" ? "bg-emerald-600 text-white" : state === "active" ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-500")}>{state === "done" ? <Check className="size-3.5" /> : step}</span>{label}</h3>
    <div className={cn("flex flex-1 flex-col", compact ? "gap-2" : "gap-3", state === "upcoming" && "opacity-60", contentClassName)}>{children}</div>
  </section>;
}
export function StartDialog({ intent = "now", kiosk, employees, vehicles, trips, spots = [], initialEmployee, initialVehicleId, submitting, readerMissing: readerMissingAtOpen = false, onClose, onSubmit }: { intent?: "now" | "scheduled"; kiosk: boolean; readerMissing?: boolean; employees: Employee[]; vehicles: Vehicle[]; trips: Trip[]; spots?: ParkingSpot[]; initialEmployee: Employee | null; initialVehicleId: string; submitting: boolean; onClose: () => void; onSubmit: (v: { employeeId: string; employeeName: string; vehicleId: string; minutes: number; plannedStart: string | null }) => void }) {
  const formId = useId();
  const [employeeId, setEmployeeId] = useState(initialEmployee?.id ?? "");
  const [nfcUid, setNfcUid] = useState(initialEmployee?.nfcUid ?? "");
  const [nfcError, setNfcError] = useState("");
  // ヘッダーと同じ端末判定を使う。「自動」で各自PCと判定された場合も読取を要求しない。
  const manualOnly = !kiosk;
  const [employeeScanEnabled, setEmployeeScanEnabled] = useState(() => !initialEmployee && kiosk);
  const [employeeScanTimedOut, setEmployeeScanTimedOut] = useState(false);
  const [startFuelNotices, setStartFuelNotices] = useState<FuelReturnNotice[]>(() => FUEL_NOTICE_LEVELS.map((level) => defaultFuelReturnNotice(level, "START")));
  const [fuelNoticeAcknowledged, setFuelNoticeAcknowledged] = useState(false);
  useEffect(() => {
    setEmployeeScanEnabled(kiosk);
    setEmployeeScanTimedOut(false);
    setNfcError("");
  }, [kiosk]);
  useEffect(() => {
    if (intent !== "now") return;
    const controller = new AbortController();
    void fetch("/api/settings/fuel-return?phase=START", { cache: "no-store", signal: controller.signal }).then(async (response) => { if (response.ok) setStartFuelNotices((await response.json()).notices); }).catch(() => {});
    return () => controller.abort();
  }, [intent]);
  const vehicleId = initialVehicleId;
  const [totalMinutes, setTotalMinutes] = useState(60);
  const [untilLunchEnd, setUntilLunchEnd] = useState(false);
  const startMode = intent;
  const initialScheduledStart = () => {
    const inUse = trips.find((trip) => trip.vehicleId === initialVehicleId && trip.status === "IN_USE");
    return new Date(Math.ceil(Math.max(nextQuarterHour().getTime(), inUse ? new Date(inUse.plannedEnd).getTime() : 0) / (15 * 60_000)) * 15 * 60_000);
  };
  const [allDayDate, setAllDayDate] = useState(() => allDayDates(new Date()).min);
  const [scheduleKind, setScheduleKind] = useState<"timed" | "allDay" | "multiDay">("timed");
  const [scheduledStart, setScheduledStart] = useState(initialScheduledStart);
  const [multiDayStart, setMultiDayStart] = useState(initialScheduledStart);
  const [multiDayEnd, setMultiDayEnd] = useState(() => new Date(initialScheduledStart().getTime() + 24 * 60 * 60_000));
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 30_000); return () => window.clearInterval(timer); }, []);
  const selectedEmployee = employees.find((person) => person.id === employeeId);
  const selectedVehicle = vehicles.find((vehicle) => vehicle.id === vehicleId);
  const departureBlocked = startMode === "now" && selectedVehicle ? blockingFrontSpots(spots.find((spot) => spot.id === selectedVehicle.parkingSpotId), spots, selectedVehicle.id).length > 0 : false;
  useParkingGuidanceAnnouncement(startMode === "now" && selectedVehicle ? departureBlocked ? "BLOCKED_OUT" : "DEPARTURE" : null);
  const startFuelNotice = startMode === "now" && selectedVehicle?.fuelLevel !== null && selectedVehicle?.fuelLevel !== undefined ? startFuelNotices.find((notice) => notice.level === selectedVehicle.fuelLevel && notice.displayMode !== "NONE") ?? null : null;
  const requiresFuelNoticeAcknowledgement = startFuelNotice?.displayMode === "MODAL" && !fuelNoticeAcknowledged;
  useEffect(() => { setFuelNoticeAcknowledged(false); }, [selectedVehicle?.id, startFuelNotice?.level, startFuelNotice?.displayMode]);
  const selectedAllDayStart = allDayStart(allDayDate, now);
  const allDayBeginning = selectedAllDayStart ?? new Date(`${allDayDates(now).min}T06:00:00+09:00`);
  const scheduledEnd = scheduleKind === "allDay" ? new Date(allDayBeginning.getTime() + 16 * 60 * 60_000) : scheduleKind === "multiDay" ? multiDayEnd : new Date(scheduledStart.getTime() + totalMinutes * 60_000);
  const effectiveStart = startMode === "now" ? now : scheduleKind === "multiDay" ? multiDayStart : scheduleKind === "allDay" ? allDayBeginning : scheduledStart;
  // 昼休み中は13:00返却をワンタップで選べる。最短15分を切る12:45以降は出さない。
  const lunchMinutes = Math.ceil((new Date(now).setHours(13, 0, 0, 0) - now.getTime()) / 60_000);
  const lunchAvailable = startMode === "now" && now.getHours() === 12 && lunchMinutes >= 15;
  const lunchActive = untilLunchEnd && startMode === "now" && lunchAvailable;
  const durationMinutes = lunchActive ? lunchMinutes : totalMinutes;
  const plannedEnd = startMode === "now" ? new Date(now.getTime() + durationMinutes * 60_000) : scheduledEnd;
  const submissionMinutes = startMode === "now" ? durationMinutes : Math.round((plannedEnd.getTime() - effectiveStart.getTime()) / 60_000);
  const durationLabel = durationMinutes < 60 ? `${durationMinutes}分` : `${Math.floor(durationMinutes / 60)}時間${durationMinutes % 60 ? `${durationMinutes % 60}分` : ""}`;
  const changeDuration = (amount: number) => { setUntilLunchEnd(false); setTotalMinutes(Math.max(15, Math.min(10_080, durationMinutes + amount))); };
  const changeScheduledStart = (amount: number) => setScheduledStart((current) => {
    const minimum = nextQuarterHour();
    const candidate = new Date(current.getTime() + amount * 60_000);
    return candidate < minimum ? minimum : candidate;
  });
  const timedDays = ([0, 1, 2] as const).map((offset) => ({ offset, label: ["今日", "明日", "明後日"][offset], date: new Date(tokyoDayStart(now).getTime() + offset * 86_400_000) }));
  const setScheduledDay = (offset: 0 | 1 | 2) => setScheduledStart((current) => {
    const clockMinutes = (current.getTime() - tokyoDayStart(current).getTime()) / 60_000;
    const target = new Date(tokyoDayStart().getTime() + offset * 86_400_000 + clockMinutes * 60_000);
    const minimum = nextQuarterHour();
    return target < minimum ? minimum : target;
  });
  const scheduledValid = startMode === "now" || ((scheduleKind !== "allDay" || !!selectedAllDayStart) && effectiveStart > now && plannedEnd > effectiveStart && submissionMinutes >= 15 && submissionMinutes <= 10_080);
  const activeReservation = startMode === "now" && selectedEmployee ? trips.filter((trip) => trip.status === "RESERVED" && trip.vehicleId === vehicleId && trip.employeeId === selectedEmployee.id && new Date(trip.plannedStart).getTime() <= now.getTime() && new Date(trip.plannedEnd).getTime() > now.getTime()).sort((left, right) => new Date(left.plannedStart).getTime() - new Date(right.plannedStart).getTime())[0] : undefined;
  const activeReservationMinutes = activeReservation ? Math.max(15, Math.ceil((new Date(activeReservation.plannedEnd).getTime() - now.getTime()) / 60_000)) : submissionMinutes;
  const identifyEmployee = async (uid: string) => {
    const normalized = normalizeNfcUid(uid);
    try {
      const result = await resolveNfcUid(normalized);
      const person = result?.kind === "employee" ? employees.find((item) => item.id === result.id) : undefined;
      if (!person) { playNfcSound("error"); setEmployeeId(""); setNfcError("登録されていない社員タグです"); return; }
      playNfcSound("success");
      setEmployeeId(person.id); setNfcUid(normalized); setNfcError(""); setEmployeeScanEnabled(false); setEmployeeScanTimedOut(false);
    } catch { playNfcSound("error"); setEmployeeId(""); setNfcError("NFCタグを確認できませんでした。接続状態を確認してください"); }
  };
  const bridgeStatus = useScannerBridge(!manualOnly && !selectedEmployee && employeeScanEnabled, async (scan) => {
    if (scan.kind === "nfc") { await identifyEmployee(scan.value); return; }
    try {
      const result = await resolveQrCode(scan.value);
      const person = result?.kind === "employee" ? employees.find((item) => item.id === result.id) : undefined;
      if (!person) { playNfcSound("error"); setEmployeeId(""); setNfcError("登録されていない社員QRです"); return; }
      playNfcSound("success"); setEmployeeId(person.id); setNfcError(""); setEmployeeScanEnabled(false); setEmployeeScanTimedOut(false);
    } catch (error) { playNfcSound("error"); setEmployeeId(""); setNfcError(error instanceof Error ? error.message : "QRコードを確認できませんでした"); }
  });
  // リーダーが未接続のときは社員番号の検索を最初から出す。検索中につながっても、入力を消さないよう画面は切り替えない。
  const readerMissing = useReaderMissing(bridgeStatus, readerMissingAtOpen);
  useNfcScanTimeout(!manualOnly && !readerMissing && !selectedEmployee && employeeScanEnabled, () => {
    setEmployeeScanEnabled(false);
    setEmployeeScanTimedOut(true);
  });
  const immediate = startMode === "now";
  const manualNfcInput = <div className="flex gap-2"><input aria-label="NFC UIDを手入力" className={field} value={nfcUid} onChange={(event) => setNfcUid(event.target.value)} onBlur={() => setNfcUid(normalizeNfcUid(nfcUid))} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); identifyEmployee(nfcUid); } }} placeholder="NFC UIDを手入力" /><Button type="button" className="min-h-12 shrink-0 whitespace-nowrap px-4" onClick={() => identifyEmployee(nfcUid)}>認識</Button></div>;
  return <DialogShell compact wide={!immediate && readerMissing && !manualOnly} busy={submitting} footer={<div role="group" aria-label="利用登録の確定" className="flex flex-col gap-3 sm:flex-row sm:items-center"><div className="grid grid-cols-[auto_1fr] gap-2 sm:ml-auto sm:flex sm:shrink-0"><Button type="button" variant="ghost" className="min-h-14 whitespace-nowrap px-5" disabled={submitting} onClick={onClose}>キャンセル</Button><Button type="submit" form={formId} className="min-h-14 min-w-0 whitespace-normal text-base sm:min-w-60" disabled={submitting || requiresFuelNoticeAcknowledgement || !selectedEmployee || !selectedVehicle || (!activeReservation && !scheduledValid)}>{submitting ? <LoaderCircle className="size-5 animate-spin" /> : startMode === "scheduled" ? <Clock3 className="size-5" /> : <CarFront className="size-5" />}{submitting ? "登録しています…" : requiresFuelNoticeAcknowledgement ? "先に給油案内を確認してください" : !selectedEmployee ? manualOnly || readerMissing ? "先に利用者を選んでください" : "先に社員証・QRを読み取ってください" : activeReservation ? "予約した車両を利用開始" : startMode === "scheduled" ? "この内容で予約" : "この内容で利用開始"}</Button></div></div>} title={activeReservation ? "予約した車両を利用開始" : startMode === "scheduled" ? "車両を予約" : "今すぐ利用"} subtitle={immediate ? "" : "予約当日は利用開始の操作が必要です。"} onClose={onClose}><>{startFuelNotice ? <section role={startFuelNotice.displayMode === "MESSAGE" ? "status" : "alert"} className={cn("rounded-2xl border bg-white", immediate ? "mb-3 flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between" : "mb-4 p-4", startFuelNotice.displayMode === "MODAL" ? "border-amber-300 ring-4 ring-amber-50" : "border-slate-200")}><FuelReturnNoticeMessage notice={startFuelNotice} kiosk={kiosk} dense={immediate} />{startFuelNotice.displayMode === "MODAL" && !fuelNoticeAcknowledged ? <Button type="button" variant="secondary" className={immediate ? "min-h-11 shrink-0" : "mt-3 w-full"} onClick={() => setFuelNoticeAcknowledged(true)}><Check className="size-4" />確認しました</Button> : null}</section> : null}<form id={formId} className={cn("grid items-start gap-3 sm:grid-cols-2", immediate ? "lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)_minmax(0,1fr)]" : readerMissing && !manualOnly ? "lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.25fr)_minmax(0,1.85fr)]" : "lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)_minmax(0,1.85fr)]")} onSubmit={(e) => { e.preventDefault(); if (!submitting && !requiresFuelNoticeAcknowledgement && selectedVehicle && selectedEmployee && (activeReservation || scheduledValid)) onSubmit({ employeeId, employeeName: selectedEmployee.name, vehicleId, minutes: activeReservationMinutes, plannedStart: activeReservation ? null : startMode === "scheduled" ? effectiveStart.toISOString() : null }); }}>
    <div className="flex flex-col gap-3 lg:contents">
      <StartStep compact step={1} label="車両確認" state={selectedVehicle ? "done" : "active"}>{selectedVehicle ? <div className="flex items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white"><CarFront className="size-6" style={vehicleIconStyle(selectedVehicle.color)} /></span><div className="min-w-0 flex-1"><p className="truncate text-base font-black text-slate-900">{selectedVehicle.name}</p><p className="truncate text-xs text-emerald-800">{selectedVehicle.plateNumber}</p><VehicleEquipmentBadges vehicle={selectedVehicle} /></div></div> : <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">車両を確認できません。画面を閉じて選び直してください。</p>}{startMode === "now" && selectedVehicle ? <FrontSpotNotice spot={spots.find((spot) => spot.id === selectedVehicle.parkingSpotId)} spots={spots} vehicleId={selectedVehicle.id} direction="out" /> : null}</StartStep>
      <StartStep compact step={2} label="利用者確認" state={selectedEmployee ? "done" : "active"}>{selectedEmployee ? <div role="status" className="flex items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-emerald-700"><UserRound className="size-6" /></span><div className="min-w-0 flex-1"><p className="truncate text-base font-black text-slate-900">{selectedEmployee.name}</p><p className="truncate text-xs text-emerald-800">社員番号 {selectedEmployee.code} ・ {selectedEmployee.department}</p></div><button type="button" onClick={() => { setEmployeeId(""); setNfcUid(""); setEmployeeScanEnabled(true); setEmployeeScanTimedOut(false); }} className="min-h-11 shrink-0 whitespace-nowrap rounded-xl px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100">選び直す</button></div> : manualOnly ? <EmployeePicker employees={employees} compact disabled={submitting} onSelect={(person) => { setEmployeeId(person.id); setNfcUid(person.nfcUid); setNfcError(""); setEmployeeScanEnabled(false); }} /> : readerMissing ? <div className="space-y-2"><p className="text-base font-black text-slate-900">社員番号で探す</p><EmployeePicker employees={employees} compact keypadInitiallyOpen disabled={submitting} onSelect={(person) => { setEmployeeId(person.id); setNfcUid(person.nfcUid); setNfcError(""); setEmployeeScanEnabled(false); setEmployeeScanTimedOut(false); }} />{nfcError ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-600">{nfcError}</p> : null}<ReaderMissingNote status={bridgeStatus} /></div> : <div className={cn("rounded-xl border p-2 lg:[&:has(details[open])>.scanner-prompt]:hidden", employeeScanTimedOut ? "border-amber-200 bg-amber-50" : "border-blue-200 bg-blue-50")}><div className="scanner-prompt"><div className={cn("flex min-h-14 items-center gap-2", employeeScanTimedOut ? "text-amber-800" : "text-blue-700")}><span className="grid size-11 shrink-0 place-items-center rounded-full bg-white"><QrCode className={cn("size-6", employeeScanEnabled && "animate-pulse")} /></span><div><p className="text-base font-black">{employeeScanTimedOut ? "社員証・QRを読み取れませんでした" : "社員証をかざすか、社員QRを読み取ってください"}</p><p role="status" aria-live="polite" className={cn("mt-1 text-xs", employeeScanTimedOut ? "font-bold text-amber-700" : bridgeStatus === "ready" ? "font-bold text-emerald-700" : "text-blue-600")}>{employeeScanTimedOut ? "15秒以内に読み取れませんでした。再試行または手動選択ができます。" : scannerBridgeStatusText(bridgeStatus)}</p></div></div>{employeeScanTimedOut ? null : <NfcBridgeHelp status={bridgeStatus} className="mt-3" />}{employeeScanTimedOut ? <button type="button" onClick={() => { setEmployeeScanEnabled(true); setEmployeeScanTimedOut(false); setNfcError(""); }} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700"><QrCode className="size-4" />読取を再試行</button> : null}</div>{nfcError ? <p role="alert" className="mt-3 rounded-xl bg-white p-3 text-xs font-bold text-rose-600">{nfcError}</p> : null}<details className={cn("mt-2 border-t pt-1 lg:open:mt-0 lg:open:border-0 lg:open:pt-0", employeeScanTimedOut ? "border-amber-200" : "border-blue-200")}><summary className="flex min-h-12 cursor-pointer list-none items-center justify-center rounded-xl text-xs font-bold text-slate-600 hover:bg-white/70">社員番号で探す（手動選択）</summary><div className="mt-1 space-y-2"><EmployeePicker employees={employees} compact keypadInitiallyOpen disabled={submitting} onSelect={(person) => { setEmployeeId(person.id); setNfcUid(person.nfcUid); setNfcError(""); setEmployeeScanEnabled(false); setEmployeeScanTimedOut(false); }} /><details className="border-t border-blue-200"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-center rounded-xl text-xs font-bold text-slate-600 hover:bg-white/70">NFC UIDを手入力</summary>{manualNfcInput}</details></div></details></div>}</StartStep>
    </div>
    {activeReservation ? <StartStep compact step={3} label="予約内容の確認" state="active"><p className="text-xs text-slate-600">時間の再入力は不要です。現在時刻を実際の開始として記録します。</p><div className="rounded-xl border border-violet-200 bg-white p-4"><p className="text-xs font-bold text-violet-600">利用予定</p><p className="mt-1 text-xl font-black text-slate-900">{formatDateTime(activeReservation.plannedStart)} ～ {formatDateTime(activeReservation.plannedEnd)}</p></div><p className="text-xs text-slate-500">利用開始後は車両が「利用中」になります。</p></StartStep> : <StartStep compact contentClassName={!immediate && scheduleKind === "timed" ? "lg:grid lg:grid-cols-2 lg:items-start" : undefined} step={3} label={startMode === "scheduled" ? "予約日時の確認" : "利用時間の確認"} state={selectedEmployee ? "active" : "upcoming"}>
      {lunchAvailable ? <button type="button" aria-pressed={lunchActive} onClick={() => { setUntilLunchEnd(true); }} className={cn("flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border text-sm font-black transition", lunchActive ? "border-blue-600 bg-blue-600 text-white shadow-sm" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50")}><Utensils className="size-4" />昼休み 今から〜13:00</button> : null}
      {startMode === "scheduled" ? <>
        <div className="lg:col-span-2"><div role="group" aria-label="予約の種類" className="grid grid-cols-3 rounded-xl bg-slate-200/70 p-1">{([{ value: "timed", label: "時間で予約" }, { value: "allDay", label: "1日利用" }, { value: "multiDay", label: "日をまたいで利用" }] as const).map((kind) => <button type="button" key={kind.value} aria-pressed={scheduleKind === kind.value} onClick={() => { setScheduleKind(kind.value); if (kind.value === "allDay" && !allDayStart(allDayDate, new Date())) setAllDayDate(allDayDates(new Date()).min); if (kind.value === "multiDay") { const start = nextQuarterHour(); setMultiDayStart(start); setMultiDayEnd(new Date(start.getTime() + 24 * 60 * 60_000)); } }} style={{ whiteSpace: "normal" }} className={cn("min-h-12 rounded-lg px-1 text-xs font-black leading-relaxed transition", scheduleKind === kind.value ? "bg-white text-blue-700 shadow-sm" : "text-slate-500")}>{kind.label}</button>)}</div>{scheduleKind !== "timed" ? <p className="mt-2 text-xs leading-relaxed text-slate-500">{scheduleKind === "allDay" ? "6:00〜22:00の利用・予約開始は7日後まで" : "返却まで連続して利用します（最大7日間）。"}</p> : null}</div>
        {scheduleKind === "allDay" ? <AllDayDateSelector value={allDayDate} now={now} onChange={setAllDayDate} /> : null}
        {scheduleKind === "timed" ? <>
          <div className="space-y-2 lg:col-start-1 lg:row-start-2">
          <div><p className="mb-2 text-xs font-bold text-slate-600">開始日</p><div role="group" aria-label="時間で予約の開始日" className="grid grid-cols-3 gap-2">{timedDays.map(({ offset, label, date }) => <button type="button" key={offset} aria-label={`${label} ${jpShortDate.format(date)}`} aria-pressed={tokyoDayStart(scheduledStart).getTime() === date.getTime()} onClick={() => setScheduledDay(offset)} className={cn("min-h-12 rounded-xl border px-1 font-bold transition", tokyoDayStart(scheduledStart).getTime() === date.getTime() ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-blue-50")}><span className="block text-xs">{label}</span><span className="block text-[11px]">{jpShortDate.format(date)}</span></button>)}</div></div>
          <div role="group" aria-label="開始予定を15分単位で変更" className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1.5"><button type="button" aria-label="開始を15分早める" onClick={() => changeScheduledStart(-15)} disabled={scheduledStart.getTime() <= nextQuarterHour().getTime()} className="min-h-12 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 disabled:opacity-35">−15分</button><div aria-live="polite" className="min-w-0 flex-1 text-center"><p className="text-[10px] font-bold text-slate-500">開始予定</p><time dateTime={effectiveStart.toISOString()} className="block text-base font-black leading-snug tabular-nums text-slate-900">{formatDateTime(effectiveStart)}</time></div><button type="button" aria-label="開始を15分遅らせる" onClick={() => changeScheduledStart(15)} className="min-h-12 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700">＋15分</button></div>
          </div>
        </> : null}
        {scheduleKind === "allDay" ? <dl aria-label="1日利用の予定日時" aria-live="polite" className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">{[{ label: "開始予定", date: effectiveStart }, { label: "返却予定", date: plannedEnd }].map(({ label, date }) => <div key={label} className="min-w-0 px-1 py-1"><dt className="text-[10px] font-bold text-slate-500">{label}</dt><dd className="mt-0.5 whitespace-nowrap text-lg font-black leading-snug tabular-nums text-slate-900 sm:text-xl">{selectedAllDayStart ? <time dateTime={date.toISOString()}>{formatDateTime(date)}</time> : "日付を選択"}</dd></div>)}</dl> : null}
        {scheduleKind === "multiDay" ? <div className="grid gap-2 lg:grid-cols-2"><label className="text-xs font-bold text-slate-600">開始予定<input type="datetime-local" step={900} min={toLocalDateTimeInput(nextQuarterHour())} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-2 text-sm font-bold text-slate-900" value={toLocalDateTimeInput(multiDayStart)} onChange={(event) => { const value = new Date(event.target.value); if (!Number.isNaN(value.getTime())) { setMultiDayStart(value); if (multiDayEnd <= value) setMultiDayEnd(new Date(value.getTime() + 24 * 60 * 60_000)); } }} /></label><label className="text-xs font-bold text-slate-600">返却予定<input type="datetime-local" step={900} min={toLocalDateTimeInput(new Date(multiDayStart.getTime() + 15 * 60_000))} max={toLocalDateTimeInput(new Date(multiDayStart.getTime() + 7 * 24 * 60 * 60_000))} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-2 text-sm font-bold text-slate-900" value={toLocalDateTimeInput(multiDayEnd)} onChange={(event) => { const value = new Date(event.target.value); if (!Number.isNaN(value.getTime())) setMultiDayEnd(value); }} /></label><p className="sr-only">開始から返却まで連続した期間です。</p></div> : null}
      </> : null}
      {immediate || scheduleKind === "timed" ? <div className={cn(!immediate && "lg:col-start-2 lg:row-start-2")}><p aria-live="polite" className="mb-2 text-xs font-bold text-slate-600">利用予定時間（{durationLabel}）</p><div className="grid grid-cols-4 gap-2">{[{ label: "1時間", value: 60 }, { label: "2時間", value: 120 }, { label: "3時間", value: 180 }, { label: "5時間", value: 300 }].map((preset) => <button type="button" key={preset.value} aria-pressed={!lunchActive && totalMinutes === preset.value} onClick={() => { setUntilLunchEnd(false); setTotalMinutes(preset.value); }} className={cn("min-h-11 rounded-xl border px-1 text-sm font-black transition", !lunchActive && totalMinutes === preset.value ? "border-blue-600 bg-blue-600 text-white shadow-sm" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50")}>{preset.label}</button>)}</div><div role="group" aria-label="返却予定を15分単位で変更" className={cn("mt-2 flex items-center rounded-xl border border-slate-200 bg-slate-50", immediate ? "gap-2 p-2" : "gap-1 p-1.5")}><button type="button" aria-label="15分短くする" onClick={() => changeDuration(-15)} disabled={durationMinutes <= 15} className="min-h-12 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 disabled:opacity-35">−15分</button><div aria-live="polite" className="min-w-0 flex-1 text-center"><p className="text-[10px] font-bold text-slate-500">返却予定</p><time dateTime={plannedEnd.toISOString()} className={cn("block font-black leading-snug tabular-nums text-slate-900", immediate ? "text-lg" : "text-base")}>{formatDateTime(plannedEnd)}</time></div><button type="button" aria-label="15分長くする" onClick={() => changeDuration(15)} disabled={durationMinutes >= 10_080} className="min-h-12 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 disabled:opacity-35">＋15分</button></div></div> : null}
      {startMode === "now" ? <p className="text-xs text-slate-500">利用開始：{formatDateTime(effectiveStart)}</p> : null}
      {startMode === "scheduled" ? <p className="text-center text-[10px] text-slate-500 lg:col-span-2">開始から{RESERVATION_GRACE_MINUTES}分以内に利用開始されない場合は自動取消</p> : null}

    </StartStep>}
  </form></></DialogShell>;
}
// 予約の日時の変更と取消。利用中の車は返却と延長だけにし、この画面は開かない。
export function EditTripDialog({ onSetPeriod, trip, submitting, onClose, onCancel }: { onSetPeriod: (start: string, end: string) => Promise<boolean>; trip: Trip; submitting: boolean; onClose: () => void; onCancel: () => void }) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const reservationEdit = useReservationTimeEdit(trip);
  return <DialogShell busy={submitting} title="予約を変更" subtitle={`${trip.vehicle.name} ・ ${trip.employee.name}`} onClose={onClose} footer={<ReservationTimeActions edit={reservationEdit} busy={submitting} onSave={onSetPeriod} onCancel={onClose} />}><div className="space-y-5">
    <OperationSummary items={[{ label: "状態", value: "予約" }, { label: "車両・利用者", value: `${trip.vehicle.name}・${trip.employee.name}` }, { label: "開始", value: formatDateTime(trip.plannedStart) }, { label: "現在の終了予定", value: formatDateTime(trip.plannedEnd) }]} />
    <ReservationTimeFields edit={reservationEdit} busy={submitting} />
    <div className="border-t border-slate-100 pt-4"><p className="mb-3 text-center text-[11px] text-slate-500">開始から{RESERVATION_GRACE_MINUTES}分以内に利用開始されない場合は自動取消されます</p>{confirmCancel ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4"><p className="text-sm font-bold text-rose-800">この予約を取り消しますか？</p><div className="mt-3 grid grid-cols-2 gap-2"><Button variant="ghost" disabled={submitting} onClick={() => setConfirmCancel(false)}>戻る</Button><Button variant="danger" disabled={submitting} onClick={onCancel}>予約を取り消す</Button></div></div> : <button type="button" disabled={submitting} className="mx-auto flex min-h-10 items-center rounded-lg px-3 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-40" onClick={() => setConfirmCancel(true)}>この予約を取り消す</button>}</div>
  </div></DialogShell>;
}
const returnColumns = "grid items-start gap-3 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]";
function ReturnFuelFields({ value, onChange }: { value: number | null; onChange: (level: number) => void }) {
  return <div className="min-w-0 space-y-2">
    <FuelLevelPicker value={value} onChange={onChange} />
    {needsReturnFuelReminder(value) ? <FuelReminder key={value} context="return" attention /> : null}
  </div>;
}
function ParkingReturnDialog({ spot, spots, trips: allTrips, vehicles, submitting, onClose, onSubmit }: { spot: ParkingSpot; spots: ParkingSpot[]; trips: Trip[]; vehicles: Vehicle[]; submitting: boolean; onClose: () => void; onSubmit: (trip: Trip, fuelLevel: number | null) => void }) {
  const [method, setMethod] = useState<"manual" | "nfc">(() => readDeviceMode() === "personal" ? "manual" : "nfc");
  const [tripId, setTripId] = useState("");
  const [fuelChoice, setFuelChoice] = useState<{ tripId: string; level: number } | null>(null);
  const [nfcError, setNfcError] = useState("");
  const [fallbackNotice, setFallbackNotice] = useState("");
  const trips = allTrips.filter((trip) => canUseSpot(trip.vehicle, spot));
  const selected = trips.find((trip) => trip.id === tripId);
  const arrivalBlocked = blockingFrontSpots(spot, spots, selected?.vehicleId).length > 0;
  useParkingGuidanceAnnouncement(selected ? arrivalBlocked ? "BLOCKED_IN" : isCustomerSpot(spot) ? "CUSTOMER_SPOT" : "ARRIVAL" : null);
  const fuelLevel = selected ? fuelChoice?.tripId === selected.id ? fuelChoice.level : selected.vehicle.fuelLevel : null;
  const changeFuelLevel = (level: number) => {
    if (!selected) return;
    setFuelChoice({ tripId: selected.id, level });
  };
  const bridgeStatus = useScannerBridge(method === "nfc", async (scan) => {
    try {
      const result = scan.kind === "nfc" ? await resolveNfcUid(scan.value) : await resolveQrCode(scan.value);
      const vehicle = result?.kind === "vehicle" ? vehicles.find((item) => item.id === result.id) : undefined;
      const activeTrip = result?.kind === "returnTrip"
        ? allTrips.find((item) => item.id === result.id)
        : vehicle ? allTrips.find((item) => item.vehicleId === vehicle.id) : undefined;
      const scannedVehicle = vehicle ?? activeTrip?.vehicle;
      const trip = activeTrip ? trips.find((item) => item.id === activeTrip.id) : undefined;
      playNfcSound(trip ? "success" : "error");
      if (!scannedVehicle) { setTripId(""); setNfcError(result?.kind === "returnTrip" ? "最新情報に更新してレシートを読み直してください" : scan.kind === "nfc" ? "登録されていない車両タグです" : "登録されていない車両QRです"); return; }
      if (!activeTrip) { setTripId(""); setNfcError(`${scannedVehicle.name}は現在利用中ではありません`); return; }
      if (!trip) { setTripId(""); setNfcError(`${scannedVehicle.name}は${formatSpotLabel(spot)}へ返却できません`); return; }
      setTripId(trip.id); setNfcError("");
    } catch (error) { playNfcSound("error"); setTripId(""); setNfcError(error instanceof Error ? error.message : "タグ・QRコードを確認できませんでした"); }
  });
  useEffect(() => {
    if (method !== "nfc" || (bridgeStatus !== "offline" && bridgeStatus !== "no-reader")) return;
    setFallbackNotice(bridgeStatus === "offline" ? "NFC連携ソフトに接続できないため、手動選択へ切り替えました。" : "NFCリーダーが接続されていないため、手動選択へ切り替えました。");
    setMethod("manual");
  }, [bridgeStatus, method]);
  useNfcScanTimeout(method === "nfc" && !selected, () => {
    setFallbackNotice("15秒以内に車両タグを読み取れなかったため、手動選択へ切り替えました。");
    setMethod("manual");
  });
  const switchMethod = (next: "manual" | "nfc") => { setMethod(next); setFallbackNotice(""); setNfcError(""); setTripId(""); };
  const footer = <DialogActions wide cancelDisabled={submitting} onCancel={onClose}>
    <Button className="min-h-12 sm:min-w-60" disabled={!selected || submitting} onClick={() => selected && onSubmit(selected, fuelLevel)}>
      {submitting ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
      {submitting ? "返却登録中…" : selected ? `${formatSpotLabel(spot)}へ返却する` : "返却する車両を選択"}
    </Button>
  </DialogActions>;
  return <DialogShell compact busy={submitting} footer={footer} title={`${formatSpotLabel(spot)} へ返却`} subtitle={spot.role === "CUSTOMER" ? "お客様用の区画です。できるだけ通常の区画に返却してください" : spot.role === "HOLDING" ? "実在する駐車区画ではありません。駐車場所を確定できない場合だけ使用してください" : spot.role === "TEMPORARY" ? "通常区画ではありませんが、一時的な返却先として利用できます" : spot.role === "DEDICATED" ? `${spot.dedicatedVehicleName ?? "指定した車両"}だけを返却できます` : ""} onClose={onClose}><div className="space-y-3">
    <OperationProgress labels={["返却先", "車両選択", "内容確定"]} current={selected ? 3 : 2} quiet />
    <div className={selected ? returnColumns : "mx-auto max-w-xl"}>
      <div className="min-w-0 space-y-2">
        {selected ? (
          <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700"><CarFront className="size-6" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold text-slate-500">返却する車両</p>
              <p className="break-words text-base font-black">{selected.vehicle.code}　{selected.vehicle.name} <span className="text-slate-500">・ {formatPlateShort(selected.vehicle.plateNumber)}</span></p>
              <p className="mt-1 text-xs text-slate-600">返却先：<b>{formatSpotLabel(spot)}</b>　利用者：{selected.employee.name}</p>
            </div>
            <button type="button" disabled={submitting} onClick={() => setTripId("")} className="min-h-11 shrink-0 rounded-xl px-3 text-xs font-bold text-slate-600 hover:bg-slate-100">選び直す</button>
          </div>
        ) : trips.length === 0 ? <Empty label="現在利用中の車両はありません" /> : method === "manual" ? (
          <div className="space-y-2">
            {fallbackNotice ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">{fallbackNotice}</p> : null}
            <Label text="返却する車両"><select className={field} value={tripId} onChange={(event) => setTripId(event.target.value)}><option value="">車両を選択してください</option>{trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.vehicle.name}　{trip.vehicle.plateNumber}（{trip.employee.name}）</option>)}</select></Label>
            <button type="button" onClick={() => switchMethod("nfc")} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-700 hover:bg-blue-100"><QrCode className="size-4" />NFC・QR読取を再試行</button>
          </div>
        ) : (
          <div className="space-y-2 rounded-2xl border border-blue-200 bg-blue-50 p-3">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-blue-600"><QrCode className="size-6 animate-pulse" /></span>
              <div>
                <p className="text-sm font-black text-blue-800">車両タグ・車両QR・レシートQRを読み取ってください</p>
                <p className={cn("text-xs", bridgeStatus === "ready" ? "font-bold text-slate-600" : "text-blue-600")}>{scannerBridgeStatusText(bridgeStatus)}</p>
              </div>
            </div>
            {nfcError ? <p role="alert" className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-rose-600">{nfcError}</p> : null}
            <NfcBridgeHelp status={bridgeStatus} />
            {process.env.NODE_ENV === "development" ? <div className="grid max-h-36 gap-2 overflow-y-auto overscroll-contain sm:grid-cols-2">{trips.map((trip) => <button type="button" key={trip.id} onClick={() => { setTripId(trip.id); setNfcError(""); }} className="min-h-11 rounded-xl border border-blue-100 bg-white p-2 text-left text-xs transition hover:border-blue-300"><b className="block">{trip.vehicle.name}</b><span className="text-slate-500">{trip.employee.name}</span></button>)}</div> : null}
            <button type="button" onClick={() => switchMethod("manual")} className="min-h-11 w-full rounded-xl bg-white text-xs font-bold text-slate-700 hover:bg-slate-50">読取を使わず手動で選択</button>
          </div>
        )}
        <ParkingSpotNotice spot={spot} spots={spots} vehicle={selected?.vehicle ?? null} onChooseOther={onClose} />
        <FrontSpotNotice spot={spot} spots={spots} vehicleId={selected?.vehicleId} direction="in" />
      </div>
      {selected ? <ReturnFuelFields value={fuelLevel} onChange={changeFuelLevel} /> : null}
    </div>
  </div></DialogShell>;
}
// 返却の確認画面。配置図で区画を選んできた場合は結果だけを示し、「変更」で配置図の区画選びへ戻る。
function EndDialog({ trip, spots, initialSpotId = "", onChangeSpot, submitting, onClose, onSubmit }: { trip: Trip; spots: ParkingSpot[]; initialSpotId?: string; onChangeSpot?: () => void; submitting: boolean; onClose: () => void; onSubmit: (spotId: string, fuelLevel: number | null) => void }) {
  const free = spots.filter((spot) => !spot.vehicle && canUseSpot(trip.vehicle, spot)); const [spotId, setSpotId] = useState(initialSpotId); const [fuelLevel, setFuelLevel] = useState(trip.vehicle.fuelLevel);
  const changeFuelLevel = (level: number) => {
    setFuelLevel(level);
  };
  const selected = free.find((spot) => spot.id === spotId);
  const arrivalBlocked = !!selected && blockingFrontSpots(selected, spots, trip.vehicleId).length > 0;
  useParkingGuidanceAnnouncement(selected ? arrivalBlocked ? "BLOCKED_IN" : isCustomerSpot(selected) ? "CUSTOMER_SPOT" : "ARRIVAL" : null);
  const [choosing, setChoosing] = useState(!selected);
  const holdingCodes = free.filter((spot) => spot.role === "HOLDING").map((spot) => spot.code);
  const changeSpot = () => { if (onChangeSpot) onChangeSpot(); else setChoosing(true); };
  const footer = <DialogActions wide cancelDisabled={submitting} onCancel={onClose}>
    <Button className="min-h-12 sm:min-w-60" disabled={!selected || submitting} onClick={() => selected && onSubmit(selected.id, fuelLevel)}>
      {submitting ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
      {submitting ? "返却登録中…" : selected ? `${formatSpotLabel(selected)}へ返却する` : "返却先を選択"}
    </Button>
  </DialogActions>;
  return <DialogShell compact busy={submitting} footer={footer} title={`${trip.vehicle.name}を返却`} subtitle={choosing ? `返却した区画を選び、ガソリン残量を確認してください${holdingCodes.length ? `（${holdingCodes.join("・")}は実在しない仮置き）` : ""}` : ""} onClose={onClose}><div className={returnColumns}>
    <div className="min-w-0 space-y-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100"><CarFront className="size-6" style={vehicleIconStyle(trip.vehicle.color)} /></span><div className="min-w-0 flex-1"><p className="truncate font-black">{trip.vehicle.name}</p><p className="truncate text-xs font-bold text-slate-500">{trip.vehicle.code} ・ {trip.employee.name}</p></div></div>
        <div className={cn("mt-3 flex items-center gap-2 rounded-xl border px-3 py-2", selected ? "border-slate-200 bg-slate-50 text-slate-800" : "border-amber-200 bg-amber-50 text-amber-800")}><MapPin className="size-4 shrink-0" /><p className="mr-auto text-sm font-black"><span className="mr-2 text-xs font-bold opacity-70">返却先</span>{selected ? formatSpotLabel(selected) : "未選択"}</p>{selected && !choosing ? <Button variant="ghost" className="min-h-11 shrink-0 px-3 text-xs" onClick={changeSpot}>変更</Button> : null}</div>
      </div>
      {selected ? <ParkingSpotNotice spot={selected} spots={spots} vehicle={trip.vehicle} onChooseOther={choosing ? undefined : changeSpot} /> : null}
      <FrontSpotNotice spot={selected} spots={spots} vehicleId={trip.vehicleId} direction="in" />
      {choosing ? <div role="group" aria-label="空いている返却先" className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto overscroll-contain p-1 lg:grid-cols-4">{free.map((spot) => <button type="button" key={spot.id} aria-pressed={spotId === spot.id} onClick={() => setSpotId(spot.id)} className={cn("min-h-12 rounded-xl border px-1 text-sm font-black", spotId === spot.id ? "border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-200" : spot.role === "HOLDING" ? "border-dotted border-zinc-400 bg-zinc-100 text-zinc-700" : "border-slate-200")}>{formatSpotLabel(spot)}</button>)}</div> : null}
    </div>
    <ReturnFuelFields value={fuelLevel} onChange={changeFuelLevel} />
  </div></DialogShell>;
}

// 車検から戻った車の終了登録。利用中の返却（EndDialog）と同じ形で、駐車区画とガソリン残量だけを確かめる。
export function MaintenanceReturnDialog({ vehicle, spot, spots, mutate, currentEmployeeId, onChangeSpot, onClose }: { vehicle: Vehicle; spot: ParkingSpot; spots: ParkingSpot[]; mutate: Mutate; currentEmployeeId: string | null; onChangeSpot: () => void; onClose: () => void }) {
  const [fuelLevel, setFuelLevel] = useState(vehicle.fuelLevel);
  const [submitting, setSubmitting] = useState(false);
  // 開いている間にほかの車が停まったら、返却先を選び直してもらう。
  const selected = !spot.vehicle && canUseSpot(vehicle, spot) ? spot : null;
  const arrivalBlocked = !!selected && blockingFrontSpots(selected, spots, vehicle.id).length > 0;
  useParkingGuidanceAnnouncement(selected ? arrivalBlocked ? "BLOCKED_IN" : isCustomerSpot(selected) ? "CUSTOMER_SPOT" : "ARRIVAL" : null);
  const submit = async () => {
    if (!selected || submitting) return;
    setSubmitting(true);
    try {
      if (await mutate({ action: "endMaintenance", vehicleId: vehicle.id, version: vehicle.version, spotId: selected.id, fuelLevel, ...(currentEmployeeId ? { actorEmployeeId: currentEmployeeId } : {}) }, `${vehicle.name}の車検を終了し、${formatSpotLabel(selected)}へ戻しました`)) onClose();
    } finally { setSubmitting(false); }
  };
  const footer = <DialogActions wide cancelDisabled={submitting} onCancel={onClose}>
    <Button className="min-h-12 sm:min-w-60" disabled={!selected || submitting} onClick={() => void submit()}>
      {submitting ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
      {submitting ? "終了登録中…" : selected ? `${formatSpotLabel(selected)}に停めて終了` : "駐車区画を選択"}
    </Button>
  </DialogActions>;
  return <DialogShell compact busy={submitting} footer={footer} title={`${vehicle.name}の車検を終了`} subtitle="" onClose={onClose}><div className={returnColumns}>
    <div className="min-w-0 space-y-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100"><CarFront className="size-6" style={vehicleIconStyle(vehicle.color)} /></span><div className="min-w-0 flex-1"><p className="truncate font-black">{vehicle.name}</p><p className="truncate text-xs font-bold text-slate-500">{vehicle.code} ・ {MAINTENANCE_KIND_LABELS.OFF_SITE}</p></div></div>
        <div className={cn("mt-3 flex items-center gap-2 rounded-xl border px-3 py-2", selected ? "border-slate-200 bg-slate-50 text-slate-800" : "border-amber-200 bg-amber-50 text-amber-800")}><MapPin className="size-4 shrink-0" /><p className="mr-auto text-sm font-black"><span className="mr-2 text-xs font-bold opacity-70">駐車区画</span>{selected ? formatSpotLabel(selected) : "未選択"}</p><Button variant="ghost" className="min-h-11 shrink-0 px-3 text-xs" disabled={submitting} onClick={onChangeSpot}>変更</Button></div>
      </div>
      {selected ? <ParkingSpotNotice spot={selected} spots={spots} vehicle={vehicle} onChooseOther={onChangeSpot} /> : null}
      <FrontSpotNotice spot={selected} spots={spots} vehicleId={vehicle.id} direction="in" />
    </div>
    <ReturnFuelFields value={fuelLevel} onChange={setFuelLevel} />
  </div></DialogShell>;
}

// 区画内は「車両番号の札（横に軽自動車は黄色の「軽」、普通車は白い「普」の札）」「車両名」「ナンバー」の順に並べる。
// 車両番号と普・軽の札は2列に固定し、どの車でも同じ位置に来るようにする。
// 車両番号は濃い札にして地図上で探しやすくし、車両名を最も大きく表示する。横向きの区画で収まらない車両名は折り返す。
// ナンバーは数字の幅をそろえ、似た番号を見比べやすくする。
// 横向きの区画は高さが低いので、車の絵を左、文字を右に並べた2列にする。6文字の車両名が1行に収まるよう区画の幅いっぱいを使う。
// 縦向きの区画は幅が狭いので、長い車両名は文字を小さくして1行に収め、下の装備タグやガソリン残量と重ならないようにする。
// 半角の文字は全角の約半分の幅として数える。
const verticalNameSize = (name: string) => {
  const width = [...name].reduce((sum, char) => sum + (/[ -~｡-ﾟ]/.test(char) ? 0.6 : 1), 0);
  if (width <= 4.3) return "text-[9px] @2xl:text-[11px] @4xl:text-[13px] @min-[87.5rem]:text-[18px]";
  if (width <= 5.5) return "text-[8px] @2xl:text-[10px] @4xl:text-[10px] @min-[87.5rem]:text-[15px]";
  if (width <= 6.3) return "text-[7px] @2xl:text-[8px] @4xl:text-[9px] @min-[87.5rem]:text-[14px]";
  if (width <= 7) return "text-[6px] @2xl:text-[7px] @4xl:text-[8px] @min-[87.5rem]:text-[12px]";
  return "text-[6px] @2xl:text-[6px] @4xl:text-[7px] @min-[87.5rem]:text-[10px]";
};
// 縦向きの車両名は行の高さを一定にし、文字を小さくした名前も同じ行の中で上下中央に置く（下のナンバーの位置がずれない）。
const verticalNameLine = "leading-[10px] @2xl:leading-[12px] @4xl:leading-[13px] @min-[87.5rem]:leading-[20px]";
const tileTagClass = "inline-block rounded px-1 text-[8px] font-black leading-tight @2xl:text-[10px] @min-[87.5rem]:text-[13px]";
export const vehicleTileContent = (vehicle: Vehicle, horizontal: boolean, offSite = false) => {
  const code = <span className="grid w-fit grid-cols-[auto_auto] items-center gap-0.5"><span className={cn(tileTagClass, horizontal && "@4xl:leading-[1.1] @min-[87.5rem]:leading-[1.15]", "bg-slate-800 tracking-[0.06em] text-white")}>{vehicle.code}</span>{vehicle.isKei ? <span aria-label="軽自動車" title="軽自動車" className={cn(tileTagClass, horizontal && "@4xl:leading-[1.1] @min-[87.5rem]:leading-[1.15]", "bg-yellow-300 text-yellow-950")}>軽</span> : <span aria-label="普通車" title="普通車" className={cn(tileTagClass, horizontal && "@4xl:leading-[1.1] @min-[87.5rem]:leading-[1.15]", "bg-white text-slate-700 ring-1 ring-inset ring-slate-300")}>普</span>}</span>;
  // 文字の大きさの後に行の高さを指定する（cnは後から来た文字の大きさで行の高さを消すため）。
  const name = <b className={cn("block max-w-full font-black text-slate-950", horizontal ? "mt-px break-words text-[9px] @2xl:text-[11px] @4xl:text-[12px] @min-[87.5rem]:text-[15px] leading-[1.1]" : cn("truncate px-0.5", verticalNameSize(vehicle.name), verticalNameLine))} title={horizontal ? undefined : vehicle.name}>{vehicle.name}</b>;
  const plate = <small className={cn("block whitespace-nowrap font-bold tabular-nums text-slate-700", horizontal ? "text-[8px] @2xl:text-[10px] @4xl:text-[11px] @min-[87.5rem]:text-[14px]" : "text-[8px] @2xl:text-[10px] @4xl:text-[12px] @min-[87.5rem]:text-[15px]", "leading-none")}>{formatPlateShort(vehicle.plateNumber)}</small>;
  const maintenance = vehicle.status === "MAINTENANCE" ? <small className="mt-0.5 flex items-center gap-0.5 whitespace-nowrap rounded bg-amber-200 px-1 text-[7px] font-black leading-[1.4] text-amber-950 @4xl:text-[9px] @min-[87.5rem]:text-[12px]"><Wrench aria-hidden className="size-2 shrink-0 @4xl:size-2.5 @min-[87.5rem]:size-3.5" />{offSite ? "車検で不在" : "整備中"}</small> : null;
  const extra = maintenance ?? <VehicleEquipmentBadges vehicle={vehicle} compact className="mt-0" />;
  // 上下に余白を取り、左上の区画番号と右下のガソリン残量の間に収める。
  // 横向きの区画は高さが足りないので、装備タグは上の帯（区画番号の右）に1行4列で置く。
  // 位置変更モードでは右上に移動用のつまみが出るので、重ならないよう装備タグを隠す。
  if (horizontal) return <span className="absolute inset-0 flex items-center gap-1 px-0.5 pb-1.5 pt-2 text-left @4xl:pb-[9px] @4xl:pt-[15px] @min-[87.5rem]:gap-1.5 @min-[87.5rem]:pb-3 @min-[87.5rem]:pt-5"><span className="flex shrink-0 flex-col items-center"><VehicleMapIcon vehicle={vehicle} className="size-4 @min-[87.5rem]:size-6" />{maintenance}</span><span className="min-w-0 leading-none">{code}{name}{plate}</span>{maintenance ? null : <VehicleEquipmentBadges vehicle={vehicle} compact row className="absolute right-0.5 top-0.5 mt-0 [[data-move-mode]_&]:invisible" />}</span>;
  // 縦向きの区画は、上から車の絵、車両番号・車両名・ナンバー、装備タグの3段を、区画番号とガソリン残量の間に等しい間隔で置く。
  // 装備タグ（整備中の表示）の段は2行ぶんの高さを常に取るので、装備の有無や車両名の長さに関係なく隣の区画と同じ高さに並ぶ。
  // 画面が広く区画が高いときは、空いた分が車の絵の上、各段の間、装備タグの下に均等に入る。
  return <span className="absolute inset-0 flex min-w-0 flex-col items-center justify-evenly pb-1.5 pt-2 @4xl:pb-3 @4xl:pt-4 @min-[87.5rem]:pb-4 @min-[87.5rem]:pt-5"><VehicleMapIcon vehicle={vehicle} className="size-3.5 @2xl:size-4 @min-[87.5rem]:size-6" /><span className="flex w-full min-w-0 flex-col items-center">{code}{name}{plate}</span><span className="block h-[15px] @2xl:h-[17px] @min-[87.5rem]:h-[27px]">{extra}</span></span>;
};

// 軽自動車は枠の大きさを変えずに車を8割に縮める。「軽」の札は車両番号の横に付ける。
// バックモニターやスタッドレスタイヤは車の絵に印を重ねず、区画内の装備タグで示す。
export function VehicleMapIcon({ vehicle, className }: { vehicle: Pick<Vehicle, "color" | "isKei">; className: string }) {
  // 区画の背景やガソリンの液面の色に車の色が左右されないよう、アイコンの後ろに白い丸い台を敷く。
  return <span className="grid shrink-0 place-items-center rounded-full bg-white p-0.5 ring-1 ring-slate-300"><CarFront className={cn(className, vehicle.isKei && "scale-80")} style={vehicleIconStyle(vehicle.color)} /></span>;
}
const fuelFillHeight = (level: number) => `${Math.max(6, fuelLevelEighths(level) * 12.5)}%`;
// 残量が変わった車両だけ、少しの間タイルの液面を波打たせる。初回表示では揺らさない。
function useFuelChangeWave(request: FuelWaveRequest | null) {
  const [wavingVehicleIds, setWavingVehicleIds] = useState<string[]>([]);
  useEffect(() => {
    if (request) setWavingVehicleIds([request.vehicleId]);
  }, [request]);
  useEffect(() => {
    if (!wavingVehicleIds.length) return;
    const timer = setTimeout(() => setWavingVehicleIds([]), 1900);
    return () => clearTimeout(timer);
  }, [wavingVehicleIds]);
  return wavingVehicleIds;
}
// 満タン以外の液面は、上端を小さくゆっくり波打たせ続ける。給油を記録した直後は大きめの波を優先する。
export function fuelFillClass(level: number, waving: boolean) {
  return cn("pointer-events-none absolute inset-x-0 bottom-0 rounded-b-[2px] border-t transition-[height] duration-700 ease-out motion-reduce:transition-none", { empty: "border-red-500/80 bg-red-300/70", low: "border-amber-500/80 bg-amber-200/80", normal: "border-cyan-400/80 bg-cyan-200/80" }[fuelTone(level)], waving ? "fuel-wave border-transparent" : fuelLevelEighths(level) < 8 && "fuel-ripple border-transparent");
}
// 区画ごとに波の位置をずらし、全部の区画が同時にそろって動かないようにする（車両IDから0〜3秒の遅れを決める）。
export function fuelRippleDelay(vehicleId: string) {
  let hash = 0;
  for (const char of vehicleId) hash = (hash * 31 + char.charCodeAt(0)) % 3000;
  return `-${hash}ms`;
}
function FuelFill({ level, waving, vehicleId }: { level: number; waving: boolean; vehicleId: string }) {
  return <span aria-hidden className={fuelFillClass(level, waving)} style={{ height: fuelFillHeight(level), "--fuel-ripple-delay": fuelRippleDelay(vehicleId) } as CSSProperties} />;
}
function FuelLevelDialog({ vehicle, submitting, onClose, onSubmit }: { vehicle: Vehicle; submitting: boolean; onClose: () => void; onSubmit: (fuelLevel: number) => void }) {
  const [fuelLevel, setFuelLevel] = useState(vehicle.fuelLevel);
  const changed = fuelLevel !== null && fuelLevel !== vehicle.fuelLevel;
  return <DialogShell busy={submitting} title="ガソリン残量を変更" subtitle={`${vehicle.name}（現在のガソリン残量：${vehicle.fuelLevel === null ? "未登録" : formatFuelLevel(vehicle.fuelLevel)}）のガソリン残量を選び直してください`} onClose={onClose} footer={<DialogActions cancelDisabled={submitting} onCancel={onClose}><Button className="min-h-12 whitespace-nowrap px-2.5 text-sm sm:px-4" disabled={!changed || submitting} onClick={() => fuelLevel !== null && onSubmit(fuelLevel)}>{submitting ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}{submitting ? "保存中…" : "残量を保存"}</Button></DialogActions>}><div className="space-y-4"><FuelLevelPicker value={fuelLevel} onChange={setFuelLevel} emptyHint="まだガソリン残量が登録されていません" /></div></DialogShell>;
}

// ヘッダーの「NFC読み取り」。社員証なら利用者を認証し、車両タグなら利用開始・返却の画面を開く。
function NfcDialog({ employees, vehicles, onEmployee, onVehicle, onClose }: { employees: Employee[]; vehicles: Vehicle[]; onEmployee: (e: Employee) => void; onVehicle: (v: Vehicle) => void; onClose: () => void }) {
  const development = process.env.NODE_ENV === "development";
  const [error, setError] = useState("");
  // 登録されていないカード・タグのUID。設定の「NFCを確認」や登録で使えるよう画面に出す。
  const [unknownUid, setUnknownUid] = useState("");
  const [scanEnabled, setScanEnabled] = useState(true);
  const [scanTimedOut, setScanTimedOut] = useState(false);
  const bridgeStatus = useScannerBridge(scanEnabled, async (scan) => {
    setError(""); setUnknownUid("");
    try {
      const result = scan.kind === "nfc" ? await resolveNfcUid(scan.value) : await resolveQrCode(scan.value);
      const person = result?.kind === "employee" ? employees.find((item) => item.id === result.id) : undefined;
      if (person) { playNfcSound("success"); setScanEnabled(false); setScanTimedOut(false); onEmployee(person); return; }
      const vehicle = result?.kind === "vehicle" ? vehicles.find((item) => item.id === result.id) : undefined;
      if (vehicle) { playNfcSound(vehicle.status === "MAINTENANCE" ? "error" : "success"); setScanEnabled(false); setScanTimedOut(false); onVehicle(vehicle); return; }
      playNfcSound("error");
      if (scan.kind === "nfc") setUnknownUid(scan.value); else setError("登録されていないFleetFlow用QRコードです");
    } catch (error) { playNfcSound("error"); setError(error instanceof Error ? error.message : "NFC・QRコードを確認できませんでした"); }
  });
  useNfcScanTimeout(scanEnabled, () => {
    setScanEnabled(false);
    setScanTimedOut(true);
  });
  const retry = () => { setScanEnabled(true); setScanTimedOut(false); setError(""); setUnknownUid(""); };
  const bridgeDown = bridgeStatus === "offline" || bridgeStatus === "no-reader";
  return <DialogShell title="NFC・QR読み取り" subtitle="社員証・車両タグをかざすか、QRコードを読み取ってください" onClose={onClose}><div className="text-center">
    <div className={cn("mx-auto mb-4 grid size-20 place-items-center rounded-full", scanTimedOut || bridgeDown ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-600")}><Nfc className={cn("size-10", scanEnabled && !bridgeDown && "animate-pulse")} /></div>
    <p className={cn("text-sm font-bold", !scanTimedOut && bridgeDown && "text-amber-800")}>{scanTimedOut ? "読み取れませんでした" : bridgeDown ? "NFCリーダーにつながっていません" : "社員証・車両タグ、またはQRコードを読み取ってください"}</p>
    <p role="status" aria-live="polite" className={cn("mb-4 mt-1 text-[11px]", scanTimedOut ? "font-bold text-amber-700" : bridgeStatus === "ready" ? "font-bold text-emerald-700" : "text-slate-500")}>{scanTimedOut ? "15秒以内に読み取れませんでした。再試行するか、画面を閉じて手動で操作してください。" : scannerBridgeStatusText(bridgeStatus)}</p>
    <div className="mb-4 grid grid-cols-2 gap-2 text-left">
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"><UserRound className="size-5 shrink-0 text-emerald-600" /><span className="min-w-0"><b className="block text-xs">社員証・社員QR</b><span className="block text-[11px] text-slate-500">利用者として認証</span></span></div>
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"><CarFront className="size-5 shrink-0 text-blue-600" /><span className="min-w-0"><b className="block text-xs">車両タグ・車両QR</b><span className="block text-[11px] text-slate-500">利用開始・返却を開く</span></span></div>
    </div>
    {unknownUid ? <div role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left"><p className="text-xs font-black text-amber-800">登録されていないカード・タグです</p><p className="mt-1 text-[11px] font-bold text-amber-800">UID <span className="select-all font-mono">{unknownUid}</span></p><p className="mt-1 text-[11px] text-amber-700">別のカード・タグはそのままかざせます。登録は設定の社員登録・車両登録で行います。</p></div> : null}
    {error ? <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{error}</p> : null}
    {scanTimedOut ? <button type="button" onClick={retry} className="mb-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white hover:bg-amber-700"><QrCode className="size-4" />読取を再試行</button> : <NfcBridgeHelp status={bridgeStatus} className="mb-4" />}
    {development ? <div className="grid grid-cols-2 gap-3 text-left"><div><p className="mb-2 text-xs font-bold text-slate-400">社員（開発用）</p>{employees.slice(0, 3).map((p) => <button key={p.id} onClick={() => onEmployee(p)} className="mb-2 w-full rounded-xl border border-slate-200 p-3 text-xs font-bold hover:bg-slate-50">{p.name}<small className="block font-normal text-slate-400">{p.code}</small></button>)}</div><div><p className="mb-2 text-xs font-bold text-slate-400">車両（開発用）</p>{vehicles.slice(0, 3).map((v) => <button key={v.id} onClick={() => onVehicle(v)} className="mb-2 w-full rounded-xl border border-slate-200 p-3 text-xs font-bold hover:bg-slate-50">{v.name}<small className="block font-normal text-slate-400">{v.code}</small></button>)}</div></div> : null}
  </div></DialogShell>;
}
// ヘッダーの利用者チップから開く。各自のPCでは一覧から選び、共用端末では社員証をかざしても選べる。
function UserPickerDialog({ kiosk, employees, currentId, nfcEnabled, readerMissing: readerMissingAtOpen, onSelect, onClose }: { kiosk: boolean; employees: Employee[]; currentId: string | null; nfcEnabled: boolean; readerMissing: boolean; onSelect: (e: Employee) => void; onClose: () => void }) {
  const [manualSearch, setManualSearch] = useState(false);
  const [nfcMessage, setNfcMessage] = useState("");
  const bridgeStatus = useScannerBridge(nfcEnabled, async (scan) => {
    setNfcMessage("");
    try {
      const result = scan.kind === "nfc" ? await resolveNfcUid(scan.value) : await resolveQrCode(scan.value);
      const person = result?.kind === "employee" ? employees.find((item) => item.id === result.id) : undefined;
      if (person) { playNfcSound("success"); onSelect(person); return; }
      playNfcSound("error");
      setNfcMessage(result?.kind === "vehicle" ? "車両用のタグ・QRです。利用者を選ぶときは社員証または社員QRを読み取ってください" : scan.kind === "nfc" ? `登録されていない社員証です（UID ${scan.value}）` : "登録されていない社員QRです");
    } catch { playNfcSound("error"); setNfcMessage("NFC・QRコードを確認できませんでした。一覧から選んでください"); }
  });
  const readerMissing = useReaderMissing(bridgeStatus, readerMissingAtOpen);
  return <DialogShell title="利用者を選ぶ" subtitle={nfcEnabled && !readerMissing ? "社員証・社員QR、または社員番号から利用者を選べます" : "社員番号・氏名で検索し、自分の名前を選んでください"} onClose={onClose}>
    {nfcEnabled && !readerMissing ? <div className="mb-3 flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-blue-800"><QrCode className={cn("size-6 shrink-0", bridgeStatus === "ready" && "animate-pulse")} /><div className="min-w-0"><p className="text-sm font-black">社員証・社員QRを読むと、そのまま選べます</p><p role="status" aria-live="polite" className="text-[11px]">{scannerBridgeStatusText(bridgeStatus)}</p></div></div> : null}
    {nfcMessage ? <p role="alert" className="mb-3 rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-800">{nfcMessage}</p> : null}
    {kiosk && !manualSearch && !readerMissing ? <Button variant="ghost" className="min-h-12 w-full border border-slate-200" onClick={() => setManualSearch(true)}>社員番号で探す（手動選択）</Button> : <EmployeePicker employees={employees} currentId={currentId} keypadInitiallyOpen={kiosk} onSelect={onSelect} />}
    {kiosk && readerMissing ? <ReaderMissingNote status={bridgeStatus} className="mt-3" /> : null}
  </DialogShell>;
}
function Label({ text, children }: { text: string; children: ReactNode }) { return <label className="block"><span className="mb-1.5 block text-xs font-bold text-slate-600">{text}</span>{children}</label>; }
