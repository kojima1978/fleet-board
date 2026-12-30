"use client";

import Link from "next/link";
import { FolderOpen } from "lucide-react";
import type { NfcBridgeStatus } from "@/lib/use-nfc-bridge";
import { cn } from "./ui";

// 未接続時は、廃止したショートカットやカスタムURLの操作を案内せず、
// FleetFlow内の最新ガイドへ一本化する。
export function NfcBridgeHelp({ status, className }: { status: NfcBridgeStatus; className?: string }) {
  if (status !== "offline" && status !== "no-reader") return null;
  return <div className={cn("text-left text-[11px] leading-5 text-amber-900", className)}>
    <p>{status === "offline" ? "Bridgeを確認できません。管理フォルダーから再起動できます。" : "USBを挿し直しても戻らない場合は、管理フォルダーから再接続できます。"}</p>
    <Link href="/settings/scanner" className="mt-2 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-black text-amber-900 hover:bg-amber-50"><FolderOpen className="size-4" />機器接続ガイドを開く</Link>
  </div>;
}

// 社員番号の検索を主に出しているときの、読取機器の小さな案内。つながったら読み取りも使えることを知らせる。
export function ReaderMissingNote({ status, className }: { status: NfcBridgeStatus; className?: string }) {
  if (status === "ready") return <p role="status" className={cn("text-xs font-bold text-emerald-700", className)}>読取機器につながりました。社員証・社員QRでも選べます。</p>;
  return <p role="status" className={cn("flex flex-wrap items-center gap-x-2 text-xs text-slate-500", className)}>社員証・QRの読取機器は未接続です。<Link href="/settings/scanner" className="inline-flex min-h-9 items-center gap-1 font-bold text-blue-700 hover:underline"><FolderOpen className="size-3.5" />機器接続ガイドを開く</Link></p>;
}
