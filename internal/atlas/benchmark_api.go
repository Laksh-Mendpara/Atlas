package atlas

import (
	"crypto/subtle"
	"net/http"
	"strings"
)

var benchmarkActor = Actor{ID: "atlas-benchmark", Name: "BENCHMARK"}

type BenchmarkRequest struct {
	Submission Submission `json:"submission"`
	Commit     string     `json:"commit"`
	Machine    string     `json:"machine"`
}

func (api *API) benchmarkAuthorized(w http.ResponseWriter, r *http.Request) bool {
	if api.BenchmarkToken != "" && subtle.ConstantTimeCompare([]byte("Bearer "+api.BenchmarkToken), []byte(r.Header.Get("Authorization"))) == 1 {
		return true
	}
	w.WriteHeader(http.StatusUnauthorized)
	return false
}

func (api *API) benchmarkStart(w http.ResponseWriter, r *http.Request) {
	if !api.benchmarkAuthorized(w, r) {
		return
	}
	var request BenchmarkRequest
	if !decode(w, r, &request) {
		return
	}
	if !request.Submission.Validate(true) {
		fail(w, ErrInvalid)
		return
	}
	_, err := api.Store.DB.Exec(r.Context(), "INSERT INTO users(id,display_name) VALUES($1,$2) ON CONFLICT(id) DO NOTHING", benchmarkActor.ID, benchmarkActor.Name)
	if err != nil {
		fail(w, err)
		return
	}
	id, err := api.Store.Submit(r.Context(), benchmarkActor, "shared", NewID(), "", "", request.Submission, true)
	respond(w, http.StatusAccepted, map[string]string{"id": id}, err)
}

func (api *API) benchmarkState(w http.ResponseWriter, r *http.Request) {
	if !api.benchmarkAuthorized(w, r) {
		return
	}
	state, err := api.Store.Snapshot(r.Context(), "shared", benchmarkActor)
	if err != nil {
		fail(w, err)
		return
	}
	if state.RunID != r.PathValue("id") {
		fail(w, ErrMissing)
		return
	}
	state.Scale = api.Cluster.Scale("shared")
	result, err := api.Store.Measure(r.Context(), state.RunID, r.URL.Query().Get("commit"),
		r.URL.Query().Get("machine"), state.Scale.Desired)
	respond(w, http.StatusOK, map[string]any{"report": result, "state": state}, err)
}

func (api *API) benchmarkCrash(w http.ResponseWriter, r *http.Request) {
	if !api.benchmarkAuthorized(w, r) {
		return
	}
	state, err := api.Store.Snapshot(r.Context(), "shared", benchmarkActor)
	if err == nil && state.RunID != r.PathValue("id") {
		err = ErrMissing
	}
	if err != nil {
		fail(w, err)
		return
	}
	for _, worker := range state.Workers {
		if worker.Active > 0 && (worker.State == "READY" || worker.State == "BUSY") {
			id, err := api.Store.Fault(r.Context(), benchmarkActor, "shared", NewID(), state.RunID, worker.ID, "crash")
			respond(w, http.StatusAccepted, map[string]string{"id": id}, err)
			return
		}
	}
	fail(w, ErrConflict)
}

func bearer(header, secret string) bool {
	token, ok := strings.CutPrefix(header, "Bearer ")
	return ok && secret != "" && subtle.ConstantTimeCompare([]byte(token), []byte(secret)) == 1
}
