// BS0030 Week 12 / A6 - bounded, cancellable worker-pool pipeline.
package main

import (
	"context"
	"errors"
	"sync"
)

// ErrInvalidWorkers is returned when workers < 1.
var ErrInvalidWorkers = errors.New("worker count must be positive")

type job struct{ idx, val int }
type result struct{ idx, val int }

func sequentialSquares(values []int) ([]int, int) {
	out := make([]int, len(values))
	total := 0
	for i, n := range values {
		out[i] = n * n
		total += out[i]
	}
	return out, total
}

func worker(ctx context.Context, f func(int) int, jobs <-chan job,
	results chan<- result, wg *sync.WaitGroup) {
	defer wg.Done()
	for {
		select {
		case <-ctx.Done():
			return
		case j, ok := <-jobs:
			if !ok {
				return
			}
			select {
			case <-ctx.Done():
				return
			case results <- result{j.idx, f(j.val)}:
			}
		}
	}
}

// Squares computes squares with a fixed pool of `workers` goroutines and
// bounded channels of capacity `buf`. It returns values in input order.
//
// Cancellation contract: if ctx is cancelled before all work finished, ALL
// goroutines are shut down before Squares returns, and it returns
// (nil, 0, ctx.Err()). Partial results are discarded, never returned.
func Squares(ctx context.Context, values []int, workers, buf int) ([]int, int, error) {
	return squaresWith(ctx, values, workers, buf, func(n int) int { return n * n })
}

func squaresWith(ctx context.Context, values []int, workers, buf int, f func(int) int) ([]int, int, error) {
	if workers < 1 {
		return nil, 0, ErrInvalidWorkers
	}
	if buf < 0 {
		buf = 0
	}
	if err := ctx.Err(); err != nil { // parent already cancelled
		return nil, 0, err
	}
	jobs := make(chan job, buf)
	results := make(chan result, buf)

	// Producer: sole sender on jobs, therefore sole closer of jobs.
	var prod sync.WaitGroup
	prod.Add(1)
	go func() {
		defer prod.Done()
		defer close(jobs)
		for i, v := range values {
			select {
			case <-ctx.Done():
				return
			case jobs <- job{i, v}:
			}
		}
	}()

	// Workers.
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go worker(ctx, f, jobs, results, &wg)
	}

	// Coordinator: the ONLY closer of results; closes after all workers exit.
	go func() {
		wg.Wait()
		close(results)
	}()

	// Collector (this goroutine): sole owner of out and total.
	out := make([]int, len(values))
	total, got := 0, 0
	for r := range results { // ends when coordinator closes results
		out[r.idx] = r.val
		total += r.val
		got++
	}
	prod.Wait() // producer has fully exited too

	if got != len(values) {
		if err := ctx.Err(); err != nil {
			return nil, 0, err
		}
	}
	return out, total, nil
}
