'use strict';
/**
 * GET /api/config — public status for the browser app, no secrets.
 * Tells the staff page whether orders are shared (Firestore) and
 * whether reminders send themselves (WhatsApp Cloud API + cron).
 */
const { storeConfigured } = require('./_lib/store');
const { whatsappStatus } = require('./_lib/whatsapp');
const { emailStatus } = require('./_lib/email');
const { geminiConfigured } = require('./_lib/gemini-receipt');
const { driveConfigured, driveFolderId } = require('./_lib/drive');
const { TEMPLATE_NAME } = require('./_lib/reminders');

module.exports = function handler(req, res) {
  const cloud = storeConfigured();
  const wa = whatsappStatus();
  const email = emailStatus();
  res.status(200).json({
    cloudConfigured: cloud,
    whatsappConfigured: wa.configured,
    autoReminders: cloud && (wa.configured || email.configured),
    autoEmailReminders: cloud && email.configured,
    emailConfigured: email.configured,
    reminderEmails: email.reminderEmails,
    templateName: TEMPLATE_NAME,
    reminderNumber: '+971 55 485 0711',
    cronSecretSet: Boolean(process.env.CRON_SECRET),
    // FREE receipt reader (Gemini Flash, free tier) + Drive intake.
    // No paid reader is used anywhere: if Gemini is not configured
    // the staff page reads receipts with free Tesseract.js instead.
    reader: geminiConfigured() ? 'gemini-flash-free' : 'tesseract-only',
    geminiConfigured: geminiConfigured(),
    driveConfigured: driveConfigured(),
    driveFolderSet: Boolean(driveFolderId()),
  });
};
