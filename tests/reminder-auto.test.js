'use strict';
/* Tests for the automatic reminder sender (api/_lib/*).
 * Run: npm test   (node --test tests/)
 * These test the rules, not Meta/Firebase: no network, no secrets.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../api/_lib/reminders');
const { cleanOrder } = require('../api/_lib/store');

function order(over) {
  return Object.assign({
    id: 'HH-1001',
    number: 1001,
    createdAt: '2026-11-21T00:00:00.000Z',
    status: 'new',
    service: 'furniture',
    item: 'Sofa Bed 200',
    name: 'Naveed',
    phone: '050-4473027',
    phoneDigits: '971504473027',
    email: 'naveed@example.com',
    area: 'International City',
    saleDate: '2026-11-21',
    deadline: '2026-11-28',
    deadlineSource: '7-day',
    receiptDetails: { invoiceNo: '1244', total: 5250, advance: 3600, balance: 1650 },
  }, over || {});
}

test('deadline = sale + 7 days, reminder = deadline − 2 days = sale + 5', () => {
  assert.equal(R.deadlineForSaleDate('2026-11-21'), '2026-11-28');
  assert.equal(R.reminderDateFor('2026-11-28'), '2026-11-26');
  assert.equal(R.reminderDateFor('2026-12-09'), '2026-12-07');
  // month / year boundary
  assert.equal(R.deadlineForSaleDate('2026-12-28'), '2027-01-04');
  assert.equal(R.reminderDateFor('2027-01-04'), '2027-01-02');
});

test('due selection: only due-and-unsent orders are picked', () => {
  const orders = [
    order(), // due 2026-11-26, not sent
    order({ id: 'HH-1002', deadline: '2026-12-09' }), // due 2026-12-07, not yet
    order({ id: 'HH-1003', reminderSentAt: '2026-11-26T09:00:00.000Z' }), // already sent
    order({ id: 'HH-1004', deadline: undefined }), // no deadline
  ];
  const due = R.dueReminders(orders, '2026-11-26');
  assert.deepEqual(due.map((o) => o.id), ['HH-1001']);
  // overdue and still unsent is still due (catch-up on the next run)
  assert.deepEqual(R.dueReminders(orders, '2026-11-29').map((o) => o.id), ['HH-1001']);
  // the day before the due date, nothing is due
  assert.deepEqual(R.dueReminders(orders, '2026-11-25'), []);
});

test('upload / save must not make a reminder due — status is scheduled before the day', () => {
  assert.equal(R.reminderStatusFor(order(), '2026-11-22'), 'scheduled');
  assert.equal(R.reminderStatusFor(order(), '2026-11-26'), 'due');
  assert.equal(R.reminderStatusFor(order({ reminderSentAt: '2026-11-26T09:00:00.000Z' }), '2026-11-26'), 'sent');
  assert.equal(R.reminderStatusFor(order({ deadline: undefined }), '2026-11-26'), 'none');
});

test('reminder goes ONLY to +971 55 485 0711', () => {
  assert.equal(R.REMINDER_WHATSAPP_DIGITS, '971554850711');
});

test('template parameters carry ALL the order information, in order', () => {
  const params = R.reminderTemplateParams(order());
  assert.equal(params.length, 10);
  assert.equal(params[0], 'HH-1001'); // order
  assert.equal(params[1], '1244'); // receipt no
  assert.equal(params[2], '2026-11-28'); // deadline
  assert.equal(params[3], 'Naveed'); // customer
  assert.equal(params[4], '050-4473027'); // customer phone
  assert.equal(params[5], 'Sofa Bed 200'); // item
  assert.equal(params[6], '5250'); // total
  assert.equal(params[7], '3600'); // advance
  assert.equal(params[8], '1650'); // balance
  assert.equal(params[9], '2026-11-21'); // sale date
});

test('full reminder text matches the browser app text (same fields)', () => {
  const text = R.reminderMessage(order());
  for (const needle of ['HH-1001', '1244', '2026-11-21', '2026-11-28', 'Naveed', '050-4473027', 'Sofa Bed 200', 'AED 5250', 'AED 3600', 'AED 1650']) {
    assert.ok(text.includes(needle), 'reminder text must contain ' + needle);
  }
  assert.ok(!text.includes('971554850711'), 'text itself carries no phone number');
});

test('written delivery date overrides the 7-day deadline for the reminder', () => {
  // LPO 1234: sale 2/12/2026, written delivery 7/12/2026 → reminder 5/12/2026
  const lpo = order({ id: 'HH-1002', saleDate: '2026-12-02', deadline: '2026-12-07', deadlineSource: 'written' });
  assert.equal(R.reminderDateFor(lpo.deadline), '2026-12-05');
  assert.deepEqual(R.dueReminders([lpo], '2026-12-05').map((o) => o.id), ['HH-1002']);
  assert.deepEqual(R.dueReminders([lpo], '2026-12-04'), []);
});

test('cleanOrder strips the receipt photo and unknown fields, keeps reminder fields', () => {
  const cleaned = cleanOrder(order({
    receiptPhoto: 'data:image/jpeg;base64,' + 'x'.repeat(100),
    receiptPhotoName: 'inv1244.jpg',
    evil: 'drop me',
    reminderSentAt: '2026-11-26T09:00:00.000Z',
    reminderSentVia: 'whatsapp-cloud-api-auto',
  }));
  assert.equal(cleaned.receiptPhoto, undefined);
  assert.equal(cleaned.receiptPhotoName, 'inv1244.jpg');
  assert.equal(cleaned.evil, undefined);
  assert.equal(cleaned.reminderSentAt, '2026-11-26T09:00:00.000Z');
  assert.equal(cleaned.reminderSentVia, 'whatsapp-cloud-api-auto');
  assert.equal(cleanOrder({}), null);
  assert.equal(cleanOrder({ id: 123 }), null);
});

test('todayInPakistan is a YYYY-MM-DD date in PKT', () => {
  const today = R.todayInPakistan(new Date('2026-12-03T12:00:00Z')); // 17:00 PKT
  assert.equal(today, '2026-12-03');
  const early = R.todayInPakistan(new Date('2026-12-03T00:30:00Z')); // 05:30 PKT
  assert.equal(early, '2026-12-03');
  const lateUtc = R.todayInPakistan(new Date('2026-12-02T20:00:00Z')); // 01:00 PKT next day
  assert.equal(lateUtc, '2026-12-03');
});
