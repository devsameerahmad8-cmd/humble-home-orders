'use strict';
/**
 * /api/orders — the shared order store.
 *   GET  → list orders (newest first, max 50)
 *   POST → upsert one order {order:{...}} or many {orders:[...]}
 *
 * The browser app calls this when the cloud store is configured; it
 * falls back to localStorage when it is not (503 below). Orders are
 * saved here by the customer page and the staff page alike, so an
 * order placed on a customer's phone appears on the team's computer.
 *
 * Receipt photos are NOT sent here (see api/_lib/store.js — Firestore
 * documents cap at 1 MB, photos can be 2 MB); the photo stays in the
 * staff browser only.
 *
 * Open before live use: this endpoint has no login yet, same as the
 * staff page itself. Do not publish the staff page open — protect it
 * with a team login before it goes live (see README).
 */
const { storeConfigured, storeError, listOrders, saveOrder, saveOrders } = require('./_lib/store');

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
      error: 'Shared store is not configured yet (FIREBASE_SERVICE_ACCOUNT_JSON missing). The app keeps working on this browser only.',
      detail: err ? String(err.message || err) : undefined,
    });
  }
  try {
    if (req.method === 'GET') {
      const orders = await listOrders();
      return res.status(200).json({ configured: true, orders });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (Array.isArray(body.orders)) {
        const saved = await saveOrders(body.orders);
        return res.status(200).json({ configured: true, saved: saved.length });
      }
      if (body.order) {
        const saved = await saveOrder(body.order);
        return res.status(200).json({ configured: true, order: saved });
      }
      return res.status(400).json({ error: 'POST {order:{...}} or {orders:[...]}' });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
};
