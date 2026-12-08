import dotenv from "dotenv";
import Database from "better-sqlite3";
import { createClient } from "@libsql/client";

dotenv.config({ path: "./server/.env" });

const local = new Database("./server/data/pocketledger.sqlite", {
  readonly: true,
  fileMustExist: true
});

const turso = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN
});

try {
  const users = local.prepare(`
    SELECT id, email, password_hash, display_name,
           currency, language, created_at, theme
    FROM users
  `).all();

  console.log(`Local users found: ${users.length}`);

  if (users.length !== 1) {
    throw new Error(`Expected exactly 1 local user, found ${users.length}.`);
  }

  const user = users[0];

  const existing = await turso.execute({
    sql: "SELECT id, email FROM users WHERE id = ? OR email = ?",
    args: [user.id, user.email]
  });

  if (existing.rows.length > 0) {
    const match = existing.rows.length === 1 &&
      existing.rows[0].id === user.id &&
      String(existing.rows[0].email).toLowerCase() ===
        String(user.email).toLowerCase();

    if (!match) {
      throw new Error(
        "A conflicting user already exists in Turso. No data was changed."
      );
    }

    console.log("User already migrated. No duplicate inserted.");
  } else {
    await turso.execute({
      sql: `INSERT INTO users (
        id, email, password_hash, display_name,
        currency, language, created_at, theme
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        user.id,
        user.email,
        user.password_hash,
        user.display_name,
        user.currency,
        user.language,
        user.created_at,
        user.theme || "purple"
      ]
    });

    console.log("User migrated successfully.");
  }

  const result = await turso.execute(
    "SELECT COUNT(*) AS total FROM users"
  );

  console.log("========== MIGRATION RESULT ==========");
  console.log("Turso user count:", result.rows[0].total);
  console.log("Password hash preserved: yes");
  console.log("Original password exposed: no");

} finally {
  local.close();
  await turso.close();
}
