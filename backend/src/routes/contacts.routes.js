const express = require("express");
const { isActiveProSubscription } = require("../lib/automationAccess");

// Contacts are read-only: one row per Instagram user who interacted with the
// creator's automations, built from data JustDMs already stores.

const PAGE_SIZE = 1000;
const ID_CHUNK = 100;
const HOT_LEAD_MIN = 3;

async function fetchAll(db, table, columns, column, ids, extra = (q) => q) {
  const rows = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const chunk = ids.slice(i, i + ID_CHUNK);
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = extra(db.from(table).select(columns).in(column, chunk));
      const paged = typeof query.range === "function";
      if (paged) query = query.order("id", { ascending: true }).range(from, from + PAGE_SIZE - 1);
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...(data || []));
      if (!paged || !data || data.length < PAGE_SIZE) break;
    }
  }
  return rows;
}

function latest(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return new Date(a) > new Date(b) ? a : b;
}

function earliest(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return new Date(a) < new Date(b) ? a : b;
}

function buildContacts({ automations, interactions, clicks }) {
  const automationNames = new Map(
    automations.map((a) => [a.id, a.name || (a.trigger_value && a.trigger_value !== "*" ? a.trigger_value : "Untitled automation")])
  );
  const contacts = new Map();

  for (const row of interactions) {
    const key = row.instagram_sender_id || (row.instagram_username ? `u:${row.instagram_username.toLowerCase()}` : null);
    if (!key) continue;
    const seenAt = row.created_at || row.updated_at;
    const activeAt = row.updated_at || row.created_at;
    let contact = contacts.get(key);
    if (!contact) {
      contact = {
        id: key,
        username: row.instagram_username || null,
        first_seen: seenAt,
        last_active: activeAt,
        first_source: automationNames.get(row.automation_id) || "Automation",
        sources: new Set(),
        engagements: 0,
        following: false,
        received_resource: false,
        clicks: 0,
        name: null,
        email: null,
        phone: null,
      };
      contacts.set(key, contact);
    }
    if (!contact.username && row.instagram_username) contact.username = row.instagram_username;
    if (seenAt && earliest(contact.first_seen, seenAt) === seenAt && seenAt !== contact.first_seen) {
      contact.first_seen = seenAt;
      contact.first_source = automationNames.get(row.automation_id) || contact.first_source;
    }
    contact.last_active = latest(contact.last_active, activeAt);
    contact.sources.add(automationNames.get(row.automation_id) || "Automation");
    contact.engagements += 1;
    if (row.follow_status === "following") contact.following = true;
    if (row.resource_delivery_status === "delivered" || row.resource_delivered_at) contact.received_resource = true;
    // Newest answers win when someone gave details to more than one automation.
    const lead = row.lead_data || {};
    const newer = !contact.lead_at || new Date(activeAt) >= new Date(contact.lead_at);
    for (const field of ["name", "email", "phone"]) {
      if (lead[field] && (newer || !contact[field])) contact[field] = lead[field];
    }
    if (lead.name || lead.email || lead.phone) contact.lead_at = latest(contact.lead_at, activeAt);
  }

  for (const click of clicks) {
    const contact = contacts.get(click.instagram_sender_id);
    if (!contact) continue;
    contact.clicks += 1;
    contact.last_active = latest(contact.last_active, click.created_at);
  }

  return [...contacts.values()].map(({ lead_at: _leadAt, ...c }) => ({
    ...c,
    is_lead: Boolean(c.email || c.phone),
    sources: [...c.sources],
    hot_lead: c.engagements >= HOT_LEAD_MIN,
  }));
}

function matchesSegment(contact, segment, since) {
  switch (segment) {
    case "followers": return contact.following;
    case "new_followers": return contact.following && since && new Date(contact.first_seen) >= since;
    case "hot": return contact.hot_lead;
    case "clicked_not_following": return contact.clicks > 0 && !contact.following;
    case "not_following": return !contact.following;
    case "leads": return contact.is_lead;
    default: return true;
  }
}

function csvCell(value) {
  const text = Array.isArray(value) ? value.join("; ") : value == null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function createContactsRouter({ db, getUser, isPro, now = () => new Date() } = {}) {
  const router = express.Router();

  const userIsPro = isPro || (async (email) => {
    const { data, error } = await db.from("subscriptions").select("*").eq("user_email", String(email).toLowerCase()).maybeSingle();
    if (error) throw error;
    return isActiveProSubscription(data, now().getTime());
  });

  async function requirePro(req, res, next) {
    try {
      const user = await getUser(req);
      if (!user?.email) return res.status(401).json({ error: "Please sign in to see your contacts." });
      if (!(await userIsPro(user.email))) {
        return res.status(403).json({ error: "Contacts is available on the Pro plan.", code: "PRO_REQUIRED" });
      }
      req.contactsUser = user;
      return next();
    } catch (error) {
      return res.status(500).json({ error: error.message || "Unable to load contacts." });
    }
  }

  async function loadContacts(email) {
    const { data: automations, error } = await db
      .from("automations")
      .select("id,name,trigger_value")
      .eq("user_email", String(email).toLowerCase());
    if (error) throw error;
    const ids = (automations || []).map((a) => a.id);
    if (!ids.length) return [];
    const baseColumns = "id,automation_id,instagram_sender_id,instagram_username,follow_status,resource_delivery_status,resource_delivered_at,created_at,updated_at";
    // lead_data arrives with the lead-capture migration; read without it until then.
    const loadInteractions = () => fetchAll(db, "automation_interactions", `${baseColumns},lead_data`, "automation_id", ids)
      .catch((error) => {
        if (!/lead_data/.test(String(error?.message || ""))) throw error;
        return fetchAll(db, "automation_interactions", baseColumns, "automation_id", ids);
      });
    const [interactions, clicks] = await Promise.all([
      loadInteractions(),
      fetchAll(db, "automation_events", "id,automation_id,instagram_sender_id,created_at", "automation_id", ids,
        (q) => q.eq("event_type", "button_clicked")),
    ]);
    return buildContacts({ automations, interactions, clicks });
  }

  function applyQuery(contacts, query) {
    const search = String(query.search || "").trim().toLowerCase().replace(/^@/, "");
    const segment = String(query.segment || "all");
    const source = String(query.source || "");
    const days = Number(query.days);
    const since = Number.isFinite(days) && days > 0 ? new Date(now().getTime() - days * 86400000) : null;
    const newSince = since || new Date(now().getTime() - 30 * 86400000);

    return contacts
      .filter((c) => !search || [c.username, c.name, c.email, c.phone].some((v) => String(v || "").toLowerCase().includes(search)))
      .filter((c) => !source || c.sources.includes(source))
      .filter((c) => !since || segment === "new_followers" || new Date(c.last_active) >= since)
      .filter((c) => matchesSegment(c, segment, newSince))
      .sort((a, b) => new Date(b.last_active) - new Date(a.last_active));
  }

  router.get("/", requirePro, async (req, res) => {
    try {
      const all = await loadContacts(req.contactsUser.email);
      const filtered = applyQuery(all, req.query);
      const pageSize = Math.min(Math.max(Number(req.query.pageSize) || 25, 1), 100);
      const page = Math.max(Number(req.query.page) || 1, 1);
      const since30 = new Date(now().getTime() - 30 * 86400000);
      return res.json({
        contacts: filtered.slice((page - 1) * pageSize, page * pageSize),
        total: filtered.length,
        page,
        pageSize,
        summary: {
          total: all.length,
          followers: all.filter((c) => c.following).length,
          new_followers: all.filter((c) => matchesSegment(c, "new_followers", since30)).length,
          hot_leads: all.filter((c) => c.hot_lead).length,
          leads: all.filter((c) => c.is_lead).length,
        },
        sources: [...new Set(all.flatMap((c) => c.sources))].sort(),
      });
    } catch (error) {
      console.error("Contacts load failed:", error.message);
      return res.status(500).json({ error: "Unable to load contacts." });
    }
  });

  router.get("/export.csv", requirePro, async (req, res) => {
    try {
      const rows = applyQuery(await loadContacts(req.contactsUser.email), req.query);
      const header = ["Username", "Name", "Email", "Phone", "Profile", "First seen", "Last active", "First source", "All sources", "Engagements", "Follows you", "Got resource", "Link clicks"];
      const lines = [header.join(",")].concat(rows.map((c) => [
        c.username || "", c.name || "", c.email || "", c.phone || "", c.username ? `https://instagram.com/${c.username}` : "",
        c.first_seen, c.last_active, c.first_source, c.sources, c.engagements,
        c.following ? "Yes" : "No", c.received_resource ? "Yes" : "No", c.clicks,
      ].map(csvCell).join(",")));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="justdms-contacts.csv"');
      return res.send(lines.join("\n"));
    } catch (error) {
      console.error("Contacts export failed:", error.message);
      return res.status(500).json({ error: "Unable to export contacts." });
    }
  });

  return router;
}

module.exports = { createContactsRouter, buildContacts, csvCell };
