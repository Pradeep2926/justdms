// Lead capture: before an automation sends its resource, it can ask the person
// for their name, email and phone in the DM and save the answers.

const LEAD_FIELDS = ["name", "email", "phone"];
const STEP_PREFIX = "collecting_lead_";
const LEAD_STEPS = LEAD_FIELDS.map((field) => `${STEP_PREFIX}${field}`);
const MAX_INVALID_ATTEMPTS = 3;
// Instagram only lets a business reply within 24 hours of the person's last message.
const ANSWER_WINDOW_MS = 24 * 60 * 60 * 1000;

const DEFAULT_QUESTIONS = {
  name: "What's your first name? 😊",
  email: "What's your best email address?",
  phone: "What's your WhatsApp number?",
};

const INVALID_MESSAGES = {
  name: "Please reply with your name 🙂",
  email: "That doesn't look like an email address. Could you check it and send it again?",
  phone: "That doesn't look like a phone number. Please send it with digits only, like 9876543210.",
};

function clean(value, max) {
  return String(value || "").trim().slice(0, max);
}

function normalizeLeadCapture(value) {
  const input = value && typeof value === "object" ? value : {};
  const fields = Array.isArray(input.fields)
    ? LEAD_FIELDS.filter((field) => input.fields.includes(field))
    : [];
  const questions = {};
  for (const field of fields) {
    const custom = clean(input.questions?.[field], 300);
    if (custom) questions[field] = custom;
  }
  return {
    enabled: Boolean(input.enabled) && fields.length > 0,
    fields,
    intro: clean(input.intro, 300),
    questions,
  };
}

function leadCaptureEnabled(automation) {
  return normalizeLeadCapture(automation?.lead_capture).enabled;
}

function nextLeadField(automation, leadData) {
  const config = normalizeLeadCapture(automation?.lead_capture);
  if (!config.enabled) return null;
  return config.fields.find((field) => !leadData?.[field] && !leadData?.[`${field}_skipped`]) || null;
}

function questionFor(automation, field) {
  const config = normalizeLeadCapture(automation?.lead_capture);
  return config.questions[field] || DEFAULT_QUESTIONS[field];
}

function fieldFromStep(step) {
  const field = String(step || "").startsWith(STEP_PREFIX) ? step.slice(STEP_PREFIX.length) : null;
  return LEAD_FIELDS.includes(field) ? field : null;
}

function validateLeadAnswer(field, text) {
  const raw = String(text || "").trim();
  if (field === "name") {
    const name = raw.replace(/\s+/g, " ").slice(0, 80);
    const ok = name.length >= 1 && /\p{L}/u.test(name) && !/[@<>]|https?:/i.test(name);
    return ok ? { ok: true, value: name } : { ok: false, message: INVALID_MESSAGES.name };
  }
  if (field === "email") {
    const email = raw.toLowerCase();
    const ok = email.length <= 254 && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email);
    return ok ? { ok: true, value: email } : { ok: false, message: INVALID_MESSAGES.email };
  }
  if (field === "phone") {
    const digits = raw.replace(/[\s\-().]/g, "");
    const ok = /^\+?\d{10,13}$/.test(digits);
    return ok ? { ok: true, value: digits } : { ok: false, message: INVALID_MESSAGES.phone };
  }
  return { ok: false, message: "" };
}

function isAnswerWindowOpen(interaction, now = Date.now()) {
  const askedAt = new Date(interaction?.updated_at || 0).getTime();
  return Number.isFinite(askedAt) && now - askedAt <= ANSWER_WINDOW_MS;
}

module.exports = {
  LEAD_FIELDS,
  LEAD_STEPS,
  STEP_PREFIX,
  MAX_INVALID_ATTEMPTS,
  normalizeLeadCapture,
  leadCaptureEnabled,
  nextLeadField,
  questionFor,
  fieldFromStep,
  validateLeadAnswer,
  isAnswerWindowOpen,
};
