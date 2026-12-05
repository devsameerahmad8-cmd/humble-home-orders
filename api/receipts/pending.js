'use strict';
/**
 * /api/receipts/pending — receipts picked up from the Google Drive
 * folder and read, waiting for staff to check them.
 *   GET  → pending-review receipts (newest first, max 20)
 *   POST { id, action: 'dismiss' } → staff decided not to use it
 *
 * These are NOT orders and send nothing. Staff review one on the
 * staff page (same review panel as an uploaded photo) and only then
 * create the order — that create also dismisses the pending record.
 * Open like /api/orders (staff page has no login yet — see README).
 */
const {
  storeConfigured, storeError, listPendingReceipts, markPendingReceipt,
} = require('../_lib/store');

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
  if (!storeConfigured()) {
    const err = storeError();
    return res.status(503).json({
      configured: false,
      error: 'Shared store is not configured yet (FIREBASE_SERVICE_ACCOUNT_JSON missing).',
      detail: err ? String(err.message || err) : undefined,
    });
  }
  try {
    if (req.method === 'GET') {
      const pending = await listPendingReceipts();
      return res.status(200).json({ configured: true, pending });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (!body.id || body.action !== 'dismiss') {
        return res.status(400).json({ error: 'POST { id, action: "dismiss" }' });
      }
      const out = await markPendingReceipt(body.id, 'dismissed');
      return res.status(200).json({ configured: true, ...out });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
};
