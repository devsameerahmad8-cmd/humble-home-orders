'use strict';
/* Receipt OCR tests — Humble Home Tax Invoice, Inv 1244 (21/11/2026).
 * Run: npm test   (node --test tests/)
 *
 * Fixtures are REAL reads of the same photo of Inv 1244, taken with
 * Tesseract 5.3.4 (the same engine family as the tesseract.js v5 the
 * app runs in the browser):
 *   OCR_PASS1 — photo as taken, PSM 6
 *   OCR_PASS2 — photo cleaned first (2x upscale, grey, contrast), PSM 6
 *   TYPED_1244 — the same receipt typed out cleanly, for the parser.
 * The app runs both passes and merges them field by field.
 *
 * This is NOT training: Tesseract itself is unchanged. The tests pin
 * what the reader + parser actually get right on this receipt, and
 * what they still get wrong — so a future change cannot silently
 * make the read worse, and nobody can claim the OCR is perfect.
 * Known correct values for Inv 1244: invoice 1244, date 21/11/26,
 * NAVEED, 050-447 3027, Sofa Bed 200 qty 2, TOTAL 5000, VAT 250,
 * Total AED 5250, Advance 70% 3600, Balance 30% 1650.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadApp() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  function el() {
    return { hidden: false, value: '', textContent: '', innerHTML: '',
      classList: { toggle: function () {}, add: function () {}, remove: function () {} },
      addEventListener: function () {}, removeEventListener: function () {},
      querySelector: function () { return null; }, querySelectorAll: function () { return []; },
      appendChild: function () {}, setAttribute: function () {}, style: {} };
  }
  const sb = { console: console, setTimeout: setTimeout, clearTimeout: clearTimeout,
    document: { getElementById: function () { return el(); },
      createElement: function () { return el(); }, head: { appendChild: function () {} } },
    window: { addEventListener: function () {} },
    localStorage: { getItem: function () { return null; }, setItem: function () {} },
    fetch: function () { return Promise.reject(new Error('no network in tests')); },
    location: { hash: '' }, navigator: {} };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return sb;
}
const app = loadApp();

const OCR_PASS1 = "wumble Home Furniture Sta) oom GIS\nAnd Curtains Trading - FZCO —_ _ @ po Ub — poland Vg SSDI\nShop 0552669224 TRN NO:105104322000003 jhtesham 0567884275\naula dygila Wali 0527250955\nno. 1244 eee en Rashmi 0505184731\n. TAX INVOICE Bilal , 0522307573\n4 pate 211022 |\nCust.Name NAV ERD: ee pigencee sonnets sat eee ane ram |\ncustob: CSSA TROL T...-- Cust. TRN: == eps a eee pe |\ney [Rate all | Amount S41 |\n‘saa)__teeoton eas | | Sha. nthe,\n2 )\n| —y\n|\n. |\n| eer van ‘aero cog |\nPanvanesro =o) —comnen0on 2 6 SUB TOTAL .\n} Advance70% £0 Balance30% /4 § SS GUND\n‘ORDER POLICY ~ HUMBLE HOME FURNITURE & CURTAINS TRADING FZCO ‘ptialy git OU pm rom i= alll Aa\n* ORDERS CAN BE ‘CANCELLED WITHIN 48 HOURS. clay AB fs ca Lal) go +\n+: USTOMIZED ITEMS ARE NON-REFUNDABLE, opal ell un anal\n* MANUFACTURING ISSUES WILL BE FIXED BY OUR TEAM. Ayspied jslino gl aol Lyd pphins\nMARBLE DISCLAIMER LE IS A NATURAL MATERIAL; SLIGHT VARIATIONS ARE NORMAL. gs lid apg BA Aaa tala ap ld > nate\nNO WARRANTY APPYIES A JER INSTALLATION. “naebplil ay Goll gyn\n“cava si eff Neveee SAB De snare ALORS Pesos\na\n";
const OCR_PASS2 = "Humble Home Furniture | | Dia oom Seo |\nAnd Curtains Trading - FzcCO iI er yu — PLustIg Ranh |\nShop 0552669224 RN NC 5104322 ; Intesham 0567884275\noa se mane Wall 0527250955 .\nNo. | 244 CLL OJGNA Rashmi 0505184731\neae TAX INVOICE Bilal , 0522307573 y\n. (%\n< cate: Loe\nCust.Name ANS ET eee t\nCust.Mob: “ley = AAT eee Guns RN co .\nenc —, [Rates [Amount SF\nseein sat | iy [oi [|__|\nE Qty. lis Flis\n“tes | SOP IBRD ee BBD cretneepenhe 4\naman DEERE EEE 3 OCOTGS aaa) Se ho -- - ---- === 9 Eh CS i\n[\na\nTotal AED: © 95S 6 ous TOTRE\nAdvance70% ae Balance30% / 's <a ZNO\nORDER POLICY ~ HUMBLE HOME FURNITURE & CURTAINS TRADING FZCO aly glial log om yp ~l a\nORDERS CAN BE CANCELLED WITHIN 48 HOURS. sctusA8 plsolil sll Gad\n+ CUSTOMIZED ITEMS ARE NON-REFUNDABLE. yuu fy pl us Nagnalotaiiall\ns MANUFACTURING ISSUES WILL BE FIXED BY OUR TEAM. syapiad Jstine gl aol Ud! pp»\nMARBLE DISCLAIMER MARBLE IS A NATURAL MATERIAL; SLIGHT VARIATIONS ARE NORMAL. psd AMl apg fB Aansa le ip spe Abate\nNo WARRANTY APPHIES AFYER INSTALLATION, Were,\nRecelver'’s Sign -\\-- Naas gag cell Signature —MVOAS IPs\n———_——— _ ——- |\n";
const TYPED_1244 = "Humble Home Furniture\nAnd Curtains Trading - FZCO\nShop 0552669224 TRN NO: 105104322000003\nNO. 1244 TAX INVOICE\nDate: 21/11/26\nCust.Name NAVEED\nCust.Mob: 050-447 3027 Cust. TRN:\nS.No. Description Qty. Rate Amount\n1. Sofa BED 200 2 5000\nDelivery ✓\nFix ✓\nTOTAL 5000\nVAT 5% 250\nTotal AED: 5250\nAdvance70% 3600 Balance30% 1650\nSUB TOTAL 5250\nSignature MUDASIR\n";

function val(parsed, key) {
  const f = parsed[key];
  return f ? f.value : undefined;
}

test('typed Inv 1244 parses perfectly (invoice, date, name, phone, item, amounts, deadline)', () => {
  const p = app.parseReceiptText(TYPED_1244);
  assert.equal(val(p, 'invoiceNo'), '1244');
  assert.equal(val(p, 'saleDate'), '2026-11-21');
  assert.equal(val(p, 'customerName'), 'NAVEED');
  assert.equal(val(p, 'customerPhone'), '+971 50 447 3027');
  assert.equal(val(p, 'item'), 'Sofa Bed 200');
  assert.equal(val(p, 'total'), 5250);
  assert.equal(val(p, 'advance'), 3600);
  assert.equal(val(p, 'balance'), 1650);
  assert.equal(p.deadline, '2026-11-28');
  assert.equal(p.deadlineSource, '7-day');
  assert.equal(p.reminderDate, '2026-11-26');
});

test('real reads: invoice number is read, and it is never the shop number or a percent', () => {
  for (const text of [OCR_PASS1, OCR_PASS2]) {
    const p = app.parseReceiptText(text);
    if (val(p, 'invoiceNo') !== undefined) { assert.equal(val(p, 'invoiceNo'), '1244'); }
  }
  const merged = app.mergeParsedReceipts(app.parseReceiptText(OCR_PASS1), app.parseReceiptText(OCR_PASS2));
  assert.equal(val(merged, 'invoiceNo'), '1244');
  // the printed shop number (+971 55 266 9224) must never be the customer phone
  for (const text of [OCR_PASS1, OCR_PASS2]) {
    const ph = val(app.parseReceiptText(text), 'customerPhone');
    assert.ok(!ph || !String(ph).includes('266 9224'), 'shop number taken as customer phone: ' + ph);
  }
  // the percents 70 / 30 must never become the advance / balance
  for (const text of [OCR_PASS1, OCR_PASS2]) {
    const p = app.parseReceiptText(text);
    assert.notEqual(val(p, 'advance'), 70);
    assert.notEqual(val(p, 'balance'), 30);
  }
});

test('real reads: the item is never the printed header, and no amount comes from the policy block', () => {
  for (const text of [OCR_PASS1, OCR_PASS2]) {
    const p = app.parseReceiptText(text);
    assert.notEqual(val(p, 'item'), 'Curtains');
    assert.notEqual(val(p, 'item'), 'Marble');
    // '48 HOURS' in the ORDER POLICY must never become the balance
    assert.notEqual(val(p, 'balance'), 48);
    assert.notEqual(val(p, 'balance'), 5);
  }
  const merged = app.mergeParsedReceipts(app.parseReceiptText(OCR_PASS1), app.parseReceiptText(OCR_PASS2));
  assert.equal(val(merged, 'item'), 'Sofa Bed');
});

test('merged two-pass read of Inv 1244: what it gets, and what it still misses', () => {
  const merged = app.mergeParsedReceipts(app.parseReceiptText(OCR_PASS1), app.parseReceiptText(OCR_PASS2));
  assert.equal(val(merged, 'invoiceNo'), '1244');
  assert.equal(val(merged, 'item'), 'Sofa Bed');
  // the name is close but garbled — staff must still check it by hand
  assert.equal(merged.customerName.confidence, 'low');
  assert.ok(String(val(merged, 'customerName')).indexOf('NAV') === 0);
  // honest gaps on this photo: the handwritten date and phone do not
  // read in either pass, so they come back empty for staff to type
  assert.equal(val(merged, 'saleDate'), undefined);
  assert.equal(val(merged, 'customerPhone'), undefined);
  assert.equal(val(merged, 'advance'), undefined);
  assert.equal(val(merged, 'balance'), undefined);
});

test('a bare 6-digit date with an impossible year is rejected, not trusted', () => {
  const p = app.parseReceiptText('HUMBLE HOME\nNO. 9999\nDate: 21/10/22\nCust.Name TEST\nTOTAL 100\nTotal AED: 100\n');
  assert.equal(val(p, 'saleDate'), undefined);
});

test('invoice number: the three garbles seen on real reads of Inv 1244 are repaired', () => {
  // "No. | 244" — the leading 1 read as a pipe (stored OCR_PASS2 fixture)
  const pipe = app.parseReceiptText('Humble Home\nShop 0552669224 TRN NO:105104322000003\nNo. | 244 TAX INVOICE\nDate: 21/11/26\nCust.Name NAVEED\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(pipe, 'invoiceNo'), '1244');
  assert.equal(pipe.invoiceNo.confidence, 'low'); // repaired — staff must check it
  // "NO. 1 244" — digits split by a space
  const split = app.parseReceiptText('NO. 1 244 TAX INVOICE\nDate: 21/11/26\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(split, 'invoiceNo'), '1244');
  assert.equal(split.invoiceNo.confidence, 'low');
  // "N0. 1244" — the O in NO read as a zero
  const nzero = app.parseReceiptText('N0. 1244 TAX INVOICE\nDate: 21/11/26\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(nzero, 'invoiceNo'), '1244');
  // the stored cleaned-pass fixture now reads 1244 too (it used to lose the 1)
  const p2 = app.parseReceiptText(OCR_PASS2);
  assert.equal(val(p2, 'invoiceNo'), '1244');
  assert.equal(p2.invoiceNo.confidence, 'low');
  // merged: the clean pass wins, so the merged number is high confidence
  const merged = app.mergeParsedReceipts(app.parseReceiptText(OCR_PASS1), p2);
  assert.equal(val(merged, 'invoiceNo'), '1244');
  assert.equal(merged.invoiceNo.confidence, 'high');
});

test('invoice number: TRN, phones and "NO WARRANTY" can never become the invoice number', () => {
  // TRN only, no invoice number on the page at all
  const trn = app.parseReceiptText('Humble Home\nShop 0552669224 TRN NO:105104322000003\nTAX INVOICE\nDate: 21/11/26\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(trn, 'invoiceNo'), undefined);
  // TRN digits split by a space by the reader — still the TRN, not an invoice
  const trnSplit = app.parseReceiptText('TRN NO: 105104 322000003\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(trnSplit, 'invoiceNo'), undefined);
  // "NO WARRANTY" has no digits after it
  const warranty = app.parseReceiptText('NO WARRANTY APPLIES AFTER INSTALLATION.\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(warranty, 'invoiceNo'), undefined);
  // staff phones are never the invoice number either
  const phones = app.parseReceiptText('Ihtesham 0567884275\nWali 0527250955\nRashmi 0505184731\nBilal 0522307573\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(phones, 'invoiceNo'), undefined);
});

test('invoice number: a short 3-digit candidate loses to a clean 4-digit read', () => {
  const p = app.parseReceiptText('NO. 244\nNO. 1244 TAX INVOICE\nDate: 21/11/26\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(p, 'invoiceNo'), '1244');
  assert.equal(p.invoiceNo.confidence, 'high');
});

test('review panel: receipt number is shown as the PAPER number, never mixed with the HH order number', () => {
  const html = app.ocrReviewHTML(app.parseReceiptText(TYPED_1244), true, '');
  assert.ok(html.includes('Receipt no. (on the paper receipt — not the HH order no.)'), 'label must separate receipt no. from HH order no.');
  assert.ok(!html.includes('Invoice / order no.'), 'old merged label must be gone');
  assert.ok(html.includes('NOT the app order no.'), 'panel must warn staff not to type the HH number here');
  assert.ok(html.includes('1244'), 'the read receipt number must show in the panel');
});

test('typed LPO 1234 parses fully (invoice, sale + written delivery dates, phone in name box, Model item, colour, fabric)', () => {
  const TYPED_LPO = 'MSMA CURTAINS AND FURNITURE TRADING L.L.C\n' +
    'Office: 0552669224 Ihtesham: 0567884275\n' +
    'Date: 2/12/2026\nLPO\nOrder NO: 1234\n' +
    'Customer Name: 0586996112\nDelivery Date: 7/12/2026\n' +
    'Order Number 1234\nModel Sofa Bed.\nDimension/Size 230x180\n' +
    'Color 5058-15\nFabric AL-nassage\n';
  const p = app.parseReceiptText(TYPED_LPO);
  assert.equal(val(p, 'invoiceNo'), '1234');
  assert.equal(val(p, 'saleDate'), '2026-12-02');
  assert.equal(val(p, 'deliveryDate'), '2026-12-07');
  assert.equal(p.deadline, '2026-12-07');
  assert.equal(p.deadlineSource, 'written');
  assert.equal(val(p, 'customerName'), undefined);
  assert.equal(val(p, 'customerPhone'), '+971 58 699 6112');
  assert.equal(val(p, 'item'), 'Sofa Bed 230x180');
  assert.equal(val(p, 'colour'), '5058-15');
  assert.equal(val(p, 'fabric'), 'AL-nassage');
});

test('typed Inv 1197 parses fully (invoice, date, phone, Pillow Cover, amounts corroborated high)', () => {
  const TYPED_1197 = 'DOOBIZ HOME FURNITURE TRADING -FZE\n' +
    'NO. 1197 INVOICE\nDate: 27-1-2026\nCust.Name..........\n' +
    'Cust.Mob: 058 8186713 Cust. TRN:\n' +
    'S.No. Description Qty. Rate Amount\nPillow Cover 40/45 11032-12 04 Pcs\n' +
    'TOTAL 250\nVAT 5% /\nTotal AED: 250\nAdvance70% 150 Balance30% 100\nSUB TOTAL /\n';
  const p = app.parseReceiptText(TYPED_1197);
  assert.equal(val(p, 'invoiceNo'), '1197');
  assert.equal(val(p, 'saleDate'), '2026-01-27');
  assert.equal(val(p, 'customerName'), undefined);
  assert.equal(val(p, 'customerPhone'), '+971 58 818 6713');
  assert.equal(val(p, 'item'), 'Pillow Cover');
  assert.equal(val(p, 'total'), 250);
  assert.equal(val(p, 'advance'), 150);
  assert.equal(val(p, 'balance'), 100);
  assert.equal(p.total.confidence, 'high');
  assert.equal(p.advance.confidence, 'high');
  assert.equal(p.balance.confidence, 'high');
});

test('amounts: corroborated amounts are high, a lone garbled amount is only check-this', () => {
  const typed = app.parseReceiptText(TYPED_1244);
  assert.equal(typed.total.confidence, 'high');
  assert.equal(typed.advance.confidence, 'high');
  assert.equal(typed.balance.confidence, 'high');
  // the cleaned-pass fixture reads the total as 955 (true 5250) with
  // nothing to corroborate it — it must never be shown as certain
  const garbled = app.parseReceiptText(OCR_PASS2);
  assert.equal(val(garbled, 'total'), 955);
  assert.equal(garbled.total.confidence, 'low');
});

test('customer name: only the same line as the label, never the next line or reader garbage', () => {
  const blank = app.parseReceiptText('Humble Home\nNO. 1197\nDate: 27-1-2026\nCust.Name..........\nCust.Mob: 058 8186713\nTOTAL 250\nTotal AED: 250\n');
  assert.equal(val(blank, 'customerName'), undefined);
  const nextLine = app.parseReceiptText('Humble Home\nNO. 1244\nCust.Name\nDate: 21/11/26\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(nextLine, 'customerName'), undefined);
  const garbage = app.parseReceiptText('Humble Home\nNO. 1197\nbe Cust.Name. pUntituccer\nCust.Mob: 058 8186713\nTOTAL 250\nTotal AED: 250\n');
  assert.equal(val(garbage, 'customerName'), undefined);
  const good = app.parseReceiptText('Humble Home\nNO. 1244\nCust.Name NAVEED\nCust.Mob: 050-447 3027\nTOTAL 5000\nTotal AED: 5250\n');
  assert.equal(val(good, 'customerName'), 'NAVEED');
});

test('LPO Model row: garbled model still counts as Sofa Bed; a wrapped model value never becomes a bare Bed', () => {
  const model = app.parseReceiptText('MSMA\nOrder NO: 1234\nModel: Suda Bed.\nDimension/Size 230x180\nTOTAL 100\n');
  assert.equal(val(model, 'item'), 'Sofa Bed 230x180');
  const wrapped = app.parseReceiptText('MSMA\nOrder NO: 1234\nModel\n| Ss Ra Bed,\nBed\nDimension/Size 230x180\nTOTAL 100\n');
  assert.notEqual(val(wrapped, 'item'), 'Sofa Bed');
  assert.equal(wrapped.item.confidence, 'low');
});

test('three-pass merge (PSM 6 raw + PSM 6 cleaned + PSM 11 sparse): invoice and item survive, wrong total stays check-this', () => {
  const OCR_PASS3 = "—_\n\nalo\n\nS33\n\ne Home\n\n‘urniture\n\nep revealr eT\n\neee\n\nub\n\nIntesham 067884275\n\nAnd Curtains Tra\n\nding - FZCO\n\nWali\n\n0527250955\n\nShop 0552669224\n\nRN NO:105104322000003\n\nRashmi 05051: 84731\n\narya Oygi!\n\nBilal\n\n0522307573\n\nTAX INVOICE\n\nCare\n\n0. 1244\n\nDat\n\n2A}\n\nCust.Name\n\nNAV ERD!\n\neee\n\nCust. TRN:\n\nCust.Mob\n\no§e.-4AZ. Bhi\n\nRate\n\npall\n\nAmount\n\naad}\n\noat\n\nult!\n\nQty.\n\nhs.\n\nFlis\n\nths\n\nFlis}\n\nDescription\n\nee\n\n=\n\nsen sipau|eoveneeerceuetmmeateen==\"°\" Se\n\nsacdbaacnnaussdsesene “uaeauammeenems=\n\nEA\n\n=\n\n_- $090\n\nhones\n\n“+t\n\nSoft BED\n\nee oe\n\ncee ec ae\n\ncoanocdhsaacemmeanemeoset=*7\n\noS et eee ea\n\nmee: dececaesseeearbaeanso==atoo\n\neeeceeebeneee=\n\nDe eee eater scpes= ==“\n\nseg oreereceenteecee Gamer mner manent\n\neeeecaeeac=-aaatenae\n\nDo eeeeecncsceenspe gps scnereesfconn ae\n\nBeeieeeeeneen ===\"\n\noe eee ee eee\n\neen be cele Pee\n\naoe. eeeeny\n\nee\n\nwccsaecbensnneeeee™\n\note\n\n=\n\nCEE\n\neeneesaeen'\n\neee Sueno\n\neee:\n\nes\n\noc SECS\n\nTOTAL\n\nSox)\n\n|!\n\nDelivery\n\nVAT 5%\n\nNS)\n\nFix\n\nTotal AED:\n\nS725 6\n\n5\n\nSUB TOTA!\n\nBalance30% IG £9\n\nS 240\n\nAdvance70%\n\n360\n\nlily gp UN opm aon ya a\n\n‘ORDER POLICY HUMBLE HOME FURNITURE & CURTAIN:\n\nIS TRADING F200\n\nAaland fs abl 0 es\n\n* ORDERS CAN BE CANCI\n\nELLE WITHIN 48 HOURS.\n\nYaya A yt bl a Regen adda\n\n+ CUSTOMIZED ITEMS ARE NON-REFUNDABLE.\n\nAyayied Jste gl aol by! poh\n\n* MANUFACTURING ISSI\n\nES WILL BE FIXED BY OUR TEAM.\n\n8d Aga ale lS ldplidps tale\n\nLE IS A NATURAL MATERIAL; SLI\n\nIGHT VARIATIONS ARE NORMAL. gab alta oll apes\n\nappl ay lll gna\n\nMARBLE DISCLAIMER\n\nNO WARRANTY APP]\n\n[ES AFYER INSTALLATION.\n\nSignature ~\n\nMYOKS Pees\n\nRecelver's SI97\n\nAs teal\n\nos\n";
  const merged = app.mergeParsedReceipts(
    app.mergeParsedReceipts(app.parseReceiptText(OCR_PASS1), app.parseReceiptText(OCR_PASS2)),
    app.parseReceiptText(OCR_PASS3));
  assert.equal(val(merged, 'invoiceNo'), '1244');
  assert.equal(val(merged, 'item'), 'Sofa Bed');
  assert.notEqual(merged.total.confidence, 'high');
});

test('review panel: says plainly when almost nothing could be read', () => {
  const empty = app.ocrReviewHTML(app.parseReceiptText(''), true, '');
  assert.ok(empty.includes('Only 0 of the main details could be read from this photo'));
  const full = app.ocrReviewHTML(app.parseReceiptText(TYPED_1244), true, '');
  assert.ok(!full.includes('Only 0 of the main details could be read'));
});

test('sparse text: a two-word item scattered across lines still matches, but only as check-this', () => {
  const sparse = 'MSMA\nOrder NO: 1234\nCustomer Name: 0586996112\nSofa\nChaise Lounge\nDining Table\nWardrobe\nCurtains\nModel\nSs Ra Bed,\nBed\nDimension/Size 230x180\nTOTAL 100\n';
  const p = app.parseReceiptText(sparse);
  assert.equal(val(p, 'item'), 'Sofa Bed');
  assert.equal(p.item.confidence, 'low');
});
