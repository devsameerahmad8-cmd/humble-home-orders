'use strict';
/* Reminder-only site: no receipt sharing, no hand-set deadline.
 * Run: npm test   (node --test tests/)
 *
 * Sameer, 2026-12-04: "We don't need to share the receipt to the
 * customer… We are uploading for the deadline. Not for anything. So
 * it's for the reminder only. We use this website for only the reminder."
 * 1. The "Send receipt on WhatsApp" button is gone from order cards —
 *    staff never send a receipt to a customer from this site.
 * 2. The "Set deadline by hand" button is gone — the deadline comes
 *    from the receipt only: the written delivery date on the receipt
 *    if there is one, otherwise sale date + 7 days, permanently,
 *    never 10. No code path may create a 'manual' deadline any more
 *    (the one remaining 'manual' mention is only the display note
 *    for orders saved before this change).
 * 3. Kept on purpose: the date picker for sale date / written
 *    delivery date, and the "Set sale date" / "Use written date
 *    instead" buttons — correcting a misread date in the review step
 *    is not a separate deadline button, the deadline is recomputed
 *    from those dates.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appSrc = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

test('no receipt is sent to a customer from an order card', function () {
  assert.ok(!appSrc.includes('Send receipt on WhatsApp'),
    'Send receipt on WhatsApp button must be gone');
  assert.ok(!appSrc.includes('customerReceiptPhotoLink'),
    'receipt-share link helper must be gone');
  assert.ok(!appSrc.includes('mark-sent'),
    'Receipt sent button must be gone');
  assert.ok(!appSrc.includes('Receipt sent'),
    'no receipt-sent marking anywhere');
});

test('no deadline can be set by hand any more', function () {
  assert.ok(!appSrc.includes('Set deadline by hand'),
    'Set deadline by hand button must be gone');
  assert.ok(!appSrc.includes('set-deadline'),
    'no set-deadline handler may remain');
  assert.ok(!appSrc.includes('deadline-input'),
    'no deadline input field may remain');
  assert.ok(!appSrc.includes("deadlineSource: 'manual'"),
    'no code may create a manual deadline');
  assert.ok(!appSrc.includes("deadlineSource = 'manual'"),
    'no code may create a manual deadline');
});

test('deadline still comes from the receipt dates only', function () {
  assert.ok(appSrc.includes("deadlineSource = 'written'"),
    'written delivery date on the receipt still sets the deadline');
  assert.ok(appSrc.includes("deadlineSource = '7-day'"),
    'sale date + 7 days still sets the deadline');
  assert.ok(appSrc.includes('Set sale date'),
    'sale-date correction button stays (review step)');
  assert.ok(appSrc.includes('Use written date instead'),
    'written-date button stays (review step)');
});
