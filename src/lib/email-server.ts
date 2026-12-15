import nodemailer from 'nodemailer';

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
  const host = process.env['SMTP_HOST'];
  const port = Number(process.env['SMTP_PORT'] || 587);
  const user = process.env['SMTP_USER'];
  const pass = process.env['SMTP_PASS'];
  const from = process.env['SMTP_FROM'] || user || 'noreply@ideabridge.local';

  if (!host || !user || !pass || !recipientEmail) {
    return {
      status: 'Saved (SMTP Not Configured)',
      detail: 'Inquiry saved in database. Configure SMTP_HOST, SMTP_USER, and SMTP_PASS in server secrets to send live email.',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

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

    await transporter.sendMail({
      from,
      to: recipientEmail,
      replyTo: payload.email,
      subject: `[IDEA BRIDGE] Project Inquiry ${payload.inquiryCode} — ${payload.projectTitle}`,
      text: textBody,
    });

    return { status: 'Sent', detail: `Delivered to ${recipientEmail}` };
  } catch (error) {
    console.error('Admin email dispatch failed:', error);
    return {
      status: 'Delivery Failed (Saved in DB)',
      detail: 'Email dispatch failed; full inquiry remains saved in Admin Dashboard.',
    };
  }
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
  const host = process.env['SMTP_HOST'];
  const port = Number(process.env['SMTP_PORT'] || 587);
  const user = process.env['SMTP_USER'];
  const pass = process.env['SMTP_PASS'];
  const from = process.env['SMTP_FROM'] || user || 'noreply@ideabridge.local';

  if (!host || !user || !pass || !creatorEmail) {
    return {
      status: 'Saved (SMTP Not Configured)',
      detail: 'Your inquiry was recorded securely for private creator & admin review without exposing private contact details.',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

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

    await transporter.sendMail({
      from,
      to: creatorEmail,
      cc: adminFallbackEmail && adminFallbackEmail !== creatorEmail ? adminFallbackEmail : undefined,
      replyTo: payload.senderEmail,
      subject: `[IDEA BRIDGE Project Showcase] Inquiry for "${payload.projectTitle}"`,
      text: textBody,
    });

    return { status: 'Sent Privately', detail: 'Delivered privately to the project creator via IDEA BRIDGE.' };
  } catch (error) {
    console.error('Showcase inquiry email failed:', error);
    return {
      status: 'Delivery Failed (Saved in DB)',
      detail: 'Email dispatch failed; your inquiry remains saved securely for moderation review.',
    };
  }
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
  const host = process.env['SMTP_HOST'];
  const port = Number(process.env['SMTP_PORT'] || 587);
  const user = process.env['SMTP_USER'];
  const pass = process.env['SMTP_PASS'];
  const from = process.env['SMTP_FROM'] || user || 'noreply@ideabridge.local';

  if (!host || !user || !pass || !recipientEmail) {
    return { status: 'Saved (In-App Notification Active)' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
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
    return { status: 'Sent' };
  } catch (error) {
    console.error('Requirement email dispatch failed:', error);
    return { status: 'Delivery Failed (Saved in DB)' };
  }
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
  const host = process.env['SMTP_HOST'];
  const port = Number(process.env['SMTP_PORT'] || 587);
  const user = process.env['SMTP_USER'];
  const pass = process.env['SMTP_PASS'];
  const from = process.env['SMTP_FROM'] || user || 'noreply@ideabridge.local';

  if (!host || !user || !pass || !recipientEmail) {
    return { status: 'Saved (In-App Notification Active)' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
      to: recipientEmail,
      subject: `[IDEA BRIDGE] New Showcase Project ${payload.submissionCode} — ${payload.title}`,
      text: [
        `New Showcase Project Submitted for Review: ${payload.submissionCode}`,
        `Project: ${payload.title} (${payload.category})`,
        `Developer: ${payload.developerName}`,
        `Institution / College: ${[payload.institutionName, payload.collegeName].filter(Boolean).join(' / ') || 'N/A'}`,
        `Email: ${payload.contactEmail}`,
      ].join('\n'),
    });
    return { status: 'Sent' };
  } catch (error) {
    console.error('Showcase admin email failed:', error);
    return { status: 'Delivery Failed (Saved in DB)' };
  }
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
  const host = process.env['SMTP_HOST'];
  const port = Number(process.env['SMTP_PORT'] || 587);
  const user = process.env['SMTP_USER'];
  const pass = process.env['SMTP_PASS'];
  const from = process.env['SMTP_FROM'] || user || 'noreply@ideabridge.local';

  if (!host || !user || !pass || !recipientEmail) {
    return { status: 'Saved (In-App Notification Active)' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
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
    return { status: 'Sent' };
  } catch (error) {
    console.error('Call booking admin email failed:', error);
    return { status: 'Delivery Failed (Saved in DB)' };
  }
}
