const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const leadCapture = require("../lib/leadCapture");
const inboundTrigger = require("../lib/inboundTrigger");

const source = fs.readFileSync(require.resolve("./webhook.routes"), "utf8");
const flowSource = source.slice(source.indexOf("async function askLeadQuestion("), source.indexOf("async function processWebhook("));
const sendResourceGate = source.slice(source.indexOf("async function sendResource("), source.indexOf("  if (interaction.resource_delivered_at) {", source.indexOf("async function sendResource(")))
  + "  return { delivered: true };\n}";

const automation = {
  id: "auto", is_active: true, trigger_type: "comment",
  lead_capture: { enabled: true, fields: ["name", "email"], intro: "Two quick questions 🙂" },
};

function harness(interactionRow) {
  const messages = [], events = [], resources = [];
  let row = { ...interactionRow };
  const query = (table) => {
    const q = {
      select() { return q; }, eq() { return q; }, in() { return q; },
      maybeSingle: async () => ({ data: table === "automations" ? automation : null }),
      then(resolve) { return Promise.resolve({ data: table === "automation_interactions" ? [row] : [] }).then(resolve); },
      order: async () => ({ data: [], error: null }),
    };
    return q;
  };
  const context = {
    ...inboundTrigger, leadCapture, console: { warn() {}, log() {} }, Date,
    supabase: { from: query },
    getAccountForMessagingOwner: async () => ({ id: "acct", user_email: "owner@x.in" }),
    sendInstagramMessage: async ({ text }) => { messages.push(text); },
    saveAutomationEvent: async (event) => { events.push(event.eventType); },
    upsertInteraction: async (existing, fields) => { row = { ...row, ...fields, updated_at: new Date().toISOString() }; return row; },
    sendResource: async ({ interaction }) => { resources.push(interaction.lead_data); },
    findInteraction: async () => null,
    checkFollowStatus: async () => ({ status: "following" }),
    sendFollowPrompt: async () => {},
  };
  const receive = vm.runInNewContext(`${flowSource}\nprocessInboundMessage`, context);
  const say = (text) => receive({ messaging: { sender: { id: "fan" }, recipient: { id: "owner-ig" }, message: { mid: "m", text } } });
  return { say, messages, events, resources, row: () => row, context };
}

const waitingFor = (field, extra = {}) => ({
  id: "int", automation_id: "auto", connected_account_id: "acct", instagram_sender_id: "fan",
  current_step: `collecting_lead_${field}`, updated_at: new Date().toISOString(), lead_data: {}, raw_context: {}, ...extra,
});

test("before sending the resource, the first question is asked with the intro", async () => {
  const asked = [];
  const ctx = { leadCapture, askLeadQuestion: async (args) => { asked.push(args); return "asked"; } };
  const sendResource = vm.runInNewContext(`${sendResourceGate}\nsendResource`, ctx);
  const out = await sendResource({ account: {}, automation, interaction: { id: "int", lead_data: null } });
  assert.equal(out, "asked");
  assert.equal(asked[0].field, "name");
  assert.equal(asked[0].prefix, "Two quick questions 🙂");

  const later = await sendResource({ account: {}, automation, interaction: { id: "int", lead_data: { name: "Riya", email: "r@x.in" } } });
  assert.equal(later.delivered, true);
  const noLead = await sendResource({ account: {}, automation: { id: "a" }, interaction: { id: "int" } });
  assert.equal(noLead.delivered, true);
});

test("answers are saved, the next question is asked, then the resource is sent", async () => {
  const h = harness(waitingFor("name"));
  await h.say("Riya");
  assert.equal(h.row().lead_data.name, "Riya");
  assert.equal(h.row().current_step, "collecting_lead_email");
  assert.match(h.messages.at(-1), /email/i);

  await h.say("riya@gmail.com");
  assert.equal(h.row().lead_data.email, "riya@gmail.com");
  assert.equal(h.row().current_step, "lead_captured");
  assert.deepEqual(h.resources.length, 1);
  assert.ok(h.events.includes("lead_captured"));
});

test("an invalid answer is re-asked, and after 3 tries the question is skipped", async () => {
  const h = harness(waitingFor("email", { lead_data: { name: "Riya" } }));
  await h.say("not an email");
  assert.match(h.messages.at(-1), /doesn't look like an email/);
  assert.equal(h.row().current_step, "collecting_lead_email");
  assert.equal(h.resources.length, 0);
  await h.say("still no");
  await h.say("nope");
  assert.equal(h.row().lead_data.email_skipped, true);
  assert.equal(h.resources.length, 1);
});

test("an old question past Instagram's 24-hour window is ignored", async () => {
  const h = harness(waitingFor("name", { updated_at: "2020-01-01T00:00:00Z" }));
  const out = await h.say("Riya");
  assert.equal(h.messages.length, 0);
  assert.notEqual(out?.reason, "lead_question_sent");
});

test("the first question after a comment is sent as a reply to that comment", async () => {
  const ask = source.slice(source.indexOf("async function askLeadQuestion("), source.indexOf("// The newest interaction of this person"));
  const calls = [];
  const ctx = {
    leadCapture,
    sendOpeningDirectMessage: async (args) => { calls.push(["comment", args.commentId, args.text]); },
    sendInstagramMessage: async (args) => { calls.push(["dm", args.recipient.id, args.text]); },
    saveAutomationEvent: async () => {},
    upsertInteraction: async (row, fields) => ({ ...row, ...fields }),
    Date,
  };
  const askLeadQuestion = vm.runInNewContext(`${ask}\naskLeadQuestion`, ctx);
  const first = await askLeadQuestion({ account: {}, automation, field: "name", prefix: "Hi!",
    interaction: { id: "i", comment_id: "c1", instagram_sender_id: "fan" } });
  assert.deepEqual(calls[0].slice(0, 2), ["comment", "c1"]);
  assert.match(calls[0][2], /^Hi!\n\n/);
  assert.ok(first.opening_dm_sent_at);

  await askLeadQuestion({ account: {}, automation, field: "email", interaction: first });
  assert.deepEqual(calls[1].slice(0, 2), ["dm", "fan"]);
});

test("Collect leads replaces the opening DM in the comment flow", () => {
  assert.match(source, /automation\.opening_dm_enabled !== false && !leadCapture\.leadCaptureEnabled\(automation\)/);
});
