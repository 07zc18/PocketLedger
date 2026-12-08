import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const envFile = fileURLToPath(new URL("../.env", import.meta.url));
dotenv.config({ path: envFile });

export const env = {
  NODE_ENV: process.env.NODE_ENV || "development",
  PORT: Number(process.env.PORT || 4000),
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || "http://localhost:5173",
  JWT_SECRET: process.env.JWT_SECRET || "",
  COOKIE_SECURE: process.env.COOKIE_SECURE === "true",

  DATABASE_FILE: path.resolve(
    process.env.DATABASE_FILE || "./data/pocketledger.sqlite"
  ),

  TURSO_DATABASE_URL: process.env.TURSO_DATABASE_URL || "",
  TURSO_AUTH_TOKEN: process.env.TURSO_AUTH_TOKEN || "",

  UPLOAD_DIR: path.resolve(process.env.UPLOAD_DIR || "./uploads"),
  MAX_UPLOAD_MB: Number(process.env.MAX_UPLOAD_MB || 10),

  RESEND_API_KEY: process.env.RESEND_API_KEY || "",
  EMAIL_FROM: process.env.EMAIL_FROM || "",
  APP_ORIGIN: process.env.APP_ORIGIN || "http://localhost:5173"
};

if (env.JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must contain at least 32 characters.");
}

if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) {
  throw new Error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required.");
}
