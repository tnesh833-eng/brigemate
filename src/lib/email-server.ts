import nodemailer from 'nodemailer';

export const FOUNDER_EMAIL = 'db7059858@gmail.com';

function createMailTransporter(host: string, port: number, user: string, pass: string) {
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
}

export function hasHttpEmailProvider(): boolean {
  return Boolean(
    process.env['RESEND_API_KEY'] ||
    process.env['BREVO_API_KEY'] ||
    process.env['SENDGRID_API_KEY'],
  );
}

interface OutgoingMail {
  to: string;
  cc?: string;
  replyTo?: string;
  subject: string;
  text: string;
}

interface DeliveryResult {
  ok: boolean;
  configured: boolean;
  provider: 'resend' | 'brevo' | 'sendgrid' | 'smtp' | 'none';
  error?: string;
}

function parseAddress(value: string): { name: string; email: string } {
  const match = value.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (match) {
    return { name: match[1].replace(/^["']|["']$/g, '').trim() || 'IDEA BRIDGE', email: match[2].trim() };
  }
  return { name: 'IDEA BRIDGE', email: value.trim() };
}

async function sendWithResend(apiKey: string, mail: OutgoingMail): Promise<DeliveryResult> {
  const from =
    process.env['RESEND_FROM'] ||
    process.env['EMAIL_FROM'] ||
    `IdeaBridge <onboarding@resend.dev>`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [mail.to],
        cc: mail.cc ? [mail.cc] : undefined,
        reply_to: mail.replyTo,
        subject: mail.subject,
        text: mail.text,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('Resend email failed:', res.status, detail.slice(0, 500));
      return { ok: false, configured: true, provider: 'resend', error: `HTTP ${res.status}` };
    }
    return { ok: true, configured: true, provider: 'resend' };
  } catch (error) {
    console.error('Resend email error:', error);
    return {
      ok: false,
      configured: true,
      provider: 'resend',
      error: error instanceof Error ? error.message : 'unknown',
    };
  }
}

async function sendWithBrevo(apiKey: string, mail: OutgoingMail): Promise<DeliveryResult> {
  const sender = parseAddress(
    process.env['EMAIL_FROM'] ||
      process.env['SMTP_FROM'] ||
      process.env['SMTP_USER'] ||
      FOUNDER_EMAIL,
  );
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: sender.name, email: sender.email },
        to: [{ email: mail.to }],
        cc: mail.cc ? [{ email: mail.cc }] : undefined,
        replyTo: mail.replyTo ? { email: mail.replyTo } : undefined,
        subject: mail.subject,
        textContent: mail.text,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('Brevo email failed:', res.status, detail.slice(0, 500));
      return { ok: false, configured: true, provider: 'brevo', error: `HTTP ${res.status}` };
    }
    return { ok: true, configured: true, provider: 'brevo' };
  } catch (error) {
    console.error('Brevo email error:', error);
    return {
      ok: false,
      configured: true,
      provider: 'brevo',
      error: error instanceof Error ? error.message : 'unknown',
    };
  }
}

async function sendWithSendgrid(apiKey: string, mail: OutgoingMail): Promise<DeliveryResult> {
  const sender = parseAddress(
    process.env['EMAIL_FROM'] ||
      process.env['SMTP_FROM'] ||
      process.env['SMTP_USER'] ||
      FOUNDER_EMAIL,
  );
  try {
    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [
          {
            to: [{ email: mail.to }],
            cc: mail.cc ? [{ email: mail.cc }] : undefined,
          },
        ],
        from: { email: sender.email, name: sender.name },
        reply_to: mail.replyTo ? { email: mail.replyTo } : undefined,
        subject: mail.subject,
        content: [{ type: 'text/plain', value: mail.text }],
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('SendGrid email failed:', res.status, detail.slice(0, 500));
      return { ok: false, configured: true, provider: 'sendgrid', error: `HTTP ${res.status}` };
    }
    return { ok: true, configured: true, provider: 'sendgrid' };
  } catch (error) {
    console.error('SendGrid email error:', error);
    return {
      ok: false,
      configured: true,
      provider: 'sendgrid',
      error: error instanceof Error ? error.message : 'unknown',
    };
  }
}

export async function deliverEmail(mail: OutgoingMail): Promise<DeliveryResult> {
  if (!mail.to) {
    return { ok: false, configured: false, provider: 'none', error: 'Missing recipient email' };
  }

  const resendKey = process.env['RESEND_API_KEY'];
  if (resendKey) return sendWithResend(resendKey, mail);

  const brevoKey = process.env['BREVO_API_KEY'];
  if (brevoKey) return sendWithBrevo(brevoKey, mail);

  const sendgridKey = process.env['SENDGRID_API_KEY'];
  if (sendgridKey) return sendWithSendgrid(sendgridKey, mail);

  const host = process.env['SMTP_HOST'];
  const port = Number(process.env['SMTP_PORT'] || 587);
  const user = process.env['SMTP_USER'];
  const pass = process.env['SMTP_PASS'];
  if (!host || !user || !pass) {
    return { ok: false, configured: false, provider: 'none' };
  }

  try {
    const transporter = createMailTransporter(host, port, user, pass);
    await transporter.sendMail({
      from: process.env['SMTP_FROM'] || user,
      to: mail.to,
      cc: mail.cc,
      replyTo: mail.replyTo,
      subject: mail.subject,
      text: mail.text,
    });
    return { ok: true, configured: true, provider: 'smtp' };
  } catch (error) {
    console.error('SMTP email send failed:', error);
    return {
      ok: false,
      configured: true,
      provider: 'smtp',
      error: error instanceof Error ? error.message : 'unknown',
    };
  }
}

export interface InquiryEmailPayload {
  inquiryCode: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  educationBackground: string;
  linkedinProfileUrl?: string;
  githubUrl?: string;
  portfolioUrl?: string;
  otherLinks?: string[];
  projectTitle: string;
  websiteCategory: string;
  projectDescription: string;
  additionalRequirements?: string;
  requiredPages: string;
  requiredFeatures: string;
  referenceWebsites: string;
  referenceFiles?: Array<{ name: string; url: string }>;
  pptTopic?: string;
  slideCount?: number;
  preferredDeliveryDate: string;
  isFirstProject: boolean;
  orderNumberForCustomer?: number;
  pricingTier?: string;
  calculatedPriceInr?: number;
  previousProjectRef: string;
  projectSummary: string;
}

export async function sendAdminInquiryEmail(
  recipientEmail: string,
  payload: InquiryEmailPayload,
): Promise<{ status: string; detail: string }> {
  if (!recipientEmail) {
    return {
      status: 'Saved (SMTP Not Configured)',
      detail: 'Inquiry saved in database.',
    };
  }

  const priceLabel =
    payload.calculatedPriceInr === 0 || payload.pricingTier === 'FREE_FIRST_ORDER'
      ? 'FREE (First Eligible Project — ₹0)'
      : `₹${payload.calculatedPriceInr ?? 900} (Order #${payload.orderNumberForCustomer ?? 2})`;

  const refFilesText =
    payload.referenceFiles && payload.referenceFiles.length > 0
      ? payload.referenceFiles.map((f) => `- ${f.name}: ${f.url}`).join('\n')
      : 'None';

  const textBody = [
    `New IDEA BRIDGE Service & Project Inquiry: ${payload.inquiryCode}`,
    ``,
    `Client Name: ${payload.name}`,
    `Email: ${payload.email}`,
    `LinkedIn Profile (Verified): ${payload.linkedinProfileUrl || 'Not provided'}`,
    `Phone (Optional): ${payload.phone || 'Not provided'}`,
    `City: ${payload.city || 'Not provided'}`,
    `Education / Professional Background: ${payload.educationBackground || 'Not provided'}`,
    `GitHub: ${payload.githubUrl || 'Not provided'}`,
    `Portfolio: ${payload.portfolioUrl || 'Not provided'}`,
    `Other Links: ${payload.otherLinks && payload.otherLinks.length > 0 ? payload.otherLinks.join(', ') : 'None'}`,
    ``,
    `Service Category: ${payload.websiteCategory}`,
    `Project Title: ${payload.projectTitle}`,
    `Order # for Customer: #${payload.orderNumberForCustomer ?? (payload.isFirstProject ? 1 : 2)}`,
    `Calculated Pricing: ${priceLabel}`,
    `Preferred Delivery Date: ${payload.preferredDeliveryDate || 'Flexible'}`,
    payload.pptTopic ? `PPT Topic: ${payload.pptTopic} (${payload.slideCount || 10} slides)` : '',
    ``,
    `Project Description:`,
    payload.projectDescription,
    ``,
    `Additional Requirements: ${payload.additionalRequirements || 'None'}`,
    `Required Pages: ${payload.requiredPages || 'Not specified'}`,
    `Required Features: ${payload.requiredFeatures || 'Not specified'}`,
    `Reference Website: ${payload.referenceWebsites || 'None'}`,
    `Reference Files:`,
    refFilesText,
    ``,
    `Generated Summary:`,
    payload.projectSummary || 'N/A',
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  const result = await deliverEmail({
    to: recipientEmail,
    replyTo: payload.email,
    subject: `[IDEA BRIDGE] Project Inquiry ${payload.inquiryCode} — ${payload.projectTitle}`,
    text: textBody,
  });

  if (result.ok) {
    return { status: 'Sent', detail: `Delivered to ${recipientEmail}` };
  }
  if (!result.configured) {
    return {
      status: 'Saved (SMTP Not Configured)',
      detail:
        'Inquiry saved in database. Configure RESEND_API_KEY (recommended on Render) or SMTP_HOST, SMTP_USER, and SMTP_PASS to send live email.',
    };
  }
  return {
    status: 'Delivery Failed (Saved in DB)',
    detail: 'Email dispatch failed; full inquiry remains saved in Admin Dashboard.',
  };
}

export interface ShowcaseInquiryEmailPayload {
  projectTitle: string;
  creatorDisplayName: string;
  senderName: string;
  senderEmail: string;
  organization: string;
  message: string;
}

export async function sendShowcaseProjectInquiryEmail(
  creatorEmail: string,
  adminFallbackEmail: string,
  payload: ShowcaseInquiryEmailPayload,
): Promise<{ status: string; detail: string }> {
  if (!creatorEmail) {
    return {
      status: 'Saved (SMTP Not Configured)',
      detail: 'Your inquiry was recorded securely for private creator & admin review without exposing private contact details.',
    };
  }

  const textBody = [
    `New Project Showcase Inquiry via IDEA BRIDGE`,
    ``,
    `Project: ${payload.projectTitle}`,
    `Recipient Creator: ${payload.creatorDisplayName}`,
    ``,
    `From: ${payload.senderName}`,
    `Reply Email: ${payload.senderEmail}`,
    `Organization / Company: ${payload.organization || 'Not specified'}`,
    ``,
    `Message:`,
    payload.message,
    ``,
    `--`,
    `Sent through IDEA BRIDGE Project Showcase. Your personal email address remains hidden from public view.`,
  ].join('\n');

  const result = await deliverEmail({
    to: creatorEmail,
    cc: adminFallbackEmail && adminFallbackEmail !== creatorEmail ? adminFallbackEmail : undefined,
    replyTo: payload.senderEmail,
    subject: `[IDEA BRIDGE Project Showcase] Inquiry for "${payload.projectTitle}"`,
    text: textBody,
  });

  if (result.ok) {
    return { status: 'Sent Privately', detail: 'Delivered privately to the project creator via IDEA BRIDGE.' };
  }
  if (!result.configured) {
    return {
      status: 'Saved (SMTP Not Configured)',
      detail: 'Your inquiry was recorded securely for private creator & admin review without exposing private contact details.',
    };
  }
  return {
    status: 'Delivery Failed (Saved in DB)',
    detail: 'Email dispatch failed; your inquiry remains saved securely for moderation review.',
  };
}

export async function sendAdminRequirementEmail(
  recipientEmail: string,
  payload: {
    requirementCode: string;
    fullName: string;
    email: string;
    contactNumber: string;
    whatsappNumber: string;
    projectName: string;
    projectCategory: string;
    requiredServices: string[];
    projectDescription: string;
    budget: string;
    expectedDeliveryDate: string;
  },
): Promise<{ status: string }> {
  if (!recipientEmail) {
    return { status: 'Saved (In-App Notification Active)' };
  }

  const result = await deliverEmail({
    to: recipientEmail,
    replyTo: payload.email,
    subject: `[IDEA BRIDGE] New Project Requirement ${payload.requirementCode} — ${payload.projectName}`,
    text: [
      `New Project Requirement Received: ${payload.requirementCode}`,
      `Name: ${payload.fullName}`,
      `Email: ${payload.email}`,
      `Contact: ${payload.contactNumber} | WhatsApp: ${payload.whatsappNumber || payload.contactNumber}`,
      `Project Name: ${payload.projectName} (${payload.projectCategory})`,
      `Required Services: ${payload.requiredServices.join(', ')}`,
      `Budget: ${payload.budget || 'Not specified'} | Delivery: ${payload.expectedDeliveryDate || 'Flexible'}`,
      ``,
      `Description:`,
      payload.projectDescription,
    ].join('\n'),
  });

  if (result.ok) return { status: 'Sent' };
  if (!result.configured) return { status: 'Saved (In-App Notification Active)' };
  return { status: 'Delivery Failed (Saved in DB)' };
}

export async function sendAdminShowcaseEmail(
  recipientEmail: string,
  payload: {
    submissionCode: string;
    title: string;
    category: string;
    developerName: string;
    institutionName: string;
    collegeName: string;
    contactEmail: string;
  },
): Promise<{ status: string }> {
  if (!recipientEmail) {
    return { status: 'Saved (In-App Notification Active)' };
  }

  const result = await deliverEmail({
    to: recipientEmail,
    replyTo: payload.contactEmail,
    subject: `[IDEA BRIDGE] New Showcase Project ${payload.submissionCode} — ${payload.title}`,
    text: [
      `New Showcase Project Submitted for Review: ${payload.submissionCode}`,
      `Project: ${payload.title} (${payload.category})`,
      `Developer: ${payload.developerName}`,
      `Institution / College: ${[payload.institutionName, payload.collegeName].filter(Boolean).join(' / ') || 'N/A'}`,
      `Email: ${payload.contactEmail}`,
    ].join('\n'),
  });

  if (result.ok) return { status: 'Sent' };
  if (!result.configured) return { status: 'Saved (In-App Notification Active)' };
  return { status: 'Delivery Failed (Saved in DB)' };
}

export async function sendAdminCallBookingEmail(
  recipientEmail: string,
  payload: {
    bookingCode: string;
    fullName: string;
    email: string;
    phone: string;
    whatsappNumber: string;
    callTopic: string;
    meetingMode: string;
    preferredDate: string;
    preferredTimeSlot: string;
    notes: string;
  },
): Promise<{ status: string }> {
  if (!recipientEmail) {
    return { status: 'Saved (In-App Notification Active)' };
  }

  const result = await deliverEmail({
    to: recipientEmail,
    replyTo: payload.email,
    subject: `[IDEA BRIDGE] New Call Booking ${payload.bookingCode} — ${payload.fullName}`,
    text: [
      `New Discovery Call Booking: ${payload.bookingCode}`,
      `Name: ${payload.fullName}`,
      `Email: ${payload.email}`,
      `Phone: ${payload.phone} | WhatsApp: ${payload.whatsappNumber || payload.phone}`,
      `Topic: ${payload.callTopic}`,
      `Meeting Mode: ${payload.meetingMode}`,
      `Preferred Date: ${payload.preferredDate}`,
      `Preferred Time Slot: ${payload.preferredTimeSlot}`,
      ``,
      `Notes:`,
      payload.notes || 'None',
    ].join('\n'),
  });

  if (result.ok) return { status: 'Sent' };
  if (!result.configured) return { status: 'Saved (In-App Notification Active)' };
  return { status: 'Delivery Failed (Saved in DB)' };
}

export async function sendAdminContactEmail(
  recipientEmail: string,
  payload: {
    name: string;
    email: string;
    subject: string;
    message: string;
  },
): Promise<{ status: string }> {
  if (!recipientEmail) {
    return { status: 'Saved (In-App Notification Active)' };
  }

  const result = await deliverEmail({
    to: recipientEmail,
    replyTo: payload.email,
    subject: `[IDEA BRIDGE] New Contact Message — ${payload.subject}`,
    text: [
      `New Contact Message via IDEA BRIDGE`,
      ``,
      `Name: ${payload.name}`,
      `Email: ${payload.email}`,
      `Subject: ${payload.subject}`,
      ``,
      `Message:`,
      payload.message,
    ].join('\n'),
  });

  if (result.ok) return { status: 'Sent' };
  if (!result.configured) return { status: 'Saved (In-App Notification Active)' };
  return { status: 'Delivery Failed (Saved in DB)' };
}

const FOUNDER_NOTIFICATION_EMAIL = (process.env['FOUNDER_NOTIFICATION_EMAIL'] || process.env['FOUNDER_EMAIL'] || FOUNDER_EMAIL).trim();
const sentDedupe = new Map<string, number>();

function shouldSendDedupe(key: string, windowMs = 5 * 60 * 1000): boolean {
  const now = Date.now();
  const prev = sentDedupe.get(key) || 0;
  if (now - prev < windowMs) return false;
  sentDedupe.set(key, now);
  // small cleanup
  if (sentDedupe.size > 500) {
    for (const [k, ts] of sentDedupe.entries()) {
      if (now - ts > windowMs) sentDedupe.delete(k);
    }
  }
  return true;
}

export async function notifyFounderEvent(params: {
  event: string;
  subject: string;
  lines: string[];
  dedupeKey?: string;
}): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const to = FOUNDER_NOTIFICATION_EMAIL;
  if (!to) return { ok: false, reason: 'missing_founder_email' };

  const dedupeKey = params.dedupeKey || (params.event + ':' + params.subject);
  if (!shouldSendDedupe(dedupeKey)) {
    return { ok: false, skipped: true, reason: 'duplicate' };
  }

  const mail = {
    to,
    subject: ('[IdeaBridge Founder Alert] ' + params.subject).slice(0, 180),
    text: [
      'Event: ' + params.event,
      'Time: ' + new Date().toISOString(),
      '',
      ...params.lines,
    ].join('\n'),
  };

  let lastErr = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await deliverEmail(mail);
    if (result.ok) return { ok: true };
    lastErr = result.error || result.provider || 'unknown';
    if (!result.configured) return { ok: false, reason: 'email_not_configured' };
    if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1000));
  }
  console.error('Founder notification failed after retries:', params.event, lastErr);
  return { ok: false, reason: lastErr || 'failed' };
}


export interface FounderActivityEmailPayload {
  eventType: string;
  title: string;
  summary: string;
  actorName?: string;
  actorEmail?: string;
  details?: string[];
  dashboardPath?: string;
  occurredAt?: string;
  dedupeKey?: string;
}

export async function sendFounderActivityEmail(payload: FounderActivityEmailPayload): Promise<DeliveryResult & {dedupeKey:string}> {
  const recipient = FOUNDER_EMAIL;
  const base = (process.env['PUBLIC_SITE_URL'] || process.env['SITE_URL'] || 'https://ideabridge-mate.vercel.app').replace(/\/$/, '');
  const dashboardUrl = payload.dashboardPath ? (payload.dashboardPath.startsWith('http') ? payload.dashboardPath : base + payload.dashboardPath) : base + '/admin';
  const when = payload.occurredAt || new Date().toISOString();
  const lines = [
    'IDEA BRIDGE Founder Notification',
    '',
    'Event: ' + payload.eventType,
    'Title: ' + payload.title,
    'Time: ' + when,
    payload.actorName ? 'Actor: ' + payload.actorName : '',
    payload.actorEmail ? 'Actor Email: ' + payload.actorEmail : '',
    payload.summary ? 'Summary: ' + payload.summary : '',
    '',
    ...(payload.details && payload.details.length ? ['Details:', ...payload.details.map(d=>'- ' + d), ''] : []),
    'Dashboard: ' + dashboardUrl,
    '',
    'This is an automated IDEA BRIDGE activity notification.',
  ].filter(Boolean);
  const dedupeKey = payload.dedupeKey || (payload.eventType + ':' + payload.title + ':' + payload.summary + ':' + when.slice(0,16));
  let last: DeliveryResult = {ok:false, configured:false, provider:'none', error:'not attempted'};
  for (let attempt=1; attempt<=3; attempt++) {
    last = await deliverEmail({
      to: recipient,
      subject: ('[IDEA BRIDGE] ' + payload.eventType + ': ' + payload.title).slice(0,180),
      text: lines.join('\n'),
    });
    if (last.ok) return { ...last, dedupeKey };
    if (!last.configured) return { ...last, dedupeKey };
    await new Promise(r=>setTimeout(r, attempt*700));
  }
  return { ...last, dedupeKey };
}
