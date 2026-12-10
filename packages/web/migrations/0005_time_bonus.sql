-- A win now earns its move points plus a time bonus of 0 to 9. The stored score is the sum,
-- so the board still ranks on one number. The bonus is never stored on its own: it is the
-- score minus the move points (160 - 10 x moves), and the check below holds it to 0-9.
-- SQLite cannot change a CHECK in place, so both score tables are rebuilt with their rows.

PRAGMA defer_foreign_keys = on;

CREATE TABLE scores_next (
  day          TEXT NOT NULL,
  player_id    TEXT NOT NULL CHECK (length(player_id) = 36),
  puzzle_id    TEXT NOT NULL,
  score        INTEGER NOT NULL,
  moves        INTEGER NOT NULL CHECK (moves >= 1 AND moves <= 16),
  answer_json  TEXT NOT NULL CHECK (length(answer_json) BETWEEN 2 AND 1500),
  name         TEXT CHECK (name IS NULL OR (length(name) BETWEEN 1 AND 24)),
  created_at   INTEGER NOT NULL,
  user_id      TEXT CHECK (user_id IS NULL OR length(user_id) = 36),
  picture      TEXT CHECK (picture IS NULL OR length(picture) <= 512),
  PRIMARY KEY (day, player_id),
  CHECK (score BETWEEN 160 - 10 * moves AND 160 - 10 * moves + 9)
);

INSERT INTO scores_next (day, player_id, puzzle_id, score, moves, answer_json, name, created_at, user_id, picture)
  SELECT day, player_id, puzzle_id, score, moves, answer_json, name, created_at, user_id, picture FROM scores;

DROP TABLE scores;
ALTER TABLE scores_next RENAME TO scores;

CREATE INDEX scores_rank ON scores (day, score DESC, created_at ASC);
CREATE INDEX scores_user ON scores (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE account_scores_next (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  puzzle_id  TEXT NOT NULL,
  score      INTEGER NOT NULL,
  moves      INTEGER NOT NULL CHECK (moves >= 1 AND moves <= 16),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, puzzle_id),
  CHECK (score BETWEEN 160 - 10 * moves AND 160 - 10 * moves + 9)
);

INSERT INTO account_scores_next (user_id, day, puzzle_id, score, moves, updated_at)
  SELECT user_id, day, puzzle_id, score, moves, updated_at FROM account_scores;

DROP TABLE account_scores;
ALTER TABLE account_scores_next RENAME TO account_scores;

-- When each browser pressed Begin on the day's puzzle. The first press is kept, so starting
-- again later cannot reset the clock. Rows go with their day's scores.
CREATE TABLE starts (
  day        TEXT NOT NULL,
  player_id  TEXT NOT NULL CHECK (length(player_id) = 36),
  puzzle_id  TEXT NOT NULL CHECK (length(puzzle_id) BETWEEN 1 AND 64),
  started_at INTEGER NOT NULL,
  PRIMARY KEY (day, player_id, puzzle_id)
);
