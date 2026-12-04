// Header sign-in exists only for local development without Supabase Auth. It
// must be switched on explicitly, so a production server that is missing
// NODE_ENV can never accept a spoofed x-user-email header.
function devHeaderAuthEnabled(env = process.env) {
  return env.ALLOW_DEV_HEADER_AUTH === "true" && env.NODE_ENV !== "production";
}

function devHeaderUser(req, fallbackId, env = process.env) {
  if (!devHeaderAuthEnabled(env) || !req.headers?.["x-user-email"]) return null;
  return { id: req.headers["x-user-id"] || fallbackId, email: req.headers["x-user-email"] };
}

async function getRequestUser(req, { fallbackId = "00000000-0000-0000-0000-000000000001" } = {}) {
  // Required lazily: the auth client needs Supabase settings at load time.
  const { getAuthenticatedUser } = require("./authClient");
  return (await getAuthenticatedUser(req)) || devHeaderUser(req, fallbackId);
}

function sameEmail(left, right) {
  const a = String(left || "").trim().toLowerCase();
  return Boolean(a) && a === String(right || "").trim().toLowerCase();
}

module.exports = { devHeaderAuthEnabled, devHeaderUser, getRequestUser, sameEmail };
