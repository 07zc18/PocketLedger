import jwt from "jsonwebtoken";
import {
  randomUUID,
  randomBytes,
  createHash
} from "node:crypto";
import argon2 from "argon2";
import { env } from "./env.js";

const COOKIE = "pl_session";

const cookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: "lax",
  path: "/",
  maxAge: 7 * 24 * 60 * 60 * 1000
};

function issueSession(res, userId) {
  const token = jwt.sign(
    { sub: userId },
    env.JWT_SECRET,
    {
      issuer: "pocketledger",
      audience: "pocketledger-pwa",
      expiresIn: "7d"
    }
  );

  res.cookie(COOKIE, token, cookieOptions);
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    currency: user.currency,
    language: user.language,
    theme: user.theme || "purple"
  };
}

function hashResetToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function register(req, res) {
  const { email, password, displayName } = req.body || {};

  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "") ||
    typeof password !== "string" ||
    password.length < 10 ||
    typeof displayName !== "string" ||
    displayName.trim().length < 1
  ) {
    return res.status(400).json({
      error: "Provide a valid email, name and password (10+ characters)."
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedName = displayName.trim().slice(0, 80);
  const hash = await argon2.hash(password, {
    type: argon2.argon2id
  });
  const id = randomUUID();

  try {
    await req.db.execute({
      sql: `INSERT INTO users (
        id, email, password_hash, display_name
      ) VALUES (?, ?, ?, ?)`,
      args: [id, normalizedEmail, hash, normalizedName]
    });
  } catch (error) {
    if (
      error.code === "SQLITE_CONSTRAINT" ||
      error.code === "SQLITE_CONSTRAINT_UNIQUE"
    ) {
      return res.status(409).json({
        error: "An account with this email already exists."
      });
    }
    throw error;
  }

  // Registration creates the account but does not sign the user in.
  return res.status(201).json({
    user: {
      id,
      email: normalizedEmail,
      displayName: normalizedName,
      currency: "MYR",
      language: "en",
      theme: "purple"
    }
  });
}

export async function login(req, res) {
  const { email, password } = req.body || {};

  const result = await req.db.execute({
    sql: "SELECT * FROM users WHERE email = ? LIMIT 1",
    args: [String(email || "").trim().toLowerCase()]
  });

  const user = result.rows[0];

  if (
    !user ||
    !(await argon2.verify(
      user.password_hash,
      String(password || "")
    ))
  ) {
    return res.status(401).json({
      error: "Invalid email or password."
    });
  }

  issueSession(res, user.id);

  return res.json({ user: publicUser(user) });
}

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE];

    if (!token) {
      return res.status(401).json({
        error: "Unauthenticated."
      });
    }

    const payload = jwt.verify(
      token,
      env.JWT_SECRET,
      {
        issuer: "pocketledger",
        audience: "pocketledger-pwa"
      }
    );

    const result = await req.db.execute({
      sql: `SELECT id,email,display_name,currency,language,theme
            FROM users WHERE id=? LIMIT 1`,
      args: [payload.sub]
    });

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        error: "Unauthenticated."
      });
    }

    req.user = {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      currency: user.currency,
      language: user.language,
      theme: user.theme || "purple"
    };

    return next();
  } catch (error) {
    if (
      error instanceof jwt.JsonWebTokenError ||
      error instanceof jwt.TokenExpiredError ||
      error instanceof jwt.NotBeforeError
    ) {
      return res.status(401).json({
        error: "Unauthenticated."
      });
    }

    return next(error);
  }
}

export function logout(_req, res) {
  res.clearCookie(COOKIE, {
    ...cookieOptions,
    maxAge: undefined
  });

  return res.json({ ok: true });
}

export async function forgotPassword(req, res) {
  const email = String(req.body?.email || "")
    .trim()
    .toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({
      error: "Please provide a valid email address."
    });
  }

  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    return res.status(503).json({
      error: "Password reset email service is not configured yet."
    });
  }

  const genericMessage =
    "If an account exists for this email, a password reset link will be sent.";

  const result = await req.db.execute({
    sql: "SELECT id,email FROM users WHERE email=? LIMIT 1",
    args: [email]
  });

  const user = result.rows[0];

  if (!user) {
    return res.json({ message: genericMessage });
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = hashResetToken(token);
  const expiresAt = Date.now() + 30 * 60 * 1000;

  const resetId = randomUUID();

  await req.db.batch([
    {
      sql: "DELETE FROM password_resets WHERE user_id=?",
      args: [user.id]
    },
    {
      sql: `INSERT INTO password_resets(
        id,user_id,token_hash,expires_at
      ) VALUES(?,?,?,?)`,
      args: [resetId, user.id, tokenHash, expiresAt]
    }
  ], "write");

  const origin = env.APP_ORIGIN.replace(/\/+$/, "");
  const resetUrl =
    `${origin}/#reset=${encodeURIComponent(token)}`;

  try {
    const response = await fetch(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [user.email],
          subject: "Reset your Pocketly password",
          html: `
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
              <h2 style="color:#8055d8">Reset your Pocketly password</h2>
              <p>We received a request to reset your Pocketly password.</p>
              <p>
                <a href="${resetUrl}"
                   style="display:inline-block;padding:13px 22px;background:#8055d8;color:white;text-decoration:none;border-radius:9px">
                  Reset Password
                </a>
              </p>
              <p>This link expires in 30 minutes and can only be used once.</p>
              <p>If you did not request this, you can ignore this email.</p>
            </div>
          `
        })
      }
    );

    if (!response.ok) {
      console.error(
        "Resend email failed:",
        response.status,
        await response.text()
      );

      await req.db.execute({
        sql: "DELETE FROM password_resets WHERE id=?",
        args: [resetId]
      });

      return res.status(502).json({
        error: "Unable to send reset email. Please try again later."
      });
    }

    return res.json({ message: genericMessage });
  } catch (error) {
    console.error(
      "Password reset email request failed:",
      error.message
    );

    await req.db.execute({
      sql: "DELETE FROM password_resets WHERE id=?",
      args: [resetId]
    });

    return res.status(502).json({
      error: "Unable to send reset email. Please try again later."
    });
  }
}

export async function resetPassword(req, res) {
  const token = String(req.body?.token || "");
  const password = req.body?.password;

  if (
    !/^[a-f0-9]{64}$/i.test(token) ||
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 128
  ) {
    return res.status(400).json({
      error: "Invalid reset link or password. Password must be 10 to 128 characters."
    });
  }

  const tokenHash = hashResetToken(token);

  const result = await req.db.execute({
    sql: `SELECT id,user_id FROM password_resets
          WHERE token_hash=? AND expires_at>? LIMIT 1`,
    args: [tokenHash, Date.now()]
  });

  const record = result.rows[0];

  if (!record) {
    return res.status(400).json({
      error: "This reset link is invalid or has expired. Please request a new one."
    });
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id
  });

  const transaction = await req.db.transaction("write");

  try {
    const check = await transaction.execute({
      sql: `SELECT id FROM password_resets
            WHERE id=? AND token_hash=? AND expires_at>?`,
      args: [record.id, tokenHash, Date.now()]
    });

    if (check.rows.length === 0) {
      await transaction.rollback();

      return res.status(400).json({
        error: "This reset link is invalid or has expired. Please request a new one."
      });
    }

    const update = await transaction.execute({
      sql: "UPDATE users SET password_hash=? WHERE id=?",
      args: [passwordHash, record.user_id]
    });

    if (Number(update.rowsAffected) !== 1) {
      await transaction.rollback();

      return res.status(400).json({
        error: "Unable to update password."
      });
    }

    await transaction.execute({
      sql: "DELETE FROM password_resets WHERE user_id=?",
      args: [record.user_id]
    });

    await transaction.commit();

    return res.json({
      message: "Password reset successfully. Please sign in with your new password."
    });
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      console.error("Password reset rollback failed:", rollbackError);
    }

    throw error;
  }
}
