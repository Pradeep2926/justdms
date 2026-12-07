const test = require("node:test");
const assert = require("node:assert/strict");
const {
  canChangeOrder, detectFileType, escapeHtml, formatRupees, publishProblems, safeFileName, slugify, validatePricePaise,
} = require("./productUtils");

test("slugs are readable, url-safe and unique per call", () => {
  const a = slugify("Instagram Growth Playbook 2026!");
  assert.match(a, /^instagram-growth-playbook-2026-[0-9a-f]{6}$/);
  assert.notEqual(a, slugify("Instagram Growth Playbook 2026!"));
  assert.match(slugify("🔥🔥"), /^product-[0-9a-f]{6}$/);
});

test("prices are free or at least ₹10, in whole paise", () => {
  assert.equal(validatePricePaise(0), 0);
  assert.equal(validatePricePaise(19900), 19900);
  assert.equal(validatePricePaise(999), null);
  assert.equal(validatePricePaise(-100), null);
  assert.equal(validatePricePaise(199.5), null);
  assert.equal(validatePricePaise("abc"), null);
  assert.equal(validatePricePaise(5000001), null);
});

test("uploads are identified by their bytes", () => {
  const pad = Buffer.alloc(16);
  assert.equal(detectFileType(Buffer.concat([Buffer.from("%PDF-1.7\n"), pad])).mime, "application/pdf");
  assert.equal(detectFileType(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), pad])).ext, "jpg");
  assert.equal(detectFileType(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pad])).ext, "png");
  assert.equal(detectFileType(Buffer.concat([Buffer.from("RIFF0000WEBP"), pad])).ext, "webp");
  assert.equal(detectFileType(Buffer.concat([Buffer.from("<html><script>"), pad])), null);
  assert.equal(detectFileType(Buffer.from("%PDF")), null);
});

test("order status only moves forward", () => {
  assert.equal(canChangeOrder("payment_review", "paid"), true);
  assert.equal(canChangeOrder("pending_payment", "paid"), true);
  assert.equal(canChangeOrder("rejected", "paid"), true);
  assert.equal(canChangeOrder("paid", "rejected"), false);
  assert.equal(canChangeOrder("paid", "pending_payment"), false);
});

test("publishing needs a title, a PDF and, for paid products, a UPI ID", () => {
  assert.deepEqual(publishProblems({ title: "Guide", file_path: "x.pdf", price_paise: 0 }, null), []);
  assert.deepEqual(publishProblems({ title: "Guide", file_path: "x.pdf", price_paise: 19900 }, { upi_id: "me@okhdfc" }), []);
  assert.deepEqual(publishProblems({ title: "Guide", file_path: "x.pdf", price_paise: 19900 }, {}), ["Add your UPI ID so buyers can pay you."]);
  assert.equal(publishProblems({ title: "", file_path: null, price_paise: 0 }).length, 2);
});

test("file names, emails and prices are made safe for display", () => {
  assert.equal(safeFileName("../../etc/passwd"), "passwd.pdf");
  assert.equal(safeFileName("My Guide (v2).PDF"), "My Guide (v2).PDF");
  assert.equal(safeFileName(""), "guide.pdf");
  assert.equal(escapeHtml(`<img src=x onerror="a">`), "&lt;img src=x onerror=&quot;a&quot;&gt;");
  assert.equal(formatRupees(19900), "₹199");
  assert.equal(formatRupees(19950), "₹199.50");
});
