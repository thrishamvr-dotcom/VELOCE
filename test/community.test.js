import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let s;
before(async () => { s = await startServer(); });
after(async () => { await s.stop(); });

test('anonymous notes never store or return a name or location', async () => {
  const r = await s.req('POST', '/api/community', { body: { kind: 'feeling', text: 'Long shift today', author: 'Ravi', anon: true, lat: 12.97161, lng: 77.59456 } });
  assert.equal(r.status, 201);
  const list = await s.req('GET', '/api/community');
  const p = list.data.posts.find((x) => x.id === r.data.post.id);
  assert.equal(p.author, 'Anonymous Rider');
  assert.equal(p.lat, null);
  assert.equal(p.lng, null);
});

test('one mood tap counts once, and notes do not add to it', async () => {
  await s.req('POST', '/api/community', { body: { kind: 'mood', mood: 'busy' } });
  await s.req('POST', '/api/community', { body: { kind: 'tip', mood: 'busy', text: 'Orders are good here' } });
  const list = await s.req('GET', '/api/community');
  assert.equal(list.data.moods.busy, 1);
});

test('named notes keep a rounded location', async () => {
  const r = await s.req('POST', '/api/community', { body: { kind: 'alert', text: 'Pothole ahead', author: 'Ravi', lat: 12.97161, lng: 77.59456 } });
  assert.equal(r.data.post.lat, 12.972);
  assert.equal(r.data.post.lng, 77.595);
});
