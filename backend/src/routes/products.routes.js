const express = require("express");
const { buildUpiUrl, createLookupToken, hashLookupToken, validateUpiId } = require("../lib/bookingUtils");
const {
  MAX_DOWNLOADS, MAX_IMAGE_BYTES, MAX_PDF_BYTES, canChangeOrder, cleanText, detectFileType,
  escapeHtml, formatRupees, publishProblems, safeFileName, slugify, validatePricePaise,
} = require("../lib/productUtils");
const { createProductStorage } = require("../lib/productStorage");
const { isActiveProSubscription } = require("../lib/automationAccess");

const PRODUCT_FIELDS = "id,owner_id,slug,title,description,button_text,price_paise,cover_path,file_path,file_name,file_size,status,created_at,updated_at";

function decodeHeader(value) {
  try { return decodeURIComponent(String(value || "")); } catch { return String(value || ""); }
}

function createRateLimiter() {
  const buckets = new Map();
  return function allow(key, limit, windowMs) {
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.reset <= now) { buckets.set(key, { count: 1, reset: now + windowMs }); return true; }
    bucket.count += 1;
    return bucket.count <= limit;
  };
}

function createProductsRouter({
  db,
  storage = createProductStorage({ db }),
  getUser,
  sendEmail = async () => ({ skipped: true }),
  frontendUrl = () => process.env.FRONTEND_URL || "https://justdms.in",
  now = () => new Date(),
  isPro,
} = {}) {
  const router = express.Router();
  const allow = createRateLimiter();
  const rawPdf = express.raw({ type: () => true, limit: MAX_PDF_BYTES });
  const rawImage = express.raw({ type: () => true, limit: MAX_IMAGE_BYTES });
  const stamp = () => now().toISOString();

  const fail = (res, error, status = 500) => res.status(status).json({ error: error?.message || String(error) });
  const coverUrl = (product) => (product.cover_path ? `/products/public/cover/${product.id}?v=${encodeURIComponent(product.updated_at || "")}` : null);
  const orderLink = (token) => `${frontendUrl().replace(/\/$/, "")}/order/${token}`;
  const orderCode = (order) => String(order.id).replace(/-/g, "").slice(-6).toUpperCase();
  const notify = (message) => sendEmail(message).catch(() => {});

  // Digital Products is a Pro feature: creators need an active Pro plan.
  const ownerIsPro = isPro || (async (email) => {
    if (!email) return false;
    const { data, error } = await db.from("subscriptions").select("*").eq("user_email", String(email).toLowerCase()).maybeSingle();
    if (error) throw error;
    return isActiveProSubscription(data, now().getTime());
  });

  async function requireUser(req, res, next) {
    try {
      const user = await getUser(req);
      if (!user?.id) return res.status(401).json({ error: "Please sign in to manage products." });
      if (!(await ownerIsPro(user.email))) {
        return res.status(403).json({ error: "Digital Products is available on the Pro plan.", code: "PRO_REQUIRED" });
      }
      req.productUser = user;
      return next();
    } catch (error) { return fail(res, error); }
  }

  async function sellerIsPro(product) {
    const email = product.owner_email || (await db.from("digital_products").select("owner_email").eq("id", product.id).maybeSingle()).data?.owner_email;
    return ownerIsPro(email);
  }

  async function sellerFor(ownerId) {
    const { data, error } = await db.from("product_seller_settings").select("*").eq("owner_id", ownerId).maybeSingle();
    if (error) throw error;
    return data;
  }

  async function ownedProduct(req) {
    const { data, error } = await db.from("digital_products").select(PRODUCT_FIELDS)
      .eq("id", req.params.id).eq("owner_id", req.productUser.id).maybeSingle();
    if (error) throw error;
    return data;
  }

  async function updateProduct(id, fields) {
    const { data, error } = await db.from("digital_products").update({ ...fields, updated_at: stamp() }).eq("id", id).select(PRODUCT_FIELDS).single();
    if (error) throw error;
    return data;
  }

  function ownerView(product, orders = []) {
    const mine = orders.filter((order) => order.product_id === product.id);
    const paid = mine.filter((order) => order.status === "paid");
    return {
      ...product,
      cover_url: coverUrl(product),
      has_file: Boolean(product.file_path),
      stats: {
        paid_orders: paid.length,
        revenue_paise: paid.reduce((sum, order) => sum + (order.amount_paise || 0), 0),
        awaiting_review: mine.filter((order) => order.status === "payment_review").length,
      },
    };
  }

  function paymentDetails(product, seller, order) {
    if (!product.price_paise) return null;
    return {
      upi_id: seller?.upi_id || null,
      upi_name: seller?.upi_name || seller?.display_name || null,
      upi_url: buildUpiUrl({ upiId: seller?.upi_id, payeeName: seller?.upi_name || seller?.display_name, amount: product.price_paise / 100, note: `${product.title.slice(0, 50)} #${orderCode(order)}` }),
    };
  }

  function emailHtml(title, lines, button) {
    const body = lines.map((line) => `<p style="margin:0 0 12px">${escapeHtml(line)}</p>`).join("");
    const cta = button ? `<p style="margin:24px 0"><a href="${escapeHtml(button.href)}" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${escapeHtml(button.label)}</a></p>` : "";
    return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#0f172a"><h2>${escapeHtml(title)}</h2>${body}${cta}<p style="color:#64748b;font-size:12px">Sold with JustDMs</p></div>`;
  }

  async function sendDownloadEmail(order, product, token) {
    await notify({
      to: order.buyer_email,
      subject: `Your download: ${product.title}`,
      html: emailHtml("Your guide is ready", [`Hi ${order.buyer_name},`, `Thanks for buying “${product.title}”. Your download is ready.`], token ? { href: orderLink(token), label: "Download your PDF" } : null),
    });
  }

  /* ---------- Creator ---------- */

  router.get("/", requireUser, async (req, res) => {
    try {
      const [products, orders, seller] = await Promise.all([
        db.from("digital_products").select(PRODUCT_FIELDS).eq("owner_id", req.productUser.id).order("created_at", { ascending: false }),
        db.from("product_orders").select("id,product_id,status,amount_paise").eq("owner_id", req.productUser.id),
        sellerFor(req.productUser.id),
      ]);
      if (products.error) throw products.error;
      if (orders.error) throw orders.error;
      const list = (products.data || []).filter((product) => product.status !== "archived");
      return res.json({ products: list.map((product) => ownerView(product, orders.data || [])), seller: seller || null });
    } catch (error) { return fail(res, error); }
  });

  router.put("/settings", requireUser, async (req, res) => {
    try {
      const upiRaw = cleanText(req.body.upi_id, 256);
      const upiId = upiRaw ? validateUpiId(upiRaw) : null;
      if (upiRaw && !upiId) return res.status(400).json({ error: "Enter a valid UPI ID, like name@okhdfcbank." });
      const fields = {
        display_name: cleanText(req.body.display_name, 80) || null,
        upi_id: upiId,
        upi_name: cleanText(req.body.upi_name, 80) || null,
        updated_at: stamp(),
      };
      const existing = await sellerFor(req.productUser.id);
      const result = existing
        ? await db.from("product_seller_settings").update(fields).eq("owner_id", req.productUser.id).select().single()
        : await db.from("product_seller_settings").insert({ owner_id: req.productUser.id, ...fields }).select().single();
      if (result.error) throw result.error;
      return res.json({ seller: result.data });
    } catch (error) { return fail(res, error); }
  });

  router.get("/orders", requireUser, async (req, res) => {
    try {
      const [orders, products] = await Promise.all([
        db.from("product_orders").select("id,product_id,buyer_name,buyer_email,amount_paise,status,payment_reference,screenshot_path,submitted_at,paid_at,download_count,created_at")
          .eq("owner_id", req.productUser.id).order("created_at", { ascending: false }),
        db.from("digital_products").select("id,title").eq("owner_id", req.productUser.id),
      ]);
      if (orders.error) throw orders.error;
      if (products.error) throw products.error;
      const titles = new Map((products.data || []).map((product) => [product.id, product.title]));
      const list = await Promise.all((orders.data || []).slice(0, 200).map(async ({ screenshot_path: screenshotPath, ...order }) => ({
        ...order,
        code: orderCode(order),
        product_title: titles.get(order.product_id) || "Deleted product",
        has_screenshot: Boolean(screenshotPath),
        screenshot_url: screenshotPath ? await storage.signedUrl(screenshotPath) : null,
      })));
      return res.json({ orders: list });
    } catch (error) { return fail(res, error); }
  });

  router.patch("/orders/:id", requireUser, async (req, res) => {
    try {
      const { data: order, error } = await db.from("product_orders").select("*").eq("id", req.params.id).eq("owner_id", req.productUser.id).maybeSingle();
      if (error) throw error;
      if (!order) return res.status(404).json({ error: "Order not found." });
      const status = String(req.body.status || "");
      if (!canChangeOrder(order.status, status)) return res.status(400).json({ error: `This order can't change from ${order.status.replace("_", " ")} to ${status.replace("_", " ")}.` });
      const fields = { status, updated_at: stamp() };
      if (status === "paid") fields.paid_at = stamp();
      const { data, error: updateError } = await db.from("product_orders").update(fields).eq("id", order.id).select().single();
      if (updateError) throw updateError;
      const { data: product } = await db.from("digital_products").select(PRODUCT_FIELDS).eq("id", order.product_id).maybeSingle();
      if (product && status === "paid") {
        // Order links are stored hashed, so the email gets its own link; the
        // buyer's original order link keeps working too.
        const token = createLookupToken();
        await db.from("product_orders").update({ email_token_hash: hashLookupToken(token) }).eq("id", order.id);
        await sendDownloadEmail(order, product, token);
      }
      if (product && status === "rejected") {
        await notify({ to: order.buyer_email, subject: `Payment not received: ${product.title}`, html: emailHtml("We couldn't confirm your payment", [`Hi ${order.buyer_name},`, `The creator couldn't find your payment for “${product.title}”. If you paid, reply to the creator on Instagram with your UPI reference.`]) });
      }
      return res.json({ order: { id: data.id, status: data.status, paid_at: data.paid_at || null } });
    } catch (error) { return fail(res, error); }
  });

  router.post("/", requireUser, async (req, res) => {
    try {
      const title = cleanText(req.body.title, 120);
      if (!title) return res.status(400).json({ error: "Add a product title." });
      const price = req.body.price_paise === undefined ? 0 : validatePricePaise(req.body.price_paise);
      if (price === null) return res.status(400).json({ error: "Set a price of ₹10 or more, or make it free." });
      const record = {
        owner_id: req.productUser.id,
        owner_email: req.productUser.email || null,
        slug: slugify(title),
        title,
        description: cleanText(req.body.description, 2000),
        button_text: cleanText(req.body.button_text, 30) || "Buy now",
        price_paise: price,
        status: "draft",
      };
      const { data, error } = await db.from("digital_products").insert(record).select(PRODUCT_FIELDS).single();
      if (error) throw error;
      return res.status(201).json({ product: ownerView(data) });
    } catch (error) { return fail(res, error); }
  });

  router.get("/:id", requireUser, async (req, res) => {
    try {
      const product = await ownedProduct(req);
      if (!product || product.status === "archived") return res.status(404).json({ error: "Product not found." });
      const [{ data: orders = [] }, seller] = await Promise.all([
        db.from("product_orders").select("id,product_id,status,amount_paise").eq("product_id", product.id),
        sellerFor(req.productUser.id),
      ]);
      return res.json({ product: ownerView(product, orders || []), seller: seller || null });
    } catch (error) { return fail(res, error); }
  });

  router.patch("/:id", requireUser, async (req, res) => {
    try {
      const product = await ownedProduct(req);
      if (!product || product.status === "archived") return res.status(404).json({ error: "Product not found." });
      const fields = {};
      if ("title" in req.body) {
        fields.title = cleanText(req.body.title, 120);
        if (!fields.title) return res.status(400).json({ error: "Add a product title." });
      }
      if ("description" in req.body) fields.description = cleanText(req.body.description, 2000);
      if ("button_text" in req.body) fields.button_text = cleanText(req.body.button_text, 30) || "Buy now";
      if ("price_paise" in req.body) {
        fields.price_paise = validatePricePaise(req.body.price_paise);
        if (fields.price_paise === null) return res.status(400).json({ error: "Set a price of ₹10 or more, or make it free." });
      }
      if ("status" in req.body) {
        const status = String(req.body.status);
        if (!["draft", "published"].includes(status)) return res.status(400).json({ error: "Unknown product status." });
        if (status === "published") {
          const problems = publishProblems({ ...product, ...fields }, await sellerFor(req.productUser.id));
          if (problems.length) return res.status(400).json({ error: problems[0], problems });
        }
        fields.status = status;
      }
      const updated = await updateProduct(product.id, fields);
      return res.json({ product: ownerView(updated) });
    } catch (error) { return fail(res, error); }
  });

  router.delete("/:id", requireUser, async (req, res) => {
    try {
      const product = await ownedProduct(req);
      if (!product) return res.status(404).json({ error: "Product not found." });
      const { data: orders = [] } = await db.from("product_orders").select("id").eq("product_id", product.id);
      if ((orders || []).length) {
        // Buyers keep their downloads, so a product with orders is only hidden.
        await updateProduct(product.id, { status: "archived" });
      } else {
        const { error } = await db.from("digital_products").delete().eq("id", product.id);
        if (error) throw error;
        await Promise.all([storage.remove(product.file_path), storage.remove(product.cover_path)]).catch(() => {});
      }
      return res.sendStatus(204);
    } catch (error) { return fail(res, error); }
  });

  router.put("/:id/file", requireUser, rawPdf, async (req, res) => {
    try {
      const product = await ownedProduct(req);
      if (!product || product.status === "archived") return res.status(404).json({ error: "Product not found." });
      const type = detectFileType(req.body);
      if (!type || type.mime !== "application/pdf") return res.status(400).json({ error: "Upload a PDF file." });
      const key = `${req.productUser.id}/${product.id}/file-${Date.now()}.pdf`;
      await storage.put(key, req.body, type.mime);
      const updated = await updateProduct(product.id, { file_path: key, file_name: safeFileName(decodeHeader(req.get("x-file-name"))), file_size: req.body.length });
      if (product.file_path) storage.remove(product.file_path).catch(() => {});
      return res.json({ product: ownerView(updated) });
    } catch (error) { return fail(res, error); }
  });

  router.put("/:id/cover", requireUser, rawImage, async (req, res) => {
    try {
      const product = await ownedProduct(req);
      if (!product || product.status === "archived") return res.status(404).json({ error: "Product not found." });
      const type = detectFileType(req.body);
      if (!type || type.mime === "application/pdf") return res.status(400).json({ error: "Upload a JPG, PNG or WebP image." });
      const key = `${req.productUser.id}/${product.id}/cover-${Date.now()}.${type.ext}`;
      await storage.put(key, req.body, type.mime);
      const updated = await updateProduct(product.id, { cover_path: key });
      if (product.cover_path) storage.remove(product.cover_path).catch(() => {});
      return res.json({ product: ownerView(updated) });
    } catch (error) { return fail(res, error); }
  });

  router.delete("/:id/cover", requireUser, async (req, res) => {
    try {
      const product = await ownedProduct(req);
      if (!product) return res.status(404).json({ error: "Product not found." });
      const updated = await updateProduct(product.id, { cover_path: null });
      if (product.cover_path) storage.remove(product.cover_path).catch(() => {});
      return res.json({ product: ownerView(updated) });
    } catch (error) { return fail(res, error); }
  });

  /* ---------- Public checkout ---------- */

  async function publishedProduct(slug) {
    const { data, error } = await db.from("digital_products").select(PRODUCT_FIELDS).eq("slug", String(slug || "").toLowerCase()).eq("status", "published").maybeSingle();
    if (error) throw error;
    return data;
  }

  async function orderByToken(token) {
    const hash = hashLookupToken(String(token || ""));
    for (const column of ["lookup_token_hash", "email_token_hash"]) {
      const { data, error } = await db.from("product_orders").select("*").eq(column, hash).maybeSingle();
      if (error) throw error;
      if (data) return data;
    }
    return null;
  }

  function publicProduct(product, seller) {
    return {
      slug: product.slug, title: product.title, description: product.description, button_text: product.button_text,
      price_paise: product.price_paise, cover_url: coverUrl(product), file_name: product.file_name, file_size: product.file_size,
      seller: { display_name: seller?.display_name || null },
    };
  }

  router.get("/public/cover/:id", async (req, res) => {
    try {
      const { data: product } = await db.from("digital_products").select("id,cover_path,status").eq("id", req.params.id).maybeSingle();
      if (!product?.cover_path || product.status === "archived") return res.status(404).json({ error: "No cover image." });
      const ext = product.cover_path.split(".").pop();
      return await storage.send(res, product.cover_path, { contentType: ext === "jpg" ? "image/jpeg" : `image/${ext}`, cacheSeconds: 3000 });
    } catch (error) { return fail(res, error); }
  });

  router.get("/public/orders/:token", async (req, res) => {
    try {
      if (!allow(`order:${req.ip}`, 60, 60000)) return res.status(429).json({ error: "Please try again shortly." });
      const order = await orderByToken(req.params.token);
      if (!order) return res.status(404).json({ error: "Order not found." });
      const { data: product } = await db.from("digital_products").select(PRODUCT_FIELDS).eq("id", order.product_id).maybeSingle();
      if (!product) return res.status(404).json({ error: "This product is no longer available." });
      const seller = await sellerFor(product.owner_id);
      res.set("Cache-Control", "no-store");
      return res.json({
        order: {
          code: orderCode(order), status: order.status, amount_paise: order.amount_paise, buyer_name: order.buyer_name,
          created_at: order.created_at, submitted_at: order.submitted_at, paid_at: order.paid_at,
          downloads_left: Math.max(0, MAX_DOWNLOADS - (order.download_count || 0)),
        },
        product: publicProduct(product, seller),
        payment: ["pending_payment", "rejected"].includes(order.status) ? paymentDetails(product, seller, order) : null,
      });
    } catch (error) { return fail(res, error); }
  });

  router.post("/public/orders/:token/payment", async (req, res) => {
    try {
      if (!allow(`proof:${req.ip}`, 10, 600000)) return res.status(429).json({ error: "Please try again later." });
      const order = await orderByToken(req.params.token);
      if (!order) return res.status(404).json({ error: "Order not found." });
      if (!["pending_payment", "rejected"].includes(order.status)) return res.status(400).json({ error: "This order doesn't need a payment right now." });
      const reference = cleanText(req.body.payment_reference, 64);
      const screenshot = String(req.body.screenshot || "");
      if (!reference && !screenshot) return res.status(400).json({ error: "Add your UPI reference number or a payment screenshot." });
      let screenshotPath = null;
      if (screenshot) {
        const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(screenshot);
        const bytes = match ? Buffer.from(match[1], "base64") : null;
        const type = bytes && detectFileType(bytes);
        if (!type || type.mime === "application/pdf" || bytes.length > 3 * 1024 * 1024) return res.status(400).json({ error: "Upload a PNG, JPG or WebP screenshot under 3 MB." });
        screenshotPath = `${order.owner_id}/${order.product_id}/proof-${order.id}-${Date.now()}.${type.ext}`;
        await storage.put(screenshotPath, bytes, type.mime);
      }
      const { error } = await db.from("product_orders").update({
        status: "payment_review", payment_reference: reference || null, screenshot_path: screenshotPath, submitted_at: stamp(), updated_at: stamp(),
      }).eq("id", order.id);
      if (error) throw error;
      const { data: product } = await db.from("digital_products").select("title,owner_email").eq("id", order.product_id).maybeSingle();
      if (product?.owner_email) {
        await notify({ to: product.owner_email, subject: `Check a payment: ${formatRupees(order.amount_paise)} for ${product.title}`, html: emailHtml("A buyer says they've paid", [`${order.buyer_name} (${order.buyer_email}) paid ${formatRupees(order.amount_paise)} for “${product.title}”.`, reference ? `UPI reference: ${reference}` : "They attached a payment screenshot.", "Check your UPI app, then mark the order paid in JustDMs to send their download."], { href: `${frontendUrl().replace(/\/$/, "")}/products?tab=orders`, label: "Review the order" }) });
      }
      return res.json({ status: "payment_review" });
    } catch (error) { return fail(res, error); }
  });

  router.get("/public/orders/:token/download", async (req, res) => {
    try {
      if (!allow(`download:${req.ip}`, 30, 600000)) return res.status(429).json({ error: "Too many downloads. Please try again later." });
      const order = await orderByToken(req.params.token);
      if (!order) return res.status(404).json({ error: "Order not found." });
      if (order.status !== "paid") return res.status(403).json({ error: "Your download unlocks once the payment is confirmed." });
      if ((order.download_count || 0) >= MAX_DOWNLOADS) return res.status(403).json({ error: "This order has reached its download limit. Contact the creator for help." });
      const { data: product } = await db.from("digital_products").select(PRODUCT_FIELDS).eq("id", order.product_id).maybeSingle();
      if (!product?.file_path) return res.status(404).json({ error: "This file is no longer available." });
      await db.from("product_orders").update({ download_count: (order.download_count || 0) + 1, updated_at: stamp() }).eq("id", order.id);
      return await storage.send(res, product.file_path, { contentType: "application/pdf", downloadName: product.file_name || "guide.pdf" });
    } catch (error) { return fail(res, error); }
  });

  router.get("/public/:slug", async (req, res) => {
    try {
      const product = await publishedProduct(req.params.slug);
      if (!product || !(await sellerIsPro(product))) return res.status(404).json({ error: "This product isn't available." });
      return res.json({ product: publicProduct(product, await sellerFor(product.owner_id)) });
    } catch (error) { return fail(res, error); }
  });

  router.post("/public/:slug/orders", async (req, res) => {
    try {
      if (!allow(`buy:${req.ip}`, 8, 600000)) return res.status(429).json({ error: "Too many attempts. Please try again later." });
      if (req.body.website) return res.status(400).json({ error: "Unable to create the order." });
      const product = await publishedProduct(req.params.slug);
      if (!product || !(await sellerIsPro(product))) return res.status(404).json({ error: "This product isn't available." });
      const buyerName = cleanText(req.body.buyer_name, 120);
      const buyerEmail = cleanText(req.body.buyer_email, 254).toLowerCase();
      if (!buyerName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) return res.status(400).json({ error: "Enter your name and a valid email." });
      const seller = await sellerFor(product.owner_id);
      if (product.price_paise > 0 && !seller?.upi_id) return res.status(400).json({ error: "This creator hasn't set up payments yet." });
      const token = createLookupToken();
      const free = product.price_paise === 0;
      const { data: order, error } = await db.from("product_orders").insert({
        product_id: product.id, owner_id: product.owner_id, buyer_name: buyerName, buyer_email: buyerEmail,
        amount_paise: product.price_paise, status: free ? "paid" : "pending_payment", paid_at: free ? stamp() : null,
        lookup_token_hash: hashLookupToken(token), download_count: 0,
      }).select().single();
      if (error) throw error;
      if (free) await sendDownloadEmail(order, product, token);
      return res.status(201).json({ token, order: { code: orderCode(order), status: order.status, amount_paise: order.amount_paise }, payment: paymentDetails(product, seller, order) });
    } catch (error) { return fail(res, error); }
  });

  return router;
}

module.exports = { createProductsRouter };
