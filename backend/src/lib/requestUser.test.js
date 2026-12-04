const test = require("node:test");
const assert = require("node:assert/strict");
const { devHeaderAuthEnabled, devHeaderUser, sameEmail } = require("./requestUser");

const req = { headers: { "x-user-email": "creator@example.test", "x-user-id": "user-1" } };

test("header sign-in is off unless explicitly enabled", () => {
  assert.equal(devHeaderAuthEnabled({}), false);
  assert.equal(devHeaderAuthEnabled({ NODE_ENV: "development" }), false);
  assert.equal(devHeaderUser(req, "fallback", {}), null);
});

test("header sign-in never works in production, even when enabled", () => {
  const env = { ALLOW_DEV_HEADER_AUTH: "true", NODE_ENV: "production" };
  assert.equal(devHeaderAuthEnabled(env), false);
  assert.equal(devHeaderUser(req, "fallback", env), null);
});

test("header sign-in works locally when enabled", () => {
  const env = { ALLOW_DEV_HEADER_AUTH: "true" };
  assert.deepEqual(devHeaderUser(req, "fallback", env), { id: "user-1", email: "creator@example.test" });
  assert.deepEqual(devHeaderUser({ headers: { "x-user-email": "a@b.test" } }, "fallback", env), { id: "fallback", email: "a@b.test" });
  assert.equal(devHeaderUser({ headers: {} }, "fallback", env), null);
});

test("sameEmail ignores case and spaces but rejects blanks", () => {
  assert.equal(sameEmail("Creator@Example.test ", "creator@example.test"), true);
  assert.equal(sameEmail("a@b.test", "c@d.test"), false);
  assert.equal(sameEmail("", ""), false);
  assert.equal(sameEmail(undefined, undefined), false);
});
