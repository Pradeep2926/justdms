const express = require("express");
const supabase = require("../lib/supabase");
const { getAuthenticatedUser } = require("../lib/authClient");
const { normalizeStoryReplyMatch, normalizeTriggerType } = require("../lib/inboundTrigger");
const { normalizeLeadCapture } = require("../lib/leadCapture");
const {
  normalizeEmail,
  ownsAutomationEmail,
  automationEntitlements,
  canActivateAutomation,
} = require("../lib/automationAccess");

const router = express.Router();

const AUTOMATION_UPDATE_FIELDS = [
  "name",
  "media_id",
  "trigger_type",
  "trigger_match_type",
  "retrigger_enabled",
  "trigger_value",
  "message",
  "public_reply",
  "opening_dm_enabled",
  "opening_dm_message",
  "opening_dm_button_text",
  "follow_required",
  "not_following_message",
  "visit_profile_button_text",
  "confirm_follow_button_text",
  "still_not_following_message",
  "success_message",
  "resource_type",
  "resource_url",
  "resource_button_label",
  "resource_buttons",
  "story_reply_enabled",
  "story_reply_match",
  "lead_capture",
  "is_active",
];

// Supabase returns at most 1000 rows per request, so read the rows for these
// automations in pages instead of loading the whole table once.
async function fetchRowsForAutomations(table, columns, automationIds) {
  const rows = [];
  const pageSize = 1000;
  const idChunks = [];
  for (let i = 0; i < automationIds.length; i += 100) idChunks.push(automationIds.slice(i, i + 100));
  for (const ids of idChunks) {
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from(table)
        .select(columns)
        .in("automation_id", ids)
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) return { data: rows, error };
      rows.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
  }
  return { data: rows, error: null };
}

function isMissingColumnError(error, column) {
  return String(error?.message || error || "")
    .toLowerCase()
    .includes(`'${column}'`);
}

async function runWithLegacyColumnFallback(record, write) {
  const nextRecord = { ...record };
  const optionalColumns = [
    "name",
    "opening_dm_enabled",
    "retrigger_enabled",
    "resource_buttons",
    "story_reply_enabled",
    "story_reply_match",
    "lead_capture",
  ];

  for (let attempt = 0; attempt <= optionalColumns.length; attempt += 1) {
    const result = await write(nextRecord);
    if (!result.error) return result;

    const missingColumn = optionalColumns.find(
      (column) =>
        Object.prototype.hasOwnProperty.call(nextRecord, column) &&
        isMissingColumnError(result.error, column)
    );
    if (!missingColumn) return result;
    delete nextRecord[missingColumn];
  }

  return write(nextRecord);
}

async function requireAutomationPlan(req, res, next) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user?.email) {
      return res.status(401).json({ error: "Your session could not be verified." });
    }

    const { data: subscription, error: subscriptionError } = await supabase
      .from("subscriptions")
      .select("status,ends_at,current_end,referral_access_end")
      .eq("user_email", user.email)
      .maybeSingle();
    if (subscriptionError) throw subscriptionError;
    req.automationUser = user;
    req.automationEntitlements = automationEntitlements(subscription);
    return next();
  } catch (error) {
    console.error("Automation subscription check failed:", error);
    return res.status(500).json({ error: "Unable to verify your subscription." });
  }
}

async function countActiveAutomations(userEmail, excludeId = null) {
  const { data = [], error } = await supabase
    .from("automations")
    .select("id,is_active")
    .eq("user_email", normalizeEmail(userEmail));
  if (error) throw error;
  return data.filter(
    (automation) => automation.id !== excludeId && automation.is_active !== false
  ).length;
}

function freeLimitResponse(res) {
  return res.status(403).json({
    code: "FREE_AUTOMATION_LIMIT",
    error: "The Free plan supports up to 2 active automations. Pause one or upgrade to Pro.",
  });
}

async function requireAutomationUser(req, res, next) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user?.email) {
      return res.status(401).json({ error: "Your session could not be verified." });
    }

    req.automationUser = user;
    return next();
  } catch (error) {
    console.error("Automation authentication failed:", error);
    return res.status(500).json({ error: "Unable to verify your session." });
  }
}

function requireRequestedEmailOwner(req, res, next) {
  if (!ownsAutomationEmail(req.automationUser, req.params.userEmail)) {
    return res.status(403).json({ error: "You cannot access another user's automations." });
  }
  return next();
}

router.get(
  "/metrics/:userEmail",
  requireAutomationUser,
  requireRequestedEmailOwner,
  async (req, res) => {
    try {
      const userEmail = normalizeEmail(req.automationUser.email);
      const days = Number(req.query.days);

    if (!userEmail) {
      return res.status(400).json({ error: "Missing userEmail" });
    }

    const { data: automations = [], error: automationsError } = await supabase
      .from("automations")
      .select("id,is_active")
      .eq("user_email", userEmail);

    if (automationsError) throw automationsError;

    const automationIds = automations.map((automation) => automation.id);
    const emptyMetrics = {
      messages_sent: 0,
      total_clicks: 0,
      comments_engaged: 0,
      followers_verified: 0,
      active_automations: automations.filter(
        (automation) => automation.is_active !== false
      ).length,
    };

    if (automationIds.length === 0) {
      return res.json(emptyMetrics);
    }

    const { data: allEvents = [], error: eventsError } = await fetchRowsForAutomations(
      "automation_events",
      "id,automation_id,event_type,status,instagram_sender_id,comment_id,created_at",
      automationIds
    );
    if (eventsError) throw eventsError;

    const automationIdSet = new Set(automationIds);
    const since = Number.isFinite(days) && days > 0
      ? new Date(Date.now() - days * 24 * 60 * 60 * 1000)
      : null;
    const events = allEvents.filter((event) => {
      if (!automationIdSet.has(event.automation_id)) return false;
      if (!since) return true;
      return new Date(event.created_at) >= since;
    });

    const messageTypes = new Set([
      "opening_dm_sent",
      "follow_prompt_sent",
      "resource_sent",
    ]);
    const engagedComments = new Set();
    const verifiedFollowers = new Set();
    const metrics = { ...emptyMetrics };

    events.forEach((event) => {
      if (event.status === "sent" && messageTypes.has(event.event_type)) {
        metrics.messages_sent += 1;
      }
      if (event.event_type === "button_clicked") {
        metrics.total_clicks += 1;
      }
      if (event.event_type === "comment_received" && event.comment_id) {
        engagedComments.add(event.comment_id);
      }
      if (
        event.event_type === "follow_check_result" &&
        event.status === "sent" &&
        event.instagram_sender_id
      ) {
        verifiedFollowers.add(event.instagram_sender_id);
      }
    });

    metrics.comments_engaged = engagedComments.size;
    metrics.followers_verified = verifiedFollowers.size;

    return res.json(metrics);
    } catch (err) {
      console.error("Automation metrics fetch error:", err);
      return res.status(500).json({ error: "Failed to load metrics" });
    }
  }
);

router.get(
  "/:userEmail",
  requireAutomationUser,
  requireRequestedEmailOwner,
  async (req, res) => {
    try {
      const userEmail = normalizeEmail(req.automationUser.email);

    if (!userEmail) {
      return res.status(400).json({ error: "Missing userEmail" });
    }

    const { data: account, error: accountError } = await supabase
      .from("instagram_accounts")
      .select("id")
      .eq("user_email", userEmail)
      .maybeSingle();

    if (accountError) {
      throw accountError;
    }

    const { data: media = [], error: mediaError } = await supabase
      .from("instagram_media")
      .select("id")
      .eq("account_id", account?.id || "");

    if (mediaError) {
      throw mediaError;
    }

    const mediaIds = new Set(media.map((item) => item.id));

    const { data = [], error } = await supabase
      .from("automations")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("❌ Automation fetch error:", error);
      return res.status(500).json({ error: error.message });
    }

    const ownedAutomations = data.filter(
      (automation) =>
        automation.user_email === userEmail ||
        mediaIds.has(automation.media_id)
    );

    if (ownedAutomations.length === 0) {
      return res.json([]);
    }

    const automationIds = new Set(ownedAutomations.map((automation) => automation.id));
    const metrics = new Map(
      ownedAutomations.map((automation) => [
        automation.id,
        { messages_sent: 0, total_clicks: 0, followers_gained: 0 },
      ])
    );

    // Fast path: one SQL call that counts in the database.
    const { data: stats, error: statsError } = await supabase.rpc("automation_stats", {
      automation_ids: [...automationIds],
    });

    if (!statsError) {
      (stats || []).forEach((row) => {
        metrics.set(row.automation_id, {
          messages_sent: Number(row.messages_sent) || 0,
          total_clicks: Number(row.total_clicks) || 0,
          followers_gained: Number(row.followers_gained) || 0,
        });
      });
    } else {
      // Fallback until the automation_stats migration is applied.
      const [{ data: events = [], error: eventsError }, { data: interactions = [], error: interactionsError }] =
        await Promise.all([
          fetchRowsForAutomations("automation_events", "id,automation_id,event_type,status", [...automationIds]),
          fetchRowsForAutomations("automation_interactions", "id,automation_id,follow_status", [...automationIds]),
        ]);

      if (eventsError || interactionsError) {
        console.warn(
          "Automation metrics unavailable:",
          eventsError?.message || interactionsError?.message
        );
      }

      if (!eventsError) {
        events.forEach((event) => {
          if (!automationIds.has(event.automation_id)) return;
          const metric = metrics.get(event.automation_id);
          if (event.event_type === "button_clicked") metric.total_clicks += 1;
          if (
            event.status === "sent" &&
            ["opening_dm_sent", "follow_prompt_sent", "resource_sent"].includes(event.event_type)
          ) {
            metric.messages_sent += 1;
          }
        });
      }

      if (!interactionsError) {
        interactions.forEach((interaction) => {
          if (!automationIds.has(interaction.automation_id)) return;
          if (interaction.follow_status === "following") {
            metrics.get(interaction.automation_id).followers_gained += 1;
          }
        });
      }
    }

    return res.json(
      ownedAutomations.map((automation) => ({
        ...automation,
        ...metrics.get(automation.id),
      }))
    );
    } catch (err) {
      console.error("❌ Automation fetch error:", err);
      return res.status(500).json({ error: "Server error" });
    }
  }
);

/**
 * CREATE AUTOMATION
 * POST /automation
 */
router.post("/", requireAutomationPlan, async (req, res) => {
  try {
    console.log("👉 Automation payload:", req.body);

    const {
      user_id,
      user_email,
      name,
      media_id,
      trigger_type,
      trigger_match_type,
      trigger_value,
      retrigger_enabled,
      message,
      public_reply,
      opening_dm_enabled,
      opening_dm_message,
      opening_dm_button_text,
      follow_required,
      not_following_message,
      visit_profile_button_text,
      confirm_follow_button_text,
      still_not_following_message,
      success_message,
      resource_type,
      resource_url,
      resource_button_label,
      resource_buttons,
      story_reply_enabled,
      story_reply_match,
      lead_capture,
      is_active,
    } = req.body;

    const normalizedTriggerType = normalizeTriggerType(trigger_type);

    if (is_active !== false) {
      const activeCount = await countActiveAutomations(req.automationUser.email);
      if (!canActivateAutomation({
        entitlements: req.automationEntitlements,
        activeCount,
      })) {
        return freeLimitResponse(res);
      }
    }

    if (
      !user_id ||
      !user_email ||
      !trigger_value ||
      !message ||
      (normalizedTriggerType === "comment" && !media_id)
    ) {
      return res.status(400).json({
        error: "Missing required fields",
      });
    }

    const automationRecord = {
      user_id: req.automationUser.id,
      user_email: req.automationUser.email,
      name: name || null,
      media_id: normalizedTriggerType === "comment" ? media_id : null,
      trigger_type: normalizedTriggerType,
      // A comment automation can also answer replies to the creator's stories.
      story_reply_enabled: normalizedTriggerType === "comment" && story_reply_enabled === true,
      story_reply_match: normalizeStoryReplyMatch(story_reply_match),
      ...(lead_capture !== undefined ? { lead_capture: normalizeLeadCapture(lead_capture) } : {}),
      trigger_match_type:
        trigger_match_type === "contains" ? "contains" : "exact",
      trigger_value,
      retrigger_enabled: Boolean(retrigger_enabled),
      message,
      public_reply:
        normalizedTriggerType === "comment"
          ? public_reply || "Sent check the DM"
          : "",
      opening_dm_enabled:
        normalizedTriggerType === "comment" && opening_dm_enabled !== false,
      opening_dm_message:
        normalizedTriggerType === "comment"
          ? opening_dm_message ||
            "Hey {{first_name}} 👋\nThanks for commenting!\nPlease tap the button below to get the details."
          : "",
      opening_dm_button_text:
        opening_dm_button_text || "Get Details",
      // Collect leads replaces the follow gate.
      follow_required:
        normalizedTriggerType === "comment" && Boolean(follow_required) &&
        !normalizeLeadCapture(lead_capture).enabled,
      not_following_message:
        not_following_message ||
        "Oops! It looks like you’re not following us yet 👀\n\nThis resource is available only to our followers.\n\nPlease visit our profile, follow us, and then tap ‘I’m Following’ below.",
      visit_profile_button_text:
        visit_profile_button_text || "Visit Profile",
      confirm_follow_button_text:
        confirm_follow_button_text || "I’m Following ✓",
      still_not_following_message:
        still_not_following_message ||
        "It still looks like you haven’t followed yet 😊\nPlease follow the profile first, then tap ‘I’m Following’ again.",
      success_message:
        success_message ||
        "Awesome 🎉 Thanks for following!\nHere are the details you requested:",
      resource_type: resource_type || "link",
      resource_url: resource_url || null,
      resource_button_label:
        resource_button_label || "Open Details",
      resource_buttons: Array.isArray(resource_buttons)
        ? resource_buttons
            .filter((button) => button?.url && button?.label)
            .slice(0, 3)
            .map((button) => ({
              label: String(button.label).slice(0, 20),
              url: String(button.url),
            }))
        : [],
      is_active: is_active !== false,
    };

    const { data, error } = await runWithLegacyColumnFallback(
      automationRecord,
      (record) => supabase
        .from("automations")
        .insert([record])
        .select()
        .single()
    );

    if (error) {
      console.error("❌ Supabase insert error:", error);
      return res.status(500).json({ error: error.message });
    }

    return res.status(201).json({
      success: true,
      automation: data,
    });
  } catch (err) {
    console.error("❌ Automation error:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

router.patch("/:id", requireAutomationPlan, async (req, res) => {
  try {
    const { id } = req.params;
    const updates = {};

    AUTOMATION_UPDATE_FIELDS.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updates[field] = req.body[field];
      }
    });

    if (!id) {
      return res.status(400).json({ error: "Missing automation id" });
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: "No supported fields to update" });
    }

    // Only known trigger types can be saved; a message trigger never targets a post.
    if ("trigger_type" in updates) {
      updates.trigger_type = normalizeTriggerType(updates.trigger_type);
      if (updates.trigger_type !== "comment") {
        updates.media_id = null;
        updates.story_reply_enabled = false;
      }
    }
    if ("story_reply_enabled" in updates) updates.story_reply_enabled = updates.story_reply_enabled === true;
    if ("story_reply_match" in updates) updates.story_reply_match = normalizeStoryReplyMatch(updates.story_reply_match);
    if ("lead_capture" in updates) {
      updates.lead_capture = normalizeLeadCapture(updates.lead_capture);
      if (updates.lead_capture.enabled) updates.follow_required = false;
    }
    updates.updated_at = new Date().toISOString();

    const { data: ownedAutomation, error: ownershipError } = await supabase
      .from("automations")
      .select("id,is_active")
      .eq("id", id)
      .eq("user_email", req.automationUser.email)
      .maybeSingle();
    if (ownershipError) throw ownershipError;
    if (!ownedAutomation) return res.status(404).json({ error: "Automation not found." });

    if (updates.is_active === true && ownedAutomation.is_active === false) {
      const activeCount = await countActiveAutomations(req.automationUser.email, id);
      if (!canActivateAutomation({
        entitlements: req.automationEntitlements,
        activeCount,
      })) {
        return freeLimitResponse(res);
      }
    }

    const { data, error } = await runWithLegacyColumnFallback(
      updates,
      (record) => supabase
        .from("automations")
        .update(record)
        .eq("id", id)
        .select()
        .single()
    );

    if (error) {
      console.error("❌ Automation update error:", error);
      return res.status(500).json({ error: error.message });
    }

    return res.json({ success: true, automation: data });
  } catch (err) {
    console.error("❌ Automation update error:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

router.delete("/:id", requireAutomationUser, async (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({ error: "Missing automation id" });
    }

    const { data: ownedAutomation, error: ownershipError } = await supabase
      .from("automations")
      .select("id")
      .eq("id", id)
      .eq("user_email", normalizeEmail(req.automationUser.email))
      .maybeSingle();

    if (ownershipError) throw ownershipError;
    if (!ownedAutomation) {
      return res.status(404).json({ error: "Automation not found." });
    }

    const { error } = await supabase
      .from("automations")
      .delete()
      .eq("id", id)
      .eq("user_email", normalizeEmail(req.automationUser.email));

    if (error) {
      console.error("❌ Automation delete error:", error);
      return res.status(500).json({ error: error.message });
    }

    return res.json({ success: true });
  } catch (err) {
    console.error("❌ Automation delete error:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
