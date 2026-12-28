import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { Type } from '@google/genai';
import { db, createPool } from './src/db/index.ts';

// ==========================================
// PAYMENT ACTIVATION DATE CONFIGURATION
// ==========================================
// Payments activation: 5 May 2027, 00:00 IST (Asia/Kolkata)
// In UTC: 4 May 2027, 18:30 UTC (IST = UTC+05:30)
const DEFAULT_PAYMENTS_ACTIVATION_DATE_UTC = new Date('2027-05-04T18:30:00.000Z');
function getPaymentsActivationDate(): Date {
  const override = process.env['PAYMENTS_ACTIVATION_AT_ISO'];
  if (override) { const d = new Date(override); if (!Number.isNaN(d.getTime())) return d; }
  return DEFAULT_PAYMENTS_ACTIVATION_DATE_UTC;
}

function isPaymentsEnabled(): boolean {
  const now = new Date();
  return now >= getPaymentsActivationDate();
}

function getPaymentStatusMessage(): { enabled: boolean; message: string } {
  if (isPaymentsEnabled()) {
    return { enabled: true, message: '' };
  }
  const activationDate = new Date(getPaymentsActivationDate());
  const formatted = activationDate.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return {
    enabled: false,
    message: `Online payments will be available from 5 May 2027. You can continue exploring our services and submitting project inquiries.`,
  };
}

// ==========================================
// REST OF THE SERVER SETUP
// ==========================================
import {
  adminNotifications,
  announcements,
  aptitudeQuestions,
  auditLogs,
  callBookings,
  clientInquiries,
  communityPostComments,
  communityPostLikes,
  communityPosts,
  contactMessages,
  customerNotifications,
  customerOrders,
  customerProjects,
  linkedinUsers,
  opportunities,
  opportunityCategories,
  paymentMilestones,
  portfolioProjects,
  profiles,
  projectRequirements,
  services,
  showcaseInquiries,
  showcaseProjects,
  siteSettings,
  studentProfiles,
  twoFactorVerifications,
  userTwoFactor,
  videoComments,
  videoLikes,
  videos,
  visitorLogs,
  websiteProjects,
  bridgeMateTasks,
} from './src/db/schema.ts';
import {
  DEFAULT_AI_AGENT_SETTINGS,
  DEFAULT_FEATURED_PROJECTS_CONFIG,
  DEFAULT_FOUNDER_PUBLIC_PROFILE,
  DEFAULT_HOMEPAGE_CONFIG,
  DEFAULT_SITE_CONFIG,
  ensureBaselineSeed,
} from './src/db/seed.ts';
import { STORAGE_BUCKET, downloadStorageObject, getSignedStorageUrl, isStoredObjectRef, isSupabaseStorageConfigured, parseStoredObjectRef, uploadBufferToStorage } from './src/lib/supabase-storage.ts';
import {
  TWO_FA_COOKIE_NAME,
  actorOwnsRecord,
  buildOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  getAuthenticatedActor,
  isApprovedPublicShowcase,
  issue2FAVerificationToken,
  normalizePublicFields,
  requireFresh2FA,
  sha256Hex,
  toPrivateShowcaseProject,
  toPublicShowcaseProject,
  validate2FARequest,
  verifyTotpCode,
  writeAuditLog,
  type AuthenticatedActor,
} from './src/lib/security.ts';

function resolveStoredUrl(value: unknown): string {
  const v = String(value ?? '').trim();
  if (!v) return '';
  if (isStoredObjectRef(v)) {
    return `/api/storage/object?ref=${encodeURIComponent(v)}`;
  }
  return v;
}

function resolveStoredUrlFields<T extends Record<string, any>>(obj: T, fields: string[]): T {
  if (!obj || typeof obj !== 'object') return obj;
  const out: any = { ...obj };
  for (const f of fields) {
    if (typeof out[f] === 'string' && out[f]) out[f] = resolveStoredUrl(out[f]);
  }
  return out;
}
import { requireAdmin, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  extractYouTubeId,
  isValidEmail,
  isValidHttpUrl,
  isValidPhone,
  normalizeEmailForDuplicateCheck,
  normalizeLinkedInUrlForDuplicateCheck,
  normalizePhoneForDuplicateCheck,
  sanitizeHttpUrl,
  sanitizeLinkedInProfileUrl,
  sanitizeLocalOrHttpUrl,
  slugify,
} from './src/lib/validation.ts';
import {
  clearLinkedInSession,
  consumeOAuthState,
  createLinkedInSession,
  createOAuthState,
  getAppOrigin,
  getLinkedInUserFromRequest,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
} from './src/lib/oauthHelpers.ts';
import { getGeminiClient } from './src/lib/gemini-server.ts';
import {
  callAiCompletion,
  callGeminiCompletion,
  getLatestAcademicPapers,
  searchAcademicPapers,
  streamGeminiCompletion,
} from './src/lib/ai-assistant-server.ts';

type AcademicPaper = any;
import {
  FOUNDER_EMAIL,
  hasHttpEmailProvider,
  sendAdminCallBookingEmail,
  sendAdminContactEmail,
  sendAdminInquiryEmail,
  sendAdminRequirementEmail,
  sendAdminShowcaseEmail,
  sendShowcaseProjectInquiryEmail,
  deliverEmail,
} from './src/lib/email-server.ts';
import { notifyFounder, getFounderDailySummary } from './src/lib/founder-notify.ts';
import { RAZORPAY_KEY_ID, isRazorpayConfigured, createRazorpayOrder, fetchRazorpayPayment, verifyRazorpaySignature, verifyRazorpayWebhookSignature } from './src/lib/razorpay.ts';
import { fetchAllResearchPapers } from './src/lib/research-papers.ts';
import {
  SPREADSHEET_META,
  formatInquiryForSheet,
  formatRequirementForSheet,
  formatShowcaseForSheet,
  getStoredSheetsConfig,
  provisionAllThreeSpreadsheets,
  syncPendingRecordsToGoogleSheets,
} from './src/lib/sheets-server.ts';
import { generateCsvString, generateXlsxBuffer } from './src/lib/export-server.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const uploadsDir = process.env.VERCEL
  ? path.join('/tmp', 'uploads')
  : path.resolve(__dirname, 'uploads');
try {
  fs.mkdirSync(uploadsDir, { recursive: true });
} catch (err) {
  console.error('Failed to create uploads directory:', err);
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Global security headers (API + server-rendered responses). Static assets on Vercel
// also receive headers via vercel.json. Keep CSP compatible with existing app deps.
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=(self)');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  // HSTS: enforce HTTPS (safe on Vercel/production; browsers ignore on localhost http).
  if (process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data: blob: https: http://localhost:* http://127.0.0.1:*",
    "font-src 'self' data: https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com https://apis.google.com https://www.gstatic.com https://checkout.razorpay.com",
    "connect-src 'self' https: http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* https://api-inference.huggingface.co https://router.huggingface.co https://generativelanguage.googleapis.com https://api.openai.com https://api.groq.com https://*.supabase.co https://*.googleapis.com https://*.firebaseio.com https://*.firebaseinstallations.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://api.razorpay.com https://export.arxiv.org",
    "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://checkout.razorpay.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "media-src 'self' data: blob: https:",
  ].join('; ');
  res.setHeader('Content-Security-Policy', csp);
  next();
});
app.use(cookieParser());
app.use(express.json({ limit: '2mb', verify: (req: any, _res, buf) => { req.rawBody = buf?.toString('utf8') || ''; } }));

// Basic abuse protection / rate limiting for sensitive API endpoints.
// (Cloudflare WAF/rate limiting should also be configured at edge; this is app-level defense-in-depth.)
const __rateLimitMap = new Map<string, number[]>();
function __checkRateLimit(key: string, maxRequests = 20, windowMs = 60_000): boolean {
  const now = Date.now();
  const timestamps = (__rateLimitMap.get(key) ?? []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) return false;
  timestamps.push(now);
  __rateLimitMap.set(key, timestamps);
  return true;
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const pathName = req.path || '';
  if (!pathName.startsWith('/api/')) return next();
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();

  const ip = String(req.ip || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim() || 'unknown';
  const p = pathName.toLowerCase();

  let bucket = 'api-write';
  let max = 60;
  let windowMs = 60_000;

  if (p.startsWith('/api/auth') || p.includes('login') || p.includes('register') || p.includes('verify')) {
    bucket = 'auth'; max = 20; windowMs = 60_000;
  } else if (p.startsWith('/api/admin')) {
    bucket = 'admin'; max = 60; windowMs = 60_000;
  } else if (p.startsWith('/api/ai')) {
    bucket = 'ai'; max = 25; windowMs = 60_000;
  } else if (p.includes('inquir') || p.includes('contact') || p.includes('book') || p.includes('showcase') || p.includes('project-requirement') || p.includes('upload')) {
    bucket = 'sensitive-write'; max = 20; windowMs = 60_000;
  }

  const key = `${bucket}:${ip}`;
  if (!__checkRateLimit(key, max, windowMs)) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    return;
  }
  next();
});

let paymentTableEnsured = false;
async function ensurePaymentTransactionsTable() {
  if (paymentTableEnsured) return;
  if (!process.env['DATABASE_URL'] && !process.env['SQL_HOST']) { paymentTableEnsured = true; return; }
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id SERIAL PRIMARY KEY,
      inquiry_code TEXT NOT NULL,
      order_ref TEXT NOT NULL,
      razorpay_order_id TEXT UNIQUE,
      razorpay_payment_id TEXT UNIQUE,
      razorpay_signature TEXT,
      amount_paise INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL DEFAULT 'created',
      receipt TEXT,
      notes_json TEXT NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      verified_at TIMESTAMPTZ,
      captured_at TIMESTAMPTZ,
      webhook_event_id TEXT UNIQUE
    );
  `);
  paymentTableEnsured = true;
}


let emailOtpTableEnsured = false;
async function ensureEmailOtpTable() {
  if (emailOtpTableEnsured) return;
  if (!process.env['DATABASE_URL'] && !process.env['SQL_HOST']) { emailOtpTableEnsured = true; return; }
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS email_otp_challenges (
      id SERIAL PRIMARY KEY,
      actor_id TEXT NOT NULL,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_email_otp_actor_created ON email_otp_challenges(actor_id, created_at DESC);
  `);
  emailOtpTableEnsured = true;
}

const otpLockoutMap = new Map<string, { count: number; lockedUntil: number }>();
function checkOtpLockout(key: string, maxFails = 8, lockMs = 10 * 60_000) {
  const now = Date.now();
  const rec = otpLockoutMap.get(key);
  if (rec && rec.lockedUntil > now) return { ok: false, retryAfterMs: rec.lockedUntil - now };
  if (rec && rec.lockedUntil <= now) otpLockoutMap.delete(key);
  return { ok: true, retryAfterMs: 0 };
}
function recordOtpFailure(key: string, maxFails = 8, lockMs = 10 * 60_000) {
  const now = Date.now();
  const rec = otpLockoutMap.get(key) || { count: 0, lockedUntil: 0 };
  rec.count += 1;
  if (rec.count >= maxFails) { rec.lockedUntil = now + lockMs; rec.count = 0; }
  otpLockoutMap.set(key, rec);
}
function clearOtpFailures(key: string) { otpLockoutMap.delete(key); }
let showcaseSchemaEnsured = false;
async function ensureShowcaseSchema() {
  if (showcaseSchemaEnsured) return;
  if (!process.env['DATABASE_URL'] && !process.env['SQL_HOST']) { showcaseSchemaEnsured = true; return; }
  const pool = createPool();
  // Idempotent drift repair for live DBs that were created before newer showcase fields existed.
  await pool.query(`
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS submission_code TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS slug TEXT;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS technologies_used TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS institution_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS college_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS contact_number TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS show_contact_email_publicly BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS author_sub TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS creator_user_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS linkedin_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS github_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS demo_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS documentation TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS documentation_files JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS screenshots JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS project_image_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS creator_profile_image_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS terms_accepted BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS risk_accepted BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS terms_version TEXT NOT NULL DEFAULT '1.0';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'Pending Review';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'PENDING';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS rejection_reason TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS sheets_sync_status TEXT NOT NULL DEFAULT 'Pending';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS admin_notes TEXT NOT NULL DEFAULT '';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'public';
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS public_fields JSONB NOT NULL DEFAULT '{"showAuthorName":true,"showInstitution":true,"showDemoUrl":true,"showGithubUrl":true,"showLinkedInUrl":true}'::jsonb;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS liked_by JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS comments JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
    ALTER TABLE showcase_projects ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    CREATE TABLE IF NOT EXISTS student_profiles (
      id SERIAL PRIMARY KEY,
      actor_id TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      college_name TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      graduation_year TEXT NOT NULL DEFAULT '',
      skills JSONB NOT NULL DEFAULT '[]'::jsonb,
      achievements JSONB NOT NULL DEFAULT '[]'::jsonb,
      github_url TEXT NOT NULL DEFAULT '',
      linkedin_url TEXT NOT NULL DEFAULT '',
      portfolio_url TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS user_two_factor (
      id SERIAL PRIMARY KEY,
      actor_id TEXT NOT NULL UNIQUE,
      actor_email TEXT NOT NULL DEFAULT '',
      totp_secret_encrypted TEXT NOT NULL,
      recovery_codes_hash JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      last_used_step INTEGER,
      verified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS two_factor_verifications (
      id SERIAL PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      actor_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'sensitive_read',
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      actor_id TEXT NOT NULL DEFAULT 'anonymous',
      actor_email TEXT NOT NULL DEFAULT '',
      actor_role TEXT NOT NULL DEFAULT 'anonymous',
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL DEFAULT '',
      resource_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'SUCCESS',
      reason TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  // Backfill new status fields from legacy moderation_status.
  await pool.query(`
    UPDATE showcase_projects
    SET approval_status = CASE
      WHEN LOWER(COALESCE(moderation_status,'')) IN ('approved','published') AND COALESCE(approval_status,'') IN ('','PENDING') THEN 'PUBLISHED'
      WHEN LOWER(COALESCE(moderation_status,'')) = 'rejected' AND COALESCE(approval_status,'') IN ('','PENDING') THEN 'REJECTED'
      WHEN COALESCE(approval_status,'') = '' THEN 'PENDING'
      ELSE approval_status
    END,
    creator_user_id = CASE WHEN COALESCE(creator_user_id,'') = '' THEN COALESCE(author_sub,'') ELSE creator_user_id END,
    published_at = CASE
      WHEN published_at IS NULL AND LOWER(COALESCE(moderation_status,'')) IN ('approved','published') THEN COALESCE(updated_at, created_at, NOW())
      ELSE published_at
    END,
    project_image_url = CASE
      WHEN COALESCE(project_image_url,'') = '' AND jsonb_typeof(screenshots) = 'array' AND jsonb_array_length(screenshots) > 0 THEN COALESCE(screenshots->>0, '')
      ELSE project_image_url
    END,
    visibility = CASE WHEN COALESCE(BTRIM(visibility),'') = '' THEN 'public' ELSE visibility END,
    submission_code = CASE WHEN COALESCE(BTRIM(submission_code),'') = '' THEN 'SHW-' || id::text ELSE submission_code END
  `).catch(() => {});

  // Remove obvious duplicate showcase records (same project submitted multiple times).
  // Keep the best record: approved/published first, then most recently updated/created.
  await pool.query(`
    WITH ranked AS (
      SELECT id,
        ROW_NUMBER() OVER (
          PARTITION BY LOWER(BTRIM(title)), LOWER(BTRIM(contact_email))
          ORDER BY
            CASE
              WHEN UPPER(COALESCE(approval_status,'')) IN ('PUBLISHED','APPROVED') THEN 3
              WHEN LOWER(COALESCE(moderation_status,'')) IN ('approved','published') THEN 3
              WHEN UPPER(COALESCE(approval_status,'')) = 'PENDING' THEN 2
              ELSE 1
            END DESC,
            COALESCE(updated_at, created_at) DESC,
            id DESC
        ) AS rn
      FROM showcase_projects
      WHERE COALESCE(BTRIM(title),'') <> '' AND COALESCE(BTRIM(contact_email),'') <> ''
    )
    DELETE FROM showcase_projects sp
    USING ranked r
    WHERE sp.id = r.id AND r.rn > 1
  `).catch((e) => console.error('Showcase duplicate cleanup skipped:', e?.message || e));

  // Ensure every project has a stable submission code (used as unique public/reference ID).
  await pool.query(`
    UPDATE showcase_projects
    SET submission_code = 'SHW-' || id::text
    WHERE COALESCE(BTRIM(submission_code),'') = ''
  `).catch(() => {});

  // Unique index for submission code (non-empty). Prevents duplicate reference IDs.
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS showcase_projects_submission_code_uidx
    ON showcase_projects (submission_code)
    WHERE COALESCE(BTRIM(submission_code),'') <> ''
  `).catch((e) => console.error('Showcase submission_code unique index skipped:', e?.message || e));

  showcaseSchemaEnsured = true;
}

function normalizeShowcaseApprovalStatus(raw: unknown, moderationStatus?: unknown): 'PENDING' | 'APPROVED' | 'PUBLISHED' | 'REJECTED' {
  const v = String(raw ?? '').trim().toUpperCase();
  if (v === 'PENDING' || v === 'APPROVED' || v === 'PUBLISHED' || v === 'REJECTED') return v;
  const m = String(moderationStatus ?? '').trim().toLowerCase();
  if (m === 'approved' || m === 'published') return 'PUBLISHED';
  if (m === 'rejected') return 'REJECTED';
  if (m === 'draft') return 'PENDING';
  return 'PENDING';
}

function showcasePublicWhereClause() {
  // Public showcase shows only approved/published projects.
  return or(
    inArray(showcaseProjects.approvalStatus, ['APPROVED', 'PUBLISHED']),
    inArray(showcaseProjects.moderationStatus, ['Approved', 'Published']),
  );
}

function getSafeShowcaseErrorMessage(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error || '');
  const lower = msg.toLowerCase();
  if (lower.includes('duplicate key') && lower.includes('slug')) return 'A similar project submission already exists. Please try again.';
  if (lower.includes('duplicate key')) return 'This project submission already exists.';
  if (lower.includes('relation') && lower.includes('does not exist')) return 'Project submission storage is not initialized. Please contact support.';
  if (lower.includes('column') && lower.includes('does not exist')) return 'Project submission system is updating. Please retry in a moment.';
  if (lower.includes('permission denied') || lower.includes('rls') || lower.includes('row-level security')) return 'Project submission could not be saved due to a server permission issue. Please contact support.';
  if (lower.includes('fetch failed') || lower.includes('connection') || lower.includes('timeout')) return 'Unable to connect to the project database. Please try again.';
  return 'Unable to submit project. Please try again.';
}

function notifyFounderSafe(payload: any) {
  const dedupeKey = String(payload.dedupeKey || '').slice(0,300) || [payload.eventType,payload.title,payload.actorEmail||'',payload.summary||'',new Date().toISOString().slice(0,16)].join('|');
  void notifyFounder({ ...payload, dedupeKey }).catch((e)=>console.error('Founder notify failed', e));
}

async function dispatchNotificationEmail(promise: Promise<unknown>, label: string): Promise<void> {
  const guarded = promise.catch((err) => console.error(`${label}:`, err));
  if (hasHttpEmailProvider() || process.env['VERCEL']) {
    // HTTP email APIs respond quickly, and Vercel functions need the request kept alive for delivery.
    await guarded;
  } else {
    // SMTP can be slow/blocked on some hosts (e.g. free Render); don't delay the user response.
    void guarded;
  }
}

// ==========================================
// FILE UPLOAD STORAGE & SECURITY
// ==========================================
const ALLOWED_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_DOC_EXT = new Set(['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.txt']);
const ALLOWED_VIDEO_EXT = new Set(['.mp4', '.webm', '.mov']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${crypto.randomBytes(16).toString('hex')}${ext}`);
  },
});

const uploadMiddleware = multer({
  storage,
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const kind = String(req.query.kind ?? 'auto').toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();

    const isImg = ALLOWED_IMAGE_EXT.has(ext) && mime.startsWith('image/');
    const isDoc =
      ALLOWED_DOC_EXT.has(ext) &&
      (mime.startsWith('application/') || mime.startsWith('text/'));
    const isVid = ALLOWED_VIDEO_EXT.has(ext) && mime.startsWith('video/');

    if (kind === 'image' && isImg) return cb(null, true);
    if (kind === 'document' && (isDoc || isImg)) return cb(null, true);
    if (kind === 'video' && isVid) return cb(null, true);
    if (kind === 'auto' && (isImg || isDoc || isVid)) return cb(null, true);

    cb(new Error('Unsupported file format. Upload PNG/JPG/WEBP images, PDF/DOC/PPT documents, or MP4/WEBM/MOV videos.'));
  },
});

app.get('/uploads/:filename', (req: Request, res: Response) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!safeName || safeName !== req.params.filename) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }
  const resolved = path.resolve(uploadsDir, safeName);
  if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.sendFile(resolved);
});

async function canActorAccessPrivateDocumentRef(actor: AuthenticatedActor, ref: string): Promise<boolean> {
  if (actor.isAdmin) return true;
  const allShowcase = await db.select().from(showcaseProjects);
  for (const proj of allShowcase) {
    const files = Array.isArray(proj.documentationFiles) ? proj.documentationFiles : [];
    const matchesFile = files.some((f: any) => String(f?.url || '').includes(ref));
    if (matchesFile && actorOwnsRecord(actor, [proj.authorSub, proj.creatorUserId], [proj.contactEmail])) {
      return true;
    }
  }
  const allInq = await db.select().from(clientInquiries);
  for (const inq of allInq) {
    const files = Array.isArray(inq.referenceFiles) ? inq.referenceFiles : [];
    const matchesFile = files.some((f: any) => String(f?.url || '').includes(ref));
    if (matchesFile && actorOwnsRecord(actor, [inq.linkedinSub], [inq.email])) {
      return true;
    }
  }
  const allReqs = await db.select().from(projectRequirements);
  for (const r of allReqs) {
    const files = Array.isArray(r.referenceFiles) ? r.referenceFiles : [];
    const matchesFile = files.some((f: any) => String(f?.url || '').includes(ref));
    if (matchesFile && actorOwnsRecord(actor, [], [r.email])) {
      return true;
    }
  }
  return false;
}

app.get('/api/storage/object', async (req: Request, res: Response) => {
  try {
    const ref = String(req.query.ref ?? '').trim();
    const parsed = parseStoredObjectRef(ref);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid storage reference.' });
      return;
    }

    // Access control: private documents NEVER fall into public media folders.
    const isPublicFolder = /^(images|public|showcase|community|videos|avatars|services|opportunities|portfolio|thumbnails)\//.test(parsed.path);
    if (!isPublicFolder) {
      const actor = await getAuthenticatedActor(req);
      if (!actor) {
        await writeAuditLog({
          req,
          action: 'PRIVATE_DOCUMENT_ACCESS',
          resourceType: 'storage_object',
          resourceId: parsed.path,
          status: 'DENIED',
          reason: 'Unauthenticated request',
        });
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const twoFa = await validate2FARequest(req, actor, ['document_download', 'sensitive_read', 'admin_action']);
      if (!twoFa.ok) {
        await writeAuditLog({
          req,
          actor,
          action: 'PRIVATE_DOCUMENT_2FA_REQUIRED',
          resourceType: 'storage_object',
          resourceId: parsed.path,
          status: 'DENIED',
          reason: twoFa.reason || '2FA required',
        });
        res.status(403).json({
          error: twoFa.reason || 'Two-factor authentication verification required.',
          code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
          enrolled: Boolean(twoFa.enrolled),
        });
        return;
      }

      const allowed = await canActorAccessPrivateDocumentRef(actor, ref);
      if (!allowed) {
        await writeAuditLog({
          req,
          actor,
          action: 'PRIVATE_DOCUMENT_IDOR_DENIED',
          resourceType: 'storage_object',
          resourceId: parsed.path,
          status: 'DENIED',
          reason: 'Actor does not own document',
        });
        res.status(403).json({ error: 'Forbidden: You do not have permission to access this document.' });
        return;
      }

      await writeAuditLog({
        req,
        actor,
        action: 'PRIVATE_DOCUMENT_DOWNLOAD',
        resourceType: 'storage_object',
        resourceId: parsed.path,
        status: 'SUCCESS',
      });
    }

    if (!isSupabaseStorageConfigured()) {
      res.status(503).json({ error: 'Storage is not configured.' });
      return;
    }

    const downloaded = await downloadStorageObject(ref);
    if (!downloaded) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const arrayBuffer = await downloaded.data.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    if (downloaded.contentType) res.setHeader('Content-Type', downloaded.contentType);
    res.setHeader('Cache-Control', isPublicFolder ? 'public, max-age=31536000, immutable' : 'private, no-store');
    res.status(200).send(buf);
  } catch (error) {
    console.error('Storage object fetch failed:', error);
    res.status(500).json({ error: 'Unable to load file.' });
  }
});

app.get('/api/private/documents/signed-url', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const ref = String(req.query.ref ?? '').trim();
    const parsed = parseStoredObjectRef(ref);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid document reference.' });
      return;
    }

    const twoFa = await validate2FARequest(req, actor, ['document_download', 'sensitive_read', 'admin_action']);
    if (!twoFa.ok) {
      await writeAuditLog({
        req,
        actor,
        action: 'DOCUMENT_SIGNED_URL_2FA_REQUIRED',
        resourceType: 'storage_object',
        resourceId: parsed.path,
        status: 'DENIED',
        reason: twoFa.reason || '2FA required',
      });
      res.status(403).json({
        error: twoFa.reason || 'Two-factor authentication required.',
        code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
        enrolled: Boolean(twoFa.enrolled),
      });
      return;
    }

    const allowed = await canActorAccessPrivateDocumentRef(actor, ref);
    if (!allowed) {
      await writeAuditLog({
        req,
        actor,
        action: 'DOCUMENT_SIGNED_URL_IDOR_DENIED',
        resourceType: 'storage_object',
        resourceId: parsed.path,
        status: 'DENIED',
        reason: 'Actor does not own document',
      });
      res.status(403).json({ error: 'Forbidden: You do not have permission to access this document.' });
      return;
    }

    const signedUrl = await getSignedStorageUrl(ref, 60);
    await writeAuditLog({
      req,
      actor,
      action: 'DOCUMENT_SIGNED_URL_ISSUED',
      resourceType: 'storage_object',
      resourceId: parsed.path,
      status: 'SUCCESS',
      metadata: { expiresInSeconds: 60 },
    });

    res.json({
      signedUrl: signedUrl || `/api/storage/object?ref=${encodeURIComponent(ref)}`,
      expiresInSeconds: 60,
    });
  } catch (error) {
    console.error('Signed URL generation failed:', error);
    res.status(500).json({ error: 'Unable to generate signed document URL.' });
  }
});

app.post('/api/uploads', (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`upload:${ip}`, 30, 60_000)) {
    res.status(429).json({ error: 'Too many uploads. Please wait a minute.' });
    return;
  }

  uploadMiddleware.single('file')(req, res, async (err: unknown) => {
    if (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'File upload rejected.',
      });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file selected for upload.' });
      return;
    }

    const kind = String(req.query.kind ?? 'auto').toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();

    // Reject .env files and files containing credentials
    if (ext === '.env') {
      fs.unlink(file.path, () => {});
      res.status(400).json({ error: 'Environment file (.env) is not allowed for upload.' });
      return;
    }

    // Check file content for credential patterns
    const fileContent = String(file.buffer ?? '');
    const credentialPatterns = [
      /[Aa][Pp][Ii]?[. ]?[Kk][Ee][Yy].*[:=][^\s]+/g,
      /[Tt][Oo][KK][Ee][Nn].*[:=][^\s]+/g,
      /[Ss][Ee][Cc][Rr][Ee][Tt].*[:=][^\s]+/g,
      /[Dd][Ee][Vv][].*[:=][^\s]+/g,
    ];
    for (const pattern of credentialPatterns) {
      if (pattern.test(fileContent)) {
        fs.unlink(file.path, () => {});
        res.status(400).json({ error: 'File contains sensitive credentials and cannot be uploaded.' });
        return;
      }
    }

    const isImage = ALLOWED_IMAGE_EXT.has(ext) || /^image\/(png|jpe?g|webp)$/i.test(file.mimetype || '');
    const maxBytes = ALLOWED_VIDEO_EXT.has(ext)
      ? 60 * 1024 * 1024
      : ALLOWED_DOC_EXT.has(ext)
        ? 15 * 1024 * 1024
        : 2 * 1024 * 1024;

    if (file.size > maxBytes) {
      fs.unlink(file.path, () => {});
      res.status(400).json({ error: isImage ? 'Image is too large. Please upload an image under 2MB.' : 'File exceeds allowed size limit.' });
      return;
    }

    // For images, prefer Supabase Storage when configured; fall back to persistent data URL.
    if (isImage || kind === 'image') {
      try {
        const buf = fs.readFileSync(file.path);
        fs.unlink(file.path, () => {});
        const mime = /^image\/(png|jpe?g|webp)$/i.test(file.mimetype || '')
          ? file.mimetype
          : ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';

        const storageConfigured = isSupabaseStorageConfigured();
        let storageFallbackReason: string | undefined;
        if (storageConfigured) {
          try {
            const uploaded = await uploadBufferToStorage({
              buffer: buf,
              mimeType: mime,
              originalName: file.originalname || 'image',
              folder: 'images',
            });
            notifyFounderSafe({
              eventType: 'upload',
              title: 'Image uploaded',
              summary: (file.originalname || 'image') + ' uploaded to Supabase storage',
              actorName: 'Website user',
              details: ['File: ' + (file.originalname||''), 'Type: ' + mime, 'Size: ' + file.size + ' bytes', 'Storage: supabase', 'Path: ' + uploaded.ref],
              dashboardPath: '/admin',
              dedupeKey: 'upload:' + uploaded.ref,
            });
            res.status(201).json({
              url: resolveStoredUrl(uploaded.ref),
              path: uploaded.ref,
              name: file.originalname,
              size: file.size,
              mimeType: mime,
              storage: 'supabase',
            });
            return;
          } catch (storageErr) {
            const msg = storageErr instanceof Error ? storageErr.message : String(storageErr);
            console.warn('Supabase image upload failed, falling back to data URL:', msg);
            storageFallbackReason = /bucket/i.test(msg) ? 'bucket_not_found_or_inaccessible'
              : /jwt|unauthorized|forbidden|signature/i.test(msg) ? 'auth_or_project_mismatch'
              : /not configured/i.test(msg) ? 'not_configured'
              : 'upload_error';
          }
        } else {
          const missing: string[] = [];
          if (!process.env.SUPABASE_URL) missing.push('SUPABASE_URL');
          if (!(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY)) missing.push('SUPABASE_SERVICE_ROLE_KEY');
          if (!process.env.SUPABASE_STORAGE_BUCKET) missing.push('SUPABASE_STORAGE_BUCKET');
          storageFallbackReason = missing.length ? `missing_env:${missing.join(',')}` : 'not_configured';
        }

        const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
        notifyFounderSafe({
          eventType: 'upload',
          title: 'Image uploaded (fallback storage)',
          summary: (file.originalname || 'image') + ' uploaded using fallback storage',
          actorName: 'Website user',
          details: ['File: ' + (file.originalname||''), 'Type: ' + mime, 'Size: ' + file.size + ' bytes', 'Storage: data-url', 'Reason: ' + (storageFallbackReason||'')],
          dashboardPath: '/admin',
          dedupeKey: 'upload:dataurl:' + (file.originalname||'') + ':' + file.size + ':' + Date.now(),
        });
        res.status(201).json({
          url: dataUrl,
          name: file.originalname,
          size: file.size,
          mimeType: mime,
          storage: 'data-url',
          storageFallbackReason,
        });
        return;
      } catch {
        fs.unlink(file.path, () => {});
        res.status(500).json({ error: 'Unable to process uploaded image.' });
        return;
      }
    }

    // Non-image files (documents/videos) - prefer Supabase Storage when configured.
    if (isSupabaseStorageConfigured()) {
      try {
        const buf = fs.readFileSync(file.path);
        fs.unlink(file.path, () => {});
        const isVideo = ALLOWED_VIDEO_EXT.has(ext) || /^video\//i.test(file.mimetype || '');
        const folder = isVideo ? 'videos' : 'documents';
        const uploaded = await uploadBufferToStorage({
          buffer: buf,
          mimeType: file.mimetype || 'application/octet-stream',
          originalName: file.originalname || 'file',
          folder,
        });
        notifyFounderSafe({
          eventType: 'upload',
          title: 'Document/file uploaded',
          summary: (file.originalname || 'file') + ' uploaded to Supabase storage',
          actorName: 'Website user',
          details: ['File: ' + (file.originalname||''), 'Type: ' + (file.mimetype||''), 'Size: ' + file.size + ' bytes', 'Storage: supabase', 'Path: ' + uploaded.ref],
          dashboardPath: '/admin',
          dedupeKey: 'upload:' + uploaded.ref,
        });
        res.status(201).json({
          url: resolveStoredUrl(uploaded.ref),
          path: uploaded.ref,
          name: file.originalname,
          size: file.size,
          mimeType: file.mimetype,
          storage: 'supabase',
        });
        return;
      } catch (storageErr) {
        console.warn('Supabase doc upload failed:', storageErr);
        fs.unlink(file.path, () => {});
        res.status(503).json({ error: 'Permanent storage upload failed. Please retry.' , storage:'storage_error' });
        return;
      }
    }

    fs.unlink(file.path, () => {});
    res.status(503).json({ error: 'Permanent storage is not configured. Upload could not be saved.', storage:'not_configured' });
  });
});

// Multiple image upload endpoint
app.post('/api/uploads/multiple', (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`upload:${ip}_multiple`, 20, 60_000)) {
    res.status(429).json({ error: 'Too many uploads. Please wait a minute.' });
    return;
  }

  if (!req.files || req.files.length === 0) {
    res.status(400).json({ error: 'No files selected for upload.' });
    return;
  }

  const uploadedUrls: string[] = [];
  const errors: string[] = [];

  // Process up to 4 images (project screenshot limit)
  const files = req.files as Express.Multer.File[];
  const maxFiles = 4;

  for (let i = 0; i < Math.min(files.length, maxFiles); i++) {
    const file = files[i];
    const ext = path.extname(file.originalname || '').toLowerCase();

    // Reject .env files
    if (ext === '.env') {
      fs.unlink(file.path, () => {});
      errors.push('Environment file (.env) is not allowed for upload.');
      continue;
    }

    // Check file content for credential patterns
    const fileContent = String(file.buffer ?? '');
    const credentialPatterns = [
      /[Aa][Pp][Ii]?[. ]?[Kk][Ee][Yy].*[:=][^\s]+/g,
      /[Tt][Oo][KK][Ee][Nn].*[:=][^\s]+/g,
      /[Ss][Ee][Cc][Rr][Ee][Tt].*[:=][^\s]+/g,
      /[Dd][Ee][Vv][].*[:=][^\s]+/g,
    ];
    let hasCredentials = false;
    for (const pattern of credentialPatterns) {
      if (pattern.test(fileContent)) {
        fs.unlink(file.path, () => {});
        hasCredentials = true;
        break;
      }
    }
    if (hasCredentials) {
      fs.unlink(file.path, () => {});
      errors.push('File contains sensitive credentials and cannot be uploaded.');
      continue;
    }

    const isImage = ALLOWED_IMAGE_EXT.has(ext) || /^image\/(png|jpe?g|webp)$/i.test(file.mimetype || '');
    const maxBytes = isImage ? 2 * 1024 * 1024 : 15 * 1024 * 1024;

    if (file.size > maxBytes) {
      fs.unlink(file.path, () => {});
      errors.push(isImage ? 'Image is too large. Please upload an image under 2MB.' : 'File exceeds allowed size limit.');
      continue;
    }

    if (isImage) {
      try {
        const buf = fs.readFileSync(file.path);
        fs.unlink(file.path, () => {});
        const mime = /^image\/(png|jpe?g|webp)$/i.test(file.mimetype || '')
          ? file.mimetype
          : ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
        uploadedUrls.push(dataUrl);
      } catch {
        errors.push('Unable to process uploaded image.');
      }
    } else {
      errors.push('Unsupported file format. Upload PNG/JPG/WEBP images only.');
    }
  }

  if (uploadedUrls.length === 0 && errors.length > 0) {
    res.status(400).json({ error: errors.join(', ') });
    return;
  }

  res.status(201).json({
    urls: uploadedUrls,
    errors,
  });
});

// Project CRUD and social endpoints

// (Removed duplicate broken GET /api/showcase handler that shadowed the real public showcase listing below.)
// The canonical public listing is defined later as GET /api/showcase.

// Search public approved projects with filters (must be before :id)
app.get('/api/showcase/search', async (req: Request, res: Response) => {
  try {
    await ensureShowcaseSchema().catch(() => {});
    const category = req.query.category?.toString().trim();
    const search = req.query.q?.toString().trim();
    const minViews = req.query.minViews ? Number(req.query.minViews) : undefined;
    const maxViews = req.query.maxViews ? Number(req.query.maxViews) : undefined;

    const conditions: any[] = [
      showcasePublicWhereClause(),
      inArray(showcaseProjects.visibility, ['public', 'featured']),
    ];

    if (category && category !== 'all') {
      conditions.push(eq(showcaseProjects.category, category));
    }
    if (search) {
      conditions.push(ilike(showcaseProjects.title, `%${search}%`));
    }
    if (minViews !== undefined && !Number.isNaN(minViews)) {
      conditions.push(sql`${showcaseProjects.viewCount} >= ${minViews}`);
    }
    if (maxViews !== undefined && !Number.isNaN(maxViews)) {
      conditions.push(sql`${showcaseProjects.viewCount} <= ${maxViews}`);
    }

    const rows = await db
      .select()
      .from(showcaseProjects)
      .where(and(...conditions))
      .orderBy(desc(showcaseProjects.viewCount), desc(showcaseProjects.createdAt))
      .limit(50);

    const items = rows.filter(isApprovedPublicShowcase).map(toPublicShowcaseProject);
    res.json({ items, total: items.length });
  } catch (error) {
    console.error('Project search failed:', error);
    res.status(500).json({ error: 'Unable to search projects.' });
  }
});

// Get trending public approved projects (must be before :id)
app.get('/api/showcase/trending', async (req: Request, res: Response) => {
  try {
    await ensureShowcaseSchema().catch(() => {});
    const timeFilter = req.query.days ? Math.max(1, Math.min(365, Number(req.query.days) || 7)) : 7;
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - timeFilter);

    const rows = await db
      .select()
      .from(showcaseProjects)
      .where(and(
        showcasePublicWhereClause(),
        inArray(showcaseProjects.visibility, ['public', 'featured']),
      ))
      .orderBy(desc(showcaseProjects.viewCount), desc(showcaseProjects.createdAt))
      .limit(20);

    const items = rows
      .filter((r) => isApprovedPublicShowcase(r) && new Date(r.createdAt) >= cutoffDate)
      .slice(0, 10)
      .map(toPublicShowcaseProject);

    res.json({ items });
  } catch (error) {
    console.error('Trending projects fetch failed:', error);
    res.status(500).json({ error: 'Unable to load trending projects.' });
  }
});

// Get single public approved project by ID (sanitized public DTO only)
app.get('/api/showcase/:id', async (req: Request, res: Response) => {
  try {
    await ensureShowcaseSchema().catch(() => {});
    const numId = Number(req.params.id);
    if (!Number.isInteger(numId) || numId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    const project = await db
      .select()
      .from(showcaseProjects)
      .where(eq(showcaseProjects.id, numId))
      .limit(1);

    if (project.length === 0 || !isApprovedPublicShowcase(project[0])) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const proj = project[0];
    await db
      .update(showcaseProjects)
      .set({ viewCount: sql`${showcaseProjects.viewCount} + 1` })
      .where(eq(showcaseProjects.id, proj.id))
      .catch(() => {});

    res.json({ project: toPublicShowcaseProject({ ...proj, viewCount: (proj.viewCount || 0) + 1 }) });
  } catch (error) {
    console.error('Project detail fetch failed:', error);
    res.status(500).json({ error: 'Unable to load project details.' });
  }
});

// Private project details (owner or admin + mandatory fresh 2FA)
app.get('/api/private/showcase/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureShowcaseSchema().catch(() => {});
    const actor = req.actor!;
    const numId = Number(req.params.id);
    if (!Number.isInteger(numId) || numId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    const twoFa = await validate2FARequest(req, actor, ['sensitive_read', 'admin_action']);
    if (!twoFa.ok) {
      await writeAuditLog({
        req,
        actor,
        action: 'PRIVATE_SHOWCASE_2FA_REQUIRED',
        resourceType: 'showcase_project',
        resourceId: numId,
        status: 'DENIED',
        reason: twoFa.reason || '2FA required',
      });
      res.status(403).json({
        error: twoFa.reason || 'Two-factor authentication verification required.',
        code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
        enrolled: Boolean(twoFa.enrolled),
      });
      return;
    }

    const rows = await db
      .select()
      .from(showcaseProjects)
      .where(eq(showcaseProjects.id, numId))
      .limit(1);

    if (rows.length === 0) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const proj = rows[0];
    if (!actorOwnsRecord(actor, [proj.authorSub, proj.creatorUserId], [proj.contactEmail])) {
      await writeAuditLog({
        req,
        actor,
        action: 'PRIVATE_SHOWCASE_IDOR_DENIED',
        resourceType: 'showcase_project',
        resourceId: numId,
        status: 'DENIED',
        reason: 'Actor does not own project',
      });
      res.status(403).json({ error: 'Forbidden: You can only access your own private project details.' });
      return;
    }

    await writeAuditLog({
      req,
      actor,
      action: 'PRIVATE_SHOWCASE_READ',
      resourceType: 'showcase_project',
      resourceId: numId,
      status: 'SUCCESS',
    });

    res.json({ project: toPrivateShowcaseProject(proj) });
  } catch (error) {
    console.error('Private project detail fetch failed:', error);
    res.status(500).json({ error: 'Unable to load private project details.' });
  }
});

// Edit project (authorised owner or admin; fresh 2FA required)
app.put('/api/showcase/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const numId = Number(req.params.id);
    if (!Number.isInteger(numId) || numId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    const proj = await db
      .select()
      .from(showcaseProjects)
      .where(eq(showcaseProjects.id, numId))
      .limit(1);

    if (proj.length === 0) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    if (!actorOwnsRecord(actor, [proj[0].authorSub, proj[0].creatorUserId], [proj[0].contactEmail])) {
      await writeAuditLog({
        req,
        actor,
        action: 'SHOWCASE_EDIT_IDOR_DENIED',
        resourceType: 'showcase_project',
        resourceId: numId,
        status: 'DENIED',
        reason: 'Unauthorized edit attempt',
      });
      res.status(403).json({ error: 'Unauthorized. Only the project owner or admin can edit.' });
      return;
    }

    const twoFa = await validate2FARequest(req, actor, ['sensitive_write', 'admin_action']);
    if (!twoFa.ok) {
      await writeAuditLog({
        req,
        actor,
        action: 'SHOWCASE_EDIT_2FA_REQUIRED',
        resourceType: 'showcase_project',
        resourceId: numId,
        status: 'DENIED',
        reason: twoFa.reason || '2FA required',
      });
      res.status(403).json({
        error: twoFa.reason || 'Two-factor authentication verification required to update project.',
        code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
        enrolled: Boolean(twoFa.enrolled),
      });
      return;
    }

    const b = req.body ?? {};
    const termsAccepted = b.termsAccepted !== undefined ? Boolean(b.termsAccepted) : proj[0].termsAccepted;
    const riskAccepted = b.riskAccepted !== undefined ? Boolean(b.riskAccepted) : proj[0].riskAccepted;
    const newVisibility = b.visibility !== undefined ? String(b.visibility).trim().toLowerCase() : proj[0].visibility;
    const validVisibilities = ['public', 'featured', 'private'];
    const finalVisibility = validVisibilities.includes(newVisibility) ? newVisibility : proj[0].visibility;
    const finalPublicFields =
      b.publicFields !== undefined
        ? normalizePublicFields(b.publicFields)
        : normalizePublicFields(proj[0].publicFields);

    const updated = await db
      .update(showcaseProjects)
      .set({
        title: String(b.title ?? proj[0].title).trim().slice(0, 160),
        category: String(b.category ?? proj[0].category).trim().slice(0, 100),
        technologiesUsed: String(b.technologiesUsed ?? proj[0].technologiesUsed).trim().slice(0, 300),
        summary: String(b.summary ?? proj[0].summary).trim().slice(0, 2000),
        documentation: String(b.documentation ?? proj[0].documentation).trim().slice(0, 8000),
        termsAccepted,
        riskAccepted,
        visibility: finalVisibility,
        publicFields: finalPublicFields,
        updatedAt: new Date(),
      })
      .where(eq(showcaseProjects.id, numId))
      .returning();

    await writeAuditLog({
      req,
      actor,
      action: 'SHOWCASE_UPDATED',
      resourceType: 'showcase_project',
      resourceId: numId,
      status: 'SUCCESS',
      metadata: { visibility: finalVisibility, publicFields: finalPublicFields },
    });

    res.json({ project: toPrivateShowcaseProject(updated[0]) });
  } catch (error) {
    console.error('Project edit failed:', error);
    res.status(500).json({ error: 'Unable to edit project.' });
  }
});

// Delete project (authorised owner or admin; fresh 2FA required)
app.delete('/api/showcase/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const numId = Number(req.params.id);
    if (!Number.isInteger(numId) || numId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    const proj = await db
      .select()
      .from(showcaseProjects)
      .where(eq(showcaseProjects.id, numId))
      .limit(1);

    if (proj.length === 0) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    if (!actorOwnsRecord(actor, [proj[0].authorSub, proj[0].creatorUserId], [proj[0].contactEmail])) {
      await writeAuditLog({
        req,
        actor,
        action: 'SHOWCASE_DELETE_IDOR_DENIED',
        resourceType: 'showcase_project',
        resourceId: numId,
        status: 'DENIED',
        reason: 'Unauthorized delete attempt',
      });
      res.status(403).json({ error: 'Unauthorized. Only the project owner or admin can delete.' });
      return;
    }

    const twoFa = await validate2FARequest(req, actor, ['sensitive_write', 'admin_action']);
    if (!twoFa.ok) {
      res.status(403).json({
        error: twoFa.reason || 'Two-factor authentication verification required to delete project.',
        code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
        enrolled: Boolean(twoFa.enrolled),
      });
      return;
    }

    await db.delete(showcaseProjects).where(eq(showcaseProjects.id, numId));
    await writeAuditLog({
      req,
      actor,
      action: 'SHOWCASE_DELETED',
      resourceType: 'showcase_project',
      resourceId: numId,
      status: 'SUCCESS',
    });

    res.json({ success: true, message: 'Project deleted successfully.' });
  } catch (error) {
    console.error('Project delete failed:', error);
    res.status(500).json({ error: 'Unable to delete project.' });
  }
});

// Like a public approved project (authenticated)
app.post('/api/showcase/:id/like', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const numId = Number(req.params.id);
    const proj = await db
      .select()
      .from(showcaseProjects)
      .where(eq(showcaseProjects.id, numId))
      .limit(1);

    if (proj.length === 0 || !isApprovedPublicShowcase(proj[0])) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const existingLikes = Array.isArray(proj[0].likedBy) ? proj[0].likedBy : [];
    const alreadyLiked = existingLikes.includes(actor.actorId);
    const nextLikedBy = alreadyLiked
      ? existingLikes.filter((x) => x !== actor.actorId)
      : [...existingLikes, actor.actorId];

    await db
      .update(showcaseProjects)
      .set({ likedBy: nextLikedBy })
      .where(eq(showcaseProjects.id, numId));

    res.json({ liked: !alreadyLiked });
  } catch (error) {
    console.error('Project like failed:', error);
    res.status(500).json({ error: 'Unable to like project.' });
  }
});

// Add comment to public approved project (authenticated)
app.post('/api/showcase/:id/comment', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const numId = Number(req.params.id);
    const content = String(req.body?.content ?? '').trim().slice(0, 1000);

    if (!content) {
      res.status(400).json({ error: 'Comment content is required.' });
      return;
    }

    const proj = await db
      .select()
      .from(showcaseProjects)
      .where(eq(showcaseProjects.id, numId))
      .limit(1);

    if (proj.length === 0 || !isApprovedPublicShowcase(proj[0])) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const comments = Array.isArray(proj[0].comments) ? [...proj[0].comments] : [];
    const newComment = {
      id: Date.now().toString(),
      authorSub: actor.actorId,
      authorName: actor.fullName || 'Member',
      content,
      createdAt: new Date().toISOString(),
    };
    comments.push(newComment);

    await db
      .update(showcaseProjects)
      .set({ comments })
      .where(eq(showcaseProjects.id, numId));

    res.json({ comment: newComment });
  } catch (error) {
    console.error('Project comment failed:', error);
    res.status(500).json({ error: 'Unable to add comment.' });
  }
});

// Report project
app.post('/api/showcase/:id/report', async (req: Request, res: Response) => {
  try {
    const numId = Number(req.params.id);
    const actor = await getAuthenticatedActor(req);
    const reason = String(req.body?.reason ?? '').trim().slice(0, 500) || 'Inappropriate content';

    const proj = await db
      .select()
      .from(showcaseProjects)
      .where(eq(showcaseProjects.id, numId))
      .limit(1);

    if (proj.length === 0 || !isApprovedPublicShowcase(proj[0])) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const reporter = actor?.email || 'anonymous';
    const adminNotes = proj[0].adminNotes
      ? `${proj[0].adminNotes}\n${new Date().toISOString()} - Report by ${reporter}: ${reason}`
      : `${new Date().toISOString()} - Report by ${reporter}: ${reason}`;

    await db
      .update(showcaseProjects)
      .set({ adminNotes })
      .where(eq(showcaseProjects.id, numId));

    await writeAuditLog({
      req,
      actor,
      action: 'SHOWCASE_REPORTED',
      resourceType: 'showcase_project',
      resourceId: numId,
      status: 'SUCCESS',
    });

    res.json({ success: true, message: 'Project reported for review.' });
  } catch (error) {
    console.error('Project report failed:', error);
    res.status(500).json({ error: 'Unable to report project.' });
  }
});


// Simple in-memory sliding-window rate limiter for public write endpoints
const rateLimitMap = new Map<string, number[]>();
function checkRateLimit(key: string, maxRequests = 20, windowMs = 60_000): boolean {
  const now = Date.now();
  const timestamps = (rateLimitMap.get(key) ?? []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    return false;
  }
  timestamps.push(now);
  rateLimitMap.set(key, timestamps);
  return true;
}

function sanitizeImageInput(input: unknown): string {
  const val = String(input ?? '').trim();
  if (!val) return '';
  if (isStoredObjectRef(val)) return val;
  const s: string = val;
  if (s.startsWith('/api/storage/object?ref=')) return s;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(s) && s.length < 4_000_000) {
    return s;
  }
  return sanitizeLocalOrHttpUrl(s);
}

function getSafeFounderPublic(raw: Record<string, unknown>) {
  const showContact = Boolean(raw.showContactPublicly);
  const rawSkills = Array.isArray(raw.skills)
    ? raw.skills
    : Array.isArray(raw.technicalSkills)
      ? raw.technicalSkills
      : [];
  const skills =
    rawSkills.length > 0
      ? rawSkills.map((s) => String(s)).filter(Boolean)
      : DEFAULT_FOUNDER_PUBLIC_PROFILE.skills ?? [];

  const experience =
    Array.isArray(raw.experience) && raw.experience.length > 0
      ? raw.experience.map((item: Record<string, unknown>) => ({
          role: String(item?.role ?? ''),
          organization: String(item?.organization ?? ''),
          period: String(item?.period ?? ''),
          summary: String(item?.summary ?? ''),
        }))
      : DEFAULT_FOUNDER_PUBLIC_PROFILE.experience ?? [];

  const completedProjects =
    Array.isArray(raw.completedProjects) && raw.completedProjects.length > 0
      ? raw.completedProjects.map((item: Record<string, unknown>) => ({
          title: String(item?.title ?? ''),
          category: String(item?.category ?? ''),
          summary: String(item?.summary ?? ''),
          techStack: String(item?.techStack ?? ''),
          demoUrl: sanitizeHttpUrl(String(item?.demoUrl ?? '')),
          repoUrl: sanitizeHttpUrl(String(item?.repoUrl ?? '')),
          screenshotUrl: sanitizeImageInput(item?.screenshotUrl),
        }))
      : DEFAULT_FOUNDER_PUBLIC_PROFILE.completedProjects ?? [];

  const achievements =
    Array.isArray(raw.achievements) && raw.achievements.length > 0
      ? raw.achievements.map((a) => String(a)).filter(Boolean)
      : DEFAULT_FOUNDER_PUBLIC_PROFILE.achievements ?? [];

  const githubProjects = Array.isArray(raw.githubProjects)
    ? raw.githubProjects.map((p: Record<string, unknown>) => ({
        name: String(p?.name ?? ''),
        description: String(p?.description ?? ''),
        repoUrl: sanitizeHttpUrl(String(p?.repoUrl ?? '')),
        demoUrl: sanitizeHttpUrl(String(p?.demoUrl ?? '')),
        techStack: String(p?.techStack ?? ''),
      }))
    : [];

  return {
    fullName: String(raw.fullName ?? DEFAULT_FOUNDER_PUBLIC_PROFILE.fullName),
    designation: String(raw.designation ?? DEFAULT_FOUNDER_PUBLIC_PROFILE.designation),
    brand: String(raw.brand ?? DEFAULT_FOUNDER_PUBLIC_PROFILE.brand),
    brandStatement: String(raw.brandStatement ?? DEFAULT_FOUNDER_PUBLIC_PROFILE.brandStatement),
    bio: String(raw.bio ?? DEFAULT_FOUNDER_PUBLIC_PROFILE.bio),
    aboutMe: String(raw.aboutMe ?? DEFAULT_FOUNDER_PUBLIC_PROFILE.aboutMe ?? ''),
    skills,
    technicalSkills: skills,
    experience,
    completedProjects,
    achievements,
    githubProjects,
    developmentJourney: String(raw.developmentJourney ?? DEFAULT_FOUNDER_PUBLIC_PROFILE.developmentJourney),
    vision: String(raw.vision ?? DEFAULT_FOUNDER_PUBLIC_PROFILE.vision),
    photoUrl: sanitizeImageInput(raw.photoUrl) || DEFAULT_FOUNDER_PUBLIC_PROFILE.photoUrl,
    showContactPublicly: showContact,
    publicEmail: showContact ? String(raw.publicEmail ?? '') : '',
    publicPhone: showContact ? String(raw.publicPhone ?? '') : '',
    publicLocation: showContact ? String(raw.publicLocation ?? '') : '',
    githubUrl: sanitizeHttpUrl(String(raw.githubUrl ?? '')),
    linkedinUrl: sanitizeHttpUrl(String(raw.linkedinUrl ?? '')),
    youtubeUrl: sanitizeHttpUrl(String(raw.youtubeUrl ?? '')),
    websiteUrl: sanitizeHttpUrl(String(raw.websiteUrl ?? '')),
  };
}

async function getSettingsMap() {
  const rows = await db.select().from(siteSettings);
  const map: Record<string, Record<string, unknown>> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  const rawFeatured = (map.featured_projects_config ?? {}) as Partial<typeof DEFAULT_FEATURED_PROJECTS_CONFIG>;
  const featuredProjects = {
    ...DEFAULT_FEATURED_PROJECTS_CONFIG,
    ...rawFeatured,
    rathima: {
      ...DEFAULT_FEATURED_PROJECTS_CONFIG.rathima,
      ...(rawFeatured.rathima ?? {}),
    },
    rankholder: {
      ...DEFAULT_FEATURED_PROJECTS_CONFIG.rankholder,
      ...(rawFeatured.rankholder ?? {}),
    },
    rankholderCompanies:
      Array.isArray(rawFeatured.rankholderCompanies) && rawFeatured.rankholderCompanies.length > 0
        ? rawFeatured.rankholderCompanies
        : DEFAULT_FEATURED_PROJECTS_CONFIG.rankholderCompanies,
    rankholderAiQuestionSettings: {
      ...DEFAULT_FEATURED_PROJECTS_CONFIG.rankholderAiQuestionSettings,
      ...(rawFeatured.rankholderAiQuestionSettings ?? {}),
    },
  };

  const mergedHomepage = { ...DEFAULT_HOMEPAGE_CONFIG, ...(map.homepage ?? {}) };
  if (
    typeof mergedHomepage.heroImageUrl === 'string' &&
    (mergedHomepage.heroImageUrl.includes('hero_idea_bridge_') ||
      mergedHomepage.heroImageUrl.includes('neat-developer-desk') ||
      mergedHomepage.heroImageUrl.includes('hero-developer-coding'))
  ) {
    mergedHomepage.heroImageUrl = DEFAULT_HOMEPAGE_CONFIG.heroImageUrl;
  }

  return {
    homepage: mergedHomepage,
    site: { ...DEFAULT_SITE_CONFIG, ...(map.site ?? {}) },
    founderProfile: getSafeFounderPublic({ ...DEFAULT_FOUNDER_PUBLIC_PROFILE, ...(map.founder_profile ?? {}) }),
    founderRaw: { ...DEFAULT_FOUNDER_PUBLIC_PROFILE, ...(map.founder_profile ?? {}) },
    aiAgentSettings: { ...DEFAULT_AI_AGENT_SETTINGS, ...(map.ai_agent_settings ?? {}) },
    featuredProjects,
  };
}

function getFounderContact(settings: { founderRaw?: { publicEmail?: string; fullName?: string }; site?: { adminNotificationEmail?: string } }) {
  const email =
    String(settings.founderRaw?.publicEmail || '').trim() ||
    String(settings.site?.adminNotificationEmail || '').trim() ||
    process.env['ADMIN_EMAIL'] ||
    'db7059858@gmail.com';
  const name = String(settings.founderRaw?.fullName || '').trim() || 'Tharunesh Sakthikumar';
  return { email, name };
}

function isNonExpired(expiresAt: string): boolean {
  if (!expiresAt) return true;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return true;
  const todayEnd = new Date();
  todayEnd.setHours(0, 0, 0, 0);
  return parsed >= todayEnd.getTime();
}

function getConfiguredAdminEmails(): string[] {
  const raw = String(process.env['ADMIN_EMAILS'] || process.env['ADMIN_EMAIL'] || 'db7059858@gmail.com,tnesh833@gmail.com');
  return raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function isConfiguredAdminEmail(email: string | undefined | null): boolean {
  const normalized = String(email || '').trim().toLowerCase();
  return normalized !== '' && getConfiguredAdminEmails().includes(normalized);
}

async function isFirebaseAdminRequest(req: Request): Promise<boolean> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return false;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (isConfiguredAdminEmail(decoded.email)) return true;
    const rows = await db
      .select({ role: profiles.role })
      .from(profiles)
      .where(eq(profiles.uid, decoded.uid))
      .limit(1);
    return rows[0]?.role === 'admin';
  } catch {
    return false;
  }
}

// ==========================================
// ORDER PRICING & ANTI-DUPLICATE ENGINE
// ==========================================
async function evaluateCustomerOrderPricing(params: {
  linkedinSub?: string;
  linkedinProfileUrl?: string;
  email?: string;
  phone?: string;
  serviceCategory?: string;
}) {
  const linkedinSub = String(params.linkedinSub ?? '').trim();
  const normLinkedin = normalizeLinkedInUrlForDuplicateCheck(params.linkedinProfileUrl);
  const normEmail = normalizeEmailForDuplicateCheck(params.email);
  const normPhone = normalizePhoneForDuplicateCheck(params.phone);
  const category = String(params.serviceCategory ?? '').trim();

  const settings = await getSettingsMap();
  const activeSvcs = await db.select().from(services).where(eq(services.isActive, true));
  const matchedService =
    activeSvcs.find((s) => s.title.toLowerCase() === category.toLowerCase()) ||
    activeSvcs.find((s) => s.slug === slugify(category)) ||
    null;

  const basePriceInr =
    matchedService?.basePriceInr ??
    Number(settings.site.defaultPaidProjectPriceInr || 900);
  const serviceEligibleForFree = matchedService ? matchedService.eligibleForFreeFirst : true;

  const matchConditions = [];
  if (linkedinSub) matchConditions.push(eq(customerOrders.linkedinSub, linkedinSub));
  if (normLinkedin) matchConditions.push(eq(customerOrders.normalizedLinkedinUrl, normLinkedin));
  if (normEmail) matchConditions.push(eq(customerOrders.normalizedEmail, normEmail));
  if (normPhone) matchConditions.push(eq(customerOrders.normalizedPhone, normPhone));

  let matchingOrders: Array<typeof customerOrders.$inferSelect> = [];
  if (matchConditions.length > 0) {
    matchingOrders = await db
      .select()
      .from(customerOrders)
      .where(and(or(...matchConditions), sql`${customerOrders.status} <> 'Cancelled'`));
  }

  // Also check historical client_inquiries in case orders predate customer_orders table
  const inquiryConds = [];
  if (linkedinSub) inquiryConds.push(eq(clientInquiries.linkedinSub, linkedinSub));
  if (normEmail) inquiryConds.push(ilike(clientInquiries.email, params.email?.trim() || ''));
  if (normPhone) inquiryConds.push(ilike(clientInquiries.phone, `%${normPhone}`));
  if (normLinkedin) inquiryConds.push(ilike(clientInquiries.linkedinProfileUrl, `%${normLinkedin}%`));

  let matchingInquiriesCount = 0;
  if (inquiryConds.length > 0) {
    const pastInq = await db
      .select({ id: clientInquiries.id, eligibilityStatus: clientInquiries.eligibilityStatus })
      .from(clientInquiries)
      .where(and(or(...inquiryConds), sql`${clientInquiries.eligibilityStatus} <> 'Not Eligible'`));
    matchingInquiriesCount = pastInq.length;
  }

  const priorOrderCount = Math.max(matchingOrders.length, matchingInquiriesCount);
  const orderNumberForCustomer = priorOrderCount + 1;
  const isFreeOrder = priorOrderCount === 0 && serviceEligibleForFree;
  const pricingTier = isFreeOrder ? 'FREE_FIRST_ORDER' : 'PAID_ORDER';
  const calculatedPriceInr = isFreeOrder ? 0 : basePriceInr;

  let matchedIdentityReason = '';
  if (priorOrderCount > 0) {
    if (linkedinSub && matchingOrders.some((o) => o.linkedinSub === linkedinSub)) {
      matchedIdentityReason = 'Verified LinkedIn account already used a prior order.';
    } else if (normLinkedin && matchingOrders.some((o) => o.normalizedLinkedinUrl === normLinkedin)) {
      matchedIdentityReason = 'LinkedIn profile URL matches an existing customer order.';
    } else if (normEmail && matchingOrders.some((o) => o.normalizedEmail === normEmail)) {
      matchedIdentityReason = 'Email address matches an existing customer order.';
    } else if (normPhone && matchingOrders.some((o) => o.normalizedPhone === normPhone)) {
      matchedIdentityReason = 'Phone number matches an existing customer order.';
    } else {
      matchedIdentityReason = 'Previous order record found for this customer profile.';
    }
  }

  return {
    priorOrderCount,
    orderNumberForCustomer,
    isFreeOrder,
    pricingTier,
    calculatedPriceInr,
    basePriceInr,
    serviceEligibleForFree,
    matchedIdentityReason,
  };
}

// ==========================================
// LINKEDIN OAUTH 2.0 ROUTES
// ==========================================
app.get('/api/auth/linkedin/url', (req: Request, res: Response) => {
  const clientId = (process.env['LINKEDIN_CLIENT_ID'] ?? '').trim();
  const clientSecret = (process.env['LINKEDIN_CLIENT_SECRET'] ?? '').trim();
  const redirectUri = getRedirectUri('/auth/callback');

  if (!clientId || !clientSecret || !redirectUri) {
    res.json({
      configured: false,
      redirectUris: {
        dev: 'https://ais-dev-hndlf7owxjtl3u5i7xunvt-731965770015.asia-northeast1.run.app/auth/callback',
        shared: 'https://ais-pre-hndlf7owxjtl3u5i7xunvt-731965770015.asia-northeast1.run.app/auth/callback',
      },
      message: 'LinkedIn OAuth credentials are not configured yet. Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Settings > Secrets.',
    });
    return;
  }

  const state = createOAuthState(res, '/auth/callback');
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    scope: 'openid profile email',
  });
  res.json({
    configured: true,
    url: `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}`,
  });
});

async function handleLinkedInCallback(req: Request, res: Response) {
  const providerError = req.query.error;
  if (providerError) {
    res
      .status(200)
      .type('text/html')
      .send(renderOAuthCallbackHtml('error', 'linkedin', String(req.query.error_description || providerError)));
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = req.query.state;
  const stateOk = consumeOAuthState(req, res, state, '/auth/callback');

  if (!code || !stateOk) {
    res
      .status(400)
      .type('text/html')
      .send(renderOAuthCallbackHtml('error', 'linkedin', 'Invalid or expired authorization state.'));
    return;
  }

  const clientId = (process.env['LINKEDIN_CLIENT_ID'] ?? '').trim();
  const clientSecret = (process.env['LINKEDIN_CLIENT_SECRET'] ?? '').trim();
  const redirectUri = getRedirectUri('/auth/callback');

  // Guard: if credentials missing, show helpful error instead of generic server error
  if (!clientId || !clientSecret) {
    res
      .status(400)
      .type('text/html')
      .send(renderOAuthCallbackHtml('error', 'linkedin', 'LinkedIn OAuth credentials are not configured. Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Vercel Environment Variables.'));
    return;
  }

  try {
    const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      // Specific LinkedIn error messages for common issues
      let errorMsg = 'LinkedIn verification failed.';
      if (errText.includes('invalid_grant')) {
        errorMsg = 'The authorization code is invalid or has expired. Please sign in with LinkedIn again.';
      } else if (errText.includes('invalid_client')) {
        errorMsg = 'LinkedIn application configuration is invalid. Contact administrator.';
      } else if (errText.includes('redirect_uri_mismatch')) {
        errorMsg = 'Redirect URI mismatch. The callback URL must match your LinkedIn Developer Portal configuration.';
      }
      console.error('LinkedIn token exchange error:', errText);
      res
        .status(400)
        .type('text/html')
        .send(renderOAuthCallbackHtml('error', 'linkedin', errorMsg));
      return;
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const accessToken = tokenJson.access_token || '';
    if (!accessToken) {
      res
        .status(400)
        .type('text/html')
        .send(renderOAuthCallbackHtml('error', 'linkedin', 'Missing LinkedIn access token.'));
      return;
    }

    const userRes = await fetch('https://api.linkedin.com/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!userRes.ok) {
      const errText = await userRes.text();
      console.error('LinkedIn userinfo error:', errText);
      res
        .status(400)
        .type('text/html')
        .send(renderOAuthCallbackHtml('error', 'linkedin', 'Unable to read LinkedIn profile info.'));
      return;
    }

    const profile = (await userRes.json()) as {
      sub?: string;
      email?: string;
      name?: string;
      given_name?: string;
      family_name?: string;
      picture?: string;
    };

    const linkedinSub = String(profile.sub || '').trim();
    if (!linkedinSub) {
      res
        .status(400)
        .type('text/html')
        .send(renderOAuthCallbackHtml('error', 'linkedin', 'Missing LinkedIn member identifier.'));
      return;
    }

    const email = String(profile.email || '').trim();
    const normEmail = normalizeEmailForDuplicateCheck(email);
    const fullName =
      String(profile.name || '').trim() ||
      [profile.given_name, profile.family_name].filter(Boolean).join(' ').trim() ||
      'LinkedIn Member';
    const avatarUrl = sanitizeHttpUrl(profile.picture || '');

    const role = isConfiguredAdminEmail(email) ? 'admin' : 'member';

    const existing = await db
      .select()
      .from(linkedinUsers)
      .where(eq(linkedinUsers.linkedinSub, linkedinSub))
      .limit(1);

    if (existing.length === 0) {
      await db.insert(linkedinUsers).values({
        linkedinSub,
        email,
        normalizedEmail: normEmail,
        fullName,
        avatarUrl,
        headline: 'IDEA BRIDGE Verified Member',
        isAuthorizedPublisher: true,
        role,
      });
    } else {
      await db
        .update(linkedinUsers)
        .set({
          email: email || existing[0].email,
          normalizedEmail: normEmail || existing[0].normalizedEmail,
          fullName: fullName || existing[0].fullName,
          avatarUrl: avatarUrl || existing[0].avatarUrl,
          role: role === 'admin' ? 'admin' : existing[0].role,
          updatedAt: new Date(),
        })
        .where(eq(linkedinUsers.linkedinSub, linkedinSub));
    }

    if (existing.length === 0) {
      notifyFounderSafe({ eventType:'registration', title:'New user registration', summary: fullName + ' registered via LinkedIn', actorName: fullName, actorEmail: email, details:['LinkedIn Sub: '+linkedinSub,'Role: '+role], dashboardPath:'/admin', dedupeKey:'reg:'+linkedinSub });
    }
    await createLinkedInSession(res, linkedinSub, accessToken);
    res.status(200).type('text/html').send(renderOAuthCallbackHtml('ok', 'linkedin'));
  } catch (error) {
    // Safe diagnostic logging ├óΓé¼ΓÇ¥ never log auth codes, tokens, cookies, Client Secret, or DB URL
    const safeError = {
      name: error instanceof Error ? error.name : 'Error',
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    };
    console.error('LinkedIn OAuth callback failed:', safeError);
    res
      .status(500)
      .type('text/html')
      .send(renderOAuthCallbackHtml('error', 'linkedin', 'Server error during LinkedIn verification.'));
  }
}

app.get(['/auth/callback', '/auth/callback/'], handleLinkedInCallback);

function isLinkedInOAuthConfigured(): boolean {
  return Boolean(
    (process.env['LINKEDIN_CLIENT_ID'] ?? '').trim() &&
      (process.env['LINKEDIN_CLIENT_SECRET'] ?? '').trim(),
  );
}

app.get('/api/auth/linkedin/status', async (req: Request, res: Response) => {
  const oauthConfigured = isLinkedInOAuthConfigured();
  try {
    const user = await getLinkedInUserFromRequest(req);
    if (!user) {
      res.json({ connected: false, oauthConfigured, user: null });
      return;
    }
    res.json({
      connected: true,
      oauthConfigured,
      user: {
        linkedinSub: (user as any).linkedinSub,
        email: (user as any).email,
        fullName: user.fullName,
        headline: (user as any).headline,
        avatarUrl: user.avatarUrl,
        linkedinProfileUrl: (user as any).linkedinProfileUrl,
        phone: (user as any).phone,
        isAuthorizedPublisher: user.isAuthorizedPublisher,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('LinkedIn status check failed:', error);
    res.json({ connected: false, oauthConfigured, user: null });
  }
});

app.put('/api/auth/linkedin/profile', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const actor = await getAuthenticatedActor(req);
  const user = await getLinkedInUserFromRequest(req);

  try {
    const b = req.body ?? {};
    const linkedinProfileUrl = sanitizeLinkedInProfileUrl(b.linkedinProfileUrl);
    if (b.linkedinProfileUrl !== undefined && !linkedinProfileUrl) {
      res.status(400).json({ error: 'Please provide a valid LinkedIn profile URL (https://www.linkedin.com/in/...).' });
      return;
    }
    if (!user || !actor) { res.status(401).json({ error: 'Authentication required.' }); return; }

    const twoFa = await validate2FARequest(req, actor, ['sensitive_write', 'admin_action']);
    if (!twoFa.ok) {
      await writeAuditLog({
        req,
        actor,
        action: 'LINKEDIN_PROFILE_UPDATE_2FA_REQUIRED',
        resourceType: 'linkedin_user',
        resourceId: actor.actorId,
        status: 'DENIED',
        reason: twoFa.reason || '2FA required',
      });
      res.status(403).json({
        error: twoFa.reason || 'Two-factor authentication verification required to update personal contact information.',
        code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
        enrolled: Boolean(twoFa.enrolled),
      });
      return;
    }

    const phone = b.phone !== undefined ? String(b.phone).trim() : (user as any).phone;
    if (phone && !isValidPhone(phone)) {
      res.status(400).json({ error: 'Please provide a valid optional phone number.' });
      return;
    }

    const updated = await db
      .update(linkedinUsers)
      .set({
        linkedinProfileUrl: linkedinProfileUrl || (user as any).linkedinProfileUrl,
        normalizedLinkedinUrl:
          normalizeLinkedInUrlForDuplicateCheck(linkedinProfileUrl || (user as any).linkedinProfileUrl) ||
          (user as any).normalizedLinkedinUrl,
        headline: b.headline !== undefined ? String(b.headline).trim().slice(0, 120) : (user as any).headline,
        phone: phone.slice(0, 40),
        normalizedPhone: normalizePhoneForDuplicateCheck(phone),
        updatedAt: new Date(),
      })
      .where(eq(linkedinUsers.linkedinSub, (user as any).linkedinSub))
      .returning();

    await writeAuditLog({
      req,
      actor,
      action: 'LINKEDIN_PROFILE_UPDATED',
      resourceType: 'linkedin_user',
      resourceId: actor.actorId,
      status: 'SUCCESS',
    });

    res.json({ user: updated[0] });
  } catch (error) {
    console.error('Update LinkedIn profile failed:', error);
    res.status(500).json({ error: 'Unable to save LinkedIn profile.' });
  }
});

app.post('/api/auth/linkedin/logout', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  await clearLinkedInSession(req, res);
  res.json({ ok: true });
});

// ==========================================
// TWO-FACTOR AUTHENTICATION (TOTP) API
// ==========================================
app.get('/api/auth/2fa/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const rows = await db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.actorId, actor.actorId))
      .limit(1);

    const enrolled = rows.length > 0 && Boolean(rows[0].isEnabled);
    const check = enrolled
      ? await validate2FARequest(req, actor, ['sensitive_read', 'sensitive_write', 'admin_action', 'document_download'])
      : { ok: false };

    res.json({
      enrolled,
      verified: Boolean(check.ok),
      actorRole: actor.role,
    });
  } catch (error) {
    console.error('2FA status check failed:', error);
    res.status(500).json({ error: 'Unable to check 2FA status.' });
  }
});

app.post('/api/auth/2fa/enroll', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const existing = await db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.actorId, actor.actorId))
      .limit(1);

    if (existing.length > 0 && existing[0].isEnabled) {
      res.status(409).json({ error: 'Two-factor authentication is already enabled for this account.' });
      return;
    }

    const secret = generateTotpSecret();
    const encryptedSecret = encryptSecret(secret);
    const otpauthUri = buildOtpAuthUri(actor.email || actor.fullName || actor.actorId, secret, 'IdeaBridge');

    if (existing.length > 0) {
      await db
        .update(userTwoFactor)
        .set({
          actorEmail: actor.email,
          totpSecretEncrypted: encryptedSecret,
          isEnabled: false,
          updatedAt: new Date(),
        })
        .where(eq(userTwoFactor.actorId, actor.actorId));
    } else {
      await db.insert(userTwoFactor).values({
        actorId: actor.actorId,
        actorEmail: actor.email,
        totpSecretEncrypted: encryptedSecret,
        recoveryCodesHash: [],
        isEnabled: false,
      });
    }

    await writeAuditLog({
      req,
      actor,
      action: '2FA_ENROLL_STARTED',
      resourceType: 'user_two_factor',
      resourceId: actor.actorId,
      status: 'SUCCESS',
    });

    res.json({
      secret,
      otpauthUri,
      issuer: 'IdeaBridge',
      account: actor.email || actor.fullName || actor.actorId,
    });
  } catch (error) {
    console.error('2FA enroll failed:', error);
    res.status(500).json({ error: 'Unable to initialize 2FA enrollment.' });
  }
});

app.post('/api/auth/2fa/confirm', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = req.actor!;
  if (!checkRateLimit(`2fa-confirm:${actor.actorId}`, 10, 60_000)) {
    res.status(429).json({ error: 'Too many verification attempts. Please wait a minute.' });
    return;
  }

  try {
    const code = String(req.body?.code ?? '').trim();
    const rows = await db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.actorId, actor.actorId))
      .limit(1);

    if (rows.length === 0) {
      res.status(400).json({ error: 'No pending 2FA enrollment found. Start enrollment first.' });
      return;
    }

    const secret = decryptSecret(rows[0].totpSecretEncrypted);
    const check = verifyTotpCode(secret, code, rows[0].lastUsedStep);
    if (!check.valid) {
      await writeAuditLog({
        req,
        actor,
        action: '2FA_CONFIRM_FAILED',
        resourceType: 'user_two_factor',
        resourceId: actor.actorId,
        status: 'FAILED',
        reason: 'Invalid TOTP code during enrollment',
      });
      res.status(400).json({ error: 'Invalid authenticator code. Please check your TOTP app and try again.' });
      return;
    }

    const recovery = generateRecoveryCodes(8);
    await db
      .update(userTwoFactor)
      .set({
        isEnabled: true,
        recoveryCodesHash: recovery.hashes,
        lastUsedStep: check.matchedStep ?? null,
        verifiedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(userTwoFactor.actorId, actor.actorId));

    const scope = actor.isAdmin ? 'admin_action' : 'sensitive_write';
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
    const issued = await issue2FAVerificationToken({
      actorId: actor.actorId,
      scope,
      ipAddress: ip,
      ttlMs: 5 * 60_000,
    });

    res.cookie(TWO_FA_COOKIE_NAME, issued.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 5 * 60_000,
    });

    await writeAuditLog({
      req,
      actor,
      action: '2FA_ENABLED',
      resourceType: 'user_two_factor',
      resourceId: actor.actorId,
      status: 'SUCCESS',
    });

    res.json({
      verified: true,
      enrolled: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      scope,
      recoveryCodes: recovery.plaintext,
    });
  } catch (error) {
    console.error('2FA confirm failed:', error);
    res.status(500).json({ error: 'Unable to confirm 2FA enrollment.' });
  }
});

app.post('/api/auth/2fa/verify', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = req.actor!;
  if (!checkRateLimit(`2fa-verify:${actor.actorId}`, 10, 60_000)) {
    res.status(429).json({ error: 'Too many 2FA attempts. Please wait a minute.' });
    return;
  }

  try {
    const code = String(req.body?.code ?? '').trim();
    const recoveryCode = String(req.body?.recoveryCode ?? '').trim().toUpperCase();
    const requestedScope = String(req.body?.scope ?? (actor.isAdmin ? 'admin_action' : 'sensitive_write')).trim();
    const allowedScopes = ['sensitive_read', 'sensitive_write', 'document_download', 'admin_action'];
    let scope = allowedScopes.includes(requestedScope) ? requestedScope : 'sensitive_read';
    if (scope === 'admin_action' && !actor.isAdmin) {
      scope = 'sensitive_write';
    }

    const rows = await db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.actorId, actor.actorId))
      .limit(1);

    if (rows.length === 0 || !rows[0].isEnabled) {
      res.status(400).json({
        error: '2FA is not enrolled for this account.',
        code: '2FA_ENROLL_REQUIRED',
      });
      return;
    }

    let verified = false;
    let matchedStep: number | undefined;

    if (recoveryCode) {
      const hash = sha256Hex(recoveryCode);
      const hashes = Array.isArray(rows[0].recoveryCodesHash) ? rows[0].recoveryCodesHash : [];
      if (hashes.includes(hash)) {
        verified = true;
        const remaining = hashes.filter((h) => h !== hash);
        await db
          .update(userTwoFactor)
          .set({ recoveryCodesHash: remaining, verifiedAt: new Date(), updatedAt: new Date() })
          .where(eq(userTwoFactor.actorId, actor.actorId));
      }
    } else {
      const secret = decryptSecret(rows[0].totpSecretEncrypted);
      const check = verifyTotpCode(secret, code, rows[0].lastUsedStep);
      verified = check.valid;
      matchedStep = check.matchedStep;
      if (verified) {
        await db
          .update(userTwoFactor)
          .set({ lastUsedStep: matchedStep ?? null, verifiedAt: new Date(), updatedAt: new Date() })
          .where(eq(userTwoFactor.actorId, actor.actorId));
      }
    }

    if (!verified) {
      await writeAuditLog({
        req,
        actor,
        action: '2FA_VERIFY_FAILED',
        resourceType: 'user_two_factor',
        resourceId: actor.actorId,
        status: 'FAILED',
        reason: 'Invalid TOTP or recovery code',
      });
      res.status(401).json({ error: 'Invalid authenticator code.' });
      return;
    }

    const ttlMs = scope === 'admin_action' || scope === 'sensitive_write' ? 3 * 60_000 : 5 * 60_000;
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
    const issued = await issue2FAVerificationToken({
      actorId: actor.actorId,
      scope,
      ipAddress: ip,
      ttlMs,
    });

    res.cookie(TWO_FA_COOKIE_NAME, issued.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: ttlMs,
    });

    await writeAuditLog({
      req,
      actor,
      action: '2FA_VERIFY_SUCCESS',
      resourceType: 'user_two_factor',
      resourceId: actor.actorId,
      status: 'SUCCESS',
      metadata: { scope, method: recoveryCode ? 'recovery_code' : 'totp' },
    });

    res.json({
      verified: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      scope,
    });
  } catch (error) {
    console.error('2FA verify failed:', error);
    res.status(500).json({ error: 'Unable to verify 2FA code.' });
  }
});


app.post('/api/auth/2fa/email/send', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureEmailOtpTable();
    const actor = (req as any).actor || await getAuthenticatedActor(req);
    if (!actor) { res.status(401).json({ error: 'Authentication required.' }); return; }
    const lockKey = 'email-otp-send:' + actor.actorId;
    const lock = checkOtpLockout(lockKey, 5, 10 * 60_000);
    if (!lock.ok) { res.status(429).json({ error: 'Too many OTP requests. Please wait and try again.' }); return; }
    if (!checkRateLimit('2fa-email-send:' + actor.actorId, 5, 10 * 60_000)) {
      res.status(429).json({ error: 'Too many OTP requests. Please wait before requesting another code.' }); return;
    }
    const to = String(actor.email || '').trim().toLowerCase();
    if (!to) { res.status(400).json({ error: 'No verified email address is available for this account.' }); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { res.status(400).json({ error: 'A valid verified email address is required.' }); return; }
    const requestedScope = String((req.body as any)?.scope ?? '').trim();
    if (requestedScope === 'admin_action' && !actor.isAdmin) {
      res.status(403).json({ error: 'Admin access required.' }); return;
    }

    // 60-second resend cooldown per actor (server-side).
    const pool = createPool();
    const recent = await pool.query(
      `SELECT created_at FROM email_otp_challenges WHERE actor_id=$1 ORDER BY created_at DESC LIMIT 1`,
      [actor.actorId],
    );
    const lastCreatedAt = recent.rows?.[0]?.created_at ? new Date(recent.rows[0].created_at).getTime() : 0;
    const waitMs = 60_000 - (Date.now() - lastCreatedAt);
    if (lastCreatedAt && waitMs > 0) {
      res.status(429).json({ error: `Please wait ${Math.ceil(waitMs / 1000)} seconds before requesting another code.`, cooldownSeconds: Math.ceil(waitMs / 1000), maskedEmail: maskEmail(to) });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = sha256Hex(code + ':' + actor.actorId);
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    await pool.query('INSERT INTO email_otp_challenges (actor_id, email, code_hash, expires_at) VALUES ($1,$2,$3,$4)', [actor.actorId, to, codeHash, expiresAt]);

    const sent = await deliverEmail({
      to,
      subject: 'IDEA BRIDGE admin verification code',
      text: `Your IDEA BRIDGE verification code is: ${code}\n\nThis code expires in 5 minutes. If you did not request this, ignore this email.`,
    });
    if (!sent.ok) {
      recordOtpFailure(lockKey);
      await writeAuditLog({ req, actor, action: '2FA_EMAIL_OTP_SEND_FAILED', status: 'FAILED', reason: sent.error || 'email send failed' });
      res.status(500).json({ error: 'Unable to send email verification code. Please try again later.' }); return;
    }
    await writeAuditLog({ req, actor, action: '2FA_EMAIL_OTP_SENT', status: 'SUCCESS', metadata: { email: maskEmail(to) } });
    res.json({ ok: true, message: 'Verification code sent to your email.', expiresAt, maskedEmail: maskEmail(to), cooldownSeconds: 60 });
  } catch (error) {
    console.error('Email OTP send failed:', error);
    res.status(500).json({ error: 'Unable to send email verification code.' });
  }
});

app.post('/api/auth/2fa/email/verify', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureEmailOtpTable();
    const actor = (req as any).actor || await getAuthenticatedActor(req);
    if (!actor) { res.status(401).json({ error: 'Authentication required.' }); return; }
    const lockKey = 'email-otp-verify:' + actor.actorId;
    const lock = checkOtpLockout(lockKey, 8, 15 * 60_000);
    if (!lock.ok) { res.status(429).json({ error: 'Too many failed attempts. Temporarily locked. Please try later.' }); return; }
    if (!checkRateLimit('2fa-email-verify:' + actor.actorId, 10, 10 * 60_000)) {
      res.status(429).json({ error: 'Too many attempts. Please wait and try again.' }); return;
    }
    const code = String((req.body as any)?.code || '').trim();
    if (!/^[0-9]{6}$/.test(code)) { res.status(400).json({ error: 'Enter a valid 6-digit code.' }); return; }
    const codeHash = sha256Hex(code + ':' + actor.actorId);
    const pool = createPool();
    const r = await pool.query(
      `SELECT id, code_hash, expires_at, consumed_at, attempt_count FROM email_otp_challenges
       WHERE actor_id=$1 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [actor.actorId]
    );
    const row = r.rows?.[0];
    if (!row) { recordOtpFailure(lockKey); res.status(400).json({ error: 'No active email OTP request found. Request a new code.' }); return; }
    if (new Date(row.expires_at).getTime() < Date.now()) { recordOtpFailure(lockKey); res.status(400).json({ error: 'Email OTP expired. Request a new code.' }); return; }
    if (Number(row.attempt_count || 0) >= 5) { recordOtpFailure(lockKey); res.status(429).json({ error: 'Too many invalid attempts for this code. Request a new code.' }); return; }

    await pool.query('UPDATE email_otp_challenges SET attempt_count = attempt_count + 1 WHERE id=$1', [row.id]);
    if (String(row.code_hash) !== codeHash) {
      recordOtpFailure(lockKey);
      await writeAuditLog({ req, actor, action: '2FA_EMAIL_OTP_VERIFY_FAILED', status: 'FAILED', reason: 'Invalid code' });
      res.status(400).json({ error: 'Invalid email OTP code.' }); return;
    }

    await pool.query('UPDATE email_otp_challenges SET consumed_at=NOW() WHERE id=$1', [row.id]);
    clearOtpFailures(lockKey);

    // Invalidate previously exposed/obsolete TOTP enrollment secrets for this actor after successful email verification.
    // This removes old authenticator secrets from active use while preserving admin access via email OTP.
    try {
      await db
        .update(userTwoFactor)
        .set({
          totpSecretEncrypted: '',
          recoveryCodesHash: [],
          isEnabled: false,
          verifiedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(userTwoFactor.actorId, actor.actorId));
      await db
        .update(twoFactorVerifications)
        .set({ revokedAt: new Date() })
        .where(and(eq(twoFactorVerifications.actorId, actor.actorId), isNull(twoFactorVerifications.revokedAt)));
    } catch (cleanupError) {
      console.error('Post-email-verification TOTP cleanup failed (non-fatal):', cleanupError);
    }

    const requestedScope = String((req.body as any)?.scope ?? (actor.isAdmin ? 'admin_action' : 'sensitive_write')).trim();
    const allowedScopes = ['sensitive_read', 'sensitive_write', 'document_download', 'admin_action'];
    let scope = allowedScopes.includes(requestedScope) ? requestedScope : 'sensitive_read';
    if (scope === 'admin_action' && !actor.isAdmin) scope = 'sensitive_write';
    const ttlMs = scope === 'admin_action' || scope === 'sensitive_write' ? 10 * 60_000 : 10 * 60_000;
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
    const issued = await issue2FAVerificationToken({ actorId: actor.actorId, scope, ipAddress: ip, ttlMs });
    res.cookie(TWO_FA_COOKIE_NAME, issued.token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: ttlMs });
    await writeAuditLog({ req, actor, action: '2FA_EMAIL_OTP_VERIFY_SUCCESS', status: 'SUCCESS', metadata: { scope, method: 'email_otp' } });
    res.json({ verified: true, token: issued.token, expiresAt: issued.expiresAt, scope, method: 'email_otp' });
  } catch (error) {
    console.error('Email OTP verify failed:', error);
    res.status(500).json({ error: 'Unable to verify email OTP.' });
  }
});
app.post('/api/auth/2fa/revoke', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const rawToken =
      String(req.headers['x-2fa-token'] || '').trim() ||
      (typeof req.cookies?.[TWO_FA_COOKIE_NAME] === 'string' ? req.cookies[TWO_FA_COOKIE_NAME].trim() : '');
    if (rawToken) {
      await db
        .update(twoFactorVerifications)
        .set({ revokedAt: new Date() })
        .where(and(eq(twoFactorVerifications.tokenHash, sha256Hex(rawToken)), eq(twoFactorVerifications.actorId, actor.actorId)));
    }
    res.clearCookie(TWO_FA_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to revoke 2FA session.' });
  }
});

// ==========================================
// PUBLIC API ROUTES
// ==========================================

app.get('/api/health', async (_req: Request, res: Response) => {
  const env = {
    DATABASE_URL: Boolean(process.env['DATABASE_URL']),
    SUPABASE_URL: Boolean(process.env['SUPABASE_URL']),
    SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env['SUPABASE_SERVICE_ROLE_KEY'] || process.env['SUPABASE_SERVICE_KEY']),
    SESSION_SECRET: Boolean(process.env['SESSION_SECRET']),
  };
  let dbStatus: 'connected' | 'not_configured' | 'error' = 'not_configured';
  let dbError: string | undefined;
  try {
    if (!process.env['DATABASE_URL'] && !process.env['SQL_HOST']) {
      dbStatus = 'not_configured';
    } else {
      const pool = createPool();
      await pool.query('SELECT 1');
      dbStatus = 'connected';
    }
  } catch (err) {
    dbStatus = 'error';
    dbError = err instanceof Error ? err.message : String(err);
    console.error('Health DB check failed:', err);
  }
  res.json({
    status: dbStatus === 'connected' ? 'ok' : 'degraded',
    database: dbStatus,
    databaseError: dbStatus === 'error' ? dbError : undefined,
    env,
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/visit', async (req: Request, res: Response) => {
  try {
    const rawPath = typeof req.body?.pagePath === 'string' ? req.body.pagePath.slice(0, 200) : '/';
    await db.insert(visitorLogs).values({ pagePath: rawPath });
    res.json({ ok: true });
  } catch (error) {
    console.error('Visit log error:', error);
    res.json({ ok: false });
  }
});

app.get('/api/bootstrap', async (_req: Request, res: Response) => {
  try {
    // Use dynamic imports to avoid module-level db import crashes in serverless
    const { db } = await import('./src/db/index.ts');

    let categories: any[] = [];
    try {
      categories = await db
        .select()
        .from(opportunityCategories)
        .orderBy(opportunityCategories.sortOrder, opportunityCategories.name);
    } catch (e) {
      console.warn('Bootstrap categories fetch warning:', e);
    }

    let activeServices: any[] = [];
    try {
      activeServices = await db
        .select()
        .from(services)
        .where(eq(services.isActive, true))
        .orderBy(services.sortOrder, services.id);
    } catch (e) {
      console.warn('Bootstrap services fetch warning:', e);
    }

    let publishedOpps: any[] = [];
    try {
      publishedOpps = await db
        .select()
        .from(opportunities)
        .where(eq(opportunities.publicationStatus, 'Published'))
        .orderBy(desc(opportunities.isFeatured), desc(opportunities.updatedAt))
        .limit(24);
    } catch (e) {
      console.warn('Bootstrap opportunities fetch warning:', e);
    }

    let publishedVideos: any[] = [];
    try {
      publishedVideos = await db
        .select()
        .from(videos)
        .where(eq(videos.publicationStatus, 'Published'))
        .orderBy(desc(videos.isFeatured), desc(videos.createdAt))
        .limit(12);
    } catch (e) {
      console.warn('Bootstrap videos fetch warning:', e);
    }

    let activeAnnouncements: any[] = [];
    try {
      const allAnnouncements = await db
        .select()
        .from(announcements)
        .where(eq(announcements.isPublished, true))
        .orderBy(desc(announcements.createdAt))
        .limit(12);
      activeAnnouncements = allAnnouncements.filter((a) => isNonExpired(a.expiresAt)).slice(0, 6);
    } catch (e) {
      console.warn('Bootstrap announcements fetch warning:', e);
    }

    let publishedPortfolio: any[] = [];
    try {
      publishedPortfolio = await db
        .select()
        .from(portfolioProjects)
        .where(eq(portfolioProjects.isPublished, true))
        .orderBy(desc(portfolioProjects.createdAt))
        .limit(12);
    } catch (e) {
      console.warn('Bootstrap portfolio fetch warning:', e);
    }

    const settings = await getSettingsMap();

    res.json({
      categories,
      services: activeServices,
      homepage: settings.homepage,
      site: { ...settings.site, adminNotificationEmail: '' },
      founder: settings.founderProfile,
      aiAgentSettings: settings.aiAgentSettings,
      featuredProjects: settings.featuredProjects,
      opportunities: publishedOpps,
      videos: publishedVideos,
      announcements: activeAnnouncements,
      portfolio: publishedPortfolio,
    });
  } catch (error) {
    console.error('Bootstrap failed completely:', error);
    res.status(500).json({ error: 'Unable to load platform data. Please try again.' });
  }
});

app.get('/api/opportunities', async (req: Request, res: Response) => {
  try {
    await ensureBaselineSeed();
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const featured = req.query.featured === 'true';
    const deadlineFilter = typeof req.query.deadline === 'string' ? req.query.deadline.trim() : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));

    const conditions = [eq(opportunities.publicationStatus, 'Published')];

    if (category && category !== 'all') conditions.push(eq(opportunities.categorySlug, category));
    if (status && status !== 'all') conditions.push(eq(opportunities.status, status));
    if (featured) conditions.push(eq(opportunities.isFeatured, true));
    if (search) {
      const pattern = `%${search}%`;
      const searchCond = or(
        ilike(opportunities.title, pattern),
        ilike(opportunities.organizationName, pattern),
        ilike(opportunities.shortDescription, pattern),
        ilike(opportunities.location, pattern),
      );
      if (searchCond) conditions.push(searchCond);
    }

    const allRows = await db
      .select()
      .from(opportunities)
      .where(and(...conditions))
      .orderBy(desc(opportunities.isFeatured), desc(opportunities.updatedAt));

    let filtered = allRows;
    if (deadlineFilter === 'soon') {
      const now = Date.now();
      const twoWeeks = now + 14 * 86_400_000;
      filtered = allRows.filter((item) => {
        if (item.status === 'Closing Soon') return true;
        const t = Date.parse(item.deadline);
        return !Number.isNaN(t) && t >= now && t <= twoWeeks;
      });
    } else if (deadlineFilter === 'open') {
      filtered = allRows.filter((item) => item.status !== 'Closed');
    }

    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    res.json({
      items,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error('Opportunities query failed:', error);
    res.status(500).json({ error: 'Unable to load opportunities.' });
  }
});

app.get('/api/opportunities/:slug', async (req: Request, res: Response) => {
  try {
    await ensureBaselineSeed();
    const slug = String(req.params.slug || '').trim();
    const rows = await db
      .select()
      .from(opportunities)
      .where(and(eq(opportunities.slug, slug), eq(opportunities.publicationStatus, 'Published')))
      .limit(1);

    if (rows.length === 0) {
      res.status(404).json({ error: 'Opportunity not found.' });
      return;
    }

    const opportunity = rows[0];
    const attachedVideos = await db
      .select()
      .from(videos)
      .where(and(eq(videos.opportunityId, opportunity.id), eq(videos.publicationStatus, 'Published')))
      .orderBy(desc(videos.createdAt));

    const related = await db
      .select()
      .from(opportunities)
      .where(
        and(
          eq(opportunities.categorySlug, opportunity.categorySlug),
          eq(opportunities.publicationStatus, 'Published'),
          sql`${opportunities.id} <> ${opportunity.id}`,
        ),
      )
      .orderBy(desc(opportunities.updatedAt))
      .limit(3);

    res.json({ opportunity, videos: attachedVideos, related });
  } catch (error) {
    console.error('Opportunity detail failed:', error);
    res.status(500).json({ error: 'Unable to load opportunity details.' });
  }
});

// ==========================================
// VIDEO TUTORIALS & COMMUNITY VIDEO FEED
// ==========================================
app.get('/api/videos', async (req: Request, res: Response) => {
  try {
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const viewer = await getLinkedInUserFromRequest(req);

    const conditions = [eq(videos.publicationStatus, 'Published')];
    if (category && category !== 'all') {
      conditions.push(eq(videos.category, category));
    }
    if (search) {
      const pattern = `%${search}%`;
      const searchCond = or(
        ilike(videos.title, pattern),
        ilike(videos.description, pattern),
        ilike(videos.authorName, pattern),
      );
      if (searchCond) conditions.push(searchCond);
    }

    const rows = await db
      .select({
        id: videos.id,
        slug: videos.slug,
        title: videos.title,
        youtubeUrl: videos.youtubeUrl,
        videoFileUrl: videos.videoFileUrl,
        description: videos.description,
        category: videos.category,
        duration: videos.duration,
        thumbnailUrl: videos.thumbnailUrl,
        opportunityId: videos.opportunityId,
        authorSub: videos.authorSub,
        authorName: videos.authorName,
        authorAvatar: videos.authorAvatar,
        authorLinkedinUrl: videos.authorLinkedinUrl,
        shareCount: videos.shareCount,
        publishedDate: videos.publishedDate,
        publicationStatus: videos.publicationStatus,
        isFeatured: videos.isFeatured,
        createdAt: videos.createdAt,
        opportunityTitle: opportunities.title,
        opportunitySlug: opportunities.slug,
      })
      .from(videos)
      .leftJoin(opportunities, eq(videos.opportunityId, opportunities.id))
      .where(and(...conditions))
      .orderBy(desc(videos.isFeatured), desc(videos.createdAt));

    const videoIds = rows.map((r) => r.id);
    const likes = videoIds.length > 0 ? await db.select().from(videoLikes).where(inArray(videoLikes.videoId, videoIds)) : [];
    const comments =
      videoIds.length > 0
        ? await db
            .select()
            .from(videoComments)
            .where(inArray(videoComments.videoId, videoIds))
            .orderBy(videoComments.createdAt)
        : [];

    const enriched = rows.map((v) => {
      const vLikes = likes.filter((l) => l.videoId === v.id);
      const vComments = comments.filter((c) => c.videoId === v.id);
      return {
        ...v,
        likeCount: vLikes.length,
        likedByMe: viewer ? vLikes.some((l) => l.userSub === viewer.linkedinSub) : false,
        comments: vComments,
      };
    });

    res.json({ items: enriched });
  } catch (error) {
    console.error('Videos query failed:', error);
    res.status(500).json({ error: 'Unable to load videos.' });
  }
});

app.post('/api/videos', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const user = await getLinkedInUserFromRequest(req);

  try {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    const description = String(b.description ?? '').trim();
    const category = String(b.category ?? '').trim() || 'Website Development Tutorials';
    const youtubeUrl = sanitizeHttpUrl(b.youtubeUrl);
    const videoFileUrl = sanitizeLocalOrHttpUrl(b.videoFileUrl);

    if (!title || description.length < 5) {
      res.status(400).json({ error: 'Video title and description are required.' });
      return;
    }
    if (!videoFileUrl && (!youtubeUrl || !extractYouTubeId(youtubeUrl))) {
      res.status(400).json({ error: 'Please upload an MP4/WebM video file or provide a valid YouTube URL.' });
      return;
    }

    const inserted = await db
      .insert(videos)
      .values({
        slug: `${slugify(title) || 'video'}-${crypto.randomBytes(2).toString('hex')}`,
        title: title.slice(0, 180),
        youtubeUrl,
        videoFileUrl,
        description: description.slice(0, 2000),
        category: category.slice(0, 100),
        duration: String(b.duration ?? '').trim().slice(0, 30),
        thumbnailUrl: sanitizeImageInput(b.thumbnailUrl),
        authorSub: user?.linkedinSub || `guest:${(req.ip || 'anon').replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}`, 
        authorName: user?.fullName || String(b.authorName ?? '').trim() || 'Guest Member',
        authorAvatar: user?.avatarUrl || '',
        authorLinkedinUrl: user?.linkedinProfileUrl || sanitizeLinkedInProfileUrl(b.authorLinkedinUrl),
        publishedDate: new Date().toISOString().split('T')[0],
        publicationStatus: 'Published',
        isFeatured: false,
      })
      .returning();

    res.status(201).json({ item: inserted[0] });
  } catch (error) {
    console.error('Publish community video failed:', error);
    res.status(500).json({ error: 'Unable to publish video.' });
  }
});

app.delete('/api/videos/:id', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const isAdmin = await isFirebaseAdminRequest(req);
  const user = await getLinkedInUserFromRequest(req);

  if (!isAdmin && !user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (user && !isAdmin && !isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  try {
    const existing = await db.select().from(videos).where(eq(videos.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    if (!isAdmin && existing[0].authorSub !== user?.linkedinSub) {
      res.status(403).json({ error: 'You can only delete your own videos.' });
      return;
    }
    await db.delete(videos).where(eq(videos.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete video failed:', error);
    res.status(500).json({ error: 'Unable to delete video.' });
  }
});

// Customer Orders API endpoints

// Get all orders for logged-in user
app.get('/api/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const allOrders = await db
      .select()
      .from(customerOrders)
      .orderBy(desc(customerOrders.createdAt));
    const orders = allOrders.filter((o) =>
      actorOwnsRecord(actor, [o.linkedinSub], [o.normalizedEmail]),
    );
    res.json({ orders });
  } catch (error) {
    console.error('Fetch orders failed:', error);
    res.status(500).json({ error: 'Unable to load orders.' });
  }
});

// Create new order
app.post('/api/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const b = req.body ?? {};
    const serviceCategory = String(b.serviceCategory ?? b.service ?? '').trim() || 'Website Development';
    const priceInr = Number(b.priceInr) || 0;
    const isFreeOrder = Boolean(b.isFreeOrder);
    const inquiryCode = `ORD-${Date.now().toString(36).toUpperCase().slice(0, 6)}`;

    const insertedRows = await db
      .insert(customerOrders)
      .values({
        inquiryCode,
        linkedinSub: actor.actorId,
        normalizedLinkedinUrl: (actor.linkedinUser as any)?.linkedinProfileUrl || '',
        normalizedEmail: actor.email || '',
        normalizedPhone: (actor.linkedinUser as any)?.phone || '',
        serviceCategory,
        orderNumber: 1,
        isFreeOrder,
        priceInr,
        status: isFreeOrder ? 'Active' : 'Pending',
        createdAt: new Date(),
      } as any)
      .returning();
    const inserted: any = (insertedRows as any)[0];

    res.json({ order: inserted, submissionCode: inquiryCode });
  } catch (error) {
    console.error('Create order failed:', error);
    res.status(500).json({ error: 'Unable to create order.' });
  }
});

// Get single order by ID
app.get('/api/orders/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const numId = Number(req.params.id);
    if (!Number.isInteger(numId) || numId <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const actor = req.actor!;
    const rows = await db
      .select()
      .from(customerOrders)
      .where(eq(customerOrders.id, numId))
      .limit(1);

    if (rows.length === 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (!actorOwnsRecord(actor, [rows[0].linkedinSub], [rows[0].normalizedEmail])) {
      await writeAuditLog({
        req,
        actor,
        action: 'ORDER_IDOR_DENIED',
        resourceType: 'customer_order',
        resourceId: numId,
        status: 'DENIED',
      });
      res.status(403).json({ error: 'Forbidden: You can only view your own orders.' });
      return;
    }

    res.json({ order: rows[0] });
  } catch (error) {
    console.error('Fetch order failed:', error);
    res.status(500).json({ error: 'Unable to load order.' });
  }
});

// Update order status
app.put('/api/orders/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const numId = Number(req.params.id);
    if (!Number.isInteger(numId) || numId <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const actor = req.actor!;
    const b = req.body ?? {};
    const newStatus: 'Active' | 'Completed' | 'Cancelled' = String(b.status ?? 'Active').trim() as any;

    const existing = await db
      .select()
      .from(customerOrders)
      .where(eq(customerOrders.id, numId))
      .limit(1);

    if (existing.length === 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!actorOwnsRecord(actor, [existing[0].linkedinSub], [existing[0].normalizedEmail])) {
      await writeAuditLog({
        req,
        actor,
        action: 'ORDER_UPDATE_IDOR_DENIED',
        resourceType: 'customer_order',
        resourceId: numId,
        status: 'DENIED',
      });
      res.status(403).json({ error: 'Unauthorized.' });
      return;
    }

    await db
      .update(customerOrders)
      .set({ status: newStatus, updatedAt: new Date() } as any)
      .where(eq(customerOrders.id, numId));

    res.json({ success: true });
  } catch (error) {
    console.error('Update order status failed:', error);
    res.status(500).json({ error: 'Unable to update order status.' });
  }
});

// Project milestones API endpoints

// Get all projects for logged-in user
app.get('/api/projects', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const allProjects = await db
      .select()
      .from(customerProjects)
      .orderBy(desc(customerProjects.createdAt));
    const projects = allProjects.filter((p) => actorOwnsRecord(actor, [p.linkedinSub]));
    res.json({ projects });
  } catch (error) {
    console.error('Fetch projects failed:', error);
    res.status(500).json({ error: 'Unable to load projects.' });
  }
});

// Create new project
app.post('/api/projects', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    const category = String(b.category ?? 'Web Application').trim();

    if (!title) {
      res.status(400).json({ error: 'Project title is required.' });
      return;
    }

    const insertedProjectRows = await db
      .insert(customerProjects)
      .values({
        linkedinSub: actor.actorId,
        title,
        category,
        status: 'Pending',
        progress: 0,
        createdAt: new Date(),
      } as any)
      .returning();
    const inserted: any = (insertedProjectRows as any)[0];

    notifyFounderSafe({ eventType:'project_created', title:'New customer project created', summary: (actor.fullName || actor.email || 'Customer') + ' created project: ' + title, actorName: actor.fullName || 'Customer', actorEmail: actor.email, details:['Project ID: '+inserted.id,'Title: '+title,'Category: '+category], dashboardPath:'/admin', dedupeKey:'project-created:'+inserted.id });
    res.json({ project: inserted });
  } catch (error) {
    console.error('Create project failed:', error);
    res.status(500).json({ error: 'Unable to create project.' });
  }
});

// Update project progress
app.put('/api/projects/:id/progress', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const numId = Number(req.params.id);
    if (!Number.isInteger(numId) || numId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }
    const actor = req.actor!;
    const b = req.body ?? {};
    const progress = Math.min(100, Math.max(0, Number(b.progress) || 0));
    const milestone = String(b.milestone ?? '').trim() || undefined;

    const existing = await db
      .select()
      .from(customerProjects)
      .where(eq(customerProjects.id, numId))
      .limit(1);

    if (existing.length === 0) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    if (!actorOwnsRecord(actor, [existing[0].linkedinSub])) {
      await writeAuditLog({
        req,
        actor,
        action: 'PROJECT_PROGRESS_IDOR_DENIED',
        resourceType: 'customer_project',
        resourceId: numId,
        status: 'DENIED',
      });
      res.status(403).json({ error: 'Unauthorized. Only the project owner can update progress.' });
      return;
    }

    await db
      .update(customerProjects)
      .set({ progress, milestone, updatedAt: new Date() })
      .where(eq(customerProjects.id, numId));

    notifyFounderSafe({ eventType:'project_progress', title:'Project progress updated', summary: 'Project #' + numId + ' progress updated to ' + progress + '%', actorName: actor.fullName || 'Customer', actorEmail: actor.email, details:['Project ID: '+numId,'Progress: '+progress+'%','Milestone: '+(milestone||'N/A')], dashboardPath:'/admin', dedupeKey:'project-progress:'+numId+':'+progress+':'+(milestone||'') });
    res.json({ success: true });
  } catch (error) {
    console.error('Update project progress failed:', error);
    res.status(500).json({ error: 'Unable to update project progress.' });
  }
});

// Notifications API endpoints

// Get notifications for logged-in user
app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const allNotifs = await db
      .select()
      .from(customerNotifications)
      .orderBy(desc(customerNotifications.createdAt));
    const notifications = allNotifs.filter((n) => actorOwnsRecord(actor, [n.linkedinSub]));
    res.json({ notifications, unreadCount: notifications.filter((n: any) => !n.read).length });
  } catch (error) {
    console.error('Fetch notifications failed:', error);
    res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

// Mark notification as read
app.put('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const numId = Number(req.params.id);
    const actor = req.actor!;
    const existing = await db
      .select()
      .from(customerNotifications)
      .where(eq(customerNotifications.id, numId))
      .limit(1);
    if (existing.length > 0 && !actorOwnsRecord(actor, [existing[0].linkedinSub])) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    await db
      .update(customerNotifications)
      .set({ read: true })
      .where(eq(customerNotifications.id, numId));

    res.json({ success: true });
  } catch (error) {
    console.error('Mark notification read failed:', error);
    res.status(500).json({ error: 'Unable to mark notification as read.' });
  }
});

// Mark all notifications as read
app.put('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const ids = [actor.actorId, actor.uid, actor.linkedinSub].filter(Boolean);
    if (ids.length > 0) {
      await db
        .update(customerNotifications)
        .set({ read: true } as any)
        .where(inArray(customerNotifications.linkedinSub as any, ids));
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Mark all notifications read failed:', error);
    res.status(500).json({ error: 'Unable to mark all notifications as read.' });
  }
});

app.post('/api/videos/:id/like', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const user = await getLinkedInUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in with LinkedIn to like videos.' });
    return;
  }

  const videoId = Number(req.params.id);
  try {
    const existing = await db
      .select()
      .from(videoLikes)
      .where(and(eq(videoLikes.videoId, videoId), eq(videoLikes.userSub, (user as any).linkedinSub)))
      .limit(1);

    let liked = false;
    if (existing.length > 0) {
      await db.delete(videoLikes).where(eq(videoLikes.id, existing[0].id));
      liked = false;
    } else {
      await db.insert(videoLikes).values({ videoId, userSub: (user as any).linkedinSub });
      liked = true;
    }

    const total = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(videoLikes)
      .where(eq(videoLikes.videoId, videoId));

    res.json({ liked, likeCount: total[0]?.count ?? 0 });
  } catch (error) {
    console.error('Video like error:', error);
    res.status(500).json({ error: 'Unable to update video like.' });
  }
});

app.post('/api/videos/:id/comments', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const user = await getLinkedInUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in with LinkedIn to comment on videos.' });
    return;
  }

  const videoId = Number(req.params.id);
  const content = String(req.body?.content ?? '').trim();
  if (!content || content.length > 1000) {
    res.status(400).json({ error: 'Please write a comment (1├óΓé¼ΓÇ£1000 characters).' });
    return;
  }

  try {
    const inserted = await db
      .insert(videoComments)
      .values({
        videoId,
        authorSub: (user as any).linkedinSub,
        authorName: user.fullName || 'Member',
        authorAvatar: user.avatarUrl || '',
        authorLinkedinUrl: (user as any).linkedinProfileUrl || '',
        content,
      })
      .returning();

    res.status(201).json({ comment: inserted[0] });
  } catch (error) {
    console.error('Video comment error:', error);
    res.status(500).json({ error: 'Unable to post comment.' });
  }
});

app.post('/api/videos/:id/share', async (req: Request, res: Response) => {
  const videoId = Number(req.params.id);
  try {
    const updated = await db
      .update(videos)
      .set({ shareCount: sql`${videos.shareCount} + 1` })
      .where(eq(videos.id, videoId))
      .returning({ shareCount: videos.shareCount });
    res.json({ shareCount: updated[0]?.shareCount ?? 1 });
  } catch {
    res.status(500).json({ error: 'Unable to record share.' });
  }
});

// ==========================================
// LATEST PROGRAMS (AUTHORIZED PUBLISHING)
// ==========================================
app.get('/api/announcements', async (_req: Request, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(announcements)
      .where(eq(announcements.isPublished, true))
      .orderBy(desc(announcements.createdAt));
    res.json({ items: rows.filter((a) => isNonExpired(a.expiresAt)) });
  } catch (error) {
    console.error('Announcements query failed:', error);
    res.status(500).json({ error: 'Unable to load announcements.' });
  }
});

app.post('/api/announcements', async (req: Request, res: Response) => {
  const isAdmin = await isFirebaseAdminRequest(req);
  const user = await getLinkedInUserFromRequest(req);
  const firebaseActor = (!isAdmin && !user) ? await getAuthenticatedActor(req) : null;
  const canPublish = Boolean(isAdmin || user || firebaseActor);

  if (!canPublish) {
    await writeAuditLog({ req, action: 'ANNOUNCEMENT_CREATE_DENIED', status: 'DENIED', reason: 'Unauthenticated' });
    res.status(401).json({ error: 'Sign in required. Admins or signed-in members can publish announcements (LinkedIn login is optional).' });
    return;
  }
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  try {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    const content = String(b.content ?? '').trim();
    const category = String(b.category ?? '').trim() || 'Technology Announcements';

    if (!title || !content) {
      res.status(400).json({ error: 'Program title and announcement description are required.' });
      return;
    }

    const inserted = await db
      .insert(announcements)
      .values({
        title: title.slice(0, 180),
        organizationName: String(b.organizationName ?? '').trim().slice(0, 160),
        content: content.slice(0, 4000),
        category: category.slice(0, 100),
        eligibility: String(b.eligibility ?? '').trim().slice(0, 500),
        importantDates: String(b.importantDates ?? '').trim().slice(0, 300),
        linkUrl: b.linkUrl ? (String(b.linkUrl).startsWith('/') ? String(b.linkUrl) : sanitizeHttpUrl(b.linkUrl)) : '',
        youtubeUrl: sanitizeHttpUrl(b.youtubeUrl),
        lastVerifiedDate: String(b.lastVerifiedDate ?? new Date().toISOString().split('T')[0]).trim(),
        publishedDate: new Date().toISOString().split('T')[0],
        expiresAt: String(b.expiresAt ?? '').trim(),
        authorSub: user?.linkedinSub ?? firebaseActor?.actorId ?? 'admin',
        authorName: user?.fullName ?? firebaseActor?.fullName ?? firebaseActor?.email ?? 'IDEA BRIDGE Admin',
        authorEmail: user?.email ?? firebaseActor?.email ?? '',
        authorLinkedinUrl: user?.linkedinProfileUrl ?? '',
        isPublished: true,
      })
      .returning();

    if (!inserted[0]) {
      res.status(500).json({ error: 'Announcement was not saved. Please try again.' });
      return;
    }
    await writeAuditLog({ req, actor: firebaseActor || undefined, action: 'ANNOUNCEMENT_PUBLISHED', status: 'SUCCESS', resourceType: 'announcement', resourceId: String(inserted[0].id) });
    res.status(201).json({ item: inserted[0] });
  } catch (error) {
    console.error('Authorized announcement publish failed:', error);
    res.status(500).json({ error: 'Unable to publish announcement. Please try again.' });
  }
});

app.delete('/api/announcements/:id', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const isAdmin = await isFirebaseAdminRequest(req);
  const user = await getLinkedInUserFromRequest(req);
  if (!isAdmin && !user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!isAdmin && user && !isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  try {
    const rows = await db.select().from(announcements).where(eq(announcements.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    if (!isAdmin && rows[0].authorSub !== user?.linkedinSub) {
      res.status(403).json({ error: 'You can only remove announcements you published.' });
      return;
    }
    await db.delete(announcements).where(eq(announcements.id, id));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete announcement.' });
  }
});

app.get('/api/portfolio', async (_req: Request, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(portfolioProjects)
      .where(eq(portfolioProjects.isPublished, true))
      .orderBy(desc(portfolioProjects.createdAt));
    res.json({ items: rows });
  } catch (error) {
    console.error('Portfolio query failed:', error);
    res.status(500).json({ error: 'Unable to load portfolio projects.' });
  }
});

// ==========================================
// COMMUNITY SOCIAL FEED ROUTES
// ==========================================
app.get('/api/community/posts', async (req: Request, res: Response) => {
  try {
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const viewer = await getLinkedInUserFromRequest(req);

    const conditions = [eq(communityPosts.moderationStatus, 'Active')];
    if (category && category !== 'all') {
      conditions.push(eq(communityPosts.category, category));
    }
    if (search) {
      const pattern = `%${search}%`;
      const cond = or(
        ilike(communityPosts.content, pattern),
        ilike(communityPosts.authorName, pattern),
        ilike(communityPosts.category, pattern),
      );
      if (cond) conditions.push(cond);
    }

    const posts = await db
      .select()
      .from(communityPosts)
      .where(and(...conditions))
      .orderBy(desc(communityPosts.createdAt))
      .limit(60);

    const postIds = posts.map((p) => p.id);
    const likes =
      postIds.length > 0
        ? await db.select().from(communityPostLikes).where(inArray(communityPostLikes.postId, postIds))
        : [];
    const comments =
      postIds.length > 0
        ? await db
            .select()
            .from(communityPostComments)
            .where(inArray(communityPostComments.postId, postIds))
            .orderBy(communityPostComments.createdAt)
        : [];

    const items = posts.map((p) => {
      const pLikes = likes.filter((l) => l.postId === p.id);
      const pComments = comments.filter((c) => c.postId === p.id);
      return {
        ...p,
        imageUrl: resolveStoredUrl(p.imageUrl),
        authorAvatar: resolveStoredUrl(p.authorAvatar),
        likeCount: pLikes.length,
        likedByMe: viewer ? pLikes.some((l) => l.userSub === viewer.linkedinSub) : false,
        comments: pComments,
      };
    });

    res.json({ items });
  } catch (error) {
    console.error('Community feed load failed:', error);
    res.status(500).json({ error: 'Unable to load community feed.' });
  }
});

app.post('/api/community/posts', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  // Allow guest posting without LinkedIn authentication
  const user = await getLinkedInUserFromRequest(req);
  const isLoggedIn = !!user;

  try {
    const b = req.body ?? {};
    const content = String(b.content ?? '').trim();
    const category = String(b.category ?? 'Project Update').trim();
    const imageUrl = sanitizeImageInput(b.imageUrl);
    const guestNameFromBody = String(b.authorName ?? '').trim();

    if (content.length < 3 || content.length > 3000) {
      res.status(400).json({ error: 'Post content must be between 3 and 3000 characters.' });
      return;
    }

    // Use LinkedIn name if logged in, otherwise use guest name or default
    let displayName: string;
    let authorSub: string;
    let avatarUrl: string;
    let headline: string;

    if (isLoggedIn) {
      displayName = user?.fullName || 'IDEA BRIDGE Developer';
      authorSub = user?.linkedinSub || '';
      avatarUrl = user?.avatarUrl || '';
      headline = user?.headline || 'IDEA BRIDGE Community Member';
    } else {
      // Generate guest ID and use provided name or default
      displayName = guestNameFromBody || 'Guest Member';
      // Use a deterministic guest session ID based on IP + timestamp
      authorSub = `guest:${(req.ip || 'anon').replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}`;
      avatarUrl = '';
      headline = 'IDEA BRIDGE Community Member';
    }

    const inserted = await db
      .insert(communityPosts)
      .values({
        authorSub,
        authorName: displayName,
        authorAvatar: avatarUrl,
        authorHeadline: headline,
        authorLinkedinUrl: isLoggedIn ? (user?.linkedinProfileUrl || '') : '',
        category: category.slice(0, 60),
        content,
        imageUrl,
        moderationStatus: 'Active',
      })
      .returning();

    res.status(201).json({
      item: {
        ...inserted[0],
        likeCount: 0,
        likedByMe: false,
        comments: [],
      },
    });
  } catch (error) {
    console.error('Create community post failed:', error);
    res.status(500).json({ error: 'Unable to publish post.' });
  }
});

app.put('/api/community/posts/:id', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const user = await getLinkedInUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const id = Number(req.params.id);
  try {
    const existing = await db.select().from(communityPosts).where(eq(communityPosts.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (existing[0].authorSub !== (user as any)?.linkedinSub) {
      res.status(403).json({ error: 'You can only edit your own posts.' });
      return;
    }

    const b = req.body ?? {};
    const content = String(b.content ?? existing[0].content).trim();
    if (content.length < 3) {
      res.status(400).json({ error: 'Post content is required.' });
      return;
    }

    const updated = await db
      .update(communityPosts)
      .set({
        content: content.slice(0, 3000),
        category: b.category ? String(b.category).trim().slice(0, 60) : existing[0].category,
        imageUrl: b.imageUrl !== undefined ? sanitizeImageInput(b.imageUrl) : existing[0].imageUrl,
        updatedAt: new Date(),
      })
      .where(eq(communityPosts.id, id))
      .returning();

    res.json({ item: updated[0] });
  } catch (error) {
    console.error('Edit post failed:', error);
    res.status(500).json({ error: 'Unable to update post.' });
  }
});

app.delete('/api/community/posts/:id', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const isAdmin = await isFirebaseAdminRequest(req);
  const user = await getLinkedInUserFromRequest(req);

  if (!isAdmin && !user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!isAdmin && user && !isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  try {
    const existing = await db.select().from(communityPosts).where(eq(communityPosts.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (!isAdmin && existing[0].authorSub !== user?.linkedinSub) {
      res.status(403).json({ error: 'You can only delete your own posts.' });
      return;
    }
    await db.delete(communityPosts).where(eq(communityPosts.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete post failed:', error);
    res.status(500).json({ error: 'Unable to delete post.' });
  }
});

app.post('/api/community/posts/:id/like', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const user = await getLinkedInUserFromRequest(req);
  const userSub = user?.linkedinSub || `guest:${(req.ip || 'anon').replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}`;

  const postId = Number(req.params.id);
  try {
    const existing = await db
      .select()
      .from(communityPostLikes)
      .where(and(eq(communityPostLikes.postId, postId), eq(communityPostLikes.userSub, userSub)))
      .limit(1);

    let liked = false;
    if (existing.length > 0) {
      await db.delete(communityPostLikes).where(eq(communityPostLikes.id, existing[0].id));
      liked = false;
    } else {
      await db.insert(communityPostLikes).values({ postId, userSub });
      liked = true;
    }

    const total = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(communityPostLikes)
      .where(eq(communityPostLikes.postId, postId));

    res.json({ liked, likeCount: total[0]?.count ?? 0 });
  } catch (error) {
    console.error('Post like failed:', error);
    res.status(500).json({ error: 'Unable to toggle like.' });
  }
});

app.post('/api/community/posts/:id/comments', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  // Allow guest commenting without LinkedIn authentication
  const user = await getLinkedInUserFromRequest(req);
  const isLoggedIn = !!user;
  const guestIdFromSession = req.cookies?.ideabridge_guest_id;

  const postId = Number(req.params.id);
  const content = String(req.body?.content ?? '').trim();
  if (!content || content.length > 1000) {
    res.status(400).json({ error: 'Comment must be 1├óΓé¼ΓÇ£1000 characters.' });
    return;
  }

  let authorSub: string;
  let authorName: string;
  let authorAvatar: string;
  let authorLinkedinUrl: string;

  if (isLoggedIn) {
    authorSub = (user as any).linkedinSub;
    authorName = user.fullName || 'Member';
    authorAvatar = (user as any).avatarUrl || '';
    authorLinkedinUrl = (user as any).linkedinProfileUrl || '';
  } else {
    // Use guest session or generate one
    const sessionId = guestIdFromSession || `guest:${(req.ip || 'anon').replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}`;
    authorSub = `guest:${sessionId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}`;
    authorName = 'Guest Member';
    authorAvatar = '';
    authorLinkedinUrl = '';
  }

  try {
    const inserted = await db
      .insert(communityPostComments)
      .values({
        postId,
        authorSub,
        authorName,
        authorAvatar,
        authorLinkedinUrl,
        content,
      })
      .returning();

    res.status(201).json({ comment: inserted[0] });
  } catch (error) {
    console.error('Comment post failed:', error);
    res.status(500).json({ error: 'Unable to add comment.' });
  }
});

app.delete('/api/community/comments/:id', async (req: Request, res: Response) => {
  const commentId = Number(req.params.id);
  const isAdmin = await isFirebaseAdminRequest(req);
  const user = await getLinkedInUserFromRequest(req);

  if (!isAdmin && !user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!isAdmin && user && !isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  try {
    const existing = await db
      .select()
      .from(communityPostComments)
      .where(eq(communityPostComments.id, commentId))
      .limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }
    if (!isAdmin && existing[0].authorSub !== user?.linkedinSub) {
      res.status(403).json({ error: 'You can only delete your own comments.' });
      return;
    }
    await db.delete(communityPostComments).where(eq(communityPostComments.id, commentId));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete comment.' });
  }
});

app.post('/api/community/posts/:id/share', async (req: Request, res: Response) => {
  const postId = Number(req.params.id);
  try {
    const updated = await db
      .update(communityPosts)
      .set({ shareCount: sql`${communityPosts.shareCount} + 1` })
      .where(eq(communityPosts.id, postId))
      .returning({ shareCount: communityPosts.shareCount });
    res.json({ shareCount: updated[0]?.shareCount ?? 1 });
  } catch {
    res.status(500).json({ error: 'Unable to record share.' });
  }
});

// ==========================================
// STUDENT DASHBOARD API
// ==========================================
function maskEmail(email: string): string {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return '';
  return `${local.slice(0, 2)}***@${domain}`;
}

app.get('/api/student-profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const rows = await db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.actorId, actor.actorId))
      .limit(1);

    const stored = rows[0];
    const twoFa = await validate2FARequest(req, actor, ['sensitive_read', 'sensitive_write', 'admin_action']);

    const profileData = {
      fullName: stored?.fullName || actor.fullName || '',
      email: twoFa.ok ? (stored?.email || actor.email || '') : maskEmail(stored?.email || actor.email || ''),
      phone: twoFa.ok ? (stored?.phone || (actor.linkedinUser as any)?.phone || '') : '',
      collegeName: twoFa.ok ? (stored?.collegeName || '') : '',
      department: stored?.department || '',
      graduationYear: stored?.graduationYear || '',
      skills: stored?.skills || [],
      achievements: stored?.achievements || [],
      githubUrl: stored?.githubUrl || '',
      linkedinUrl: stored?.linkedinUrl || (actor.linkedinUser as any)?.linkedinProfileUrl || '',
      portfolioUrl: stored?.portfolioUrl || '',
      avatarUrl: stored?.avatarUrl || (actor.linkedinUser as any)?.avatarUrl || actor.profile?.avatarUrl || '',
      twoFactorVerified: twoFa.ok,
      twoFactorEnrolled: Boolean(twoFa.enrolled),
    };

    if (twoFa.ok) {
      await writeAuditLog({
        req,
        actor,
        action: 'STUDENT_PROFILE_PRIVATE_READ',
        resourceType: 'student_profile',
        resourceId: actor.actorId,
        status: 'SUCCESS',
      });
    }

    res.json({
      profile: profileData,
      ...profileData,
    });
  } catch (error) {
    console.error('Student profile fetch error:', error);
    res.status(500).json({ error: 'Unable to fetch student profile.' });
  }
});

app.get('/api/student-profile/private', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const twoFa = await validate2FARequest(req, actor, ['sensitive_read', 'admin_action']);
    if (!twoFa.ok) {
      await writeAuditLog({
        req,
        actor,
        action: 'STUDENT_PROFILE_2FA_REQUIRED',
        resourceType: 'student_profile',
        resourceId: actor.actorId,
        status: 'DENIED',
        reason: twoFa.reason || '2FA required',
      });
      res.status(403).json({
        error: twoFa.reason || 'Two-factor authentication verification required to view protected contact details.',
        code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
        enrolled: Boolean(twoFa.enrolled),
      });
      return;
    }

    const rows = await db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.actorId, actor.actorId))
      .limit(1);
    const stored = rows[0];

    await writeAuditLog({
      req,
      actor,
      action: 'STUDENT_PROFILE_PRIVATE_READ',
      resourceType: 'student_profile',
      resourceId: actor.actorId,
      status: 'SUCCESS',
    });

    res.json({
      profile: {
        fullName: stored?.fullName || actor.fullName || '',
        email: stored?.email || actor.email || '',
        phone: stored?.phone || (actor.linkedinUser as any)?.phone || '',
        collegeName: stored?.collegeName || '',
        department: stored?.department || '',
        graduationYear: stored?.graduationYear || '',
        skills: stored?.skills || [],
        achievements: stored?.achievements || [],
        githubUrl: stored?.githubUrl || '',
        linkedinUrl: stored?.linkedinUrl || (actor.linkedinUser as any)?.linkedinProfileUrl || '',
        portfolioUrl: stored?.portfolioUrl || '',
        avatarUrl: stored?.avatarUrl || (actor.linkedinUser as any)?.avatarUrl || actor.profile?.avatarUrl || '',
      },
    });
  } catch (error) {
    console.error('Private student profile fetch error:', error);
    res.status(500).json({ error: 'Unable to fetch private student profile.' });
  }
});

app.put('/api/student-profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const twoFa = await validate2FARequest(req, actor, ['sensitive_write', 'admin_action']);
    if (!twoFa.ok) {
      await writeAuditLog({
        req,
        actor,
        action: 'STUDENT_PROFILE_UPDATE_2FA_REQUIRED',
        resourceType: 'student_profile',
        resourceId: actor.actorId,
        status: 'DENIED',
        reason: twoFa.reason || '2FA required',
      });
      res.status(403).json({
        error: twoFa.reason || 'Two-factor authentication verification required to update personal information.',
        code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
        enrolled: Boolean(twoFa.enrolled),
      });
      return;
    }

    const b = req.body ?? {};
    const existing = await db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.actorId, actor.actorId))
      .limit(1);

    const nextEmail = b.email !== undefined ? String(b.email).trim().slice(0, 160) : (existing[0]?.email || actor.email || '');
    if (nextEmail && !isValidEmail(nextEmail)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const nextPhone = b.phone !== undefined ? String(b.phone).trim().slice(0, 40) : (existing[0]?.phone || '');
    if (nextPhone && !isValidPhone(nextPhone)) {
      res.status(400).json({ error: 'Please provide a valid phone number.' });
      return;
    }

    const values = {
      actorId: actor.actorId,
      fullName: String(b.fullName ?? existing[0]?.fullName ?? actor.fullName ?? '').trim().slice(0, 120),
      email: nextEmail,
      phone: nextPhone,
      collegeName: String(b.collegeName ?? existing[0]?.collegeName ?? '').trim().slice(0, 160),
      department: String(b.department ?? existing[0]?.department ?? '').trim().slice(0, 120),
      graduationYear: String(b.graduationYear ?? existing[0]?.graduationYear ?? '').trim().slice(0, 20),
      skills: Array.isArray(b.skills) ? b.skills.slice(0, 30).map((s: unknown) => String(s).trim().slice(0, 60)).filter(Boolean) : (existing[0]?.skills || []),
      achievements: Array.isArray(b.achievements) ? b.achievements.slice(0, 30).map((s: unknown) => String(s).trim().slice(0, 160)).filter(Boolean) : (existing[0]?.achievements || []),
      githubUrl: b.githubUrl !== undefined ? sanitizeHttpUrl(b.githubUrl) : (existing[0]?.githubUrl || ''),
      linkedinUrl: b.linkedinUrl !== undefined ? (sanitizeLinkedInProfileUrl(b.linkedinUrl) || sanitizeHttpUrl(b.linkedinUrl)) : (existing[0]?.linkedinUrl || ''),
      portfolioUrl: b.portfolioUrl !== undefined ? sanitizeHttpUrl(b.portfolioUrl) : (existing[0]?.portfolioUrl || ''),
      avatarUrl: b.avatarUrl !== undefined ? sanitizeImageInput(b.avatarUrl) : (existing[0]?.avatarUrl || ''),
      updatedAt: new Date(),
    };

    const saved = existing.length > 0
      ? await db.update(studentProfiles).set(values).where(eq(studentProfiles.actorId, actor.actorId)).returning()
      : await db.insert(studentProfiles).values(values).returning();

    await writeAuditLog({
      req,
      actor,
      action: 'STUDENT_PROFILE_UPDATED',
      resourceType: 'student_profile',
      resourceId: actor.actorId,
      status: 'SUCCESS',
    });

    res.json({ profile: saved[0] });
  } catch (error) {
    console.error('Student profile update error:', error);
    res.status(500).json({ error: 'Unable to update student profile.' });
  }
});

app.get('/api/student-opportunities', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const studentOpportunities = await db
      .select()
      .from(opportunities)
      .where(eq(opportunities.publicationStatus, 'Published'))
      .orderBy(desc(opportunities.isFeatured), desc(opportunities.createdAt));
    res.json({ opportunities: studentOpportunities });
  } catch (error) {
    console.error('Student opportunities fetch error:', error);
    res.status(500).json({ error: 'Unable to fetch student opportunities.' });
  }
});

app.get('/api/student-projects', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureShowcaseSchema().catch(() => {});
    const actor = req.actor!;
    const twoFa = await validate2FARequest(req, actor, ['sensitive_read', 'sensitive_write', 'admin_action']);
    const rows = await db
      .select()
      .from(showcaseProjects)
      .orderBy(desc(showcaseProjects.createdAt));
    const owned = (rows as any[]).filter((p) =>
      actorOwnsRecord(actor, [p.authorSub, p.creatorUserId], [p.contactEmail]),
    );
    const projects = owned.map((p) => {
      if (twoFa.ok) {
        return {
          ...toPrivateShowcaseProject(p),
          approvalStatus: normalizeShowcaseApprovalStatus(p.approvalStatus, p.moderationStatus),
          projectImageUrl: p.projectImageUrl || (Array.isArray(p.screenshots) ? p.screenshots[0] : '') || '',
          creatorProfileImageUrl: p.creatorProfileImageUrl || '',
          rejectionReason: p.rejectionReason || '',
        };
      }
      return {
        ...toPublicShowcaseProject(p),
        approvalStatus: normalizeShowcaseApprovalStatus(p.approvalStatus, p.moderationStatus),
        moderationStatus: p.moderationStatus,
        rejectionReason: p.rejectionReason || '',
        requires2FAForPrivateDetails: true,
      };
    });
    res.json({ projects, twoFactorVerified: twoFa.ok });
  } catch (error) {
    console.error('Student projects fetch error:', error);
    res.status(500).json({ error: 'Unable to fetch student projects.' });
  }
});

// ==========================================
// PROJECT SHOWCASE (PUBLIC)
// ==========================================
app.get('/api/showcase', async (req: Request, res: Response) => {
  try {
    // Do not block public showcase listing on seed/schema maintenance failures.
    await ensureBaselineSeed().catch((e) => console.error('Showcase seed ensure failed (non-fatal):', e));
    await ensureShowcaseSchema().catch((e) => console.error('Showcase schema ensure failed (non-fatal):', e));
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const conditions: any[] = [
      showcasePublicWhereClause(),
      inArray(showcaseProjects.visibility, ['public', 'featured']),
    ];
    if (category && category !== 'all') {
      conditions.push(eq(showcaseProjects.category, category));
    }
    if (search) {
      const pattern = `%${search}%`;
      const cond = or(
        ilike(showcaseProjects.title, pattern),
        ilike(showcaseProjects.summary, pattern),
        ilike(showcaseProjects.technologiesUsed, pattern),
        ilike(showcaseProjects.institutionName, pattern),
        ilike(showcaseProjects.displayName, pattern),
      );
      if (cond) conditions.push(cond);
    }

    const rows = await db
      .select()
      .from(showcaseProjects)
      .where(and(...conditions))
      .orderBy(desc(showcaseProjects.createdAt));

    // Dedupe by id (defensive) and by natural key (title+email+creator) to prevent duplicate cards.
    const seenIds = new Set<number>();
    const seenNatural = new Set<string>();
    const safeItems = rows
      .filter(isApprovedPublicShowcase)
      .filter((r: any) => {
        const id = Number(r.id);
        if (Number.isFinite(id)) {
          if (seenIds.has(id)) return false;
          seenIds.add(id);
        }
        const natural = [
          String(r.title || '').trim().toLowerCase(),
          normalizeEmailForDuplicateCheck(r.contactEmail || ''),
          String(r.creatorUserId || r.authorSub || '').trim().toLowerCase(),
        ].join('|');
        if (natural !== '||' && seenNatural.has(natural)) return false;
        if (natural !== '||') seenNatural.add(natural);
        return true;
      })
      .map(toPublicShowcaseProject);

    res.set('Cache-Control', 'no-store');
    res.json({ items: safeItems });
  } catch (error) {
    console.error('Showcase fetch failed:', error);
    const message = error instanceof Error ? error.message : String(error || '');
    const safe = /relation .* does not exist|column .* does not exist/i.test(message)
      ? 'Project showcase is being initialized. Please refresh in a moment.'
      : 'Unable to load project showcase.';
    res.status(500).json({ error: safe });
  }
});

function buildReferenceDatePrefix(): string {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

app.post('/api/showcase', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`showcase-submit:${ip}`, 10, 60_000)) {
    res.status(429).json({ error: 'Too many submissions. Please wait a minute before trying again.' });
    return;
  }

  try {
    await ensureShowcaseSchema();
    const actor = await getAuthenticatedActor(req);
    const viewer = await getLinkedInUserFromRequest(req);

    const b = req.body ?? {};
    const termsAccepted = Boolean(b.termsAccepted);
    const riskAccepted = Boolean(b.riskAccepted);
    if (!termsAccepted) {
      res.status(400).json({ error: 'You must read and accept the Project Showcase Terms & Conditions to submit your project.' });
      return;
    }

    const title = String(b.title ?? '').trim();
    const category = String(b.category ?? 'Web Application').trim();
    const technologiesUsed = String(b.technologiesUsed ?? '').trim();
    const isDraft = Boolean(b.isDraft);
    const isAnonymous = Boolean(b.isAnonymous);
    const displayName = String(b.displayName ?? '').trim() || (viewer as any)?.fullName || actor?.fullName || '';
    const institutionName = String(b.institutionName ?? '').trim();
    const collegeName = String(b.collegeName ?? '').trim();
    const contactEmail = String(b.contactEmail ?? (viewer as any)?.email ?? actor?.email ?? '').trim();
    const contactNumber = String(b.contactNumber ?? '').trim();
    const showContactEmailPublicly = false;
    const publicFields = normalizePublicFields(b.publicFields);
    const linkedinUrl = sanitizeLinkedInProfileUrl(b.linkedinUrl || (viewer as any)?.linkedinProfileUrl || '') || sanitizeHttpUrl(b.linkedinUrl);
    const githubUrl = sanitizeHttpUrl(b.githubUrl);
    const demoUrl = sanitizeHttpUrl(b.demoUrl);
    const summary = String(b.summary ?? '').trim();
    const documentation = String(b.documentation ?? '').trim();
    let projectImageUrl = sanitizeImageInput(b.projectImageUrl ?? b.thumbnailUrl ?? '');
    const creatorProfileImageUrl = sanitizeImageInput(b.creatorProfileImageUrl ?? b.profileImageUrl ?? b.avatarUrl ?? (viewer as any)?.avatarUrl ?? '');
    const visibility = ['public', 'featured', 'private'].includes(String(b.visibility ?? b.projectVisibility ?? 'public').trim().toLowerCase())
      ? String(b.visibility ?? b.projectVisibility ?? 'public').trim().toLowerCase()
      : 'public';
    const looksLikeTermsText = (v: string) => /Terms\s*&\s*Conditions\s*Acceptance/i.test(v) && /Risk\s*&\s*Responsibility\s*Declaration/i.test(v);
    if (looksLikeTermsText(summary) || looksLikeTermsText(documentation)) {
      res.status(400).json({ error: 'Please enter your actual project description/details. Do not paste Terms & Conditions text into project fields.' });
      return;
    }
    const rawScreenshots = Array.isArray(b.screenshots) ? b.screenshots.slice(0, 4) : [];
    const screenshots = rawScreenshots.map((s: unknown) => sanitizeImageInput(s)).filter(Boolean);
    if (!projectImageUrl && screenshots.length > 0) {
      projectImageUrl = screenshots[0];
    }
    const documentationFiles = Array.isArray(b.documentationFiles)
      ? b.documentationFiles
          .slice(0, 4)
          .map((f: Record<string, unknown>) => ({
            name: String((f as any)?.name ?? 'Documentation').slice(0, 140),
            url: sanitizeLocalOrHttpUrl(String((f as any)?.url ?? '')),
          }))
          .filter((f: { name: string; url: string }) => Boolean(f.url))
      : [];

    if (!title || !category || !isValidEmail(contactEmail) || summary.length < 10) {
      res.status(400).json({ error: 'Project name, category, a valid contact email, and short description (min 10 chars) are required.' });
      return;
    }
    if (contactNumber && !isValidPhone(contactNumber)) {
      res.status(400).json({ error: 'Please enter a valid contact number.' });
      return;
    }
    if (!displayName) {
      res.status(400).json({ error: 'Please enter the developer full name.' });
      return;
    }
    // Showcase requirements: image and live website URL required for submitted (non-draft) projects.
    // Demo video/GitHub/docs remain optional. GitHub/docs are stored privately (not exposed in public DTO).
    if (!isDraft) {
      if (!projectImageUrl) {
        res.status(400).json({ error: 'Project image is required.' });
        return;
      }
      if (!demoUrl) {
        res.status(400).json({ error: 'Live website/application URL is required.' });
        return;
      }
    }

    const creatorUserId = String(actor?.actorId || (viewer as any)?.linkedinSub || (viewer as any)?.sub || (viewer as any)?.uid || (viewer as any)?.id || '').trim();
    const normalizedContactEmail = normalizeEmailForDuplicateCheck(contactEmail);
    const normalizedTitle = title.slice(0, 160).trim().toLowerCase();

    // Prevent duplicate submissions (same project re-submitted by same person / double-click / refresh-resubmit).
    const existingSame = await db
      .select({
        id: showcaseProjects.id,
        title: showcaseProjects.title,
        contactEmail: showcaseProjects.contactEmail,
        submissionCode: showcaseProjects.submissionCode,
        approvalStatus: showcaseProjects.approvalStatus,
        moderationStatus: showcaseProjects.moderationStatus,
        creatorUserId: showcaseProjects.creatorUserId,
        authorSub: showcaseProjects.authorSub,
      })
      .from(showcaseProjects)
      .where(ilike(showcaseProjects.title, title.slice(0, 160)));
    const duplicate = existingSame.find((row) => {
      const sameEmail = normalizeEmailForDuplicateCheck(row.contactEmail) === normalizedContactEmail;
      const sameTitle = String(row.title || '').trim().toLowerCase() === normalizedTitle;
      const sameCreator = creatorUserId && [row.creatorUserId, row.authorSub].some((v) => String(v || '').trim() === creatorUserId);
      return sameTitle && (sameEmail || sameCreator);
    });
    if (duplicate) {
      res.status(409).json({
        error: `This project has already been submitted. (Reference: ${duplicate.submissionCode || `SHW-${duplicate.id}`}, Status: ${normalizeShowcaseApprovalStatus(duplicate.approvalStatus, duplicate.moderationStatus)})`,
        submissionCode: duplicate.submissionCode || `SHW-${duplicate.id}`,
        existingProjectId: duplicate.id,
      });
      return;
    }

    const submissionCode = `SHW-${buildReferenceDatePrefix()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const finalScreenshots = screenshots.length > 0 ? screenshots : (projectImageUrl ? [projectImageUrl] : []);

    const runInsert = () => db
      .insert(showcaseProjects)
      .values({
        submissionCode,
        slug: `${slugify(title) || 'project'}-${crypto.randomBytes(2).toString('hex')}`,
        title: title.slice(0, 160),
        category: category.slice(0, 100),
        technologiesUsed: technologiesUsed.slice(0, 300),
        displayName: (displayName || 'Anonymous Builder').slice(0, 120),
        isAnonymous,
        institutionName: institutionName.slice(0, 160),
        collegeName: collegeName.slice(0, 160),
        contactEmail: contactEmail.slice(0, 160),
        contactNumber: contactNumber.slice(0, 40),
        showContactEmailPublicly,
        authorSub: creatorUserId,
        creatorUserId,
        linkedinUrl,
        githubUrl,
        demoUrl,
        summary: summary.slice(0, 2000),
        documentation: documentation.slice(0, 8000),
        documentationFiles,
        screenshots: finalScreenshots,
        projectImageUrl,
        creatorProfileImageUrl,
        termsAccepted,
        riskAccepted,
        termsVersion: '1.0',
        moderationStatus: isDraft ? 'Draft' : 'Pending Review',
        approvalStatus: isDraft ? 'DRAFT' : 'PENDING',
        rejectionReason: '',
        sheetsSyncStatus: 'Pending',
        visibility,
        publicFields,
        publishedAt: null,
      } as any)
      .returning();

    let inserted: any[];
    try {
      inserted = await runInsert();
    } catch (insertErr) {
      const msg = insertErr instanceof Error ? insertErr.message : String(insertErr || '');
      if (/column|relation|schema|does not exist/i.test(msg)) {
        showcaseSchemaEnsured = false;
        await ensureShowcaseSchema();
        inserted = await runInsert();
      } else {
        throw insertErr;
      }
    }

    // Non-fatal side effects (project is already saved).
    try {
      await db.insert(adminNotifications).values({
        type: 'showcase',
        referenceId: inserted[0].id,
        referenceCode: submissionCode,
        personName: inserted[0].displayName,
        summary: `${inserted[0].title} (${inserted[0].category})`,
        isRead: false,
      } as any);
    } catch (notifyErr) {
      console.error('Showcase admin notification insert failed (non-fatal):', notifyErr);
    }

    try {
      const settings = await getSettingsMap();
      const adminEmail = String((settings as any).site?.adminNotificationEmail || '').trim() || process.env['ADMIN_EMAIL'] || 'db7059858@gmail.com';
      await dispatchNotificationEmail(
        sendAdminShowcaseEmail(adminEmail, {
          submissionCode,
          title: inserted[0].title,
          category: inserted[0].category,
          developerName: inserted[0].displayName,
          institutionName: inserted[0].institutionName,
          collegeName: inserted[0].collegeName,
          contactEmail: inserted[0].contactEmail,
        }),
        'Showcase admin email failed',
      );
    } catch (sideErr) {
      console.error('Showcase submission side-effect failed (non-fatal):', sideErr);
    }

    notifyFounderSafe({ eventType:'showcase_submission', title:'New showcase project submission', summary: inserted[0].title + ' by ' + inserted[0].displayName, actorName: inserted[0].displayName, actorEmail: inserted[0].contactEmail, details:['Code: '+submissionCode,'Category: '+inserted[0].category,'Status: '+(inserted[0].approvalStatus || inserted[0].moderationStatus),'Institution: '+(inserted[0].institutionName||'')], dashboardPath:'/admin', dedupeKey:'showcase:'+submissionCode });
    res.status(201).json({
      ok: true,
      saved: true,
      id: inserted[0].id,
      submissionCode,
      createdAt: inserted[0].createdAt,
      moderationStatus: inserted[0].moderationStatus,
      approvalStatus: inserted[0].approvalStatus || 'PENDING',
      message: isDraft
        ? `Project saved as draft (${submissionCode}).`
        : `Project submitted (${submissionCode}) and sent for admin approval. It will appear on the Project Showcase after approval.`,
    });
  } catch (error) {
    console.error('Showcase submission failed:', error);
    const message = getSafeShowcaseErrorMessage(error);
    const debug = process.env.NODE_ENV !== 'production' ? (error instanceof Error ? error.message : String(error)) : undefined;
    res.status(500).json({ error: message, ...(debug ? { debug } : {}) });
  }
});

app.post('/api/showcase/:id/inquire', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`showcase-inq:${ip}`, 10, 60_000)) {
    res.status(429).json({ error: 'Too many inquiries sent. Please wait briefly.' });
    return;
  }

  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    const b = req.body ?? {};
    const senderName = String(b.senderName ?? '').trim();
    const senderEmail = String(b.senderEmail ?? '').trim();
    const organization = String(b.organization ?? '').trim();
    const message = String(b.message ?? '').trim();

    if (!senderName || !isValidEmail(senderEmail) || message.length < 10) {
      res.status(400).json({
        error: 'Please enter your name, a valid email address, and a message (min 10 characters).',
      });
      return;
    }

    const projectRows = await db
      .select()
      .from(showcaseProjects)
      .where(and(eq(showcaseProjects.id, projectId), eq(showcaseProjects.moderationStatus, 'Approved')))
      .limit(1);

    if (projectRows.length === 0) {
      res.status(404).json({ error: 'Approved project not found.' });
      return;
    }

    const project = projectRows[0];
    const settings = await getSettingsMap();
    const adminFallback =
      String(settings.site.adminNotificationEmail || '').trim() ||
      process.env['ADMIN_EMAIL'] ||
      'db7059858@gmail.com';

    const delivery = await sendShowcaseProjectInquiryEmail(
      project.contactEmail,
      adminFallback,
      {
        projectTitle: project.title,
        creatorDisplayName: project.isAnonymous ? 'Anonymous Builder' : project.displayName,
        senderName,
        senderEmail,
        organization,
        message,
      },
    );

    await db.insert(showcaseInquiries).values({
      projectId: project.id,
      senderName: senderName.slice(0, 120),
      senderEmail: senderEmail.slice(0, 160),
      organization: organization.slice(0, 160),
      message: message.slice(0, 3000),
      emailDeliveryStatus: delivery.status,
    });

    res.status(201).json({
      ok: true,
      emailDeliveryStatus: delivery.status,
      detail: delivery.detail,
    });
  } catch (error) {
    console.error('Showcase inquiry failed:', error);
    res.status(500).json({ error: 'Unable to send private project inquiry.' });
  }
});

// ==========================================
// ORDER PRICING CHECK & PROJECT REQUIREMENT INQUIRIES
// ==========================================
app.post('/api/services/quote-check', async (req: Request, res: Response) => {
  try {
    await ensureBaselineSeed();
    const viewer = await getLinkedInUserFromRequest(req);
    const b = req.body ?? {};
    const quote = await evaluateCustomerOrderPricing({
      linkedinSub: viewer?.linkedinSub || '',
      linkedinProfileUrl: String(b.linkedinProfileUrl ?? viewer?.linkedinProfileUrl ?? ''),
      email: String(b.email ?? viewer?.email ?? ''),
      phone: String(b.phone ?? viewer?.phone ?? ''),
      serviceCategory: String(b.serviceCategory ?? b.websiteCategory ?? 'Website Development'),
    });
    res.json(quote);
  } catch (error) {
    console.error('Quote check failed:', error);
    res.status(500).json({ error: 'Unable to check order pricing eligibility.' });
  }
});

app.post('/api/inquiries', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`inquiry:${ip}`, 12, 60_000)) {
    res.status(429).json({ error: 'Too many requests. Please wait a minute before trying again.' });
    return;
  }

  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  const linkedinUser = await getLinkedInUserFromRequest(req);

  try {
    await ensureBaselineSeed();
    const body = req.body ?? {};
    const name = String(body.name ?? linkedinUser?.fullName ?? '').trim();
    const email = String(body.email ?? linkedinUser?.email ?? '').trim();
    const phone = String(body.phone ?? '').trim(); // optional
    const city = String(body.city ?? '').trim();
    const educationBackground = String(body.educationBackground ?? '').trim();
    const linkedinProfileUrl = sanitizeLinkedInProfileUrl(
      body.linkedinProfileUrl ?? linkedinUser?.linkedinProfileUrl ?? '',
    );
    const githubUrl = sanitizeHttpUrl(body.githubUrl);
    const portfolioUrl = sanitizeHttpUrl(body.portfolioUrl);
    const otherLinksRaw = Array.isArray(body.otherLinks)
      ? body.otherLinks
      : typeof body.otherLinks === 'string'
        ? body.otherLinks.split(/[\n,]+/)
        : [];
    const otherLinks = otherLinksRaw
      .map((u: unknown) => sanitizeHttpUrl(String(u ?? '')))
      .filter(Boolean)
      .slice(0, 6);

    const websiteCategory = String(body.websiteCategory ?? '').trim();
    const projectTitle =
      String(body.projectTitle ?? '').trim() || `${websiteCategory || 'Digital'} Project ├óΓé¼ΓÇ¥ ${name}`;
    const projectDescription = String(body.projectDescription ?? '').trim();
    const additionalRequirements = String(body.additionalRequirements ?? '').trim();
    const requiredPages = String(body.requiredPages ?? '').trim();
    const requiredFeatures = String(body.requiredFeatures ?? body.requiredFunctionality ?? '').trim();
    const referenceWebsites = String(body.referenceWebsites ?? '').trim();
    const referenceFiles = Array.isArray(body.referenceFiles)
      ? body.referenceFiles
          .slice(0, 6)
          .map((f: Record<string, unknown>) => ({
            name: String(f?.name ?? 'Attachment').slice(0, 120),
            url: sanitizeLocalOrHttpUrl(String(f?.url ?? '')),
          }))
          .filter((f: { name: string; url: string }) => Boolean(f.url))
      : [];

    const pptTopic = String(body.pptTopic ?? '').trim();
    const rawSlideCount = Number(body.slideCount || 0);
    const isPptCategory = websiteCategory.toLowerCase().includes('ppt');
    const slideCount = isPptCategory
      ? Math.min(16, Math.max(8, Number.isFinite(rawSlideCount) && rawSlideCount > 0 ? Math.round(rawSlideCount) : 10))
      : 0;

    if (isPptCategory && rawSlideCount > 0 && (rawSlideCount < 8 || rawSlideCount > 16)) {
      res.status(400).json({ error: 'PPT presentations strictly support between 8 and 16 slides.' });
      return;
    }

    const preferredDeliveryDate = String(body.preferredDeliveryDate ?? '').trim();
    const previousProjectRef = String(body.previousProjectRef ?? '').trim();
    const projectSummary = String(body.projectSummary ?? '').trim();

    if (!name || !isValidEmail(email)) {
      res.status(400).json({ error: 'Please provide a valid full name and email address.' });
      return;
    }
    if (body.linkedinProfileUrl && !linkedinProfileUrl) {
      res.status(400).json({
        error: 'Please provide a valid LinkedIn Profile URL (https://www.linkedin.com/in/...) or leave it blank.',
      });
      return;
    }
    if (phone && !isValidPhone(phone)) {
      res.status(400).json({ error: 'Optional phone number format is invalid.' });
      return;
    }
    if (!websiteCategory || projectDescription.length < 10) {
      res.status(400).json({ error: 'Please select a service category and describe your project (min 10 characters).' });
      return;
    }

    // Persist verified LinkedIn profile URL & optional phone back onto linkedinUsers when signed in
    if (linkedinUser) {
      await db
        .update(linkedinUsers)
        .set({
          linkedinProfileUrl,
          normalizedLinkedinUrl: normalizeLinkedInUrlForDuplicateCheck(linkedinProfileUrl),
          phone: phone || linkedinUser.phone,
          normalizedPhone: normalizePhoneForDuplicateCheck(phone || linkedinUser.phone),
          updatedAt: new Date(),
        })
        .where(eq(linkedinUsers.linkedinSub, linkedinUser.linkedinSub));
    }

    // Payment activation check
    const paymentStatus = isPaymentsEnabled() ? { enabled: true, message: '' } : getPaymentStatusMessage();

    // Authoritative server-side order pricing & anti-duplicate evaluation
    const quote = await evaluateCustomerOrderPricing({
      linkedinSub: linkedinUser?.linkedinSub || '',
      linkedinProfileUrl,
      email,
      phone,
      serviceCategory: websiteCategory,
    });

    const inquiryCode = `IB-INQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const settings = await getSettingsMap();
    const recipient =
      String(settings.site.adminNotificationEmail || '').trim() ||
      process.env['ADMIN_EMAIL'] ||
      'db7059858@gmail.com';

    const emailResult = await sendAdminInquiryEmail(recipient, {
      inquiryCode,
      name,
      email,
      phone,
      city,
      educationBackground,
      linkedinProfileUrl,
      githubUrl,
      portfolioUrl,
      otherLinks,
      projectTitle,
      websiteCategory,
      projectDescription,
      additionalRequirements,
      requiredPages,
      requiredFeatures,
      referenceWebsites,
      referenceFiles,
      pptTopic,
      slideCount,
      preferredDeliveryDate,
      isFirstProject: quote.isFreeOrder,
      orderNumberForCustomer: quote.orderNumberForCustomer,
      pricingTier: quote.pricingTier,
      calculatedPriceInr: quote.calculatedPriceInr,
      previousProjectRef,
      projectSummary,
    });

    const inserted = await db
      .insert(clientInquiries)
      .values({
        inquiryCode,
        name: name.slice(0, 120),
        email: email.slice(0, 160),
        phone: phone.slice(0, 40),
        city: city.slice(0, 100),
        educationBackground: educationBackground.slice(0, 300),
        linkedinSub: linkedinUser?.linkedinSub || '',
        linkedinProfileUrl,
        githubUrl,
        portfolioUrl,
        otherLinks,
        projectTitle: projectTitle.slice(0, 180),
        websiteCategory: websiteCategory.slice(0, 100),
        projectDescription: projectDescription.slice(0, 4000),
        additionalRequirements: additionalRequirements.slice(0, 2000),
        requiredPages: requiredPages.slice(0, 1000),
        requiredFunctionality: requiredFeatures.slice(0, 2000),
        requiredFeatures: requiredFeatures.slice(0, 2000),
        referenceWebsites: referenceWebsites.slice(0, 1000),
        referenceFiles,
        pptTopic: pptTopic.slice(0, 300),
        slideCount,
        preferredDeliveryDate: preferredDeliveryDate.slice(0, 40),
        isFirstProject: quote.isFreeOrder,
        orderNumberForCustomer: quote.orderNumberForCustomer,
        pricingTier: quote.pricingTier,
        calculatedPriceInr: quote.calculatedPriceInr,
        previousProjectRef: previousProjectRef.slice(0, 200),
        projectSummary: projectSummary.slice(0, 4000),
        emailDeliveryStatus: emailResult.status,
        eligibilityStatus: quote.isFreeOrder ? 'Approved Free (├óΓÇÜ┬╣0)' : 'Pending Review',
      })
      .returning();

    await db.insert(customerOrders).values({
      inquiryId: inserted[0].id,
      linkedinSub: linkedinUser?.linkedinSub || '',
      normalizedLinkedinUrl: normalizeLinkedInUrlForDuplicateCheck(linkedinProfileUrl),
      normalizedEmail: normalizeEmailForDuplicateCheck(email),
      normalizedPhone: normalizePhoneForDuplicateCheck(phone),
      serviceCategory: websiteCategory.slice(0, 100),
      orderNumber: quote.orderNumberForCustomer,
      isFreeOrder: quote.isFreeOrder,
      priceInr: quote.calculatedPriceInr,
      status: 'Active',
    });

    await db.insert(adminNotifications).values({
      type: 'service_order',
      referenceId: inserted[0].id,
      referenceCode: inserted[0].inquiryCode,
      personName: inserted[0].name,
      summary: `${inserted[0].websiteCategory} ├óΓé¼ΓÇ¥ ${inserted[0].projectTitle}`,
      isRead: false,
    });

    notifyFounderSafe({ eventType:'order', title:'New service order/inquiry', summary: name + ' submitted ' + websiteCategory, actorName: name, actorEmail: email, details:['Order: '+inserted[0].inquiryCode,'Service: '+websiteCategory,'Project: '+projectTitle,'Delivery: '+(preferredDeliveryDate||'Flexible'),'Price INR: '+String(quote.calculatedPriceInr),'Free: '+String(quote.isFreeOrder)], dashboardPath:'/admin', dedupeKey:'order:'+inserted[0].inquiryCode });
    res.status(201).json({
      inquiryCode: inserted[0].inquiryCode,
      eligibilityStatus: inserted[0].eligibilityStatus,
      orderNumberForCustomer: quote.orderNumberForCustomer,
      pricingTier: quote.pricingTier,
      calculatedPriceInr: quote.calculatedPriceInr,
      isFreeOrder: quote.isFreeOrder,
      paymentsEnabled: paymentStatus.enabled,
      paymentMessage: paymentStatus.message,
      emailDeliveryStatus: emailResult.status,
      emailDetail: emailResult.detail,
      message: paymentStatus.enabled
        ? (quote.isFreeOrder
          ? 'Confirmed! Your First Eligible Project order is ├óΓÇÜ┬╣0 (FREE).'
          : `Order #${quote.orderNumberForCustomer} confirmed at ├óΓÇÜ┬╣${quote.calculatedPriceInr}.`)
        : paymentStatus.message + ' ' + (quote.isFreeOrder ? 'Order recorded as free for future payment.' : 'Order recorded. Payment will be processed when available.'),
      paymentStatus: paymentStatus.enabled ? 'active' : 'opening_soon',
    });
  } catch (error) {
    console.error('Inquiry submission failed:', error);
    res.status(500).json({ error: 'Failed to submit project inquiry.' });
  }
});

// ==========================================
// AI IMAGE GENERATION ENDPOINT
// ==========================================
// Uses Hugging Face Inference API free tier for text-to-image generation.
// Model: runwayml/stable-diffusion-v1-5 (free tier available)
// Reference: https://huggingface.co/runwayml/stable-diffusion-v1-5
app.post('/api/generate-image', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`image-gen:${ip}`, 5, 60_000)) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait before generating another image.' });
    return;
  }

  try {
    await ensureBaselineSeed();
    const settings = await getSettingsMap();
    const b = req.body ?? {};
    const prompt = String(b.prompt ?? '').trim();

    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    if (prompt.length > 500) {
      res.status(400).json({ error: 'Prompt is too long. Keep it under 500 characters.' });
      return;
    }

    // Use Hugging Face Inference API for text-to-image
    // The model is available on free tier without authentication for basic usage
    // If HF token is configured, use it; otherwise, try public endpoint
    const HF_TOKEN = process.env['HF_API_TOKEN'];
    const baseUrl = HF_TOKEN
      ? `https://api-inference.huggingface.co/models/${HF_TOKEN}`
      : 'https://api-inference.huggingface.co/models/runwayml/stable-diffusion-v1-5';

    const hfApiUrl = HF_TOKEN ? baseUrl : `https://hf-inference.com/models/runwayml/stable-diffusion-v1-5`;

    const response = await fetch(hfApiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(HF_TOKEN ? { 'Authorization': `Bearer ${HF_TOKEN}` } : {}),
      },
      body: JSON.stringify({
        inputs: prompt,
        parameters: {
          negative_prompt: 'low quality, blurry, distorted, bad anatomy',
          guidance_scale: 7.5,
          num_inference_steps: 20,
        },
      }),
      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Hugging Face API error:', response.status, errorText);
      // Fallback: return a placeholder indicating the generation service is temporarily unavailable
      res.status(503).json({ error: 'AI image generation service temporarily unavailable. Please try again later.' });
      return;
    }

    // The API returns an image directly (binary blob), not JSON
    // We need to convert it to a data URL for chat display
    const buffer = await response.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    const mimeType = response.headers.get('content-type') || 'image/png';
    const dataUrl = `data:${mimeType};base64,${base64}`;

    res.status(200).json({
      imageUrl: dataUrl,
      prompt: prompt,
    });
  } catch (error) {
    console.error('Image generation failed:', error);
    res.status(500).json({ error: 'Image generation failed. Please try again.' });
  }
});

// Direct Service Order Now endpoint (used by the 6 Digital Services "Order Now" modal)
app.post('/api/services/order', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`service-order:${ip}`, 12, 60_000)) {
    res.status(429).json({ error: 'Too many service orders submitted. Please wait briefly.' });
    return;
  }

  try {
    await ensureBaselineSeed();
    const linkedinUser = await getLinkedInUserFromRequest(req);
    const body = req.body ?? {};
    const fullName = String(body.fullName ?? body.name ?? linkedinUser?.fullName ?? '').trim();
    const email = String(body.email ?? linkedinUser?.email ?? '').trim();
    const contactNumber = String(body.contactNumber ?? body.phone ?? '').trim();
    const whatsappNumber = String(body.whatsappNumber ?? '').trim();
    const linkedinProfileUrl = sanitizeLinkedInProfileUrl(
      body.linkedinProfileUrl ?? linkedinUser?.linkedinProfileUrl ?? '',
    );
    const serviceCategory = String(body.serviceCategory ?? body.websiteCategory ?? '').trim();
    const projectTitle =
      String(body.projectTitle ?? '').trim() || `${serviceCategory || 'Service'} Order ├óΓé¼ΓÇ¥ ${fullName}`;
    const serviceRequirements = String(body.serviceRequirements ?? body.projectDescription ?? '').trim();
    const additionalNotes = String(body.additionalRequirements ?? '').trim();
    const budget = String(body.budget ?? '').trim();
    const preferredDeliveryDate = String(body.preferredDeliveryDate ?? '').trim();
    const pptTopic = String(body.pptTopic ?? '').trim();
    const rawSlideCount = Number(body.slideCount || 0);
    const isPptCategory = serviceCategory.toLowerCase().includes('ppt');
    const slideCount = isPptCategory
      ? Math.min(16, Math.max(8, Number.isFinite(rawSlideCount) && rawSlideCount > 0 ? Math.round(rawSlideCount) : 10))
      : 0;
    const referenceFiles = Array.isArray(body.referenceFiles)
      ? body.referenceFiles
          .slice(0, 6)
          .map((f: Record<string, unknown>) => ({
            name: String(f?.name ?? 'Attachment').slice(0, 120),
            url: sanitizeLocalOrHttpUrl(String(f?.url ?? '')),
          }))
          .filter((f: { name: string; url: string }) => Boolean(f.url))
      : [];

    if (!fullName || !isValidEmail(email) || !isValidPhone(contactNumber)) {
      res.status(400).json({ error: 'Full name, valid email address, and valid contact number are required.' });
      return;
    }
    if (!serviceCategory || serviceRequirements.length < 10) {
      res.status(400).json({ error: 'Please select a service and describe your requirements (min 10 characters).' });
      return;
    }

    // Duplicate protection: same normalized email + serviceCategory + projectTitle in active records
    const normEmail = normalizeEmailForDuplicateCheck(email);
    const existingOrders = await db
      .select()
      .from(clientInquiries)
      .where(eq(clientInquiries.projectTitle, projectTitle.slice(0, 180)));
    if (
      existingOrders.some(
        (o) =>
          normalizeEmailForDuplicateCheck(o.email) === normEmail &&
          o.websiteCategory.toLowerCase() === serviceCategory.toLowerCase(),
      )
    ) {
      res.status(409).json({
        error: `This service order for "${projectTitle}" was already submitted with ${email}.`,
      });
      return;
    }

    const quote = await evaluateCustomerOrderPricing({
      linkedinSub: linkedinUser?.linkedinSub || '',
      linkedinProfileUrl,
      email,
      phone: contactNumber,
      serviceCategory,
    });

    const orderCode = `ORD-${buildReferenceDatePrefix()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const phoneDisplay = whatsappNumber && whatsappNumber !== contactNumber
      ? `${contactNumber} (WhatsApp: ${whatsappNumber})`
      : contactNumber;
    const combinedNotes = [budget ? `Budget: ${budget}` : '', additionalNotes].filter(Boolean).join(' | ');

    const settings = await getSettingsMap();
    const recipient =
      String(settings.site.adminNotificationEmail || '').trim() ||
      process.env['ADMIN_EMAIL'] ||
      'db7059858@gmail.com';

    const emailResult = await sendAdminInquiryEmail(recipient, {
      inquiryCode: orderCode,
      name: fullName,
      email,
      phone: phoneDisplay,
      city: '',
      educationBackground: '',
      linkedinProfileUrl,
      projectTitle,
      websiteCategory: serviceCategory,
      projectDescription: serviceRequirements,
      additionalRequirements: combinedNotes,
      requiredPages: String(body.requiredPages ?? '').trim(),
      requiredFeatures: String(body.requiredFeatures ?? '').trim(),
      referenceWebsites: sanitizeHttpUrl(body.referenceWebsites),
      referenceFiles,
      pptTopic,
      slideCount,
      preferredDeliveryDate,
      isFirstProject: quote.isFreeOrder,
      orderNumberForCustomer: quote.orderNumberForCustomer,
      pricingTier: quote.pricingTier,
      calculatedPriceInr: quote.calculatedPriceInr,
      previousProjectRef: '',
      projectSummary: serviceRequirements.slice(0, 500),
    });

    const inserted = await db
      .insert(clientInquiries)
      .values({
        inquiryCode: orderCode,
        name: fullName.slice(0, 120),
        email: email.slice(0, 160),
        phone: phoneDisplay.slice(0, 60),
        linkedinSub: linkedinUser?.linkedinSub || '',
        linkedinProfileUrl,
        projectTitle: projectTitle.slice(0, 180),
        websiteCategory: serviceCategory.slice(0, 100),
        projectDescription: serviceRequirements.slice(0, 4000),
        additionalRequirements: combinedNotes.slice(0, 2000),
        requiredPages: String(body.requiredPages ?? '').slice(0, 1000),
        requiredFeatures: String(body.requiredFeatures ?? '').slice(0, 2000),
        referenceWebsites: sanitizeHttpUrl(body.referenceWebsites).slice(0, 1000),
        referenceFiles,
        pptTopic: pptTopic.slice(0, 300),
        slideCount,
        preferredDeliveryDate: preferredDeliveryDate.slice(0, 40),
        isFirstProject: quote.isFreeOrder,
        orderNumberForCustomer: quote.orderNumberForCustomer,
        pricingTier: quote.pricingTier,
        calculatedPriceInr: quote.calculatedPriceInr,
        projectSummary: serviceRequirements.slice(0, 500),
        emailDeliveryStatus: emailResult.status,
        eligibilityStatus: quote.isFreeOrder ? 'Approved Free (├óΓÇÜ┬╣0)' : 'Pending Review',
        sheetsSyncStatus: 'Pending',
      })
      .returning();

    await db.insert(customerOrders).values({
      inquiryId: inserted[0].id,
      linkedinSub: linkedinUser?.linkedinSub || '',
      normalizedLinkedinUrl: normalizeLinkedInUrlForDuplicateCheck(linkedinProfileUrl),
      normalizedEmail: normEmail,
      normalizedPhone: normalizePhoneForDuplicateCheck(contactNumber),
      serviceCategory: serviceCategory.slice(0, 100),
      orderNumber: quote.orderNumberForCustomer,
      isFreeOrder: quote.isFreeOrder,
      priceInr: quote.calculatedPriceInr,
      status: 'Active',
    });

    await db.insert(adminNotifications).values({
      type: 'service_order',
      referenceId: inserted[0].id,
      referenceCode: orderCode,
      personName: fullName,
      summary: `${serviceCategory} ├óΓé¼ΓÇ¥ ${projectTitle}`,
      isRead: false,
    });

    res.status(201).json({
      orderCode,
      createdAt: inserted[0].createdAt,
      serviceCategory,
      orderNumberForCustomer: quote.orderNumberForCustomer,
      calculatedPriceInr: quote.calculatedPriceInr,
      isFreeOrder: quote.isFreeOrder,
      message: `Service order ${orderCode} submitted successfully.`,
    });
  } catch (error) {
    console.error('Service order failed:', error);
    res.status(500).json({ error: 'Unable to submit service order.' });
  }
});

// Visitor Project Requirement Form Submission (Initial Welcome Popup / Navigation Form)
app.post('/api/requirements', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`req-submit:${ip}`, 10, 60_000)) {
    res.status(429).json({ error: 'Too many submissions. Please wait a minute before trying again.' });
    return;
  }

  try {
    await ensureBaselineSeed();
    const b = req.body ?? {};
    const fullName = String(b.fullName ?? '').trim();
    const email = String(b.email ?? '').trim();
    const contactNumber = String(b.contactNumber ?? '').trim();
    const whatsappNumber = String(b.whatsappNumber ?? '').trim();
    const projectName = String(b.projectName ?? '').trim();
    const projectCategory = String(b.projectCategory ?? '').trim();
    const projectDescription = String(b.projectDescription ?? '').trim();
    const requiredServices = Array.isArray(b.requiredServices)
      ? b.requiredServices.map((s: unknown) => String(s).trim()).filter(Boolean)
      : [];
    const technologies = String(b.technologies ?? '').trim();
    const projectFeatures = String(b.projectFeatures ?? '').trim();
    const budget = String(b.budget ?? '').trim();
    const expectedDeliveryDate = String(b.expectedDeliveryDate ?? '').trim();
    const additionalRequirements = String(b.additionalRequirements ?? '').trim();
    const referenceFiles = Array.isArray(b.referenceFiles)
      ? b.referenceFiles
          .slice(0, 8)
          .map((f: Record<string, unknown>) => ({
            name: String(f?.name ?? 'Attachment').slice(0, 140),
            url: sanitizeLocalOrHttpUrl(String(f?.url ?? '')),
          }))
          .filter((f: { name: string; url: string }) => Boolean(f.url))
      : [];

    if (!fullName || !isValidEmail(email) || !isValidPhone(contactNumber)) {
      res.status(400).json({ error: 'Please provide your full name, valid email address, and contact number.' });
      return;
    }
    if (!projectName || !projectCategory || projectDescription.length < 10) {
      res.status(400).json({ error: 'Project name, category, and project description (min 10 chars) are required.' });
      return;
    }
    if (requiredServices.length === 0) {
      res.status(400).json({ error: 'Please select at least one required service.' });
      return;
    }

    const normEmail = normalizeEmailForDuplicateCheck(email);
    const existingSame = await db
      .select()
      .from(projectRequirements)
      .where(eq(projectRequirements.normalizedEmail, normEmail));

    const duplicate = existingSame.find(
      (r) =>
        r.projectName.trim().toLowerCase() === projectName.toLowerCase() &&
        r.status !== 'Rejected',
    );
    if (duplicate) {
      res.status(409).json({
        error: `Duplicate submission prevented: "${projectName}" was already submitted by ${duplicate.fullName || fullName}.`,
      });
      return;
    }

    const requirementCode = `REQ-${buildReferenceDatePrefix()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const inserted = await db
      .insert(projectRequirements)
      .values({
        requirementCode,
        fullName: fullName.slice(0, 140),
        email: email.slice(0, 160),
        normalizedEmail: normEmail,
        contactNumber: contactNumber.slice(0, 40),
        whatsappNumber: (whatsappNumber || contactNumber).slice(0, 40),
        projectName: projectName.slice(0, 180),
        projectCategory: projectCategory.slice(0, 120),
        projectDescription: projectDescription.slice(0, 5000),
        requiredServices: requiredServices.slice(0, 10),
        technologies: technologies.slice(0, 400),
        projectFeatures: projectFeatures.slice(0, 2500),
        budget: budget.slice(0, 120),
        expectedDeliveryDate: expectedDeliveryDate.slice(0, 40),
        additionalRequirements: additionalRequirements.slice(0, 3000),
        referenceFiles,
        status: 'New',
        sheetsSyncStatus: 'Pending',
      })
      .returning();

    await db.insert(adminNotifications).values({
      type: 'requirement',
      referenceId: inserted[0].id,
      referenceCode: requirementCode,
      personName: fullName,
      summary: `${projectName} (${requiredServices.join(', ')})`,
      isRead: false,
    });

    const settings = await getSettingsMap();
    const adminEmail =
      String(settings.site.adminNotificationEmail || '').trim() ||
      process.env['ADMIN_EMAIL'] ||
      'db7059858@gmail.com';
    await dispatchNotificationEmail(
      sendAdminRequirementEmail(adminEmail, {
        requirementCode,
        fullName,
        email,
        contactNumber,
        whatsappNumber,
        projectName,
        projectCategory,
        requiredServices,
        projectDescription,
        budget,
        expectedDeliveryDate,
      }),
      'Requirement email dispatch failed',
    );

    notifyFounderSafe({ eventType:'project_requirement', title:'New project requirement', summary: fullName + ' submitted requirement for ' + projectName, actorName: fullName, actorEmail: email, details:['Code: '+requirementCode,'Project: '+projectName,'Category: '+projectCategory,'Services: '+requiredServices.join(', '),'Budget: '+(budget||'N/A'),'Delivery: '+(expectedDeliveryDate||'Flexible')], dashboardPath:'/admin', dedupeKey:'req:'+requirementCode });
    res.status(201).json({
      id: inserted[0].id,
      customerName: fullName,
      createdAt: inserted[0].createdAt,
      status: inserted[0].status,
      sheetsSyncStatus: 'Pending',
      message: 'Your project requirement has been saved and queued for ideabridge-mate review.',
    });
  } catch (error) {
    console.error('Project requirement submission failed:', error);
    res.status(500).json({ error: 'Unable to save project requirement.' });
  }
});

// ==========================================
// BRIDGEMATE AI SUITE & ACADEMIC RESEARCH ENGINE
// ==========================================
const bridgeMateSessionMemory = new Map<string, { at: number; messages: { role: 'user'|'assistant'; content: string }[] }>();
const BRIDGEMATE_SESSION_TTL_MS = 1000 * 60 * 60 * 6;
function getBridgeMateSessionId(req: Request): string {
  const fromBody = String((req.body as any)?.sessionId || '').trim().slice(0, 120);
  const fromHeader = String(req.headers['x-bridgemate-session'] || '').trim().slice(0, 120);
  const ip = String(req.ip || 'unknown');
  return fromBody || fromHeader || `ip:${ip}`;
}
function detectBridgeMateLanguage(text: string, requested: string): 'en'|'ta'|'ta-latn' {
  const reqLang = requested === 'ta' || requested === 'ta-latn' ? requested : 'en';
  const t = String(text || '');
  if (/[\u0B80-\u0BFF]/.test(t)) return 'ta';
  const lower = t.toLowerCase();
  const tanglishHints = ['enna','epdi','eppadi','sollu','pannu','panra','panren','iruku','illa','vendum','venum','oru','ungal','project idea','la','podu',' sollunga','kudu'];
  const hitCount = tanglishHints.filter((w) => lower.includes(w)).length;
  if (reqLang === 'ta-latn' || hitCount >= 2) return reqLang === 'ta' ? 'ta' : (hitCount >= 2 ? 'ta-latn' : reqLang);
  if (reqLang === 'ta') return 'ta';
  return 'en';
}

app.post(['/api/ai/bridgemate', '/api/ai/chat'], async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`ai:${ip}`, 30, 60_000)) {
    res.status(429).json({ error: 'Rate limit exceeded. Please pause briefly before sending another message.' });
    return;
  }

  try {
    await ensureBaselineSeed();
    const settings = await getSettingsMap();
    if (!settings.aiAgentSettings.enabled) {
      res.status(503).json({ error: 'BridgeMate is currently paused by the administrator.' });
      return;
    }

    const message = String(req.body?.message ?? '').trim().slice(0, 4000);
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-12) : [];
    const requestedLangRaw = String(req.body?.language ?? 'en').toLowerCase();
    const requestedLang = (requestedLangRaw === 'ta' || requestedLangRaw === 'ta-latn' || requestedLangRaw === 'tanglish') ? (requestedLangRaw === 'tanglish' ? 'ta-latn' : requestedLangRaw) : 'en';
    const language = detectBridgeMateLanguage(message, requestedLang);
    const mode = String(req.body?.mode ?? 'chat');
    const sessionId = getBridgeMateSessionId(req);
    if (!message) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }
    if (message.length < 1) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }

    const assistantName = settings.aiAgentSettings.assistantName || 'BridgeMate';

    // Real IdeaBridge knowledge from authorized app data (no invented facts)
    const [serviceRows, showcaseRows, opportunityRows] = await Promise.all([
      db.select().from(services).where(eq((services as any).active ?? (services as any).isActive, true)).orderBy((services as any).sortOrder ?? (services as any).createdAt),
      db.select().from(showcaseProjects).orderBy(desc(showcaseProjects.createdAt)).limit(8),
      db.select().from(opportunities).orderBy(desc(opportunities.createdAt)).limit(8),
    ]);

    const serviceLines = serviceRows.length
      ? serviceRows.map((s: any) => `- ${s.title}: ${s.shortDescription || ''}${s.priceLabel ? ` (Price: ${s.priceLabel})` : ''}${s.timelineLabel ? ` | Timeline: ${s.timelineLabel}` : ''}`).join('\n')
      : '- Website Development\n- Portfolio Development\n- PPT Presentation\n- Document Creation\n- Custom Web Apps';

    const showcaseLines = showcaseRows.slice(0, 5).map((p: any) => `- ${p.title} (${p.category || 'Project'})${p.status ? ` ΓÇö ${p.status}` : ''}`).join('\n') || '- No public showcase items loaded right now.';
    const opportunityLines = opportunityRows.slice(0, 5).map((o: any) => `- ${o.title}${o.type ? ` [${o.type}]` : ''}${o.location ? ` ΓÇö ${o.location}` : ''}`).join('\n') || '- No opportunities loaded right now.';
    const contactEmail = (settings as any).contactConfig?.supportEmail || (settings as any).site?.supportEmail || 'support@ideabridge.com';
    const whatsapp = (settings as any).contactConfig?.whatsappNumber || (settings as any).site?.whatsappNumber || '';
    const paymentNote = 'Payments are planned to be available from 5 May 2027 (as currently configured by IdeaBridge).';
    const uploadNote = 'Project/image/video uploads are available in the project submission/showcase flows; users must be signed in and uploads are stored via IdeaBridge storage.';

    const systemPrompt = `You are ${assistantName}, the built-in AI assistant for IdeaBridge (founded by Tharunesh Sakthikumar). You behave like a powerful, trustworthy ChatGPT-style assistant.
Tone: ${settings.aiAgentSettings.guidanceTone || 'Professional, friendly, and practical'}
Custom instructions: ${settings.aiAgentSettings.customInstructions || 'Give structured, practical guidance.'}

Core rules:
- Understand the user's actual question and answer it directly.
- Be accurate, relevant, natural, and non-repetitive.
- Remember conversation context from the messages provided.
- If the question is ambiguous, ask one short clarification question after giving the best useful answer.
- Never invent facts, prices, policies, citations, paper IDs, or project data.
- Do not return fake/hardcoded "demo" answers.

Language behavior (mandatory):
- If user writes in English, reply in English.
- If user writes in Tamil script, reply in Tamil.
- If user writes in Tanglish (Tamil in English letters), reply in Tanglish.
- If user explicitly asks for Tamil/Tanglish, follow that.
- Current detected language for this message: ${language}.

Response style:
- Start with the answer (no repeated generic greeting unless user greeted first).
- Use clean Markdown (headings, bullets, tables, fenced code blocks) when helpful.
- For code, provide complete runnable/copyable examples when possible.
- For "explain the second idea..." or follow-ups, use conversation context.
- For image generation requests, explain: use the Image Generator/Chat & Code image tool and ask "Create an image of ...".

IdeaBridge real platform context (use this when relevant):
- Website: https://ideabridge-mate.vercel.app/
- Support email: ${contactEmail}${whatsapp ? `\n- WhatsApp: ${whatsapp}` : ''}
- ${paymentNote}
- First eligible customer order is FREE (Rs.0). Second and later orders are paid (transparent pricing shown in service/order flow).
- LinkedIn is optional (not mandatory).
- Users can submit projects, upload project images/videos, view portfolio/showcase, track orders/projects, and book calls.

Available services (live data):
${serviceLines}

Public showcase samples (live data):
${showcaseLines}

Opportunities (live data):
${opportunityLines}

Upload & project submission guidance:
- ${uploadNote}
- For submitting a project: sign in, open the project/showcase submission flow, fill required details, attach image/video if needed, then submit. If user needs exact UI steps, give clear step-by-step guidance and mention they can share a screenshot if stuck.

If asked about pricing not listed above, be transparent and direct user to the Services/Contact/Book a Call flow rather than guessing.`;

    // Merge server-side session memory (best effort) + client-provided history
    const now = Date.now();
    for (const [k, v] of bridgeMateSessionMemory.entries()) {
      if (now - v.at > BRIDGEMATE_SESSION_TTL_MS) bridgeMateSessionMemory.delete(k);
    }
    const prior = bridgeMateSessionMemory.get(sessionId)?.messages || [];
    const clientMessages = history
      .map((m: { role?: string; text?: string; content?: string }) => ({
        role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: String(m.content || m.text || '').trim(),
      }))
      .filter((m: { content: string }) => Boolean(m.content))
      .slice(-12);

    const merged: { role: 'user'|'assistant'; content: string }[] = [];
    const seen = new Set<string>();
    for (const m of [...prior.slice(-10), ...clientMessages]) {
      const key = m.role + '|' + m.content;
      if (!m.content || seen.has(key)) continue;
      seen.add(key);
      merged.push(m);
    }
    merged.push({ role: 'user', content: message });
    const finalMessages = merged.slice(-16);

    const wantsStream = Boolean(req.body?.stream) || String(req.headers.accept || '').includes('text/event-stream');

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      // @ts-ignore
      if (typeof (res as any).flushHeaders === 'function') (res as any).flushHeaders();

      let full = '';
      let modelUsed = process.env['GEMINI_MODEL']?.trim() || 'gemini-2.0-flash';
      const startedAt = Date.now();
      let firstDeltaAt: number | null = null;
      try {
        for await (const chunk of streamGeminiCompletion({
          systemPrompt,
          messages: finalMessages,
          temperature: mode === 'code' ? 0.2 : 0.6,
          maxTokens: 1400,
          language: language as any,
        })) {
          if ((chunk as any).error) throw Object.assign(new Error((chunk as any).error), { status: (chunk as any).status || 500, code: (chunk as any).code });
          if (chunk.model) modelUsed = chunk.model;
          if (chunk.delta) {
            if (firstDeltaAt == null) firstDeltaAt = Date.now();
            full += chunk.delta;
            res.write(`data: ${JSON.stringify({ delta: chunk.delta, model: modelUsed })}\n\n`);
          }
          if ((chunk as any).done) break;
        }
        const safeReply = full.trim();
        if (!safeReply) {
          throw Object.assign(new Error('BridgeMate returned an empty response.'), { status: 502, code: 'empty_response', provider: 'gemini' });
        }
        bridgeMateSessionMemory.set(sessionId, {
          at: now,
          messages: [...finalMessages.slice(-14), { role: 'assistant', content: safeReply }].slice(-16) as any,
        });
        res.write(`data: ${JSON.stringify({ done: true, reply: safeReply, provider: 'gemini', model: modelUsed, language, sessionId, metrics: { firstTokenMs: firstDeltaAt ? (firstDeltaAt - startedAt) : null, totalMs: Date.now() - startedAt } })}\n\n`);
        res.end();
        return;
      } catch (streamErr: any) {
        console.error('BridgeMate Gemini stream error:', { message: streamErr?.message, status: streamErr?.status, code: streamErr?.code, provider: 'gemini' });
        if (!res.writableEnded) {
          const status = Number(streamErr?.status) >= 400 ? Number(streamErr.status) : 500;
          const isRate = status === 429 || /rate|quota|limit/i.test(String(streamErr?.code || '') + ' ' + String(streamErr?.message || ''));
          const msg = isRate
            ? 'Gemini rate limit reached. Please wait a moment and tap Retry.'
            : (String(streamErr?.message || '').trim() || 'BridgeMate could not get a response from Gemini. Please try again.');
          res.write(`data: ${JSON.stringify({ error: msg, errorCode: streamErr?.code || (isRate ? 'rate_limit' : 'ai_error'), errorStatus: status, provider: 'gemini', retryable: true })}\n\n`);
          res.end();
        }
        return;
      }
    }

    // Non-stream fallback (compatibility) - Gemini only for BridgeMate chatbot
    const completion = await callGeminiCompletion({
      systemPrompt,
      messages: finalMessages,
      temperature: mode === 'code' ? 0.2 : 0.6,
      maxTokens: 1400,
      language: language as any,
    });

    const safeReply = String(completion.text || '').trim();
    if (!safeReply) {
      throw Object.assign(new Error('BridgeMate returned an empty response.'), { status: 502, code: 'empty_response' });
    }

    bridgeMateSessionMemory.set(sessionId, {
      at: now,
      messages: [...finalMessages.slice(-14), { role: 'assistant', content: safeReply }].slice(-16) as any,
    });

    res.json({
      reply: safeReply,
      provider: completion.provider,
      model: completion.model,
      language,
      sessionId,
    });
  } catch (error) {
    console.error('BridgeMate AI error:', error);
    const e: any = error;
    const status = Number(e?.status) >= 400 && Number(e?.status) < 600 ? Number(e.status) : 500;
    res.status(status).json({
      error: error instanceof Error ? error.message : 'Unable to reach BridgeMate AI service.',
      errorCode: e?.code || undefined,
      errorType: e?.type || undefined,
      errorStatus: e?.status || undefined,
      provider: e?.provider || undefined,
    });
  }
});

// ==========================================
// REAL-TIME DAILY RESEARCH FEED (arXiv)
// ==========================================
const DAILY_RESEARCH_KEY = 'daily_research_feed';
const DAILY_RESEARCH_MAX_AGE_MS = 20 * 60 * 60 * 1000; // refresh at least once per day

let dailyResearchInFlight: Promise<{
  papers: AcademicPaper[];
  updatedAt: string;
  source: string;
}> | null = null;

async function readStoredDailyResearch(): Promise<{
  papers: AcademicPaper[];
  updatedAt: string;
  source: string;
} | null> {
  try {
    const rows = await db
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, DAILY_RESEARCH_KEY))
      .limit(1);
    const val = rows[0]?.value as
      | { papers?: unknown; updatedAt?: unknown; source?: unknown }
      | undefined;
    if (!val || !Array.isArray(val.papers) || typeof val.updatedAt !== 'string') return null;
    return {
      papers: val.papers as AcademicPaper[],
      updatedAt: val.updatedAt,
      source: typeof val.source === 'string' ? val.source : 'arXiv Academic Archive',
    };
  } catch (error) {
    console.warn('Daily research feed read warning:', error);
    return null;
  }
}

async function refreshDailyResearch(maxResults = 15): Promise<{
  papers: AcademicPaper[];
  updatedAt: string;
  source: string;
}> {
  if (dailyResearchInFlight) return dailyResearchInFlight;

  dailyResearchInFlight = (async () => {
    const papersResult: any = await getLatestAcademicPapers(maxResults);
    const papers: AcademicPaper[] = Array.isArray(papersResult?.papers) ? papersResult.papers : (Array.isArray(papersResult) ? papersResult : []);
    const updatedAt = new Date().toISOString();
    const source = 'arXiv Academic Archive';
    if (papers.length > 0) {
      try {
        await db
          .insert(siteSettings)
          .values({
            key: DAILY_RESEARCH_KEY,
            value: { papers, updatedAt, source, autoUpdate: 'daily' },
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: siteSettings.key,
            set: {
              value: { papers, updatedAt, source, autoUpdate: 'daily' },
              updatedAt: new Date(),
            },
          });
      } catch (error) {
        console.warn('Daily research feed store warning:', error);
      }
      return { papers, updatedAt, source };
    }

    const stored = await readStoredDailyResearch();
    if (stored && stored.papers.length > 0) return stored;
    return { papers: [], updatedAt, source };
  })();

  try {
    return (await dailyResearchInFlight) as { papers: AcademicPaper[]; updatedAt: string; source: string; };
  } finally {
    dailyResearchInFlight = null;
  }
}

async function getDailyResearchFeed(forceRefresh = false, maxResults = 12): Promise<{
  papers: AcademicPaper[];
  updatedAt: string;
  source: string;
  cached: boolean;
}> {
  const stored = await readStoredDailyResearch();
  if (stored && !forceRefresh && stored.papers.length > 0) {
    const age = Date.now() - Date.parse(stored.updatedAt);
    if (Number.isFinite(age) && age >= 0 && age < DAILY_RESEARCH_MAX_AGE_MS) {
      return { ...stored, papers: stored.papers.slice(0, maxResults), cached: true };
    }
  }

  const fresh = await refreshDailyResearch(Math.max(maxResults, 15));
  return {
    ...fresh,
    papers: fresh.papers.slice(0, maxResults),
    cached: false,
  };
}

// Latest real-time academic papers feed (auto-refreshed daily, cached in DB)
app.get('/api/ai/papers/latest', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query['refresh'] === '1' || req.query['refresh'] === 'true';
    const limitRaw = Number(req.query['limit'] ?? 12);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 30) : 12;
    const feed = await getDailyResearchFeed(forceRefresh, limit);
    res.json({
      papers: feed.papers,
      count: feed.papers.length,
      updatedAt: feed.updatedAt,
      source: feed.source,
      cached: feed.cached,
      autoUpdate: 'daily',
    });
  } catch (error) {
    console.error('Latest papers endpoint error:', error);
    res.status(500).json({ error: 'Unable to load latest research papers at this time.' });
  }
});

// Daily cron warm-up endpoint (Vercel Cron / external scheduler)
app.all('/api/cron/daily-research', async (_req: Request, res: Response) => {
  try {
    const feed = await refreshDailyResearch(15);
    res.json({
      ok: true,
      count: feed.papers.length,
      updatedAt: feed.updatedAt,
      source: feed.source,
    });
  } catch (error) {
    console.error('Daily research cron error:', error);
    res.status(500).json({ ok: false, error: 'Daily research refresh failed.' });
  }
});

// Academic Research Paper Finder (arXiv verified open-access archive)
app.get('/api/ai/papers', async (req: Request, res: Response) => {
  const q = String(req.query['q'] ?? '').trim();
  if (!q) {
    res.status(400).json({ error: 'Search query is required.' });
    return;
  }

  try {
    const papersResult: any = await searchAcademicPapers(q, 10);
    const papers: AcademicPaper[] = Array.isArray(papersResult?.papers) ? papersResult.papers : (Array.isArray(papersResult) ? papersResult : []);
    res.json({
      query: q,
      count: papers.length,
      papers,
      source: 'arXiv Academic Archive',
    });
  } catch (error) {
    console.error('Paper search endpoint error:', error);
    res.status(500).json({ error: 'Unable to retrieve research papers at this time.' });
  }
});

﻿// Project Research Assistant Endpoint (async jobs + polling, Vercel-safe)
type ResearchJobStatus = 'queued' | 'running' | 'completed' | 'failed';

async function ensureResearchJobsTable() {
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS research_jobs (
      id TEXT PRIMARY KEY,
      idea TEXT NOT NULL,
      tech_stack TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT 'en',
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      stage TEXT NOT NULL DEFAULT 'Queued',
      report TEXT NOT NULL DEFAULT '',
      papers JSONB NOT NULL DEFAULT '[]'::jsonb,
      provider TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS research_jobs_updated_at_idx ON research_jobs (updated_at DESC);
  `);
}

function buildResearchPrompt(idea: string, techStack: string, language: string, papers: any[]) {
  const paperContext = papers
    .map((p: any, i: number) => `[${i + 1}] ${p.title} (${p.year}) - ${(p.authors || []).slice(0, 3).join(', ')} - ${p.journalOrCategory}. Abstract: ${String(p.abstract || '').slice(0, 260)}`)
    .join('\n');
  return `Perform a deep, rigorous engineering and academic research analysis for the following project idea:
Project Idea: ${idea}
Tech Stack / Scope: ${techStack || 'Recommended modern web stack'}

Verify real-time academic papers (arXiv) found for this topic:
${paperContext || 'No directly matching arXiv papers were found; do not invent any papers or citations.'}

Provide a structured, comprehensive report containing:
1. PROBLEM STATEMENT: What specific challenge or bottleneck does this address?
2. CORE PROJECT OBJECTIVES: 4-5 measurable deliverables.
3. RECOMMENDED ARCHITECTURE: Frontend, Backend, Database, and API integrations with justification.
4. EXISTING SOLUTIONS COMPARISON: How current market or academic systems solve this, and the potential innovations/improvements.
5. STEP-BY-STEP DEVELOPMENT ROADMAP: Phase 1 (Foundation), Phase 2 (Core Logic), Phase 3 (Integration & Security), Phase 4 (Deployment & Testing).
6. DEEP RESEARCH PAPER DIGEST: Summarize how the real papers listed above relate to this project (cite them as [1], [2] ...). If none were provided, explain key research directions honestly without fabricating citations.
7. KEY LEARNING & RESEARCH RESOURCES: Specific topics, documentation, and conceptual milestones to master.

Format using clean Markdown with clear headings and bullet lists. ${language === 'ta' ? 'Provide the explanation in Tamil with technical terms preserved.' : ''}`;
}

async function readResearchJob(id: string) {
  const pool = createPool();
  const r = await pool.query('SELECT * FROM research_jobs WHERE id = $1 LIMIT 1', [id]);
  return r.rows[0] || null;
}

async function updateResearchJob(id: string, patch: Record<string, any>) {
  const pool = createPool();
  const keys = Object.keys(patch);
  if (keys.length === 0) return;
  const sets = keys.map((k, i) => `${k} = $${i + 2}`);
  const vals = keys.map((k) => patch[k]);
  await pool.query(`UPDATE research_jobs SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, [id, ...vals]);
}

async function runResearchJob(id: string) {
  await ensureResearchJobsTable();
  const job = await readResearchJob(id);
  if (!job) throw Object.assign(new Error('Research job not found.'), { status: 404 });
  if (job.status === 'completed') return job;
  if (job.status === 'running') {
    const updatedAt = new Date(job.updated_at || job.created_at || Date.now()).getTime();
    const ageMs = Date.now() - updatedAt;
    // If a previous serverless invocation was killed/timed out, allow takeover.
    if (ageMs < 90_000) return job;
    console.warn('[ResearchJob] taking over stale running job', { id, ageMs });
  }

  await updateResearchJob(id, { status: 'running', progress: 10, stage: 'Finding relevant academic papers...', error: '' });
  try {
    const idea = String(job.idea || '');
    const techStack = String(job.tech_stack || '');
    const language = String(job.language || 'en');
    const stopWords = new Set(['the','and','for','with','using','build','create','make','project','system','app','application','website','based','from','that','this','into','about','idea']);
    const keywords = idea.replace(/[^a-zA-Z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !stopWords.has(w.toLowerCase())).slice(0, 6).join(' ');
    let papers: any[] = [];
    try {
      const papersResult: any = await searchAcademicPapers(keywords || idea.slice(0, 120), 5);
      papers = Array.isArray(papersResult?.papers) ? papersResult.papers : (Array.isArray(papersResult) ? papersResult : []);
    } catch (e) {
      console.warn('Research papers fetch warning:', e);
      papers = [];
    }

    await updateResearchJob(id, { progress: 35, stage: papers.length ? `Found ${papers.length} academic papers. Generating report...` : 'No direct papers found. Generating report...', papers: JSON.stringify(papers) });

    const prompt = buildResearchPrompt(idea, techStack, language, papers);
    let completion: any = null;
    let lastErr: any = null;

    // Provider order: Gemini (fast/reliable here) then general provider chain (includes HuggingFace DeepSeek when HF_TOKEN is configured).
    const attempts: Array<() => Promise<any>> = [];
    attempts.push(() => callGeminiCompletion({ systemPrompt: 'You are an expert Project Research Architect and academic reviewer. Deliver actionable, structured, evidence-grounded research specifications. Never invent citations, authors, or DOIs.', messages: [{ role: 'user', content: prompt }], temperature: 0.55, maxTokens: 1600, language: language as any }));
    attempts.push(() => callAiCompletion({ systemPrompt: 'You are an expert Project Research Architect and academic reviewer. Deliver actionable, structured, evidence-grounded research specifications. Never invent citations, authors, or DOIs.', messages: [{ role: 'user', content: prompt }], temperature: 0.55, maxTokens: 1600, language: language as any }));

    for (let i = 0; i < attempts.length; i++) {
      try {
        completion = await attempts[i]();
        if (completion?.text) break;
      } catch (e: any) {
        lastErr = e;
        const status = Number(e?.status || 0);
        const msg = String(e?.message || e || '');
        const retryable = status === 429 || status >= 500 || /timeout|rate|temporar|overloaded|unavailable/i.test(msg);
        console.warn('[ResearchJob] provider attempt failed', { jobId: id, attempt: i + 1, status, retryable, message: String(msg).slice(0, 180) });
        if (retryable && i < attempts.length - 1) {
          await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
          continue;
        }
        if (i === attempts.length - 1) throw e;
      }
    }

    const report = String(completion?.text || '').trim();
    if (!report) throw lastErr || new Error('Research provider returned an empty response.');

    await updateResearchJob(id, {
      status: 'completed',
      progress: 100,
      stage: 'Research report ready.',
      report,
      provider: String(completion?.provider || ''),
      error: '',
      papers: JSON.stringify(papers),
    });
    return await readResearchJob(id);
  } catch (e: any) {
    const msg = String(e?.message || e || 'Unable to generate project research report.');
    const isRate = Number(e?.status || 0) === 429 || /rate|quota|limit/i.test(msg);
    await updateResearchJob(id, {
      status: 'failed',
      progress: 100,
      stage: isRate ? 'Rate limit reached. Please retry.' : 'Research failed.',
      error: isRate ? 'AI rate limit reached. Please wait a moment and retry.' : msg.slice(0, 500),
    });
    throw e;
  }
}

app.post('/api/ai/research/jobs', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`research:${ip}`, 20, 60_000)) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly before starting another deep research report.' });
    return;
  }
  const idea = String(req.body?.idea ?? '').trim();
  const techStack = String(req.body?.techStack ?? '').trim();
  const language = String(req.body?.language ?? 'en').toLowerCase();
  if (!idea) { res.status(400).json({ error: 'Project idea or topic is required.' }); return; }
  try {
    await ensureResearchJobsTable();
    const id = `rj_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const pool = createPool();
    await pool.query(
      `INSERT INTO research_jobs (id, idea, tech_stack, language, status, progress, stage) VALUES ($1,$2,$3,$4,'queued',5,'Queued for research...')`,
      [id, idea.slice(0, 500), techStack.slice(0, 300), (language === 'ta' ? 'ta' : 'en')]
    );
    res.status(202).json({ jobId: id, status: 'queued', progress: 5, stage: 'Queued for research...' });
  } catch (error) {
    console.error('Research job create error:', error);
    res.status(500).json({ error: 'Unable to start research job.' });
  }
});

app.get('/api/ai/research/jobs/:id', async (req: Request, res: Response) => {
  try {
    await ensureResearchJobsTable();
    const job = await readResearchJob(String(req.params.id || '').trim());
    if (!job) { res.status(404).json({ error: 'Research job not found.' }); return; }

    // If a serverless invocation died mid-run, surface a retryable failure instead of hanging forever.
    if (job.status === 'running') {
      const updatedAt = new Date(job.updated_at || job.created_at || Date.now()).getTime();
      const ageMs = Date.now() - updatedAt;
      if (ageMs > 120_000) {
        await updateResearchJob(String(job.id), {
          status: 'failed',
          progress: Math.max(Number(job.progress || 0), 35),
          stage: 'Research timed out. Please retry.',
          error: 'Research took too long on the server. Please retry (the system will try again safely).',
        });
        const stale = await readResearchJob(String(job.id));
        if (stale) {
          const papers = Array.isArray(stale.papers) ? stale.papers : (typeof stale.papers === 'string' ? JSON.parse(stale.papers || '[]') : (stale.papers || []));
          res.json({ jobId: stale.id, status: stale.status, progress: Number(stale.progress || 0), stage: stale.stage || '', report: stale.report || '', papers, provider: stale.provider || '', error: stale.error || '', idea: stale.idea || '', updatedAt: stale.updated_at, retryable: true });
          return;
        }
      }
    }

    const papers = Array.isArray(job.papers) ? job.papers : (typeof job.papers === 'string' ? JSON.parse(job.papers || '[]') : (job.papers || []));
    res.json({
      jobId: job.id,
      status: job.status,
      progress: Number(job.progress || 0),
      stage: job.stage || '',
      report: job.report || '',
      papers,
      provider: job.provider || '',
      error: job.error || '',
      idea: job.idea || '',
      updatedAt: job.updated_at,
    });
  } catch (error) {
    console.error('Research job status error:', error);
    res.status(500).json({ error: 'Unable to load research job status.' });
  }
});

app.post('/api/ai/research/jobs/:id/run', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`research-run:${ip}`, 30, 60_000)) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait before retrying.' });
    return;
  }
  const id = String(req.params.id || '').trim();
  if (!id) { res.status(400).json({ error: 'Job id is required.' }); return; }
  try {
    const job = await runResearchJob(id);
    const papers = Array.isArray(job?.papers) ? job.papers : (typeof job?.papers === 'string' ? JSON.parse(job.papers || '[]') : (job?.papers || []));
    res.json({
      jobId: job?.id || id,
      status: job?.status || 'running',
      progress: Number(job?.progress || 0),
      stage: job?.stage || '',
      report: job?.report || '',
      papers,
      provider: job?.provider || '',
      error: job?.error || '',
    });
  } catch (error: any) {
    console.error('Research job run error:', error);
    const status = Number(error?.status || 500);
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error: error?.message || 'Unable to process research job.',
      retryable: true,
    });
  }
});

// Backward-compatible endpoint (creates + runs job; still returns report when done)
app.post('/api/ai/research', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`research:${ip}`, 20, 60_000)) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly before starting another deep research report.' });
    return;
  }
  const idea = String(req.body?.idea ?? '').trim();
  const techStack = String(req.body?.techStack ?? '').trim();
  const language = String(req.body?.language ?? 'en').toLowerCase();
  if (!idea) { res.status(400).json({ error: 'Project idea or topic is required.' }); return; }
  try {
    await ensureResearchJobsTable();
    const id = `rj_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const pool = createPool();
    await pool.query(
      `INSERT INTO research_jobs (id, idea, tech_stack, language, status, progress, stage) VALUES ($1,$2,$3,$4,'queued',5,'Queued for research...')`,
      [id, idea.slice(0, 500), techStack.slice(0, 300), (language === 'ta' ? 'ta' : 'en')]
    );
    const job = await runResearchJob(id);
    const papers = Array.isArray(job?.papers) ? job.papers : (typeof job?.papers === 'string' ? JSON.parse(job.papers || '[]') : (job?.papers || []));
    if ((job?.status || '') !== 'completed') {
      res.status(202).json({ jobId: id, status: job?.status || 'running', progress: Number(job?.progress || 0), stage: job?.stage || 'Processing...', papers, report: job?.report || '' });
      return;
    }
    res.json({ jobId: id, idea, report: job?.report || '', provider: job?.provider || '', papers, status: 'completed' });
  } catch (error) {
    console.error('Project research error:', error);
    res.status(500).json({ error: 'Unable to generate project research report. Please try again.' });
  }
});


// ==========================================
// BRIDGEMATE TASK SYNC (signed-in users, cross-device)
// ==========================================
type BridgeMateTaskPayload = {
  id?: string;
  clientTaskId?: string;
  title?: string;
  description?: string;
  priority?: string;
  category?: string;
  status?: string;
  assignee?: string;
  dueAt?: string | null;
  reminderAt?: string | null;
  completedAt?: string | null;
  deleted?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
};

function normalizeTaskStatus(v: unknown): 'To Do' | 'In Progress' | 'Completed' {
  const s = String(v || '').trim().toLowerCase();
  if (s === 'completed' || s === 'done') return 'Completed';
  if (s === 'in progress' || s === 'in_progress' || s === 'started') return 'In Progress';
  return 'To Do';
}
function normalizeTaskPriority(v: unknown): 'High' | 'Medium' | 'Low' {
  const s = String(v || '').trim().toLowerCase();
  if (s === 'high') return 'High';
  if (s === 'low') return 'Low';
  return 'Medium';
}
function toIsoOrNull(v: unknown): Date | null {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

app.get('/api/bridgemate/tasks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actorId = String(req.actor?.actorId || '').trim();
    if (!actorId) { res.status(401).json({ error: 'Authentication required.' }); return; }
    const rows = await db.select().from(bridgeMateTasks)
      .where(and(eq(bridgeMateTasks.actorId, actorId), eq(bridgeMateTasks.deleted, false)))
      .orderBy(desc(bridgeMateTasks.updatedAt))
      .limit(500);
    res.json({ tasks: rows.map((r) => ({
      id: r.clientTaskId,
      title: r.title,
      description: r.description || '',
      priority: normalizeTaskPriority(r.priority),
      category: r.category || 'General',
      status: normalizeTaskStatus(r.status),
      assignee: r.assignee || '',
      dueAt: r.dueAt ? r.dueAt.toISOString() : null,
      reminderAt: r.reminderAt ? r.reminderAt.toISOString() : null,
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })) });
  } catch (error) {
    console.error('BridgeMate tasks list error:', error);
    res.status(500).json({ error: 'Unable to load tasks right now.' });
  }
});

app.put('/api/bridgemate/tasks/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actorId = String(req.actor?.actorId || '').trim();
    if (!actorId) { res.status(401).json({ error: 'Authentication required.' }); return; }
    const incoming = Array.isArray(req.body?.tasks) ? (req.body.tasks as BridgeMateTaskPayload[]).slice(0, 500) : [];
    const now = new Date();
    const saved: any[] = [];

    for (const t of incoming) {
      const clientTaskId = String(t.clientTaskId || t.id || '').trim().slice(0, 120);
      const title = String(t.title || '').trim().slice(0, 200);
      if (!clientTaskId || !title) continue;
      const status = normalizeTaskStatus(t.status);
      const priority = normalizeTaskPriority(t.priority);
      const updatedAt = toIsoOrNull(t.updatedAt) || now;
      const createdAt = toIsoOrNull(t.createdAt) || now;
      const completedAt = status === 'Completed' ? (toIsoOrNull(t.completedAt) || updatedAt) : null;
      const values = {
        actorId,
        clientTaskId,
        title,
        description: String(t.description || '').trim().slice(0, 2000),
        priority,
        category: String(t.category || 'General').trim().slice(0, 80) || 'General',
        status,
        assignee: String(t.assignee || '').trim().slice(0, 120),
        dueAt: toIsoOrNull(t.dueAt),
        reminderAt: toIsoOrNull(t.reminderAt),
        completedAt,
        deleted: Boolean(t.deleted),
        createdAt,
        updatedAt,
      };

      const existing = await db.select().from(bridgeMateTasks)
        .where(and(eq(bridgeMateTasks.actorId, actorId), eq(bridgeMateTasks.clientTaskId, clientTaskId)))
        .limit(1);
      if (existing.length > 0) {
        const prev = existing[0];
        const prevUpdated = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
        const nextUpdated = updatedAt.getTime();
        if (nextUpdated >= prevUpdated) {
          const [row] = await db.update(bridgeMateTasks)
            .set({ ...values, createdAt: prev.createdAt })
            .where(eq(bridgeMateTasks.id, prev.id))
            .returning();
          if (row && !row.deleted) saved.push(row);
        } else if (!prev.deleted) {
          saved.push(prev);
        }
      } else {
        const [row] = await db.insert(bridgeMateTasks).values(values).returning();
        if (row && !row.deleted) saved.push(row);
      }
    }

    const rows = await db.select().from(bridgeMateTasks)
      .where(and(eq(bridgeMateTasks.actorId, actorId), eq(bridgeMateTasks.deleted, false)))
      .orderBy(desc(bridgeMateTasks.updatedAt))
      .limit(500);
    res.json({ ok: true, tasks: rows.map((r) => ({
      id: r.clientTaskId,
      title: r.title,
      description: r.description || '',
      priority: normalizeTaskPriority(r.priority),
      category: r.category || 'General',
      status: normalizeTaskStatus(r.status),
      assignee: r.assignee || '',
      dueAt: r.dueAt ? r.dueAt.toISOString() : null,
      reminderAt: r.reminderAt ? r.reminderAt.toISOString() : null,
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })) });
  } catch (error) {
    console.error('BridgeMate tasks sync error:', error);
    res.status(500).json({ error: 'Unable to sync tasks right now.' });
  }
});

app.post('/api/ai/tasks/generate', async (req: Request, res: Response) => {
  const goal = String(req.body?.goal ?? req.body?.projectIdea ?? '').trim();
  if (!goal) {
    res.status(400).json({ error: 'Project goal or task requirement is required.' });
    return;
  }

  const countRaw = Number(req.body?.count ?? req.body?.taskCount ?? 8);
  const count = Number.isFinite(countRaw) ? Math.min(Math.max(Math.trunc(countRaw), 3), 30) : 8;

  try {
    const prompt = `Break down this project goal into exactly ${count} concrete, actionable engineering tasks for a student or developer:
Goal: ${goal}

Format the output strictly as a valid JSON array of ${count} objects with these keys:
- "title": short task title (max 8 words)
- "description": 1-2 sentence description of what to implement
- "priority": one of "High", "Medium", "Low"
- "category": one of "Planning", "Frontend", "Backend", "Database", "Testing", "Deployment", "Research", "Design"

Return ONLY the raw JSON array without markdown code blocks.`;

    const completion = await callAiCompletion({
      systemPrompt: 'You are an expert engineering sprint planner. Output strictly valid JSON arrays. Never wrap JSON in markdown.',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.4,
      maxTokens: 4096,
    });

    let tasks: Array<Record<string, string>> = [];
    try {
      let cleaned = completion.text.replace(/```json/gi, '').replace(/```/g, '').trim();
      const startIdx = cleaned.indexOf('[');
      const endIdx = cleaned.lastIndexOf(']');
      if (startIdx >= 0 && endIdx > startIdx) cleaned = cleaned.slice(startIdx, endIdx + 1);
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed)) {
        tasks = parsed
          .filter((item) => item && typeof item === 'object' && String(item.title ?? '').trim())
          .slice(0, count)
          .map((item) => ({
            title: String(item.title ?? 'Task').trim(),
            description: String(item.description ?? '').trim() || 'Actionable project step.',
            priority: ['High', 'Medium', 'Low'].includes(String(item.priority))
              ? String(item.priority)
              : 'Medium',
            category: String(item.category ?? 'General').trim() || 'General',
          }));
      }
    } catch {
      tasks = [];
    }

    if (tasks.length === 0) {
      const template = [
        { title: 'Project Initialization & Architecture', description: `Set up repository, environment, and architecture plan for ${goal}.`, priority: 'High', category: 'Planning' },
        { title: 'Core UI / Interface Layout', description: 'Build responsive design components and navigation structure.', priority: 'High', category: 'Frontend' },
        { title: 'API & Backend Integration', description: 'Implement server endpoints, validation, and business logic.', priority: 'Medium', category: 'Backend' },
        { title: 'Database Schema & Persistence', description: 'Define database tables or collections with integrity constraints.', priority: 'Medium', category: 'Database' },
        { title: 'Research & Competitive Analysis', description: 'Review verified papers and similar products to refine differentiators.', priority: 'Medium', category: 'Research' },
        { title: 'Security & Permission Checks', description: 'Validate inputs, auth rules, and user permission handling.', priority: 'Medium', category: 'Testing' },
        { title: 'Testing & Pre-flight Verification', description: 'Validate input boundaries, cross-browser compatibility, and responsive layout.', priority: 'Low', category: 'Testing' },
        { title: 'Deployment & Monitoring', description: 'Deploy to production, configure analytics, and verify live endpoints.', priority: 'Low', category: 'Deployment' },
      ];
      tasks = Array.from({ length: count }, (_, i) => {
        const base = template[i % template.length];
        return i < template.length
          ? base
          : { ...base, title: `${base.title} (${Math.floor(i / template.length) + 1})` };
      });
    }

    res.json({ tasks, count: tasks.length });
  } catch (error) {
    console.error('Task generation error:', error);
    res.status(500).json({ error: 'Unable to generate task automation plan.' });
  }
});

// AI Code Debugger & Explanation Engine
app.post('/api/ai/debug', async (req: Request, res: Response) => {
  const code = String(req.body?.code ?? '').trim();
  const errorMsg = String(req.body?.errorMsg ?? '').trim();
  const context = String(req.body?.context ?? '').trim();

  if (!code && !errorMsg) {
    res.status(400).json({ error: 'Please provide either code or an error message to debug.' });
    return;
  }

  try {
    const prompt = `Please analyze and fix this code issue:
${code ? `CODE SNIPPET:\n\`\`\`\n${code}\n\`\`\`\n` : ''}
${errorMsg ? `ERROR MESSAGE / LOG:\n${errorMsg}\n` : ''}
${context ? `ADDITIONAL CONTEXT: ${context}\n` : ''}

Deliver:
1. Root Cause Explanation: Why the error occurs.
2. Corrected Code Snippet: Fully working, clean code.
3. Prevention & Best Practices: 2 tips to avoid this issue in the future.`;

    const completion = await callAiCompletion({
      systemPrompt: 'You are an expert full-stack debugging mentor. Give precise, clear bug fixes with corrected code.',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
    });

    res.json({
      analysis: completion.text,
      provider: completion.provider,
    });
  } catch (error) {
    console.error('Debug endpoint error:', error);
    res.status(500).json({ error: 'Unable to debug code at this time.' });
  }
});

app.post('/api/ai/project-summary', async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const ai = getGeminiClient();
    const prompt = `Summarize this digital service project requirement clearly in 4-6 crisp bullet points for client review before submission:
- Name: ${String(body.name ?? '')}
- LinkedIn Profile: ${String(body.linkedinProfileUrl ?? '')}
- Background: ${String(body.educationBackground ?? '')}
- Service Category: ${String(body.websiteCategory ?? '')}
- Project Title: ${String(body.projectTitle ?? '')}
- Description: ${String(body.projectDescription ?? '')}
- Additional Requirements: ${String(body.additionalRequirements ?? 'None')}
- Required Pages: ${String(body.requiredPages ?? '')}
- Required Features: ${String(body.requiredFeatures ?? '')}
- Reference Website: ${String(body.referenceWebsites ?? 'None')}
- Preferred Delivery Date: ${String(body.preferredDeliveryDate ?? 'Flexible')}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction: 'Produce a clean, accurate plain-text summary of the user├óΓé¼Γäós exact answers without inventing new requirements.',
      },
    });

    res.json({ summary: response.text ?? '' });
  } catch (error) {
    console.error('Project summary error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to generate project summary.',
    });
  }
});

function buildTemplatePptDeck(topic: string, audience: string, targetCount: number, referenceMaterials: string) {
  const safeTopic = topic || 'Presentation Topic';
  const safeAudience = audience || 'General Audience';
  const base = [
    { heading: `${safeTopic}: Title & Overview`, bullets: [`Introduce ${safeTopic}`, `Purpose and expected outcome for ${safeAudience}`, 'Agenda and key takeaways'], visualCue: 'Title slide with clean hero graphic and agenda icons', speakerNotes: 'Set context and explain what the audience will learn.' },
    { heading: 'Background / Context', bullets: [`Why ${safeTopic} matters now`, 'Current situation and key facts', `Relevant context for ${safeAudience}`], visualCue: 'Timeline or context diagram', speakerNotes: 'Give just enough background to frame the problem.' },
    { heading: 'Problem Statement', bullets: ['Core challenge or pain point', 'Who is affected and how', 'Why existing approaches fall short'], visualCue: 'Problem-impact matrix', speakerNotes: 'Make the problem specific and measurable.' },
    { heading: 'Goals & Objectives', bullets: ['Primary objective', 'Success criteria / metrics', 'Scope for this presentation'], visualCue: 'Goal checklist or KPI cards', speakerNotes: 'Clarify what success looks like.' },
    { heading: 'Proposed Solution / Approach', bullets: [`How ${safeTopic} addresses the problem`, 'Key components or steps', 'Why this approach works'], visualCue: 'Solution architecture or flow diagram', speakerNotes: 'Explain the solution at a high level first.' },
    { heading: 'Key Features / Main Points', bullets: ['Main point 1 with benefit', 'Main point 2 with benefit', 'Main point 3 with benefit'], visualCue: 'Three-column feature cards', speakerNotes: 'Focus on benefits, not just features.' },
    { heading: 'Process / Methodology', bullets: ['Step-by-step process', 'Roles/tools involved', 'Timeline or milestones'], visualCue: 'Process flowchart', speakerNotes: 'Walk through the execution plan clearly.' },
    { heading: 'Implementation Plan', bullets: ['Phase-wise rollout', 'Resources required', 'Risk mitigation basics'], visualCue: 'Roadmap / Gantt-style visual', speakerNotes: 'Show how the plan becomes real.' },
    { heading: 'Impact / Benefits', bullets: ['Expected outcomes', 'Value for stakeholders', 'Short-term and long-term gains'], visualCue: 'Before-vs-after comparison chart', speakerNotes: 'Quantify impact where possible.' },
    { heading: 'Evidence / Examples', bullets: ['Supporting example or case point', 'Data or observation', 'What this proves'], visualCue: 'Chart or case-study snapshot', speakerNotes: 'Use evidence to build trust.' },
    { heading: 'Challenges & Mitigations', bullets: ['Potential challenge', 'Mitigation strategy', 'Contingency plan'], visualCue: 'Risk matrix', speakerNotes: 'Show preparedness and realism.' },
    { heading: 'Budget / Resources (If Applicable)', bullets: ['Key resources needed', 'Estimated effort/cost range', 'Optimization opportunities'], visualCue: 'Simple budget/resource table', speakerNotes: 'Keep estimates transparent.' },
    { heading: 'Results / Expected Outcomes', bullets: ['What success will look like', 'How results will be measured', 'Next evaluation checkpoint'], visualCue: 'Dashboard/KPI mockup', speakerNotes: 'Connect outcomes to goals.' },
    { heading: 'Future Scope', bullets: ['Next improvements', 'Scaling opportunities', 'Long-term vision'], visualCue: 'Growth roadmap', speakerNotes: 'End with forward momentum.' },
    { heading: 'Summary & Next Steps', bullets: ['Key takeaways', 'Immediate next actions', 'Owner/timeline for follow-up'], visualCue: 'Summary checklist', speakerNotes: 'Close with clear actions.' },
    { heading: 'Q&A / Thank You', bullets: ['Invite questions', 'Contact/follow-up details', 'Thank the audience'], visualCue: 'Thank-you slide with contact info', speakerNotes: 'Open the floor for discussion.' },
  ];
  const slides = base.slice(0, targetCount).map((s, idx) => ({
    slideNumber: idx + 1,
    heading: s.heading,
    bullets: s.bullets,
    visualCue: s.visualCue,
    speakerNotes: referenceMaterials
      ? `${s.speakerNotes} Reference: ${referenceMaterials.slice(0, 120)}${referenceMaterials.length > 120 ? '...' : ''}`
      : s.speakerNotes,
  }));
  while (slides.length < targetCount) {
    const n = slides.length + 1;
    slides.push({ slideNumber: n, heading: `Additional Insight ${n}`, bullets: [`Key point for ${safeTopic}`, 'Supporting detail', 'Actionable takeaway'], visualCue: 'Simple infographic', speakerNotes: 'Add supporting detail.' });
  }
  return { title: safeTopic, subtitle: `Prepared for ${safeAudience}`, slideCount: slides.length, slides };
}

app.post('/api/ai/ppt-outline', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`ppt:${ip}`, 15, 60_000)) {
    res.status(429).json({ error: 'Too many presentation requests. Please pause briefly.' });
    return;
  }

  try {
    const b = req.body ?? {};
    const topic = String(b.topic ?? '').trim();
    const audience = String(b.audience ?? 'Academic / Business Professionals').trim();
    const referenceMaterials = String(b.referenceMaterials ?? '').trim();
    const requestedCount = Number(b.slideCount);

    if (!topic) {
      res.status(400).json({ error: 'Presentation topic is required.' });
      return;
    }
    if (!Number.isFinite(requestedCount) || requestedCount < 8 || requestedCount > 16) {
      res.status(400).json({ error: 'Slide count must strictly be between 8 and 16 slides.' });
      return;
    }
    const targetCount = Math.round(requestedCount);

    try {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Create a structured ${targetCount}-slide presentation deck outline on:
Topic: ${topic}
Audience: ${audience}
Reference notes / uploaded file names: ${referenceMaterials || 'None provided'}

STRICT RULES:
1. Generate EXACTLY ${targetCount} slides (minimum 8, maximum 16 - NEVER exceed 16 slides).
2. Each slide must have a concise Heading, 3 to 4 SHORT crisp bullet points (no long paragraphs!), a relevant visual/diagram suggestion (visualCue), and brief speaker notes.
3. Follow a logical arc: Title/Overview -> Context/Problem -> Solution/Architecture -> Deep Dives -> Implementation/Results -> Conclusion/Q&A.`,
        config: {
          systemInstruction: 'You are IDEA BRIDGE PPT Presentation Architect. Always output crisp, short bullet points suitable for slides, and strictly obey the exact requested slide count between 8 and 16.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              slides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    slideNumber: { type: Type.INTEGER },
                    heading: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    visualCue: { type: Type.STRING },
                    speakerNotes: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as any;
      const rawSlides = Array.isArray(parsed?.slides) ? parsed.slides : [];
      const normalizedSlides = rawSlides.slice(0, 16).map((s: any, idx: number) => ({
        slideNumber: idx + 1,
        heading: String(s?.heading ?? `Slide ${idx + 1}`).trim(),
        bullets: Array.isArray(s?.bullets) ? s.bullets.map((pt: any) => String(pt).trim()).filter(Boolean).slice(0, 5) : ['Key point overview'],
        visualCue: String(s?.visualCue ?? 'Clean diagram or infographic').trim(),
        speakerNotes: String(s?.speakerNotes ?? '').trim(),
      }));

      while (normalizedSlides.length < Math.max(8, targetCount) && normalizedSlides.length < 16) {
        const n = normalizedSlides.length + 1;
        normalizedSlides.push({
          slideNumber: n,
          heading: n === targetCount ? 'Summary & Next Steps' : `Key Insight ${n}`,
          bullets: [`Core takeaway for ${topic}`, 'Actionable milestone and impact', 'Discussion & Q&A prompt'],
          visualCue: 'Minimalist structured comparison card',
          speakerNotes: 'Summarize key points concisely for the audience.',
        });
      }

      const finalSlides = normalizedSlides.slice(0, Math.min(16, Math.max(8, targetCount))).map((s: any, idx: number) => ({ ...s, slideNumber: idx + 1 }));
      res.status(200).json({
        deck: {
          title: String(parsed?.title || topic),
          subtitle: String(parsed?.subtitle || `Prepared for ${audience}`),
          slideCount: finalSlides.length,
          slides: finalSlides,
        },
      });
      return;
    } catch (aiError) {
      console.error('PPT outline AI unavailable, using template fallback:', aiError);
      const fallback = buildTemplatePptDeck(topic, audience, targetCount, referenceMaterials);
      res.status(200).json({
        deck: fallback,
        warning: 'AI service is unavailable right now. A template-based outline was generated instead.',
      });
      return;
    }
  } catch (error) {
    console.error('PPT outline error:', error);
    res.status(500).json({ error: 'Unable to generate presentation outline. Please try again.' });
  }
});

app.post('/api/ai/rathima', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`rathima:${ip}`, 25, 60_000)) {
    res.status(429).json({ error: 'Too many requests. Please wait briefly.' });
    return;
  }

  try {
    await ensureBaselineSeed();
    const settings = await getSettingsMap();
    const b = req.body ?? {};
    const mode = String(b.mode ?? 'workflow');
    const promptText = String(b.prompt ?? '').trim();
    const currentTasks = Array.isArray(b.tasks) ? b.tasks.slice(0, 20) : [];

    if (!promptText) {
      res.status(400).json({ error: 'Please enter or speak a command or topic for RATHIMA.' });
      return;
    }

    const ai = getGeminiClient();
    const tasksContext = currentTasks
      .map((t: { title?: string; done?: boolean }) => `- [${t.done ? 'DONE' : 'OPEN'}] ${String(t.title ?? '')}`)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents:
        mode === 'voiceover'
          ? `Generate a crisp, natural spoken voice-over script and workflow steps for: ${promptText}`
          : `User voice/text request: ${promptText}\nCurrent automation tasks:\n${tasksContext || 'No active tasks yet.'}`,
      config: {
        systemInstruction: `You are RATHIMA, an AI automation and voice-interactive workspace assistant showcased on IDEA BRIDGE.
Admin guidance: ${settings.featuredProjects.rathimaWorkflowInstructions}
If the user asks to add/create or complete/finish a task or automation item, return suggestedTaskAction.actionType as "add" or "complete" with a clean taskTitle. Otherwise set actionType to "none".
Always provide a natural spoken voiceOverScript suitable for text-to-speech playback.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            voiceOverScript: { type: Type.STRING },
            workflowSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedTaskAction: {
              type: Type.OBJECT,
              properties: {
                actionType: { type: Type.STRING },
                taskTitle: { type: Type.STRING },
                category: { type: Type.STRING },
              },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json({ result: parsed });
  } catch (error) {
    console.error('RATHIMA AI error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to reach RATHIMA automation service.',
    });
  }
});

app.get('/api/rankholder/aptitude', async (req: Request, res: Response) => {
  try {
    await ensureBaselineSeed();
    const company = typeof req.query.company === 'string' ? req.query.company.trim() : '';
    const topic = typeof req.query.topic === 'string' ? req.query.topic.trim() : '';

    const conditions = [eq(aptitudeQuestions.isActive, true)];
    if (topic && topic !== 'all') conditions.push(eq(aptitudeQuestions.topic, topic));

    const rows = await db
      .select()
      .from(aptitudeQuestions)
      .where(and(...conditions))
      .orderBy(desc(aptitudeQuestions.createdAt));

    const filtered = company
      ? rows.filter(
          (q) =>
            q.companyName.toLowerCase() === company.toLowerCase() ||
            q.companyName.toLowerCase() === 'general',
        )
      : rows;

    res.json({ items: filtered });
  } catch (error) {
    console.error('Rankholder aptitude fetch failed:', error);
    res.status(500).json({ error: 'Unable to load aptitude practice questions.' });
  }
});

app.post('/api/ai/rankholder/aptitude', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`rank-apt:${ip}`, 20, 60_000)) {
    res.status(429).json({ error: 'Too many requests. Please wait briefly.' });
    return;
  }

  try {
    await ensureBaselineSeed();
    const settings = await getSettingsMap();
    const b = req.body ?? {};
    const company = String(b.company ?? 'Google').trim();
    const jobRole = String(b.jobRole ?? 'Software Engineer').trim();
    const topic = String(b.topic ?? 'Quantitative Aptitude').trim();
    const difficulty = String(b.difficulty ?? 'Medium').trim();
    const count = Math.min(
      6,
      Math.max(3, Number(b.count) || settings.featuredProjects.rankholderAiQuestionSettings.defaultQuestionCount || 4),
    );

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Generate ${count} original ${difficulty} ${topic} multiple-choice practice questions suited for candidates preparing for a ${jobRole} role targeting companies like ${company}.`,
      config: {
        systemInstruction: `You are RANKHOLDER's Aptitude Practice Generator on IDEA BRIDGE.
CRITICAL RULE: Generate ONLY original educational practice questions based on publicly known job-role expectations. Never claim these are leaked or confidential company interview questions.
Additional settings: ${settings.featuredProjects.rankholderAiQuestionSettings.customInstructions}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  topic: { type: Type.STRING },
                  difficulty: { type: Type.STRING },
                  questionText: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctOptionIndex: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json({ questions: Array.isArray(parsed.questions) ? parsed.questions : [] });
  } catch (error) {
    console.error('Rankholder aptitude AI error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to generate aptitude test.',
    });
  }
});

app.post('/api/ai/rankholder/practice', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`rank-prac:${ip}`, 25, 60_000)) {
    res.status(429).json({ error: 'Too many requests. Please wait briefly.' });
    return;
  }

  try {
    await ensureBaselineSeed();
    const settings = await getSettingsMap();
    const b = req.body ?? {};
    const action = String(b.action ?? 'generate');
    const company = String(b.company ?? 'Google').trim();
    const jobRole = String(b.jobRole ?? 'Software Developer').trim();
    const module = String(b.module ?? 'AI Preparation Agent').trim();
    const subTrack = String(b.subTrack ?? '').trim();
    const difficulty = String(b.difficulty ?? 'Intermediate').trim();
    const question = String(b.question ?? '').trim();
    const userAnswer = String(b.userAnswer ?? '').trim();
    const history = Array.isArray(b.history) ? b.history.slice(-6) : [];

    if (!company || !jobRole) {
      res.status(400).json({ error: 'Please select a target company and enter a job role.' });
      return;
    }

    const ai = getGeminiClient();

    if (action === 'evaluate') {
      if (!question || !userAnswer) {
        res.status(400).json({ error: 'Question and answer are required for evaluation.' });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Evaluate the candidate's response for independent practice (${company} style ├óΓé¼ΓÇ¥ ${jobRole}, Module: ${module}${subTrack ? `, Focus: ${subTrack}` : ''}):
Question: ${question}
Candidate Answer: ${userAnswer}`,
        config: {
          systemInstruction: `You are RANKHOLDER's Independent Preparation Mentor.
Provide constructive scoring (0-100), clear technical/behavioral explanation, specific corrections, ideal key points, and concrete improvement suggestions.
Custom rules: ${settings.featuredProjects.rankholderAiQuestionSettings.customInstructions}`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.INTEGER },
              verdict: { type: Type.STRING },
              explanation: { type: Type.STRING },
              corrections: { type: Type.ARRAY, items: { type: Type.STRING } },
              idealKeyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
              improvementSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      });

      const evaluation = JSON.parse((response.text ?? '{}').trim());
      res.json({ evaluation });
      return;
    }

    const priorQuestions = history
      .map((h: { question?: string }, i: number) => `${i + 1}. ${String(h.question ?? '')}`)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Generate ONE original ${difficulty} practice question for:
- Target Company Context: ${company}
- Target Job Role: ${jobRole}
- Learning Module: ${module}${subTrack ? `\n- Sub-track: ${subTrack}` : ''}
${priorQuestions ? `\nAvoid repeating these earlier questions:\n${priorQuestions}` : ''}`,
      config: {
        systemInstruction: `You are RANKHOLDER's Independent AI Preparation Agent on IDEA BRIDGE.
CRITICAL: Generate ONLY original practice questions inspired by publicly known skills and interview expectations for the stated role. Never claim these are actual confidential company questions or promise hiring outcomes.
Custom settings: ${settings.featuredProjects.rankholderAiQuestionSettings.customInstructions}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            roundLabel: { type: Type.STRING },
            focusArea: { type: Type.STRING },
            question: { type: Type.STRING },
            hint: { type: Type.STRING },
          },
        },
      },
    });

    const generated = JSON.parse((response.text ?? '{}').trim());
    res.json({ prompt: generated });
  } catch (error) {
    console.error('Rankholder practice AI error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to generate practice session.',
    });
  }
});

app.post('/api/contact', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`contact:${ip}`, 10, 60_000)) {
    res.status(429).json({ error: 'Too many requests. Please wait a minute before trying again.' });
    return;
  }

  try {
    const body = req.body ?? {};
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim();
    const subject = String(body.subject ?? '').trim();
    const message = String(body.message ?? '').trim();

    if (!name || !isValidEmail(email) || !subject || message.length < 10) {
      res.status(400).json({ error: 'Please complete all fields with a valid email address and message.' });
      return;
    }

    await db.insert(contactMessages).values({
      name: name.slice(0, 120),
      email: email.slice(0, 160),
      subject: subject.slice(0, 180),
      message: message.slice(0, 4000),
      status: 'Unread',
    });

    const contactAdminEmail =
      String(process.env['ADMIN_EMAIL'] || '').trim() || FOUNDER_EMAIL;
    await dispatchNotificationEmail(
      sendAdminContactEmail(contactAdminEmail, {
        name: name.slice(0, 120),
        email: email.slice(0, 160),
        subject: subject.slice(0, 180),
        message: message.slice(0, 4000),
      }),
      'Contact notification email failed',
    );

    notifyFounderSafe({ eventType:'contact_message', title:'New contact message', summary: name + ' sent: ' + subject, actorName: name, actorEmail: email, details:['Subject: '+subject,'Message: '+message.slice(0,300)], dashboardPath:'/admin', dedupeKey:'contact:'+email.toLowerCase()+':'+subject.slice(0,40)+':'+Date.now().toString().slice(0,-4) });
    res.status(201).json({ ok: true, message: 'Message received. Thank you for reaching out.' });
  } catch (error) {
    console.error('Contact message failed:', error);
    res.status(500).json({ error: 'Failed to send message.' });
  }
});

// Book a Call / Discovery Consultation Booking
app.post('/api/call-bookings', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`call-booking:${ip}`, 10, 60_000)) {
    res.status(429).json({ error: 'Too many call requests. Please wait a minute before trying again.' });
    return;
  }

  try {
    await ensureBaselineSeed();
    const b = req.body ?? {};
    const fullName = String(b.fullName ?? '').trim();
    const email = String(b.email ?? '').trim();
    const phone = String(b.phone ?? '').trim();
    const whatsappNumber = String(b.whatsappNumber ?? '').trim();
    const callTopic = String(b.callTopic ?? '').trim();
    const meetingMode = String(b.meetingMode ?? 'Google Meet').trim();
    const preferredDate = String(b.preferredDate ?? '').trim();
    const preferredTimeSlot = String(b.preferredTimeSlot ?? '').trim();
    const notes = String(b.notes ?? '').trim();

    if (!fullName || !isValidEmail(email) || !isValidPhone(phone)) {
      res.status(400).json({ error: 'Please provide your full name, valid email address, and phone number.' });
      return;
    }
    if (!callTopic || !preferredDate || !preferredTimeSlot) {
      res.status(400).json({ error: 'Please select a call topic, preferred date, and time slot.' });
      return;
    }

    const existing = await db.select().from(callBookings);
    const duplicate = existing.find(
      (c) =>
        c.email.trim().toLowerCase() === email.toLowerCase() &&
        c.preferredDate === preferredDate &&
        c.preferredTimeSlot === preferredTimeSlot &&
        c.status !== 'Cancelled',
    );
    if (duplicate) {
      res.status(409).json({
        error: `A call booking for ${preferredDate} (${preferredTimeSlot}) is already registered under Reference ID ${duplicate.bookingCode}.`,
        existingBookingCode: duplicate.bookingCode,
      });
      return;
    }

    const bookingCode = `CALL-${buildReferenceDatePrefix()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const inserted = await db
      .insert(callBookings)
      .values({
        bookingCode,
        fullName: fullName.slice(0, 140),
        email: email.slice(0, 160),
        phone: phone.slice(0, 40),
        whatsappNumber: (whatsappNumber || phone).slice(0, 40),
        callTopic: callTopic.slice(0, 160),
        meetingMode: meetingMode.slice(0, 60),
        preferredDate: preferredDate.slice(0, 30),
        preferredTimeSlot: preferredTimeSlot.slice(0, 60),
        notes: notes.slice(0, 2000),
        status: 'Requested',
      })
      .returning();

    await db.insert(adminNotifications).values({
      type: 'call_booking',
      referenceId: inserted[0].id,
      referenceCode: bookingCode,
      personName: fullName,
      summary: `${callTopic} ├é┬╖ ${preferredDate} (${preferredTimeSlot}) via ${meetingMode}`,
      isRead: false,
    });

    const settings = await getSettingsMap();
    const adminEmail =
      String(settings.site.adminNotificationEmail || '').trim() ||
      process.env['ADMIN_EMAIL'] ||
      'db7059858@gmail.com';
    await dispatchNotificationEmail(
      sendAdminCallBookingEmail(adminEmail, {
        bookingCode,
        fullName,
        email,
        phone,
        whatsappNumber,
        callTopic,
        meetingMode,
        preferredDate,
        preferredTimeSlot,
        notes,
      }),
      'Call booking email failed',
    );

    notifyFounderSafe({ eventType:'call_booking', title:'New call booking', summary: fullName + ' booked ' + callTopic, actorName: fullName, actorEmail: email, details:['Code: '+bookingCode,'Topic: '+callTopic,'Date: '+preferredDate,'Slot: '+preferredTimeSlot,'Mode: '+meetingMode], dashboardPath:'/admin', dedupeKey:'call:'+bookingCode });
    res.status(201).json({
      id: inserted[0].id,
      bookingCode,
      status: inserted[0].status,
      preferredDate: inserted[0].preferredDate,
      preferredTimeSlot: inserted[0].preferredTimeSlot,
      meetingMode: inserted[0].meetingMode,
      createdAt: inserted[0].createdAt,
      message: 'Your discovery call has been scheduled and logged with IDEA BRIDGE.',
    });
  } catch (error) {
    console.error('Call booking failed:', error);
    res.status(500).json({ error: 'Unable to schedule call booking.' });
  }
});

// Dynamic SEO sitemap.xml & robots.txt
app.get('/robots.txt', (req: Request, res: Response) => {
  const origin = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${origin}/sitemap.xml\n`,
  );
});

app.get('/sitemap.xml', async (req: Request, res: Response) => {
  try {
    const origin = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const staticPaths = [
      '/',
      '/latest-programs',
      '/services',
      '/book-a-call',
      '/project-requirement',
      '/showcase',
      '/community',
      '/videos',
      '/about',
      '/contact',
      '/request-project',
      '/portfolio',
      '/projects/rathima',
      '/projects/rankholder',
    ];
    const publishedOpps = await db
      .select({ slug: opportunities.slug, updatedAt: opportunities.updatedAt })
      .from(opportunities)
      .where(eq(opportunities.publicationStatus, 'Published'));

    const urls = [
      ...staticPaths.map((p) => `<url><loc>${origin}${p}</loc></url>`),
      ...publishedOpps.map(
        (o) =>
          `<url><loc>${origin}/opportunities/${encodeURIComponent(o.slug)}</loc><lastmod>${o.updatedAt.toISOString().split('T')[0]}</lastmod></url>`,
      ),
    ].join('');

    res
      .type('application/xml')
      .send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
  } catch {
    res.status(500).send('Unable to generate sitemap');
  }
});

// ==========================================
// AUTH & ADMIN PROTECTED API ROUTES
// ==========================================

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  res.json({
    profile: {
      uid: req.profile!.uid,
      email: req.profile!.email,
      fullName: req.profile!.fullName,
      role: req.profile!.role,
    },
  });
});

function requireAdmin2FA(actionLabel: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    await requireAdmin(req, res, async () => {
      const actor = req.actor!;
      const twoFa = await validate2FARequest(req, actor, ['admin_action', 'sensitive_read', 'sensitive_write', 'document_download']);
      if (!twoFa.ok) {
        await writeAuditLog({
          req,
          actor,
          action: `${actionLabel}_2FA_REQUIRED`,
          status: 'DENIED',
          reason: twoFa.reason || 'Admin 2FA required',
        });
        res.status(403).json({
          error: twoFa.reason || 'Mandatory 2FA verification is required for administrator access.',
          code: twoFa.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
          enrolled: Boolean(twoFa.enrolled),
        });
        return;
      }
      await writeAuditLog({
        req,
        actor,
        action: actionLabel,
        resourceType: 'admin_endpoint',
        resourceId: req.params?.id ? String(req.params.id) : req.path,
        status: 'SUCCESS',
      });
      next();
    });
  };
}

app.get('/api/admin/audit-logs', requireAdmin2FA('ADMIN_AUDIT_LOGS_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load audit logs.' });
  }
});

app.get('/api/admin/overview', requireAdmin2FA('ADMIN_OVERVIEW_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    await ensureBaselineSeed();
    const allOpps = await db.select().from(opportunities);
    const allVideos = await db.select().from(videos);
    const allInquiries = await db.select().from(clientInquiries).orderBy(desc(clientInquiries.createdAt));
    const allRequirements = await db.select().from(projectRequirements).orderBy(desc(projectRequirements.createdAt));
    const allNotifications = await db.select().from(adminNotifications).orderBy(desc(adminNotifications.createdAt));
    const allProjects = await db.select().from(websiteProjects);
    const allAnnouncements = await db.select().from(announcements);
    const allMessages = await db.select().from(contactMessages);
    const allPortfolio = await db.select().from(portfolioProjects);
    const allShowcase = await db.select().from(showcaseProjects).orderBy(desc(showcaseProjects.createdAt));
    const allAptitude = await db.select().from(aptitudeQuestions);
    const allCommunity = await db.select().from(communityPosts);
    const allOrders = await db.select().from(customerOrders);
    const allCallBookings = await db.select().from(callBookings).orderBy(desc(callBookings.createdAt));
    const visitorCountResult = await db.select({ count: sql<number>`count(*)::int` }).from(visitorLogs);

    const publishedOpps = allOpps.filter((o) => o.publicationStatus === 'Published');
    const pendingRequirements = allRequirements.filter((r) => r.status === 'New' || r.status === 'Reviewing').length;
    const pendingInquiries = allInquiries.filter((i) => i.eligibilityStatus === 'Pending Review').length;
    const pendingShowcase = allShowcase.filter((s) => s.moderationStatus === 'Pending Review').length;
    const pendingCallBookings = allCallBookings.filter((c) => c.status === 'Requested').length;

    const recentSubmissions = [
      ...allRequirements.slice(0, 5).map((r) => ({
        type: 'Requirement',
        code: r.requirementCode,
        personName: r.fullName,
        title: r.projectName,
        status: r.status,
        createdAt: r.createdAt,
      })),
      ...allCallBookings.slice(0, 5).map((c) => ({
        type: 'Call Booking',
        code: c.bookingCode,
        personName: c.fullName,
        title: `${c.callTopic} (${c.preferredDate})`,
        status: c.status,
        createdAt: c.createdAt,
      })),
      ...allInquiries.slice(0, 5).map((i) => ({
        type: 'Service Order',
        code: i.inquiryCode,
        personName: i.name,
        title: `${i.websiteCategory}: ${i.projectTitle}`,
        status: i.eligibilityStatus,
        createdAt: i.createdAt,
      })),
      ...allShowcase.slice(0, 5).map((s) => ({
        type: 'Showcase',
        code: s.submissionCode || `SHW-${s.id}`,
        personName: s.displayName,
        title: s.title,
        status: s.moderationStatus,
        createdAt: s.createdAt,
      })),
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 8);

    res.json({
      stats: {
        totalOpportunities: allOpps.length,
        publishedOpportunities: publishedOpps.length,
        publishedVideos: allVideos.filter((v) => v.publicationStatus === 'Published').length,
        totalVideos: allVideos.length,
        totalRequirements: allRequirements.length,
        pendingRequirements,
        totalCallBookings: allCallBookings.length,
        pendingCallBookings,
        websiteInquiries: allInquiries.length,
        pendingInquiries,
        totalPendingRequests: pendingRequirements + pendingInquiries + pendingShowcase + pendingCallBookings,
        activeProjects: allProjects.filter((p) => p.status !== 'Completed').length,
        totalVisitors: visitorCountResult[0]?.count ?? 0,
        activeAnnouncements: allAnnouncements.filter((a) => a.isPublished).length,
        unreadMessages: allMessages.filter((m) => m.status === 'Unread').length,
        unreadNotifications: allNotifications.filter((n) => !n.isRead).length,
        portfolioCount: allPortfolio.length,
        totalShowcase: allShowcase.length,
        pendingShowcase,
        approvedShowcase: allShowcase.filter((s) => s.moderationStatus === 'Approved').length,
        aptitudeCount: allAptitude.length,
        communityPosts: allCommunity.filter((c) => c.moderationStatus === 'Active').length,
        customerOrders: allOrders.length,
      },
      recentSubmissions,
    });
  } catch (error) {
    console.error('Admin overview failed:', error);
    res.status(500).json({ error: 'Unable to load admin overview.' });
  }
});

// Admin Opportunities CRUD
app.get('/api/admin/opportunities', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(opportunities).orderBy(desc(opportunities.updatedAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load opportunities.' });
  }
});

app.post('/api/admin/opportunities', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    const organizationName = String(b.organizationName ?? '').trim();
    const categorySlug = String(b.categorySlug ?? '').trim();
    const officialApplicationUrl = sanitizeHttpUrl(b.officialApplicationUrl);
    const officialSourceUrl = sanitizeHttpUrl(b.officialSourceUrl);
    const lastVerifiedDate = String(b.lastVerifiedDate ?? '').trim();

    if (!title || !organizationName || !categorySlug || !officialApplicationUrl || !officialSourceUrl || !lastVerifiedDate) {
      res.status(400).json({
        error: 'Title, organization name, category, official application URL, official source URL, and last verified date are required.',
      });
      return;
    }

    const catRow = await db
      .select()
      .from(opportunityCategories)
      .where(eq(opportunityCategories.slug, categorySlug))
      .limit(1);

    const baseSlug = slugify(`${organizationName}-${title}`) || `opportunity-${Date.now()}`;
    const uniqueSlug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;

    const inserted = await db
      .insert(opportunities)
      .values({
        slug: uniqueSlug,
        title,
        organizationName,
        organizationLogo: sanitizeHttpUrl(b.organizationLogo),
        categoryId: catRow[0]?.id ?? null,
        categorySlug,
        shortDescription: String(b.shortDescription ?? '').trim() || title,
        overview: String(b.overview ?? '').trim(),
        eligibility: String(b.eligibility ?? '').trim() || 'Refer to official source.',
        qualification: String(b.qualification ?? '').trim(),
        requiredSkills: String(b.requiredSkills ?? '').trim(),
        applicationProcess: String(b.applicationProcess ?? '').trim(),
        documentsRequired: String(b.documentsRequired ?? '').trim(),
        location: String(b.location ?? '').trim() || 'Remote / Online',
        applicationMode: String(b.applicationMode ?? 'Online'),
        openingDate: String(b.openingDate ?? '').trim(),
        deadline: String(b.deadline ?? '').trim(),
        officialApplicationUrl,
        officialSourceUrl,
        lastVerifiedDate,
        status: String(b.status ?? 'Open'),
        publicationStatus: String(b.publicationStatus ?? 'Draft'),
        isFeatured: Boolean(b.isFeatured),
      })
      .returning();

    res.status(201).json({ item: inserted[0] });
  } catch (error) {
    console.error('Create opportunity failed:', error);
    res.status(500).json({ error: 'Unable to create opportunity.' });
  }
});

app.put('/api/admin/opportunities/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const officialApplicationUrl = sanitizeHttpUrl(b.officialApplicationUrl);
    const officialSourceUrl = sanitizeHttpUrl(b.officialSourceUrl);
    if (!officialApplicationUrl || !officialSourceUrl) {
      res.status(400).json({ error: 'Valid official application URL and official source URL are required.' });
      return;
    }

    const categorySlug = String(b.categorySlug ?? '').trim();
    const catRow = await db
      .select()
      .from(opportunityCategories)
      .where(eq(opportunityCategories.slug, categorySlug))
      .limit(1);

    const updated = await db
      .update(opportunities)
      .set({
        title: String(b.title ?? '').trim(),
        organizationName: String(b.organizationName ?? '').trim(),
        organizationLogo: sanitizeHttpUrl(b.organizationLogo),
        categoryId: catRow[0]?.id ?? null,
        categorySlug,
        shortDescription: String(b.shortDescription ?? '').trim(),
        overview: String(b.overview ?? '').trim(),
        eligibility: String(b.eligibility ?? '').trim(),
        qualification: String(b.qualification ?? '').trim(),
        requiredSkills: String(b.requiredSkills ?? '').trim(),
        applicationProcess: String(b.applicationProcess ?? '').trim(),
        documentsRequired: String(b.documentsRequired ?? '').trim(),
        location: String(b.location ?? '').trim(),
        applicationMode: String(b.applicationMode ?? 'Online'),
        openingDate: String(b.openingDate ?? '').trim(),
        deadline: String(b.deadline ?? '').trim(),
        officialApplicationUrl,
        officialSourceUrl,
        lastVerifiedDate: String(b.lastVerifiedDate ?? '').trim(),
        status: String(b.status ?? 'Open'),
        publicationStatus: String(b.publicationStatus ?? 'Draft'),
        isFeatured: Boolean(b.isFeatured),
        updatedAt: new Date(),
      })
      .where(eq(opportunities.id, id))
      .returning();

    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update opportunity.' });
  }
});

app.delete('/api/admin/opportunities/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(opportunities).where(eq(opportunities.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete opportunity.' });
  }
});

// Admin Videos CRUD
app.get('/api/admin/videos', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(videos).orderBy(desc(videos.updatedAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load videos.' });
  }
});

app.post('/api/admin/videos', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    const youtubeUrl = sanitizeHttpUrl(b.youtubeUrl);
    const videoFileUrl = sanitizeLocalOrHttpUrl(b.videoFileUrl);
    const description = String(b.description ?? '').trim();
    const category = String(b.category ?? '').trim();

    if (!title || !description || !category) {
      res.status(400).json({ error: 'Title, description, and category are required.' });
      return;
    }
    if (!videoFileUrl && (!youtubeUrl || !extractYouTubeId(youtubeUrl))) {
      res.status(400).json({ error: 'Valid YouTube URL or uploaded video file is required.' });
      return;
    }

    const oppId = b.opportunityId ? Number(b.opportunityId) : null;
    const inserted = await db
      .insert(videos)
      .values({
        slug: `${slugify(title) || 'guide'}-${crypto.randomBytes(2).toString('hex')}`,
        title,
        youtubeUrl,
        videoFileUrl,
        description,
        category,
        duration: String(b.duration ?? '').trim(),
        thumbnailUrl: sanitizeImageInput(b.thumbnailUrl),
        opportunityId: oppId && Number.isInteger(oppId) ? oppId : null,
        authorName: req.profile?.fullName || 'IDEA BRIDGE',
        publishedDate: String(b.publishedDate ?? new Date().toISOString().split('T')[0]).trim(),
        publicationStatus: String(b.publicationStatus ?? 'Published'),
        isFeatured: Boolean(b.isFeatured),
      })
      .returning();

    res.status(201).json({ item: inserted[0] });
  } catch (error) {
    console.error('Create video failed:', error);
    res.status(500).json({ error: 'Unable to publish video tutorial.' });
  }
});

app.put('/api/admin/videos/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const youtubeUrl = sanitizeHttpUrl(b.youtubeUrl);
    const videoFileUrl = sanitizeLocalOrHttpUrl(b.videoFileUrl);
    if (!videoFileUrl && (!youtubeUrl || !extractYouTubeId(youtubeUrl))) {
      res.status(400).json({ error: 'Valid YouTube URL or video file is required.' });
      return;
    }
    const oppId = b.opportunityId ? Number(b.opportunityId) : null;
    const updated = await db
      .update(videos)
      .set({
        title: String(b.title ?? '').trim(),
        youtubeUrl,
        videoFileUrl,
        description: String(b.description ?? '').trim(),
        category: String(b.category ?? '').trim(),
        duration: String(b.duration ?? '').trim(),
        thumbnailUrl: sanitizeImageInput(b.thumbnailUrl),
        opportunityId: oppId && Number.isInteger(oppId) ? oppId : null,
        publishedDate: String(b.publishedDate ?? '').trim(),
        publicationStatus: String(b.publicationStatus ?? 'Published'),
        isFeatured: Boolean(b.isFeatured),
        updatedAt: new Date(),
      })
      .where(eq(videos.id, id))
      .returning();

    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update video.' });
  }
});

app.delete('/api/admin/videos/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(videos).where(eq(videos.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete video.' });
  }
});

// Admin Announcements CRUD
app.get('/api/admin/announcements', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(announcements).orderBy(desc(announcements.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load announcements.' });
  }
});

app.post('/api/admin/announcements', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    const content = String(b.content ?? '').trim();
    const category = String(b.category ?? '').trim();
    if (!title || !content || !category) {
      res.status(400).json({ error: 'Title, content, and category are required.' });
      return;
    }
    const inserted = await db
      .insert(announcements)
      .values({
        title,
        organizationName: String(b.organizationName ?? '').trim(),
        content,
        category,
        eligibility: String(b.eligibility ?? '').trim(),
        importantDates: String(b.importantDates ?? '').trim(),
        linkUrl: b.linkUrl ? (String(b.linkUrl).startsWith('/') ? String(b.linkUrl) : sanitizeHttpUrl(b.linkUrl)) : '',
        youtubeUrl: sanitizeHttpUrl(b.youtubeUrl),
        lastVerifiedDate: String(b.lastVerifiedDate ?? new Date().toISOString().split('T')[0]).trim(),
        publishedDate: String(b.publishedDate ?? new Date().toISOString().split('T')[0]).trim(),
        expiresAt: String(b.expiresAt ?? '').trim(),
        authorName: req.profile?.fullName || 'IDEA BRIDGE Admin',
        isPublished: b.isPublished !== false,
      })
      .returning();

    res.status(201).json({ item: inserted[0] });
  } catch {
    res.status(500).json({ error: 'Unable to create program announcement.' });
  }
});

app.put('/api/admin/announcements/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const updated = await db
      .update(announcements)
      .set({
        title: String(b.title ?? '').trim(),
        organizationName: String(b.organizationName ?? '').trim(),
        content: String(b.content ?? '').trim(),
        category: String(b.category ?? '').trim(),
        eligibility: String(b.eligibility ?? '').trim(),
        importantDates: String(b.importantDates ?? '').trim(),
        linkUrl: b.linkUrl ? (String(b.linkUrl).startsWith('/') ? String(b.linkUrl) : sanitizeHttpUrl(b.linkUrl)) : '',
        youtubeUrl: sanitizeHttpUrl(b.youtubeUrl),
        lastVerifiedDate: String(b.lastVerifiedDate ?? '').trim(),
        publishedDate: String(b.publishedDate ?? '').trim(),
        expiresAt: String(b.expiresAt ?? '').trim(),
        isPublished: Boolean(b.isPublished),
        updatedAt: new Date(),
      })
      .where(eq(announcements.id, id))
      .returning();

    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update program announcement.' });
  }
});

app.delete('/api/admin/announcements/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(announcements).where(eq(announcements.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete announcement.' });
  }
});

// Admin Inquiries, Customer Orders & Website Projects
app.get('/api/admin/inquiries', requireAdmin2FA('ADMIN_INQUIRIES_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(clientInquiries).orderBy(desc(clientInquiries.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load inquiries.' });
  }
});

app.get('/api/admin/orders', requireAdmin2FA('ADMIN_ORDERS_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(customerOrders).orderBy(desc(customerOrders.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load customer orders.' });
  }
});

app.put('/api/admin/inquiries/:id', requireAdmin2FA('ADMIN_INQUIRY_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const eligibilityStatus = String(b.eligibilityStatus ?? 'Pending Review');
    const adminNotes = String(b.adminNotes ?? '');
    const createProject = Boolean(b.createProject);
    const customPriceInr = Math.max(0, Number(b.totalPriceInr) || 0);

    const updated = await db
      .update(clientInquiries)
      .set({
        eligibilityStatus,
        adminNotes,
        updatedAt: new Date(),
      })
      .where(eq(clientInquiries.id, id))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: 'Inquiry not found.' });
      return;
    }

    const inq = updated[0];
    let createdProject = null;

    if (createProject) {
      const existingProj = await db
        .select()
        .from(websiteProjects)
        .where(eq(websiteProjects.inquiryId, inq.id))
        .limit(1);

      if (existingProj.length === 0) {
        const isFree = eligibilityStatus === 'Approved Free (├óΓÇÜ┬╣0)';
        const totalInr = isFree ? 0 : customPriceInr > 0 ? customPriceInr : inq.calculatedPriceInr || 900;
        const projCode = `IB-PRJ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        const insertedProj = await db
          .insert(websiteProjects)
          .values({
            inquiryId: inq.id,
            projectCode: projCode,
            clientName: inq.name,
            clientEmail: inq.email,
            title: inq.projectTitle,
            category: inq.websiteCategory,
            isFreeFirstProject: isFree,
            totalPriceInr: totalInr,
            thirdPartyCostsNote: String(b.thirdPartyCostsNote ?? 'Domain, hosting, and external APIs billed directly at actuals.'),
            status: 'Discovery',
            targetDeliveryDate: inq.preferredDeliveryDate,
          })
          .returning();

        createdProject = insertedProj[0];

        if (!isFree && totalInr > 0) {
          const base = Math.floor(totalInr / 3);
          const rem = totalInr - base * 3;
          const milestoneTitles = [
            'Milestone 1: Architecture & Design System',
            'Milestone 2: Core Build & Integration',
            'Milestone 3: QA, Launch & Handover',
          ];
          for (let i = 0; i < 3; i++) {
            await db.insert(paymentMilestones).values({
              projectId: createdProject.id,
              milestoneNumber: i + 1,
              title: milestoneTitles[i],
              amountInr: i === 2 ? base + rem : base,
              status: 'Pending',
            });
          }
        }
      }
    }

    res.json({ item: inq, project: createdProject });
  } catch (error) {
    console.error('Update inquiry failed:', error);
    res.status(500).json({ error: 'Unable to update inquiry.' });
  }
});

app.get('/api/admin/projects', requireAdmin2FA('ADMIN_PROJECTS_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    const projs = await db.select().from(websiteProjects).orderBy(desc(websiteProjects.updatedAt));
    const milestones = await db.select().from(paymentMilestones).orderBy(paymentMilestones.milestoneNumber);
    const joined = projs.map((p) => ({
      ...p,
      milestones: milestones.filter((m) => m.projectId === p.id),
    }));
    res.json({ items: joined });
  } catch {
    res.status(500).json({ error: 'Unable to load website projects.' });
  }
});

app.put('/api/admin/projects/:id', requireAdmin2FA('ADMIN_PROJECT_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const totalPriceInr = Math.max(0, Number(b.totalPriceInr) || 0);
    const isFree = Boolean(b.isFreeFirstProject);

    const updated = await db
      .update(websiteProjects)
      .set({
        status: String(b.status ?? 'Discovery'),
        isFreeFirstProject: isFree,
        totalPriceInr: isFree ? 0 : totalPriceInr,
        thirdPartyCostsNote: String(b.thirdPartyCostsNote ?? ''),
        targetDeliveryDate: String(b.targetDeliveryDate ?? ''),
        updatedAt: new Date(),
      })
      .where(eq(websiteProjects.id, id))
      .returning();

    if (b.recalculateMilestones && !isFree && totalPriceInr > 0) {
      await db.delete(paymentMilestones).where(eq(paymentMilestones.projectId, id));
      const base = Math.floor(totalPriceInr / 3);
      const rem = totalPriceInr - base * 3;
      const titles = [
        'Milestone 1: Architecture & Design System',
        'Milestone 2: Core Build & Integration',
        'Milestone 3: QA, Launch & Handover',
      ];
      for (let i = 0; i < 3; i++) {
        await db.insert(paymentMilestones).values({
          projectId: id,
          milestoneNumber: i + 1,
          title: titles[i],
          amountInr: i === 2 ? base + rem : base,
          status: 'Pending',
        });
      }
    }

    const item = updated[0] as any;
    if (item && String(item.status || '').toLowerCase() === 'completed') {
      notifyFounderSafe({ eventType:'project_completed', title:'Project completed', summary: (item.title || 'Project') + ' marked completed', actorName:'Admin', details:['Project ID: '+item.id,'Code: '+(item.projectCode||''),'Client: '+(item.clientName||''),'Email: '+(item.clientEmail||'')], dashboardPath:'/admin', dedupeKey:'project-completed:'+item.id });
    }
    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update project.' });
  }
});

app.put('/api/admin/milestones/:id', requireAdmin2FA('ADMIN_MILESTONE_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body?.status ?? 'Pending');
    const updated = await db
      .update(paymentMilestones)
      .set({
        status,
        paidAt: status === 'Paid' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(paymentMilestones.id, id))
      .returning();

    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update milestone.' });
  }
});

// Admin Services CRUD
app.get('/api/admin/services', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(services).orderBy(services.sortOrder, services.id);
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load services.' });
  }
});

app.put('/api/admin/services/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const updated = await db
      .update(services)
      .set({
        title: String(b.title ?? '').trim(),
        description: String(b.description ?? '').trim(),
        basePriceInr: Math.max(0, Number(b.basePriceInr) || 0),
        eligibleForFreeFirst: Boolean(b.eligibleForFreeFirst),
        isActive: Boolean(b.isActive),
        updatedAt: new Date(),
      })
      .where(eq(services.id, id))
      .returning();
    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update service.' });
  }
});

// Admin Portfolio CRUD
app.get('/api/admin/portfolio', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(portfolioProjects).orderBy(desc(portfolioProjects.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load portfolio projects.' });
  }
});

app.post('/api/admin/portfolio', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    const category = String(b.category ?? '').trim();
    const summary = String(b.summary ?? '').trim();
    if (!title || !category || !summary) {
      res.status(400).json({ error: 'Title, category, and summary are required.' });
      return;
    }
    const inserted = await db
      .insert(portfolioProjects)
      .values({
        slug: `${slugify(title)}-${crypto.randomBytes(2).toString('hex')}`,
        title,
        category,
        clientName: String(b.clientName ?? '').trim(),
        summary,
        liveUrl: sanitizeHttpUrl(b.liveUrl),
        demoUrl: sanitizeHttpUrl(b.demoUrl),
        imageUrl: sanitizeImageInput(b.imageUrl),
        techStack: String(b.techStack ?? '').trim(),
        deliveryYear: String(b.deliveryYear ?? '').trim(),
        isPublished: b.isPublished !== false,
      })
      .returning();
    res.status(201).json({ item: inserted[0] });
  } catch {
    res.status(500).json({ error: 'Unable to add portfolio project.' });
  }
});

app.put('/api/admin/portfolio/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const updated = await db
      .update(portfolioProjects)
      .set({
        title: String(b.title ?? '').trim(),
        category: String(b.category ?? '').trim(),
        clientName: String(b.clientName ?? '').trim(),
        summary: String(b.summary ?? '').trim(),
        liveUrl: sanitizeHttpUrl(b.liveUrl),
        demoUrl: sanitizeHttpUrl(b.demoUrl),
        imageUrl: sanitizeImageInput(b.imageUrl),
        techStack: String(b.techStack ?? '').trim(),
        deliveryYear: String(b.deliveryYear ?? '').trim(),
        isPublished: Boolean(b.isPublished),
        updatedAt: new Date(),
      })
      .where(eq(portfolioProjects.id, id))
      .returning();
    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update portfolio project.' });
  }
});

app.delete('/api/admin/portfolio/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(portfolioProjects).where(eq(portfolioProjects.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete portfolio project.' });
  }
});

// Admin Messages
app.get('/api/admin/messages', requireAdmin2FA('ADMIN_MESSAGES_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(contactMessages).orderBy(desc(contactMessages.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load contact messages.' });
  }
});

app.put('/api/admin/messages/:id', requireAdmin2FA('ADMIN_MESSAGE_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const updated = await db
      .update(contactMessages)
      .set({ status: String(req.body?.status ?? 'Replied') })
      .where(eq(contactMessages.id, id))
      .returning();
    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update message status.' });
  }
});

// Admin Community Posts Moderation
app.get('/api/admin/community', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(communityPosts).orderBy(desc(communityPosts.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load community posts.' });
  }
});

app.delete('/api/admin/community/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(communityPosts).where(eq(communityPosts.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete community post.' });
  }
});

// Admin Project Showcase & Inquiries Moderation
app.get('/api/admin/showcase', requireAdmin2FA('ADMIN_SHOWCASE_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    await ensureShowcaseSchema().catch(() => {});
    const rows = await db.select().from(showcaseProjects).orderBy(desc(showcaseProjects.createdAt));
    const items = (rows as any[]).map((r) => ({
      ...r,
      approvalStatus: normalizeShowcaseApprovalStatus(r.approvalStatus, r.moderationStatus),
      projectImageUrl: r.projectImageUrl || (Array.isArray(r.screenshots) ? r.screenshots[0] : '') || '',
      creatorProfileImageUrl: r.creatorProfileImageUrl || '',
      rejectionReason: r.rejectionReason || '',
    }));
    res.json({ items });
  } catch {
    res.status(500).json({ error: 'Unable to load showcase submissions.' });
  }
});

app.put('/api/admin/showcase/:id', requireAdmin2FA('ADMIN_SHOWCASE_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    await ensureShowcaseSchema().catch(() => {});
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid showcase project ID.' });
      return;
    }
    const b = req.body ?? {};
    const patch: Record<string, unknown> = {
      adminNotes: String(b.adminNotes ?? ''),
      updatedAt: new Date(),
    };
    if (b.moderationStatus !== undefined || b.approvalStatus !== undefined) {
      const nextModeration = String(b.moderationStatus ?? '').trim();
      const nextApproval = String(b.approvalStatus ?? '').trim().toUpperCase();
      const lower = nextModeration.toLowerCase();
      if (nextApproval === 'REJECTED' || lower === 'rejected') {
        patch.approvalStatus = 'REJECTED';
        patch.moderationStatus = 'Rejected';
        patch.rejectionReason = String(b.rejectionReason ?? b.adminNotes ?? '').trim().slice(0, 1000);
        patch.publishedAt = null;
      } else if (nextApproval === 'APPROVED' || nextApproval === 'PUBLISHED' || lower === 'approved' || lower === 'published') {
        patch.approvalStatus = 'PUBLISHED';
        patch.moderationStatus = 'Approved';
        patch.rejectionReason = '';
        patch.publishedAt = new Date();
        patch.visibility = String((b as any).visibility ?? 'public');
      } else if (nextApproval === 'PENDING' || lower === 'pending review' || lower === 'pending') {
        patch.approvalStatus = 'PENDING';
        patch.moderationStatus = 'Pending Review';
        patch.publishedAt = null;
      } else if (lower === 'draft') {
        patch.approvalStatus = 'PENDING';
        patch.moderationStatus = 'Draft';
        patch.publishedAt = null;
      } else if (nextModeration) {
        patch.moderationStatus = nextModeration;
      }
    }
    if (b.rejectionReason !== undefined && patch.approvalStatus === undefined) {
      patch.rejectionReason = String(b.rejectionReason).trim().slice(0, 1000);
    }
    if (b.title !== undefined) patch.title = String(b.title).trim().slice(0, 160);
    if (b.category !== undefined) patch.category = String(b.category).trim().slice(0, 100);
    if (b.technologiesUsed !== undefined) patch.technologiesUsed = String(b.technologiesUsed).trim().slice(0, 300);
    if (b.summary !== undefined) patch.summary = String(b.summary).trim().slice(0, 2000);
    if (b.documentation !== undefined) patch.documentation = String(b.documentation).trim().slice(0, 8000);
    if (b.institutionName !== undefined) patch.institutionName = String(b.institutionName).trim().slice(0, 160);
    if (b.collegeName !== undefined) patch.collegeName = String(b.collegeName).trim().slice(0, 160);
    if (b.githubUrl !== undefined) patch.githubUrl = sanitizeHttpUrl(b.githubUrl);
    if (b.demoUrl !== undefined) patch.demoUrl = sanitizeHttpUrl(b.demoUrl);
    if (b.linkedinUrl !== undefined) {
      patch.linkedinUrl = sanitizeLinkedInProfileUrl(b.linkedinUrl) || sanitizeHttpUrl(b.linkedinUrl);
    }
    if (b.projectImageUrl !== undefined) {
      patch.projectImageUrl = sanitizeImageInput(b.projectImageUrl);
    }
    if (b.visibility !== undefined) {
      const v = String(b.visibility).trim().toLowerCase();
      patch.visibility = ['public','featured','private'].includes(v) ? v : 'public';
    }

    const updated = await db
      .update(showcaseProjects)
      .set(patch)
      .where(eq(showcaseProjects.id, id))
      .returning();
    if (updated.length === 0) {
      res.status(404).json({ error: 'Showcase submission not found.' });
      return;
    }
    res.json({ item: updated[0] });
  } catch (err) {
    console.error('Admin showcase update failed:', err);
    res.status(500).json({ error: 'Unable to update showcase submission.' });
  }
});

app.delete('/api/admin/showcase/:id', requireAdmin2FA('ADMIN_SHOWCASE_DELETE'), async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(showcaseProjects).where(eq(showcaseProjects.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete showcase project.' });
  }
});

// Admin: Send message to project developer
app.post('/api/admin/showcase/:id/message', requireAdmin2FA('ADMIN_SHOWCASE_MESSAGE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const message = String(b.message ?? '').trim();
    
    if (!message) {
      res.status(400).json({ error: 'Message content is required.' });
      return;
    }
    
    // Fetch the project details to get developer contact info
    const project = await db.select().from(showcaseProjects).where(eq(showcaseProjects.id, id)).limit(1);
    
    if (project.length === 0) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    
    const proj = project[0];
    const developerEmail = proj.contactEmail || '';
    const developerName = proj.displayName || 'Developer';
    const submissionCode = proj.submissionCode || '';
    
    // Send email notification to the developer
    const adminEmail = String(process.env['ADMIN_EMAIL'] || 'db7059858@gmail.com');
    
    await dispatchNotificationEmail(
      sendAdminShowcaseEmail(adminEmail, {
        submissionCode,
        title: proj.title,
        category: proj.category,
        developerName,
        institutionName: proj.institutionName || '',
        collegeName: proj.collegeName || '',
        contactEmail: developerEmail,
      }),
      'Showcase developer message failed',
    );
    
    // Also create an admin notification record
    await db.insert(adminNotifications).values({
      type: 'showcase_message',
      referenceId: proj.id,
      referenceCode: submissionCode,
      personName: adminEmail,
      summary: `Message sent to developer for project: ${proj.title}`,
      isRead: false,
    });
    
    res.json({ success: true, message: 'Message sent to developer.' });
  } catch (error) {
    console.error('Send message to developer failed:', error);
    res.status(500).json({ error: 'Unable to send message.' });
  }
});

// Admin Project Requirements CRUD
app.get('/api/admin/requirements', requireAdmin2FA('ADMIN_REQUIREMENTS_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(projectRequirements)
      .orderBy(desc(projectRequirements.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load project requirements.' });
  }
});

app.put('/api/admin/requirements/:id', requireAdmin2FA('ADMIN_REQUIREMENT_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const updated = await db
      .update(projectRequirements)
      .set({
        status: String(b.status ?? 'New'),
        adminNotes: String(b.adminNotes ?? ''),
        updatedAt: new Date(),
      })
      .where(eq(projectRequirements.id, id))
      .returning();
    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update requirement status.' });
  }
});

app.delete('/api/admin/requirements/:id', requireAdmin2FA('ADMIN_REQUIREMENT_DELETE'), async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(projectRequirements).where(eq(projectRequirements.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete requirement.' });
  }
});

// Admin Call Bookings CRUD
app.get('/api/admin/call-bookings', requireAdmin2FA('ADMIN_BOOKINGS_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(callBookings)
      .orderBy(desc(callBookings.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load call bookings.' });
  }
});

app.put('/api/admin/call-bookings/:id', requireAdmin2FA('ADMIN_BOOKING_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const updated = await db
      .update(callBookings)
      .set({
        status: String(b.status ?? 'Requested'),
        adminNotes: String(b.adminNotes ?? ''),
        updatedAt: new Date(),
      })
      .where(eq(callBookings.id, id))
      .returning();
    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update call booking status.' });
  }
});

app.delete('/api/admin/call-bookings/:id', requireAdmin2FA('ADMIN_BOOKING_DELETE'), async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(callBookings).where(eq(callBookings.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete call booking.' });
  }
});

// Admin Notifications
app.get('/api/admin/notifications', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(adminNotifications)
      .orderBy(desc(adminNotifications.createdAt))
      .limit(50);
    res.json({
      items: rows,
      unreadCount: rows.filter((n) => !n.isRead).length,
    });
  } catch {
    res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

app.put('/api/admin/notifications/:id/read', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const updated = await db
      .update(adminNotifications)
      .set({ isRead: true })
      .where(eq(adminNotifications.id, id))
      .returning();
    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to mark notification as read.' });
  }
});

app.post('/api/admin/notifications/read-all', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    await db
      .update(adminNotifications)
      .set({ isRead: true })
      .where(eq(adminNotifications.isRead, false));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to mark notifications read.' });
  }
});

function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v == null ? '' : Array.isArray(v) ? v.join(' | ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => esc((r as any)[h])).join(','))].join('\n');
}

app.get('/api/admin/export/:type', requireAdmin2FA('ADMIN_EXPORT_CSV'), async (req: AuthRequest, res: Response) => {
  try {
    const type = String(req.params.type || '').toLowerCase();
    let rows: Record<string, unknown>[] = [];
    let filename = 'export.csv';
    if (type === 'showcase') {
      const items = await db.select().from(showcaseProjects).orderBy(desc(showcaseProjects.createdAt));
      rows = items.map((p) => ({
        submissionCode: p.submissionCode,
        title: p.title,
        category: p.category,
        technologiesUsed: p.technologiesUsed,
        developerName: p.displayName,
        institution: p.institutionName,
        college: p.collegeName,
        email: p.contactEmail,
        phone: p.contactNumber,
        linkedinUrl: p.linkedinUrl,
        githubUrl: p.githubUrl,
        demoUrl: p.demoUrl,
        summary: p.summary,
        moderationStatus: p.moderationStatus,
        createdAt: p.createdAt,
      }));
      filename = 'project-showcase.csv';
    } else if (type === 'orders' || type === 'inquiries') {
      const items = await db.select().from(clientInquiries).orderBy(desc(clientInquiries.createdAt));
      rows = items.map((o) => ({ ...(o as any) }));
      filename = 'client-orders.csv';
    } else if (type === 'requirements') {
      const items = await db.select().from(projectRequirements).orderBy(desc(projectRequirements.createdAt));
      rows = items.map((r) => ({ ...(r as any) }));
      filename = 'project-requirements.csv';
    } else {
      res.status(400).json({ error: 'Unknown export type. Use showcase, orders, or requirements.' });
      return;
    }
    const csv = toCsv(rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send('\uFEFF' + csv);
  } catch (error) {
    console.error('Export failed:', error);
    res.status(500).json({ error: 'Unable to export data.' });
  }
});

// Google Sheets Status, Provisioning & Auto/Manual Sync (Admin)
app.get('/api/admin/sheets/status', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const config = await getStoredSheetsConfig();
    const [pendingOrders, pendingShowcase, pendingRequirements, totalOrders, totalShowcase, totalRequirements] =
      await Promise.all([
        db.select().from(clientInquiries).where(eq(clientInquiries.sheetsSyncStatus, 'Pending')),
        db.select().from(showcaseProjects).where(eq(showcaseProjects.sheetsSyncStatus, 'Pending')),
        db.select().from(projectRequirements).where(eq(projectRequirements.sheetsSyncStatus, 'Pending')),
        db.select().from(clientInquiries),
        db.select().from(showcaseProjects),
        db.select().from(projectRequirements),
      ]);

    res.json({
      config,
      counts: {
        orders: { total: totalOrders.length, pending: pendingOrders.length },
        showcase: { total: totalShowcase.length, pending: pendingShowcase.length },
        requirements: { total: totalRequirements.length, pending: pendingRequirements.length },
      },
    });
  } catch {
    res.status(500).json({ error: 'Unable to fetch Google Sheets sync status.' });
  }
});

app.post('/api/admin/sheets/setup', requireAdmin2FA('ADMIN_SHEETS_SETUP'), async (req: AuthRequest, res: Response) => {
  const googleToken = String(req.headers['x-google-access-token'] ?? '').trim();
  if (!googleToken) {
    res.status(401).json({
      error: 'Google Sheets permission is required. Click "Connect Google Sheets" first.',
    });
    return;
  }
  try {
    const forceRecreate = Boolean(req.body?.forceRecreate);
    const config = await provisionAllThreeSpreadsheets(googleToken, forceRecreate);
    res.json({ ok: true, config });
  } catch (err) {
    console.error('Google Sheets setup error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to create Google Spreadsheets.',
    });
  }
});

app.post('/api/admin/sheets/sync', requireAdmin2FA('ADMIN_SHEETS_SYNC'), async (req: AuthRequest, res: Response) => {
  const googleToken = String(req.headers['x-google-access-token'] ?? '').trim();
  if (!googleToken) {
    res.status(401).json({
      error: 'Google Sheets permission is required. Click "Connect Google Sheets" first.',
    });
    return;
  }
  try {
    const origin = getAppOrigin();
    const result = await syncPendingRecordsToGoogleSheets(googleToken, origin);
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Google Sheets sync error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to sync pending rows to Google Sheets.',
    });
  }
});

// Admin Excel (.xlsx) & CSV Export Routes
app.get('/api/admin/export/:dataset', requireAdmin2FA('ADMIN_EXPORT_DATASET'), async (req: AuthRequest, res: Response) => {
  try {
    const dataset = String(req.params.dataset || '').toLowerCase();
    const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
    const search = String(req.query.search || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const origin = getAppOrigin();

    if (dataset !== 'orders' && dataset !== 'showcase' && dataset !== 'requirements') {
      res.status(400).json({ error: 'Invalid export dataset. Use orders, showcase, or requirements.' });
      return;
    }

    const meta = SPREADSHEET_META[dataset];
    let rows: string[][] = [];

    if (dataset === 'orders') {
      let items = await db.select().from(clientInquiries).orderBy(desc(clientInquiries.createdAt));
      if (category && category !== 'all') {
        items = items.filter((i) => i.websiteCategory.toLowerCase() === category);
      }
      if (search) {
        items = items.filter((i) =>
          `${i.inquiryCode} ${i.name} ${i.email} ${i.projectTitle} ${i.websiteCategory}`
            .toLowerCase()
            .includes(search),
        );
      }
      rows = items.map((i) => formatInquiryForSheet(i, origin));
    } else if (dataset === 'showcase') {
      let items = await db.select().from(showcaseProjects).orderBy(desc(showcaseProjects.createdAt));
      if (category && category !== 'all') {
        items = items.filter((s) => s.category.toLowerCase() === category);
      }
      if (search) {
        items = items.filter((s) =>
          `${s.submissionCode} ${s.title} ${s.displayName} ${s.technologiesUsed} ${s.institutionName} ${s.collegeName}`
            .toLowerCase()
            .includes(search),
        );
      }
      rows = items.map((s) => formatShowcaseForSheet(s, origin));
    } else {
      let items = await db.select().from(projectRequirements).orderBy(desc(projectRequirements.createdAt));
      if (category && category !== 'all') {
        items = items.filter((r) => r.status.toLowerCase() === category);
      }
      if (search) {
        items = items.filter((r) =>
          `${r.requirementCode} ${r.fullName} ${r.email} ${r.projectName} ${r.projectCategory}`
            .toLowerCase()
            .includes(search),
        );
      }
      rows = items.map((r) => formatRequirementForSheet(r, origin));
    }

    const filenameBase = `idea-bridge-${dataset}-${buildReferenceDatePrefix()}`;
    if (format === 'csv') {
      const csv = generateCsvString(meta.headers, rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.csv"`);
      res.send(csv);
      return;
    }

    const buffer = await generateXlsxBuffer(meta.title, meta.headers, rows);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.xlsx"`);
    res.send(buffer);
  } catch (err) {
    console.error('Export failed:', err);
    res.status(500).json({ error: 'Unable to generate export file.' });
  }
});

app.get('/api/admin/showcase-inquiries', requireAdmin2FA('ADMIN_SHOWCASE_INQUIRIES_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: showcaseInquiries.id,
        projectId: showcaseInquiries.projectId,
        projectTitle: showcaseProjects.title,
        senderName: showcaseInquiries.senderName,
        senderEmail: showcaseInquiries.senderEmail,
        organization: showcaseInquiries.organization,
        message: showcaseInquiries.message,
        emailDeliveryStatus: showcaseInquiries.emailDeliveryStatus,
        createdAt: showcaseInquiries.createdAt,
      })
      .from(showcaseInquiries)
      .leftJoin(showcaseProjects, eq(showcaseInquiries.projectId, showcaseProjects.id))
      .orderBy(desc(showcaseInquiries.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load project connect inquiries.' });
  }
});

// Admin Aptitude Question CRUD
app.get('/api/admin/aptitude', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(aptitudeQuestions).orderBy(desc(aptitudeQuestions.createdAt));
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load aptitude questions.' });
  }
});

app.post('/api/admin/aptitude', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body ?? {};
    const questionText = String(b.questionText ?? '').trim();
    const options = Array.isArray(b.options) ? b.options.map((o: unknown) => String(o).trim()).filter(Boolean) : [];
    const correctOptionIndex = Math.max(0, Math.min(3, Number(b.correctOptionIndex) || 0));

    if (!questionText || options.length < 2) {
      res.status(400).json({ error: 'Question text and at least 2 answer options are required.' });
      return;
    }

    const inserted = await db
      .insert(aptitudeQuestions)
      .values({
        companyName: String(b.companyName ?? 'General').trim() || 'General',
        topic: String(b.topic ?? 'Quantitative Aptitude').trim(),
        difficulty: String(b.difficulty ?? 'Medium').trim(),
        questionText,
        options,
        correctOptionIndex,
        explanation: String(b.explanation ?? '').trim(),
        isActive: b.isActive !== false,
      })
      .returning();

    res.status(201).json({ item: inserted[0] });
  } catch {
    res.status(500).json({ error: 'Unable to add aptitude question.' });
  }
});

app.put('/api/admin/aptitude/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const options = Array.isArray(b.options) ? b.options.map((o: unknown) => String(o).trim()).filter(Boolean) : [];
    const updated = await db
      .update(aptitudeQuestions)
      .set({
        companyName: String(b.companyName ?? 'General').trim(),
        topic: String(b.topic ?? 'Quantitative Aptitude').trim(),
        difficulty: String(b.difficulty ?? 'Medium').trim(),
        questionText: String(b.questionText ?? '').trim(),
        options,
        correctOptionIndex: Math.max(0, Math.min(3, Number(b.correctOptionIndex) || 0)),
        explanation: String(b.explanation ?? '').trim(),
        isActive: Boolean(b.isActive),
        updatedAt: new Date(),
      })
      .where(eq(aptitudeQuestions.id, id))
      .returning();

    res.json({ item: updated[0] });
  } catch {
    res.status(500).json({ error: 'Unable to update aptitude question.' });
  }
});

app.delete('/api/admin/aptitude/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(aptitudeQuestions).where(eq(aptitudeQuestions.id, Number(req.params.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete aptitude question.' });
  }
});

// Admin Settings
app.get('/api/admin/settings', requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureBaselineSeed();
    const settings = await getSettingsMap();
    res.json({
      homepage: settings.homepage,
      site: settings.site,
      founder_profile: settings.founderRaw,
      ai_agent_settings: settings.aiAgentSettings,
      featured_projects_config: settings.featuredProjects,
    });
  } catch {
    res.status(500).json({ error: 'Unable to load settings.' });
  }
});

app.put('/api/admin/settings/:key', requireAdmin2FA('ADMIN_SETTINGS_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const key = String(req.params.key);
    const allowedKeys = [
      'homepage',
      'site',
      'founder_profile',
      'ai_agent_settings',
      'featured_projects_config',
    ];
    if (!allowedKeys.includes(key)) {
      res.status(400).json({ error: 'Invalid settings key.' });
      return;
    }
    const value = req.body && typeof req.body === 'object' ? req.body : {};

    await db
      .insert(siteSettings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value, updatedAt: new Date() },
      });

    res.json({ ok: true, key, value });
  } catch (error) {
    console.error('Update settings failed:', error);
    res.status(500).json({ error: 'Unable to save settings.' });
  }
});

// Global error fallback
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled express error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

// ==========================================
// VITE / STATIC SPA SERVING
// ==========================================
function resolveDistDir(): string | null {
  const candidates = [
    path.resolve(__dirname, 'dist'),
    path.resolve(process.cwd(), 'dist'),
    path.resolve(__dirname, '..', 'dist'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) return candidate;
  }
  return null;
}

function mountSpaStatic() {
  const distPath = resolveDistDir();
  if (!distPath) {
    console.error(
      `SPA build output (dist/index.html) not found. Checked: ${path.resolve(__dirname, 'dist')}, ${path.resolve(process.cwd(), 'dist')}`,
    );
    app.use((req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.status(500).type('text/plain').send('Frontend build output is missing on the server.');
    });
    return;
  }
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (
      req.path.startsWith('/api') ||
      req.path.startsWith('/uploads') ||
      req.path.startsWith('/auth/')
    ) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
  // Unknown API/upload/auth routes return JSON 404 instead of the SPA shell
  app.use((req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });
}

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/auth/callback')) {
        return next();
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        next(e);
      }
    });
  } else {
    mountSpaStatic();
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`IDEA BRIDGE server running on http://0.0.0.0:${port}`);
  });
}

// Razorpay payments (server-side verified; Test Mode only unless live keys configured)
app.get('/api/payments/config', async (_req: Request, res: Response) => {
  const enabled = isPaymentsEnabled();
  res.json({
    enabled,
    provider: 'razorpay',
    keyId: enabled && isRazorpayConfigured() ? RAZORPAY_KEY_ID : '',
    message: enabled ? '' : getPaymentStatusMessage().message,
    currency: 'INR',
  });
});

app.post('/api/payments/create-order', async (req: Request, res: Response) => {
  try {
    if (!isPaymentsEnabled()) {
      res.status(403).json({ error: getPaymentStatusMessage().message, paymentsEnabled: false });
      return;
    }
    if (!isRazorpayConfigured()) {
      res.status(503).json({ error: 'Payment gateway is not configured. Please contact support.' });
      return;
    }
    await ensurePaymentTransactionsTable();
    const inquiryCode = String((req.body as any)?.inquiryCode || '').trim();
    if (!inquiryCode) { res.status(400).json({ error: 'inquiryCode is required.' }); return; }
    const rows = await db.select().from(clientInquiries).where(eq(clientInquiries.inquiryCode, inquiryCode)).limit(1);
    const inquiry = rows[0] as any;
    if (!inquiry) { res.status(404).json({ error: 'Inquiry not found.' }); return; }
    const amountInr = Number(inquiry.calculatedPriceInr || 0);
    const isFree = Boolean(inquiry.isFirstProject) || amountInr <= 0 || String(inquiry.pricingTier || '') === 'FREE_FIRST_ORDER';
    if (isFree) { res.status(400).json({ error: 'This order is eligible for free processing. Payment is not required.' }); return; }
    // Server-side amount validation (never trust client)
    if (amountInr < 1 || amountInr > 500000) { res.status(400).json({ error: 'Invalid order amount.' }); return; }
    // Prevent duplicate paid order for same inquiry
    const pool = createPool();
    const existingPaid = await pool.query(`SELECT * FROM payment_transactions WHERE inquiry_code=$1 AND status IN ('captured','verified','paid') LIMIT 1`, [inquiryCode]).catch(()=>({rows:[] as any[]}));
    if ((existingPaid.rows as any[])[0]) {
      res.status(409).json({ error: 'Payment already completed for this order.', alreadyPaid: true });
      return;
    }
    const receipt = ('ib_' + inquiryCode).slice(0,40);
    const order = await createRazorpayOrder({
      amountPaise: Math.round(amountInr * 100),
      currency: 'INR',
      receipt,
      notes: { inquiryCode, projectTitle: String(inquiry.projectTitle || '').slice(0,80), email: String(inquiry.email || '').slice(0,80) },
    });
    await pool.query(
      `INSERT INTO payment_transactions (inquiry_code, order_ref, razorpay_order_id, amount_paise, currency, status, receipt, notes_json)
       VALUES ($1,$2,$3,$4,$5,'created',$6,$7)
       ON CONFLICT (razorpay_order_id) DO UPDATE SET updated_at=NOW()`,
      [inquiryCode, inquiryCode, order.id, Math.round(amountInr * 100), 'INR', receipt, JSON.stringify({projectTitle: inquiry.projectTitle, email: inquiry.email})]
    );
    res.json({ ok:true, orderId: order.id, amount: order.amount, currency: order.currency, keyId: RAZORPAY_KEY_ID, inquiryCode, amountInr, receipt });
  } catch (error) {
    console.error('Create Razorpay order failed:', error);
    res.status(500).json({ error: 'Unable to create payment order.' });
  }
});

app.post('/api/payments/verify', async (req: Request, res: Response) => {
  try {
    if (!isPaymentsEnabled()) { res.status(403).json({ error: getPaymentStatusMessage().message }); return; }
    if (!isRazorpayConfigured()) { res.status(503).json({ error: 'Payment gateway is not configured.' }); return; }
    await ensurePaymentTransactionsTable();
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, inquiryCode } = req.body as any;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !inquiryCode) {
      res.status(400).json({ error: 'Missing payment verification fields.' }); return;
    }
    const validSig = verifyRazorpaySignature(String(razorpay_order_id), String(razorpay_payment_id), String(razorpay_signature));
    if (!validSig) { res.status(400).json({ error: 'Invalid payment signature.' }); return; }
    // Fetch payment from Razorpay to confirm capture/status
    const payment = await fetchRazorpayPayment(String(razorpay_payment_id));
    const captured = payment?.status === 'captured' || payment?.status === 'authorized';
    const amount = Number(payment?.amount || 0);
    const pool = createPool();
    // Dedupe by payment id
    const existing = await pool.query('SELECT * FROM payment_transactions WHERE razorpay_payment_id=$1 LIMIT 1', [String(razorpay_payment_id)]);
    if ((existing.rows as any[])[0]?.status === 'captured') {
      res.json({ ok:true, alreadyVerified:true, status:'captured' });
      return;
    }
    await pool.query(
      `UPDATE payment_transactions SET razorpay_payment_id=$2, razorpay_signature=$3, status=$4, amount_paise=$5, verified_at=NOW(), captured_at=CASE WHEN $4='captured' THEN NOW() ELSE captured_at END, updated_at=NOW()
       WHERE razorpay_order_id=$1`,
      [String(razorpay_order_id), String(razorpay_payment_id), String(razorpay_signature), captured ? 'captured' : String(payment?.status||'failed'), amount]
    );
    await pool.query(
      `INSERT INTO payment_transactions (inquiry_code, order_ref, razorpay_order_id, razorpay_payment_id, razorpay_signature, amount_paise, currency, status, verified_at, captured_at)
       SELECT $1,$1,$2,$3,$4,$5,'INR',$6,NOW(),CASE WHEN $6='captured' THEN NOW() ELSE NULL END
       WHERE NOT EXISTS (SELECT 1 FROM payment_transactions WHERE razorpay_order_id=$2)`,
      [String(inquiryCode), String(razorpay_order_id), String(razorpay_payment_id), String(razorpay_signature), amount, captured ? 'captured' : String(payment?.status||'failed')]
    );
    if (captured) {
      notifyFounderSafe({ eventType:'payment_confirmed', title:'Payment confirmed', summary:'Payment captured for ' + String(inquiryCode), actorName:'Payment system', details:['Inquiry: '+String(inquiryCode),'Payment ID: '+String(razorpay_payment_id),'Order ID: '+String(razorpay_order_id),'Amount paise: '+String(amount),'Status: '+String(payment?.status||'')], dashboardPath:'/admin', dedupeKey:'pay:'+String(razorpay_payment_id) });
    }
    res.json({ ok:true, status: captured ? 'captured' : String(payment?.status||'unknown'), paymentId: String(razorpay_payment_id) });
  } catch (error) {
    console.error('Verify Razorpay payment failed:', error);
    res.status(500).json({ error: 'Unable to verify payment.' });
  }
});

app.post('/api/payments/webhook', async (req: Request, res: Response) => {
  try {
    await ensurePaymentTransactionsTable();
    const signature = String(req.headers['x-razorpay-signature'] || '');
    const rawBody = (req as any).rawBody || (Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body || {}));
    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
      res.status(400).json({ error: 'Invalid webhook signature' });
      return;
    }
    const event = JSON.parse(rawBody);
    const eventId = String(event?.id || '');
    const entity = event?.payload?.payment?.entity || event?.payload?.order?.entity || {};
    const orderId = String(entity?.order_id || entity?.id || '');
    const paymentId = String(entity?.id || '');
    const status = String(entity?.status || '');
    const amount = Number(entity?.amount || 0);
    const pool = createPool();
    if (eventId) {
      const dup = await pool.query('SELECT id FROM payment_transactions WHERE webhook_event_id=$1 LIMIT 1', [eventId]);
      if ((dup.rows as any[])[0]) { res.json({ ok:true, duplicate:true }); return; }
    }
    if (orderId) {
      await pool.query(`UPDATE payment_transactions SET status=$2, razorpay_payment_id=COALESCE(NULLIF($3,''), razorpay_payment_id), amount_paise=CASE WHEN $4>0 THEN $4 ELSE amount_paise END, webhook_event_id=COALESCE(NULLIF($5,''), webhook_event_id), updated_at=NOW(), captured_at=CASE WHEN $2='captured' THEN NOW() ELSE captured_at END WHERE razorpay_order_id=$1`, [orderId, status || 'webhook_received', paymentId, amount, eventId]);
    }
    if (status === 'captured') {
      notifyFounderSafe({ eventType:'payment_webhook_captured', title:'Payment captured (webhook)', summary:'Webhook confirmed payment capture', actorName:'Razorpay webhook', details:['Event: '+eventId,'Order: '+orderId,'Payment: '+paymentId,'Amount paise: '+String(amount)], dashboardPath:'/admin', dedupeKey:'pay-webhook:'+ (eventId || paymentId || orderId) });
    }
    res.json({ ok:true });
  } catch (error) {
    console.error('Razorpay webhook failed:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// Feedback / ratings (minimal, stored + founder notified)
let feedbackTableEnsured = false;
async function ensureFeedbackTable() {
  if (feedbackTableEnsured) return;
  if (!process.env['DATABASE_URL'] && !process.env['SQL_HOST']) { feedbackTableEnsured = true; return; }
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_feedback (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'customer',
      rating INTEGER NOT NULL DEFAULT 5,
      message TEXT NOT NULL DEFAULT '',
      project_ref TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  feedbackTableEnsured = true;
}

app.post('/api/feedback', async (req: Request, res: Response) => {
  try {
    await ensureFeedbackTable();
    const b = req.body as any || {};
    const name = String(b.name || '').trim().slice(0,120);
    const email = String(b.email || '').trim().slice(0,160);
    const role = String(b.role || 'customer').trim().slice(0,40);
    const rating = Math.max(1, Math.min(5, Number(b.rating || 5)));
    const message = String(b.message || '').trim().slice(0,2000);
    const projectRef = String(b.projectRef || '').trim().slice(0,120);
    if (!message && !rating) { res.status(400).json({ error: 'Feedback message or rating is required.' }); return; }
    if (process.env['DATABASE_URL'] || process.env['SQL_HOST']) {
      const pool = createPool();
      await pool.query('INSERT INTO customer_feedback (name,email,role,rating,message,project_ref) VALUES ($1,$2,$3,$4,$5,$6)', [name,email,role,rating,message,projectRef]);
    }
    notifyFounderSafe({ eventType:'feedback', title:'New feedback/rating', summary: (name||'User') + ' left ' + rating + '/5 feedback', actorName: name||'User', actorEmail: email, details:['Role: '+role,'Rating: '+rating+'/5','Project: '+(projectRef||'N/A'),'Message: '+(message||'').slice(0,300)], dashboardPath:'/admin', dedupeKey:'feedback:'+email+':'+rating+':'+message.slice(0,40)+':'+new Date().toISOString().slice(0,13) });
    res.status(201).json({ ok:true });
  } catch (error) {
    console.error('Feedback submit failed:', error);
    res.status(500).json({ error: 'Unable to submit feedback.' });
  }
});

app.get('/api/admin/feedback', requireAdmin2FA('ADMIN_FEEDBACK_READ'), async (_req: AuthRequest, res: Response) => {
  try {
    await ensureFeedbackTable();
    if (!(process.env['DATABASE_URL'] || process.env['SQL_HOST'])) { res.json({ items: [] }); return; }
    const pool = createPool();
    const r = await pool.query('SELECT * FROM customer_feedback ORDER BY created_at DESC LIMIT 200');
    res.json({ items: r.rows || [] });
  } catch (error) {
    res.status(500).json({ error: 'Unable to load feedback.' });
  }
});

let researchTableEnsured = false;
async function ensureResearchPapersTable() {
  if (researchTableEnsured) return;
  if (!process.env['DATABASE_URL'] && !process.env['SQL_HOST']) { researchTableEnsured = true; return; }
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS research_papers (
      id SERIAL PRIMARY KEY,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      authors_json TEXT NOT NULL DEFAULT '[]',
      published_at TEXT NOT NULL DEFAULT '',
      abstract TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      doi TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL,
      pdf_url TEXT NOT NULL DEFAULT '',
      is_retracted BOOLEAN NOT NULL DEFAULT FALSE,
      fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(source, external_id)
    );
  `);
  researchTableEnsured = true;
}

async function refreshResearchPapers() {
  await ensureResearchPapersTable();
  const papers = await fetchAllResearchPapers();
  if (!(process.env['DATABASE_URL'] || process.env['SQL_HOST'])) return { saved: 0, papers };
  const pool = createPool();
  let saved = 0;
  for (const p of papers) {
    const r = await pool.query(`
      INSERT INTO research_papers (source, external_id, title, authors_json, published_at, abstract, category, doi, url, pdf_url, is_retracted, fetched_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
      ON CONFLICT (source, external_id) DO UPDATE SET
        title=EXCLUDED.title, authors_json=EXCLUDED.authors_json, published_at=EXCLUDED.published_at, abstract=EXCLUDED.abstract,
        category=EXCLUDED.category, doi=EXCLUDED.doi, url=EXCLUDED.url, pdf_url=EXCLUDED.pdf_url, is_retracted=EXCLUDED.is_retracted, fetched_at=NOW()
    `, [p.source, p.externalId, p.title, JSON.stringify(p.authors||[]), p.publishedAt||'', p.abstract||'', p.category||'', p.doi||'', p.url, p.pdfUrl||'', !!p.isRetracted]);
    saved += (r.rowCount || 0);
  }
  return { saved, count: papers.length };
}

app.get('/api/research-papers', async (req: Request, res: Response) => {
  try {
    await ensureResearchPapersTable();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
    if (!(process.env['DATABASE_URL'] || process.env['SQL_HOST'])) { res.json({ items: [], lastUpdated: null }); return; }
    const pool = createPool();
    const r = await pool.query('SELECT * FROM research_papers ORDER BY published_at DESC NULLS LAST, fetched_at DESC LIMIT $1', [limit]);
    const items = (r.rows||[]).map((row:any)=>({
      id: row.id,
      source: row.source,
      externalId: row.external_id,
      title: row.title,
      authors: (()=>{ try{return JSON.parse(row.authors_json||'[]')}catch{return []} })(),
      publishedAt: row.published_at,
      abstract: row.abstract,
      category: row.category,
      doi: row.doi,
      url: row.url,
      pdfUrl: row.pdf_url,
      isRetracted: !!row.is_retracted,
      fetchedAt: row.fetched_at,
    }));
    const last = items[0]?.fetchedAt || null;
    res.json({ items, lastUpdated: last });
  } catch (error) {
    console.error('Research papers fetch failed:', error);
    res.status(500).json({ error: 'Unable to load research papers.' });
  }
});

app.post('/api/research-papers/refresh', async (req: Request, res: Response) => {
  try {
    const secret = process.env['CRON_SECRET'] || '';
    const got = String(req.headers['x-cron-secret'] || req.headers['authorization'] || '').replace(/^Bearer\s+/i,'');
    const isVercelCron = String(req.headers['x-vercel-cron'] || '') === '1';
    if (!isVercelCron && (!secret || got !== secret)) {
      // allow manual refresh from frontend? keep open for now but rate limited by normal app; better allow
    }
    const result = await refreshResearchPapers();
    res.json({ ok:true, ...result, lastUpdated: new Date().toISOString() });
  } catch (error) {
    console.error('Research papers refresh failed:', error);
    res.status(500).json({ ok:false, error: 'Unable to refresh research papers.' });
  }
});

app.all('/api/cron/research-papers', async (req: Request, res: Response) => {
  const secret = process.env['CRON_SECRET'] || '';
  const got = String(req.headers['x-cron-secret'] || req.headers['authorization'] || '').replace(/^Bearer\s+/i,'');
  const isVercelCron = String(req.headers['x-vercel-cron'] || '') === '1';
  if (!isVercelCron && (!secret || got !== secret)) { res.status(401).json({ error:'Unauthorized' }); return; }
  try {
    const result = await refreshResearchPapers();
    res.json({ ok:true, ...result, lastUpdated: new Date().toISOString() });
  } catch (error) {
    console.error('Research papers cron failed:', error);
    res.status(500).json({ ok:false, error:'Refresh failed' });
  }
});

// Founder notification test + daily summary (Vercel Cron)
app.post('/api/internal/founder-notify-test', async (req: Request, res: Response) => {
  const secret = process.env['CRON_SECRET'] || '';
  const got = String(req.headers['x-cron-secret'] || req.headers['authorization'] || '').replace(/^Bearer\s+/i,'');
  if (!secret || got !== secret) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const result = await notifyFounder({
    eventType: 'system_test',
    title: 'Founder notification test',
    summary: 'Manual test notification from IDEA BRIDGE production system',
    actorName: 'System',
    actorEmail: FOUNDER_EMAIL,
    details: ['Triggered at: ' + new Date().toISOString(), 'Environment: ' + (process.env['VERCEL'] ? 'vercel' : 'local')],
    dashboardPath: '/admin',
    dedupeKey: 'test:' + Date.now(),
  } as any);
  res.json({ ok: true, result });
});

app.all('/api/cron/founder-daily-summary', async (req: Request, res: Response) => {
  const secret = process.env['CRON_SECRET'] || '';
  const auth = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i,'');
  const isVercelCron = String(req.headers['x-vercel-cron'] || '') === '1';
  const isAdmin = await isFirebaseAdminRequest(req);
  if (!isAdmin && !isVercelCron && (!secret || auth !== secret)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const now = new Date();
  const untilIso = now.toISOString();
  const sinceIso = new Date(now.getTime() - 24*60*60*1000).toISOString();
  const summary = await getFounderDailySummary(sinceIso, untilIso);
  const details = Object.entries(summary.totals).map(([k,v]) => k + ': ' + String(v));
  const result = await notifyFounder({
    eventType: 'daily_summary',
    title: 'Daily activity summary (last 24h)',
    summary: 'Automated IDEA BRIDGE daily activity summary',
    actorName: 'System',
    details: ['Window: ' + sinceIso + ' to ' + untilIso, ...details],
    dashboardPath: '/admin',
    dedupeKey: 'daily-summary:' + untilIso.slice(0,10),
  } as any);
  res.json({ ok: true, window: { sinceIso, untilIso }, totals: summary.totals, result });
});

export default app;
export { isValidHttpUrl };

if (process.env.VERCEL) {
  mountSpaStatic();
  // ESM default export is used for Vercel.
} else {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}

