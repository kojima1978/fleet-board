"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Clipboard, Download, ExternalLink, LoaderCircle, MonitorDown, Nfc, Printer, QrCode, RefreshCw, Search } from "lucide-react";
import { reconnectScannerBridge, useNfcBridgeHealth, useQrBridgeHealth } from "@/lib/use-nfc-bridge";
import { listReceiptPrinters, printTestReceipt, receiptPrinterDetails, ReceiptPrinterSetupError, saveReceiptPrinter, useReceiptPrinterStatus, type ReceiptPrinterSetup } from "@/lib/receipt-printer";
import { Button, Card, cn } from "./ui";

const UNINSTALL_COMMAND = "powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \"& (Join-Path $env:LOCALAPPDATA 'FleetFlow\\NfcBridge\\uninstall.ps1')\"";
const BRIDGE_SETUP_LABEL = "BridgeをDL";
const BRIDGE_SETUP_HEADING = "NFC・QR・プリンターのセットアップ";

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
    setReconnectMessage(result === "restarting" ? "再接続を開始しました。接続状態は数秒以内に更新されます。" : `Bridgeに接続できません。上の「${BRIDGE_SETUP_LABEL}」から取得した .exe を実行してください。`);
    window.setTimeout(() => setReconnecting(false), result === "restarting" ? 7000 : 1000);
  };

  const nfcText = {
    ready: "接続済み", connecting: "確認中", "no-reader": "機器未接続", offline: "Bridge未接続", idle: "確認停止中",
  }[nfc];
  const qrText = { ready: "接続済み", "not-configured": "未設定", offline: "未接続" }[qr];

  return <div className="grid w-full max-w-[1200px] min-w-0 gap-4">
    <Card id="bridge-setup" className="grid scroll-mt-24 gap-4 border-blue-200 bg-linear-to-br from-white via-white to-blue-50/70 p-4 md:grid-cols-[1fr_auto] md:items-center">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-100 text-blue-700"><MonitorDown className="size-5" aria-hidden /></span>
        <div>
          <h3 className="text-lg font-black text-slate-950">{BRIDGE_SETUP_HEADING}</h3>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">「{BRIDGE_SETUP_LABEL}」を押し、取得した <code>.exe</code> を実行します。</p>
        </div>
      </div>
      <a href="/api/scanner/setup" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-center text-sm font-bold text-white transition hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"><Download className="size-4 shrink-0" aria-hidden />{BRIDGE_SETUP_LABEL}</a>
    </Card>

    <Card id="scanner-status" className="scroll-mt-24 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-black text-slate-950">この端末の接続状態</h3>
        <Button type="button" variant="ghost" className="md:min-h-9" onClick={() => void reconnect()} disabled={reconnecting}>
          {reconnecting ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          {reconnecting ? "再接続中…" : "NFC・QRを再接続"}
        </Button>
      </div>
      <nav aria-label="機器別の設定" className="mt-2 grid grid-cols-3 gap-2 sm:gap-3">
        <Status href="#scanner-nfc" icon={<Nfc className="size-4" />} label="NFCリーダー" tone={nfc === "ready" ? "healthy" : nfc === "offline" ? "error" : nfc === "no-reader" ? "warning" : "neutral"} text={nfcText} />
        <Status href="#scanner-qr" icon={<QrCode className="size-4" />} label="QRスキャナ" tone={qr === "ready" ? "healthy" : qr === "offline" ? "warning" : "neutral"} text={qrText} />
        <Status href="#scanner-printer" icon={<Printer className="size-4" />} label="レシートプリンター" tone={receiptPrinterDetails[printer].tone} text={receiptPrinterDetails[printer].label} />
      </nav>
      {reconnectMessage ? <p role="status" className={cn("mt-3 rounded-xl p-3 text-xs font-bold leading-5", reconnectMessage.startsWith("Bridge") ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800")}>{reconnectMessage}</p> : null}
    </Card>

    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <Card id="scanner-nfc" className="flex scroll-mt-24 flex-col items-start p-4">
          <DeviceHeading icon={<Nfc className="size-5" />} title="NFCリーダー" model="Sony RC-S300／RC-S380" />
          <p className="mb-1 mt-2 flex-1 text-sm leading-6 text-slate-700">SonyのNFCポートソフトウェアを導入し、リーダーをUSB接続します。接続状態を確認し、登録済みの社員証や車両タグをかざします。</p>
          <DriverLink href="https://www.sony.co.jp/Products/felica/consumer/support/download/nfcportsoftware.html">Sony公式ドライバー</DriverLink>
        </Card>
        <Card id="scanner-qr" className="flex scroll-mt-24 flex-col items-start p-4">
          <DeviceHeading icon={<QrCode className="size-5" />} title="QRスキャナ" model="DENSO QK30-U" />
          <p className="mb-1 mt-2 flex-1 text-sm leading-6 text-slate-700">Active USB-COMドライバーを導入し、USB-COMモードで接続します。読取の終端はCRまたはCR/LF、標準の通信速度は9600bpsです。</p>
          <DriverLink href="https://www.denso-wave.com/ja/adcd/product/scanner/qk30/dl/">DENSO公式ドライバー・取扱説明書</DriverLink>
        </Card>
      </div>

      <PrinterGuide />

      <Card id="scanner-troubleshooting" className="min-w-0 scroll-mt-24 px-4 pt-3 lg:col-span-2">
        <h3 className="pb-2 text-base font-black text-slate-950">トラブル対応</h3>
        <div className="divide-y divide-slate-100 border-t border-slate-100">
          <GuideDetails title="NFC・QRが読み取れない">
            <ol className="list-decimal space-y-1 pb-3 pl-5 text-sm leading-6 text-slate-700">
              <li>USBを挿し直して数秒待ちます。認識されない場合は、USBハブを外して直接つなぎます。</li>
              <li><a href="#scanner-status" className="font-bold text-blue-700 underline underline-offset-2">接続状態</a>の「NFC・QRを再接続」を押します。</li>
              <li>復旧しない場合は、<a href="#bridge-setup" className="font-bold text-blue-700 underline underline-offset-2">{BRIDGE_SETUP_HEADING}</a>に戻り、「{BRIDGE_SETUP_LABEL}」から取得した .exe を実行します。現在の設定を使ってBridgeが修復されます。</li>
            </ol>
          </GuideDetails>
          <GuideDetails title="プリンターの紙が出ない">
            <ol className="list-decimal space-y-1 pb-2 pl-5 text-sm leading-6 text-slate-700">
              <li>プリンターの電源、USBケーブル、用紙切れ・紙詰まり、カバーを確認します。</li>
              <li>Windowsの「プリンターとスキャナー」でTM-T88VIの印刷キューを開き、エラーや保留を確認します。「プリンターのプロパティ」からWindowsのテストページを印刷します。 <a href="https://support.microsoft.com/ja-jp/windows/hardware/printer/view-a-printer-s-print-queue-in-windows" target="_blank" rel="noreferrer" className="font-bold text-blue-700 underline underline-offset-2">Windowsの印刷キューを確認する手順</a></li>
              <li>Windowsのテストページが出たら、<a href="#scanner-printer" className="font-bold text-blue-700 underline underline-offset-2">レシートプリンターの設定</a>で選択を確認し、テスト印刷します。</li>
            </ol>
            <Link href="/settings/system" className="mb-3 inline-flex min-h-9 items-center gap-2 rounded-lg px-1 text-sm font-bold text-blue-700 underline underline-offset-2"><Printer className="size-4" aria-hidden />システム状態でテスト印刷</Link>
          </GuideDetails>
        </div>
      </Card>

      <Card className="min-w-0 px-4 lg:col-span-2">
        <GuideDetails title="管理者向けの操作">
          <p className="text-sm leading-6 text-slate-700">Gitで取得した管理PCでは、クローン先の <code>fleet-board\\nfc-bridge</code> にインストール・再接続・アンインストール用のCMDがあります。</p>
          <h3 className="mt-3 text-sm font-black">アンインストール</h3>
          <p className="mt-1 text-sm leading-6 text-slate-700">コマンドをコピーして「Windowsキー＋R」に貼り付けます。確認で同意すると、この端末のBridgeを削除します。</p>
          <div className="mb-3"><CopyValue value={UNINSTALL_COMMAND} /></div>
        </GuideDetails>
      </Card>
    </div>
  </div>;
}

function DeviceHeading({ icon, title, model }: { icon: React.ReactNode; title: string; model?: string }) {
  return <div className="flex min-w-0 items-center gap-3">
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700" aria-hidden>{icon}</span>
    <div>
      <h3 className="text-base font-black text-slate-950">{title}</h3>
      {model ? <p className="text-xs font-semibold text-slate-600">{model}</p> : null}
    </div>
  </div>;
}

function DriverLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-slate-50 px-3 text-sm font-bold text-blue-700 transition hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 md:min-h-9">{children}<ExternalLink className="size-3.5 shrink-0" aria-hidden /></a>;
}

function PrinterGuide() {
  const [setup, setSetup] = useState<ReceiptPrinterSetup | null>(null);
  const [selection, setSelection] = useState("");
  const [pending, setPending] = useState<"list" | "save" | "print" | null>(null);
  const [result, setResult] = useState<{ message: string; failed: boolean; recovery?: ReceiptPrinterSetupError["recovery"] } | null>(null);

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
      setResult({
        message: error instanceof Error ? error.message : "プリンターの操作に失敗しました。",
        failed: true,
        recovery: error instanceof ReceiptPrinterSetupError ? error.recovery : undefined,
      });
    } finally {
      setPending(null);
    }
  };

  const hasPrinters = Boolean(setup?.printers.length);
  const searching = pending === "list";

  return <Card id="scanner-printer" className="scroll-mt-24 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <DeviceHeading icon={<Printer className="size-5" />} title="レシートプリンター（TM-T88VI）" />
      <DriverLink href="https://www.epson.jp/support/portal/download/tm886s011b.htm">エプソン公式ドライバー</DriverLink>
    </div>
    <p className="mt-2 text-sm leading-6 text-slate-700">USBで接続し、電源を入れます。ドライバーを導入し、Windowsの印刷設定で用紙幅を80mmに合わせます。</p>
    <div className="mt-3 space-y-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          type="button"
          variant={hasPrinters ? "ghost" : "primary"}
          className={cn("min-h-11 w-full justify-center gap-2.5 px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:w-auto",
            hasPrinters ? "border-blue-200 text-blue-800 hover:bg-blue-50" : "shadow-sm")}
          disabled={pending !== null}
          aria-busy={searching}
          onClick={() => void perform("list")}
        >
          <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-lg", hasPrinters ? "bg-blue-50 text-blue-700" : "bg-white/15")}>
            {searching ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : <Search className="size-4" />}
          </span>
          {searching ? "プリンターを確認中…" : "プリンターを探す"}
        </Button>
        {!setup ? <p className="text-xs leading-5 text-slate-600">Windowsに登録したプリンターを表示します。</p> : null}
        {setup?.selectedPrinter ? <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm text-slate-700"><span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800"><Check className="size-3.5" aria-hidden />設定済み</span><strong className="wrap-anywhere">{setup.selectedPrinter}</strong></p> : null}
      </div>
      {setup && setup.printers.length > 0 ? <div>
        <label htmlFor="receipt-printer" className="text-sm font-bold">この端末のレシートプリンター</label>
        <div className="mt-1 flex flex-wrap gap-2">
          <select id="receipt-printer" value={selection} disabled={pending !== null} onChange={event => { setSelection(event.target.value); setResult(null); }} className="min-h-12 w-full min-w-0 flex-1 basis-52 rounded-xl border border-slate-300 bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
            <option value="">選択してください</option>
            {setup.printers.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <Button type="button" className="min-h-12 w-full sm:w-auto" disabled={pending !== null || !selection || selection === setup.selectedPrinter} onClick={() => void perform("save")}>{pending === "save" ? "保存中…" : "この端末に保存"}</Button>
        </div>
      </div> : null}
      {setup?.printers.length === 0 ? <p role="status" className="text-sm text-amber-800">TM-T88VIが見つかりません。Windowsの「プリンターとスキャナー」に登録したら、もう一度探してください。</p> : null}
      {setup?.selectedPrinter ? <Button type="button" variant="secondary" className="min-h-12 w-full sm:w-auto" disabled={pending !== null || selection !== setup.selectedPrinter} onClick={() => void perform("print")}><Printer className="size-4" />{pending === "print" ? "送信中…" : "テスト印刷"}</Button> : null}
      {result?.recovery ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-slate-800">
        <p role="alert" className="font-bold text-amber-950">{result.message}</p>
        <p className="mt-1 leading-6">
          {result.recovery === "connect" ? "ブラウザーがローカル接続の許可を求めた場合は「許可」を選びます。Bridgeに接続できないときは、" : ""}
          ページ上部の「{BRIDGE_SETUP_LABEL}」から取得した .exe を実行してください。
          完了したら、この欄で「プリンターを探す」を押します。
        </p>
      </div> : result ? <p role={result.failed ? "alert" : "status"} className={cn("rounded-lg px-3 py-2 text-sm font-bold", result.failed ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800")}>{result.message}</p> : null}
    </div>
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

function GuideDetails({ title, children }: { title: string; children: React.ReactNode }) {
  return <details className="group">
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 py-2 text-sm font-bold text-slate-950 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 [&::-webkit-details-marker]:hidden">
      {title}<ChevronDown aria-hidden className="size-4 shrink-0 text-slate-500 transition group-open:rotate-180" />
    </summary>
    {children}
  </details>;
}

const statusStyles = {
  healthy: "bg-emerald-50 text-emerald-800",
  warning: "bg-amber-50 text-amber-800",
  error: "bg-rose-50 text-rose-800",
  neutral: "bg-slate-100 text-slate-600",
};

function Status({ href, icon, label, tone, text }: { href: string; icon: React.ReactNode; label: string; tone: keyof typeof statusStyles; text: string }) {
  return <a href={href} className="group grid min-h-24 min-w-0 grid-cols-[minmax(0,1fr)_auto] content-start items-start gap-x-1 gap-y-1.5 rounded-xl border border-slate-200 px-2.5 py-2.5 text-slate-800 transition hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:min-h-16 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-x-2.5 sm:px-3">
    <span className="grid size-8 place-items-center rounded-lg bg-slate-100 text-slate-600 group-hover:bg-blue-100 group-hover:text-blue-700" aria-hidden>{icon}</span>
    <span className="col-span-2 row-start-2 min-w-0 leading-tight sm:col-span-1 sm:col-start-2 sm:row-start-1">
      <span className="block text-xs font-bold sm:text-sm">{label}</span>
      <span className={cn("mt-1 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold sm:text-xs", statusStyles[tone])}>{text}</span>
    </span>
    <ChevronDown aria-hidden className="col-start-2 row-start-1 mt-1 size-3.5 shrink-0 text-slate-500 sm:col-start-3 sm:mt-0" />
  </a>;
}
