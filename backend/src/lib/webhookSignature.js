const crypto = require("node:crypto");

// Meta signs each webhook body with the app secret of the app that sent it.
// Instagram Login and Facebook Login apps can have different secrets, so a
// signature is valid when it matches any configured secret.
//
// WEBHOOK_SIGNATURE_MODE rolls this out without risking live automations:
//   log (default)  check and record every result, but process every event
//   enforce        reject events whose signature is missing or wrong
//   off            skip the check entirely
const MODES = new Set(["off", "log", "enforce"]);

function signatureMode(env = process.env) {
  const mode = String(env.WEBHOOK_SIGNATURE_MODE || "log").trim().toLowerCase();
  return MODES.has(mode) ? mode : "log";
}

function webhookSecrets(env = process.env) {
  return [...new Set([env.INSTAGRAM_APP_SECRET, env.META_APP_SECRET].filter(Boolean))];
}

function verifySignature({ rawBody, header, secrets }) {
  if (!secrets.length) return "no_secret";
  const supplied = String(header || "");
  if (!supplied.startsWith("sha256=")) return "missing";
  if (!rawBody) return "no_body";
  const given = Buffer.from(supplied.slice(7), "hex");
  const valid = secrets.some((secret) => {
    const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
  return valid ? "valid" : "invalid";
}

function createSignatureCheck({ env = process.env, logger = console, now = () => new Date() } = {}) {
  const stats = { since: now().toISOString(), counts: { valid: 0, invalid: 0, missing: 0, no_secret: 0, no_body: 0 }, rejected: 0, last_failure: null };

  function check(req, res, next) {
    const mode = signatureMode(env);
    if (mode === "off") return next();
    const result = verifySignature({ rawBody: req.rawBody, header: req.headers?.["x-hub-signature-256"], secrets: webhookSecrets(env) });
    stats.counts[result] += 1;
    if (result !== "valid") {
      stats.last_failure = { result, at: now().toISOString() };
      logger.warn("Instagram webhook signature:", { result, mode });
      if (mode === "enforce") {
        stats.rejected += 1;
        return res.sendStatus(401);
      }
    }
    return next();
  }

  check.stats = () => ({ mode: signatureMode(env), secrets_configured: webhookSecrets(env).length, ...stats, counts: { ...stats.counts } });
  return check;
}

module.exports = { createSignatureCheck, signatureMode, verifySignature, webhookSecrets };
