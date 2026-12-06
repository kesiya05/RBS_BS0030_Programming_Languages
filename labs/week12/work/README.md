# Week 12 - A6: Concurrent pipeline in Go

Run (from this folder):

    go test -race ./...        # all tests pass, race detector clean
    go run -race .             # demonstration

## What I built
`Squares(ctx, values, workers, buf)` is a fixed pool of `workers` goroutines. A producer feeds a `jobs` channel and workers send indexed results on a `results` channel. Both channels have capacity `buf`. A single coordinator closes `results`, and the caller collects. It returns the squares in input order plus their sum. `workers < 1` returns `ErrInvalidWorkers`.

## Tests (pipeline_test.go)
| Case | Test |
|---|---|
| `[1,2,3,4]`, 3 workers, compared with sequential baseline | TestBasicThreeWorkers |
| Empty slice (returns empty slice, 0, nil error; no hang) | TestEmpty |
| 1000 values, 1 worker, buffer 2 | TestOneWorkerSmallBuffer1000 |
| 1000 values, 4 workers, indexed results | TestFourWorkers1000 |
| Unbuffered channels | TestUnbufferedChannels |
| 0 workers returns an explicit error | TestZeroWorkers |
| Parent context already cancelled, no goroutine leak | TestParentAlreadyCancelled |
| Cancel while workers are mid-job, full shutdown | TestCancelWhileActive |

Every run is guarded by a 10 s timeout, and no test uses `time.Sleep` to coordinate. The last test blocks workers on a channel (not a sleep), cancels, then releases them, and checks that every goroutine exits. Command and outcome: `go test -race -count=3 ./...` printed `ok`.

## Design explanation
- **Who closes what:** the producer is the only sender on `jobs`, so it closes `jobs` (deferred) whether it finishes or is cancelled. The coordinator goroutine closes `results`, but only after `wg.Wait()` says every worker has returned, so nothing can send on a closed channel.
- **Who waits:** the coordinator waits on the workers. The collector waits for `results` to close and then also waits for the producer (`prod.Wait()`), so `Squares` never returns while one of its goroutines is still running.
- **Collector exiting early:** the collector only stops when `results` is closed. It never abandons the channel, so workers can never block forever on a send. Every send in the producer and in the workers also has a `ctx.Done()` branch, so cancellation unblocks any blocking edge.
- **Cancellation behaviour:** a cancelled run returns `(nil, 0, ctx.Err())`. Partial results are discarded, never returned, so callers can't mistake them for a complete answer. If the work finished before the cancel was noticed, the full result is returned.
- **Messages:** jobs and results are small value structs (`int` index and value), so there is no shared backing array.
- **Ordering:** results arrive in nondeterministic order, and the index in each message puts them back in input order.
- **Race vs deadlock:** a race-free run does not prove deadlock freedom. The timeout-guarded tests and the 1-worker / buffer-2 / 1000-item test cover the "wait before drain" deadlock.
- **Sequential vs concurrent:** squaring an int costs less than the channel hand-offs, so the concurrent version is not faster here. The pattern pays off when each item involves real work or waiting (I/O). It also adds cost: more code, a lifecycle to get right, and cancellation to handle. Speedup is not required.
