'use strict';
/**
 * GET /api/cron/drive-receipts — Google Drive receipt intake.
 *
 * Run by Vercel Cron every day at 04:30 UTC (09:30 PKT, see
 * vercel.json), after the reminders cron. It:
 *   1. lists image files in the ONE Drive folder "Humble Home
 *      Receipts" (DRIVE_RECEIPTS_FOLDER_ID),
 *   2. skips every file already in Firestore `driveReceipts`
 *      (a photo is never read twice),
 *   3. downloads each new photo, reads it with Gemini Flash
 *      (FREE tier — no paid model, ever), and
 *   4. stores the read as a pending receipt in Firestore
 *      `pendingReceipts` for staff to check on the staff page.
 *
 * It NEVER creates an order and NEVER sends anything — the staff
 * review step is mandatory, same as an uploaded photo. If Gemini
 * is not configured or its free-tier quota is hit, the file is
 * recorded as 'needs-gemini' / 'quota-hit' and left for the next
 * run or for staff to upload by hand; the job does NOT fall back
 * to a paid reader.
 *
 * Auth: same as /api/cron/reminders — CRON_SECRET as
 * `Authorization: Bearer <CRON_SECRET>`. ?dryRun=1 lists the new
 * files without downloading or reading anything.
 */
const {
  storeConfigured, storeError, listDriveReceiptIds, saveDriveReceipt,
  savePendingReceipt,
} = require('../_lib/store');
const { driveConfigured, driveFolderId, listReceiptImages, downloadReceiptImage } = require('../_lib/drive');
const { filterNewFiles, buildPendingReceipt } = require('../_lib/drive-intake');
const { geminiConfigured, readReceiptWithGemini, isQuotaError } = require('../_lib/gemini-receipt');

function authorised(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) { return false; }
  const header = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (typeof header === 'string' && header === 'Bearer ' + secret) { return true; }
  const q = req.query || {};
  return q.secret === secret;
}

module.exports = async function handler(req, res) {
  const dryRun = req.query && (req.query.dryRun === '1' || req.query.dryRun === 'true');
  if (!dryRun && !authorised(req)) {
    return res.status(401).json({
      error: 'Not authorised. Set CRON_SECRET in Vercel env vars and call with Authorization: Bearer <CRON_SECRET>. ?dryRun=1 is allowed without it.',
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
  if (!driveConfigured()) {
    return res.status(503).json({
      configured: false,
      error: 'Drive intake is not configured yet. Set DRIVE_RECEIPTS_FOLDER_ID and share the folder with the Firebase service account (see SETUP-GEMINI-FREE-READER.md).',
      folderIdSet: Boolean(driveFolderId()),
    });
  }
  try {
    const files = await listReceiptImages();
    const processedIds = await listDriveReceiptIds();
    const fresh = filterNewFiles(files, processedIds);
    if (dryRun) {
      return res.status(200).json({
        dryRun: true, folderFiles: files.length, newCount: fresh.length,
        geminiConfigured: geminiConfigured(),
        fresh: fresh.map((f) => ({ id: f.id, name: f.name, createdTime: f.createdTime })),
      });
    }
    const results = [];
    let quotaHit = false;
    for (const file of fresh) {
      if (quotaHit) {
        results.push({ id: file.id, name: file.name, status: 'skipped-quota' });
        continue;
      }
      try {
        if (!geminiConfigured()) {
          await saveDriveReceipt({ fileId: file.id, fileName: file.name, status: 'needs-gemini', processedAt: new Date().toISOString() });
          results.push({ id: file.id, name: file.name, status: 'needs-gemini' });
          continue;
        }
        const { buffer, mimeType } = await downloadReceiptImage(file.id);
        if (buffer.length > 2 * 1024 * 1024) {
          await saveDriveReceipt({ fileId: file.id, fileName: file.name, status: 'too-big', processedAt: new Date().toISOString() });
          results.push({ id: file.id, name: file.name, status: 'too-big' });
          continue;
        }
        const read = await readReceiptWithGemini({ imageBase64: buffer.toString('base64'), mimeType });
        const pending = buildPendingReceipt(file, read.parsed, read.source);
        await savePendingReceipt(pending);
        await saveDriveReceipt({ fileId: file.id, fileName: file.name, status: 'read', processedAt: new Date().toISOString(), pendingId: pending.id });
        results.push({ id: file.id, name: file.name, status: 'read', deadline: pending.deadline, reminderDate: pending.reminderDate });
      } catch (e) {
        if (isQuotaError(e)) {
          quotaHit = true;
          await saveDriveReceipt({ fileId: file.id, fileName: file.name, status: 'quota-hit', processedAt: new Date().toISOString() });
          results.push({ id: file.id, name: file.name, status: 'quota-hit', error: 'Free-tier quota hit — falls back to Tesseract, never to a paid model.' });
        } else {
          await saveDriveReceipt({ fileId: file.id, fileName: file.name, status: 'failed', processedAt: new Date().toISOString(), error: String(e && e.message ? e.message : e).slice(0, 300) });
          results.push({ id: file.id, name: file.name, status: 'failed', error: String(e && e.message ? e.message : e), detail: e && e.detail ? e.detail : undefined });
        }
      }
    }
    return res.status(200).json({
      folderFiles: files.length, newCount: fresh.length,
      readCount: results.filter((r) => r.status === 'read').length,
      quotaHit, results,
    });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
};
