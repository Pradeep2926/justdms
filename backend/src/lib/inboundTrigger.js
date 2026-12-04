// Trigger types an automation can have. Comment automations listen on one post;
// the other two start from a message someone sends to the account. A comment
// automation can also listen to story replies (story_reply_enabled), either to
// every reply ("any", the default) or only to replies with its keywords.
const TRIGGER_TYPES = new Set(["comment", "dm_keyword", "story_reply"]);

function normalizeTriggerType(value) {
  return TRIGGER_TYPES.has(value) ? value : "comment";
}

function normalizeStoryReplyMatch(value) {
  return value === "keywords" ? "keywords" : "any";
}

// Instagram delivers a reply to a story as a DM that points at the story.
function isStoryReply(message) {
  return Boolean(message?.reply_to?.story);
}

function listensToStoryReplies(rule) {
  return rule?.trigger_type === "story_reply" || (rule?.trigger_type === "comment" && rule?.story_reply_enabled === true);
}

function hasAnyKeyword(rule) {
  return String(rule?.trigger_value || "").split(",").map((k) => k.trim().toLowerCase()).some((k) => k === "*" || k === "any");
}

// How a rule matches a story reply: "keyword" for a specific keyword match,
// "any" when it takes every reply, or null when it does not apply.
function storyMatch(rule, text, matches) {
  if (!listensToStoryReplies(rule)) return null;
  const usesKeywords = rule.trigger_type === "story_reply" || normalizeStoryReplyMatch(rule.story_reply_match) === "keywords";
  if (!usesKeywords || hasAnyKeyword(rule)) return "any";
  return matches(rule, text) ? "keyword" : null;
}

// Which stored trigger types an inbound message may start. A story reply tries
// story automations first, then falls back to DM keywords, which is how story
// replies were handled before story automations existed.
function inboundTriggerTypes(message) {
  return isStoryReply(message) ? ["story_reply", "comment", "dm_keyword"] : ["dm_keyword"];
}

function pickInboundAutomation(automations, { message, matches }) {
  const rules = automations || [];
  const text = message?.text;
  if (isStoryReply(message)) {
    // A specific keyword match wins over a catch-all "any reply" automation.
    const specific = rules.find((rule) => storyMatch(rule, text, matches) === "keyword");
    if (specific) return specific;
    const catchAll = rules.find((rule) => storyMatch(rule, text, matches) === "any");
    if (catchAll) return catchAll;
  }
  return rules.find((rule) => rule.trigger_type === "dm_keyword" && matches(rule, text)) || null;
}

module.exports = {
  TRIGGER_TYPES, inboundTriggerTypes, isStoryReply, listensToStoryReplies,
  normalizeStoryReplyMatch, normalizeTriggerType, pickInboundAutomation,
};
