# Week 14 - async lookups and A7 completion

Files in labs/week14/work:
- batch.cjs - batch(ids, limit, { lookup, signal }), at most 2 lookups at once, results in input order, cancellation with AbortController
- app.cjs - the week 13 event shell plus a 'lookup-books' event that runs batch()
- app.test.cjs - my integration tests for the event shell
- types.ts - typescript guard for the lookup payload (unknown data checked at runtime)
- output.txt - what all the commands below printed

The week 13 baseline is unchanged in labs/week13/work. app.cjs reuses its createLendingBus (decide + audit listeners) and the pure allowed() function.

Commands, from the repo root:

    node labs/week14/work/app.cjs
    node --unhandled-rejections=strict --test labs/week14/tests/batch.test.cjs
    node --unhandled-rejections=strict --test labs/week14/work/app.test.cjs
    node labs/week14/examples/event-async-demo.cjs
    npx --yes --package typescript@5.9.3 tsc labs/week14/work/types.ts --strict --target ES2022 --module commonjs --outDir /tmp/week14-ts
    node /tmp/week14-ts/types.js

Course tests: 3 pass (I went with cancellation, so the abort test runs and isn't skipped). My tests: 6 pass. No unhandled rejections with --unhandled-rejections=strict.

## What app.cjs prints

    {"kind":"results","found":["Book 1","Book 2","Book 4"],"failed":[{"id":-3,"error":"invalid id"}]}
    {"kind":"results","found":[],"failed":[]}
    {"kind":"rejected-input","value":"not a list"}
    {"kind":"cancelled","ids":[10,11,12],"reason":"batch aborted"}
    {"kind":"results","found":["Book 20"],"failed":[]}
    lookup-books listeners: 0
    borrow-request listeners: 0

That's a mixed valid/invalid search, an empty one, a bad payload, an old search cancelled by a newer one, and then cleanup.

## Evidence matrix

| Case | Where it's shown |
|---|---|
| Empty ids | batch test 1, my test 1, app output line 2: [] and no hang |
| Valid ids | app output line 1, my test 1 |
| Invalid and mixed ids | -3 and -2 come back as rejected rows, the other ids still succeed, no unhandled rejection |
| Reversed completion order | batch test 2 releases -1 before 3 and the remaining ones in reverse, results still match input order |
| More than two ids | batch test 2 checks peak == 2, my test 3 sees only [1, 2] started out of [1, 2, 3] |
| Abort | batch test 3 and my tests 3, 4 and 6: active goes back to 0 and nothing new starts after abort |
| Event lifecycle | my tests 4 and 5: listener counts 1 and 2 before dispose, 0 after, a second app doesn't add duplicates |

## How batch works

I start min(limit, ids.length) workers. Each worker loops: take the next index (next++), await that lookup, save the result at that index, and repeat until there are no ids left. So there are never more than 2 lookups running, and as soon as one finishes the same worker starts the next one (a pool, not fixed batches of 2, so a slow lookup doesn't hold up a whole batch). Empty input starts 0 workers and returns [] right away.

Input order: lookups can finish in any order (the test finishes -1 before 3), but every result is written to results[i] using the index the worker took, so the output lines up with the input. The order of completion doesn't matter.

Failures: each lookup is wrapped in try/catch and stored as {status:'rejected', reason}, the same shape Promise.allSettled uses. A worker never rejects, so Promise.all(workers) only waits, and one invalid id doesn't stop the others. Nothing is left as a promise that nobody catches.

next++ is safe without a lock because JS runs one piece of code at a time. Two workers can't be in the middle of next++ at the same moment, unlike goroutines in week 11.

## Cancellation

I chose AbortController over freshness. The signal is passed into every lookup. When it aborts:
- the fixture's own abort listener rejects the running lookups and clears their timer and listener
- the worker loops check signal.aborted and don't take new ids
- batch still awaits the workers, so it only rejects after the started work has settled, and active is 0 when it does

In the app each 'lookup-books' event aborts the previous search before starting a new one, so an old, slow search can't overwrite newer results. The old one shows up as "cancelled" instead of displaying stale books. A timeout alone wouldn't do this, because the old lookup would still finish later and could still write its result.

## Event shell and cleanup

onLookup is a named function, so dispose() can remove that exact reference (same reason as decide and audit in week 13). dispose() removes it, aborts any running search, calls the week 13 dispose() for decide and audit, and then awaits all running tasks. After that, every listener count is 0, and emitting again does nothing. app.idle() returns a promise for all started searches, so main() awaits everything it started before printing.

The listener itself is synchronous. It checks the payload with isIdList, starts the async work and stores the promise. runSearch has its own try/catch, so the promise never rejects and nothing escapes as an unhandled rejection.

## Typed payload

types.ts has isLookupRequest(value: unknown). It checks for an object, that ids is an array of safe integers, and that limit is 1 or 2. Valid and empty-ids input are accepted. A string id, a fractional id, limit 3, missing ids and null are rejected. After the guard, the compiler knows raw.ids is number[]. Outcome<T> is a union of fulfilled and rejected, so describe() has to handle both, and value can only be used in the fulfilled case. The type annotation itself doesn't check anything at runtime. That's why JSON from outside goes through the guard.

## Comparing three paradigms on the same lending domain

- Kotlin OOP (week 9/10): the loan count lives inside an Account object with a private setter, and every change goes through borrow/returnOne. The compiler makes me handle Granted and Rejected. State is mutable but hidden, and everything happens in order, one call after another.
- Go concurrency (week 11/12): goroutines really can run at the same time, so shared data needs one owner (the collector) or a mutex. Bounding work means a fixed number of worker goroutines reading from a channel, and cancellation uses context.
- Node event loop (week 13/14): one thread, so there are no data races inside a handler, but the control flow is inverted: the bus and the promises decide when my code runs. Overlap comes from waiting on I/O, not from running in parallel. The worker pool idea is the same as in Go (a fixed number of workers pulling the next job), but here it's 2 async functions instead of goroutines, and the shared next index needs no lock. Cancellation is AbortController instead of context.

The pure part is the same in all three: allowed(active, limit) in JS and the limit check in Kotlin are plain functions that are easy to test. The paradigm only changes the shell around them.
