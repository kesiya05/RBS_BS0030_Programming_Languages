'use strict';
const { EventEmitter } = require('node:events');
const { allowed } = require('./lending.cjs');
function createLendingBus() {
  const bus = new EventEmitter();
  const history = [];
  function decide(request) {
    history.push({ kind: 'decision', permitted: allowed(request.active, request.limit) });
  }
  function audit(request) {
    history.push({ kind: 'audit', memberId: request.memberId });
  }
  // Registration order = execution order: decision first, then audit.
  bus.on('borrow-request', decide);
  bus.on('borrow-request', audit);
  return {
    bus, history, decide, audit,
    // removeListener needs the SAME function references used in on().
    dispose() {
      bus.removeListener('borrow-request', decide);
      bus.removeListener('borrow-request', audit);
    }
  };
}
module.exports = { createLendingBus };
