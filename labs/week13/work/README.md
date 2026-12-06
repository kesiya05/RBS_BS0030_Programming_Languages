# Week 13 - Local event application (A7 baseline)

Run (from this folder):

    node --test lending.test.cjs
    node app.cjs
    npx --yes --package typescript@5.9.3 tsc types.ts --strict --target ES2022 --module commonjs --outDir /tmp/week13-ts
    node /tmp/week13-ts/types.js

## What I did
- `events.cjs`: registered the named handlers `decide` and then `audit` on `borrow-request`. `dispose()` removes those exact function references.
- `types.ts`: `isBorrowRequest(value: unknown)` checks for a non-null object, then checks each field with `Number.isSafeInteger`. `memberId`, `bookId` and `limit` must be positive, and `active` must be non-negative. It was tested with the valid fixture plus five invalid ones: string id, fractional active, zero limit, missing field and `null`. All were rejected, and the valid fixture was accepted.
- `lending.test.cjs`: imports point at my copies, and no assertion was weakened. I added two tests. Result: 5 pass, 0 fail.

## Observed output
`node app.cjs` prints a decision entry (`permitted: true`) followed by an audit entry (`memberId: 7`), then `listeners after cleanup: 0`.

## Explanation
- **Listener order:** Node calls listeners in the order they were registered, so decision runs before audit. `emit` is synchronous: it returns only after both listeners finish. Listeners do not become asynchronous just because they are events.
- **Cleanup:** `removeListener` compares function identity, so it only works with the same reference that was passed to `on`. An inline arrow function can't be removed later, and that is why `decide` and `audit` are named. After `dispose()`, `listenerCount` is 0 and a later emit adds nothing to the history.
- **Scheduling:** after the current synchronous code, the microtask queue runs first (promise callbacks, `queueMicrotask`), then timers (`setTimeout`) run. The order is sync, then microtask, then timer, which the test checks. A `try/catch` around `setTimeout(...)` only covers the registration. An exception thrown later inside the callback is not caught by it.
- **Pure core vs event shell:** `allowed(active, limit)` is a pure function with no I/O, so it is easy to test and reuse. The event bus holds mutable state (listeners and history). Keeping them separate means the business rule can be tested without the event machinery.
- **Why validate unknown data:** a TypeScript `value is BorrowRequest` annotation only tells the compiler what to assume. JSON from outside is checked at runtime, so the guard has to do the real validation.
- **Comparison with earlier paradigms:** in Go (Week 11/12) goroutines progress independently and coordinate through channels. In Node, one thread runs the callbacks one at a time, so there are no data races inside a handler, but the control flow is inverted: the bus decides when my code runs.
