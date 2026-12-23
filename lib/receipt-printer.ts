import { useEffect, useState } from "react";
import { createOperationId } from "./operation-id";
import { NFC_BRIDGE_URL } from "./use-nfc-bridge";

export const RECEIPT_WIDTH = 480;

export function createReceiptCanvas(height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = RECEIPT_WIDTH;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("印刷画像を作成できません");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  context.textAlign = "center";
  return { canvas, context };
}

export async function readReceiptResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.message ?? "レシートの印刷結果を確認できませんでした");
  return data as T;
}

async function readReceiptPrinterConfiguration() {
  try {
    const response = await fetch(`${NFC_BRIDGE_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(2500) });
    const status = await readReceiptResponse<{ receiptPrinterConfigured?: boolean }>(response);
    return status.receiptPrinterConfigured;
  } catch {
    throw new Error("印刷用の連携ソフトに接続できません");
  }
}

export async function hasReceiptPrinter() {
  return await readReceiptPrinterConfiguration() === true;
}

export type ReceiptPrinterSetup = { printers: string[]; selectedPrinter: string | null };

export class ReceiptPrinterSetupError extends Error {
  constructor(readonly recovery: "update" | "connect", message: string) {
    super(message);
  }
}

async function requestReceiptPrinterSetup<T>(options?: RequestInit) {
  let response: Response;
  try {
    const request = { ...options, cache: "no-store" as const, signal: AbortSignal.timeout(12000), targetAddressSpace: "loopback" };
    response = await fetch(`${NFC_BRIDGE_URL}/receipt-printer`, request);
  } catch {
    throw new ReceiptPrinterSetupError("connect", "この端末のBridgeに接続できません");
  }
  if (response.status === 404) throw new ReceiptPrinterSetupError("update", "Bridgeの更新が必要です");
  return readReceiptResponse<T>(response);
}

export function listReceiptPrinters() {
  return requestReceiptPrinterSetup<ReceiptPrinterSetup>();
}

export function saveReceiptPrinter(printerName: string) {
  return requestReceiptPrinterSetup<{ selectedPrinter: string }>({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ printerName }),
  });
}

export const receiptPrinterDetails = {
  checking: { label: "確認中", detail: "この端末の印刷設定を確認しています", tone: "neutral" },
  configured: { label: "接続未確認", detail: "印刷キュー設定済み。排紙はテスト印刷で確認できます", tone: "warning" },
  unconfigured: { label: "未設定", detail: "この端末に印刷キューが設定されていません", tone: "neutral" },
  unsupported: { label: "接続未確認", detail: "この連携ソフトでは印刷設定を確認できません", tone: "warning" },
  unavailable: { label: "接続エラー", detail: "この端末の印刷用連携ソフトに接続できません", tone: "error" },
} as const;

export function useReceiptPrinterStatus(enabled = true) {
  const [status, setStatus] = useState<keyof typeof receiptPrinterDetails>("checking");
  useEffect(() => {
    if (!enabled) {
      setStatus("checking");
      return;
    }
    let cancelled = false;
    let timer: number;
    const check = async () => {
      try {
        const configured = await readReceiptPrinterConfiguration();
        if (!cancelled) setStatus(configured === true ? "configured" : configured === false ? "unconfigured" : "unsupported");
      } catch {
        if (!cancelled) setStatus("unavailable");
      } finally {
        if (!cancelled) timer = window.setTimeout(check, 5000);
      }
    };
    void check();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [enabled]);
  return status;
}

export async function queueReceipt(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, requestId = createOperationId()) {
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const bytes = new Uint8Array(canvas.width * canvas.height / 8);
  for (let i = 0; i < pixels.length / 4; i++) {
    if (pixels[i * 4] < 160) bytes[i >> 3] |= 0x80 >> (i & 7);
  }
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const response = await fetch(`${NFC_BRIDGE_URL}/receipt-print`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestId, bitmap: btoa(binary) }),
    signal: AbortSignal.timeout(8000),
  });
  await readReceiptResponse<{ status: "queued" }>(response);
}

export async function printTestReceipt() {
  if (!await hasReceiptPrinter()) throw new Error("この端末にレシートプリンターが設定されていません");
  const { canvas, context } = createReceiptCanvas(195);
  context.font = '700 30px "Yu Gothic", Meiryo, sans-serif';
  context.fillText("FleetFlow テスト印刷", RECEIPT_WIDTH / 2, 55, 432);
  context.fillRect(24, 78, RECEIPT_WIDTH - 48, 2);
  context.font = '400 23px "Yu Gothic", Meiryo, sans-serif';
  context.fillText("用紙の印字とカットをご確認ください", RECEIPT_WIDTH / 2, 118, 432);
  context.fillText(new Date().toLocaleString("ja-JP"), RECEIPT_WIDTH / 2, 158, 432);
  await queueReceipt(canvas, context);
}
