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
 * - The 2-day reminder is scheduled in a queue on the staff page, and
 *   sends itself automatically once the setup in
 *   SETUP-AUTOMATIC-REMINDERS.md is done (Firestore store + Vercel
 *   Cron + WhatsApp Cloud API template). Until that setup is done the
 *   queue is the fallback: staff tap Send on the due day. (Correction,
 *   Sameer 2026-12-03: uploading a receipt sends NOTHING to
 *   +971 55 485 0711. The ONLY message to that number is the reminder,
 *   due 2 days before the deadline, with ALL the order information in
 *   it. The queue below makes that rule true: no reminder link exists
 *   anywhere until the due date, and the reminder text carries every
 *   order field.)
 * - Orders + receipt photos live in this browser's localStorage only
 *   until the shared store is set up (see SETUP-AUTOMATIC-REMINDERS.md).
 *   Receipt photos are never sent to the shared store (1 MB limit).
 * - The staff page has NO login in this draft — protect it before live.
 *
 * Receipt OCR (added 2026-12-03, Sameer's "only upload the receipt"):
 * staff uploads a receipt photo and Tesseract.js (CDN, in the browser)
 * reads it — sale date, invoice number, customer, item, amounts — and
 * shows the values for staff to check and correct BEFORE anything is
 * sent. Handwritten paper receipts do NOT read perfectly: printed
 * headers/dates/numbers read best, handwriting is often misread, so
 * the review step is mandatory and low-confidence / empty fields are
 * highlighted. If the OCR library cannot load (offline), the staff page
 * falls back to typing the details by hand.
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

/* ---------- receipt OCR (in-browser, Tesseract.js) ----------
 * Staff uploads a receipt photo; Tesseract.js reads it in the browser
 * and parseReceiptText() pulls out the fields. Nothing is applied until
 * staff check and correct the values in the review panel and tap
 * "Use these details" — and the manual fields below the panel ALWAYS
 * stay visible and editable, so staff can type or fix any field by hand
 * whether OCR worked or not. If the OCR library cannot load (offline),
 * the flow falls back to those manual fields entirely.
 *
 * Handwriting limit (stated in the UI and README, do not claim more):
 * these are handwritten paper receipts. Printed headers, dates and
 * numbers read best; handwriting is often misread. Sameer will tell
 * the team to write clearly on the receipts so the auto-read works
 * better — even then, every value must be checked before sending.
 */
var TESSERACT_SCRIPT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
var TESSERACT_WORKER_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/worker.min.js';
var TESSERACT_CORE_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5/tesseract-core.wasm.js';
var TESSERACT_LANG_URL = 'https://tessdata.projectnaptha.com/4.0.0';

function parseReceiptDate(day, month, year) {
  var d = parseInt(day, 10), m = parseInt(month, 10), y = parseInt(year, 10);
  if (y < 100) { y += 2000; }
  if (d < 1 || d > 31 || m < 1 || m > 12 || y < 2000 || y > 2100) { return undefined; }
  var iso = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  var check = new Date(iso + 'T12:00:00');
  if (Number.isNaN(check.getTime()) || check.getDate() !== d || check.getMonth() + 1 !== m) { return undefined; }
  return iso;
}

/* Dates in DD/MM/YY, DD/MM/YYYY or D/M/YYYY (also with - or .).
 * A date is the written delivery date only when "deliver" appears just
 * before it; the first other date is the sale date. */
function findReceiptDates(text) {
  var re = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/g, m;
  var saleDate, deliveryDate;
  while ((m = re.exec(text)) !== null) {
    var iso = parseReceiptDate(m[1], m[2], m[3]);
    if (!iso) { continue; }
    var before = text.slice(Math.max(0, m.index - 30), m.index).toLowerCase();
    if (before.indexOf('deliver') !== -1) {
      if (!deliveryDate) { deliveryDate = iso; }
    } else if (!saleDate) {
      saleDate = iso;
    }
  }
  return { saleDate: saleDate, deliveryDate: deliveryDate };
}

function normalizePhoneDigits(raw) {
  if (!raw) { return ''; }
  var digits = String(raw).replace(/\D/g, '');
  if (digits.indexOf('00971') === 0) { digits = digits.slice(2); }
  else if (digits.charAt(0) === '0' && digits.length === 10) { digits = '971' + digits.slice(1); }
  else if (digits.charAt(0) === '5' && digits.length === 9) { digits = '971' + digits; }
  return digits;
}

function phoneDisplay(digits) {
  if (!digits) { return ''; }
  if (digits.indexOf('971') === 0 && digits.length === 12) {
    return '+971 ' + digits.slice(3, 5) + ' ' + digits.slice(5, 8) + ' ' + digits.slice(8);
  }
  return '+' + digits;
}

/* First number after a label, skipping a "70%"-style percent. */
function moneyAfter(text, labelRe) {
  var m = labelRe.exec(text);
  if (!m) { return undefined; }
  var tail = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
  tail = tail.replace(/^\s*\d+\s*%/, '');
  var num = /([\d,]+(?:\.\d{1,2})?)/.exec(tail);
  return num ? parseFloat(num[1].replace(/,/g, '')) : undefined;
}

function ocrField(value, confidence) {
  if (value === undefined || value === null || value === '') { return null; }
  return { value: value, confidence: confidence || 'low' };
}

function parseReceiptText(text) {
  text = String(text || '');
  var dates = findReceiptDates(text);

  var invoiceNo, invoiceConf = 'low';
  var om = /(?:Order\s*(?:No|Number|NO))\s*[:.#]?\s*(\d{3,6})\b/i.exec(text);
  if (om) { invoiceNo = om[1]; invoiceConf = 'high'; }
  else {
    var reNo = /NO\.?\s*[:#]?\s*(\d{3,6})\b/gi, nm;
    while ((nm = reNo.exec(text)) !== null) {
      if (/TRN/i.test(text.slice(Math.max(0, nm.index - 12), nm.index))) { continue; }
      invoiceNo = nm[1]; invoiceConf = 'high'; break;
    }
  }

  var customerName, nameConf;
  var nameM = /(?:Cust\.?\s*Name|Customer\s*Name)\s*[:.]?\s*([A-Za-z][A-Za-z .'\-]{0,40})/i.exec(text);
  if (nameM) {
    var rawName = nameM[1].replace(/[.\s]+$/, '').trim();
    /* The LPO writes a phone number in the Customer Name box — that is
     * a phone, not a name. */
    if (!/^\d[\d\s\-]*$/.test(rawName) && rawName.length >= 2) {
      customerName = rawName; nameConf = 'high';
    }
  }

  var customerPhone = '', phoneConf = 'low';
  var phoneM = /(?:Cust\.?\s*Mob(?:ile)?|Customer\s*Name|Mob\.?)\s*[:.]?\s*([0-9][0-9\s\-.]{6,16})/i.exec(text);
  if (phoneM) {
    customerPhone = normalizePhoneDigits(phoneM[1]);
    phoneConf = 'high';
  } else {
    var custAt = text.search(/Cust/i);
    var scan = /0?5\d[\d\s\-]{7,13}/g, pm;
    while ((pm = scan.exec(text)) !== null) {
      if (custAt !== -1 && pm.index < custAt) { continue; }
      var d = normalizePhoneDigits(pm[0]);
      if (d.length === 12) { customerPhone = d; phoneConf = 'low'; break; }
    }
  }

  var item = '', itemConf = 'low';
  var itemPatterns = [
    { re: /pillow\s*cover/i, label: 'Pillow Cover' },
    { re: /sofa\s*bed/i, label: 'Sofa Bed' },
    { re: /sofa/i, label: 'Sofa' },
    { re: /curtain/i, label: 'Curtains' },
    { re: /marble/i, label: 'Marble' },
    { re: /\bbed\b/i, label: 'Bed' },
  ];
  for (var i = 0; i < itemPatterns.length; i++) {
    var im = itemPatterns[i].re.exec(text);
    if (im) {
      item = itemPatterns[i].label;
      var after = text.slice(im.index + im[0].length, im.index + im[0].length + 45);
      var dim = /(\d{2,3}\s*x\s*\d{2,3})/.exec(after) || /\b(\d{3})\b/.exec(after);
      if (dim) { item += ' ' + dim[1].replace(/\s/g, ''); }
      itemConf = 'high';
      break;
    }
  }

  var colourM = /Colou?r\s*[:.]?\s*([A-Za-z0-9\-]{3,20})/i.exec(text);
  var fabricM = /Fabric\s*[:.]?\s*([A-Za-z\-]{3,20})/i.exec(text);

  var total = moneyAfter(text, /Total\s*AED/i);
  if (total === undefined) { total = moneyAfter(text, /SUB\s*TOTAL/i); }
  if (total === undefined) { total = moneyAfter(text, /TOTAL/i); }
  var advance = moneyAfter(text, /Advance/i);
  var balance = moneyAfter(text, /Balance/i);

  var service = 'furniture';
  if (/curtain/i.test(item)) { service = 'curtains'; }
  else if (/marble/i.test(item)) { service = 'marble'; }

  var deadline, deadlineSource;
  if (dates.deliveryDate) { deadline = dates.deliveryDate; deadlineSource = 'written'; }
  else if (dates.saleDate) { deadline = deadlineForSaleDate(dates.saleDate); deadlineSource = '7-day'; }

  return {
    invoiceNo: ocrField(invoiceNo, invoiceConf),
    saleDate: ocrField(dates.saleDate, dates.saleDate ? 'high' : 'low'),
    deliveryDate: ocrField(dates.deliveryDate, dates.deliveryDate ? 'high' : 'low'),
    customerName: ocrField(customerName, nameConf),
    customerPhone: customerPhone
      ? { value: phoneDisplay(customerPhone), digits: customerPhone, confidence: phoneConf }
      : null,
    item: ocrField(item, itemConf),
    total: ocrField(total, total !== undefined ? 'high' : 'low'),
    advance: ocrField(advance, advance !== undefined ? 'high' : 'low'),
    balance: ocrField(balance, balance !== undefined ? 'high' : 'low'),
    colour: ocrField(colourM ? colourM[1] : undefined, 'low'),
    fabric: ocrField(fabricM ? fabricM[1] : undefined, 'low'),
    service: service,
    deadline: deadline,
    deadlineSource: deadlineSource,
    reminderDate: deadline ? reminderDateFor(deadline) : undefined,
    rawText: text,
  };
}

function parsedValue(f) { return f ? f.value : ''; }

var tesseractPromise = null;
function loadTesseract() {
  if (typeof window !== 'undefined' && window.Tesseract) { return Promise.resolve(window.Tesseract); }
  if (tesseractPromise) { return tesseractPromise; }
  tesseractPromise = new Promise(function (resolve, reject) {
    var script = document.createElement('script');
    script.src = TESSERACT_SCRIPT_URL;
    script.async = true;
    var done = false;
    var timer = setTimeout(function () {
      if (!done) { done = true; reject(new Error('The OCR library took too long to load. Check your internet connection and type the details by hand.')); }
    }, 20000);
    script.onload = function () {
      if (!done) { done = true; clearTimeout(timer); resolve(window.Tesseract); }
    };
    script.onerror = function () {
      if (!done) { done = true; clearTimeout(timer); reject(new Error('Could not load the OCR library — you may be offline. Type the details by hand below.')); }
    };
    document.head.appendChild(script);
  });
  tesseractPromise.catch(function () { tesseractPromise = null; });
  return tesseractPromise;
}

/* Reads a receipt photo in the browser. Never throws a raw library
 * error at the caller — failures return as a rejected promise with a
 * plain message, and the staff page falls back to manual entry. */
function runReceiptOcr(file, onProgress) {
  return loadTesseract().then(function (Tesseract) {
    if (!Tesseract || !Tesseract.recognize) {
      throw new Error('The OCR library loaded but cannot read photos in this browser. Type the details by hand below.');
    }
    return Tesseract.recognize(file, 'eng', {
      workerPath: TESSERACT_WORKER_URL,
      corePath: TESSERACT_CORE_URL,
      langPath: TESSERACT_LANG_URL,
      logger: function (m) {
        if (onProgress && m && m.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress(Math.round(m.progress * 100));
        }
      },
    });
  }).then(function (result) {
    var text = result && result.data ? String(result.data.text || '') : '';
    var confidence = result && result.data && typeof result.data.confidence === 'number'
      ? Math.round(result.data.confidence) : null;
    if (!text.trim()) {
      throw new Error('No text could be read from this photo. Try a clearer, brighter photo — or type the details by hand below.');
    }
    return { text: text, confidence: confidence, parsed: parseReceiptText(text) };
  });
}

function isDueForReminder(order, today) {
  today = today || toDateInput(new Date());
  var reminderDate = reminderDateFor(order.deadline);
  return !!reminderDate && reminderDate <= today && !order.reminderSentAt;
}

/* Reminder queue status. 'scheduled' = due date is still ahead — the
 * reminder text exists, but NO link to +971 55 485 0711 is shown for
 * it anywhere (no message can be sent before the due date). 'due' =
 * due date reached and not yet sent — the full text + link are shown.
 * 'sent' = staff marked it sent. 'none' = no deadline yet. */
function reminderStatusFor(order, today) {
  today = today || toDateInput(new Date());
  if (!order.deadline) { return 'none'; }
  if (order.reminderSentAt) { return 'sent'; }
  var due = reminderDateFor(order.deadline);
  if (!due) { return 'none'; }
  return due <= today ? 'due' : 'scheduled';
}

function reminderDueDate(order) { return reminderDateFor(order.deadline); }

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
  ];
  if (order.receiptDetails) {
    var rd = order.receiptDetails;
    if (rd.invoiceNo) { lines.push('Receipt no: ' + rd.invoiceNo); }
    if (rd.total !== undefined && rd.total !== null) { lines.push('Total on your receipt: AED ' + rd.total); }
    if (rd.advance !== undefined && rd.advance !== null) { lines.push('Advance paid: AED ' + rd.advance); }
    if (rd.balance !== undefined && rd.balance !== null) { lines.push('Balance: AED ' + rd.balance); }
  }
  lines.push(deadlineLine);
  lines.push('We will call you to arrange the free visit. Thank you!');
  return lines.join('\n');
}

/* The reminder — the ONLY message ever sent to +971 55 485 0711,
 * due 2 days before the delivery deadline. It carries ALL the order
 * information: order number, sale date, deadline, customer name/phone,
 * item (with size), colour/fabric, total, advance, balance and the
 * receipt/invoice number. */
function reminderMessage(order) {
  var rd = order.receiptDetails || {};
  var lines = [
    'Humble Home — delivery reminder (2 days before the deadline)',
    'Order: ' + order.id,
  ];
  if (rd.invoiceNo) { lines.push('Receipt no: ' + rd.invoiceNo); }
  if (order.saleDate) { lines.push('Sale date: ' + order.saleDate); }
  lines.push('Delivery deadline: ' + (order.deadline || 'to be confirmed'));
  lines.push('Customer: ' + order.name + (order.phone ? ' — ' + order.phone : ''));
  lines.push('Item: ' + order.item);
  if (rd.colour) { lines.push('Colour: ' + rd.colour); }
  if (rd.fabric) { lines.push('Fabric: ' + rd.fabric); }
  lines.push('Service: ' + serviceLabel(order.service));
  if (order.area) { lines.push('Area: ' + order.area); }
  if (rd.total !== undefined && rd.total !== null) { lines.push('Total: AED ' + rd.total); }
  if (rd.advance !== undefined && rd.advance !== null) { lines.push('Advance paid: AED ' + rd.advance); }
  if (rd.balance !== undefined && rd.balance !== null) { lines.push('Balance: AED ' + rd.balance); }
  lines.push('Please check the order is ready for delivery and installation.');
  return lines.join('\n');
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
  syncAllOrdersToCloud(orders);
}

/* ---------- shared store (cloud) ----------
 * Orders used to live in this browser's localStorage ONLY — a server
 * can never see them, so automatic sending was impossible. When the
 * shared store is set up (Firestore via /api/orders, see
 * SETUP-AUTOMATIC-REMINDERS.md), every save is also sent to the
 * server, and on load the browser merges the server's orders in, so
 * an order placed on a customer's phone appears on the team's
 * computer. Until it is set up (/api/config says cloudConfigured:
 * false), everything below is a no-op and localStorage is the only
 * store — the app keeps working exactly as before.
 * The receipt PHOTO is never sent to the server: Firestore documents
 * cap at 1 MB and photos can be 2 MB, so the photo stays in this
 * browser only. */
var cloudStatus = { checked: false, enabled: false, auto: false, templateName: 'humble_home_delivery_reminder' };

function cloudOrderForSync(order) {
  var copy = Object.assign({}, order);
  delete copy.receiptPhoto; // photo stays local only (see above)
  return copy;
}

function syncAllOrdersToCloud(orders) {
  if (!cloudStatus.enabled) { return; }
  try {
    fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orders: (orders || []).map(cloudOrderForSync) }),
      keepalive: true,
    }).catch(function () { /* localStorage is the fallback — a failed sync must not block the page */ });
  } catch (e) { /* same — never block on sync */ }
}

function fetchCloudStatus() {
  return fetch('/api/config', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (cfg) {
    cloudStatus = {
      checked: true,
      enabled: !!cfg.cloudConfigured,
      auto: !!cfg.autoReminders,
      templateName: cfg.templateName || 'humble_home_delivery_reminder',
    };
    return cloudStatus;
  }).catch(function () { cloudStatus.checked = true; return cloudStatus; });
}

function loadOrdersFromCloud() {
  if (!cloudStatus.enabled) { return Promise.resolve(loadOrders()); }
  return fetch('/api/orders', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (data) {
    var cloud = Array.isArray(data.orders) ? data.orders.filter(isOrderRequest) : [];
    if (!cloud.length) { return loadOrders(); }
    var local = loadOrders();
    var byId = {};
    local.forEach(function (o) { byId[o.id] = o; });
    cloud.forEach(function (o) {
      var existing = byId[o.id];
      if (!existing || (o.updatedAt || '') >= (existing.updatedAt || '')) { byId[o.id] = o; }
    });
    var merged = Object.keys(byId).map(function (k) { return byId[k]; })
      .sort(function (a, b) { return b.number - a.number; }).slice(0, MAX_REQUESTS);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch (e) { /* storage full */ }
    return merged;
  }).catch(function () { return loadOrders(); });
}

function placeOrder(details) {
  var orders = loadOrders();
  var number = Math.max(FIRST_ORDER_NUMBER - 1, ...orders.map(function (o) { return o.number; })) + 1;
  var phone = details.phone.trim();
  var order = {
    id: 'HH-' + number,
    number: number,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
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
    return o.id === id ? Object.assign({}, o, patch, { updatedAt: new Date().toISOString() }) : o;
  });
  saveOrders(orders);
  return orders.find(function (o) { return o.id === id; });
}

/* ---------- OCR review state ----------
 * ocrStates[orderId] — per-order OCR result, kept in memory only (not
 * localStorage): {status:'reading'|'done'|'failed', progress, text,
 * parsed, confidence, error}. newReceiptOcr — the same, for a walk-in
 * receipt with no online order yet, plus the photo data URL.
 * The review panel NEVER sends anything by itself. Staff check the
 * values, correct any field, then tap "Use these details". The manual
 * fields on the card stay visible below the panel either way. */
var ocrStates = {};
var newReceiptOcr = null;

function ocrBadge(f) {
  if (!f) { return '<span class="ocr-badge missing">not found — type it</span>'; }
  if (f.confidence === 'high') { return '<span class="ocr-badge high">from receipt</span>'; }
  return '<span class="ocr-badge low">check this</span>';
}

function ocrReviewField(label, cls, type, f, extra) {
  var value = f ? f.value : '';
  var missing = !f ? ' ocr-missing' : '';
  return '<div class="ocr-field"><label>' + esc(label) + ' ' + ocrBadge(f) +
    '<input type="' + type + '" class="' + cls + missing + '" value="' + esc(value) + '"' +
    (extra || '') + '></label></div>';
}

/* Shared review panel for a parsed receipt. `forNew` adds the
 * service/email/area fields a walk-in order needs. */
function ocrReviewHTML(parsed, forNew, confidenceNote) {
  var html = '<div class="ocr-review">' +
    (confidenceNote ? '<p class="note">' + esc(confidenceNote) + '</p>' : '') +
    '<h4>Check what was read — before anything is sent</h4>' +
    '<p class="note">Handwriting is not read perfectly. Check every value below and fix any that are wrong. ' +
    'Fields marked "check this" or "not found" need your eyes most. ' +
    'The manual fields below this panel stay there too — you can always type or fix any field by hand.</p>' +
    '<div class="ocr-grid">' +
    ocrReviewField('Sale date', 'ocr-sale-date', 'date', parsed.saleDate) +
    ocrReviewField('Written delivery date (if the receipt shows one)', 'ocr-delivery-date', 'date', parsed.deliveryDate) +
    ocrReviewField('Invoice / order no.', 'ocr-invoice-no', 'text', parsed.invoiceNo) +
    ocrReviewField('Customer name', 'ocr-name', 'text', parsed.customerName) +
    ocrReviewField('Customer mobile', 'ocr-phone', 'tel', parsed.customerPhone) +
    ocrReviewField('Item', 'ocr-item', 'text', parsed.item) +
    ocrReviewField('Total (AED)', 'ocr-total', 'number', parsed.total) +
    ocrReviewField('Advance (AED)', 'ocr-advance', 'number', parsed.advance) +
    ocrReviewField('Balance (AED)', 'ocr-balance', 'number', parsed.balance);
  if (forNew) {
    html += '<div class="ocr-field"><label>Service <select class="ocr-service">' +
      '<option value="furniture"' + (parsed.service === 'furniture' ? ' selected' : '') + '>Furniture</option>' +
      '<option value="curtains"' + (parsed.service === 'curtains' ? ' selected' : '') + '>Curtains</option>' +
      '<option value="marble"' + (parsed.service === 'marble' ? ' selected' : '') + '>Marble</option>' +
      '</select></label></div>' +
      '<div class="ocr-field"><label>Email (optional — often not on the receipt) <input type="email" class="ocr-email" value=""></label></div>' +
      '<div class="ocr-field"><label>Area in Dubai (optional — often not on the receipt) <input type="text" class="ocr-area" value=""></label></div>';
  }
  html += '</div>' +
    (parsed.deadline
      ? '<p class="note">Deadline from this: <strong>' + esc(parsed.deadline) + '</strong>' +
        (parsed.deadlineSource === 'written' ? ' (written delivery date on the receipt)' : ' (sale date + 7 days)') +
        ' · Reminder due <strong>' + esc(parsed.reminderDate || '') + '</strong> (2 days before, only to +971 55 485 0711). ' +
        'Nothing is sent to that number now — the reminder is only due on that day.</p>'
      : '<p class="note">No sale date was read — add it by hand and the deadline fills in as sale + 7 days.</p>') +
    '<div class="actions">' +
    '<button type="button" class="btn-primary ocr-use">' + (forNew ? 'Check done — create this order' : 'Check done — use these details') + '</button> ' +
    '<button type="button" class="btn-outline ocr-skip">Skip — I will type it myself</button>' +
    '</div>' +
    '<details class="ocr-raw"><summary>What the reader actually saw (raw text)</summary><pre>' +
    esc(parsed.rawText || '') + '</pre></details>' +
    '</div>';
  return html;
}

function readOcrReview(panel) {
  function val(cls) {
    var el = panel.querySelector('.' + cls);
    return el ? el.value.trim() : '';
  }
  function num(cls) {
    var v = val(cls);
    if (!v) { return undefined; }
    var n = parseFloat(v);
    return Number.isNaN(n) ? undefined : n;
  }
  return {
    saleDate: val('ocr-sale-date') || undefined,
    deliveryDate: val('ocr-delivery-date') || undefined,
    invoiceNo: val('ocr-invoice-no') || undefined,
    name: val('ocr-name') || undefined,
    phone: val('ocr-phone') || undefined,
    item: val('ocr-item') || undefined,
    total: num('ocr-total'),
    advance: num('ocr-advance'),
    balance: num('ocr-balance'),
    service: val('ocr-service') || undefined,
    email: val('ocr-email') || undefined,
    area: val('ocr-area') || undefined,
  };
}

function receiptDetailsFrom(values, parsed) {
  return {
    invoiceNo: values.invoiceNo,
    total: values.total,
    advance: values.advance,
    balance: values.balance,
    colour: parsedValue(parsed.colour),
    fabric: parsedValue(parsed.fabric),
    ocrConfidence: parsed && parsed.ocrConfidence !== undefined ? parsed.ocrConfidence : null,
    reviewedAt: new Date().toISOString(),
  };
}

/* Applies reviewed OCR values to an existing order. Only fields the
 * staff left filled in are changed; empty fields leave the order as is. */
function applyOcrToOrder(orderId, values, parsed) {
  var order = loadOrders().find(function (o) { return o.id === orderId; });
  if (!order) { return null; }
  var patch = {};
  if (values.saleDate) { patch.saleDate = values.saleDate; }
  if (values.deliveryDate) {
    patch.writtenDeadline = values.deliveryDate;
    patch.deadline = values.deliveryDate;
    patch.deadlineSource = 'written';
  } else if (values.saleDate) {
    patch.deadline = deadlineForSaleDate(values.saleDate);
    patch.deadlineSource = '7-day';
    patch.writtenDeadline = undefined;
  }
  if (values.name) { patch.name = values.name; }
  if (values.phone) {
    var digits = normalizePhoneDigits(values.phone);
    if (digits) { patch.phone = phoneDisplay(digits); patch.phoneDigits = digits; }
  }
  if (values.item) { patch.item = values.item; }
  patch.receiptDetails = receiptDetailsFrom(values, parsed);
  patch.ocrReviewed = true;
  if (patch.deadline && patch.deadline !== order.deadline) { patch.reminderSentAt = undefined; }
  return updateOrder(orderId, patch);
}

/* Walk-in / paper-only order, created from a reviewed receipt photo.
 * Email and area are often not on the receipt, so they may stay empty —
 * the order is still valid; the customer WhatsApp link is only shown
 * when a phone number was read or typed. */
function createReceiptOrder(values, parsed, photoDataUrl, photoName) {
  var orders = loadOrders();
  var number = Math.max(FIRST_ORDER_NUMBER - 1, ...orders.map(function (o) { return o.number; })) + 1;
  var digits = normalizePhoneDigits(values.phone || '');
  var deadline = values.deliveryDate || (values.saleDate ? deadlineForSaleDate(values.saleDate) : undefined);
  var order = {
    id: 'HH-' + number,
    number: number,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'new',
    service: values.service || parsed.service || 'furniture',
    item: (values.item || '').trim() || 'Order from receipt',
    name: (values.name || '').trim(),
    phone: digits ? phoneDisplay(digits) : '',
    phoneDigits: digits,
    email: (values.email || '').trim(),
    area: (values.area || '').trim(),
    saleDate: values.saleDate || undefined,
    writtenDeadline: values.deliveryDate || undefined,
    deadline: deadline,
    deadlineSource: values.deliveryDate ? 'written' : (values.saleDate ? '7-day' : undefined),
    receiptPhoto: photoDataUrl || undefined,
    receiptPhotoName: photoName || undefined,
    receiptDetails: receiptDetailsFrom(values, parsed),
    ocrReviewed: true,
  };
  saveOrders([order].concat(orders).slice(0, MAX_REQUESTS));
  return order;
}

function startOrderOcr(orderId, file) {
  ocrStates[orderId] = { status: 'reading', progress: 0 };
  renderStaff();
  runReceiptOcr(file, function (pct) {
    var el = document.getElementById('ocr-progress-' + orderId);
    if (el) { el.textContent = pct + '%'; }
    if (ocrStates[orderId]) { ocrStates[orderId].progress = pct; }
  }).then(function (res) {
    res.parsed.rawText = res.text;
    res.parsed.ocrConfidence = res.confidence;
    ocrStates[orderId] = { status: 'done', text: res.text, parsed: res.parsed, confidence: res.confidence };
    renderStaff();
    toast('Receipt read. Check the details below and fix anything wrong before using them.');
  }).catch(function (err) {
    ocrStates[orderId] = { status: 'failed', error: err && err.message ? err.message : 'Could not read the receipt.' };
    renderStaff();
    toast('Could not read the receipt automatically. Type the details by hand below — the manual fields are still there.');
  });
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
  if (staff) { bindNewReceiptUpload(); renderNewReceiptPanel(); renderStaff(); }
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

/* The OCR panel for one order card. The manual fields on the card
 * are NOT inside this panel — they stay visible below it either way. */
function ocrPanelForOrder(order) {
  var state = ocrStates[order.id];
  if (!state) { return ''; }
  if (state.status === 'reading') {
    return '<div class="ocr-review"><p class="ocr-status">Reading the receipt… <span id="ocr-progress-' + esc(order.id) + '">' +
      (state.progress || 0) + '%</span> — this can take 20–60 seconds. ' +
      'The manual fields below stay there — you can type while it reads.</p></div>';
  }
  if (state.status === 'failed') {
    return '<div class="ocr-review"><h4>Could not read the receipt automatically</h4>' +
      '<p class="note">' + esc(state.error || 'The receipt could not be read.') +
      ' The manual fields below are still there — type the sale date and details by hand.</p></div>';
  }
  var conf = state.confidence !== null && state.confidence !== undefined
    ? 'Receipt read — reader confidence ' + state.confidence + '%.' : 'Receipt read.';
  return ocrReviewHTML(state.parsed, false, conf);
}

/* ---------- reminder queue ----------
 * One place for every saved order's reminder. Each order gets a
 * reminder due on deadline − 2 days (sale + 5 days when auto-calculated).
 * - Before the due date: "Scheduled" — due date shown, full text kept
 *   behind a details toggle, and NO wa.me link to +971 55 485 0711 is
 *   rendered anywhere for that order. Uploading a receipt, reviewing
 *   OCR or saving an order creates NO message to that number.
 * - On/after the due date: "DUE" — the full reminder text (all order
 *   information) is shown in full, with the one wa.me link to
 *   +971 55 485 0711 and a "Reminder sent" button.
 * - After staff mark it sent: "Sent" — no link is shown again.
 * The customer receipt flow is separate and untouched: staff still send
 * the receipt to the customer on WhatsApp by tapping, as before. */
function renderReminderQueue(orders, today) {
  var box = document.getElementById('reminders-queue');
  if (!box) { return; }
  today = today || toDateInput(new Date());
  var withDeadline = orders.filter(function (o) { return !!o.deadline; });
  if (!withDeadline.length) {
    box.innerHTML = '<div class="queue"><h3>Reminder queue</h3>' +
      '<p class="note">No reminders yet — a reminder is scheduled for each order once its deadline is set (deadline − 2 days, only to +971 55 485 0711). Uploading a receipt sends nothing to that number.</p></div>';
    return;
  }
  var autoNote = !cloudStatus.checked ? '' :
    cloudStatus.auto
      ? '<strong>Automatic sending is ON</strong> — due reminders are sent by themselves at 09:00 PKT to +971 55 485 0711, no tap needed. The link below is only a fallback if the automatic send failed. '
      : 'Automatic sending is <strong>not set up yet</strong> — a link opens WhatsApp with the text ready and staff still tap Send. See SETUP-AUTOMATIC-REMINDERS.md for the WhatsApp Business API setup. ';
  var html = '<div class="queue"><h3>Reminder queue — only to +971 55 485 0711</h3>' +
    '<p class="note">' + autoNote +
    'Uploading a receipt sends nothing to this number. The ONLY message to it is the reminder below, on its due day (deadline − 2 days), with all the order information in it.</p>';
  withDeadline.forEach(function (order) {
    var status = reminderStatusFor(order, today);
    var due = reminderDueDate(order);
    var badge = status === 'due'
      ? '<span class="due-badge">Reminder DUE today</span>'
      : status === 'sent'
        ? '<span class="ocr-badge high">Reminder sent</span>'
        : '<span class="ocr-badge low">Scheduled</span>';
    html += '<div class="queue-item">' +
      '<p><strong>' + esc(order.id) + '</strong> — ' + esc(order.item) + ' · ' + esc(order.name) + '<br>' +
      'Deadline: <strong>' + esc(order.deadline) + '</strong> · Reminder due: <strong>' + esc(due || '') + '</strong> ' + badge +
      (status === 'sent' && order.reminderSentAt
        ? ' · Sent: ' + esc(new Date(order.reminderSentAt).toLocaleString('en-GB')) +
          (order.reminderSentVia === 'whatsapp-cloud-api-auto' ? ' (sent automatically by WhatsApp)' : ' (marked sent by staff)') : '') + '</p>';
    if (status === 'due') {
      html += '<pre class="reminder-text">' + esc(reminderMessage(order)) + '</pre>' +
        '<div class="actions">' +
        '<a class="btn-primary queue-reminder-link" href="' + esc(reminderLink(order)) +
        '" target="_blank" rel="noopener">Send reminder now — only to +971 55 485 0711</a> ' +
        '<button type="button" class="btn-outline queue-mark-reminder" data-order-id="' + esc(order.id) + '">Reminder sent</button>' +
        '</div>';
    } else if (status === 'scheduled') {
      html += '<details class="ocr-raw"><summary>Reminder text (ready — nothing is sent before ' + esc(due || '') + ')</summary><pre>' +
        esc(reminderMessage(order)) + '</pre></details>';
    }
    html += '</div>';
  });
  html += '</div>';
  box.innerHTML = html;
  var buttons = box.querySelectorAll ? box.querySelectorAll('.queue-mark-reminder') : [];
  for (var i = 0; i < buttons.length; i++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        updateOrder(btn.getAttribute('data-order-id'), { reminderSentAt: new Date().toISOString(), reminderSentVia: 'manual' });
        toast('Reminder marked as sent.');
        renderStaff();
      });
    })(buttons[i]);
  }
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
  renderReminderQueue(orders);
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
      (reminderStatusFor(order) === 'scheduled' ? ' · <em>Scheduled — nothing will be sent to +971 55 485 0711 before that day.</em>' : '') +
      (order.reminderSentAt ? ' · Reminder sent: ' + esc(new Date(order.reminderSentAt).toLocaleString('en-GB')) : '') + '</p>' +
      (order.receiptDetails
        ? '<p>On the receipt: ' +
          (order.receiptDetails.invoiceNo ? 'No. ' + esc(order.receiptDetails.invoiceNo) + ' · ' : '') +
          (order.receiptDetails.total !== undefined && order.receiptDetails.total !== null ? 'Total AED ' + esc(order.receiptDetails.total) + ' · ' : '') +
          (order.receiptDetails.advance !== undefined && order.receiptDetails.advance !== null ? 'Advance AED ' + esc(order.receiptDetails.advance) + ' · ' : '') +
          (order.receiptDetails.balance !== undefined && order.receiptDetails.balance !== null ? 'Balance AED ' + esc(order.receiptDetails.balance) : '') +
          (order.ocrReviewed ? ' · <em>checked by staff</em>' : '') + '</p>'
        : '') +
      '<div class="staff-steps">' +
      '<label>1. Receipt photo — just upload it, the app reads it for you (staff upload, max 2 MB): <input type="file" accept="image/*" class="photo-input"></label>' +
      (order.receiptPhoto ? '<p><img class="receipt-photo" src="' + esc(order.receiptPhoto) + '" alt="Receipt photo for ' + esc(order.id) + '"></p>' : '') +
      ocrPanelForOrder(order) +
      '<label>2. Sale date, as shown on the receipt — type it by hand, or use the auto-read above: <input type="date" class="sale-date-input" value="' + esc(order.saleDate || '') + '"></label> ' +
      '<button type="button" class="btn-outline set-sale-date">Set sale date — deadline = sale + 7 days</button>' +
      '<label>3. Written delivery date on the receipt (optional — only if the receipt shows one): <input type="date" class="written-date-input" value="' + esc(order.writtenDeadline || '') + '"></label> ' +
      '<button type="button" class="btn-outline set-written-date">Use written date instead</button>' +
      '<label>Deadline (auto-filled from the sale date, or the written date above — you can still change it): <input type="date" class="deadline-input" value="' + esc(order.deadline || '') + '"></label> ' +
      '<button type="button" class="btn-outline set-deadline">Set deadline by hand</button>' +
      '<div class="actions">' +
      (order.phoneDigits
        ? '<a class="btn-primary send-receipt" href="' + esc(customerReceiptPhotoLink(order)) + '" target="_blank" rel="noopener">3. Send receipt on WhatsApp</a> '
        : '<p class="note">No customer phone on this order yet — add one (from the receipt, above) to send the receipt on WhatsApp.</p>') +
      '<button type="button" class="btn-outline mark-sent">Receipt sent</button> ' +
      (order.receiptPhoto ? '<button type="button" class="btn-outline download-photo">Download receipt photo</button> ' : '') +
      (isDueForReminder(order)
        ? '<p class="note"><strong>Reminder is DUE today</strong> — this is the only message to +971 55 485 0711 for this order:</p>' +
          '<pre class="reminder-text">' + esc(reminderMessage(order)) + '</pre>' +
          '<a class="btn-outline reminder-link" href="' + esc(reminderLink(order)) + '" target="_blank" rel="noopener">Send 2-day reminder — only to +971 55 485 0711</a> ' +
          '<button type="button" class="btn-outline mark-reminder">Reminder sent</button>'
        : '') +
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
          toast('Receipt photo saved for ' + order.id + '. Reading it now — check the details below.');
          /* Upload-only flow: reading starts from the photo alone.
           * Manual fields stay on the card below, whatever the read finds. */
          startOrderOcr(order.id, file);
        }
      };
      reader.onerror = function () { toast('Could not read that photo. Please try again.'); };
      reader.readAsDataURL(file);
      e.target.value = '';
    });
    /* OCR review buttons — only present after a read finishes. */
    var ocrUse = card.querySelector('.ocr-use');
    if (ocrUse) {
      ocrUse.addEventListener('click', function () {
        var panel = card.querySelector('.ocr-review');
        var state = ocrStates[order.id];
        if (!panel || !state || !state.parsed) { return; }
        var values = readOcrReview(panel);
        if (!values.saleDate && !values.deliveryDate && !values.invoiceNo && !values.name && !values.item) {
          toast('Nothing was read that can be used — type the details by hand below instead.');
          return;
        }
        applyOcrToOrder(order.id, values, state.parsed);
        delete ocrStates[order.id];
        toast('Details from the receipt saved for ' + order.id +
          (values.saleDate ? '. Deadline is ' + deadlineForSaleDate(values.saleDate) + ' (sale + 7 days).' : '.') +
          ' Check the manual fields below — you can still change any of them.');
        renderStaff();
      });
    }
    var ocrSkip = card.querySelector('.ocr-skip');
    if (ocrSkip) {
      ocrSkip.addEventListener('click', function () {
        delete ocrStates[order.id];
        toast('Skipped the auto-read. Type the details by hand below — the manual fields are still there.');
        renderStaff();
      });
    }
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

/* Walk-in / paper-only order: upload a receipt photo with no online
 * order behind it. Same OCR + review, then "create this order". The
 * manual fields in the review panel are editable, so staff can fill in
 * anything the read missed (email and area are often not on the receipt). */
function renderNewReceiptPanel() {
  var box = document.getElementById('new-receipt-review');
  var status = document.getElementById('new-receipt-status');
  if (!box) { return; }
  if (!newReceiptOcr) { box.innerHTML = ''; if (status) { status.hidden = true; } return; }
  if (status) {
    status.hidden = false;
    if (newReceiptOcr.status === 'reading') {
      status.textContent = 'Reading the receipt… ' + (newReceiptOcr.progress || 0) +
        '% — this can take 20–60 seconds.';
    } else if (newReceiptOcr.status === 'failed') {
      status.textContent = newReceiptOcr.error ||
        'Could not read the receipt. Type the details by hand in the review below.';
    } else {
      status.textContent = 'Receipt read. Check every value, fix what is wrong, then create the order.';
    }
  }
  if (newReceiptOcr.status === 'done' && newReceiptOcr.parsed) {
    box.innerHTML = ocrReviewHTML(newReceiptOcr.parsed, true,
      newReceiptOcr.confidence !== null && newReceiptOcr.confidence !== undefined
        ? 'Receipt read — reader confidence ' + newReceiptOcr.confidence + '%.' : 'Receipt read.');
    var use = box.querySelector('.ocr-use');
    if (use) {
      use.addEventListener('click', function () {
        var values = readOcrReview(box);
        if (!values.item && !values.name && !values.phone) {
          toast('Nothing was read that can be used — type the item and customer details by hand first.');
          return;
        }
        var order = createReceiptOrder(values, newReceiptOcr.parsed,
          newReceiptOcr.photoDataUrl, newReceiptOcr.photoName);
        newReceiptOcr = null;
        renderNewReceiptPanel();
        renderStaff();
        toast('Order ' + order.id + ' created from the receipt' +
          (order.deadline ? '. Deadline is ' + order.deadline + ' (sale + 7 days).' : '.') +
          ' It is in the list below — you can still change any field by hand.');
      });
    }
    var skip = box.querySelector('.ocr-skip');
    if (skip) {
      skip.addEventListener('click', function () {
        newReceiptOcr = null;
        renderNewReceiptPanel();
        toast('Skipped the auto-read. Upload the photo again, or type the order in by hand.');
      });
    }
  } else if (newReceiptOcr.status === 'failed') {
    /* Read failed: still show the manual review panel, empty, so staff
     * can type everything by hand from the same photo. */
    box.innerHTML = ocrReviewHTML(parseReceiptText(''), true,
      'The auto-read did not work — type the details by hand below.');
    var use2 = box.querySelector('.ocr-use');
    if (use2) {
      use2.addEventListener('click', function () {
        var values = readOcrReview(box);
        if (!values.item && !values.name && !values.phone) {
          toast('Type the item and customer details first.');
          return;
        }
        var order = createReceiptOrder(values, parseReceiptText(''),
          newReceiptOcr.photoDataUrl, newReceiptOcr.photoName);
        newReceiptOcr = null;
        renderNewReceiptPanel();
        renderStaff();
        toast('Order ' + order.id + ' created. It is in the list below — you can still change any field by hand.');
      });
    }
    var skip2 = box.querySelector('.ocr-skip');
    if (skip2) {
      skip2.addEventListener('click', function () {
        newReceiptOcr = null;
        renderNewReceiptPanel();
      });
    }
  } else {
    box.innerHTML = '';
  }
}

function startNewReceiptOcr(file, photoDataUrl) {
  newReceiptOcr = { status: 'reading', progress: 0, photoDataUrl: photoDataUrl, photoName: file.name };
  renderNewReceiptPanel();
  runReceiptOcr(file, function (pct) {
    if (newReceiptOcr) {
      newReceiptOcr.progress = pct;
      var status = document.getElementById('new-receipt-status');
      if (status) { status.textContent = 'Reading the receipt… ' + pct + '% — this can take 20–60 seconds.'; }
    }
  }).then(function (res) {
    res.parsed.rawText = res.text;
    res.parsed.ocrConfidence = res.confidence;
    newReceiptOcr = {
      status: 'done', text: res.text, parsed: res.parsed, confidence: res.confidence,
      photoDataUrl: photoDataUrl, photoName: file.name,
    };
    renderNewReceiptPanel();
    toast('Receipt read. Check the details below and fix anything wrong before creating the order.');
  }).catch(function (err) {
    newReceiptOcr = {
      status: 'failed',
      error: err && err.message ? err.message : 'Could not read the receipt.',
      photoDataUrl: photoDataUrl, photoName: file.name,
    };
    renderNewReceiptPanel();
    toast('Could not read the receipt automatically. Type the details by hand below — the manual fields are still there.');
  });
}

var newReceiptBound = false;
function bindNewReceiptUpload() {
  if (newReceiptBound) { return; }
  var input = document.getElementById('new-receipt-photo');
  if (!input || !input.addEventListener) { return; }
  newReceiptBound = true;
  input.addEventListener('change', function (e) {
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
      if (dataUrl) { startNewReceiptOcr(file, dataUrl); }
    };
    reader.onerror = function () { toast('Could not read that photo. Please try again.'); };
    reader.readAsDataURL(file);
    e.target.value = '';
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
bindNewReceiptUpload();
showPage();
// Shared store + automatic reminders: check /api/config, then pull
// any orders the team saved on another device. Until the cloud store
// is set up this is a no-op and the app works on localStorage alone.
fetchCloudStatus().then(function () {
  if (!cloudStatus.enabled) { return; }
  return loadOrdersFromCloud();
}).then(function () { showPage(); }).catch(function () { /* localStorage fallback */ });
