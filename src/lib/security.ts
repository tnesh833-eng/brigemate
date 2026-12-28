import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  profiles,
  twoFactorVerifications,
  userTwoFactor,
} from '../db/schema.ts';
import { adminAuth, type DecodedIdToken } from './firebase-admin.ts';
import { getLinkedInUserFromRequest } from './oauthHelpers.ts';

// ==========================================
// 1. CRYPTO & TOTP (RFC 6238) HELPERS
// ==========================================
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function getEncryptionKey(): Buffer {
  const raw =
    process.env['TWO_FACTOR_ENCRYPTION_KEY'] ||
    process.env['SESSION_SECRET'] ||
    process.env['DATABASE_URL'] ||
    'ideabridge-local-dev-2fa-encryption-key';
  if (
    process.env['NODE_ENV'] === 'production' &&
    !process.env['TWO_FACTOR_ENCRYPTION_KEY'] &&
    !process.env['SESSION_SECRET']
  ) {
    console.warn('[SECURITY] TWO_FACTOR_ENCRYPTION_KEY is not set; falling back to derived key.');
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(payload: string): string {
  const parts = String(payload || '').split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted secret format.');
  const [ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = String(input || '')
    .toUpperCase()
    .replace(/=+$/g, '')
    .replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(accountLabel: string, secretBase32: string, issuer = 'IdeaBridge'): string {
  const safeIssuer = encodeURIComponent(issuer);
  const safeLabel = encodeURIComponent(`${issuer}:${accountLabel || 'user'}`);
  return `otpauth://totp/${safeLabel}?secret=${encodeURIComponent(secretBase32)}&issuer=${safeIssuer}&algorithm=SHA1&digits=6&period=30`;
}

export function generateTotpAtStep(secretBase32: string, step: number): string {
  const key = base32Decode(secretBase32);
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(step / 0x100000000), 0);
  counter.writeUInt32BE(step >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  codeInput: string,
  lastUsedStep?: number | null,
  windowSteps = 1,
): { valid: boolean; matchedStep?: number } {
  const code = String(codeInput || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return { valid: false };

  const currentStep = Math.floor(Date.now() / 30_000);
  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const step = currentStep + offset;
    if (lastUsedStep !== undefined && lastUsedStep !== null && step <= lastUsedStep) {
      continue;
    }
    const expected = generateTotpAtStep(secretBase32, step);
    const a = Buffer.from(code, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false };
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateRecoveryCodes(count = 8): { plaintext: string[]; hashes: string[] } {
  const plaintext: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
    plaintext.push(formatted);
    hashes.push(sha256Hex(formatted));
  }
  return { plaintext, hashes };
}

// ==========================================
// 2. AUDIT LOGGING (NEVER LOG SECRETS/OTPS)
// ==========================================
const SENSITIVE_KEY_RE = /password|otp|totp|secret|token|recovery|cookie|authorization|apikey|api_key|private_key/i;

function sanitizeAuditValue(val: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') return val.slice(0, 500);
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.slice(0, 20).map((item) => sanitizeAuditValue(item, depth + 1));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>).slice(0, 30)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeAuditValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(val).slice(0, 200);
}

export async function writeAuditLog(params: {
  req?: Request;
  actor?: AuthenticatedActor | null;
  actorId?: string;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  resourceType?: string;
  resourceId?: string | number;
  status?: 'SUCCESS' | 'DENIED' | 'FAILED';
  reason?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const ip =
      (params.req?.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      params.req?.ip ||
      '';
    const userAgent = String(params.req?.headers['user-agent'] || '').slice(0, 300);
    const sanitizedMeta = (sanitizeAuditValue(params.metadata || {}) as Record<string, unknown>) || {};

    await db.insert(auditLogs).values({
      actorId: String(params.actor?.actorId || params.actorId || 'anonymous').slice(0, 160),
      actorEmail: String(params.actor?.email || params.actorEmail || '').slice(0, 160),
      actorRole: String(params.actor?.role || params.actorRole || 'anonymous').slice(0, 60),
      action: String(params.action || 'UNKNOWN').slice(0, 120),
      resourceType: String(params.resourceType || '').slice(0, 80),
      resourceId: String(params.resourceId ?? '').slice(0, 120),
      status: params.status || 'SUCCESS',
      reason: String(params.reason || '').slice(0, 300),
      ipAddress: ip.slice(0, 100),
      userAgent,
      metadata: sanitizedMeta,
    });
  } catch (err) {
    console.error('[AUDIT] Failed to write audit log:', err);
  }
}

// ==========================================
// 3. UNIFIED ACTOR AUTHENTICATION
// ==========================================
export interface AuthenticatedActor {
  actorId: string;
  uid: string;
  linkedinSub: string;
  email: string;
  fullName: string;
  role: 'admin' | 'member' | 'user';
  isAdmin: boolean;
  authProvider: 'firebase' | 'linkedin' | 'supabase';
  firebaseToken?: DecodedIdToken;
  profile?: typeof profiles.$inferSelect;
  linkedinUser?: any;
}

const ADMIN_EMAILS = String(process.env['ADMIN_EMAIL'] || 'db7059858@gmail.com,tnesh833@gmail.com')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

function isAdminEmail(email?: string): boolean {
  const n = String(email || '').trim().toLowerCase();
  return Boolean(n && ADMIN_EMAILS.includes(n));
}

async function trySupabaseBearerActor(token: string): Promise<AuthenticatedActor | null> {
  try {
    const { getSupabaseAdmin, isSupabaseStorageConfigured } = await import('./supabase-storage.ts');
    // Supabase Auth verification requires URL+service key (same project config used by storage).
    if (!isSupabaseStorageConfigured()) return null;
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) return null;
    const user = data.user;
    const email = String(user.email || '').toLowerCase();
    const uid = String(user.id || '').trim();
    if (!uid) return null;

    // Map/create profile record for Supabase-authenticated user (additive, preserves existing Firebase profiles).
    let existing = await db.select().from(profiles).where(eq(profiles.uid, uid)).limit(1);
    if (existing.length === 0 && email) {
      const byEmail = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
      if (byEmail[0]) {
        // Link existing profile by email to Supabase uid without deleting data.
        const patched = await db.update(profiles).set({ uid, updatedAt: new Date() }).where(eq(profiles.id, byEmail[0].id)).returning();
        existing = patched.length ? patched : byEmail;
      }
    }
    if (existing.length === 0) {
      const inserted = await db.insert(profiles).values({
        uid,
        email,
        fullName: String((user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || '').slice(0, 160),
        role: isAdminEmail(email) ? 'admin' : 'user',
      }).returning();
      existing = inserted;
    }

    const profile = existing[0];
    const isAdmin = profile?.role === 'admin' || isAdminEmail(email);
    return {
      actorId: `sb:${uid}`,
      uid,
      linkedinSub: '',
      email,
      fullName: profile?.fullName || String((user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || 'Member'),
      role: isAdmin ? 'admin' : 'user',
      isAdmin,
      authProvider: 'supabase',
      profile,
    };
  } catch {
    return null;
  }
}

export async function getAuthenticatedActor(req: Request): Promise<AuthenticatedActor | null> {
  // 1. Try Bearer Token (Firebase first for backward compatibility, then Supabase Auth)
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        const existing = await db
          .select()
          .from(profiles)
          .where(eq(profiles.uid, decoded.uid))
          .limit(1);
        const profile = existing[0];
        const email = (decoded.email || profile?.email || '').toLowerCase();
        const isAdmin = profile?.role === 'admin' || isAdminEmail(email);
        return {
          actorId: `fb:${decoded.uid}`,
          uid: decoded.uid,
          linkedinSub: '',
          email,
          fullName: profile?.fullName || decoded.name || 'Member',
          role: isAdmin ? 'admin' : 'user',
          isAdmin,
          authProvider: 'firebase',
          firebaseToken: decoded,
          profile,
        };
      } catch {
        // Fallback: Supabase Auth JWT (migration path). No existing Firebase behavior removed.
        const sbActor = await trySupabaseBearerActor(token);
        if (sbActor) return sbActor;
        return null;
      }
    }
  }

  // 2. Try LinkedIn OAuth Session Cookie
  try {
    const liUser = await getLinkedInUserFromRequest(req);
    if (liUser) {
      const sub = String((liUser as any).linkedinSub || '').trim();
      if (sub) {
        return {
          actorId: `li:${sub}`,
          uid: '',
          linkedinSub: sub,
          email: String((liUser as any).email || '').toLowerCase(),
          fullName: String(liUser.fullName || 'Member'),
          role: 'member',
          isAdmin: false, // LinkedIn OAuth alone never grants admin role
          authProvider: 'linkedin',
          linkedinUser: liUser,
        };
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function actorOwnsRecord(
  actor: AuthenticatedActor | null,
  ownerIds: Array<string | null | undefined>,
  ownerEmails: Array<string | null | undefined> = [],
): boolean {
  if (!actor) return false;
  if (actor.isAdmin) return true;
  const candidateIds = [actor.actorId, actor.uid, actor.linkedinSub].filter(Boolean);
  for (const oid of ownerIds) {
    const clean = String(oid || '').trim();
    if (clean && candidateIds.includes(clean)) return true;
  }
  const actorEmail = actor.email.trim().toLowerCase();
  if (actorEmail) {
    for (const oe of ownerEmails) {
      const cleanEmail = String(oe || '').trim().toLowerCase();
      if (cleanEmail && cleanEmail === actorEmail) return true;
    }
  }
  return false;
}

// ==========================================
// 4. SERVER-VALIDATED 2FA VERIFICATION
// ==========================================
export const TWO_FA_COOKIE_NAME = 'ib_2fa_token';

export async function issue2FAVerificationToken(params: {
  actorId: string;
  scope?: string;
  ipAddress?: string;
  ttlMs?: number;
}): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(token);
  const ttlMs = params.ttlMs ?? 5 * 60_000; // 5 minutes default
  const expiresAt = new Date(Date.now() + ttlMs);

  await db.insert(twoFactorVerifications).values({
    tokenHash,
    actorId: params.actorId,
    scope: params.scope || 'sensitive_read',
    expiresAt,
    ipAddress: String(params.ipAddress || '').slice(0, 100),
  });

  return { token, expiresAt };
}

export async function validate2FARequest(
  req: Request,
  actor: AuthenticatedActor,
  requiredScopes: string[] = ['sensitive_read', 'sensitive_write', 'admin_action', 'document_download'],
): Promise<{ ok: boolean; reason?: string; enrolled?: boolean }> {
  // Email OTP verification model: require a fresh server-issued verification token.
  // (TOTP enrollment is no longer required for admin email OTP access.)
  const rawToken =
    String(req.headers['x-2fa-token'] || '').trim() ||
    (typeof req.cookies?.[TWO_FA_COOKIE_NAME] === 'string' ? req.cookies[TWO_FA_COOKIE_NAME].trim() : '');

  if (!rawToken) {
    return { ok: false, enrolled: true, reason: 'Fresh email verification is required.' };
  }

  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const rows = await db
    .select()
    .from(twoFactorVerifications)
    .where(
      and(
        eq(twoFactorVerifications.tokenHash, tokenHash),
        eq(twoFactorVerifications.actorId, actor.actorId),
        isNull(twoFactorVerifications.revokedAt),
        gt(twoFactorVerifications.expiresAt, now),
      ),
    )
    .limit(1);

  if (rows.length === 0) {
    return { ok: false, enrolled: true, reason: 'Email verification expired or invalid. Please verify again.' };
  }

  const record = rows[0];
  if (requiredScopes.length > 0 && !requiredScopes.includes(record.scope) && record.scope !== 'admin_action') {
    return { ok: false, enrolled: true, reason: 'Verification scope insufficient for this operation.' };
  }

  return { ok: true, enrolled: true };
}

export function requireFresh2FA(
  requiredScopes: string[] = ['sensitive_read', 'sensitive_write', 'admin_action', 'document_download'],
  actionLabel = 'SENSITIVE_ACCESS',
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const actor = await getAuthenticatedActor(req);
    if (!actor) {
      await writeAuditLog({
        req,
        action: actionLabel,
        status: 'DENIED',
        reason: 'Unauthenticated request',
      });
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const check = await validate2FARequest(req, actor, requiredScopes);
    if (!check.ok) {
      await writeAuditLog({
        req,
        actor,
        action: `${actionLabel}_2FA_REQUIRED`,
        status: 'DENIED',
        reason: check.reason || '2FA required',
      });
      res.status(403).json({
        error: check.reason || 'Two-factor authentication verification required.',
        code: check.enrolled ? '2FA_REQUIRED' : '2FA_ENROLL_REQUIRED',
        enrolled: Boolean(check.enrolled),
      });
      return;
    }

    (req as any).actor = actor;
    next();
  };
}

// ==========================================
// 5. PUBLIC VS PRIVATE SHOWCASE DTO MAPPERS
// ==========================================
export interface ShowcasePublicFields {
  showAuthorName: boolean;
  showInstitution: boolean;
  showDemoUrl: boolean;
  showGithubUrl: boolean;
  showLinkedInUrl: boolean;
}

export function normalizePublicFields(raw: unknown): ShowcasePublicFields {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    showAuthorName: obj.showAuthorName !== false,
    showInstitution: obj.showInstitution !== false,
    showDemoUrl: obj.showDemoUrl !== false,
    // GitHub repo URL is treated as private by default (must not be publicly exposed).
    showGithubUrl: obj.showGithubUrl === true,
    showLinkedInUrl: obj.showLinkedInUrl !== false,
  };
}

function cleanShowcaseText(v: unknown): string {
  const s = String(v || '').trim();
  if (/Terms\s*&\s*Conditions\s*Acceptance/i.test(s) && /Risk\s*&\s*Responsibility\s*Declaration/i.test(s)) {
    return '';
  }
  return s;
}

export function isApprovedPublicShowcase(r: any): boolean {
  const appStatus = String(r?.approvalStatus || '').trim().toUpperCase();
  const modStatus = String(r?.moderationStatus || '').trim().toLowerCase();
  const vis = String(r?.visibility || 'public').trim().toLowerCase();
  const isApproved =
    appStatus === 'APPROVED' ||
    appStatus === 'PUBLISHED' ||
    modStatus === 'approved' ||
    modStatus === 'published';
  return isApproved && (vis === 'public' || vis === 'featured');
}

export function toPublicShowcaseProject(r: any) {
  const pf = normalizePublicFields(r.publicFields);
  const screenshots = Array.isArray(r.screenshots) ? r.screenshots : [];
  const projectImageUrl = String(r.projectImageUrl || screenshots[0] || '').trim();
  const hideAuthor = Boolean(r.isAnonymous) || !pf.showAuthorName;

  // Strictly public-only fields: NEVER include contactEmail, contactNumber, documentationFiles,
  // authorSub, creatorUserId, adminNotes, rejectionReason, termsAccepted, riskAccepted, sheetsSyncStatus.
  return {
    id: r.id,
    submissionCode: r.submissionCode || `SHW-${r.id}`,
    slug: r.slug,
    title: r.title,
    category: r.category,
    technologiesUsed: r.technologiesUsed || '',
    displayName: hideAuthor ? 'Verified Builder' : (r.displayName || 'Verified Builder'),
    isAnonymous: hideAuthor,
    institutionName: pf.showInstitution ? (r.institutionName || '') : '',
    collegeName: pf.showInstitution ? (r.collegeName || '') : '',
    linkedinUrl: !hideAuthor && pf.showLinkedInUrl ? (r.linkedinUrl || '') : '',
    // GitHub repository URL must remain private.
    githubUrl: '',
    demoUrl: pf.showDemoUrl ? (r.demoUrl || '') : '',
    summary: cleanShowcaseText(r.summary),
    documentation: cleanShowcaseText(r.documentation),
    screenshots,
    projectImageUrl,
    creatorProfileImageUrl: hideAuthor ? '' : (r.creatorProfileImageUrl || ''),
    visibility: r.visibility || 'public',
    moderationStatus: r.moderationStatus || r.approvalStatus || 'Approved',
    approvalStatus: r.approvalStatus || '',
    publicFields: pf,
    viewCount: Number(r.viewCount || 0),
    publishedAt: r.publishedAt || r.updatedAt || r.createdAt,
    createdAt: r.createdAt,
  };
}

export function toPrivateShowcaseProject(r: any) {
  return {
    ...toPublicShowcaseProject(r),
    // Private/owner/admin-only fields
    githubUrl: r.githubUrl || '',
    contactEmail: r.contactEmail || '',
    contactNumber: r.contactNumber || '',
    documentationFiles: Array.isArray(r.documentationFiles) ? r.documentationFiles : [],
    moderationStatus: r.moderationStatus,
    approvalStatus: r.approvalStatus,
    rejectionReason: r.rejectionReason || '',
    adminNotes: r.adminNotes || '',
    termsAccepted: Boolean(r.termsAccepted),
    riskAccepted: Boolean(r.riskAccepted),
    updatedAt: r.updatedAt,
  };
}
