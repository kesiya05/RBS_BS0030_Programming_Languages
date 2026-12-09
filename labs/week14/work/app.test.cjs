'use strict';
// integration tests for the event shell, run: node --unhandled-rejections=strict --test labs/week14/work/app.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { controlledLookup } = require('../fixtures/controlled-lookup.cjs');
const { lookup: realLookup } = require('../fixtures/lookup.cjs');
const { createApp } = require('./app.cjs');
const { batch } = require('./batch.cjs');
const turn = () => new Promise(resolve => setImmediate(resolve));

test('valid, invalid and empty searches through the event shell', async () => {
  const app = createApp({ lookup: realLookup });
  app.bus.emit('lookup-books', [1, -2, 3]);
  await app.idle();
  app.bus.emit('lookup-books', []);
  await app.idle();
  await app.dispose();
  assert.deepEqual(app.display, [
    { kind: 'results', found: ['Book 1', 'Book 3'], failed: [{ id: -2, error: 'invalid id' }] },
    { kind: 'results', found: [], failed: [] }
  ]);
});

test('bad payload is rejected before any lookup starts', async () => {
  const api = controlledLookup();
  const app = createApp({ lookup: api.lookup });
  app.bus.emit('lookup-books', '1,2');
  app.bus.emit('lookup-books', [1, '2']);
  await app.dispose();
  assert.equal(api.started.length, 0);
  assert.equal(app.display.length, 2);
  assert.ok(app.display.every(d => d.kind === 'rejected-input'));
});

test('a newer search aborts the older one, no stale results shown', async () => {
  const api = controlledLookup();
  const app = createApp({ lookup: api.lookup });
  app.bus.emit('lookup-books', [1, 2, 3]);
  await turn();
  assert.deepEqual(api.started, [1, 2]);   // only 2 at once
  app.bus.emit('lookup-books', [9]);       // aborts 1 and 2, 3 never starts
  await turn();
  assert.deepEqual(api.pendingIds, [9]);
  api.release(9);
  await app.idle();
  assert.equal(api.active, 0);
  assert.deepEqual(api.started, [1, 2, 9]);
  assert.equal(app.display[0].kind, 'cancelled');
  assert.deepEqual(app.display[1], { kind: 'results', found: ['Book 9'], failed: [] });
  await app.dispose();
});

test('dispose removes every listener and aborts running work', async () => {
  const api = controlledLookup();
  const app = createApp({ lookup: api.lookup });
  assert.equal(app.bus.listenerCount('lookup-books'), 1);
  assert.equal(app.bus.listenerCount('borrow-request'), 2);
  app.bus.emit('lookup-books', [5, 6]);
  await turn();
  assert.equal(api.active, 2);
  await app.dispose();                     // nothing released by hand
  assert.equal(api.active, 0);
  assert.equal(app.bus.listenerCount('lookup-books'), 0);
  assert.equal(app.bus.listenerCount('borrow-request'), 0);
  app.bus.emit('lookup-books', [7]);       // after dispose nothing happens
  assert.equal(api.started.includes(7), false);
});

test('creating and disposing twice does not stack handlers', async () => {
  const a = createApp(); await a.dispose();
  const b = createApp();
  assert.equal(b.bus.listenerCount('lookup-books'), 1);
  await b.dispose();
});

test('real fixture: abort cleans up timers and listeners', async () => {
  const controller = new AbortController();
  const result = batch([1, 2, 3], 2, { lookup: realLookup, signal: controller.signal });
  setTimeout(() => controller.abort(), 5);  // before the 20ms lookups finish
  await assert.rejects(result, /abort/);
  // if a timer were left behind node would keep the test running; the test runner
  // would also report an unhandled rejection with --unhandled-rejections=strict
});
