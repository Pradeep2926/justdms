const crypto = require("crypto");

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PRICE_PAISE = 5000000; // ₹50,000
const MAX_DOWNLOADS = 10;

const ORDER_TRANSITIONS = {
  pending_payment: new Set(["payment_review", "paid", "rejected"]),
  payment_review: new Set(["paid", "rejected"]),
  rejected: new Set(["paid"]),
  paid: new Set(),
};

function canChangeOrder(from, to) {
  return Boolean(ORDER_TRANSITIONS[from]?.has(to));
}

function slugify(title) {
  const base = String(title || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString("hex");
  return `${base || "product"}-${suffix}`;
}

// Prices arrive in paise. Free (0) is allowed for lead magnets; paid products
// start at ₹10 so UPI fees and typos like "1" don't become real prices.
function validatePricePaise(value) {
  const price = Number(value);
  if (!Number.isInteger(price) || price < 0 || price > MAX_PRICE_PAISE) return null;
  if (price > 0 && price < 1000) return null;
  return price;
}

function cleanText(value, max) {
  return String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

// Identify uploads by their bytes, not by what the browser claims.
function detectFileType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}

function safeFileName(value, fallback = "guide.pdf") {
  const name = String(value || "")
    .split(/[\\/]/).pop()
    .replace(/[^\w.\- ()]/g, "")
    .trim()
    .slice(0, 100);
  if (!name) return fallback;
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function formatRupees(paise) {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString("en-IN", { minimumFractionDigits: rupees % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

// What a product needs before buyers can see it.
function publishProblems(product, seller) {
  const problems = [];
  if (!cleanText(product?.title, 120)) problems.push("Add a product title.");
  if (!product?.file_path) problems.push("Upload the PDF buyers will download.");
  if (product?.price_paise > 0 && !seller?.upi_id) problems.push("Add your UPI ID so buyers can pay you.");
  return problems;
}

module.exports = {
  MAX_DOWNLOADS, MAX_IMAGE_BYTES, MAX_PDF_BYTES, MAX_PRICE_PAISE,
  canChangeOrder, cleanText, detectFileType, escapeHtml, formatRupees,
  publishProblems, safeFileName, slugify, validatePricePaise,
};
