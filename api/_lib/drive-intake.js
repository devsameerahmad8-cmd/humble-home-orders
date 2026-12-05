'use strict';
/**
 * Drive intake helpers (pure, tested): which Drive files are new,
 * and what a pending receipt record looks like. No network here —
 * the cron endpoint does the fetching, this decides what to do
 * with what it found.
 *
 * A pending receipt is NEVER an order and NEVER sends anything.
 * Staff check it on the staff page (same review panel as an
 * uploaded photo) and only then create the order. The deadline is
 * already computed here so the review panel can show it:
 * sale + 7 days, or the written delivery date on the receipt.
 */
const { deadlineFromDates } = require('./gemini-receipt');

/** Files in the folder that have no driveReceipts record yet. */
function filterNewFiles(files, processedIds) {
  const seen = new Set(processedIds || []);
  return (files || []).filter((f) => f && f.id && !seen.has(f.id));
}

function buildPendingReceipt(file, parsed, source) {
  const dl = deadlineFromDates(
    parsed && parsed.saleDate ? parsed.saleDate.value : undefined,
    parsed && parsed.deliveryDate ? parsed.deliveryDate.value : undefined
  );
  return {
    id: file.id,
    fileId: file.id,
    fileName: file.name || '',
    driveLink: file.webViewLink || '',
    mimeType: file.mimeType || '',
    createdTime: file.createdTime || '',
    source: source || 'gemini-flash',
    parsed: parsed || null,
    deadline: dl.deadline || null,
    deadlineSource: dl.deadlineSource || null,
    reminderDate: dl.reminderDate || null,
    status: 'pending-review',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

module.exports = { filterNewFiles, buildPendingReceipt };
