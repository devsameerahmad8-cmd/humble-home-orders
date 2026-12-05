'use strict';
/* Phone camera capture on the staff receipt upload.
 * Run: npm test   (node --test tests/)
 *
 * Sameer, 2026-12-06: "if someone opens this site on phone and wants
 * to capture that receipt photo there should be an option for that".
 *
 * Design: a second file input with capture="environment" — the standard
 * way a plain web page opens the phone's rear camera. No live-camera
 * preview, no camera permission on page load: the camera is only
 * opened when staff tap "Take photo with camera". Both inputs feed the
 * SAME handleFile, so a captured photo goes through the same
 * Gemini-first read, Tesseract fallback, review panel, manual fields
 * and sale + 7 deadline as a chosen file. Staff only — customers
 * still cannot upload anything.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appJs = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const stylesCss = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
const staffPage = indexHtml.split('<!-- Staff page -->')[1] || '';
const customerPage = indexHtml.split('<!-- Staff page -->')[0] || '';

test('camera capture: a "Take photo with camera" button and a capture input on the staff page', () => {
  assert.match(indexHtml, /id="new-receipt-camera-btn"/);
  assert.match(indexHtml, /Take photo with camera/);
  assert.match(indexHtml, /id="new-receipt-camera"/);
  // rear camera on a phone: capture="environment", image only
  assert.match(indexHtml, /id="new-receipt-camera"[^>]*accept="image\/\*"/);
  assert.match(indexHtml, /id="new-receipt-camera"[^>]*capture="environment"/);
  // the gallery option is still there, as a separate clear button
  assert.match(indexHtml, /id="new-receipt-gallery-btn"/);
  assert.match(indexHtml, /Choose from gallery/);
  // both inputs live in the staff upload card, not anywhere else
  assert.match(staffPage, /id="new-receipt-camera"/);
  assert.match(staffPage, /id="new-receipt-photo"/);
});

test('camera capture: the camera input feeds the same handler as the gallery input', () => {
  // the camera change handler calls the same handleFile() as the gallery one
  const cameraHandler = appJs.indexOf("getElementById('new-receipt-camera')");
  assert.ok(cameraHandler > -1, 'camera input is bound in app.js');
  const afterCamera = appJs.slice(cameraHandler);
  assert.match(afterCamera, /handleFile\(e\.target\.files && e\.target\.files\[0\]\)/);
  // the Take photo button opens the camera input
  assert.match(appJs, /getElementById\('new-receipt-camera-btn'\)/);
  assert.match(appJs, /cameraInput\.click\(\)/);
  // the gallery button opens the gallery input
  assert.match(appJs, /getElementById\('new-receipt-gallery-btn'\)/);
});

test('camera capture: no live-camera preview, no permission asked on page load', () => {
  assert.doesNotMatch(appJs, /getUserMedia/);
  assert.doesNotMatch(appJs, /mediaDevices/);
  assert.doesNotMatch(appJs, /navigator\.permissions/);
  // no <video> element for a camera preview anywhere
  assert.doesNotMatch(indexHtml, /<video/);
});

test('camera capture: still staff only — the customer page has no file input and no camera button', () => {
  assert.doesNotMatch(customerPage, /type="file"/);
  assert.doesNotMatch(customerPage, /new-receipt-camera/);
  assert.doesNotMatch(customerPage, /Take photo/);
});

test('camera capture: the two buttons are styled as a row under the upload box', () => {
  assert.match(stylesCss, /\.upload-actions/);
  assert.match(indexHtml, /class="upload-actions"/);
});

test('camera capture: nothing else in the flow changed — no WhatsApp send, no hand-set deadline', () => {
  assert.doesNotMatch(appJs, /Send receipt on WhatsApp/);
  assert.doesNotMatch(appJs, /Set deadline by hand/);
  assert.equal(appJs.includes('DELIVERY_DAYS_FROM_SALE'), true);
});
