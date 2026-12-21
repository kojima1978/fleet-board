import assert from "node:assert/strict";
import { scannerSetupFilename } from "../lib/scanner-setup";
import { requestPublicOrigin } from "../lib/request-security";

for (const origin of ["http://192.168.0.134:3035", "http://192.168.0.246:3035", "http://localhost:3035", "https://fleetflow.example"]) {
  const filename = scannerSetupFilename(origin);
  assert.match(filename, /^FleetFlow-Setup-[A-Za-z0-9_-]+\.exe$/);
  const encoded = filename.slice("FleetFlow-Setup-".length, -4);
  assert.equal(Buffer.from(encoded, "base64url").toString(), origin, "installer must receive the exact server origin without manual input");
  assert.ok(filename.length < 255);
}
assert.throws(() => scannerSetupFilename("file:///tmp/setup"));
assert.throws(() => scannerSetupFilename("http://user:password@example.com"));

const previousTrustProxy = process.env.FLEETFLOW_TRUST_PROXY;
try {
  const request = new Request("http://app:3000/api/scanner/setup", {
    headers: { Host: "app:3000", "X-Forwarded-Host": "fleetflow.example", "X-Forwarded-Proto": "https" },
  });
  process.env.FLEETFLOW_TRUST_PROXY = "true";
  assert.equal(scannerSetupFilename(requestPublicOrigin(request)!), scannerSetupFilename("https://fleetflow.example"));

  process.env.FLEETFLOW_TRUST_PROXY = "false";
  assert.equal(scannerSetupFilename(requestPublicOrigin(request)!), scannerSetupFilename("http://app:3000"));
} finally {
  if (previousTrustProxy === undefined) delete process.env.FLEETFLOW_TRUST_PROXY;
  else process.env.FLEETFLOW_TRUST_PROXY = previousTrustProxy;
}

console.log("Scanner setup tests passed: exact LAN/localhost/HTTPS Origins, safe filenames and invalid URL rejection");
