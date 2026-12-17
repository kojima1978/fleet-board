import assert from "node:assert/strict";

const appUrl = process.env.APP_URL || "http://app:3000";
const origin = new URL(appUrl).origin;
const dashboardResponse = await fetch(`${appUrl}/api/dashboard`);
if (!dashboardResponse.ok) throw new Error(`ダッシュボード取得失敗: ${dashboardResponse.status} ${await dashboardResponse.text()}`);
const dashboard = await dashboardResponse.json();

const resolve = async (value, requestOrigin = origin) => {
  const response = await fetch(`${appUrl}/api/qr/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify({ value }),
  });
  return { response, body: await response.json() };
};

for (const [kind, item] of [["employee", dashboard.employees[0]], ["vehicle", dashboard.vehicles[0]]]) {
  assert.ok(item?.qrCode, `${kind}のQRコードが発行されている`);
  const resolved = await resolve(item.qrCode);
  assert.equal(resolved.response.status, 200, JSON.stringify(resolved.body));
  assert.deepEqual(resolved.body, { kind, id: item.id });

  const image = await fetch(`${appUrl}/api/qr/${kind}/${item.id}`);
  assert.equal(image.status, 200);
  assert.match(image.headers.get("content-type") ?? "", /^image\/svg\+xml/);
  assert.match(image.headers.get("cache-control") ?? "", /no-store/, "再発行後に旧QRをキャッシュ表示しない");
  assert.match(await image.text(), /<svg/);
}

const invalid = await resolve("NOT-A-FLEETFLOW-CODE");
assert.equal(invalid.response.status, 400, "FleetFlow以外のQRコードを拒否する");

const crossOrigin = await resolve(dashboard.employees[0].qrCode, "http://evil.example");
assert.equal(crossOrigin.response.status, 403, "別OriginからのQR解決を拒否する");

const employee = dashboard.employees.find((item) => item.active);
assert.ok(employee, "QR再発行を確認できる有効な社員がいる");
const previousQr = employee.qrCode;
const rotateResponse = await fetch(`${appUrl}/api/dashboard`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: origin },
  body: JSON.stringify({ operationId: crypto.randomUUID(), action: "rotateEmployeeQr", id: employee.id, version: employee.version }),
});
assert.equal(rotateResponse.status, 200, await rotateResponse.text());
const rotatedDashboardResponse = await fetch(`${appUrl}/api/dashboard`);
assert.equal(rotatedDashboardResponse.status, 200);
const rotatedDashboard = await rotatedDashboardResponse.json();
const rotatedEmployee = rotatedDashboard.employees.find((item) => item.id === employee.id);
assert.ok(rotatedEmployee);
assert.notEqual(rotatedEmployee.qrCode, previousQr, "再発行でQR識別子が変わる");
assert.equal((await resolve(previousQr)).response.status, 404, "旧QRは再発行後に無効になる");
assert.equal((await resolve(rotatedEmployee.qrCode)).response.status, 200, "新QRは再発行後に利用できる");

const vehicle = rotatedDashboard.vehicles.find((item) => item.active);
assert.ok(vehicle, "QR再発行を確認できる有効な車両がいる");
const previousVehicleQr = vehicle.qrCode;
const rotateVehicleResponse = await fetch(`${appUrl}/api/dashboard`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: origin },
  body: JSON.stringify({ operationId: crypto.randomUUID(), action: "rotateVehicleQr", id: vehicle.id, version: vehicle.version }),
});
assert.equal(rotateVehicleResponse.status, 200, await rotateVehicleResponse.text());
const vehicleDashboardResponse = await fetch(`${appUrl}/api/dashboard`);
assert.equal(vehicleDashboardResponse.status, 200);
const vehicleDashboard = await vehicleDashboardResponse.json();
const rotatedVehicle = vehicleDashboard.vehicles.find((item) => item.id === vehicle.id);
assert.ok(rotatedVehicle);
assert.notEqual(rotatedVehicle.qrCode, previousVehicleQr, "車両QR再発行で識別子が変わる");
assert.equal((await resolve(previousVehicleQr)).response.status, 404, "車両の旧QRは再発行後に無効になる");
assert.equal((await resolve(rotatedVehicle.qrCode)).response.status, 200, "車両の新QRは再発行後に利用できる");

const post = async (path, input, requestOrigin = origin) => {
  const response = await fetch(`${appUrl}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify(input),
  });
  return { status: response.status, body: await response.json() };
};
const readDashboard = async () => {
  const response = await fetch(`${appUrl}/api/dashboard`);
  assert.equal(response.status, 200);
  return response.json();
};
const testVehicle = vehicleDashboard.vehicles.find((item) => item.active && item.status === "AVAILABLE" && item.parkingSpotId);
assert.ok(testVehicle, "出庫テスト用の駐車中車両がある");
const setFuel = await post("/api/dashboard", {
  action: "setFuelLevel", operationId: crypto.randomUUID(), vehicleId: testVehicle.id,
  version: testVehicle.version, fuelLevel: 6, // 3/8
});
assert.equal(setFuel.status, 200, JSON.stringify(setFuel.body));
const operation = { action: "start", operationId: crypto.randomUUID(), employeeId: employee.id, vehicleId: testVehicle.id, minutes: 60 };
const start = await post("/api/dashboard", operation);
assert.equal(start.status, 200, JSON.stringify(start.body));
assert.ok(start.body.receiptTripId);
const replay = await post("/api/dashboard", operation);
assert.equal(replay.status, 200);
assert.equal(replay.body.receiptTripId, start.body.receiptTripId, "再送で同じ利用のレシートを取得できる");
assert.equal((await post("/api/trips/receipt", { tripId: start.body.receiptTripId }, "http://evil.example")).status, 403);
const receipt = await post("/api/trips/receipt", { tripId: start.body.receiptTripId });
assert.equal(receipt.status, 200);
assert.notEqual(receipt.body.token, operation.operationId);
assert.equal(receipt.body.suggestRefuel, true, "3/8はレシートに給油のお願いを載せる");
assert.equal(receipt.body.plateNumber, testVehicle.plateNumber);
assert.equal((Date.parse(receipt.body.plannedEnd) - Date.parse(receipt.body.actualStart)) / 60000, 60);
const receiptQr = `FLEETFLOW:R:${receipt.body.token.toUpperCase()}`;
assert.deepEqual((await resolve(receiptQr)).body, { kind: "returnTrip", id: start.body.receiptTripId });

const returnStarted = async (tripId) => {
  const active = await readDashboard();
  const trip = active.trips.find((row) => row.id === tripId);
  assert.equal(trip?.hasReturnReceipt, true);
  assert.equal("returnQrToken" in trip, false);
  const result = await post("/api/dashboard", {
    action: "end", operationId: crypto.randomUUID(),
    tripId, tripVersion: trip.version, vehicleId: testVehicle.id, vehicleVersion: trip.vehicle.version,
    spotId: testVehicle.parkingSpotId,
    fuelLevel: 2, // 1/2
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
};
await returnStarted(start.body.receiptTripId);
assert.equal((await resolve(receiptQr)).response.status, 409, "返却済みのレシートは無効になる");
assert.equal((await post("/api/trips/receipt", { tripId: start.body.receiptTripId })).status, 409);

const nextStart = await post("/api/dashboard", { ...operation, operationId: crypto.randomUUID() });
assert.equal(nextStart.status, 200, JSON.stringify(nextStart.body));
assert.notEqual(nextStart.body.receiptTripId, start.body.receiptTripId);
const nextReceipt = await post("/api/trips/receipt", { tripId: nextStart.body.receiptTripId });
assert.equal(nextReceipt.status, 200);
assert.equal(nextReceipt.body.suggestRefuel, false, "1/2はレシートに給油のお願いを載せない");
assert.equal((await resolve(receiptQr)).response.status, 409, "同じ車両の次の利用にも旧レシートは使えない");
await returnStarted(nextStart.body.receiptTripId);

const mailStatus = await fetch(`${appUrl}/api/qr/email`);
assert.equal(mailStatus.status, 200);
const mailConfiguration = await mailStatus.json();
assert.equal(typeof mailConfiguration.configured, "boolean", "SMTP設定状態を取得できる");
const crossOriginMail = await fetch(`${appUrl}/api/qr/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://evil.example" }, body: JSON.stringify({ employeeIds: [employee.id] }) });
assert.equal(crossOriginMail.status, 403, "別Originからのメール送信を拒否する");
if (!mailConfiguration.configured) {
  const unavailableMail = await fetch(`${appUrl}/api/qr/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ employeeIds: [employee.id] }) });
  assert.equal(unavailableMail.status, 503, "SMTP未設定時は送信せず案内する");
}

console.log("QR integration passed: employee, vehicle, SVG, rotation, return receipt, stale receipt rejection, mail status and cross-origin rejection");
