'use strict';
const { lookup: localLookup } = require('../fixtures/lookup.cjs');

// runs lookup(id) for every id, with at most `limit` running at the same time.
// returns results in INPUT order, each one {status:'fulfilled', value} or
// {status:'rejected', reason}, so one bad id doesn't throw away the others.
// if the signal aborts: no new lookups start, the ones already running get the
// signal and we wait for them to finish, then the whole batch rejects.
async function batch(ids, limit = 2, { lookup = localLookup, signal } = {}) {
  if (!Array.isArray(ids)) throw new TypeError('ids must be an array');
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('limit must be a positive integer');
  if (signal?.aborted) throw new Error('batch aborted');

  const results = new Array(ids.length);
  let next = 0;  // index of the next id to start, shared by the workers

  // a worker takes the next index, waits for that lookup, then takes another one.
  // JS runs one callback at a time, so next++ can't be taken by two workers at once.
  async function worker() {
    while (next < ids.length && !signal?.aborted) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await lookup(ids[i], { signal }) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  }

  // limit workers = at most limit lookups active. empty input starts 0 workers.
  const workers = [];
  for (let w = 0; w < Math.min(limit, ids.length); w++) workers.push(worker());
  await Promise.all(workers);  // workers never reject, every error is stored in results

  if (signal?.aborted) throw new Error('batch aborted');
  return results;
}

module.exports = { batch };
