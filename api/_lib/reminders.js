'use strict';
/**
 * Shared reminder logic — used by the browser app's rules AND by the
 * server-side automatic sender (api/cron/reminders.js). No DOM, no
 * secrets here: pure date / selection / message building, so it can be
 * unit-tested with plain node.
 *
 * Rules (confirmed by Sameer, 2026-12-03 — unchanged by automation):
 * - Deadline = sale date + 7 days (a written delivery date on the
 *   receipt overrides it).
 * - The reminder is due on deadline − 2 days (sale + 5 days).
 * - The reminder goes ONLY to +971 55 485 0711 (digits 971554850711).
 * - Uploading / reviewing / saving a receipt sends NOTHING to that
 *   number. The ONLY message to it is the due-day reminder.
 */

// Reminder number — the Humble Home website phone. Nowhere else.
const REMINDER_WHATSAPP_DIGITS = '971554850711';
const REMINDER_DAYS_BEFORE_DEADLINE = 2;
const DELIVERY_DAYS_FROM_SALE = 7;

// WhatsApp template (UTILITY category). The reminder is sent OUTSIDE
// the 24-hour customer-service window — Meta only allows a template
// message then, not free-form text. Create this template in WhatsApp
// Manager (WhatsApp Manager > Account tools > Message templates) and
// wait for Meta to approve it before automatic sending can work.
// Name and body text are in SETUP-AUTOMATIC-REMINDERS.md.
const TEMPLATE_NAME = process.env.WHATSAPP_TEMPLATE_NAME || 'humble_home_delivery_reminder';
const TEMPLATE_LANGUAGE = process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en';

function toDateInput(date) {
  return date.getFullYear() + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

function addDays(isoDate, days) {
  if (!isoDate) { return undefined; }
  const date = new Date(isoDate + 'T12:00:00');
  if (Number.isNaN(date.getTime())) { return undefined; }
  date.setDate(date.getDate() + days);
  return toDateInput(date);
}

function reminderDateFor(deadline) {
  return addDays(deadline, -REMINDER_DAYS_BEFORE_DEADLINE);
}

function deadlineForSaleDate(saleDate) {
  return addDays(saleDate, DELIVERY_DAYS_FROM_SALE);
}

/** Today's date in Pakistan time (Asia/Karachi, UTC+5), as YYYY-MM-DD. */
function todayInPakistan(now) {
  const d = now || new Date();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

/** 'scheduled' | 'due' | 'sent' | 'none' — same meanings as the browser app. */
function reminderStatusFor(order, today) {
  today = today || todayInPakistan();
  if (!order || !order.deadline) { return 'none'; }
  if (order.reminderSentAt) { return 'sent'; }
  const due = reminderDateFor(order.deadline);
  if (!due) { return 'none'; }
  return due <= today ? 'due' : 'scheduled';
}

function isDueForReminder(order, today) {
  return reminderStatusFor(order, today) === 'due';
}

/** Orders the cron may send now: due today (or overdue) and not yet sent. */
function dueReminders(orders, today) {
  today = today || todayInPakistan();
  return (orders || []).filter((o) => isDueForReminder(o, today));
}

/**
 * Email window (confirmed by Sameer, 2026-12-04): the email goes out
 * on the reminder due day (deadline − 2 days = sale + 5 days) and
 * NEVER on the deadline day itself — no second reminder on the
 * deadline. The day after the due day is only a retry window: if
 * the due-day send failed it is retried then, because a failed
 * email must not be marked sent. From the deadline day on, the
 * email never goes out; the staff one-tap queue is the fallback.
 * (WhatsApp keeps its existing catch-up behaviour; only the email
 * channel has this window.)
 */
function isEmailDue(order, today) {
  if (!order || !order.deadline) { return false; }
  today = today || todayInPakistan();
  const due = reminderDateFor(order.deadline);
  return Boolean(due) && due <= today && today < order.deadline;
}

/**
 * Which channels still need sending for one order, for the cron run.
 * Email: only inside its window above, and only if not already sent.
 * WhatsApp: only if configured, and only if not already sent.
 * `options` = { whatsappConfigured: boolean }, `today` = YYYY-MM-DD.
 */
function reminderChannelsPending(order, options, today) {
  today = today || todayInPakistan();
  const pending = [];
  if (!order.reminderEmailSentAt && isEmailDue(order, today)) {
    pending.push('email');
  }
  if (options && options.whatsappConfigured && !order.reminderWhatsappSentAt) {
    pending.push('whatsapp');
  }
  return pending;
}

/** Orders the cron has anything to do for on this run. */
function cronDueReminders(orders, today, options) {
  today = today || todayInPakistan();
  return (orders || []).filter((o) =>
    isDueForReminder(o, today) && reminderChannelsPending(o, options, today).length > 0);
}

function money(v) {
  return v === undefined || v === null || v === '' ? '—' : String(v);
}

/**
 * Full reminder text — the SAME words as reminderMessage() in app.js
 * (order number, receipt no, sale date, deadline, customer, item,
 * colour/fabric, service, area, total, advance, balance). Used for the
 * staff queue preview and for logging what the automatic sender sent.
 */
function reminderMessage(order) {
  const rd = order.receiptDetails || {};
  const lines = [
    'Humble Home — delivery reminder (2 days before the deadline)',
    'Order: ' + order.id,
  ];
  if (rd.invoiceNo) { lines.push('Receipt no: ' + rd.invoiceNo); }
  if (order.saleDate) { lines.push('Sale date: ' + order.saleDate); }
  lines.push('Delivery deadline: ' + (order.deadline || 'to be confirmed'));
  lines.push('Customer: ' + order.name + (order.phone ? ' — ' + order.phone : ''));
  lines.push('Item: ' + order.item);
  if (rd.colour) { lines.push('Colour: ' + rd.colour); }
  if (rd.fabric) { lines.push('Fabric: ' + rd.fabric); }
  lines.push('Service: ' + order.service);
  if (order.area) { lines.push('Area: ' + order.area); }
  if (rd.total !== undefined && rd.total !== null) { lines.push('Total: AED ' + rd.total); }
  if (rd.advance !== undefined && rd.advance !== null) { lines.push('Advance paid: AED ' + rd.advance); }
  if (rd.balance !== undefined && rd.balance !== null) { lines.push('Balance: AED ' + rd.balance); }
  lines.push('Please check the order is ready for delivery and installation.');
  return lines.join('\n');
}

/**
 * Template parameters for `humble_home_delivery_reminder`, in order.
 * Template body (see SETUP-AUTOMATIC-REMINDERS.md):
 *   "Humble Home — delivery reminder
 *    Order {{1}} (receipt {{2}}) is due for delivery on {{3}}.
 *    Customer: {{4}} ({{5}})
 *    Item: {{6}}
 *    Total: AED {{7}} (advance AED {{8}}, balance AED {{9}})
 *    Sale date: {{10}}. Please check the order is ready for delivery
 *    and installation."
 * All ten carry the same information as the full reminder text above.
 */
function reminderTemplateParams(order) {
  const rd = order.receiptDetails || {};
  const item = [order.item, rd.colour, rd.fabric].filter(Boolean).join(' — ');
  return [
    String(order.id || ''),
    String(rd.invoiceNo || '—'),
    String(order.deadline || 'to be confirmed'),
    String(order.name || ''),
    String(order.phone || '—'),
    String(item || ''),
    money(rd.total),
    money(rd.advance),
    money(rd.balance),
    String(order.saleDate || '—'),
  ];
}

module.exports = {
  REMINDER_WHATSAPP_DIGITS,
  REMINDER_DAYS_BEFORE_DEADLINE,
  DELIVERY_DAYS_FROM_SALE,
  TEMPLATE_NAME,
  TEMPLATE_LANGUAGE,
  toDateInput,
  addDays,
  reminderDateFor,
  deadlineForSaleDate,
  todayInPakistan,
  reminderStatusFor,
  isDueForReminder,
  dueReminders,
  isEmailDue,
  reminderChannelsPending,
  cronDueReminders,
  reminderMessage,
  reminderTemplateParams,
};
