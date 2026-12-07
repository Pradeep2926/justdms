const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { createContactsRouter, buildContacts, csvCell } = require("./contacts.routes");

function fakeDb(tables) {
  return {
    from(table) {
      const filters = [];
      const q = {
        select() { return q; },
        eq(col, val) { filters.push((r) => r[col] === val); return q; },
        in(col, vals) { filters.push((r) => vals.includes(r[col])); return q; },
        maybeSingle() { return Promise.resolve({ data: run()[0] || null, error: null }); },
        then(resolve) { return Promise.resolve({ data: run(), error: null }).then(resolve); },
      };
      const run = () => (tables[table] || []).filter((r) => filters.every((f) => f(r)));
      return q;
    },
  };
}

const now = new Date("2026-12-07T00:00:00Z");
const tables = {
  automations: [
    { id: "a1", name: "Accenture", user_email: "pro@test.in" },
    { id: "a2", name: "Infosys", user_email: "pro@test.in" },
    { id: "x1", name: "Other", user_email: "someone@else.in" },
  ],
  automation_interactions: [
    { id: "i1", automation_id: "a1", instagram_sender_id: "s1", instagram_username: "riya", follow_status: "following", resource_delivery_status: "delivered", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
    { id: "i2", automation_id: "a2", instagram_sender_id: "s1", instagram_username: "riya", follow_status: "unknown", created_at: "2026-12-03T00:00:00Z", updated_at: "2026-12-03T00:00:00Z" },
    { id: "i3", automation_id: "a2", instagram_sender_id: "s1", instagram_username: "riya", follow_status: "unknown", lead_data: { name: "Riya", email: "riya@gmail.com" }, created_at: "2026-12-04T00:00:00Z", updated_at: "2026-12-04T00:00:00Z" },
    { id: "i4", automation_id: "a1", instagram_sender_id: "s2", instagram_username: "=cmd", follow_status: "not_following", created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z" },
    { id: "i5", automation_id: "x1", instagram_sender_id: "s9", instagram_username: "stranger", follow_status: "following", created_at: "2026-12-01T00:00:00Z" },
  ],
  automation_events: [
    { id: "e1", automation_id: "a1", instagram_sender_id: "s2", event_type: "button_clicked", created_at: "2026-10-02T00:00:00Z" },
    { id: "e2", automation_id: "a1", instagram_sender_id: "s1", event_type: "opening_dm_sent", created_at: "2026-12-01T00:00:00Z" },
  ],
};

async function start(isPro = async () => true) {
  const app = express();
  app.use("/contacts", createContactsRouter({
    db: fakeDb(tables),
    getUser: async (req) => (req.headers["x-test-user"] ? { email: req.headers["x-test-user"] } : null),
    isPro,
    now: () => now,
  }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/contacts`;
  const get = async (path, user = "pro@test.in") => {
    const res = await fetch(base + path, { headers: user ? { "x-test-user": user } : {} });
    const type = res.headers.get("content-type") || "";
    return { status: res.status, body: type.includes("json") ? await res.json() : await res.text() };
  };
  return { get, close: () => server.close() };
}

test("one contact per person, merged across automations, only the creator's own", () => {
  const contacts = buildContacts({ automations: tables.automations.slice(0, 2), interactions: tables.automation_interactions.slice(0, 4), clicks: [tables.automation_events[0]] });
  assert.equal(contacts.length, 2);
  const riya = contacts.find((c) => c.username === "riya");
  assert.equal(riya.engagements, 3);
  assert.equal(riya.following, true);
  assert.equal(riya.received_resource, true);
  assert.equal(riya.first_source, "Accenture");
  assert.deepEqual(riya.sources.sort(), ["Accenture", "Infosys"]);
  assert.equal(riya.hot_lead, true);
  assert.equal(contacts.find((c) => c.id === "s2").clicks, 1);
});

test("contacts API: Pro only, scoped to the signed-in creator, with segments", async () => {
  const { get, close } = await start(async (email) => email === "pro@test.in");
  try {
    assert.equal((await get("/", null)).status, 401);
    const free = await get("/", "free@test.in");
    assert.equal(free.status, 403);
    assert.equal(free.body.code, "PRO_REQUIRED");

    const all = await get("/");
    assert.equal(all.status, 200);
    assert.equal(all.body.total, 2);
    assert.ok(!all.body.contacts.some((c) => c.username === "stranger"));
    assert.equal(all.body.summary.followers, 1);
    assert.equal(all.body.summary.new_followers, 1);
    assert.equal(all.body.summary.hot_leads, 1);

    assert.deepEqual((await get("/?segment=clicked_not_following")).body.contacts.map((c) => c.id), ["s2"]);
    assert.deepEqual((await get("/?search=@riy")).body.contacts.map((c) => c.username), ["riya"]);
    assert.deepEqual((await get("/?source=Infosys")).body.contacts.map((c) => c.username), ["riya"]);
  } finally { close(); }
});

test("CSV export escapes formula-like values", async () => {
  assert.equal(csvCell("=cmd"), "'=cmd");
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  const { get, close } = await start();
  try {
    const csv = await get("/export.csv");
    assert.equal(csv.status, 200);
    assert.match(csv.body, /^Username,Name,Email,Phone,Profile/);
    assert.match(csv.body, /\n'=cmd,/);
    assert.match(csv.body, /\nriya,/);
    assert.doesNotMatch(csv.body, /stranger/);
  } finally { close(); }
});

test("lead answers show on the contact, in the Leads segment, search and CSV", async () => {
  const { get, close } = await start();
  try {
    const leads = await get("/?segment=leads");
    assert.equal(leads.body.total, 1);
    assert.equal(leads.body.contacts[0].email, "riya@gmail.com");
    assert.equal(leads.body.contacts[0].name, "Riya");
    assert.equal(leads.body.summary.leads, 1);
    assert.equal((await get("/?search=gmail")).body.total, 1);
    assert.match((await get("/export.csv")).body, /riya,Riya,riya@gmail.com,/);
  } finally { close(); }
});

test("contacts still load before the lead_data column exists", async () => {
  const app = require("express")();
  const db = fakeDb(tables);
  const realFrom = db.from.bind(db);
  db.from = (table) => {
    const q = realFrom(table);
    if (table !== "automation_interactions") return q;
    const realSelect = q.select;
    q.select = (cols) => {
      if (String(cols).includes("lead_data")) { q.then = (resolve) => Promise.resolve({ data: null, error: { message: "column automation_interactions.lead_data does not exist" } }).then(resolve); }
      return realSelect(cols);
    };
    return q;
  };
  app.use("/contacts", createContactsRouter({ db, getUser: async () => ({ email: "pro@test.in" }), isPro: async () => true, now: () => now }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/contacts/`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).total, 2);
  } finally { server.close(); }
});
