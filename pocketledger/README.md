# Pocketly

Bilingual (English / 简体中文), premium-style, multi-user expense tracker PWA starter.

## Requirements
- Node.js 20+
- npm 10+

## Setup
1. Copy `server/.env.example` to `server/.env` and set a long random `JWT_SECRET`.
2. Install dependencies from the project root: `npm install`
3. Start both apps: `npm run dev`
4. Open the Vite URL shown in the terminal.

The API uses SQLite locally for easy development. For production, migrate the database adapter to Turso/libSQL and use private object storage (S3-compatible) for receipts. Do not use Render's ephemeral filesystem for permanent uploads. Set `CLIENT_ORIGIN` to your deployed frontend URL.

## Features in this starter
- Email/password registration and login
- Argon2id password hashing and signed HttpOnly session cookie
- Per-user transaction ownership checks
- Transaction CRUD API
- Receipt file upload with MIME/size limits and private authenticated download
- Camera capture / photo library / file picker on mobile
- In-browser OCR with Tesseract.js; user confirms parsed values
- English / 简体中文 UI
- Five switchable themes: Purple Glass (default), Premium Black Gold, Minimal White Green, Warm Cozy, Dark Tech
- English + Simplified Chinese receipt OCR (`eng+chi_sim`)
- Export user-confirmed transaction details as electronic receipt PDF
- Installable PWA manifest and service worker via Vite PWA

## OCR limitations
OCR runs in the browser with Tesseract.js English and Simplified Chinese language data. It extracts text, then applies simple heuristics for amount/date. It is not a receipt parser or accounting authority. Always review merchant, date, currency and amount before saving. PDF exports are generated from confirmed transaction details; the original uploaded file remains separately stored. For production, consider a server-side OCR provider with privacy, cost and retention controls.

## Production checklist
- Replace local SQLite with Turso/libSQL or managed PostgreSQL.
- Replace local uploads with private object storage and short-lived signed URLs.
- Set HTTPS, strong secrets, secure cookie settings and exact CORS origin.
- Add email verification, password reset, MFA, account deletion and audit logs.
- Add backup/restore, malware scanning, retention policy and upload quotas.
- Add automated integration tests and dependency/security scanning.

## Important scope note
This is a runnable local-development MVP. Theme choice is stored against the signed-in user in the local SQLite database. The database is local SQLite and uploaded receipts are stored on disk. Before public production deployment, move the database to Turso and receipts to private object storage; add budgets/reporting, password recovery/email verification, backup/restore, malware scanning, and production security tests.
