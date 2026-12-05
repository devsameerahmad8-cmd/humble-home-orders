'use strict';
/* Drive intake tests — pure helpers, no network, no key.
 * Run: npm test   (node --test tests/)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { filterNewFiles, buildPendingReceipt } = require('../api/_lib/drive-intake');
const { parseGeminiReceiptJson } = require('../api/_lib/gemini-receipt');

const FILES = [
  { id: 'f1', name: 'inv-1244.jpg', mimeType: 'image/jpeg', createdTime: '2026-12-05T10:00:00Z', webViewLink: 'https://drive.example/f1' },
  { id: 'f2', name: 'lpo-1234.jpg', mimeType: 'image/jpeg', createdTime: '2026-12-05T11:00:00Z', webViewLink: 'https://drive.example/f2' },
  { id: 'f3', name: 'inv-1197.jpg', mimeType: 'image/jpeg', createdTime: '2026-12-05T12:00:00Z', webViewLink: 'https://drive.example/f3' },
];

test('filterNewFiles: already-read files are skipped, new ones are kept, in order', () => {
  assert.deepEqual(filterNewFiles(FILES, []).map((f) => f.id), ['f1', 'f2', 'f3']);
  assert.deepEqual(filterNewFiles(FILES, ['f1', 'f3']).map((f) => f.id), ['f2']);
  assert.deepEqual(filterNewFiles(FILES, ['f1', 'f2', 'f3']), []);
  assert.deepEqual(filterNewFiles([], ['f1']), []);
  assert.deepEqual(filterNewFiles(FILES, null).map((f) => f.id), ['f1', 'f2', 'f3']);
});

test('buildPendingReceipt: Inv 1244 from Drive gets deadline sale + 7, status pending-review, and is NOT an order', () => {
  const parsed = parseGeminiReceiptJson(JSON.stringify({
    receiptNo: '1244', saleDate: '21/11/2026', deliveryDate: null,
    customerName: 'NAVEED', customerPhone: '050-447 3027',
    item: 'Sofa Bed 200', size: null, colour: null, fabric: null,
    total: 5250, advance: 3600, balance: 1650,
  }));
  const pending = buildPendingReceipt(FILES[0], parsed, 'gemini-flash');
  assert.equal(pending.id, 'f1');
  assert.equal(pending.fileId, 'f1');
  assert.equal(pending.fileName, 'inv-1244.jpg');
  assert.equal(pending.status, 'pending-review');
  assert.equal(pending.deadline, '2026-11-28');
  assert.equal(pending.deadlineSource, '7-day');
  assert.equal(pending.reminderDate, '2026-11-26');
  assert.equal(pending.parsed.invoiceNo.value, '1244');
  // a pending receipt carries no order id and no sent flags
  assert.equal(pending.orderId, undefined);
  assert.equal(pending.reminderSentAt, undefined);
});

test('buildPendingReceipt: LPO 1234 keeps the written delivery date as the deadline', () => {
  const parsed = parseGeminiReceiptJson(JSON.stringify({
    receiptNo: '1234', saleDate: '2/12/2026', deliveryDate: '7/12/2026',
    customerName: null, customerPhone: '0586996112',
    item: 'Sofa Bed', size: '230x180', colour: '5058-15', fabric: 'AL-nassage',
    total: null, advance: null, balance: null,
  }));
  const pending = buildPendingReceipt(FILES[1], parsed, 'gemini-flash');
  assert.equal(pending.deadline, '2026-12-07');
  assert.equal(pending.deadlineSource, 'written');
  assert.equal(pending.reminderDate, '2026-12-05');
});
