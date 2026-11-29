package executor

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"math/rand/v2"
	"slices"
	"time"

	"atlas/internal/atlas"
)

// Run produces a compact digest of a fixed operation over seeded synthetic input.
func Run(ctx context.Context, job atlas.Job, delay time.Duration) (string, error) {
	size := 4_096
	switch job.Intensity {
	case "medium":
		size *= 4
	case "high":
		size *= 16
	}
	started := time.Now()
	random := rand.New(rand.NewPCG(uint64(job.Seed), 42))
	data := make([]byte, size)
	for index := range data {
		data[index] = byte(random.Uint64() & 63)
	}
	var output []byte
	switch job.Kind {
	case "hash":
		sum := sha256.Sum256(data)
		for range size / 128 {
			sum = sha256.Sum256(sum[:])
		}
		output = sum[:]
	case "compression":
		var buffer bytes.Buffer
		writer, err := gzip.NewWriterLevel(&buffer, gzip.BestSpeed)
		if err != nil {
			return "", err
		}
		if _, err = writer.Write(data); err != nil {
			return "", err
		}
		if err = writer.Close(); err != nil {
			return "", err
		}
		output = buffer.Bytes()
	case "sorting":
		slices.Sort(data)
		output = data
	case "graph":
		nodes := size / 8
		edges := make([][3]int, nodes)
		for index := range edges {
			edges[index] = [3]int{random.IntN(nodes), random.IntN(nodes), random.IntN(nodes)}
		}
		visited := make([]bool, nodes)
		queue := []int{0}
		visited[0] = true
		for index := 0; index < len(queue); index++ {
			for _, vertex := range edges[queue[index]] {
				if !visited[vertex] {
					visited[vertex] = true
					queue = append(queue, vertex)
				}
			}
		}
		output = binary.BigEndian.AppendUint64(nil, uint64(len(queue)))
	default:
		return "", errors.New("unknown workload")
	}
	if job.Paced {
		minimum := 2 * time.Second
		if job.Kind == "graph" {
			minimum = 5 * time.Second
		}
		delay += max(0, minimum-time.Since(started))
	}
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return "", ctx.Err()
	case <-timer.C:
	}
	sum := sha256.Sum256(output)
	return hex.EncodeToString(sum[:]), nil
}
