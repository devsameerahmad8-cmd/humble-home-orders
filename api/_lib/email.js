'use strict';
/**
 * Deadline-reminder EMAIL sender (server-side only).
 *
 * Same FormSubmit route the browser app already uses for new-order
 * copies (app.js posts to formsubmit.co/ajax/enquiry@...), so no new
 * account, no API key, no password and no purchase. One POST per
 * recipient address, because FormSubmit is per-address.
 *
 * Env var (Vercel > Project > Settings > Environment Variables):
 *   REMINDER_EMAILS — optional, comma-separated list. Default:
 *     enquiry@humblehomefurniture.com, humblehome2025@gmail.com
 *     (confirmed by Sameer, 2026-12-04 — BOTH addresses).
 *
 * FormSubmit behaviour (verified against its own docs, 2026-12-04):
 * - The /ajax/ endpoint answers HTTP 200 even for errors, with JSON
 *   {"success":"true"} or {"success":"false","message":"..."}. The
 *   success value is a STRING, so "false" is truthy — check it
 *   exactly, never `if (data.success)`.
 * - The FIRST submission to a new address does NOT deliver the
 *   message: FormSubmit emails that address an "Activate Form" link
 *   instead, and holds submissions for 30 days until it is clicked.
 *   enquiry@humblehomefurniture.com already gets FormSubmit copies
 *   from the site, so it should already be activated. If
 *   humblehome2025@gmail.com has never had a FormSubmit form, the
 *   first reminder email to it will only send the activation link —
 *   open that inbox, click Activate Form once, and later reminders
 *   deliver (held ones are delivered on activation). A failed
 *   (not-yet-activated) send is NOT marked sent, so the next day's
 *   cron run retries it.
 * - A server-side fetch sends no Referer by default, and FormSubmit
 *   refuses requests with no Referer ("open this page through a web
 *   server"). The send below therefore sets Referer to the live
 *   orders site.
 */
const { reminderMessage } = require('./reminders');

const DEFAULT_REMINDER_EMAILS = [
  'enquiry@humblehomefurniture.com',
  'humblehome2025@gmail.com',
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Recipient list: REMINDER_EMAILS env var, or the two defaults. */
function reminderEmails() {
  const raw = process.env.REMINDER_EMAILS;
  const list = raw === undefined ? DEFAULT_REMINDER_EMAILS
    : raw.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  return list.filter((addr) => {
    if (!EMAIL_PATTERN.test(addr)) { return false; }
    const key = addr.toLowerCase();
    if (seen.has(key)) { return false; }
    seen.add(key);
    return true;
  });
}

/** FormSubmit needs no credential, so email is configured when there is at least one recipient. */
function emailConfigured() {
  return reminderEmails().length > 0;
}

function emailStatus() {
  return {
    configured: emailConfigured(),
    reminderEmails: reminderEmails(),
    provider: 'formsubmit',
  };
}

/** "Humble Home delivery reminder — Order HH-1001 due 2026-11-28" */
function reminderEmailSubject(order) {
  return 'Humble Home delivery reminder — Order ' + (order.id || '') +
    ' due ' + (order.deadline || 'to be confirmed');
}

/**
 * Table fields for the email — the SAME full order details as
 * reminderMessage() (order no., receipt/invoice no., sale date,
 * deadline, customer name/phone, item, colour/fabric, service, area,
 * total, advance, balance). _template:'table' renders these as a
 * table in the email; the full text is also included as 'Details'.
 */
function reminderEmailFields(order) {
  const rd = order.receiptDetails || {};
  const fields = {
    'Order': String(order.id || ''),
    'Delivery deadline': String(order.deadline || 'to be confirmed'),
    'Customer': String(order.name || ''),
  };
  if (order.phone) { fields['Customer phone'] = String(order.phone); }
  if (rd.invoiceNo) { fields['Receipt no'] = String(rd.invoiceNo); }
  if (order.saleDate) { fields['Sale date'] = String(order.saleDate); }
  fields['Item'] = String(order.item || '');
  if (rd.colour) { fields['Colour'] = String(rd.colour); }
  if (rd.fabric) { fields['Fabric'] = String(rd.fabric); }
  fields['Service'] = String(order.service || '');
  if (order.area) { fields['Area'] = String(order.area); }
  if (rd.total !== undefined && rd.total !== null) { fields['Total (AED)'] = String(rd.total); }
  if (rd.advance !== undefined && rd.advance !== null) { fields['Advance paid (AED)'] = String(rd.advance); }
  if (rd.balance !== undefined && rd.balance !== null) { fields['Balance (AED)'] = String(rd.balance); }
  fields['Details'] = reminderMessage(order);
  return fields;
}

/**
 * Send one reminder email to one recipient via FormSubmit.
 * Throws on any failure (HTTP error, success "false" — e.g. the
 * address still needs its one-time activation click — or network
 * error). The caller must NOT mark the order sent when this throws.
 * `fetchImpl` is injectable for tests; defaults to global fetch.
 */
async function sendReminderEmail(order, recipient, fetchImpl) {
  const fetchFn = fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('fetch is not available in this runtime');
  }
  const url = 'https://formsubmit.co/ajax/' + encodeURIComponent(recipient);
  const body = Object.assign({}, reminderEmailFields(order), {
    _subject: reminderEmailSubject(order),
    _template: 'table',
    _captcha: 'false',
  });
  let res;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        // FormSubmit refuses requests with no Referer; a serverless
        // fetch sends none unless we set it.
        Referer: 'https://humble-home-orders.vercel.app/',
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error('Email to ' + recipient + ' failed: ' + String(e && e.message ? e.message : e));
  }
  const data = await res.json().catch(() => ({}));
  // FormSubmit answers 200 even on errors, and success is the STRING
  // "true"/"false" — a truthy check would pass a refused send.
  if (res.ok && (data.success === 'true' || data.success === true)) {
    return { ok: true, to: recipient, subject: body._subject };
  }
  throw new Error('Email to ' + recipient + ' failed: ' +
    (data && data.message ? String(data.message) : 'HTTP ' + res.status));
}

/**
 * Send the reminder to EVERY recipient. Throws if ANY recipient
 * fails, listing which succeeded — the caller must not mark the
 * order sent then, so the next day's run retries the failed one.
 * (A retry re-sends to an address that already got it; there is no
 * per-recipient sent flag. In practice both addresses are on the
 * same FormSubmit activation state, so a partial failure is rare.)
 */
async function sendReminderEmails(order, fetchImpl) {
  const recipients = reminderEmails();
  if (!recipients.length) {
    throw new Error('No reminder email recipients (REMINDER_EMAILS is empty)');
  }
  const sent = [];
  const failed = [];
  for (const recipient of recipients) {
    try {
      sent.push(await sendReminderEmail(order, recipient, fetchImpl));
    } catch (e) {
      failed.push(recipient + ': ' + String(e && e.message ? e.message : e));
    }
  }
  if (failed.length) {
    throw new Error('Email send failed for ' + failed.join('; ') +
      (sent.length ? ' (sent to: ' + sent.map((s) => s.to).join(', ') + ')' : ''));
  }
  return { ok: true, recipients: sent.map((s) => s.to) };
}

module.exports = {
  DEFAULT_REMINDER_EMAILS,
  reminderEmails,
  emailConfigured,
  emailStatus,
  reminderEmailSubject,
  reminderEmailFields,
  sendReminderEmail,
  sendReminderEmails,
};
