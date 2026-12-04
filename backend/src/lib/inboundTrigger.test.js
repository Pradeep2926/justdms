const test = require("node:test");
const assert = require("node:assert/strict");
const { inboundTriggerTypes, isStoryReply, normalizeStoryReplyMatch, normalizeTriggerType, pickInboundAutomation } = require("./inboundTrigger");

// Same keyword rule the webhook uses: "any" matches everything, otherwise exact.
const matches = (rule, text) => rule.trigger_value === "any" || String(text || "").trim().toLowerCase() === rule.trigger_value;
const storyReply = (text) => ({ text, reply_to: { story: { id: "story-1", url: "https://example.com/story" } } });
const plainDm = (text) => ({ text });

const storyAny = { id: "story-any", trigger_type: "story_reply", trigger_value: "any" };
const storyLink = { id: "story-link", trigger_type: "story_reply", trigger_value: "link" };
const dmLink = { id: "dm-link", trigger_type: "dm_keyword", trigger_value: "link" };
const commentLink = { id: "comment-link", trigger_type: "comment", trigger_value: "link" };

test("recognises story replies from the reply_to.story marker", () => {
  assert.equal(isStoryReply(storyReply("hi")), true);
  assert.equal(isStoryReply(plainDm("hi")), false);
  assert.equal(isStoryReply({ text: "hi", reply_to: { mid: "m1" } }), false);
  assert.deepEqual(inboundTriggerTypes(storyReply("hi")), ["story_reply", "comment", "dm_keyword"]);
  assert.deepEqual(inboundTriggerTypes(plainDm("hi")), ["dm_keyword"]);
});

test("a story reply starts a matching story automation", () => {
  assert.equal(pickInboundAutomation([dmLink, storyLink], { message: storyReply("LINK"), matches }).id, "story-link");
  assert.equal(pickInboundAutomation([storyAny], { message: storyReply("🔥"), matches }).id, "story-any");
});

test("a story reply still falls back to DM keywords, as before", () => {
  assert.equal(pickInboundAutomation([dmLink], { message: storyReply("link"), matches }).id, "dm-link");
  assert.equal(pickInboundAutomation([storyLink, dmLink], { message: storyReply("price"), matches }), null);
});

test("a plain DM never starts a story or comment automation", () => {
  assert.equal(pickInboundAutomation([storyAny, commentLink], { message: plainDm("link"), matches }), null);
  assert.equal(pickInboundAutomation([storyAny, dmLink], { message: plainDm("link"), matches }).id, "dm-link");
});

const reelAndStory = { id: "reel-and-story", trigger_type: "comment", story_reply_enabled: true, trigger_value: "link" };

test("a reel automation with story replies on answers any reply to any story by default", () => {
  assert.equal(pickInboundAutomation([dmLink, reelAndStory], { message: storyReply("Link"), matches }).id, "reel-and-story");
  assert.equal(pickInboundAutomation([reelAndStory], { message: storyReply("so cool 😍"), matches }).id, "reel-and-story");
});

test("in keywords mode a reel automation only answers story replies with its keywords", () => {
  const keywordsOnly = { ...reelAndStory, story_reply_match: "keywords" };
  assert.equal(pickInboundAutomation([keywordsOnly], { message: storyReply("LINK"), matches }).id, "reel-and-story");
  assert.equal(pickInboundAutomation([keywordsOnly], { message: storyReply("so cool"), matches }), null);
});

test("a specific keyword match wins over a catch-all story automation", () => {
  const newerCatchAll = { ...reelAndStory, id: "catch-all" };
  assert.equal(pickInboundAutomation([newerCatchAll, storyLink], { message: storyReply("link"), matches }).id, "story-link");
  assert.equal(pickInboundAutomation([newerCatchAll, storyLink], { message: storyReply("hello"), matches }).id, "catch-all");
});

test("a comment automation without story replies never answers messages", () => {
  assert.equal(pickInboundAutomation([commentLink], { message: storyReply("link"), matches }), null);
  assert.equal(pickInboundAutomation([reelAndStory], { message: plainDm("link"), matches }), null);
});

test("story reply match is any unless keywords is asked for", () => {
  assert.equal(normalizeStoryReplyMatch("keywords"), "keywords");
  assert.equal(normalizeStoryReplyMatch("any"), "any");
  assert.equal(normalizeStoryReplyMatch(undefined), "any");
  assert.equal(normalizeStoryReplyMatch("all"), "any");
});

test("only known trigger types are stored", () => {
  assert.equal(normalizeTriggerType("story_reply"), "story_reply");
  assert.equal(normalizeTriggerType("dm_keyword"), "dm_keyword");
  assert.equal(normalizeTriggerType("comment"), "comment");
  assert.equal(normalizeTriggerType("anything_else"), "comment");
  assert.equal(normalizeTriggerType(undefined), "comment");
});
