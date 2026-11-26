import express from "express";
import path, { dirname } from "path";
import passport from "passport";
import session from "express-session";
import flash from "connect-flash";
import compression from "compression";
import dotenv from "dotenv";
import { fileURLToPath } from "url";

import connectDB from "./config/db.js";
import initializePassport from "./config/passport.js"; // ✅ Passport config
import { ensureAuthenticated } from "./middleware/authMiddleware.js";
import indexRouter from "./routes/index.routes.js";
import authRouter from "./routes/auth.route.js";
import userRouter from "./routes/user.route.js";
import adminRouter from "./routes/admin.route.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4000;

// Render (and most hosts) terminate TLS in front of the app.
// Required so req.ip / rate limiting sees the real client IP.
app.set("trust proxy", 1);
app.disable("x-powered-by");

// --------------------- VIEW ENGINE ---------------------
app.set("views", path.join(__dirname, "views"));
app.set("view engine", "ejs");

// --------------------- SESSION SETUP ---------------------
app.use(
  session({
    secret: process.env.SESSION_SECRET || "mycon", // Moved to environment variable for safety
    resave: false,
    saveUninitialized: false,
  }),
);

// --------------------- PASSPORT INIT ---------------------
initializePassport(passport); // ✅ Initialize Passport strategy
app.use(passport.initialize());
app.use(passport.session());

// --------------------- MIDDLEWARE ---------------------
// Compress text responses (HTML/CSS/JS/JSON) to cut egress.
app.use(compression());

// Single place for body parsers with limits enforced globally
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Flash messages setup
app.use(flash());
app.use((req, res, next) => {
  res.locals.success_msg = req.flash("success_msg");
  res.locals.error_msg = req.flash("error_msg");
  res.locals.error = req.flash("error");
  next();
});

// ---- Bandwidth protection for heavy media ----
const HEAVY_MEDIA = /\.(mp4|webm|mov|pdf)$/i;
// AI crawlers / scrapers that mirror whole sites (incl. large media).
const BLOCKED_BOTS =
  /(GPTBot|CCBot|ClaudeBot|anthropic-ai|Bytespider|Amazonbot|Applebot-Extended|FacebookBot|meta-externalagent|PerplexityBot|cohere-ai|Google-Extended|Diffbot|Omgilibot|ImagesiftBot|DataForSeoBot|SemrushBot|AhrefsBot|MJ12bot|DotBot|PetalBot|SeznamBot)/i;

app.use((req, res, next) => {
  if (
    HEAVY_MEDIA.test(req.path) &&
    BLOCKED_BOTS.test(req.get("user-agent") || "")
  ) {
    return res.status(403).type("text/plain").send("Forbidden");
  }
  next();
});

// Log heavy-media requests so you can see which paths/IPs/agents are eating
// bandwidth in the Render logs.
app.use((req, res, next) => {
  if (HEAVY_MEDIA.test(req.path)) {
    res.on("finish", () => {
      const bytes = res.getHeader("Content-Length") || "?";
      console.log(
        `[media] ${req.ip} ${req.method} ${req.path} ${res.statusCode} ${bytes} bytes ua="${req.get("user-agent") || "-"}"`,
      );
    });
  }
  next();
});

// The redemption PDF is only meant for logged-in users. Keeping it behind
// auth prevents crawlers/leechers from pulling it anonymously.
app.use(/^\/files\/NESARA-RC-PROTOCOLS.*\.pdf$/i, ensureAuthenticated);
app.get("/files/NESARA-RC-PROTOCOLS-1.pdf", (req, res) => {
  res.redirect(301, "/files/NESARA-RC-PROTOCOLS-web.pdf");
});

app.use(
  express.static(path.join(__dirname, "public"), {
    dotfiles: "deny",
    index: false,
    maxAge: "7d",
    setHeaders(res, filePath) {
      // Large media: cache for a day; other assets: a week.
      if (HEAVY_MEDIA.test(filePath)) {
        res.setHeader("Cache-Control", "public, max-age=86400");
      } else {
        res.setHeader("Cache-Control", "public, max-age=604800");
      }
    },
  }),
);

// Current logged-in user (for views)
app.use((req, res, next) => {
  res.locals.currentUser = req.user;
  next();
});

// --------------------- ROUTES ---------------------
app.get("/", (req, res) => {
  res.render("index");
});

app.use("/", indexRouter);
app.use("/auth", authRouter);
app.use("/secure", userRouter);
app.use("/admin", adminRouter);

// --------------------- START SERVER ---------------------
const startServer = async () => {
  try {
    await connectDB();
    app.listen(PORT, () => {
      console.log(`✅ Server running on port: ${PORT}`);
    });
  } catch (error) {
    console.error("❌ Failed to start server:", error);
  }
};

startServer();
