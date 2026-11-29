CREATE TABLE users (
    id text PRIMARY KEY,
    display_name text NOT NULL,
    github_id bigint UNIQUE
);
CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users(id),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '7 days'
);
CREATE TABLE experiments (
    id text PRIMARY KEY,
    owner_id text REFERENCES users(id),
    pool text NOT NULL CHECK (pool IN ('shared', 'personal')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO experiments(id, pool) VALUES ('shared', 'shared');

CREATE TABLE runs (
    id text PRIMARY KEY,
    experiment_id text NOT NULL REFERENCES experiments(id),
    submitted integer NOT NULL DEFAULT 0,
    benchmark boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX runs_by_experiment ON runs (experiment_id, created_at DESC);
CREATE TABLE pools (
    name text PRIMARY KEY,
    run_id text REFERENCES runs(id)
);
INSERT INTO pools(name) VALUES ('shared'), ('personal');

CREATE TABLE workers (
    id text PRIMARY KEY,
    pool text NOT NULL REFERENCES pools(name),
    pod_name text NOT NULL,
    pod_uid text NOT NULL,
    capacity int NOT NULL CHECK (capacity BETWEEN 1 AND 4),
    state text NOT NULL CHECK (state IN ('STARTING', 'READY', 'DRAINING', 'DEAD')),
    heartbeat_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX workers_by_pool ON workers (pool, state);
CREATE TABLE jobs (
    id text PRIMARY KEY,
    run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    kind text NOT NULL,
    intensity text NOT NULL,
    seed bigint NOT NULL,
    paced boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
    epoch int NOT NULL DEFAULT 0,
    worker_id text REFERENCES workers(id),
    lease_until timestamptz,
    attempt_deadline timestamptz,
    submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    first_claimed_at timestamptz,
    finished_at timestamptz,
    trace_context text NOT NULL DEFAULT '',
    result text
);
CREATE INDEX jobs_queued ON jobs (run_id, submitted_at, id) WHERE status = 'queued';
CREATE INDEX jobs_running_by_deadline ON jobs (lease_until) WHERE status = 'running';
CREATE INDEX jobs_running_by_worker ON jobs (worker_id) WHERE status = 'running';
CREATE INDEX jobs_by_run ON jobs (run_id, status, finished_at);
CREATE TABLE job_attempts (
    job_id text NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    epoch int NOT NULL,
    worker_id text NOT NULL REFERENCES workers(id),
    status text NOT NULL DEFAULT 'running',
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    finished_at timestamptz,
    PRIMARY KEY (job_id, epoch)
);
CREATE UNIQUE INDEX one_accepted_attempt ON job_attempts (job_id) WHERE status = 'completed';
CREATE TABLE events (
    experiment_id text NOT NULL REFERENCES experiments(id),
    cursor bigint NOT NULL,
    run_id text REFERENCES runs(id),
    actor text NOT NULL,
    kind text NOT NULL,
    resource text NOT NULL,
    message text NOT NULL,
    trace_id text NOT NULL DEFAULT '',
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (experiment_id, cursor)
);
CREATE INDEX events_by_trace ON events (experiment_id, trace_id) WHERE trace_id <> '';
CREATE TABLE event_cursors (
    experiment_id text PRIMARY KEY REFERENCES experiments(id),
    cursor bigint NOT NULL
);
CREATE TABLE fault_commands (
    id text PRIMARY KEY,
    run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    worker_id text NOT NULL REFERENCES workers(id),
    kind text NOT NULL CHECK (kind IN ('crash', 'slow')),
    expires_at timestamptz NOT NULL,
    delivered_at timestamptz,
    first_reclaimed_at timestamptz,
    UNIQUE (run_id, kind)
);
CREATE TABLE idempotency_keys (
    user_id text NOT NULL REFERENCES users(id),
    experiment_id text NOT NULL REFERENCES experiments(id),
    key text NOT NULL,
    fingerprint text NOT NULL,
    resource_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, experiment_id, key)
);
CREATE TABLE action_limits (
    subject text NOT NULL,
    action text NOT NULL,
    window_start timestamptz NOT NULL,
    requests integer NOT NULL,
    PRIMARY KEY(subject, action, window_start)
);
CREATE TABLE benchmark_runs (
    id text PRIMARY KEY,
    report jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
