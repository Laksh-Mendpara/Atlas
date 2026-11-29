package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"

	"atlas/internal/atlas"
)

type client struct {
	base, token string
	http        http.Client
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	count := flag.Int("jobs", 100000, "number of jobs")
	kind := flag.String("kind", "hash", "workload type")
	intensity := flag.String("intensity", "medium", "workload intensity")
	commit := flag.String("commit", "", "source commit for the worker image")
	machine := flag.String("machine", "", "machine and container resource description")
	crash := flag.Bool("crash", false, "crash one worker during a paced recovery run")
	timeout := flag.Duration("timeout", 15*time.Minute, "overall measurement deadline")
	flag.Parse()
	if len(*commit) < 7 || *machine == "" {
		return fmt.Errorf("-commit and -machine are required")
	}
	submission := atlas.Submission{Kind: *kind, Intensity: *intensity, Count: *count}
	if *crash {
		submission.Preset = "benchmark-crash"
		if submission.Count > 500 {
			return fmt.Errorf("a recovery run supports at most 500 jobs")
		}
	}
	if !submission.Validate(true) {
		return fmt.Errorf("invalid workload")
	}
	client := client{base: os.Getenv("ATLAS_SERVER_URL"), token: os.Getenv("ATLAS_BENCHMARK_TOKEN"), http: http.Client{Timeout: 8 * time.Second}}
	if client.base == "" || client.token == "" {
		return fmt.Errorf("benchmark endpoint is not configured")
	}
	ctx, cancel := context.WithTimeout(context.Background(), *timeout)
	defer cancel()
	if err := client.waitForServer(ctx); err != nil {
		return err
	}
	var run struct {
		ID string `json:"id"`
	}
	if err := client.request(ctx, http.MethodPost, "/internal/benchmark/start", atlas.BenchmarkRequest{Submission: submission, Commit: *commit, Machine: *machine}, &run); err != nil {
		return err
	}
	query := url.Values{"commit": {*commit}, "machine": {*machine}}.Encode()
	path := "/internal/benchmark/" + run.ID
	ticker := time.NewTicker(300 * time.Millisecond)
	defer ticker.Stop()
	injected := false
	var result struct {
		Report atlas.Benchmark `json:"report"`
		State  atlas.Snapshot  `json:"state"`
	}
	for {
		if err := client.request(ctx, http.MethodGet, path+"?"+query, nil, &result); err != nil {
			return err
		}
		if *crash && !injected && result.State.Running > 0 {
			err := client.request(ctx, http.MethodPost, path+"/crash", nil, nil)
			injected = err == nil
		}
		if result.Report.Lost == 0 {
			if !result.Report.Valid() {
				return fmt.Errorf("the benchmark returned an invalid report")
			}
			output := json.NewEncoder(os.Stdout)
			output.SetIndent("", "  ")
			if err := output.Encode(result.Report); err != nil {
				return err
			}
			if result.Report.Failed > 0 || result.Report.DuplicateCommits > 0 ||
				(*crash && (!injected || result.Report.RecoveryMS == nil)) {
				return fmt.Errorf("benchmark did not satisfy its completion or crash recovery criteria")
			}
			return nil
		}
		select {
		case <-ctx.Done():
			output := json.NewEncoder(os.Stdout)
			output.SetIndent("", "  ")
			_ = output.Encode(result.Report)
			return ctx.Err()
		case <-ticker.C:
		}
	}
}

func (client client) waitForServer(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	retry := time.NewTicker(500 * time.Millisecond)
	defer retry.Stop()
	for {
		err := client.request(ctx, http.MethodGet, "/internal/scaling/shared", nil, nil)
		if err == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("waiting for the benchmark API: %w", err)
		case <-retry.C:
		}
	}
}

func (client client) request(ctx context.Context, method, path string, payload, target any) error {
	var body io.Reader
	if payload != nil {
		data, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		body = bytes.NewReader(data)
	}
	request, err := http.NewRequestWithContext(ctx, method, client.base+path, body)
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+client.token)
	request.Header.Set("Content-Type", "application/json")
	response, err := client.http.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode >= 300 {
		message, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return fmt.Errorf("%s %s returned %d %s", method, path, response.StatusCode, message)
	}
	if target == nil {
		return nil
	}
	return json.NewDecoder(response.Body).Decode(target)
}
