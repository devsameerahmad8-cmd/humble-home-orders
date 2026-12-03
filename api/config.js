'use strict';
/**
 * GET /api/config — public status for the browser app, no secrets.
 * Tells the staff page whether orders are shared (Firestore) and
 * whether reminders send themselves (WhatsApp Cloud API + cron).
 */
const { storeConfigured } = require('./_lib/store');
const { whatsappStatus } = require('./_lib/whatsapp');
const { TEMPLATE_NAME } = require('./_lib/reminders');

module.exports = function handler(req, res) {
  const cloud = storeConfigured();
  const wa = whatsappStatus();
  res.status(200).json({
    cloudConfigured: cloud,
    whatsappConfigured: wa.configured,
    autoReminders: cloud && wa.configured,
    templateName: TEMPLATE_NAME,
    reminderNumber: '+971 55 485 0711',
    cronSecretSet: Boolean(process.env.CRON_SECRET),
  });
};
