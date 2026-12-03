'use strict';
/**
 * WhatsApp Cloud API sender (server-side only).
 *
 * Env vars (Vercel > Project > Settings > Environment Variables):
 *   WHATSAPP_PHONE_NUMBER_ID     — Meta Developers > WhatsApp > API Setup
 *   WHATSAPP_BUSINESS_ACCOUNT_ID — same screen (WABA ID; used only for
 *                                  reporting, the send call needs the
 *                                  phone number id)
 *   WHATSAPP_ACCESS_TOKEN        — PERMANENT token from a Meta system
 *                                  user (Business Settings > System users
 *                                  > Generate token, whatsapp_business_
 *                                  messaging + whatsapp_business_
 *                                  management, expiry Never). Never put
 *                                  it in the repo, in chat, or in the
 *                                  browser — env vars only.
 *   WHATSAPP_TEMPLATE_NAME       — optional, default
 *                                  humble_home_delivery_reminder
 *   WHATSAPP_TEMPLATE_LANGUAGE   — optional, default en
 *
 * The reminder is sent as a TEMPLATE message, not free-form text:
 * the reminder goes out days after any chat with +971 55 485 0711, so
 * it is outside the 24-hour customer-service window and Meta only
 * allows template messages there. The template must be created in
 * WhatsApp Manager and approved by Meta first (see
 * SETUP-AUTOMATIC-REMINDERS.md for the exact template text).
 */
const { TEMPLATE_NAME, TEMPLATE_LANGUAGE, REMINDER_WHATSAPP_DIGITS, reminderTemplateParams } = require('./reminders');

function whatsappConfigured() {
  return Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN);
}

function whatsappStatus() {
  return {
    configured: whatsappConfigured(),
    phoneNumberIdSet: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID),
    businessAccountIdSet: Boolean(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID),
    accessTokenSet: Boolean(process.env.WHATSAPP_ACCESS_TOKEN),
    templateName: TEMPLATE_NAME,
    templateLanguage: TEMPLATE_LANGUAGE,
  };
}

async function sendTemplateMessage(order) {
  if (!whatsappConfigured()) {
    throw new Error('WhatsApp Cloud API is not configured (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN missing)');
  }
  const url = 'https://graph.facebook.com/v21.0/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/messages';
  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: REMINDER_WHATSAPP_DIGITS,
    type: 'template',
    template: {
      name: TEMPLATE_NAME,
      language: { code: TEMPLATE_LANGUAGE },
      components: [{
        type: 'body',
        parameters: reminderTemplateParams(order).map((text) => ({ type: 'text', text: String(text) })),
      }],
    },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + process.env.WHATSAPP_ACCESS_TOKEN,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data && data.error ? data.error : {};
    throw new Error('WhatsApp send failed (' + res.status + '): ' + (err.message || JSON.stringify(data)));
  }
  const messageId = data && data.messages && data.messages[0] ? data.messages[0].id : null;
  return { ok: true, messageId, to: REMINDER_WHATSAPP_DIGITS, template: TEMPLATE_NAME };
}

module.exports = { whatsappConfigured, whatsappStatus, sendTemplateMessage };
