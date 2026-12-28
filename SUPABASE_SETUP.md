# Idea Bridge — Supabase Setup (Existing App)

This project is already wired to use **Supabase** for:
- **Database**: Supabase Postgres via `DATABASE_URL` (Drizzle/pg server-side)
- **File storage**: Supabase Storage via `SUPABASE_URL` + service role key (server-side uploads)

It also currently supports existing auth flows (Firebase/Google and LinkedIn OAuth) used by the current UI. Any auth migration/consolidation to Supabase Auth requires a reviewed, staged change (do not remove existing login flows without testing).

> Do **not** claim the system is secure until access controls have been independently reviewed.

## 1) Create Supabase project (Free plan)
1. Create a Supabase project (free tier).
2. In **Project Settings → Database**, copy the Postgres connection string (pooler recommended for serverless).
3. In **Project Settings → API**, copy:
   - Project URL (`SUPABASE_URL`)
   - Service role key (`SUPABASE_SERVICE_ROLE_KEY`) — **server only, never frontend**

## 2) Database (Supabase Postgres)
Set:
```env
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@<pooler-host>:6543/postgres?sslmode=require
```

Notes:
- The app auto-creates/repairs required tables/columns at runtime for core flows (including showcase) and uses Drizzle schema in `src/db/schema.ts`.
- For production, run a proper migration/review process before relying on runtime DDL.

## 3) Storage (Supabase Storage)
Create a bucket (example): `ideabridge-uploads`

Recommended:
- Start **private** bucket.
- The app uploads through the server and serves files via signed/proxy URLs.
- If you make bucket public, review privacy implications first.

Set:
```env
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
SUPABASE_STORAGE_BUCKET=ideabridge-uploads
```

## 4) Required/important env vars (Vercel / local)
Copy `.env.example` to `.env` (local) or set in Vercel Project Settings.

Minimum for production:
- `DATABASE_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_STORAGE_BUCKET`
- `SESSION_SECRET` (long random)
- `APP_URL` / `PUBLIC_SITE_URL` / `SITE_URL` (set to your deployed URL)
- `ADMIN_EMAIL` (comma-separated allowed)

Recommended:
- `TWO_FACTOR_ENCRYPTION_KEY`
- `CRON_SECRET`

Feature-specific (only if used):
- LinkedIn OAuth: `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`
- Email: `RESEND_API_KEY`/`RESEND_FROM` or `SMTP_*`
- Payments: `RAZORPAY_*`
- AI: `OPENAI_*` / `GEMINI_*` / `GROQ_*` / `OPENROUTER_*` (optional)

## 5) Auth / Roles (current implementation)
- Admin access is controlled server-side (admin emails/roles + protected admin endpoints).
- Student/customer users use existing sign-in flows in the UI.
- If you migrate to Supabase Auth as the only auth provider:
  - configure Supabase Auth providers (email/password/Google) in Supabase dashboard
  - map roles (`student`, `customer`, `admin`) in a secure server-validated way
  - update frontend/server auth middleware together
  - **security review required** before production use

## 6) Privacy / Security checklist (manual review required)
- Keep `SUPABASE_SERVICE_ROLE_KEY` server-only (never in frontend).
- Ensure RLS/policies are correct if using Supabase client-side access directly (this app primarily uses server-side DB access).
- Confirm public showcase exposes only approved/public fields (no private contact/docs/GitHub).
- Confirm students/customers cannot access other users' private submissions.
- Confirm admin routes require admin auth + 2FA where enforced.
- Rotate any secrets that were exposed in chat/logs.

## 7) Local run
```bat
npm install
npm run dev
```
Build:
```bat
npm run build
```

## 8) Vercel deployment
- This repo includes `vercel.json` and `api/index.ts` server entry.
- Set env vars in Vercel (Production/Preview).
- Redeploy after env changes.
- Verify:
  - `/api/health` returns DB connected
  - `/api/showcase` loads
  - submission -> admin approval -> public showcase
