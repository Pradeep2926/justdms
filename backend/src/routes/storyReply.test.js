const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const inboundTrigger = require("../lib/inboundTrigger");

const source = fs.readFileSync(require.resolve("./webhook.routes"), "utf8");
const handlerSource = source.slice(source.indexOf("function dmAutomationMatches("), source.indexOf("async function processWebhook("));

// Runs the real inbound-message handler against stubbed storage and sending.
async function receive(message, automations, overrides = {}) {
  const sent = [], events = [], steps = [], upsertedFrom = [];
  let requestedTypes = null;
  const query = {
    select() { return query; }, eq() { return query; },
    in(_, types) { requestedTypes = types; return query; },
    order: async () => ({ data: automations.filter((rule) => requestedTypes.includes(rule.trigger_type)), error: null }),
  };
  const context = {
    ...inboundTrigger, console: { warn() {} },
    supabase: { from: () => query },
    getAccountForMessagingOwner: async () => ({ id: "acct", user_email: "owner@example.com" }),
    findInteraction: async () => null,
    upsertInteraction: async (existing, fields) => {
      if (fields.current_step) { steps.push(fields.current_step); upsertedFrom.push(existing?.id ?? null); }
      return { id: "int", ...fields };
    },
    saveAutomationEvent: async (event) => { events.push(event.eventType); },
    sendResource: async ({ automation }) => { sent.push(automation.id); },
    checkFollowStatus: async () => ({ status: "following" }),
    sendFollowPrompt: async () => {},
    findPendingLeadInteraction: async () => null,
    ...overrides,
  };
  const processInboundMessage = vm.runInNewContext(`${handlerSource}\nprocessInboundMessage`, context);
  const outcome = await processInboundMessage({ messaging: { sender: { id: "fan" }, recipient: { id: "owner-ig" }, message } });
  return { outcome, sent, events, steps, upsertedFrom, requestedTypes };
}

const story = (text) => ({ mid: "m1", text, reply_to: { story: { id: "s1", url: "https://example.com/s1" } } });
const storyRule = { id: "story", trigger_type: "story_reply", trigger_value: "any", follow_required: false };
const dmRule = { id: "dm", trigger_type: "dm_keyword", trigger_value: "link", follow_required: false };

test("a story reply sends the story automation's DM", async () => {
  const r = await receive(story("love this 🔥"), [dmRule, storyRule]);
  assert.deepEqual(r.requestedTypes, ["story_reply", "comment", "dm_keyword"]);
  assert.deepEqual(r.sent, ["story"]);
  assert.deepEqual(r.events, ["story_reply_matched"]);
  assert.deepEqual(r.steps, ["story_reply_received"]);
});

test("a plain DM ignores story automations and keeps the DM keyword flow", async () => {
  const r = await receive({ mid: "m2", text: "link" }, [storyRule, dmRule]);
  assert.deepEqual(r.requestedTypes, ["dm_keyword"]);
  assert.deepEqual(r.sent, ["dm"]);
  assert.deepEqual(r.events, ["dm_trigger_matched"]);
});

test("a story reply with no matching automation is skipped with a clear reason", async () => {
  const r = await receive(story("price?"), [dmRule]);
  assert.deepEqual(r.sent, []);
  assert.equal(r.outcome.reason, "no_story_reply_match");
});

test("a reel automation with story replies on sends its resource without the follow gate", async () => {
  let followChecked = false;
  const reel = { id: "reel", trigger_type: "comment", story_reply_enabled: true, trigger_value: "link", follow_required: true, media_id: "reel-1" };
  const r = await receive(story("LINK"), [reel], { checkFollowStatus: async () => { followChecked = true; return { status: "not_following" }; } });
  assert.deepEqual(r.sent, ["reel"]);
  assert.deepEqual(r.events, ["story_reply_matched"]);
  assert.equal(followChecked, false);
});

test("a story reply does not overwrite the person's earlier comment interaction", async () => {
  const reel = { id: "reel", trigger_type: "comment", story_reply_enabled: true, trigger_value: "link", follow_required: false };
  const r = await receive(story("link"), [reel], { findInteraction: async () => ({ id: "comment-int", comment_id: "c1" }) });
  assert.deepEqual(r.upsertedFrom, [null]);
});
