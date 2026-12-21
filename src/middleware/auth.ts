import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth, type DecodedIdToken } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { profiles } from '../db/schema.ts';
import { notifyFounder } from '../lib/founder-notify.ts';

function notifyFounderSafe(payload: any) {
  const dedupeKey = String(payload.dedupeKey || '').slice(0,300) || [payload.eventType,payload.title,payload.actorEmail||'',payload.summary||'',new Date().toISOString().slice(0,16)].join('|');
  void notifyFounder({ ...payload, dedupeKey }).catch((e)=>console.error('Founder notify failed', e));
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  profile?: typeof profiles.$inferSelect;
}

const DEFAULT_ADMIN_EMAILS = String(process.env['ADMIN_EMAIL'] || 'db7059858@gmail.com,tnesh833@gmail.com')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

function isConfiguredAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return normalized !== '' && DEFAULT_ADMIN_EMAILS.includes(normalized);
}

export async function syncProfileFromToken(decoded: DecodedIdToken) {
  const uid = decoded.uid;
  const email = (decoded.email ?? '').toLowerCase();
  const displayName = decoded.name ?? '';
  const isOwnerEmail = isConfiguredAdminEmail(email);

  const existing = await db.select().from(profiles).where(eq(profiles.uid, uid)).limit(1);
  if (existing.length > 0) {
    const current = existing[0];
    if (isOwnerEmail && current.role !== 'admin') {
      const updated = await db
        .update(profiles)
        .set({ role: 'admin', updatedAt: new Date() })
        .where(eq(profiles.uid, uid))
        .returning();
      return updated[0];
    }
    return current;
  }

  // Check if any admin already exists; owner email always receives admin role
  const existingAdmins = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.role, 'admin'))
    .limit(1);

  const assignedRole = isOwnerEmail || existingAdmins.length === 0 ? 'admin' : 'user';

  const inserted = await db
    .insert(profiles)
    .values({
      uid,
      email: decoded.email ?? '',
      fullName: displayName || (assignedRole === 'admin' ? 'Tharunesh Sakthikumar' : 'Member'),
      role: assignedRole,
      designation: assignedRole === 'admin' ? 'Founder & Web Developer' : '',
      isFounder: isOwnerEmail,
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: {
        email: decoded.email ?? '',
        updatedAt: new Date(),
      },
    })
    .returning();
  const created = inserted[0];
  if (created) {
    notifyFounderSafe({ eventType: 'registration', title: 'New account registration', summary: (created.fullName || created.email || 'User') + ' registered (' + (created.role || 'user') + ')', actorName: created.fullName || 'User', actorEmail: created.email || email, details: ['UID: '+uid, 'Role: '+(created.role||assignedRole), 'Email: '+(created.email||email)], dashboardPath: '/admin', dedupeKey: 'reg-profile:'+uid });
  }
  return created;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    req.profile = await syncProfileFromToken(decoded);
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  await requireAuth(req, res, () => {
    if (!req.profile || req.profile.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: Administrator access required.' });
      return;
    }
    next();
  });
};
