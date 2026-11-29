ALTER TABLE fault_commands DROP CONSTRAINT fault_commands_run_id_kind_key;
ALTER TABLE fault_commands ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp();
UPDATE fault_commands SET created_at = expires_at - CASE kind
    WHEN 'crash' THEN interval '5 seconds' ELSE interval '20 seconds' END;
CREATE UNIQUE INDEX one_slowdown_per_run ON fault_commands (run_id) WHERE kind = 'slow';
CREATE INDEX fault_commands_by_run ON fault_commands (run_id, kind, created_at DESC);

ALTER TABLE job_attempts ADD COLUMN crash_id text REFERENCES fault_commands(id) ON DELETE SET NULL;
-- Older runs had a single crash. Recover the attribution for attempts that
-- already expired and were still active when that worker received the command.
UPDATE job_attempts a SET crash_id = f.id
FROM jobs j, fault_commands f
WHERE a.job_id = j.id AND j.run_id = f.run_id AND f.kind = 'crash'
    AND a.worker_id = f.worker_id AND a.status = 'expired'
    AND a.started_at <= f.delivered_at AND a.finished_at >= f.delivered_at
    AND a.finished_at <= f.delivered_at + interval '10 seconds';
