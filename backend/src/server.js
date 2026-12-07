const express = require("express");
const cors = require("cors");
require("dotenv").config();
require("dotenv").config({ path: ".env.local", override: true });

const authRoutes = require("./routes/auth.routes");
const instagramRoutes = require("./routes/instagram.routes");
const automationRoutes = require("./routes/automation.routes");
const webhookRoutes = require("./routes/webhook.routes");
const billingRoutes = require("./routes/billing.routes");
const bioRoutes = require("./routes/bio.routes");
const bookingRoutes = require("./routes/booking.routes");
const resourceRoutes = require("./routes/resource.routes");
const referralRoutes = require("./routes/referral.routes");
const { expireBookingHolds } = bookingRoutes;

const app = express();
const allowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://justdms.in",
  "https://www.justdms.in",
  process.env.FRONTEND_URL,
].filter(Boolean);

/**
 * =============================
 * MIDDLEWARES
 * =============================
 */
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
  })
);

// Required for Meta webhooks (safe even if unused)
app.use(
  express.json({
    limit: "4mb",
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);

/**
 * =============================
 * ROUTES
 * =============================
 */
app.use("/auth", authRoutes);
app.use("/onboarding", require("./routes/onboarding.routes"));
app.use("/instagram", instagramRoutes);
app.use("/automation", automationRoutes);
app.use("/webhook", webhookRoutes);
app.use("/billing", billingRoutes);
app.use("/bio", bioRoutes);
app.use("/booking", bookingRoutes);
app.use("/products", require("./routes/products.routes").createProductsRouter({
  db: require("./lib/supabase"),
  getUser: (req) => require("./lib/requestUser").getRequestUser(req),
  sendEmail: require("./services/bookingEmail.service").sendBookingEmail,
}));
app.use("/contacts", require("./routes/contacts.routes").createContactsRouter({
  db: require("./lib/supabase"),
  getUser: (req) => require("./lib/requestUser").getRequestUser(req),
}));
app.use("/resource", resourceRoutes);
app.use("/referrals", referralRoutes);
app.use("/admin", require("./routes/admin.routes"));

/**
 * =============================
 * HEALTH CHECK
 * =============================
 */
app.get("/", (req, res) => {
  res.status(200).send("Backend running");
});

/**
 * =============================
 * SERVER START
 * =============================
 */
const PORT = Number(process.env.PORT || 5001);
const HOST = process.env.HOST || "127.0.0.1";

const server = app.listen(PORT, HOST, () => {
  console.log(`🚀 Backend running on http://${HOST}:${PORT}`);
});

server.on("error", (error) => {
  console.error("❌ Backend listen error:", error);
  process.exitCode = 1;
});

const bookingExpiryTimer = setInterval(() => {
  expireBookingHolds().catch((error) => console.error("Booking expiration failed:", error));
}, 60 * 1000);
bookingExpiryTimer.unref();
