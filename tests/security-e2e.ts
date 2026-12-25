import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';

// Ensure tests run against isolated in-memory mock DB (never touch production DB)
process.env.USE_MOCK_DB = '1';
process.env.NODE_ENV = 'production';
process.env.VERCEL = '1';
process.env.APP_URL = 'http://127.0.0.1';
process.env.TWO_FACTOR_ENCRYPTION_KEY = 'test-2fa-encryption-key-for-security-suite';

const { default: app } = await import('../server.ts');
const { db } = await import('../src/db/index.ts');
const {
  auditLogs,
  customerOrders,
  customerProjects,
  linkedinUsers,
  oauthSessions,
  showcaseProjects,
} = await import('../src/db/schema.ts');
const { generateTotpAtStep } = await import('../src/lib/security.ts');

const server = http.createServer(app);
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const addr = server.address() as { port: number };
const BASE = `http://127.0.0.1:${addr.port}`;
process.env.APP_URL = BASE;

const results: Array<{ name: string; ok: boolean; error?: string }> = [];

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, error: msg });
    console.error(`FAIL  ${name}: ${msg}`);
  }
}

async function req(
  path: string,
  opts: {
    method?: string;
    cookie?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = {
    Origin: BASE,
    ...(opts.headers || {}),
  };
  if (opts.cookie) headers['Cookie'] = opts.cookie;
  if (opts.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

async function createStudentSession(sub: string, email: string, fullName: string) {
  await db.insert(linkedinUsers).values({
    linkedinSub: sub,
    email,
    normalizedEmail: email.toLowerCase(),
    fullName,
    headline: 'Computer Science Student',
    role: 'member',
  });
  const sessionId = crypto.randomBytes(24).toString('base64url');
  await db.insert(oauthSessions).values({
    sessionId,
    linkedinSub: sub,
    accessToken: 'mock-li-token',
    expiresAt: new Date(Date.now() + 3600_000),
  });
  return `oauth_session=${sessionId}`;
}

const studentACookie = await createStudentSession('student-a-sub', 'studenta@college.edu', 'Student Alpha');
const studentBCookie = await createStudentSession('student-b-sub', 'studentb@college.edu', 'Student Beta');

// Seed showcase projects
const [publicProjA] = await db
  .insert(showcaseProjects)
  .values({
    submissionCode: 'SHW-TEST-A1',
    slug: 'alpha-public-ai-tool',
    title: 'Alpha Public AI Tool',
    category: 'AI & ML',
    technologiesUsed: 'TypeScript, React, Node.js',
    displayName: 'Student Alpha',
    isAnonymous: false,
    institutionName: 'Alpha Institute of Technology',
    collegeName: 'Alpha College',
    contactEmail: 'studenta-private@college.edu',
    contactNumber: '+91-9876543210',
    showContactEmailPublicly: true, // Even if true, public API must NEVER expose contactEmail
    authorSub: 'li:student-a-sub',
    creatorUserId: 'li:student-a-sub',
    linkedinUrl: 'https://www.linkedin.com/in/student-alpha',
    githubUrl: 'https://github.com/alpha/repo',
    demoUrl: 'https://demo.alpha.example.com',
    summary: 'An approved public AI project for showcase testing.',
    documentation: 'Public overview documentation.',
    documentationFiles: [{ name: 'secret-architecture.pdf', url: 'sb://idea-images/documents/alpha-secret.pdf' }],
    screenshots: ['/hero.jpg'],
    projectImageUrl: '/hero.jpg',
    termsAccepted: true,
    riskAccepted: true,
    moderationStatus: 'Approved',
    approvalStatus: 'PUBLISHED',
    visibility: 'public',
    publicFields: {
      showAuthorName: true,
      showInstitution: false, // Owner chose to hide institution publicly
      showDemoUrl: true,
      showGithubUrl: false, // Owner chose to hide GitHub URL publicly
      showLinkedInUrl: false,
    },
    adminNotes: 'Internal admin review note: verified.',
  } as any)
  .returning();

const [privateProjB] = await db
  .insert(showcaseProjects)
  .values({
    submissionCode: 'SHW-TEST-B1',
    slug: 'beta-private-research',
    title: 'Beta Confidential Research',
    category: 'Cybersecurity',
    technologiesUsed: 'Python, Rust',
    displayName: 'Student Beta',
    isAnonymous: false,
    institutionName: 'Beta University',
    contactEmail: 'studentb-private@college.edu',
    contactNumber: '+91-9123456789',
    authorSub: 'li:student-b-sub',
    creatorUserId: 'li:student-b-sub',
    summary: 'Confidential project not yet approved or set to private.',
    documentationFiles: [{ name: 'beta-confidential.pdf', url: 'sb://idea-images/documents/beta-secret.pdf' }],
    termsAccepted: true,
    riskAccepted: true,
    moderationStatus: 'Pending Review',
    approvalStatus: 'PENDING',
    visibility: 'private',
  } as any)
  .returning();

const [orderB] = await db
  .insert(customerOrders)
  .values({
    inquiryCode: 'ORD-BETA-1',
    linkedinSub: 'li:student-b-sub',
    normalizedEmail: 'studentb@college.edu',
    serviceCategory: 'Web Application',
    orderNumber: 1,
    isFreeOrder: false,
    priceInr: 2500,
    status: 'Active',
  } as any)
  .returning();

const [projB] = await db
  .insert(customerProjects)
  .values({
    linkedinSub: 'li:student-b-sub',
    title: 'Beta Private Portal',
    category: 'Web Application',
    status: 'In Progress',
    progress: 40,
  } as any)
  .returning();

let studentASecret = '';
let studentARecoveryCodes: string[] = [];
let studentA2FAToken = '';
let studentB2FAToken = '';

// 1. Anonymous & Public Showcase Privacy Tests
await test('Anonymous GET /api/showcase returns only approved public fields and strips PII/docs', async () => {
  const r = await req('/api/showcase');
  assert.equal(r.status, 200);
  const items = r.json?.items || [];
  assert.equal(items.length, 1, 'Only approved public project should appear');
  const item = items[0];
  assert.equal(item.title, 'Alpha Public AI Tool');
  assert.equal(item.contactEmail, undefined);
  assert.equal(item.contactNumber, undefined);
  assert.equal(item.documentationFiles, undefined);
  assert.equal(item.adminNotes, undefined);
  assert.equal(item.authorSub, undefined);
  assert.equal(item.creatorUserId, undefined);
  // Respects owner publicFields preferences
  assert.equal(item.institutionName, '');
  assert.equal(item.githubUrl, '');
  assert.equal(item.demoUrl, 'https://demo.alpha.example.com');
});

await test('Anonymous GET /api/showcase/:id blocks private/unapproved project', async () => {
  const r = await req(`/api/showcase/${privateProjB.id}`);
  assert.equal(r.status, 404);
});

await test('GET /api/showcase/search and /trending work and do not leak PII', async () => {
  const r1 = await req('/api/showcase/search?q=Alpha');
  assert.equal(r1.status, 200);
  assert.equal(r1.json.items.length, 1);
  assert.equal(r1.json.items[0].contactEmail, undefined);
  assert.equal(r1.json.items[0].documentationFiles, undefined);

  const r2 = await req('/api/showcase/trending');
  assert.equal(r2.status, 200);
});

// 2. 2FA Enrollment, Verification, Replay Protection & Bypass Prevention
await test('Private endpoints reject unauthenticated and non-2FA requests', async () => {
  const unauth = await req(`/api/private/showcase/${publicProjA.id}`);
  assert.equal(unauth.status, 401);

  const no2fa = await req(`/api/private/showcase/${publicProjA.id}`, { cookie: studentACookie });
  assert.equal(no2fa.status, 403);
  assert.equal(no2fa.json.code, '2FA_ENROLL_REQUIRED');

  const fakeToken = await req(`/api/private/showcase/${publicProjA.id}`, {
    cookie: studentACookie,
    headers: { 'X-2FA-Token': 'forged-frontend-flag' },
  });
  assert.equal(fakeToken.status, 403);
});

await test('Student A & B can enroll and verify TOTP 2FA with replay protection', async () => {
  // Student A enroll
  const enrollA = await req('/api/auth/2fa/enroll', { method: 'POST', cookie: studentACookie });
  assert.equal(enrollA.status, 200);
  assert.ok(enrollA.json.secret);
  assert.ok(enrollA.json.otpauthUri.startsWith('otpauth://totp/'));
  studentASecret = enrollA.json.secret;

  const step = Math.floor(Date.now() / 30_000);
  const codeA = generateTotpAtStep(studentASecret, step);
  const confirmA = await req('/api/auth/2fa/confirm', {
    method: 'POST',
    cookie: studentACookie,
    body: { code: codeA },
  });
  assert.equal(confirmA.status, 200);
  assert.equal(confirmA.json.verified, true);
  assert.ok(confirmA.json.token);
  assert.equal(confirmA.json.recoveryCodes.length, 8);
  studentA2FAToken = confirmA.json.token;
  studentARecoveryCodes = confirmA.json.recoveryCodes;

  // Replay same TOTP code in same step MUST be rejected
  const replay = await req('/api/auth/2fa/verify', {
    method: 'POST',
    cookie: studentACookie,
    body: { code: codeA, scope: 'sensitive_read' },
  });
  assert.equal(replay.status, 401);

  // Recovery code works once, then fails
  const recOk = await req('/api/auth/2fa/verify', {
    method: 'POST',
    cookie: studentACookie,
    body: { recoveryCode: studentARecoveryCodes[0], scope: 'sensitive_read' },
  });
  assert.equal(recOk.status, 200);
  studentA2FAToken = recOk.json.token;

  const recReuse = await req('/api/auth/2fa/verify', {
    method: 'POST',
    cookie: studentACookie,
    body: { recoveryCode: studentARecoveryCodes[0], scope: 'sensitive_read' },
  });
  assert.equal(recReuse.status, 401);

  // Student B enroll & confirm
  const enrollB = await req('/api/auth/2fa/enroll', { method: 'POST', cookie: studentBCookie });
  assert.equal(enrollB.status, 200);
  const codeB = generateTotpAtStep(enrollB.json.secret, Math.floor(Date.now() / 30_000));
  const confirmB = await req('/api/auth/2fa/confirm', {
    method: 'POST',
    cookie: studentBCookie,
    body: { code: codeB },
  });
  assert.equal(confirmB.status, 200);
  studentB2FAToken = confirmB.json.token;
});

// 3. Cross-Student Isolation (Student A vs Student B)
await test('Student A can access own private project with 2FA, but CANNOT access Student B private project/order/docs', async () => {
  const own = await req(`/api/private/showcase/${publicProjA.id}`, {
    cookie: studentACookie,
    headers: { 'X-2FA-Token': studentA2FAToken },
  });
  assert.equal(own.status, 200);
  assert.equal(own.json.project.contactEmail, 'studenta-private@college.edu');

  const otherProj = await req(`/api/private/showcase/${privateProjB.id}`, {
    cookie: studentACookie,
    headers: { 'X-2FA-Token': studentA2FAToken },
  });
  assert.equal(otherProj.status, 403);

  const otherEdit = await req(`/api/showcase/${privateProjB.id}`, {
    method: 'PUT',
    cookie: studentACookie,
    headers: { 'X-2FA-Token': studentA2FAToken },
    body: { title: 'Hacked Title' },
  });
  assert.equal(otherEdit.status, 403);

  const otherDelete = await req(`/api/showcase/${privateProjB.id}`, {
    method: 'DELETE',
    cookie: studentACookie,
    headers: { 'X-2FA-Token': studentA2FAToken },
  });
  assert.equal(otherDelete.status, 403);

  const otherOrder = await req(`/api/orders/${orderB.id}`, { cookie: studentACookie });
  assert.equal(otherOrder.status, 403);

  const otherProgress = await req(`/api/projects/${projB.id}/progress`, {
    method: 'PUT',
    cookie: studentACookie,
    body: { progress: 99 },
  });
  assert.equal(otherProgress.status, 403);
});

await test('Student B CANNOT access Student A private project or use Student A 2FA token', async () => {
  const crossToken = await req(`/api/private/showcase/${privateProjB.id}`, {
    cookie: studentBCookie,
    headers: { 'X-2FA-Token': studentA2FAToken },
  });
  assert.equal(crossToken.status, 403);

  const otherProj = await req(`/api/private/showcase/${publicProjA.id}`, {
    cookie: studentBCookie,
    headers: { 'X-2FA-Token': studentB2FAToken },
  });
  assert.equal(otherProj.status, 403);
});

// 4. Private Document Protection
await test('Private documents require auth, 2FA, and ownership', async () => {
  const ref = encodeURIComponent('sb://idea-images/documents/alpha-secret.pdf');
  const anonDoc = await req(`/api/storage/object?ref=${ref}`);
  assert.equal(anonDoc.status, 401);

  const no2faDoc = await req(`/api/private/documents/signed-url?ref=${ref}`, {
    cookie: studentACookie,
  });
  assert.equal(no2faDoc.status, 403);

  const idorDoc = await req(`/api/private/documents/signed-url?ref=${ref}`, {
    cookie: studentBCookie,
    headers: { 'X-2FA-Token': studentB2FAToken },
  });
  assert.equal(idorDoc.status, 403);

  const ownerDoc = await req(`/api/private/documents/signed-url?ref=${ref}`, {
    cookie: studentACookie,
    headers: { 'X-2FA-Token': studentA2FAToken },
  });
  assert.equal(ownerDoc.status, 200);
  assert.equal(ownerDoc.json.expiresInSeconds, 60);
});

// 5. Admin & Unauthenticated Endpoint Hardening
await test('Admin endpoints reject anonymous and student accounts', async () => {
  for (const path of [
    '/api/admin/overview',
    '/api/admin/inquiries',
    '/api/admin/requirements',
    '/api/admin/showcase',
    '/api/admin/audit-logs',
    '/api/admin/export/orders',
  ]) {
    const rAnon = await req(path);
    assert.equal(rAnon.status, 401, `${path} should reject anon with 401`);
    const rStudent = await req(path, {
      cookie: studentACookie,
      headers: { 'X-2FA-Token': studentA2FAToken },
    });
    assert.equal(rStudent.status, 401, `${path} should reject non-Firebase student with 401`);
  }
});

// 6. Audit Logs Verification (No Secrets/OTPs)
await test('Audit logs record security events without storing secrets or OTPs', async () => {
  const logs = await db.select().from(auditLogs);
  assert.ok(logs.length >= 5, 'Expected multiple audit log entries');
  const actions = new Set(logs.map((l) => l.action));
  assert.ok(actions.has('2FA_ENABLED'));
  assert.ok(actions.has('2FA_VERIFY_FAILED'));
  assert.ok(actions.has('PRIVATE_SHOWCASE_IDOR_DENIED'));
  assert.ok(actions.has('ADMIN_ACCESS_DENIED'));

  const serialized = JSON.stringify(logs);
  assert.ok(!serialized.includes(studentASecret), 'TOTP secret must never appear in audit logs');
  assert.ok(!serialized.includes(studentARecoveryCodes[0]), 'Recovery code must never appear in audit logs');
  assert.ok(!serialized.includes(studentA2FAToken), '2FA token must never appear in audit logs');
});

await new Promise<void>((resolve) => server.close(() => resolve()));

const failed = results.filter((r) => !r.ok);
console.log(`\nSecurity E2E Summary: ${results.length - failed.length}/${results.length} passed`);
if (failed.length > 0) {
  process.exit(1);
}
