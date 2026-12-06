package main

import (
	"context"
	"fmt"
)

func main() {
	out, total, err := Squares(context.Background(), []int{1, 2, 3, 4}, 3, 2)
	fmt.Println(out, total, err) // [1 4 9 16] 30 <nil>
	_, _, err = Squares(context.Background(), []int{1}, 0, 2)
	fmt.Println("0 workers:", err)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, _, err = Squares(ctx, []int{1, 2, 3}, 2, 1)
	fmt.Println("cancelled:", err)
}
