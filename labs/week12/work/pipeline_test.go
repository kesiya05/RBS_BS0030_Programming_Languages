package main

import (
	"context"
	"errors"
	"reflect"
	"runtime"
	"testing"
	"time"
)

func seq(n int) []int {
	s := make([]int, n)
	for i := range s {
		s[i] = i - n/2
	}
	return s
}

// run executes fn with a generous timeout; a hang fails the test (no Sleep sync).
func run(t *testing.T, fn func()) {
	t.Helper()
	done := make(chan struct{})
	go func() { fn(); close(done) }()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("timeout: probable deadlock")
	}
}

func check(t *testing.T, in []int, workers, buf int) {
	t.Helper()
	run(t, func() {
		wantO, wantS := sequentialSquares(in)
		o, s, err := Squares(context.Background(), in, workers, buf)
		if err != nil || !reflect.DeepEqual(o, wantO) || s != wantS {
			t.Errorf("workers=%d buf=%d: got %v %d %v", workers, buf, o, s, err)
		}
	})
}

func TestBasicThreeWorkers(t *testing.T) { check(t, []int{1, 2, 3, 4}, 3, 2) }

func TestEmpty(t *testing.T) {
	check(t, []int{}, 3, 2)
	run(t, func() {
		o, s, err := Squares(context.Background(), nil, 2, 0)
		if err != nil || len(o) != 0 || s != 0 {
			t.Errorf("empty contract: %v %d %v", o, s, err)
		}
	})
}

func TestOneWorkerSmallBuffer1000(t *testing.T) { check(t, seq(1000), 1, 2) }
func TestFourWorkers1000(t *testing.T)          { check(t, seq(1000), 4, 8) }
func TestUnbufferedChannels(t *testing.T)       { check(t, seq(50), 3, 0) }

func TestZeroWorkers(t *testing.T) {
	_, _, err := Squares(context.Background(), []int{1}, 0, 1)
	if !errors.Is(err, ErrInvalidWorkers) {
		t.Fatalf("want ErrInvalidWorkers, got %v", err)
	}
}

func TestParentAlreadyCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	before := runtime.NumGoroutine()
	run(t, func() {
		o, s, err := Squares(ctx, seq(100), 3, 2)
		if !errors.Is(err, context.Canceled) || o != nil || s != 0 {
			t.Errorf("got %v %d %v", o, s, err)
		}
	})
	if runtime.NumGoroutine() > before+1 {
		t.Errorf("goroutine leak")
	}
}

func TestCancelWhileActive(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	started := make(chan struct{}, 1000)
	release := make(chan struct{})
	f := func(n int) int { // blocks until released: work is "active"
		started <- struct{}{}
		<-release
		return n * n
	}
	before := runtime.NumGoroutine()
	errc := make(chan error, 1)
	go func() {
		_, _, err := squaresWith(ctx, seq(1000), 3, 2, f)
		errc <- err
	}()
	<-started // at least one worker is mid-job
	cancel()
	close(release) // let blocked workers finish their current item
	select {
	case err := <-errc:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("want Canceled, got %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("timeout: shutdown did not complete")
	}
	// all pipeline goroutines must have exited
	deadline := time.After(5 * time.Second)
	for runtime.NumGoroutine() > before+1 {
		select {
		case <-deadline:
			t.Fatalf("goroutines leaked: %d > %d", runtime.NumGoroutine(), before)
		default:
			runtime.Gosched()
		}
	}
}
