/**
 * Humble Home Orders — standalone app.
 *
 * Extracted 2026-12-03 from the draft on branch
 * `order-automation-receipt-reminder` in code4lifestyle/humblehome
 * (livora/src/app: order-request.model.ts, order-request.service.ts,
 * whatsapp.util.ts, order-request + staff-orders components).
 * Rebuilt as a plain static app (no framework, no build step) with the
 * same behaviour: same fields, same validation, same HH-1001 numbering,
 * same WhatsApp message texts, same 2 MB receipt-photo limit.
 *
 * Numbers (confirmed by Sameer, 2026-12-03):
 * - Team WhatsApp for orders: +971 52 230 7573 (digits 971522307573)
 * - Deadline reminder: ONLY +971 55 485 0711 (digits 971554850711),
 *   the Humble Home website phone. NOT the customer, NOT the team number.
 * - Reminder date = deadline minus 2 days.
 * - Delivery rule (confirmed by Sameer, 2026-12-03, from his paper
 *   receipts: Invoice 1244 Naveed 21/11 sofa bed AED 5250; LPO 1234
 *   2/12 sofa bed 230x180; Invoice 1197 pillow covers AED 250):
 *   deadline = sale date on the receipt + 7 days, so the reminder
 *   (deadline − 2 days) = sale date + 5 days. If a receipt shows a
 *   written delivery date, that written date is used instead and the
 *   difference from the 7-day date is shown — never silently overridden.
 *
 * Honest limits (kept from the draft, do not claim otherwise):
 * - A wa.me link only opens WhatsApp with text ready. The person still
 *   taps Send. It cannot attach the receipt photo by itself.
 * - The 2-day reminder is flagged on the staff page, not sent by itself.
 *   Full automatic sending needs a WhatsApp Business API account.
 * - Orders + receipt photos live in this browser's localStorage only.
 * - The staff page has NO login in this draft — protect it before live.
 */
'use strict';

var STORAGE_KEY = 'humblehome.order-requests.v1';
var MAX_REQUESTS = 50;
var FIRST_ORDER_NUMBER = 1001;
var REMINDER_DAYS_BEFORE_DEADLINE = 2;
var DELIVERY_DAYS_FROM_SALE = 7; // deadline = sale date + 7 days
var MAX_PHOTO_BYTES = 2 * 1024 * 1024;

var TEAM_WHATSAPP_DIGITS = '971522307573'; // +971 52 230 7573
var REMINDER_WHATSAPP_DIGITS = '971554850711'; // +971 55 485 0711 ONLY

var STATUSES = [
  { id: 'new', label: 'New — waiting for team' },
  { id: 'quotation', label: 'Quotation sent' },
  { id: 'approved', label: 'Approved — production can start' },
  { id: 'in-production', label: 'In production' },
  { id: 'delivered', label: 'Delivered & installed' },
];

var EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ---------- helpers ---------- */

function toDateInput(date) {
  return date.getFullYear() + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

function reminderDateFor(deadline) {
  if (!deadline) { return undefined; }
  var date = new Date(deadline + 'T12:00:00');
  if (Number.isNaN(date.getTime())) { return undefined; }
  date.setDate(date.getDate() - REMINDER_DAYS_BEFORE_DEADLINE);
  return toDateInput(date);
}

/* Deadline = sale date + 7 days. Reminder = deadline − 2 days = sale + 5. */
function addDays(isoDate, days) {
  if (!isoDate) { return undefined; }
  var date = new Date(isoDate + 'T12:00:00');
  if (Number.isNaN(date.getTime())) { return undefined; }
  date.setDate(date.getDate() + days);
  return toDateInput(date);
}

function deadlineForSaleDate(saleDate) {
  return addDays(saleDate, DELIVERY_DAYS_FROM_SALE);
}

function reminderDateForSaleDate(saleDate) {
  return addDays(saleDate, DELIVERY_DAYS_FROM_SALE - REMINDER_DAYS_BEFORE_DEADLINE);
}

function daysBetween(a, b) {
  if (!a || !b) { return undefined; }
  var da = new Date(a + 'T12:00:00');
  var db = new Date(b + 'T12:00:00');
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) { return undefined; }
  return Math.round((db.getTime() - da.getTime()) / 86400000);
}

/* Human-readable note for how an order's deadline was set. */
function deadlineNote(order) {
  if (!order.deadline) { return ''; }
  if (order.deadlineSource === 'written' && order.saleDate) {
    var ruleDate = deadlineForSaleDate(order.saleDate);
    var diff = daysBetween(ruleDate, order.deadline);
    if (diff === 0) { return 'Written delivery date on the receipt — same as the 7-day rule.'; }
    if (diff > 0) {
      return 'Written delivery date on the receipt — ' + diff + ' day' + (diff === 1 ? '' : 's') +
        ' after the 7-day deadline (' + ruleDate + '). Written date used.';
    }
    return 'Written delivery date on the receipt — ' + (-diff) + ' day' + (diff === -1 ? '' : 's') +
      ' before the 7-day deadline (' + ruleDate + '). Written date used.';
  }
  if (order.deadlineSource === '7-day' && order.saleDate) {
    return 'Sale date ' + order.saleDate + ' + 7 days.';
  }
  if (order.deadlineSource === 'manual') { return 'Set by hand (not from the sale date).'; }
  return '';
}

function isDueForReminder(order, today) {
  today = today || toDateInput(new Date());
  var reminderDate = reminderDateFor(order.deadline);
  return !!reminderDate && reminderDate <= today && !order.reminderSentAt;
}

function waLink(phoneDigits, message) {
  return 'https://wa.me/' + phoneDigits + '?text=' + encodeURIComponent(message);
}

function serviceLabel(service) {
  return service === 'furniture' ? 'Furniture' : service === 'curtains' ? 'Curtains' : 'Marble';
}

function orderMessage(order) {
  var lines = [
    'New Humble Home order',
    'Order: ' + order.id,
    'Date: ' + new Date(order.createdAt).toLocaleDateString('en-GB'),
    'Service: ' + serviceLabel(order.service),
    'Item: ' + order.item,
    'Name: ' + order.name,
    'Phone: ' + order.phone,
    'Email: ' + order.email,
    'Area: ' + order.area,
  ];
  if (order.preferredVisitDate) { lines.push('Free visit: ' + order.preferredVisitDate); }
  if (order.notes) { lines.push('Notes: ' + order.notes); }
  lines.push('Price: by quotation after the free visit. No payment taken yet.');
  return lines.join('\n');
}

function receiptMessage(order) {
  var deadlineLine;
  if (order.deadline) {
    deadlineLine = 'Delivery deadline: ' + order.deadline +
      (order.saleDate ? ' (sale date ' + order.saleDate + ' + 7 days' +
        (order.deadlineSource === 'written' ? ' — written delivery date on the receipt used instead' : '') + ')' : '');
  } else {
    deadlineLine = 'Delivery deadline: to be confirmed in your quotation.';
  }
  var lines = [
    'Humble Home — your order receipt',
    'Order: ' + order.id,
    'Date: ' + new Date(order.createdAt).toLocaleDateString('en-GB'),
    'Service: ' + serviceLabel(order.service),
    'Item: ' + order.item,
    'Name: ' + order.name,
    'Area: ' + order.area,
    'Price: by quotation after your free consultation visit.',
    deadlineLine,
    'We will call you to arrange the free visit. Thank you!',
  ];
  return lines.join('\n');
}

function reminderMessage(order) {
  var deadline = order.deadline || 'to be confirmed';
  return [
    'Reminder: Humble Home order ' + order.id + ' is due in 2 days.',
    'Service: ' + serviceLabel(order.service) + ' — ' + order.item,
    'Customer: ' + order.name + ' (' + order.phone + ')',
    'Delivery deadline: ' + deadline,
    'Please check the order is ready for delivery and installation.',
  ].join('\n');
}

function teamOrderLink(order) { return waLink(TEAM_WHATSAPP_DIGITS, orderMessage(order)); }
function customerReceiptLink(order) { return waLink(order.phoneDigits, receiptMessage(order)); }
/* Reminder link — ONLY to +971 55 485 0711. No customer reminder link exists. */
function reminderLink(order) { return waLink(REMINDER_WHATSAPP_DIGITS, reminderMessage(order)); }
function customerReceiptPhotoLink(order) {
  return waLink(order.phoneDigits, receiptMessage(order) + '\n\nYour receipt photo is attached in this chat.');
}

/* ---------- storage ---------- */

function isOrderRequest(o) {
  return !!o && typeof o === 'object' &&
    typeof o.id === 'string' && typeof o.number === 'number' &&
    typeof o.createdAt === 'string' && typeof o.service === 'string' &&
    typeof o.item === 'string' && typeof o.name === 'string' &&
    typeof o.phone === 'string' && typeof o.email === 'string' &&
    typeof o.area === 'string';
}

function loadOrders() {
  try {
    var stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(stored) ? stored.filter(isOrderRequest).slice(0, MAX_REQUESTS) : [];
  } catch (e) { return []; }
}

function saveOrders(orders) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(orders)); } catch (e) { /* storage full — photo too large */ }
}

function placeOrder(details) {
  var orders = loadOrders();
  var number = Math.max(FIRST_ORDER_NUMBER - 1, ...orders.map(function (o) { return o.number; })) + 1;
  var phone = details.phone.trim();
  var order = {
    id: 'HH-' + number,
    number: number,
    createdAt: new Date().toISOString(),
    status: 'new',
    service: details.service,
    item: details.item.trim(),
    name: details.name.trim(),
    phone: phone,
    phoneDigits: phone.replace(/\D/g, ''),
    email: details.email.trim(),
    area: details.area.trim(),
    preferredVisitDate: (details.preferredVisitDate || '').trim() || undefined,
    notes: (details.notes || '').trim() || undefined,
  };
  orders = [order].concat(orders).slice(0, MAX_REQUESTS);
  saveOrders(orders);
  return order;
}

function updateOrder(id, patch) {
  var orders = loadOrders().map(function (o) {
    return o.id === id ? Object.assign({}, o, patch) : o;
  });
  saveOrders(orders);
  return orders.find(function (o) { return o.id === id; });
}

/* ---------- UI ---------- */

var toastTimer = null;
function toast(message) {
  var el = document.getElementById('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.hidden = true; }, 6000);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function showPage() {
  var staff = location.hash === '#/orders';
  document.getElementById('page-order').hidden = staff;
  document.getElementById('page-orders').hidden = !staff;
  document.getElementById('nav-order').classList.toggle('active', !staff);
  document.getElementById('nav-orders').classList.toggle('active', staff);
  if (staff) { renderStaff(); }
}

function showReceipt(order) {
  document.getElementById('order-form-wrap').hidden = true;
  document.getElementById('order-receipt').hidden = false;
  document.getElementById('receipt-id').textContent = order.id;
  var rows = [
    ['Order number', order.id],
    ['Service', serviceLabel(order.service)],
    ['Item', order.item],
    ['Name', order.name],
    ['Area', order.area],
    ['Price', 'By quotation after your free consultation visit. No payment now.'],
    ['Delivery deadline', order.deadline
      ? order.deadline + (order.saleDate ? ' (sale date ' + order.saleDate + ' + 7 days)' : '')
      : 'To be confirmed in your quotation.'],
  ];
  document.getElementById('receipt-rows').innerHTML = rows.map(function (r) {
    return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>';
  }).join('');
  document.getElementById('receipt-text').textContent = receiptMessage(order);
  document.getElementById('receipt-team-link').href = teamOrderLink(order);
  document.getElementById('receipt-self-link').href = customerReceiptLink(order);
  document.getElementById('receipt-copy').onclick = function () {
    var done = function () { toast('Receipt copied. You can paste it anywhere.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(receiptMessage(order)).then(done, function () {
        toast('Copy did not work in this browser — the receipt is shown above.');
      });
    } else { toast('Copy did not work in this browser — the receipt is shown above.'); }
  };
  document.getElementById('receipt-new').onclick = function (e) {
    e.preventDefault();
    document.getElementById('order-form').reset();
    document.getElementById('order-form-wrap').hidden = false;
    document.getElementById('order-receipt').hidden = true;
  };
}

function renderStaff() {
  var orders = loadOrders();
  var list = document.getElementById('orders-list');
  document.getElementById('orders-empty').hidden = orders.length > 0;
  var due = orders.filter(function (o) { return isDueForReminder(o); });
  var banner = document.getElementById('due-banner');
  banner.hidden = due.length === 0;
  if (due.length) {
    banner.textContent = due.length + (due.length === 1 ? ' reminder is' : ' reminders are') +
      ' due today — 2 days before the deadline. Reminder goes ONLY to +971 55 485 0711.';
  }
  list.innerHTML = '';
  orders.forEach(function (order) {
    var reminderDate = reminderDateFor(order.deadline);
    var card = document.createElement('article');
    card.className = 'order-card';
    card.innerHTML =
      '<h3>' + esc(order.id) + ' — ' + esc(serviceLabel(order.service)) + '</h3>' +
      '<p><strong>' + esc(order.item) + '</strong><br>' +
      esc(order.name) + ' · ' + esc(order.phone) + ' · ' + esc(order.email) + '<br>' +
      'Area: ' + esc(order.area) +
      (order.preferredVisitDate ? ' · Free visit: ' + esc(order.preferredVisitDate) : '') + '<br>' +
      'Placed: ' + esc(new Date(order.createdAt).toLocaleDateString('en-GB')) + '</p>' +
      '<p>Status: <select class="status-select">' +
      STATUSES.map(function (s) {
        return '<option value="' + s.id + '"' + (s.id === order.status ? ' selected' : '') + '>' + esc(s.label) + '</option>';
      }).join('') + '</select></p>' +
      '<p>Sale date (on the receipt): ' +
      (order.saleDate ? '<strong>' + esc(order.saleDate) + '</strong>' : '<em>not set yet</em>') + '<br>' +
      'Deadline: ' +
      (order.deadline ? '<strong>' + esc(order.deadline) + '</strong>' : '<em>not set yet</em>') +
      (deadlineNote(order) ? ' · ' + esc(deadlineNote(order)) : '') +
      (reminderDate ? ' · Reminder due: <strong>' + esc(reminderDate) + '</strong> (deadline − 2 days, sale + 5 days when auto-calculated)' : '') +
      (isDueForReminder(order) ? ' · <span class="due-badge">Reminder due today</span>' : '') +
      (order.reminderSentAt ? ' · Reminder sent: ' + esc(new Date(order.reminderSentAt).toLocaleString('en-GB')) : '') + '</p>' +
      '<div class="staff-steps">' +
      '<label>1. Receipt photo (staff upload, max 2 MB): <input type="file" accept="image/*" class="photo-input"></label>' +
      (order.receiptPhoto ? '<p><img class="receipt-photo" src="' + esc(order.receiptPhoto) + '" alt="Receipt photo for ' + esc(order.id) + '"></p>' : '') +
      '<label>2. Sale date, as shown on the receipt: <input type="date" class="sale-date-input" value="' + esc(order.saleDate || '') + '"></label> ' +
      '<button type="button" class="btn-outline set-sale-date">Set sale date — deadline = sale + 7 days</button>' +
      '<label>3. Written delivery date on the receipt (optional — only if the receipt shows one): <input type="date" class="written-date-input" value="' + esc(order.writtenDeadline || '') + '"></label> ' +
      '<button type="button" class="btn-outline set-written-date">Use written date instead</button>' +
      '<label>Deadline (auto-filled from the sale date, or the written date above — you can still change it): <input type="date" class="deadline-input" value="' + esc(order.deadline || '') + '"></label> ' +
      '<button type="button" class="btn-outline set-deadline">Set deadline by hand</button>' +
      '<div class="actions">' +
      '<a class="btn-primary send-receipt" href="' + esc(customerReceiptPhotoLink(order)) + '" target="_blank" rel="noopener">3. Send receipt on WhatsApp</a> ' +
      '<button type="button" class="btn-outline mark-sent">Receipt sent</button> ' +
      (order.receiptPhoto ? '<button type="button" class="btn-outline download-photo">Download receipt photo</button> ' : '') +
      (order.deadline ? '<a class="btn-outline reminder-link" href="' + esc(reminderLink(order)) + '" target="_blank" rel="noopener">Send 2-day reminder — only to +971 55 485 0711</a> ' +
        '<button type="button" class="btn-outline mark-reminder">Reminder sent</button>' : '') +
      '</div>' +
      '<p class="note">Receipt photo cannot be attached by the link itself: tap the receipt link, then Attach in WhatsApp and pick the same photo, then Send.' +
      (order.receiptSentAt ? ' Receipt sent: ' + esc(new Date(order.receiptSentAt).toLocaleString('en-GB')) + '.' : '') + '</p>' +
      '</div>';
    card.querySelector('.status-select').addEventListener('change', function (e) {
      updateOrder(order.id, { status: e.target.value });
      toast('Status for ' + order.id + ' updated.');
    });
    card.querySelector('.photo-input').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) { return; }
      if (!file.type.startsWith('image/')) { toast('Please choose a photo of the receipt.'); return; }
      if (file.size > MAX_PHOTO_BYTES) {
        toast('That photo is over 2 MB — please take a smaller photo or a screenshot of it.');
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        if (dataUrl) {
          updateOrder(order.id, { receiptPhoto: dataUrl, receiptPhotoName: file.name });
          toast('Receipt photo saved for ' + order.id + '.');
          renderStaff();
        }
      };
      reader.onerror = function () { toast('Could not read that photo. Please try again.'); };
      reader.readAsDataURL(file);
      e.target.value = '';
    });
    card.querySelector('.set-sale-date').addEventListener('click', function () {
      var value = card.querySelector('.sale-date-input').value;
      if (!value) { toast('Type the sale date as shown on the receipt first.'); return; }
      var deadline = deadlineForSaleDate(value);
      var patch = { saleDate: value, deadline: deadline, deadlineSource: '7-day', writtenDeadline: undefined, reminderSentAt: undefined };
      updateOrder(order.id, patch);
      toast('Sale date ' + value + ' set. Deadline auto-filled to ' + deadline + ' (sale + 7 days). Reminder is due ' + reminderDateFor(deadline) + ' (sale + 5 days).');
      renderStaff();
    });
    card.querySelector('.set-written-date').addEventListener('click', function () {
      var value = card.querySelector('.written-date-input').value;
      if (!value) { toast('Type the written delivery date from the receipt first.'); return; }
      var patch = { writtenDeadline: value, deadline: value, deadlineSource: 'written', reminderSentAt: undefined };
      updateOrder(order.id, patch);
      var note = order.saleDate ? ' The 7-day deadline would have been ' + deadlineForSaleDate(order.saleDate) + '.' : '';
      toast('Written delivery date ' + value + ' used as the deadline.' + note + ' Reminder is due ' + reminderDateFor(value) + '.');
      renderStaff();
    });
    card.querySelector('.set-deadline').addEventListener('click', function () {
      var value = card.querySelector('.deadline-input').value;
      if (!value) { toast('Type the deadline date first.'); return; }
      updateOrder(order.id, { deadline: value, deadlineSource: 'manual', reminderSentAt: undefined });
      toast('Deadline for ' + order.id + ' set by hand to ' + value + '. Reminder is due ' + reminderDateFor(value) + '.');
      renderStaff();
    });
    card.querySelector('.mark-sent').addEventListener('click', function () {
      updateOrder(order.id, { receiptSentAt: new Date().toISOString() });
      toast('Receipt for ' + order.id + ' marked as sent.');
      renderStaff();
    });
    var dl = card.querySelector('.download-photo');
    if (dl) {
      dl.addEventListener('click', function () {
        var a = document.createElement('a');
        a.href = order.receiptPhoto;
        a.download = order.receiptPhotoName || (order.id + '-receipt.jpg');
        a.click();
      });
    }
    var mr = card.querySelector('.mark-reminder');
    if (mr) {
      mr.addEventListener('click', function () {
        updateOrder(order.id, { reminderSentAt: new Date().toISOString() });
        toast('Reminder for ' + order.id + ' marked as sent.');
        renderStaff();
      });
    }
    list.appendChild(card);
  });
}

/* ---------- order form ---------- */

document.getElementById('order-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var service = document.getElementById('order-service').value;
  var item = document.getElementById('order-item').value;
  var name = document.getElementById('order-name').value;
  var phone = document.getElementById('order-phone').value;
  var email = document.getElementById('order-email').value;
  var area = document.getElementById('order-area').value;
  var visit = document.getElementById('order-visit').value;
  var notes = document.getElementById('order-notes').value;
  var valid = service && item.trim() && name.trim() &&
    phone.trim().length >= 7 && phone.trim().length <= 20 &&
    EMAIL_PATTERN.test(email.trim()) && area.trim();
  document.getElementById('order-error').hidden = !!valid;
  if (!valid) { return; }
  var order = placeOrder({
    service: service, item: item, name: name, phone: phone, email: email,
    area: area, preferredVisitDate: visit || undefined, notes: notes || undefined,
  });
  showReceipt(order);
  // Email copy to the team, same FormSubmit route the Humble Home contact
  // form uses. Fire-and-forget: a failed copy must not block the receipt.
  fetch('https://formsubmit.co/ajax/enquiry@humblehomefurniture.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      name: order.name, email: order.email, phone: order.phone,
      inquiry: 'New order ' + order.id + ' — ' + order.service + ': ' + order.item + '. Area: ' + order.area + '.',
      order: order.id, service: order.service, item: order.item, area: order.area,
      _subject: 'New Humble Home order ' + order.id,
      _replyto: order.email, _template: 'table', _captcha: 'false',
    }),
    keepalive: true,
  }).catch(function () { /* WhatsApp is the main route to the team. */ });
});

window.addEventListener('hashchange', showPage);
showPage();
