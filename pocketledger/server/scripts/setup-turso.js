import dotenv from "dotenv";
import { createClient } from "@libsql/client";

dotenv.config({ path: "./server/.env" });

const db = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN
});

const statements = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'MYR',
    language TEXT NOT NULL DEFAULT 'en',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    theme TEXT NOT NULL DEFAULT 'purple'
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('income','expense')),
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    currency TEXT NOT NULL,
    category TEXT NOT NULL,
    merchant TEXT,
    note TEXT,
    transaction_date TEXT NOT NULL,
    attachment_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, transaction_date)`,
  `CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_password_resets_expiry ON password_resets(expires_at)`
];

try {
  for (const sql of statements) {
    await db.execute(sql);
  }

  const columns = await db.execute("PRAGMA table_info(transactions)");
  const existingColumns = new Set(columns.rows.map(column => column.name));

  if (!existingColumns.has("myr_amount_cents")) {
    await db.execute(
      "ALTER TABLE transactions ADD COLUMN myr_amount_cents INTEGER"
    );
    console.log("Added myr_amount_cents.");
  }

  if (!existingColumns.has("exchange_rate")) {
    await db.execute(
      "ALTER TABLE transactions ADD COLUMN exchange_rate REAL"
    );
    console.log("Added exchange_rate.");
  }

  await db.execute({
    sql: `UPDATE transactions
          SET myr_amount_cents = amount_cents,
              exchange_rate = 1
          WHERE currency = 'MYR'
            AND myr_amount_cents IS NULL`,
    args: []
  });

  console.log("Database setup and currency migration completed.");
} finally {
  await db.close();
}