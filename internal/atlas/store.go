package atlas

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	DB *pgxpool.Pool
}

func (store Store) Migrate(ctx context.Context, files fs.FS) error {
	connection, err := store.DB.Acquire(ctx)
	if err != nil {
		return err
	}
	defer connection.Release()
	if _, err = connection.Exec(ctx, "SELECT pg_advisory_lock(62829)"); err != nil {
		return err
	}
	defer connection.Exec(context.Background(), "SELECT pg_advisory_unlock(62829)")
	if _, err = connection.Exec(ctx, "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)"); err != nil {
		return err
	}
	entries, err := fs.Glob(files, "*.sql")
	if err != nil {
		return err
	}
	sort.Strings(entries)
	for _, name := range entries {
		tx, err := connection.Begin(ctx)
		if err != nil {
			return err
		}
		var exists bool
		err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE name=$1)", name).Scan(&exists)
		if err == nil && !exists {
			var script []byte
			script, err = fs.ReadFile(files, name)
			if err == nil {
				_, err = tx.Exec(ctx, string(script))
			}
			if err == nil {
				_, err = tx.Exec(ctx, "INSERT INTO schema_migrations(name) VALUES($1)", name)
			}
		}
		if err == nil {
			err = tx.Commit(ctx)
		}
		if err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("%s: %w", name, err)
		}
	}
	return nil
}

func digest(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

func (store Store) Session(ctx context.Context, token string) (Actor, error) {
	var actor Actor
	err := store.DB.QueryRow(ctx, `
		SELECT u.id, u.display_name FROM sessions s JOIN users u ON u.id=s.user_id
		WHERE s.token_hash=$1 AND s.expires_at>clock_timestamp()`, digest(token)).Scan(&actor.ID, &actor.Name)
	return actor, err
}

func (store Store) Guest(ctx context.Context) (Actor, string, error) {
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return Actor{}, "", err
	}
	defer tx.Rollback(ctx)
	id, token := NewID(), NewID()+NewID()
	actor := Actor{ID: id, Name: "guest-" + strings.ToUpper(id[:6])}
	if _, err = tx.Exec(ctx, "INSERT INTO users(id,display_name) VALUES($1,$2)", actor.ID, actor.Name); err != nil {
		return Actor{}, "", err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO sessions(token_hash,user_id) VALUES($1,$2)", digest(token), actor.ID); err != nil {
		return Actor{}, "", err
	}
	return actor, token, tx.Commit(ctx)
}

func (store Store) LinkGitHub(ctx context.Context, guest Actor, oldToken, name string, githubID int64) (string, error) {
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	id := guest.ID
	var existing string
	err = tx.QueryRow(ctx, "SELECT id FROM users WHERE github_id=$1 FOR UPDATE", githubID).Scan(&existing)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		_, err = tx.Exec(ctx, "UPDATE users SET display_name=$2,github_id=$3 WHERE id=$1 AND github_id IS NULL", id, name, githubID)
	case err == nil:
		id = existing
		_, err = tx.Exec(ctx, "UPDATE users SET display_name=$2 WHERE id=$1", id, name)
		if err == nil && guest.ID != existing {
			_, err = tx.Exec(ctx, `UPDATE experiments SET owner_id=$1 WHERE owner_id=$2
				AND EXISTS (SELECT 1 FROM users WHERE id=$2 AND github_id IS NULL)`, id, guest.ID)
		}
	}
	if err != nil {
		return "", err
	}
	token := NewID() + NewID()
	if _, err = tx.Exec(ctx, "DELETE FROM sessions WHERE token_hash=$1", digest(oldToken)); err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO sessions(token_hash,user_id) VALUES($1,$2)", digest(token), id); err != nil {
		return "", err
	}
	return token, tx.Commit(ctx)
}

func (store Store) CreateExperiment(ctx context.Context, actor Actor) (string, error) {
	id := NewID()
	_, err := store.DB.Exec(ctx, "INSERT INTO experiments(id,owner_id,pool) VALUES($1,$2,'personal')", id, actor.ID)
	return id, err
}

type querier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func experimentPool(ctx context.Context, db querier, id string, actor Actor) (string, error) {
	var pool string
	err := db.QueryRow(ctx, "SELECT pool FROM experiments WHERE id=$1 AND (owner_id IS NULL OR owner_id=$2)", id, actor.ID).Scan(&pool)
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrMissing
	}
	return pool, err
}

func addEvent(ctx context.Context, tx pgx.Tx, experiment string, event Event) error {
	_, err := tx.Exec(ctx, `
		WITH next AS (
			INSERT INTO event_cursors(experiment_id,cursor) VALUES($1,1)
			ON CONFLICT(experiment_id) DO UPDATE SET cursor=event_cursors.cursor+1 RETURNING cursor
		)
		INSERT INTO events(experiment_id,cursor,run_id,actor,kind,resource,message,trace_id)
		SELECT $1,next.cursor,nullif($2,''),$3,$4,$5,$6,$7 FROM next`,
		experiment, event.RunID, event.Actor, event.Kind, event.Resource, event.Message, event.TraceID)
	return err
}

func (store Store) Allow(ctx context.Context, subject, action string, limit int) (bool, error) {
	var count int
	err := store.DB.QueryRow(ctx, `
		INSERT INTO action_limits(subject,action,window_start,requests) VALUES($1,$2,date_trunc('minute',clock_timestamp()),1)
		ON CONFLICT(subject,action,window_start) DO UPDATE SET requests=action_limits.requests+1 RETURNING requests`,
		digest(subject), action).Scan(&count)
	return count <= limit, err
}

func (store Store) Prune(ctx context.Context) error {
	_, err := store.DB.Exec(ctx, `
		DELETE FROM sessions WHERE expires_at<clock_timestamp();
		DELETE FROM action_limits WHERE window_start<clock_timestamp()-interval '1 day';
		DELETE FROM idempotency_keys WHERE created_at<clock_timestamp()-interval '1 day';
		DELETE FROM events WHERE occurred_at<clock_timestamp()-interval '7 days';
		DELETE FROM runs WHERE created_at<clock_timestamp()-interval '7 days' AND id NOT IN (SELECT run_id FROM pools WHERE run_id IS NOT NULL)
		    AND NOT EXISTS (SELECT 1 FROM events WHERE run_id=runs.id)
		    AND NOT EXISTS (SELECT 1 FROM jobs WHERE run_id=runs.id AND status IN ('queued','running'))`)
	return err
}
