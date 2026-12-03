'use strict';
/**
 * GET /api/cron/reminders — the automatic reminder sender.
 *
 * Run by Vercel Cron every day at 04:00 UTC (09:00 PKT, see
 * vercel.json). It:
 *   1. reads all orders from the shared Firestore store,
 *   2. picks the ones whose reminder is due today (deadline − 2 days,
 *      sale + 5 days) and has NOT been sent yet,
 *   3. sends each one as a WhatsApp TEMPLATE message to
 *      +971 55 485 0711 ONLY (no other number, ever),
 *   4. marks each sent order reminderSentAt / reminderSentVia in
 *      Firestore, so it is never sent twice.
 *
 * Uploading a receipt, reviewing OCR or saving an order does NOT call
 * this — nothing here sends anything before the due day.
 *
 * Auth: if CRON_SECRET is set in Vercel env vars, the caller must
 * send it as `Authorization: Bearer <CRON_SECRET>` (Vercel Cron does
 * this automatically). If CRON_SECRET is not set, real sending is
 * refused — only ?dryRun=1 is allowed, so nobody can trigger sends
 * by guessing the URL before the secret exists.
 * ?dryRun=1 lists the due orders without sending anything.
 */
const { storeConfigured, storeError, listOrders, markReminderSent } = require('../_lib/store');
const { whatsappConfigured, sendTemplateMessage } = require('../_lib/whatsapp');
const { dueReminders, todayInPakistan, reminderMessage } = require('../_lib/reminders');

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
  if (!whatsappConfigured() && !dryRun) {
    return res.status(503).json({
      configured: false,
      error: 'WhatsApp Cloud API is not configured yet (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN missing).',
    });
  }
  try {
    const today = todayInPakistan();
    const orders = await listOrders();
    const due = dueReminders(orders, today);
    if (dryRun) {
      return res.status(200).json({
        dryRun: true, today, dueCount: due.length,
        due: due.map((o) => ({ id: o.id, deadline: o.deadline, customer: o.name, item: o.item })),
      });
    }
    const results = [];
    for (const order of due) {
      try {
        const sent = await sendTemplateMessage(order);
        const sentAt = new Date().toISOString();
        await markReminderSent(order.id, { sentAt, via: 'whatsapp-cloud-api-auto', messageId: sent.messageId });
        results.push({ id: order.id, sent: true, messageId: sent.messageId, text: reminderMessage(order) });
      } catch (e) {
        // One failed send must not block the others, and must NOT be
        // marked sent — it will be retried by tomorrow's run.
        results.push({ id: order.id, sent: false, error: String(e && e.message ? e.message : e) });
      }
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
