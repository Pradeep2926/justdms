const test = require("node:test");
const assert = require("node:assert/strict");
const lc = require("./leadCapture");

test("lead capture config keeps only known fields and needs at least one", () => {
  assert.deepEqual(lc.normalizeLeadCapture({ enabled: true, fields: ["email", "x", "name"] }).fields, ["name", "email"]);
  assert.equal(lc.normalizeLeadCapture({ enabled: true, fields: [] }).enabled, false);
  assert.equal(lc.normalizeLeadCapture(null).enabled, false);
});

test("asks fields in order and skips answered or skipped ones", () => {
  const automation = { lead_capture: { enabled: true, fields: ["name", "email", "phone"] } };
  assert.equal(lc.nextLeadField(automation, {}), "name");
  assert.equal(lc.nextLeadField(automation, { name: "Riya" }), "email");
  assert.equal(lc.nextLeadField(automation, { name: "Riya", email_skipped: true }), "phone");
  assert.equal(lc.nextLeadField(automation, { name: "Riya", email: "r@x.in", phone: "9876543210" }), null);
  assert.equal(lc.nextLeadField({ lead_capture: { enabled: false, fields: ["name"] } }, {}), null);
});

test("custom questions override defaults", () => {
  const automation = { lead_capture: { enabled: true, fields: ["name"], questions: { name: "Your name?" } } };
  assert.equal(lc.questionFor(automation, "name"), "Your name?");
  assert.match(lc.questionFor(automation, "email"), /email/);
});

test("validates answers", () => {
  assert.deepEqual(lc.validateLeadAnswer("email", " Riya@Gmail.com "), { ok: true, value: "riya@gmail.com" });
  assert.equal(lc.validateLeadAnswer("email", "riya at gmail").ok, false);
  assert.deepEqual(lc.validateLeadAnswer("phone", "+91 98765-43210"), { ok: true, value: "+919876543210" });
  assert.equal(lc.validateLeadAnswer("phone", "12345").ok, false);
  assert.deepEqual(lc.validateLeadAnswer("name", "  Riya   Sharma "), { ok: true, value: "Riya Sharma" });
  assert.equal(lc.validateLeadAnswer("name", "https://spam.link").ok, false);
  assert.equal(lc.validateLeadAnswer("name", "12345").ok, false);
});

test("answers only count within Instagram's 24-hour reply window", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  assert.equal(lc.isAnswerWindowOpen({ updated_at: "2026-12-07T00:00:00Z" }, now), true);
  assert.equal(lc.isAnswerWindowOpen({ updated_at: "2026-12-05T00:00:00Z" }, now), false);
  assert.equal(lc.fieldFromStep("collecting_lead_email"), "email");
  assert.equal(lc.fieldFromStep("collecting_lead_hack"), null);
});
