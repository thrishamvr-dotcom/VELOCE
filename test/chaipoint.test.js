import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyChaiNote, chaiPointLabel } from '../public/js/chaipoint.js';

test('classifyChaiNote detects road alerts in English, Hinglish, and Indic scripts', () => {
  assert.equal(classifyChaiNote('Heavy waterlogging near Silk Board'), 'alert');
  assert.equal(classifyChaiNote('paani bhara hai flyover ke neeche'), 'alert');
  assert.equal(classifyChaiNote('Huge pothole on 100ft road'), 'alert');
  assert.equal(classifyChaiNote('Restaurant taking 30 min delay'), 'alert');
  assert.equal(classifyChaiNote('यहाँ भारी जाम है'), 'alert');
});

test('classifyChaiNote detects rider feelings and personal notes', () => {
  assert.equal(classifyChaiNote('Feeling really tired after 10 hours'), 'feeling');
  assert.equal(classifyChaiNote('Customer offered hot chai today, made my day'), 'feeling');
  assert.equal(classifyChaiNote('आज बहुत थकान है'), 'feeling');
  assert.equal(classifyChaiNote('Grateful for a kind security uncle'), 'feeling');
});

test('classifyChaiNote defaults tips and hot zones to tip', () => {
  assert.equal(classifyChaiNote('HSR Sector 2 dinner orders booming right now'), 'tip');
  assert.equal(classifyChaiNote('Clean drinking water near Indiranagar metro'), 'tip');
  assert.equal(classifyChaiNote(''), 'tip');
});

test('chaiPointLabel returns localized title across all 10 languages', () => {
  for (const lang of ['en-IN', 'hi-IN', 'mr-IN', 'bn-IN', 'ta-IN', 'te-IN', 'kn-IN', 'ml-IN', 'gu-IN', 'pa-IN']) {
    const label = chaiPointLabel(lang);
    assert.ok(label && label.length > 0, `missing label for ${lang}`);
  }
});
