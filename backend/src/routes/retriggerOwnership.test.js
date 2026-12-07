const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { sameEmail } = require("../lib/requestUser");

const source = fs.readFileSync(require.resolve("./webhook.routes"), "utf8");
const retriggerSource = source.slice(source.indexOf('router.post("/retrigger/'), source.indexOf('router.get("/instagram"'));

// Runs only the retrigger handler; any attempt to reach Instagram fails the test.
async function retrigger({ user, body, pro = true }) {
  let handler, lookups = 0;
  vm.runInNewContext(retriggerSource, {
    console: { error() {} }, sameEmail,
    getRequestUser: async () => user,
    ownerIsPro: async () => pro,
    router: { post: (_, fn) => { handler = fn; } },
    supabase: { from() { const q = {
      select() { return q; }, eq() { return q; },
      maybeSingle: async () => { lookups++; return { data: { id: "auto", user_email: "owner@example.com", is_active: true, media_id: "post" } }; },
    }; return q; } },
    getAccountForMedia: async () => { throw new Error("must not reach Instagram"); },
  });
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ params: { automationId: "auto" }, body }, res);
  return { res, lookups };
}

test("retrigger rejects signed-out requests even with the owner's email in the body", async () => {
  const { res, lookups } = await retrigger({ user: null, body: { userEmail: "owner@example.com" } });
  assert.equal(res.code, 401);
  assert.equal(lookups, 0);
});

test("retrigger rejects a signed-in user who does not own the automation", async () => {
  const { res } = await retrigger({ user: { id: "x", email: "attacker@example.com" }, body: { userEmail: "owner@example.com" } });
  assert.equal(res.code, 403);
});

test("retrigger is Pro only: free owners get PRO_REQUIRED before Instagram is touched", async () => {
  const { res } = await retrigger({ user: { id: "o", email: "owner@example.com" }, body: {}, pro: false });
  assert.equal(res.code, 403);
  assert.equal(res.body.code, "PRO_REQUIRED");
});
