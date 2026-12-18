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

export async function hasReceiptPrinter() {
  try {
    const response = await fetch(`${NFC_BRIDGE_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(2500) });
    const status = await readReceiptResponse<{ receiptPrinterConfigured?: boolean }>(response);
    return status.receiptPrinterConfigured === true;
  } catch {
    throw new Error("印刷用の連携ソフトに接続できません");
  }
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
