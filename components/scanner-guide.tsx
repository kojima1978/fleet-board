"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Clipboard, Download, ExternalLink, LoaderCircle, Nfc, Printer, QrCode, RefreshCw } from "lucide-react";
import { reconnectScannerBridge, useNfcBridgeHealth, useQrBridgeHealth } from "@/lib/use-nfc-bridge";
import { listReceiptPrinters, printTestReceipt, receiptPrinterDetails, saveReceiptPrinter, useReceiptPrinterStatus, type ReceiptPrinterSetup } from "@/lib/receipt-printer";
import { Button, Card, cn } from "./ui";

const UNINSTALL_COMMAND = "powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \"& (Join-Path $env:LOCALAPPDATA 'FleetFlow\\NfcBridge\\uninstall.ps1')\"";

export function ScannerGuide() {
  const nfc = useNfcBridgeHealth();
  const qr = useQrBridgeHealth();
  const printer = useReceiptPrinterStatus();
  const [reconnecting, setReconnecting] = useState(false);
  const [reconnectMessage, setReconnectMessage] = useState("");
  const reconnect = async () => {
    if (reconnecting) return;
    setReconnecting(true);
    setReconnectMessage("");
    const result = await reconnectScannerBridge();
    setReconnectMessage(result === "restarting" ? "再接続を開始しました。接続状態は数秒以内に更新されます。" : "Bridgeに接続できません。上のセットアップツールを実行してください。");
    window.setTimeout(() => setReconnecting(false), result === "restarting" ? 7000 : 1000);
  };

  const nfcText = {
    ready: "接続済み", connecting: "確認中", "no-reader": "機器未接続", offline: "Bridge未接続", idle: "確認停止中",
  }[nfc];
  const qrText = { ready: "接続済み", "not-configured": "未設定", offline: "未接続" }[qr];

  return <div className="grid w-full max-w-[1132px] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
    <Card id="bridge-setup" className="scroll-mt-24 p-4 sm:p-5 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3 sm:items-center">
        <div className="max-w-xl">
          <h3 className="text-base font-black text-slate-950">この端末のセットアップ</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">機器をつなぐWindows端末で、普段使うFleetFlowのURLから実行します。ダウンロードしたファイルは、名前を変えずに開いてください。</p>
        </div>
        <a href="/api/scanner/setup" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white transition hover:bg-blue-700"><Download className="size-4 shrink-0" />セットアップツールをダウンロード</a>
      </div>
      <p className="mt-2 text-sm text-slate-600">初回導入・更新・修復に使えます。入口では画面右上の「この端末の使い方」で「共用端末」を選びます。</p>
      <nav aria-label="機器別の設定" className="mt-3 flex flex-wrap gap-2">
        <DeviceLink href="#scanner-nfc" icon={<Nfc className="size-4" />}>NFCリーダー</DeviceLink>
        <DeviceLink href="#scanner-qr" icon={<QrCode className="size-4" />}>QRスキャナ</DeviceLink>
        <DeviceLink href="#scanner-printer" icon={<Printer className="size-4" />}>レシートプリンター</DeviceLink>
      </nav>
    </Card>

    <Card id="scanner-status" className="scroll-mt-24 p-4 lg:sticky lg:top-36 lg:col-start-2 lg:row-start-2">
      <h3 className="text-base font-black text-slate-950">この端末の接続状態</h3>
      <div className="mt-3 space-y-2">
        <Status icon={<Nfc className="size-4" />} label="NFCリーダー" ready={nfc === "ready"} text={nfcText} />
        <Status icon={<QrCode className="size-4" />} label="QRスキャナ" ready={qr === "ready"} text={qrText} />
        <Status icon={<Printer className="size-4" />} label="レシートプリンター" ready={false} text={receiptPrinterDetails[printer].label} />
      </div>
      <Button type="button" variant="ghost" className="mt-3 w-full" onClick={() => void reconnect()} disabled={reconnecting}>
        {reconnecting ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
        {reconnecting ? "再接続中…" : "NFC・QRを再接続"}
      </Button>
      {reconnectMessage ? <p role="status" className={cn("mt-3 rounded-xl p-3 text-xs font-bold leading-5", reconnectMessage.startsWith("Bridge") ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800")}>{reconnectMessage}</p> : null}
    </Card>

    <div className="grid min-w-0 gap-4 lg:col-start-1 lg:row-start-2">
      <div className="grid gap-3 sm:grid-cols-2">
        <Card id="scanner-nfc" className="scroll-mt-24 p-4">
          <h3 className="flex items-center gap-2 text-base font-black"><Nfc className="size-5 text-blue-600" />NFCリーダー</h3>
          <p className="mt-1 text-xs font-bold text-slate-500">Sony RC-S300／RC-S380</p>
          <p className="mt-2 text-sm leading-6 text-slate-700">SonyのNFCポートソフトウェアを導入し、リーダーをUSB接続します。接続状態を確認し、登録済みの社員証や車両タグをかざします。</p>
          <DriverLink href="https://www.sony.co.jp/Products/felica/consumer/support/download/nfcportsoftware.html">Sony公式ドライバー</DriverLink>
        </Card>
        <Card id="scanner-qr" className="scroll-mt-24 p-4">
          <h3 className="flex items-center gap-2 text-base font-black"><QrCode className="size-5 text-blue-600" />QRスキャナ</h3>
          <p className="mt-1 text-xs font-bold text-slate-500">DENSO QK30-U</p>
          <p className="mt-2 text-sm leading-6 text-slate-700">Active USB-COMドライバーを導入し、USB-COMモードで接続します。読取の終端はCRまたはCR/LF、標準の通信速度は9600bpsです。</p>
          <DriverLink href="https://www.denso-wave.com/ja/adcd/product/scanner/qk30/dl/">DENSO公式ドライバー・取扱説明書</DriverLink>
        </Card>
      </div>

      <PrinterGuide />

      <Card className="divide-y divide-slate-100 px-4">
        <details className="py-2">
          <summary className="cursor-pointer rounded-lg py-2 text-sm font-black text-slate-950">NFC・QRが接続できない場合</summary>
          <ol className="list-decimal space-y-1 pb-3 pl-5 text-sm leading-6 text-slate-700">
            <li>USBを挿し直して数秒待ちます。認識されない場合は、USBハブを外して直接つなぎます。</li>
            <li><a href="#scanner-status" className="font-bold text-blue-700 underline underline-offset-2">接続状態</a>の「NFC・QRを再接続」を押します。</li>
            <li>復旧しない場合は、<a href="#bridge-setup" className="font-bold text-blue-700 underline underline-offset-2">セットアップツール</a>を再実行します。現在の設定を使ってBridgeが修復されます。</li>
          </ol>
        </details>
        <details className="py-2">
          <summary className="cursor-pointer rounded-lg py-2 text-sm font-black text-slate-950">管理者向けの操作</summary>
          <p className="text-sm leading-6 text-slate-700">Gitで取得した管理PCでは、クローン先の <code>fleet-board\\nfc-bridge</code> にインストール・再接続・アンインストール用のCMDがあります。</p>
          <h3 className="mt-3 text-sm font-black">アンインストール</h3>
          <p className="mt-1 text-sm leading-6 text-slate-700">コマンドをコピーして「Windowsキー＋R」に貼り付けます。確認で同意すると、この端末のBridgeを削除します。</p>
          <div className="mb-3"><CopyValue value={UNINSTALL_COMMAND} /></div>
        </details>
      </Card>
    </div>
  </div>;
}

function DeviceLink({ href, icon, children }: { href: string; icon: React.ReactNode; children: React.ReactNode }) {
  return <a href={href} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50">{icon}{children}</a>;
}

function DriverLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-10 items-center gap-1 text-sm font-bold text-blue-700 underline underline-offset-2">{children}<ExternalLink className="size-3.5 shrink-0" /></a>;
}

function PrinterGuide() {
  const [setup, setSetup] = useState<ReceiptPrinterSetup | null>(null);
  const [selection, setSelection] = useState("");
  const [pending, setPending] = useState<"list" | "save" | "print" | null>(null);
  const [result, setResult] = useState<{ message: string; failed: boolean } | null>(null);

  const perform = async (action: NonNullable<typeof pending>) => {
    setPending(action);
    setResult(null);
    try {
      if (action === "list") {
        const current = await listReceiptPrinters();
        setSetup(current);
        setSelection(current.selectedPrinter && current.printers.includes(current.selectedPrinter)
          ? current.selectedPrinter
          : current.printers.length === 1 ? current.printers[0] : "");
      } else if (action === "save" && setup) {
        const saved = await saveReceiptPrinter(selection);
        setSetup({ ...setup, selectedPrinter: saved.selectedPrinter });
        setResult({ message: "この端末のプリンターを設定しました。テスト印刷で確認できます。", failed: false });
      } else if (action === "print") {
        await printTestReceipt();
        setResult({ message: "テスト印刷を送りました。用紙が出てカットされるか確認してください。", failed: false });
      }
    } catch (error) {
      if (action === "list") setSetup(null);
      setResult({ message: error instanceof Error ? error.message : "プリンターの操作に失敗しました。", failed: true });
    } finally {
      setPending(null);
    }
  };

  return <Card id="scanner-printer" className="scroll-mt-24 p-4 sm:p-5">
    <h3 className="flex items-center gap-2 text-base font-black"><Printer className="size-5 text-blue-600" />レシートプリンター（TM-T88VI）</h3>
    <p className="mt-2 text-sm leading-6 text-slate-700">この端末にUSB接続して電源を入れ、エプソンのドライバーを導入します。Windowsの印刷設定で用紙幅を80mmに合わせてください。</p>
    <DriverLink href="https://www.epson.jp/support/portal/download/tm886s011b.htm">エプソン公式ドライバー</DriverLink>
    <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <Button type="button" variant={setup ? "ghost" : "primary"} disabled={pending !== null} onClick={() => void perform("list")}>
        <RefreshCw className={cn("size-4", pending === "list" && "animate-spin")} />{pending === "list" ? "確認中…" : "プリンターを探す"}
      </Button>
      {setup?.selectedPrinter ? <p className="break-words text-sm text-slate-700">設定済み <strong>{setup.selectedPrinter}</strong></p> : null}
      {setup && setup.printers.length > 0 ? <div>
        <label htmlFor="receipt-printer" className="text-sm font-bold">この端末のレシートプリンター</label>
        <div className="mt-1 flex flex-wrap gap-2">
          <select id="receipt-printer" value={selection} disabled={pending !== null} onChange={event => { setSelection(event.target.value); setResult(null); }} className="min-h-11 w-full min-w-0 flex-1 basis-52 rounded-xl border border-slate-300 bg-white px-3 text-sm">
            <option value="">選択してください</option>
            {setup.printers.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <Button type="button" disabled={pending !== null || !selection || selection === setup.selectedPrinter} onClick={() => void perform("save")}>{pending === "save" ? "保存中…" : "この端末に保存"}</Button>
        </div>
      </div> : null}
      {setup?.printers.length === 0 ? <p role="status" className="text-sm text-amber-800">TM-T88VIが見つかりません。Windowsの「プリンターとスキャナー」に登録したら、もう一度探してください。</p> : null}
      {setup?.selectedPrinter ? <Button type="button" variant="secondary" disabled={pending !== null || selection !== setup.selectedPrinter} onClick={() => void perform("print")}><Printer className="size-4" />{pending === "print" ? "送信中…" : "テスト印刷"}</Button> : null}
      {result ? <div role={result.failed ? "alert" : "status"} className={cn("text-sm font-bold", result.failed ? "text-rose-700" : "text-emerald-800")}>
        <p>{result.message}</p>
        {result.failed && !setup ? <a href="#bridge-setup" className="mt-1 inline-flex min-h-10 items-center text-blue-700 underline underline-offset-2">セットアップへ移動</a> : null}
      </div> : null}
    </div>
    <details className="mt-4 border-t border-slate-100 pt-3">
      <summary className="cursor-pointer py-1 text-sm font-black text-slate-900">紙が出ないとき</summary>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm leading-6 text-slate-700">
        <li>プリンターの電源、USBケーブルの両端、用紙切れ・紙詰まり、カバーの閉まりを確認します。</li>
        <li>Windowsの「プリンターとスキャナー」でTM-T88VIの印刷キューを開き、エラーや保留を確認します。「プリンターのプロパティ」からWindowsのテストページを印刷します。 <a href="https://support.microsoft.com/ja-jp/windows/hardware/printer/view-a-printer-s-print-queue-in-windows" target="_blank" rel="noreferrer" className="font-bold text-blue-700 underline underline-offset-2">Windowsの印刷キューを確認する手順</a></li>
        <li>Windowsのテストページが出たら、この画面で選択を確認し、テスト印刷します。</li>
      </ol>
      <Link href="/settings/system" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition hover:bg-slate-800"><Printer className="size-4" />システム状態でテスト印刷</Link>
    </details>
  </Card>;
}

function CopyValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
    } else {
      const input = document.createElement("textarea");
      input.value = value;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return <div className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2"><code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap px-1 font-bold text-slate-900">{value}</code><button type="button" onClick={() => void copy()} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-bold text-blue-700 shadow-sm hover:bg-blue-50">{copied ? <Check className="size-4" /> : <Clipboard className="size-4" />}{copied ? "コピー済み" : "コピー"}</button></div>;
}

function Status({ icon, label, ready, text }: { icon: React.ReactNode; label: string; ready: boolean; text: string }) {
  return <div className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-3"><span className={cn("grid size-8 place-items-center rounded-lg", ready ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>{icon}</span><span className="mr-auto text-sm font-bold">{label}</span><span className={cn("text-xs font-black", ready ? "text-emerald-700" : "text-amber-700")}>{text}</span></div>;
}
