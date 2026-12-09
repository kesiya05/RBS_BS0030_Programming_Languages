'use strict';
// week 14 app: the week 13 event shell plus async book lookups.
// run from the repo root: node labs/week14/work/app.cjs
const { createLendingBus } = require('../../week13/work/events.cjs');
const { lookup: localLookup } = require('../fixtures/lookup.cjs');
const { batch } = require('./batch.cjs');

// runtime check for data coming in on the 'lookup-books' event (same idea as the ts guard)
function isIdList(value) {
  return Array.isArray(value) && value.every(x => typeof x === 'number');
}

function createApp({ lookup = localLookup, limit = 2 } = {}) {
  const lending = createLendingBus();  // week 13: decide + audit on 'borrow-request'
  const bus = lending.bus;
  const display = [];                   // what the user would see
  const tasks = new Set();              // every async job the app started
  let current = null;                   // AbortController of the newest search

  async function runSearch(ids, controller) {
    try {
      const rows = await batch(ids, limit, { lookup, signal: controller.signal });
      display.push({
        kind: 'results',
        found: rows.filter(r => r.status === 'fulfilled').map(r => r.value.title),
        failed: rows.flatMap((r, i) => r.status === 'rejected' ? [{ id: ids[i], error: r.reason.message }] : [])
      });
    } catch (error) {
      // aborted (replaced by a newer search or app closed): show nothing stale
      display.push({ kind: 'cancelled', ids, reason: error.message });
    } finally {
      if (current === controller) current = null;
    }
  }

  // named listener so dispose() can remove this exact reference
  function onLookup(ids) {
    if (!isIdList(ids)) {
      display.push({ kind: 'rejected-input', value: ids });
      return;
    }
    current?.abort();  // a newer search cancels the older one
    const controller = new AbortController();
    current = controller;
    const task = runSearch(ids, controller);  // runSearch never rejects
    tasks.add(task);
    task.finally(() => tasks.delete(task));
  }
  bus.on('lookup-books', onLookup);

  return {
    bus, display, history: lending.history,
    // resolves when every started search has finished
    idle() { return Promise.all([...tasks]); },
    // stop everything and remove all listeners, then wait for running work
    async dispose() {
      bus.removeListener('lookup-books', onLookup);
      current?.abort();
      lending.dispose();
      await Promise.all([...tasks]);
    }
  };
}

async function main() {
  const app = createApp();
  try {
    // week 13 part still works: sync decision + audit
    app.bus.emit('borrow-request', { memberId: 7, bookId: 12, active: 2, limit: 3 });

    app.bus.emit('lookup-books', [1, 2, -3, 4]);  // mixed valid and invalid ids
    await app.idle();
    app.bus.emit('lookup-books', []);             // empty input
    await app.idle();
    app.bus.emit('lookup-books', 'not a list');   // bad payload
    app.bus.emit('lookup-books', [10, 11, 12]);   // this one gets replaced...
    app.bus.emit('lookup-books', [20]);           // ...by this newer search
    await app.idle();
  } finally {
    await app.dispose();
  }
  console.log('history:', app.history);
  for (const entry of app.display) console.log(JSON.stringify(entry));
  console.log('lookup-books listeners:', app.bus.listenerCount('lookup-books'));
  console.log('borrow-request listeners:', app.bus.listenerCount('borrow-request'));
}

if (require.main === module) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}

module.exports = { createApp, isIdList };
