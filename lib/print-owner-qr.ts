import { createReceiptCanvas, hasReceiptPrinter, queueReceipt, RECEIPT_WIDTH } from "./receipt-printer";
import type { QrOwnerKind } from "./qr-code";

export async function printOwnerQr(owner: { kind: QrOwnerKind; name: string; code: string; plateNumber?: string }, imageUrl: string) {
  const isEmployee = owner.kind === "employee";
  const label = isEmployee ? "社員" : "車両";
  if (!await hasReceiptPrinter()) throw new Error("この端末にレシートプリンターが設定されていません");
  const response = await fetch(imageUrl, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`${label}QRコードを取得できませんでした`);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await response.text())}`;
  await image.decode().catch(() => { throw new Error(`${label}QRの印刷画像を作成できませんでした`); });
  const { canvas, context } = createReceiptCanvas(478);
  const center = RECEIPT_WIDTH / 2;
  context.font = '700 26px "Yu Gothic", Meiryo, sans-serif';
  context.fillText(`FleetFlow　${label}QRコード`, center, 38, 432);
  context.font = '700 34px "Yu Gothic", Meiryo, sans-serif';
  context.fillText(owner.name, center, 85, 432);
  context.font = '400 24px "Yu Gothic", Meiryo, sans-serif';
  const numberLine = !isEmployee && owner.plateNumber ? `車両番号 ${owner.code}　${owner.plateNumber}` : `${label}番号　${owner.code}`;
  context.fillText(numberLine, center, 120, 432);
  context.drawImage(image, center - 160, 134, 320, 320);
  await queueReceipt(canvas, context);
}
