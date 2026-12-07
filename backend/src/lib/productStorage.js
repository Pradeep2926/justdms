const fs = require("fs");
const path = require("path");

const BUCKET = "digital-products";

// Files live in a private Supabase bucket in production. Local development
// (no Supabase storage) keeps them on disk instead.
function createProductStorage({ db, localDir = process.env.LOCAL_UPLOAD_DIR || path.join(__dirname, "../../data/uploads") } = {}) {
  const remote = Boolean(db?.storage?.from);

  function localPath(key) {
    const resolved = path.resolve(localDir, key);
    if (!resolved.startsWith(path.resolve(localDir) + path.sep)) throw new Error("Invalid file path.");
    return resolved;
  }

  async function put(key, buffer, contentType) {
    if (remote) {
      const { error } = await db.storage.from(BUCKET).upload(key, buffer, { contentType, upsert: false });
      if (error) throw error;
      return key;
    }
    const target = localPath(key);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, buffer);
    return key;
  }

  async function remove(key) {
    if (!key) return;
    if (remote) { await db.storage.from(BUCKET).remove([key]); return; }
    fs.rmSync(localPath(key), { force: true });
  }

  // Answers an HTTP request with the file: a short-lived signed redirect in
  // production, the bytes themselves in local development.
  async function send(res, key, { contentType, downloadName, cacheSeconds = 0 } = {}) {
    if (remote) {
      const options = downloadName ? { download: downloadName } : undefined;
      const { data, error } = await db.storage.from(BUCKET).createSignedUrl(key, downloadName ? 120 : 3600, options);
      if (error || !data?.signedUrl) throw error || new Error("Could not create a download link.");
      res.set("Cache-Control", cacheSeconds ? `private, max-age=${Math.min(cacheSeconds, 3000)}` : "no-store");
      return res.redirect(302, data.signedUrl);
    }
    const target = localPath(key);
    if (!fs.existsSync(target)) return res.status(404).json({ error: "File not found." });
    res.set("Cache-Control", cacheSeconds ? `private, max-age=${cacheSeconds}` : "no-store");
    if (contentType) res.type(contentType);
    if (downloadName) res.attachment(downloadName);
    return res.send(fs.readFileSync(target));
  }

  async function signedUrl(key, seconds = 900) {
    if (!key || !remote) return null;
    const { data } = await db.storage.from(BUCKET).createSignedUrl(key, seconds);
    return data?.signedUrl || null;
  }

  return { put, remove, send, signedUrl, remote };
}

module.exports = { BUCKET, createProductStorage };
