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

// --- Automatic EMAIL reminders (added 2026-12-04) ---
const E = require('../api/_lib/email');

test('email recipients default to BOTH team addresses, env can override', () => {
  delete process.env.REMINDER_EMAILS;
  assert.deepEqual(E.reminderEmails(), [
    'enquiry@humblehomefurniture.com', 'humblehome2025@gmail.com',
  ]);
  assert.equal(E.emailConfigured(), true);
  process.env.REMINDER_EMAILS = 'enquiry@humblehomefurniture.com, enquiry@humblehomefurniture.com, bad-address';
  assert.deepEqual(E.reminderEmails(), ['enquiry@humblehomefurniture.com']); // deduped, invalid dropped
  process.env.REMINDER_EMAILS = '';
  assert.deepEqual(E.reminderEmails(), []);
  assert.equal(E.emailConfigured(), false);
  delete process.env.REMINDER_EMAILS;
});

test('email subject and fields carry ALL the order details', () => {
  const o = order({ receiptDetails: { invoiceNo: '1244', colour: 'Beige', fabric: 'Velvet', total: 5250, advance: 3600, balance: 1650 } });
  assert.equal(E.reminderEmailSubject(o), 'Humble Home delivery reminder — Order HH-1001 due 2026-11-28');
  const fields = E.reminderEmailFields(o);
  const joined = Object.values(fields).join('\n');
  for (const needle of ['HH-1001', '1244', '2026-11-21', '2026-11-28', 'Naveed', '050-4473027', 'Sofa Bed 200', 'Beige', 'Velvet', 'furniture', 'International City', '5250', '3600', '1650']) {
    assert.ok(joined.includes(needle), 'email fields must contain ' + needle);
  }
});

test('email window: due day only, never on the deadline day itself', () => {
  // HH-1001: deadline 2026-11-28, due day 2026-11-26
  assert.equal(R.isEmailDue(order(), '2026-11-25'), false); // day before
  assert.equal(R.isEmailDue(order(), '2026-11-26'), true); // due day
  assert.equal(R.isEmailDue(order(), '2026-11-27'), true); // retry day only
  assert.equal(R.isEmailDue(order(), '2026-11-28'), false); // deadline day: never
  assert.equal(R.isEmailDue(order(), '2026-11-29'), false); // after deadline: never
});

test('cron channels are independent: email pending on due day even with WhatsApp unconfigured', () => {
  const o = order();
  assert.deepEqual(R.reminderChannelsPending(o, { whatsappConfigured: false }, '2026-11-26'), ['email']);
  assert.deepEqual(R.reminderChannelsPending(o, { whatsappConfigured: true }, '2026-11-26'), ['email', 'whatsapp']);
  // email already sent, WhatsApp still pending
  assert.deepEqual(R.reminderChannelsPending(
    order({ reminderEmailSentAt: '2026-11-26T09:00:00.000Z' }),
    { whatsappConfigured: true }, '2026-11-26'), ['whatsapp']);
  // both sent: nothing pending, and cron drops the order
  const both = order({ reminderEmailSentAt: '2026-11-26T09:00:00.000Z', reminderWhatsappSentAt: '2026-11-26T09:01:00.000Z' });
  assert.deepEqual(R.reminderChannelsPending(both, { whatsappConfigured: true }, '2026-11-26'), []);
  assert.deepEqual(R.cronDueReminders([o, both], '2026-11-26', { whatsappConfigured: true }).map((x) => x.id), ['HH-1001']);
  // on the deadline day the email channel is closed, so with WhatsApp
  // unconfigured there is nothing for the cron to do
  assert.deepEqual(R.cronDueReminders([o], '2026-11-28', { whatsappConfigured: false }), []);
});

function stubFetch(calls, reply) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: reply.ok, status: reply.status || 200, json: async () => reply.body };
  };
  return () => { globalThis.fetch = realFetch; };
}

test('sendReminderEmails POSTs once per recipient to FormSubmit ajax, with the right subject', async () => {
  delete process.env.REMINDER_EMAILS;
  const calls = [];
  const restore = stubFetch(calls, { ok: true, body: { success: 'true', message: 'OK' } });
  try {
    const result = await E.sendReminderEmails(order());
    assert.deepEqual(result.recipients, ['enquiry@humblehomefurniture.com', 'humblehome2025@gmail.com']);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://formsubmit.co/ajax/enquiry%40humblehomefurniture.com');
    assert.equal(calls[1].url, 'https://formsubmit.co/ajax/humblehome2025%40gmail.com');
    const body = JSON.parse(calls[0].opts.body);
    assert.equal(body._subject, 'Humble Home delivery reminder — Order HH-1001 due 2026-11-28');
    assert.equal(body._template, 'table');
    assert.equal(body._captcha, 'false');
    assert.equal(body.Order, 'HH-1001');
    assert.equal(body['Delivery deadline'], '2026-11-28');
    assert.ok(calls[0].opts.headers.Referer, 'a Referer must be sent or FormSubmit refuses the request');
  } finally { restore(); }
});

test('a FormSubmit success of "false" (string) is a FAILURE, not a send', async () => {
  const calls = [];
  // "false" is a non-empty string, so a truthy check would wrongly pass it.
  const restore = stubFetch(calls, { ok: true, body: { success: 'false', message: "This form needs Activation. We've sent you an email containing an 'Activate Form' link." } });
  try {
    await assert.rejects(() => E.sendReminderEmails(order()), /needs Activation/);
    assert.equal(calls.length, 2, 'both recipients are attempted, both fail, and nothing is marked sent');
  } finally { restore(); }
});

test('a failed email is not treated as sent (network / HTTP error throws)', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  try {
    await assert.rejects(() => E.sendReminderEmails(order()), /HTTP 500/);
  } finally { globalThis.fetch = realFetch; }
});
