package executor

import (
	"context"
	"errors"
	"testing"

	"atlas/internal/atlas"
)

func TestWorkloadsAreDeterministic(t *testing.T) {
	for _, kind := range []string{"compression", "hash", "sorting", "graph"} {
		t.Run(kind, func(t *testing.T) {
			job := atlas.Job{Kind: kind, Intensity: "medium", Seed: 42}
			first, err := Run(t.Context(), job, 0)
			if err != nil || len(first) != 64 {
				t.Fatalf("first result %q, error %v", first, err)
			}
			second, err := Run(t.Context(), job, 0)
			if err != nil || second != first {
				t.Fatalf("second result %q, error %v", second, err)
			}
		})
	}
}

func TestPacedWorkHonorsCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	_, err := Run(ctx, atlas.Job{Kind: "hash", Paced: true, Seed: 42}, 0)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("execute error = %v", err)
	}
}
