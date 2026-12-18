import { createReceiptCanvas, hasReceiptPrinter, queueReceipt, readReceiptResponse, RECEIPT_WIDTH } from "./receipt-printer";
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
  const { canvas, context } = createReceiptCanvas(380 + noticeHeight + (qr.size + 8) * scale);
  const text = (value: string, y: number, size: number, bold = false) => {
    context.font = `${bold ? "700" : "400"} ${size}px "Yu Gothic", Meiryo, sans-serif`;
    context.fillText(value, RECEIPT_WIDTH / 2, y, 444);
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

  const x = Math.floor((RECEIPT_WIDTH - qr.size * scale) / 2);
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
  return { canvas, context };
}

export async function printReturnReceipt(tripId: string, automatic = false) {
  if (!await hasReceiptPrinter()) {
    if (automatic) return false;
    throw new Error("この端末にレシートプリンターが設定されていません");
  }
  const receipt = await fetch("/api/trips/receipt", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tripId }), signal: AbortSignal.timeout(5000),
  }).then(readReceiptResponse<ReturnReceipt>);
  const { canvas, context } = await renderReceipt(receipt);
  await queueReceipt(canvas, context, automatic ? receipt.token : undefined);
  return true;
}
