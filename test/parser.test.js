import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as parser from '../public/js/parser.js';

const { parseEntry, parseIntent } = parser;
const amount = (text) => parseEntry(text)?.amount ?? null;

test('exports exactly parseIntent and parseEntry', () => {
  assert.deepEqual(Object.keys(parser).sort(), ['parseEntry', 'parseIntent']);
});

test('spec examples', () => {
  assert.deepEqual(parseEntry('Swiggy order 45 rupees'), { type: 'earning', amount: 45, platform: 'Swiggy', category: 'order' });
  assert.deepEqual(parseEntry('petrol 200'), { type: 'expense', amount: 200, platform: null, category: 'fuel' });
  assert.deepEqual(parseEntry('lunch 60'), { type: 'expense', amount: 60, platform: null, category: 'food' });
});

test('Hindi number words 1-99', () => {
  const cases = { ek: 1, teen: 3, paanch: 5, das: 10, gyarah: 11, unnis: 19, bees: 20, ikkis: 21, pachchis: 25,
    tees: 30, chalis: 40, paintalis: 45, pachas: 50, pachaas: 50, pachpan: 55, saath: 60, sattar: 70,
    pachhattar: 75, assi: 80, nabbe: 90, ninyanve: 99 };
  for (const [word, n] of Object.entries(cases)) {
    assert.equal(amount(`swiggy ${word} rupaye`), n, word);
  }
});

test('sau / hazaar / lakh and compounds', () => {
  assert.equal(amount('petrol do sau'), 200);
  assert.equal(amount('petrol do sau rupaye'), 200);
  assert.equal(amount('swiggy do sau pachas'), 250);
  assert.equal(amount('kiraya do hazaar paanch sau'), 2500);
  assert.equal(amount('rent 2 hazaar'), 2000);
  assert.equal(amount('rent 2 hazaar 500'), 2500);
  assert.equal(amount('emi ek lakh'), 100000);
  assert.equal(amount('petrol sau rupaye'), 100);
});

test('fractions: dedh, dhai, sava, saadhe, paune', () => {
  assert.equal(amount('swiggy dedh sau'), 150);
  assert.equal(amount('rent dhai hazaar'), 2500);
  assert.equal(amount('petrol saadhe teen sau'), 350);
  assert.equal(amount('petrol sava sau'), 125);
  assert.equal(amount('petrol sawa do sau'), 225);
  assert.equal(amount('petrol paune do sau'), 175);
  assert.equal(amount('rent dedh hazaar'), 1500);
});

test('digit formats', () => {
  assert.equal(amount('rent 1,200'), 1200);
  assert.equal(amount('rent 1,00,000'), 100000);
  assert.equal(amount('swiggy 1.5k'), 1500);
  assert.equal(amount('swiggy 2k'), 2000);
  assert.equal(amount('₹45 swiggy'), 45);
  assert.equal(amount('swiggy rs.45'), 45);
  assert.equal(amount('petrol 200rs'), 200);
});

test('English number words', () => {
  assert.equal(amount('swiggy forty five rupees'), 45);
  assert.equal(amount('petrol two hundred'), 200);
  assert.equal(amount('petrol two hundred and fifty'), 250);
  assert.equal(amount('rent one thousand'), 1000);
});

test('Devanagari digits and words', () => {
  assert.deepEqual(parseEntry('स्विगी ऑर्डर ४५ रुपये'), { type: 'earning', amount: 45, platform: 'Swiggy', category: 'order' });
  assert.equal(amount('स्विगी पैंतालीस रुपये'), 45);
  assert.equal(amount('पेट्रोल दो सौ रुपये'), 200);
  assert.equal(amount('पेट्रोल डेढ़ सौ'), 150);
  assert.equal(amount('पेट्रोल ढाई सौ'), 250);
  assert.equal(amount('ज़ोमैटो निन्यानवे रुपये'), 99);
  assert.equal(parseEntry('पेट्रोल 200').category, 'fuel');
});

test('amount next to currency word beats other numbers', () => {
  assert.equal(amount('swiggy ek order 45 rupaye'), 45);
  assert.equal(amount('swiggy 2 orders 90 rupees'), 90);
  assert.equal(amount('swiggy do order 90'), 90); // English/Hindi "do" not counted
  assert.equal(amount('zomato 3 orders 150'), 150); // no currency: largest
});

test('platforms and earning categories', () => {
  assert.deepEqual(parseEntry('rapido ride 120'), { type: 'earning', amount: 120, platform: 'Rapido', category: 'ride' });
  assert.deepEqual(parseEntry('uber 300'), { type: 'earning', amount: 300, platform: 'Uber', category: 'ride' });
  assert.deepEqual(parseEntry('Zomato 80'), { type: 'earning', amount: 80, platform: 'Zomato', category: 'order' });
  assert.deepEqual(parseEntry('blink it delivery 35'), { type: 'earning', amount: 35, platform: 'Blinkit', category: 'order' });
  assert.deepEqual(parseEntry('tip 20 mila'), { type: 'earning', amount: 20, platform: null, category: 'tip' });
  assert.deepEqual(parseEntry('swiggy incentive 500'), { type: 'earning', amount: 500, platform: 'Swiggy', category: 'incentive' });
  assert.equal(parseEntry('aaj 800 kamaye').type, 'earning');
  assert.equal(parseEntry('jomato 60').platform, 'Zomato');
});

test('expense categories', () => {
  const cases = { 'chai 10': 'food', 'recharge 239': 'phone', 'puncture 100': 'repair', 'parking 20': 'parking',
    'toll 50': 'toll', 'kiraya 3000': 'rent', 'cng 150': 'fuel', '300 kharcha': 'other', 'khana 80': 'food' };
  for (const [text, cat] of Object.entries(cases)) {
    const e = parseEntry(text);
    assert.equal(e?.type, 'expense', text);
    assert.equal(e.category, cat, text);
  }
  // an expense word wins over a platform name
  assert.equal(parseEntry('swiggy ke liye petrol 200').type, 'expense');
});

test('parseEntry returns null when it cannot be sure', () => {
  for (const text of ['200', 'hello', '', '   ', 'Swiggy', 'petrol', 'swiggy order', 'aaj kitna kamaya', null, undefined, {}]) {
    assert.equal(parseEntry(text), null, String(text));
  }
});

test('parseIntent: log', () => {
  for (const t of ['Swiggy order 45 rupaye', 'petrol 200', 'lunch 60', 'puncture 100', 'स्विगी ४५ रुपये']) {
    assert.equal(parseIntent(t), 'log', t);
  }
});

test('parseIntent: summary', () => {
  for (const t of ['aaj kitna kamaya', 'Aaj kitna kamaya?', "today's earnings", 'aaj ka hisaab', 'total',
    'how much did I earn today', 'आज कितना कमाया', 'kitni kamai hui']) {
    assert.equal(parseIntent(t), 'summary', t);
  }
});

test('parseIntent: sos', () => {
  for (const t of ['help', 'Bachao!', 'bachao bachao', 'emergency', 'madad karo', 'बचाओ', 'accident ho gaya']) {
    assert.equal(parseIntent(t), 'sos', t);
  }
});

test('parseIntent: nearby', () => {
  for (const t of ['nearest petrol pump', 'petrol pump kahan hai', 'hospital', 'paas mein hospital',
    'puncture shop', 'puncture wala kahan hai', 'nearest atm', 'पास में पेट्रोल पंप']) {
    assert.equal(parseIntent(t), 'nearby', t);
  }
});

test('parseIntent: yes / no', () => {
  for (const t of ['haan', 'Haan ji', 'ha', 'yes', 'ok', 'theek hai', 'sahi hai', 'save kar do', 'हाँ']) {
    assert.equal(parseIntent(t), 'yes', t);
  }
  for (const t of ['nahi', 'nahin', 'no', 'galat', 'cancel', 'nahi, 55', 'theek nahi hai', 'नहीं']) {
    assert.equal(parseIntent(t), 'no', t);
  }
});

test('parseIntent: unknown and bad input', () => {
  for (const t of ['', 'hello there', '200', null, undefined, 42]) {
    assert.equal(parseIntent(t), 'unknown', String(t));
  }
});

test('whole-word matching: ha vs hai, na vs nashta', () => {
  assert.equal(parseIntent('hai'), 'unknown');
  assert.equal(parseEntry('nashta 40').category, 'food');
  assert.equal(parseIntent('nashta 40'), 'log');
});
