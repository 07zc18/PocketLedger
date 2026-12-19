import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

import { db, closeDatabase } from "./db.js";
import { env } from "./env.js";
import {
  register,
  login,
  logout,
  requireAuth,
  forgotPassword,
  resetPassword
} from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "../../");
const clientDist = path.join(projectRoot, "client", "dist");

fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

const app = express();

app.use(helmet({
  crossOriginResourcePolicy: { policy: "same-site" },
  contentSecurityPolicy: {
    directives: {
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
      connectSrc: ["'self'", "data:"],
      workerSrc: ["'self'", "blob:"],
      imgSrc: ["'self'", "data:", "blob:"],
      frameSrc: ["'self'", "blob:"]
    }
  }
}));

app.use((req, res, next) => {
  res.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    "base-uri 'self'",
    "font-src 'self' https: data:",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "script-src-attr 'none'",
    "style-src 'self' https: 'unsafe-inline'",
    "upgrade-insecure-requests",
    "connect-src 'self' data:",
    "worker-src 'self' blob:",
    "frame-src 'self' blob:"
  ].join("; "));
  next();
});
app.use(cors({
  origin: env.CLIENT_ORIGIN,
  credentials: true
}));

app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.use((req, _res, next) => {
  req.db = db;
  next();
});

// Express 4 async error handler
const asyncRoute = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

const supportedCurrencies = new Set([
  "MYR", "USD", "SGD", "GBP", "EUR",
  "AUD", "JPY", "CNY", "THB", "IDR"
]);
const transactionCategories = {
  expense: new Set([
    "Food & Dining", "Transportation", "Shopping", "Bills & Utilities",
    "Housing", "Healthcare", "Education", "Entertainment", "Travel",
    "Personal Care", "Gifts & Donations", "Fees & Charges", "Other Expenses"
  ]),
  income: new Set([
    "Salary", "Freelance", "Business", "Investment", "Interest",
    "Rental Income", "Bonus", "Refund", "Gifts Received", "Other Income"
  ])
};

const exchangeRateCache = new Map();
const EXCHANGE_RATE_CACHE_MS = 60 * 60 * 1000;

async function getMyrRate(currency) {
  if (currency === "MYR") return 1;

  const cached = exchangeRateCache.get(currency);

  if (cached && Date.now() - cached.timestamp < EXCHANGE_RATE_CACHE_MS) {
    return cached.rate;
  }

  const response = await fetch(
    `https://api.frankfurter.app/latest?from=${currency}&to=MYR`,
    { signal: AbortSignal.timeout(10000) }
  );

  if (!response.ok) {
    throw new Error("Exchange rate service is unavailable.");
  }

  const data = await response.json();
  const rate = Number(data?.rates?.MYR);

  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("A valid MYR exchange rate was not returned.");
  }

  exchangeRateCache.set(currency, {
    rate,
    timestamp: Date.now()
  });

  return rate;
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false
});

// Health
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "pocketly-api"
  });
});

// Authentication
app.post("/api/auth/register", authLimiter, asyncRoute(register));
app.post("/api/auth/login", authLimiter, asyncRoute(login));
app.post("/api/auth/forgot-password", authLimiter, asyncRoute(forgotPassword));
app.post("/api/auth/reset-password", authLimiter, asyncRoute(resetPassword));
app.post("/api/auth/logout", asyncRoute(logout));

app.get("/api/auth/me", asyncRoute(requireAuth), (req, res) => {
  res.json({ user: req.user });
});

// Currency conversion preview
app.get(
  "/api/currency/convert",
  asyncRoute(requireAuth),
  asyncRoute(async (req, res) => {
    const currency = String(req.query.from || "").toUpperCase();
    const amount = Number(req.query.amount);

    if (
      !supportedCurrencies.has(currency) ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 100000000
    ) {
      return res.status(400).json({
        error: "Invalid currency or amount."
      });
    }

    try {
      const rate = await getMyrRate(currency);

      res.json({
        currency,
        amount,
        rate,
        myrAmount: Number((amount * rate).toFixed(2))
      });
    } catch {
      res.status(503).json({
        error: "Unable to retrieve the exchange rate. Please try again."
      });
    }
  })
);

// Theme
app.put("/api/auth/theme", asyncRoute(requireAuth), asyncRoute(async (req, res) => {
  const allowedThemes = new Set(["purple", "black", "white", "warm", "tech"]);
  const theme = req.body?.theme;

  if (!allowedThemes.has(theme)) {
    return res.status(400).json({ error: "Invalid theme." });
  }

  await db.execute({
    sql: "UPDATE users SET theme = ? WHERE id = ?",
    args: [theme, req.user.id]
  });

  res.json({ theme });
}));

// Receipt uploads
const storage = multer.memoryStorage();

const allowed = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf"
]);

const upload = multer({
  storage,
  limits: {
    fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    cb(null, allowed.has(file.mimetype));
  }
});

function hasValidFileSignature(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer)) return false;

  if (mimeType === "image/jpeg") {
    return buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff;
  }

  if (mimeType === "image/png") {
    return buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      );
  }

  if (mimeType === "image/webp") {
    return buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP";
  }

  if (mimeType === "application/pdf") {
    return buffer.length >= 5 &&
      buffer.toString("ascii", 0, 5) === "%PDF-";
  }

  if (mimeType === "image/heic") {
    if (buffer.length < 12 ||
        buffer.toString("ascii", 4, 8) !== "ftyp") {
      return false;
    }

    const brand = buffer.toString("ascii", 8, 12);
    return ["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand);
  }

  return false;
}

// Receipt uploads stored in Turso
app.post(
  "/api/attachments",
  asyncRoute(requireAuth),
  (req, res, next) => {
    upload.single("file")(req, res, async (uploadError) => {
      if (uploadError) {
        return res.status(400).json({
          error: uploadError.message || "Upload failed."
        });
      }

      if (!req.file) {
        return res.status(400).json({
          error: "Unsupported file type or missing file."
        });
      }

      const fileBuffer = req.file.buffer;

      if (!hasValidFileSignature(fileBuffer, req.file.mimetype)) {
        return res.status(400).json({
          error: "File content does not match its declared file type."
        });
      }

      const id = randomUUID();
      const originalName = path
        .basename(String(req.file.originalname || "receipt").replace(/\\/g, "/"))
        .slice(0, 180);

      try {
        await db.execute({
          sql: `INSERT INTO attachments
            (id, user_id, original_name, stored_name, mime_type, size_bytes, file_data)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
          args: [
            id,
            req.user.id,
            originalName,
            `${id}.blob`,
            req.file.mimetype,
            req.file.size,
            fileBuffer
          ]
        });

        return res.status(201).json({
          attachment: {
            id,
            name: originalName,
            mimeType: req.file.mimetype,
            size: req.file.size
          }
        });
      } catch (error) {
        return next(error);
      }
    });
  }
);

// List receipts belonging to the signed-in user
app.get(
  "/api/attachments",
  asyncRoute(requireAuth),
  asyncRoute(async (req, res) => {
    const result = await db.execute({
      sql: `SELECT
        a.id,
        a.original_name AS name,
        a.mime_type AS mimeType,
        a.size_bytes AS size,
        a.created_at AS createdAt,
        t.merchant AS merchant,
        t.transaction_date AS transactionDate,
        t.amount_cents AS amountCents,
        t.currency AS currency,
        t.myr_amount_cents AS myrAmountCents,
        t.exchange_rate AS exchangeRate
        FROM attachments a
        LEFT JOIN transactions t
          ON t.attachment_id = a.id AND t.user_id = a.user_id
        WHERE a.user_id = ?
        ORDER BY a.created_at DESC`,
      args: [req.user.id]
    });

    res.json({ attachments: result.rows });
  })
);

// Preview or download receipt
app.get(
  "/api/attachments/:id",
  asyncRoute(requireAuth),
  asyncRoute(async (req, res) => {
    const result = await db.execute({
      sql: `SELECT id, original_name, stored_name, mime_type,
        size_bytes, file_data
        FROM attachments
        WHERE id = ? AND user_id = ?`,
      args: [req.params.id, req.user.id]
    });

    const row = result.rows[0];

    if (!row) {
      return res.status(404).json({
        error: "Attachment not found."
      });
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");

    if (row.file_data) {
      const data = Buffer.from(row.file_data);
      const safeName = String(row.original_name || "receipt")
        .replace(/[\r\n"]/g, "_");

      res.setHeader("Content-Type", row.mime_type);
      res.setHeader("Content-Length", data.length);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${safeName}"`
      );

      return res.send(data);
    }

    // Legacy fallback for receipts stored on disk
    if (!row.stored_name) {
      return res.status(404).json({
        error: "Receipt file not found."
      });
    }

    const filePath = path.join(env.UPLOAD_DIR, row.stored_name);

    res.type(row.mime_type).download(
      filePath,
      row.original_name,
      (error) => {
        if (error && !res.headersSent) {
          if (error.code === "ENOENT") {
            return res.status(404).json({
              error: "Receipt file not found."
            });
          }

          return res.status(500).json({
            error: "Unable to download attachment."
          });
        }
      }
    );
  })
);

// Delete receipt without deleting its transaction
app.delete(
  "/api/attachments/:id",
  asyncRoute(requireAuth),
  asyncRoute(async (req, res) => {
    await db.batch([
      {
        sql: `UPDATE transactions
          SET attachment_id = NULL
          WHERE attachment_id = ? AND user_id = ?`,
        args: [req.params.id, req.user.id]
      },
      {
        sql: `DELETE FROM attachments
          WHERE id = ? AND user_id = ?`,
        args: [req.params.id, req.user.id]
      }
    ], "write");

    res.json({ ok: true });
  })
);
// Transaction list
app.get(
  "/api/transactions",
  asyncRoute(requireAuth),
  asyncRoute(async (req, res) => {
    // Normalize legacy shared-dropdown values without changing transaction kind or amount.
    await db.batch([
      {
        sql: `UPDATE transactions SET category = CASE category
          WHEN 'Food' THEN 'Food & Dining'
          WHEN 'Transport' THEN 'Transportation'
          WHEN 'Bills' THEN 'Bills & Utilities'
          WHEN 'Health' THEN 'Healthcare'
          WHEN 'Other' THEN 'Other Expenses'
          WHEN 'Salary' THEN 'Other Expenses'
          ELSE category END
          WHERE user_id = ? AND kind = 'expense'
          AND category IN ('Food','Transport','Bills','Health','Other','Salary')`,
        args: [req.user.id]
      },
      {
        sql: `UPDATE transactions SET category = 'Other Income'
          WHERE user_id = ? AND kind = 'income'
          AND category IN ('Food','Transport','Shopping','Bills','Health','Education','Entertainment','Other')`,
        args: [req.user.id]
      }
    ], "write");

    const result = await db.execute({
      sql: `SELECT
        id,
        kind,
        amount_cents AS amountCents,
        currency,
        category,
        merchant,
        note,
        transaction_date AS date,
        attachment_id AS attachmentId,
        myr_amount_cents AS myrAmountCents,
        exchange_rate AS exchangeRate
        FROM transactions
        WHERE user_id = ?
        ORDER BY transaction_date DESC, created_at DESC
        LIMIT 500`,
      args: [req.user.id]
    });

    res.json({
      transactions: result.rows
    });
  })
);

// Create transaction
app.post(
  "/api/transactions",
  asyncRoute(requireAuth),
  asyncRoute(async (req, res) => {
    const b = req.body || {};
    const amount = Number(b.amount);

    if (
      !["income", "expense"].includes(b.kind) ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 100000000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ||
      typeof b.category !== "string" ||
      !transactionCategories[b.kind]?.has(b.category.trim())
    ) {
      return res.status(400).json({
        error: "Invalid transaction details."
      });
    }

    const currency = String(b.currency || "MYR").toUpperCase();

    if (!supportedCurrencies.has(currency)) {
      return res.status(400).json({
        error: "Unsupported currency."
      });
    }

    let exchangeRate;

    try {
      exchangeRate = await getMyrRate(currency);
    } catch {
      return res.status(503).json({
        error: "Unable to retrieve the exchange rate. Please try again."
      });
    }

    const amountCents = Math.round(amount * 100);
    const myrAmountCents = Math.round(amount * exchangeRate * 100);

    if (
      !Number.isSafeInteger(amountCents) ||
      !Number.isSafeInteger(myrAmountCents)
    ) {
      return res.status(400).json({
        error: "The converted amount is too large."
      });
    }

    if (b.attachmentId) {
      const attachment = await db.execute({
        sql: "SELECT id FROM attachments WHERE id = ? AND user_id = ?",
        args: [b.attachmentId, req.user.id]
      });

      if (!attachment.rows.length) {
        return res.status(400).json({
          error: "Invalid attachment."
        });
      }
    }

    const id = randomUUID();

    await db.execute({
      sql: `INSERT INTO transactions
        (id, user_id, kind, amount_cents, currency, myr_amount_cents,
         exchange_rate, category, merchant, note, transaction_date,
         attachment_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        req.user.id,
        b.kind,
        amountCents,
        currency,
        myrAmountCents,
        exchangeRate,
        b.category.trim().slice(0, 60),
        String(b.merchant || "").slice(0, 120),
        String(b.note || "").slice(0, 500),
        b.date,
        b.attachmentId || null
      ]
    });

    res.status(201).json({ id });
  })
);

// Delete transaction and its associated receipt
app.delete(
  "/api/transactions/:id",
  asyncRoute(requireAuth),
  asyncRoute(async (req, res) => {
    const transactionResult = await db.execute({
      sql: `SELECT attachment_id
        FROM transactions
        WHERE id = ? AND user_id = ?`,
      args: [req.params.id, req.user.id]
    });

    if (!transactionResult.rows.length) {
      return res.status(404).json({
        error: "Transaction not found."
      });
    }

    const attachmentId = transactionResult.rows[0].attachment_id;

    let storedName = null;

    if (attachmentId) {
      const attachmentResult = await db.execute({
        sql: `SELECT stored_name
          FROM attachments
          WHERE id = ? AND user_id = ?`,
        args: [attachmentId, req.user.id]
      });

      storedName = attachmentResult.rows[0]?.stored_name || null;
    }

    const statements = [
      {
        sql: "DELETE FROM transactions WHERE id = ? AND user_id = ?",
        args: [req.params.id, req.user.id]
      }
    ];

    if (attachmentId) {
      statements.push({
        sql: `DELETE FROM attachments
          WHERE id = ? AND user_id = ?
          AND NOT EXISTS (
            SELECT 1 FROM transactions
            WHERE attachment_id = ? AND user_id = ?
          )`,
        args: [
          attachmentId,
          req.user.id,
          attachmentId,
          req.user.id
        ]
      });
    }

    await db.batch(statements, "write");

    // Remove a legacy disk file only if its attachment row was deleted.
    if (attachmentId && storedName) {
      const remaining = await db.execute({
        sql: "SELECT id FROM attachments WHERE id = ? AND user_id = ?",
        args: [attachmentId, req.user.id]
      });

      if (!remaining.rows.length) {
        const safeName = path.basename(String(storedName));
        const filePath = path.join(env.UPLOAD_DIR, safeName);

        try {
          await fs.promises.unlink(filePath);
        } catch (error) {
          if (error.code !== "ENOENT") {
            console.error("Unable to remove legacy receipt file:", error);
          }
        }
      }
    }

    res.json({ ok: true });
  })
);
// Serve built frontend in production
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));

  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/")) {
      return res.status(404).json({
        error: "API endpoint not found."
      });
    }

    res.sendFile(path.join(clientDist, "index.html"), (error) => {
      if (error) next(error);
    });
  });
}

// Error handler
app.use((err, _req, res, _next) => {
  console.error("Request failed:", err);

  if (res.headersSent) {
    return;
  }

  res.status(500).json({
    error: "Internal server error."
  });
});

// Start server
const server = app.listen(env.PORT, () => {
  console.log(`Pocketly API listening on ${env.PORT}`);
});

// Graceful shutdown
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`${signal} received. Closing Pocketly server...`);

  server.close(async () => {
    try {
      await closeDatabase();
      console.log("Database connection closed.");
      process.exit(0);
    } catch (error) {
      console.error("Database shutdown failed:", error);
      process.exit(1);
    }
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
