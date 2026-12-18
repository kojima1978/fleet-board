import { createReceiptCanvas, hasReceiptPrinter, queueReceipt, RECEIPT_WIDTH } from "./receipt-printer";

export async function printEmployeeQr(employee: { name: string; code: string }, imageUrl: string) {
  if (!await hasReceiptPrinter()) throw new Error("この端末にレシートプリンターが設定されていません");
  const response = await fetch(imageUrl, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("社員QRコードを取得できませんでした");
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await response.text())}`;
  await image.decode().catch(() => { throw new Error("社員QRの印刷画像を作成できませんでした"); });
  const { canvas, context } = createReceiptCanvas(478);
  const center = RECEIPT_WIDTH / 2;
  context.font = '700 26px "Yu Gothic", Meiryo, sans-serif';
  context.fillText("FleetFlow　社員QRコード", center, 38, 432);
  context.font = '700 34px "Yu Gothic", Meiryo, sans-serif';
  context.fillText(employee.name, center, 85, 432);
  context.font = '400 24px "Yu Gothic", Meiryo, sans-serif';
  context.fillText(`社員番号　${employee.code}`, center, 120, 432);
  context.drawImage(image, center - 160, 134, 320, 320);
  await queueReceipt(canvas, context);
}
