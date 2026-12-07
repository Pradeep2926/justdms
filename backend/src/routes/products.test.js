const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// A throwaway local database and upload folder for this file only.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "justdms-products-"));
process.env.LOCAL_DB_PATH = path.join(tmp, "db.json");
const db = require("../lib/localStore");
const express = require("express");
const { createProductsRouter } = require("./products.routes");
const { createProductStorage } = require("../lib/productStorage");

const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(64, 32)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

const proLapsed = new Set();

async function startServer() {
  const emails = [];
  const app = express();
  app.use(express.json());
  app.use("/products", createProductsRouter({
    db,
    storage: createProductStorage({ db, localDir: path.join(tmp, "uploads") }),
    getUser: async (req) => (req.headers["x-test-user"] ? { id: req.headers["x-test-user"], email: `${req.headers["x-test-user"]}@creator.test` } : null),
    sendEmail: async (message) => { emails.push(message); return {}; },
    frontendUrl: () => "https://justdms.test",
    isPro: async (email) => !String(email || "").startsWith("free") && !proLapsed.has(email),
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/products`;
  const call = async (method, url, { user, json, body, headers = {} } = {}) => {
    const response = await fetch(base + url, {
      method, redirect: "manual",
      headers: { ...(user ? { "x-test-user": user } : {}), ...(json ? { "content-type": "application/json" } : {}), ...headers },
      body: json ? JSON.stringify(json) : body,
    });
    const type = response.headers.get("content-type") || "";
    return { status: response.status, headers: response.headers, body: type.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer()) };
  };
  return { call, emails, close: () => server.close() };
}

test("a creator sells a PDF end to end with manual UPI confirmation", async (t) => {
  const { call, emails, close } = await startServer();
  t.after(close);

  // Creating needs a signed-in creator.
  assert.equal((await call("POST", "/", { json: { title: "Guide" } })).status, 401);

  const created = await call("POST", "/", { user: "alice", json: { title: "Reels Playbook", description: "30 hooks", price_paise: 19900 } });
  assert.equal(created.status, 201);
  const id = created.body.product.id;
  assert.equal(created.body.product.status, "draft");

  // Publishing is blocked until a PDF and UPI ID are in place.
  let publish = await call("PATCH", `/${id}`, { user: "alice", json: { status: "published" } });
  assert.equal(publish.status, 400);
  assert.deepEqual(publish.body.problems, ["Upload the PDF buyers will download.", "Add your UPI ID so buyers can pay you."]);

  assert.equal((await call("PUT", `/${id}/file`, { user: "alice", body: PNG, headers: { "content-type": "application/pdf" } })).status, 400);
  const uploaded = await call("PUT", `/${id}/file`, { user: "alice", body: PDF, headers: { "content-type": "application/pdf", "x-file-name": encodeURIComponent("Reels Playbook.pdf") } });
  assert.equal(uploaded.status, 200);
  assert.equal(uploaded.body.product.file_name, "Reels Playbook.pdf");
  assert.equal((await call("PUT", `/${id}/cover`, { user: "alice", body: PNG, headers: { "content-type": "image/png" } })).status, 200);
  assert.equal((await call("PUT", "/settings", { user: "alice", json: { upi_id: "not a upi" } })).status, 400);
  assert.equal((await call("PUT", "/settings", { user: "alice", json: { display_name: "Alice", upi_id: "alice@okhdfcbank", upi_name: "Alice K" } })).status, 200);
  publish = await call("PATCH", `/${id}`, { user: "alice", json: { status: "published" } });
  assert.equal(publish.status, 200);
  const slug = publish.body.product.slug;

  // Another creator can't touch it.
  assert.equal((await call("PATCH", `/${id}`, { user: "mallory", json: { price_paise: 0 } })).status, 404);

  // A buyer sees the public page and places an order.
  const page = await call("GET", `/public/${slug}`);
  assert.equal(page.body.product.title, "Reels Playbook");
  assert.equal(page.body.product.seller.display_name, "Alice");
  assert.equal(page.body.product.file_path, undefined);
  const cover = await call("GET", page.body.product.cover_url.replace("/products", ""));
  assert.equal(cover.status, 200);

  assert.equal((await call("POST", `/public/${slug}/orders`, { json: { buyer_name: "Bo", buyer_email: "nope" } })).status, 400);
  const order = await call("POST", `/public/${slug}/orders`, { json: { buyer_name: "Bo", buyer_email: "Bo@Buyer.test" } });
  assert.equal(order.status, 201);
  assert.equal(order.body.order.status, "pending_payment");
  assert.match(order.body.payment.upi_url, /^upi:\/\/pay\?pa=alice%40okhdfcbank&pn=Alice\+K&cu=INR&am=199\.00/);
  const token = order.body.token;

  // No download before payment.
  assert.equal((await call("GET", `/public/orders/${token}/download`)).status, 403);

  // The buyer submits their UPI reference; the creator is emailed.
  assert.equal((await call("POST", `/public/orders/${token}/payment`, { json: {} })).status, 400);
  assert.equal((await call("POST", `/public/orders/${token}/payment`, { json: { payment_reference: "412345678901" } })).status, 200);
  assert.equal((await call("GET", `/public/orders/${token}`)).body.order.status, "payment_review");
  assert.equal(emails.at(-1).to, "alice@creator.test");

  // The creator confirms the payment; the buyer gets a download email.
  const orders = await call("GET", "/orders", { user: "alice" });
  assert.equal(orders.body.orders.length, 1);
  assert.equal(orders.body.orders[0].payment_reference, "412345678901");
  assert.equal((await call("PATCH", `/orders/${orders.body.orders[0].id}`, { user: "mallory", json: { status: "paid" } })).status, 404);
  assert.equal((await call("PATCH", `/orders/${orders.body.orders[0].id}`, { user: "alice", json: { status: "paid" } })).status, 200);
  const downloadEmail = emails.at(-1);
  assert.equal(downloadEmail.to, "bo@buyer.test");
  const emailToken = /\/order\/([\w-]+)/.exec(downloadEmail.html)[1];

  // Both the original order link and the emailed link download the PDF.
  const download = await call("GET", `/public/orders/${token}/download`);
  assert.equal(download.status, 200);
  assert.ok(download.body.equals(PDF));
  assert.match(download.headers.get("content-disposition"), /Reels Playbook\.pdf/);
  assert.equal((await call("GET", `/public/orders/${emailToken}/download`)).status, 200);
  assert.equal((await call("GET", `/public/orders/${token}`)).body.order.downloads_left, 8);

  // Paid orders can't be rejected afterwards, and sales show on the product.
  assert.equal((await call("PATCH", `/orders/${orders.body.orders[0].id}`, { user: "alice", json: { status: "rejected" } })).status, 400);
  const list = await call("GET", "/", { user: "alice" });
  assert.deepEqual(list.body.products[0].stats, { paid_orders: 1, revenue_paise: 19900, awaiting_review: 0 });
});

test("free products unlock the download straight away", async (t) => {
  const { call, emails, close } = await startServer();
  t.after(close);
  const { body } = await call("POST", "/", { user: "carol", json: { title: "Free checklist", price_paise: 0 } });
  await call("PUT", `/${body.product.id}/file`, { user: "carol", body: PDF, headers: { "content-type": "application/pdf" } });
  const published = await call("PATCH", `/${body.product.id}`, { user: "carol", json: { status: "published" } });
  assert.equal(published.status, 200);
  const order = await call("POST", `/public/${published.body.product.slug}/orders`, { json: { buyer_name: "Dee", buyer_email: "dee@buyer.test" } });
  assert.equal(order.body.order.status, "paid");
  assert.equal(order.body.payment, null);
  assert.equal(emails.at(-1).to, "dee@buyer.test");
  assert.equal((await call("GET", `/public/orders/${order.body.token}/download`)).status, 200);
});

test("drafts are hidden from buyers and a product with orders is archived, not deleted", async (t) => {
  const { call, close } = await startServer();
  t.after(close);
  const { body } = await call("POST", "/", { user: "erin", json: { title: "Draft guide" } });
  assert.equal((await call("GET", `/public/${body.product.slug}`)).status, 404);
  assert.equal((await call("POST", `/public/${body.product.slug}/orders`, { json: { buyer_name: "F", buyer_email: "f@x.test" } })).status, 404);
  await call("PUT", `/${body.product.id}/file`, { user: "erin", body: PDF });
  await call("PATCH", `/${body.product.id}`, { user: "erin", json: { status: "published" } });
  const order = await call("POST", `/public/${body.product.slug}/orders`, { json: { buyer_name: "F", buyer_email: "f@x.test" } });
  assert.equal((await call("DELETE", `/${body.product.id}`, { user: "erin" })).status, 204);
  assert.equal((await call("GET", "/", { user: "erin" })).body.products.length, 0);
  assert.equal((await call("GET", `/public/${body.product.slug}`)).status, 404);
  // The buyer keeps their download.
  assert.equal((await call("GET", `/public/orders/${order.body.token}/download`)).status, 200);
});

test("free creators can't use Digital Products, and lapsed Pro stops new sales", async () => {
  const { call, close } = await startServer();
  try {
    const blocked = await call("GET", "/", { user: "free-creator" });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, "PRO_REQUIRED");

    await call("PUT", "/settings", { user: "lapse-creator", json: { upi_id: "lapse@okaxis", display_name: "Lapse" } });
    const created = await call("POST", "/", { user: "lapse-creator", json: { title: "Lapse Guide", price: 0 } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.product.id;
    await call("PUT", `/${id}/file`, { user: "lapse-creator", body: PDF, headers: { "content-type": "application/pdf", "x-file-name": "g.pdf" } });
    const published = await call("PATCH", `/${id}`, { user: "lapse-creator", json: { status: "published" } });
    const slug = published.body.product.slug;
    assert.equal((await call("GET", `/public/${slug}`)).status, 200);

    proLapsed.add("lapse-creator@creator.test");
    assert.equal((await call("GET", `/public/${slug}`)).status, 404);
    const order = await call("POST", `/public/${slug}/orders`, { json: { buyer_name: "B", buyer_email: "b@buyer.test" } });
    assert.equal(order.status, 404);
  } finally { close(); }
});
