import assert from 'node:assert/strict';

const calls = [];
globalThis.fetch = async (url, opts) => {
  calls.push({url:String(url), opts});
  return new Response(JSON.stringify({id:'ok'}), {status:200, headers:{'content-type':'application/json'}});
};
process.env.RESEND_API_KEY = 'test_key';
process.env.RESEND_FROM = 'test@example.com';
delete process.env.BREVO_API_KEY;
delete process.env.SENDGRID_API_KEY;
delete process.env.SMTP_HOST;

const { sendFounderActivityEmail } = await import('../src/lib/email-server.ts');

const events = [
  {eventType:'registration', title:'New account registration', summary:'u registered', dedupeKey:'reg:1'},
  {eventType:'student_registration', title:'New student registration', summary:'s registered', dedupeKey:'reg-student:1'},
  {eventType:'upload', title:'Image uploaded', summary:'img.png', dedupeKey:'upload:1'},
  {eventType:'upload', title:'Video uploaded', summary:'vid.mp4', dedupeKey:'upload:2'},
  {eventType:'upload', title:'PDF uploaded', summary:'doc.pdf', dedupeKey:'upload:3'},
  {eventType:'project_created', title:'New customer project created', summary:'p', dedupeKey:'project-created:1'},
  {eventType:'project_progress', title:'Project progress updated', summary:'50%', dedupeKey:'project-progress:1'},
  {eventType:'project_completed', title:'Project completed', summary:'done', dedupeKey:'project-completed:1'},
  {eventType:'order', title:'New service order/inquiry', summary:'order', dedupeKey:'order:1'},
  {eventType:'payment_confirmed', title:'Payment confirmed', summary:'paid', dedupeKey:'pay:1'},
  {eventType:'payment_webhook_captured', title:'Payment captured (webhook)', summary:'paid', dedupeKey:'pay-webhook:1'},
  {eventType:'feedback', title:'New feedback/rating', summary:'5/5', dedupeKey:'feedback:1'},
  {eventType:'contact_message', title:'New contact message', summary:'hi', dedupeKey:'contact:1'},
  {eventType:'project_requirement', title:'New project requirement', summary:'req', dedupeKey:'req:1'},
  {eventType:'showcase_submission', title:'New showcase project submission', summary:'show', dedupeKey:'showcase:1'},
  {eventType:'call_booking', title:'New call booking', summary:'call', dedupeKey:'call:1'},
  {eventType:'daily_summary', title:'Daily activity summary (last 24h)', summary:'summary', dedupeKey:'daily-summary:2026-12-21'},
];

for (const e of events) {
  const before = calls.length;
  const r = await sendFounderActivityEmail({ ...e, actorName:'Tester', actorEmail:'t@example.com', details:['d1'], dashboardPath:'/admin' });
  assert.equal(r.ok, true, e.eventType + ' ok');
  assert.equal(r.provider, 'resend');
  assert.equal(r.dedupeKey, e.dedupeKey);
  assert.equal(calls.length, before + 1);
  const body = JSON.parse(calls[calls.length-1].opts.body);
  assert.equal(body.to[0], 'db7059858@gmail.com');
  assert.match(body.subject, /\[IDEA BRIDGE\]/);
  assert.match(body.text, new RegExp(e.eventType));
}
console.log(`PASS ${events.length} notification events`);
