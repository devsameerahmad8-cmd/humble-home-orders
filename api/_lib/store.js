'use strict';
/**
 * Shared Firestore store (server-side only).
 *
 * Why server-side: the browser app is a static site with no login, so
 * Firestore credentials must NEVER live in the browser. The Vercel
 * serverless functions below are the only code that touches Firestore,
 * using a Firebase service account from env vars. The browser talks
 * only to /api/orders — it never sees the service account.
 *
 * Env vars (Vercel > Project > Settings > Environment Variables):
 *   FIREBASE_SERVICE_ACCOUNT_JSON — the whole JSON from Firebase
 *     console > Project settings > Service accounts > "Generate new
 *     private key" (paste the file contents as one env var), OR
 *   FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY
 *     (private key with real newlines — in Vercel paste it with \n
 *     escapes; the code below converts them back).
 * No value is invented here. If none is set, storeConfigured() is
 * false and the API answers 503 — the browser keeps working on
 * localStorage (its old behaviour) until the store is set up.
 *
 * Collection: `orders`, one document per order, document id = order id
 * (HH-1001, …). Receipt PHOTOS are NOT stored here: a Firestore
 * document caps at 1 MB and receipt photos can be 2 MB, so the photo
 * data URL stays in the staff browser's localStorage only (see
 * stripPhoto()). Everything else — all order fields the reminder
 * needs — is stored.
 */
let admin = null;
let db = null;
let initError = null;

function serviceAccountFromEnv() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch (e) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON');
    }
  }
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      // Vercel env vars store the key with literal \n — turn them back.
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    };
  }
  return null;
}

function getDb() {
  if (db) { return db; }
  if (initError) { throw initError; }
  const account = serviceAccountFromEnv();
  if (!account) { return null; }
  try {
    admin = require('firebase-admin');
    if (!admin.apps.length) {
      admin.initializeApp({ credential: admin.credential.cert(account) });
    }
    db = admin.firestore();
    return db;
  } catch (e) {
    initError = e;
    throw e;
  }
}

function storeConfigured() {
  try { return !!getDb(); } catch (e) { return false; }
}

function storeError() {
  try { getDb(); return initError; } catch (e) { return e; }
}

/** Fields the server keeps. Anything else on a posted order is dropped. */
const ORDER_FIELDS = [
  'id', 'number', 'createdAt', 'updatedAt', 'status', 'service', 'item',
  'name', 'phone', 'phoneDigits', 'email', 'area', 'preferredVisitDate',
  'notes', 'saleDate', 'writtenDeadline', 'deadline', 'deadlineSource',
  'receiptPhotoName', 'receiptDetails', 'ocrReviewed',
  'reminderSentAt', 'reminderSentVia', 'reminderMessageId',
  // Per-channel sent flags, so email and WhatsApp are independent:
  // one channel failing (or not configured) must not block or
  // falsely complete the other. reminderSentAt is only set once
  // every channel that was due has actually sent.
  'reminderEmailSentAt', 'reminderEmailSentVia',
  'reminderWhatsappSentAt', 'reminderWhatsappSentVia',
];

function cleanOrder(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') { return null; }
  const order = {};
  for (const f of ORDER_FIELDS) {
    if (raw[f] !== undefined) { order[f] = raw[f]; }
  }
  // Never store the receipt photo (see header): it can be 2 MB, over
  // the 1 MB Firestore document limit. receiptPhotoName is kept.
  delete order.receiptPhoto;
  if (!order.updatedAt) { order.updatedAt = new Date().toISOString(); }
  return order;
}

function orderFromDoc(doc) {
  const data = doc.data() || {};
  data.id = doc.id;
  return data;
}

async function listOrders() {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  const snap = await firestore.collection('orders').orderBy('number', 'desc').limit(50).get();
  return snap.docs.map(orderFromDoc);
}

async function saveOrder(raw) {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  const order = cleanOrder(raw);
  if (!order) { throw new Error('Order needs a string id'); }
  await firestore.collection('orders').doc(order.id).set(order, { merge: true });
  return order;
}

async function saveOrders(rawOrders) {
  const out = [];
  for (const raw of rawOrders || []) {
    out.push(await saveOrder(raw));
  }
  return out;
}

async function getOrder(id) {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  const doc = await firestore.collection('orders').doc(String(id)).get();
  return doc.exists ? orderFromDoc(doc) : null;
}

/**
 * Drive intake records (collection `driveReceipts`, doc id = Drive
 * file id): one per photo found in the "Humble Home Receipts"
 * folder, so a photo is never read twice. Pending receipts
 * (collection `pendingReceipts`, same doc id) hold the Gemini read
 * for staff to check — they are NOT orders and send nothing until
 * staff review them on the staff page and create the order.
 */
async function listDriveReceiptIds() {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  const snap = await firestore.collection('driveReceipts').select().get();
  // Only 'read' and 'too-big' are final. 'needs-gemini', 'quota-hit'
  // and 'failed' must be retried on the next run once the key/quota
  // is fixed — so they are NOT counted as processed here.
  return snap.docs
    .filter((d) => { const s = (d.data() || {}).status; return s === 'read' || s === 'too-big'; })
    .map((d) => d.id);
}

async function saveDriveReceipt(record) {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  if (!record || !record.fileId) { throw new Error('Drive receipt needs a fileId'); }
  await firestore.collection('driveReceipts').doc(String(record.fileId)).set(
    Object.assign({ updatedAt: new Date().toISOString() }, record), { merge: true });
  return record;
}

async function savePendingReceipt(record) {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  if (!record || !record.id) { throw new Error('Pending receipt needs an id'); }
  await firestore.collection('pendingReceipts').doc(String(record.id)).set(
    Object.assign({ updatedAt: new Date().toISOString() }, record), { merge: true });
  return record;
}

async function listPendingReceipts() {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  const snap = await firestore.collection('pendingReceipts')
    .where('status', '==', 'pending-review').orderBy('createdAt', 'desc').limit(20).get();
  return snap.docs.map((d) => { const data = d.data() || {}; data.id = d.id; return data; });
}

async function markPendingReceipt(id, status) {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  await firestore.collection('pendingReceipts').doc(String(id)).set(
    { status, updatedAt: new Date().toISOString() }, { merge: true });
  return { id: String(id), status };
}

/** Mark a reminder sent — the cron writes this AFTER a successful send. */
async function markReminderSent(id, info) {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  const patch = {
    reminderSentAt: info.sentAt || new Date().toISOString(),
    reminderSentVia: info.via || 'whatsapp-cloud-api-auto',
    updatedAt: new Date().toISOString(),
  };
  if (info.messageId) { patch.reminderMessageId = info.messageId; }
  await firestore.collection('orders').doc(String(id)).set(patch, { merge: true });
  return patch;
}

/** Mark just the EMAIL channel sent (after ALL recipients succeeded). */
async function markReminderEmailSent(id, info) {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  const patch = {
    reminderEmailSentAt: info.sentAt || new Date().toISOString(),
    reminderEmailSentVia: info.via || 'email-auto',
    updatedAt: new Date().toISOString(),
  };
  await firestore.collection('orders').doc(String(id)).set(patch, { merge: true });
  return patch;
}

/** Mark just the WHATSAPP channel sent (after the template send succeeded). */
async function markReminderWhatsappSent(id, info) {
  const firestore = getDb();
  if (!firestore) { throw new Error('Firestore is not configured'); }
  const patch = {
    reminderWhatsappSentAt: info.sentAt || new Date().toISOString(),
    reminderWhatsappSentVia: info.via || 'whatsapp-cloud-api-auto',
    updatedAt: new Date().toISOString(),
  };
  if (info.messageId) { patch.reminderMessageId = info.messageId; }
  await firestore.collection('orders').doc(String(id)).set(patch, { merge: true });
  return patch;
}

module.exports = { storeConfigured, storeError, listOrders, saveOrder, saveOrders, getOrder, markReminderSent, markReminderEmailSent, markReminderWhatsappSent, cleanOrder, listDriveReceiptIds, saveDriveReceipt, savePendingReceipt, listPendingReceipts, markPendingReceipt };
