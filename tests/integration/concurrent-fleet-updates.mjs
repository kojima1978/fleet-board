import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { freeRecordCodes } from "./record-codes.mjs";

const database = new URL(process.env.DATABASE_URL ?? "");
if (database.hostname !== "fleetflow-concurrency-db" || database.pathname !== "/fleet_concurrency_test") {
  throw new Error("This test requires its disposable Docker database.");
}

const client = new pg.Client({ connectionString: database.href });
const appUrl = "http://127.0.0.1:3000";
const rounds = 5;

async function post(body) {
  const response = await fetch(`${appUrl}/api/dashboard`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: appUrl },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return { status: response.status, body: await response.json() };
}

async function race(lockKey, bodies) {
  await client.query("SELECT pg_advisory_lock(hashtext($1))", [lockKey]);
  const pending = Promise.all(bodies.map(post));
  pending.catch(() => {});
  let waiting;
  try {
    const deadline = Date.now() + 3500;
    do {
      const result = await client.query(`
        SELECT count(*)::int AS count FROM pg_locks
        WHERE locktype = 'advisory' AND NOT granted AND objsubid = 1
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND objid::bigint = (hashtext($1)::bigint & 4294967295)
          AND classid::bigint = CASE WHEN hashtext($1) < 0 THEN 4294967295 ELSE 0 END
      `, [lockKey]);
      waiting = result.rows[0].count;
      if (waiting === bodies.length) break;
      await delay(25);
    } while (Date.now() < deadline);
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", [lockKey]);
  }
  const results = await pending;
  assert.equal(waiting, bodies.length, `All requests must overlap in PostgreSQL: ${JSON.stringify(results)}`);
  return results;
}

async function createFixture() {
  const departmentId = randomUUID();
  const spotId = randomUUID();
  const spotCode = `T-${spotId}`;
  const employeeCodes = await freeRecordCodes(client, "EmployeeNumber", "V", 3);
  const vehicleCodes = await freeRecordCodes(client, "VehicleNumber", "V", 3);
  await client.query('INSERT INTO "Department" (id,name,"updatedAt") VALUES ($1,$1,now())', [departmentId]);
  await client.query('INSERT INTO "ParkingSpot" (id,code,x,y,width,height,orientation) VALUES ($1,$2,0,0,5,5,\'horizontal\')', [spotId, spotCode]);

  const people = [];
  for (const [index, employeeCode] of employeeCodes.entries()) {
    const employeeId = randomUUID();
    const vehicleId = randomUUID();
    const employeeNumberId = randomUUID();
    const vehicleNumberId = randomUUID();
    await client.query('INSERT INTO "EmployeeNumber" (id,code,"updatedAt") VALUES ($1,$2,now())', [employeeNumberId, employeeCode]);
    await client.query('INSERT INTO "Employee" (id,"employeeNumberId","departmentId",name,"qrToken","updatedAt") VALUES ($1,$2,$3,$4,$1,now())', [employeeId, employeeNumberId, departmentId, `競合テスト社員${index + 1}`]);
    await client.query('INSERT INTO "VehicleNumber" (id,code,"updatedAt") VALUES ($1,$2,now())', [vehicleNumberId, vehicleCodes[index]]);
    await client.query('INSERT INTO "Vehicle" (id,"vehicleNumberId",name,"plateNumber","qrToken","updatedAt") VALUES ($1,$2,$3,$1,$1,now())', [vehicleId, vehicleNumberId, `競合テスト車${index + 1}`]);
    people.push({ employeeId, vehicleId });
  }
  return { people, spotId, spotCode };
}

async function verifyWinner(bodies, results, conflictMessage) {
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 400, 400], JSON.stringify(results));
  for (const result of results.filter(({ status }) => status !== 200)) {
    assert.match(result.body.message, conflictMessage);
  }
  const winner = bodies[results.findIndex(({ status }) => status === 200)];
  const logs = await client.query('SELECT "operationId" FROM "AuditLog" WHERE "operationId" = ANY($1)', [bodies.map(({ operationId }) => operationId)]);
  assert.deepEqual(logs.rows, [{ operationId: winner.operationId }]);
  return winner;
}

async function verifyCancelledReservationStaysCancelled() {
  const { people: [{ employeeId, vehicleId }], spotId } = await createFixture();
  await client.query('UPDATE "Vehicle" SET "parkingSpotId" = $1 WHERE id = $2', [spotId, vehicleId]);
  const actor = { actorEmployeeId: employeeId };
  const reserve = {
    ...actor, action: "reserve", employeeId, vehicleId,
    plannedStart: new Date(Date.now() + 2 * 60_000).toISOString(), minutes: 60,
  };
  const start = { ...actor, action: "start", employeeId, vehicleId, minutes: 60 };
  const reserved = await post({
    ...reserve, operationId: randomUUID(),
  });
  assert.equal(reserved.status, 200, JSON.stringify(reserved.body));
  const trip = (await client.query('SELECT id, version FROM "Trip" WHERE "vehicleId" = $1', [vehicleId])).rows[0];
  const { pid } = (await client.query("SELECT pg_backend_pid() AS pid")).rows[0];
  const startId = randomUUID();
  const cancelId = randomUUID();
  const observer = new pg.Client({ connectionString: database.href });
  await observer.connect();
  let pending;
  try {
    await client.query("BEGIN");
    try {
      // Start must read the reservation before cancellation, then block on the vehicle update.
      await client.query('SELECT id FROM "Vehicle" WHERE id = $1 FOR UPDATE', [vehicleId]);
      pending = post({ ...start, operationId: startId })
        .catch((error) => ({ error }));
      const deadline = Date.now() + 3000;
      let waiting = false;
      do {
        const blockers = await observer.query(
          "SELECT query FROM pg_stat_activity WHERE datname = current_database() AND $1 = ANY(pg_blocking_pids(pid))",
          [pid],
        );
        waiting = blockers.rows.some(({ query }) => /UPDATE.+"Vehicle"/i.test(query));
        if (!waiting) await delay(25);
      } while (!waiting && Date.now() < deadline);
      assert.ok(waiting, "利用開始が車両の更新待ちになっていません");
      const cancelled = await post({ ...actor, action: "cancelTrip", operationId: cancelId, tripId: trip.id, version: trip.version });
      assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    } finally {
      await client.query("ROLLBACK");
    }
  } finally {
    await observer.end();
  }
  const started = await pending;
  assert.equal(started.status, 409, JSON.stringify(started));
  assert.match(started.body.message, /他のユーザーが先に更新しました/);
  const trips = await client.query('SELECT id, status, version, "actualStart", "snapshotCapturedAt" FROM "Trip" WHERE "vehicleId" = $1', [vehicleId]);
  assert.deepEqual(trips.rows, [{ id: trip.id, status: "CANCELLED", version: trip.version + 1, actualStart: null, snapshotCapturedAt: null }]);
  const vehicle = await client.query('SELECT status, version, "parkingSpotId" FROM "Vehicle" WHERE id = $1', [vehicleId]);
  assert.deepEqual(vehicle.rows, [{ status: "AVAILABLE", version: 1, parkingSpotId: spotId }]);
  const logs = await client.query('SELECT "operationId" FROM "AuditLog" WHERE "operationId" = ANY($1)', [[startId, cancelId]]);
  assert.deepEqual(logs.rows, [{ operationId: cancelId }]);
  console.log("Cancellation vs start: cancellation 200, start 409; reservation stays cancelled and vehicle stays parked");

  const replacement = await post({ ...reserve, operationId: randomUUID() });
  assert.equal(replacement.status, 200, JSON.stringify(replacement.body));
  const nextTrip = (await client.query('SELECT id, version FROM "Trip" WHERE "vehicleId" = $1 AND status = \'RESERVED\'', [vehicleId])).rows[0];
  const confirmedStart = await post({ ...start, operationId: randomUUID() });
  assert.equal(confirmedStart.status, 200, JSON.stringify(confirmedStart.body));
  const staleCancel = await post({ ...actor, action: "cancelTrip", operationId: randomUUID(), tripId: nextTrip.id, version: nextTrip.version });
  assert.equal(staleCancel.status, 400, JSON.stringify(staleCancel.body));
  const inUse = await client.query('SELECT id FROM "Trip" WHERE "vehicleId" = $1 AND status = \'IN_USE\'', [vehicleId]);
  assert.deepEqual(inUse.rows, [{ id: nextTrip.id }]);
  console.log("Start before cancellation: the existing reservation converts to an active trip and stale cancellation is rejected");
}

await client.connect();
try {
  await verifyCancelledReservationStaysCancelled();
  for (let round = 1; round <= rounds; round += 1) {
    const { people, spotId, spotCode } = await createFixture();
    const targetVehicleId = people[0].vehicleId;
    const plannedStart = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    const reservations = people.map(({ employeeId }) => ({
      action: "reserve", operationId: randomUUID(), actorEmployeeId: employeeId,
      employeeId, vehicleId: targetVehicleId, plannedStart, minutes: 60,
    }));
    const reserveResults = await race(`fleet-vehicle:${targetVehicleId}`, reservations);
    const reservationWinner = await verifyWinner(reservations, reserveResults, /指定時間に利用予定があります/);
    const reserved = await client.query('SELECT "employeeId" FROM "Trip" WHERE "vehicleId" = $1 AND status = \'RESERVED\'', [targetVehicleId]);
    assert.deepEqual(reserved.rows, [{ employeeId: reservationWinner.employeeId }]);

    const returns = [];
    for (const { employeeId, vehicleId } of people) {
      const started = await post({ action: "start", operationId: randomUUID(), actorEmployeeId: employeeId, employeeId, vehicleId, minutes: 60 });
      assert.equal(started.status, 200, JSON.stringify(started.body));
      const current = await client.query(`
        SELECT t.id AS "tripId", t.version AS "tripVersion", v.version AS "vehicleVersion"
        FROM "Trip" t JOIN "Vehicle" v ON v.id = t."vehicleId"
        WHERE v.id = $1 AND t.status = 'IN_USE'
      `, [vehicleId]);
      assert.equal(current.rowCount, 1);
      returns.push({ action: "end", operationId: randomUUID(), actorEmployeeId: employeeId, vehicleId, spotId, fuelLevel: 1, ...current.rows[0] });
    }
    const returnResults = await race(`fleet-spot:${spotId}`, returns);
    const returnWinner = await verifyWinner(returns, returnResults, /区画.+は使用中です/);
    const parked = await client.query('SELECT id FROM "Vehicle" WHERE "parkingSpotId" = $1', [spotId]);
    assert.deepEqual(parked.rows, [{ id: returnWinner.vehicleId }]);
    const states = await client.query(`
      SELECT t.id, t.status, t."returnSpotCode", t."returnFuelLevel", v.status AS "vehicleStatus"
      FROM "Trip" t JOIN "Vehicle" v ON v.id = t."vehicleId" WHERE t.id = ANY($1)
    `, [returns.map(({ tripId }) => tripId)]);
    assert.equal(states.rowCount, 3);
    for (const state of states.rows) {
      const won = state.id === returnWinner.tripId;
      assert.deepEqual(state, {
        id: state.id,
        status: won ? "COMPLETED" : "IN_USE",
        returnSpotCode: won ? spotCode : null,
        returnFuelLevel: won ? 1 : null,
        vehicleStatus: won ? "AVAILABLE" : "IN_USE",
      });
    }
    console.log(`Round ${round}: reservations ${reserveResults.map(({ status }) => status).join("/")} (1 reservation); returns ${returnResults.map(({ status }) => status).join("/")} (1 vehicle parked, 2 still in use)`);
  }
} finally {
  await client.end();
}
