import { NFC_BRIDGE_URL } from "./use-nfc-bridge";
import { createOperationId } from "./operation-id";
import { RETURN_QR_PREFIX, type ReturnReceipt } from "./return-receipt";

const localDateTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

async function renderReceipt(receipt: ReturnReceipt) {
  const QRCode = await import("qrcode");
  const qr = QRCode.create(RETURN_QR_PREFIX + receipt.token.toUpperCase(), { errorCorrectionLevel: "M" }).modules;
  const scale = 6;
  const quietZone = 4 * scale;
  const noticeHeight = receipt.suggestRefuel ? 72 : 0;
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 380 + noticeHeight + (qr.size + 8) * scale;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("レシート画像を作成できません");

  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  context.textAlign = "center";
  const text = (value: string, y: number, size: number, bold = false) => {
    context.font = `${bold ? "700" : "400"} ${size}px "Yu Gothic", Meiryo, sans-serif`;
    context.fillText(value, 240, y, 444);
  };
  const minutes = Math.max(0, Math.round((Date.parse(receipt.plannedEnd) - Date.parse(receipt.actualStart)) / 60_000));
  const duration = minutes < 60 ? `${minutes}分` : `${Math.floor(minutes / 60)}時間${minutes % 60 ? `${minutes % 60}分` : ""}`;
  text("FleetFlow　社用車利用票", 38, 25, true);
  text(`${receipt.vehicleCode}　${receipt.vehicleName}`, 86, 32, true);
  text(receipt.plateNumber, 120, 22);
  context.fillRect(20, 141, 440, 2);
  text(`利用開始　${localDateTime.format(new Date(receipt.actualStart))}`, 179, 22);
  text(`利用予定　${duration}`, 212, 22);
  text("返却予定", 257, 26, true);
  text(localDateTime.format(new Date(receipt.plannedEnd)), 308, 40, true);
  text("返却時にこのQRを読み取ってください", 351, 23);

  const x = Math.floor((480 - qr.size * scale) / 2);
  const y = 358 + quietZone;
  for (let row = 0; row < qr.size; row++) {
    for (let column = 0; column < qr.size; column++) {
      if (qr.get(row, column)) context.fillRect(x + column * scale, y + row * scale, scale, scale);
    }
  }
  if (receipt.suggestRefuel) {
    const afterQr = y + qr.size * scale + quietZone;
    text("給油のお願い", afterQr + 29, 24, true);
    text("可能な範囲で、給油にご協力いただけると助かります。", afterQr + 58, 21);
  }
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const bytes = new Uint8Array(canvas.width * canvas.height / 8);
  for (let i = 0; i < pixels.length / 4; i++) {
    if (pixels[i * 4] < 160) bytes[i >> 3] |= 0x80 >> (i & 7);
  }
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function readResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.message ?? "レシートの印刷結果を確認できませんでした");
  return data as T;
}

export async function printReturnReceipt(tripId: string, automatic = false) {
  const status = await fetch(`${NFC_BRIDGE_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(2500) })
    .then(readResponse<{ receiptPrinterConfigured?: boolean }>);
  if (!status.receiptPrinterConfigured) {
    if (automatic) return false;
    throw new Error("この端末にレシートプリンターが設定されていません");
  }
  const receipt = await fetch("/api/trips/receipt", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tripId }), signal: AbortSignal.timeout(5000),
  }).then(readResponse<ReturnReceipt>);
  const bitmap = await renderReceipt(receipt);
  await fetch(`${NFC_BRIDGE_URL}/receipt-print`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestId: automatic ? receipt.token : createOperationId(), bitmap }),
    signal: AbortSignal.timeout(8000),
  }).then(readResponse<{ status: "queued" }>);
  return true;
}
