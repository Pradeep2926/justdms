const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createSignatureCheck, signatureMode, verifySignature } = require("./webhookSignature");

const body = Buffer.from(JSON.stringify({ object: "instagram", entry: [] }));
const sign = (secret, raw = body) => `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}`;
const quiet = { warn() {} };

function run(check, headers) {
  const calls = [];
  check({ rawBody: body, headers }, { sendStatus(code) { calls.push(code); } }, () => calls.push("next"));
  return calls;
}

test("accepts a signature from either app secret", () => {
  const secrets = ["instagram-secret", "facebook-secret"];
  assert.equal(verifySignature({ rawBody: body, header: sign("instagram-secret"), secrets }), "valid");
  assert.equal(verifySignature({ rawBody: body, header: sign("facebook-secret"), secrets }), "valid");
});

test("flags wrong, missing and unverifiable signatures", () => {
  const secrets = ["instagram-secret"];
  assert.equal(verifySignature({ rawBody: body, header: sign("other"), secrets }), "invalid");
  assert.equal(verifySignature({ rawBody: Buffer.from("tampered"), header: sign("instagram-secret"), secrets }), "invalid");
  assert.equal(verifySignature({ rawBody: body, header: "sha256=zz", secrets }), "invalid");
  assert.equal(verifySignature({ rawBody: body, header: undefined, secrets }), "missing");
  assert.equal(verifySignature({ rawBody: body, header: sign("x"), secrets: [] }), "no_secret");
  assert.equal(verifySignature({ rawBody: undefined, header: sign("x"), secrets }), "no_body");
});

test("defaults to log mode and treats unknown values as log", () => {
  assert.equal(signatureMode({}), "log");
  assert.equal(signatureMode({ WEBHOOK_SIGNATURE_MODE: "ENFORCE" }), "enforce");
  assert.equal(signatureMode({ WEBHOOK_SIGNATURE_MODE: "strict" }), "log");
});

test("log mode processes every event but records failures", () => {
  const check = createSignatureCheck({ env: { INSTAGRAM_APP_SECRET: "instagram-secret" }, logger: quiet });
  assert.deepEqual(run(check, { "x-hub-signature-256": sign("instagram-secret") }), ["next"]);
  assert.deepEqual(run(check, { "x-hub-signature-256": sign("forged") }), ["next"]);
  assert.deepEqual(run(check, {}), ["next"]);
  const stats = check.stats();
  assert.deepEqual([stats.mode, stats.counts.valid, stats.counts.invalid, stats.counts.missing, stats.rejected], ["log", 1, 1, 1, 0]);
  assert.equal(stats.last_failure.result, "missing");
});

test("enforce mode rejects bad signatures and passes good ones", () => {
  const check = createSignatureCheck({ env: { META_APP_SECRET: "facebook-secret", WEBHOOK_SIGNATURE_MODE: "enforce" }, logger: quiet });
  assert.deepEqual(run(check, { "x-hub-signature-256": sign("facebook-secret") }), ["next"]);
  assert.deepEqual(run(check, { "x-hub-signature-256": sign("forged") }), [401]);
  assert.equal(check.stats().rejected, 1);
});

test("off mode skips the check", () => {
  const check = createSignatureCheck({ env: { WEBHOOK_SIGNATURE_MODE: "off" }, logger: quiet });
  assert.deepEqual(run(check, {}), ["next"]);
  assert.equal(check.stats().counts.missing, 0);
});
