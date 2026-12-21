import { sendFounderActivityEmail, type FounderActivityEmailPayload } from './email-server.ts';
import { createPool } from '../db/index.ts';

let ensured = false;

async function ensureLogTable() {
  if (ensured) return;
  if (!process.env['DATABASE_URL'] && !process.env['SQL_HOST']) { ensured = true; return; }
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS founder_notification_logs (
      id SERIAL PRIMARY KEY,
      dedupe_key TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      provider TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sent_at TIMESTAMPTZ
    );
  `);
  ensured = true;
}

export async function notifyFounder(payload: FounderActivityEmailPayload & { dedupeKey: string }): Promise<{sent:boolean; skipped?:boolean; reason?:string}> {
  try {
    await ensureLogTable();
    const hasDb = Boolean(process.env['DATABASE_URL'] || process.env['SQL_HOST']);
    if (hasDb) {
      const pool = createPool();
      const exists = await pool.query('SELECT id, status FROM founder_notification_logs WHERE dedupe_key = $1 LIMIT 1', [payload.dedupeKey]);
      if (exists.rows[0]?.status === 'sent') return { sent:false, skipped:true, reason:'duplicate' };
      if (!exists.rows[0]) {
        await pool.query(
          `INSERT INTO founder_notification_logs (dedupe_key,event_type,title,summary,status,payload_json) VALUES ($1,$2,$3,$4,'pending',$5) ON CONFLICT (dedupe_key) DO NOTHING`,
          [payload.dedupeKey, payload.eventType, payload.title, payload.summary || '', JSON.stringify({actorName:payload.actorName,actorEmail:payload.actorEmail,details:payload.details,dashboardPath:payload.dashboardPath,occurredAt:payload.occurredAt}).slice(0,8000)]
        );
      }
    }
    const result = await sendFounderActivityEmail(payload);
    if (hasDb) {
      const pool = createPool();
      await pool.query(
        `UPDATE founder_notification_logs SET status=$2, provider=$3, error=$4, sent_at=CASE WHEN $2='sent' THEN NOW() ELSE sent_at END WHERE dedupe_key=$1`,
        [payload.dedupeKey, result.ok ? 'sent' : (result.configured ? 'failed' : 'not_configured'), result.provider || '', (result as any).error || '']
      );
    }
    return { sent: result.ok, reason: result.ok ? 'sent' : ((result as any).error || result.provider) };
  } catch (error) {
    console.error('notifyFounder failed:', error);
    return { sent:false, reason: error instanceof Error ? error.message : 'error' };
  }
}

export async function getFounderDailySummary(sinceIso: string, untilIso: string) {
  const hasDb = Boolean(process.env['DATABASE_URL'] || process.env['SQL_HOST']);
  if (!hasDb) return { totals: {}, items: [] as any[] };
  const pool = createPool();
  const q = async (sql:string, params:any[]=[]) => (await pool.query(sql, params)).rows;
  const [uploads, inquiries, showcase, orders, requirements, callBookings, contacts, linkedinUsers, projects] = await Promise.all([
    q(`SELECT COUNT(*)::int AS c FROM founder_notification_logs WHERE event_type='upload' AND created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
    q(`SELECT COUNT(*)::int AS c FROM client_inquiries WHERE created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
    q(`SELECT COUNT(*)::int AS c FROM showcase_projects WHERE created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
    q(`SELECT COUNT(*)::int AS c FROM customer_orders WHERE created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
    q(`SELECT COUNT(*)::int AS c FROM project_requirements WHERE created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
    q(`SELECT COUNT(*)::int AS c FROM call_bookings WHERE created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
    q(`SELECT COUNT(*)::int AS c FROM founder_notification_logs WHERE event_type='contact_message' AND created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
    q(`SELECT COUNT(*)::int AS c FROM linkedin_users WHERE created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
    q(`SELECT COUNT(*)::int AS c FROM website_projects WHERE created_at >= $1 AND created_at < $2`, [sinceIso, untilIso]).catch(()=>[{c:0}]),
  ]);
  return {
    totals: {
      uploads: uploads[0]?.c||0,
      inquiries: inquiries[0]?.c||0,
      showcaseSubmissions: showcase[0]?.c||0,
      orders: orders[0]?.c||0,
      projectRequirements: requirements[0]?.c||0,
      callBookings: callBookings[0]?.c||0,
      contactMessages: contacts[0]?.c||0,
      newRegistrations: linkedinUsers[0]?.c||0,
      newProjects: projects[0]?.c||0,
    },
  };
}
