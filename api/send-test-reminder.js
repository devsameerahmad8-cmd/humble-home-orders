'use strict';
/**
 * POST /api/send-test-reminder — send ONE due reminder on demand,
 * for testing the automatic sender without waiting for the 09:00 PKT
 * cron run. Body: {orderId:"HH-1001"}.
 *
 * Same rules as the cron: only to +971 55 485 0711, only a template
 * message, and the order is marked sent afterwards. Requires
 * CRON_SECRET (Authorization: Bearer <CRON_SECRET>), same as the cron.
 * Refuses orders that are not due yet or already sent — the test must
 * use a due order (create one with a sale date 5+ days ago, or use
 * ?dryRun on the cron to see what is due).
 */
const { storeConfigured, getOrder, markReminderSent } = require('./_lib/store');
const { whatsappConfigured, sendTemplateMessage } = require('./_lib/whatsapp');
const { reminderStatusFor, todayInPakistan, reminderMessage } = require('./_lib/reminders');

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') { resolve(req.body); return; }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (!raw) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const secret = process.env.CRON_SECRET;
  const header = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (!secret || header !== 'Bearer ' + secret) {
    return res.status(401).json({ error: 'Not authorised. Set CRON_SECRET in Vercel env vars and call with Authorization: Bearer <CRON_SECRET>.' });
  }
  if (!storeConfigured() || !whatsappConfigured()) {
    return res.status(503).json({ error: 'Shared store and WhatsApp Cloud API must both be configured first (see SETUP-AUTOMATIC-REMINDERS.md).' });
  }
  try {
    const body = await readBody(req);
    const order = await getOrder(body.orderId);
    if (!order) { return res.status(404).json({ error: 'Order not found: ' + String(body.orderId) }); }
    const status = reminderStatusFor(order, todayInPakistan());
    if (status !== 'due') {
      return res.status(400).json({ error: 'Order ' + order.id + ' reminder is "' + status + '", not due. Only due reminders can be sent.' });
    }
    const sent = await sendTemplateMessage(order);
    const sentAt = new Date().toISOString();
    await markReminderSent(order.id, { sentAt, via: 'whatsapp-cloud-api-auto', messageId: sent.messageId });
    return res.status(200).json({ sent: true, id: order.id, messageId: sent.messageId, text: reminderMessage(order) });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
};
