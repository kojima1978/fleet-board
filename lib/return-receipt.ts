export const RETURN_QR_PREFIX = "FLEETFLOW:R:";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function parseReturnQr(value: string) {
  const normalized = value.normalize("NFKC").trim();
  if (!normalized.toUpperCase().startsWith(RETURN_QR_PREFIX)) return null;
  const token = normalized.slice(RETURN_QR_PREFIX.length);
  return uuid.test(token) ? token.toLowerCase() : null;
}

export type ReturnReceipt = {
  token: string;
  vehicleCode: string;
  vehicleName: string;
  plateNumber: string;
  actualStart: string;
  plannedEnd: string;
  suggestRefuel: boolean;
};
