"use client";

import { useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Search } from "lucide-react";
import { formatHistoryDateTime, formatTripDuration, tripMinutes, vehicleHistoryPeriod, type VehicleHistoryData, type VehicleHistoryVehicle } from "@/lib/vehicle-history";
import { formatFuelLevel } from "@/lib/fuel-level";
import { Button, Card, cn } from "./ui";

// Columns: start, return, duration, fuel, user. When every vehicle is shown, a vehicle column comes first.
const historyColumns = "lg:grid-cols-[150px_150px_100px_100px_minmax(200px,1fr)]";
const allVehicleColumns = "lg:grid-cols-[minmax(170px,1fr)_140px_140px_90px_80px_minmax(200px,1.5fr)]";
const field = "min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm";
const emptyFilters = { vehicleId: "", q: "", from: "", to: "" };

export function VehicleUseHistory({ refreshKey = 0 }: { refreshKey?: number }) {
  const [period, setPeriod] = useState<"1" | "3" | "custom">("1");
  const [filters, setFilters] = useState(emptyFilters);
  const [applied, setApplied] = useState(emptyFilters);
  const [data, setData] = useState<VehicleHistoryData | null>(null);
  const [vehicles, setVehicles] = useState<VehicleHistoryVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestRef = useRef<AbortController | null>(null);
  const appliedRef = useRef(applied);
  appliedRef.current = applied;
  const periodRef = useRef(period);
  periodRef.current = period;
  async function load(next: typeof emptyFilters, page = 1) {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true); setError("");
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const params = new URLSearchParams({ ...next, page: String(page) });
      const response = await fetch(`/api/trips/history?${params}`, { cache: "no-store", signal: controller.signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "利用履歴を取得できませんでした");
      if (requestRef.current !== controller) return;
      setVehicles(result.vehicles);
      setData(result); setApplied(next);
    } catch (failure) {
      if (requestRef.current !== controller) return;
      setData(null);
      setError(controller.signal.aborted ? "応答を確認できませんでした。もう一度お試しください。" : (failure as Error).message);
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) setLoading(false);
    }
  }
  // 「過去1か月」などは、読み込むたびに今の時刻から数え直す。
  const withPeriod = (next: typeof emptyFilters, value = period) => value === "custom" ? next : { ...next, ...vehicleHistoryPeriod(value === "1" ? 1 : 3) };
  // 開いたときは全車両の最近の利用を出す。更新したときは、最後に検索した条件のまま読み直す。
  useEffect(() => {
    void load(withPeriod(appliedRef.current, periodRef.current));
    return () => { requestRef.current?.abort(); requestRef.current = null; };
  }, [refreshKey]);
  const chooseVehicle = (vehicleId: string) => {
    const next = { ...filters, vehicleId };
    setFilters(next); void load(withPeriod(next));
  };
  const choosePeriod = (value: "1" | "3" | "custom") => {
    setPeriod(value);
    if (value === "custom") { setFilters((current) => ({ ...current, from: applied.from, to: applied.to })); return; }
    void load(withPeriod(filters, value));
  };
  const downloadCsv = () => {
    const anchor = document.createElement("a");
    anchor.href = `/api/trips/history?${new URLSearchParams({ ...applied, format: "csv" })}`;
    anchor.click();
  };
  const selected = applied.vehicleId ? vehicles.find((vehicle) => vehicle.id === applied.vehicleId) ?? null : null;
  const columns = selected ? historyColumns : allVehicleColumns;
  return <Card className="overflow-hidden">
    <div className="border-b border-slate-100 p-4"><h3 className="text-lg font-black">{selected ? `${selected.name}の利用履歴` : "最近の利用（全車両）"}</h3><p className="mt-1 text-sm text-slate-500">{selected ? `${selected.vehicleNumber.code} ・ ${selected.plateNumber}` : "新しい順に表示しています。車両名を押すと、その車両だけに絞り込みます。"}</p></div>
    <form data-kiosk-filter-form onSubmit={(event) => { event.preventDefault(); void load(withPeriod(filters)); }} className="space-y-3 border-b border-slate-100 p-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-full sm:w-80"><span className="block text-xs font-bold text-slate-600">車両</span><select value={filters.vehicleId} onChange={(event) => chooseVehicle(event.target.value)} className={`${field} mt-1`}><option value="">全車両</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.vehicleNumber.code} {vehicle.name}（{vehicle.plateNumber}）{vehicle.active ? "" : "・利用停止"}</option>)}</select></label>
        <div><span className="text-xs font-bold text-slate-600">期間</span><div role="group" aria-label="確認する期間" className="mt-1 flex w-fit gap-1 rounded-xl border border-slate-200 bg-white p-1">{([{ value: "1", label: "過去1か月" }, { value: "3", label: "過去3か月" }, { value: "custom", label: "期間指定" }] as const).map((item) => <button key={item.value} type="button" aria-pressed={period === item.value} onClick={() => choosePeriod(item.value)} className={cn("min-h-9 rounded-lg px-4 text-sm font-bold", period === item.value ? "bg-blue-600 text-white" : "text-slate-500 hover:bg-slate-50")}>{item.label}</button>)}</div></div>
        <label className="w-full sm:w-64"><span className="block text-xs font-bold text-slate-600">利用者名（任意）</span><input value={filters.q} onChange={(event) => { const value = event.target.value; setFilters((current) => ({ ...current, q: value })); }} placeholder="利用者名で絞り込み" className={`${field} mt-1`} /></label>
        <div className="flex gap-2"><Button type="submit" disabled={loading}>{loading ? <RefreshCw className="size-4 animate-spin" /> : <Search className="size-4" />}{loading ? "読込中" : "検索"}</Button><Button type="button" variant="secondary" onClick={downloadCsv} disabled={loading || !data?.pagination.total}><Download className="size-4" />CSV</Button></div>
      </div>
      {period === "custom" ? <div className="flex flex-wrap items-end gap-2">
        <label className="w-full sm:w-60"><span className="block text-xs font-bold text-slate-600">開始日時（日本時間）</span><input type="datetime-local" required value={filters.from} onInput={(event) => { const value = event.currentTarget.value; setFilters((current) => ({ ...current, from: value })); }} className={`${field} mt-1`} /></label>
        <span className="hidden pb-3 text-sm text-slate-400 sm:block">〜</span>
        <label className="w-full sm:w-60"><span className="block text-xs font-bold text-slate-600">終了日時（日本時間）</span><input type="datetime-local" required value={filters.to} onInput={(event) => { const value = event.currentTarget.value; setFilters((current) => ({ ...current, to: value })); }} className={`${field} mt-1`} /></label>
      </div> : null}
    </form>
    {error ? <div role="alert" className="m-4 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-700">{error}<Button variant="ghost" className="ml-3" disabled={loading} onClick={() => void load(withPeriod(filters))}>再試行</Button></div> : null}
    <div aria-live="polite" aria-busy={loading}>
      {loading && !data ? <p className="p-6 text-sm text-slate-500">利用履歴を読み込み中…</p> : null}
      {data ? <p className="border-b border-slate-100 px-4 py-3 text-xs font-bold text-slate-500">検索結果：{data.pagination.total}件{loading ? "（更新中）" : ""}<span className="mt-1 block font-normal">対象期間：{applied.from.replace("T", " ")} ～ {applied.to.replace("T", " ")}（日本時間）・この期間と実際の利用時間が重なる記録を表示しています</span></p> : null}
      <div className={cn("hidden gap-4 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-500 lg:grid", columns)}>{selected ? null : <span>車両</span>}<span>利用開始</span><span>返却</span><span>利用時間</span><span>ガソリン</span><span>利用者</span></div>
      <div className="divide-y divide-slate-100">{data?.records.map((trip) => {
        const start = formatHistoryDateTime(trip.actualStart);
        const end = trip.status === "COMPLETED" && trip.actualEnd ? formatHistoryDateTime(trip.actualEnd) : null;
        const vehicleNameAtStart = trip.vehicleNameAtStart && trip.vehicleNameAtStart !== trip.vehicle.name ? trip.vehicleNameAtStart : null;
        return <article key={trip.id} className={cn("grid gap-x-4 gap-y-2 px-4 py-3 transition hover:bg-slate-50 sm:grid-cols-2 lg:items-center", columns)}>
          {selected ? null : <div className="min-w-0"><button type="button" title={`${trip.vehicle.name}だけに絞り込む`} onClick={() => chooseVehicle(trip.vehicle.id)} className="block max-w-full truncate text-left text-sm font-bold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-500">{trip.vehicle.name}</button><p className="truncate text-xs text-slate-500">{trip.vehicle.vehicleNumber.code} ・ {trip.vehicle.plateNumber}</p></div>}
          <div><p className="text-xs font-bold text-slate-500 lg:hidden">利用開始</p><time dateTime={trip.actualStart} className="text-sm tabular-nums">{start}</time></div>
          <div><p className="text-xs font-bold text-slate-500 lg:hidden">返却</p>{end && trip.actualEnd ? <time dateTime={trip.actualEnd} className="text-sm tabular-nums">{end.slice(0, 10) === start.slice(0, 10) ? end.slice(11) : end}</time> : <><span className="inline-block rounded-full bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700">利用中</span><p className="mt-0.5 text-[11px] text-slate-500">返却予定 {formatHistoryDateTime(trip.plannedEnd)}</p></>}</div>
          <div><p className="text-xs font-bold text-slate-500 lg:hidden">利用時間</p><p className="text-sm tabular-nums">{end && trip.actualEnd ? formatTripDuration(tripMinutes(trip.actualStart, trip.actualEnd)) : "—"}</p></div>
          <div><p className="text-xs font-bold text-slate-500 lg:hidden">返却時のガソリン</p><p className="text-sm font-bold text-slate-700">{!end ? "—" : trip.returnFuelLevel === null ? "未記録" : formatFuelLevel(trip.returnFuelLevel)}</p></div>
          <div className="min-w-0"><p className="text-xs font-bold text-slate-500 lg:hidden">利用者</p><p className="text-sm font-bold">{trip.employeeNameAtStart ?? trip.employee.name}<span className="ml-2 text-xs font-normal text-slate-500">{trip.employeeCodeAtStart ?? trip.employee.employeeNumber.code} ・ {trip.departmentNameAtStart ?? trip.employee.department.name}</span></p>{vehicleNameAtStart ? <p className="text-[11px] text-slate-500">当時：{vehicleNameAtStart}</p> : null}{!trip.snapshotCapturedAt ? <p className="text-[11px] text-amber-700">当時の登録情報未保存・現在の情報を表示</p> : null}</div>
        </article>;
      })}</div>
      {!loading && data?.records.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">該当する利用履歴はありません</p> : null}
    </div>
    {data && data.pagination.pageCount > 1 ? <div className="flex items-center justify-center gap-3 border-t border-slate-100 bg-slate-50 p-3"><Button variant="ghost" disabled={loading || data.pagination.page === 1} onClick={() => void load(applied, data.pagination.page - 1)}>前へ</Button><span className="text-xs font-bold">{data.pagination.page} / {data.pagination.pageCount}ページ</span><Button variant="ghost" disabled={loading || data.pagination.page >= data.pagination.pageCount} onClick={() => void load(applied, data.pagination.page + 1)}>次へ</Button></div> : null}
  </Card>;
}
