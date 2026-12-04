'use strict';
/**
 * GET /api/cron/reminders — the automatic reminder sender.
 *
 * Run by Vercel Cron every day at 04:00 UTC (09:00 PKT, see
 * vercel.json). It:
 *   1. reads all orders from the shared Firestore store,
 *   2. picks the ones whose reminder is due (deadline − 2 days,
 *      sale + 5 days) and that still have a channel left to send,
 *   3. sends each one by EMAIL to BOTH
 *      enquiry@humblehomefurniture.com AND humblehome2025@gmail.com
 *      (FormSubmit, no account/key — see api/_lib/email.js), and,
 *      if WhatsApp is configured, as a WhatsApp TEMPLATE message to
 *      +971 55 485 0711 ONLY (no other number, ever),
 *   4. marks each channel sent only after THAT channel actually
 *      succeeded, and marks the order fully sent only when every
 *      due channel has sent — so it is never sent twice, and a
 *      failed channel is retried by the next run.
 *
 * Email is DUE DAY ONLY (confirmed by Sameer, 2026-12-04): it is
 * scheduled for the reminder due day itself, never also on the
 * deadline day. The one day after the due day is only a retry
 * window if the due-day send failed; from the deadline day on,
 * no email goes out. WhatsApp keeps its existing catch-up
 * behaviour (a missed due day is still sent on the next run).
 * The website number +971 55 485 0711 is NOT a sender — it
 * stays on normal WhatsApp for leads; email is the route instead.
 *
 * The two channels are INDEPENDENT: if WhatsApp is not configured,
 * email still sends (and vice versa). A failed email is NOT marked
 * sent, so the next day's run retries it — but only while it is
 * still the due day for email; see isDueDayForReminder.
 *
 * Uploading a receipt, reviewing OCR or saving an order does NOT call
 * this — nothing here sends anything before the due day.
 *
 * Auth: if CRON_SECRET is set in Vercel env vars, the caller must
 * send it as `Authorization: Bearer <CRON_SECRET>` (Vercel Cron does
 * this automatically). If CRON_SECRET is not set, real sending is
 * refused — only ?dryRun=1 is allowed, so nobody can trigger sends
 * by guessing the URL before the secret exists.
 * ?dryRun=1 lists the due orders (and which channels are pending)
 * without sending anything.
 */
const {
  storeConfigured, storeError, listOrders, markReminderSent,
  markReminderEmailSent, markReminderWhatsappSent,
} = require('../_lib/store');
const { whatsappConfigured, sendTemplateMessage } = require('../_lib/whatsapp');
const { emailConfigured, emailStatus, sendReminderEmails } = require('../_lib/email');
const {
  cronDueReminders, reminderChannelsPending, todayInPakistan, reminderMessage,
} = require('../_lib/reminders');

function authorised(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) { return false; }
  const header = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (typeof header === 'string' && header === 'Bearer ' + secret) { return true; }
  // Vercel Cron also sends the secret this way on some plans; accept it
  // as a query param only over the same bearer check — never log it.
  const q = req.query || {};
  return q.secret === secret;
}

module.exports = async function handler(req, res) {
  const dryRun = req.query && (req.query.dryRun === '1' || req.query.dryRun === 'true');
  if (!dryRun && !authorised(req)) {
    return res.status(401).json({
      error: 'Not authorised. Set CRON_SECRET in Vercel env vars and call with Authorization: Bearer <CRON_SECRET> (Vercel Cron does this automatically). ?dryRun=1 is allowed without it.',
    });
  }
  if (!storeConfigured()) {
    const err = storeError();
    return res.status(503).json({
      configured: false,
      error: 'Shared store is not configured yet (FIREBASE_SERVICE_ACCOUNT_JSON missing).',
      detail: err ? String(err.message || err) : undefined,
    });
  }
  const emailOk = emailConfigured();
  const waOk = whatsappConfigured();
  if (!emailOk && !waOk && !dryRun) {
    return res.status(503).json({
      configured: false,
      error: 'No reminder channel is configured yet (no email recipients and WhatsApp Cloud API not configured).',
    });
  }
  try {
    const today = todayInPakistan();
    const orders = await listOrders();
    const due = cronDueReminders(orders, today, { whatsappConfigured: waOk });
    if (dryRun) {
      return res.status(200).json({
        dryRun: true, today, dueCount: due.length,
        emailConfigured: emailOk, whatsappConfigured: waOk,
        reminderEmails: emailStatus().reminderEmails,
        due: due.map((o) => ({
          id: o.id, deadline: o.deadline, customer: o.name, item: o.item,
          pendingChannels: reminderChannelsPending(o, { whatsappConfigured: waOk }, today),
        })),
      });
    }
    const results = [];
    for (const order of due) {
      const pending = reminderChannelsPending(order, { whatsappConfigured: waOk }, today);
      const sentAt = new Date().toISOString();
      const errors = [];
      let emailResult = null;
      let waResult = null;
      // Email first: independent of WhatsApp — it sends even when
      // WhatsApp is not configured, and a failure here never blocks
      // the WhatsApp attempt below.
      if (pending.includes('email')) {
        try {
          emailResult = await sendReminderEmails(order);
          await markReminderEmailSent(order.id, { sentAt, via: 'email-auto' });
        } catch (e) {
          errors.push('email: ' + String(e && e.message ? e.message : e));
        }
      }
      if (pending.includes('whatsapp')) {
        try {
          waResult = await sendTemplateMessage(order);
          await markReminderWhatsappSent(order.id, {
            sentAt, via: 'whatsapp-cloud-api-auto', messageId: waResult.messageId,
          });
        } catch (e) {
          errors.push('whatsapp: ' + String(e && e.message ? e.message : e));
        }
      }
      // Fully sent only when every channel that was pending is now
      // sent (a channel already sent on an earlier run counts too).
      const emailDone = Boolean(order.reminderEmailSentAt || emailResult);
      const waDone = !waOk || Boolean(order.reminderWhatsappSentAt || waResult);
      const fullySent = emailDone && waDone && errors.length === 0;
      if (fullySent) {
        const via = [];
        if (emailDone) { via.push('email-auto'); }
        if (waOk && waDone) { via.push('whatsapp-cloud-api-auto'); }
        await markReminderSent(order.id, { sentAt, via: via.join('+'), messageId: waResult && waResult.messageId });
      }
      results.push({
        id: order.id,
        sent: fullySent,
        email: emailResult ? { sent: true, to: emailResult.recipients } : (pending.includes('email') ? { sent: false } : { sent: true, alreadySent: true }),
        whatsapp: waResult ? { sent: true, messageId: waResult.messageId } : (pending.includes('whatsapp') ? { sent: false } : { sent: false, skipped: !waOk }),
        error: errors.length ? errors.join('; ') : undefined,
        text: reminderMessage(order),
      });
    }
    return res.status(200).json({
      today,
      checked: orders.length,
      dueCount: due.length,
      sentCount: results.filter((r) => r.sent).length,
      failedCount: results.filter((r) => !r.sent).length,
      results,
    });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
};
