import { createClient } from "@libsql/client";
import { env } from "./env.js";

export const db = createClient({
  url: env.TURSO_DATABASE_URL,
  authToken: env.TURSO_AUTH_TOKEN
});

export async function closeDatabase() {
  await db.close();
}
