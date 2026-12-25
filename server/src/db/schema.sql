CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  team_a TEXT NOT NULL,
  team_b TEXT NOT NULL,
  max_overs INT NOT NULL DEFAULT 5,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'completed')),
  cycle_id INT NOT NULL DEFAULT 1,
  current_innings INT NOT NULL DEFAULT 1,
  current_over INT NOT NULL DEFAULT 1,
  last_seq INT NOT NULL DEFAULT 0,
  batting_team TEXT NOT NULL,
  bowling_team TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS balls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_id INT NOT NULL DEFAULT 1,
  seq INT NOT NULL,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  over_num INT NOT NULL,
  ball_in_over INT NOT NULL,
  batsman TEXT NOT NULL,
  non_striker TEXT NOT NULL,
  bowler TEXT NOT NULL,
  runs_batsman INT NOT NULL DEFAULT 0,
  runs_extras INT NOT NULL DEFAULT 0,
  extra_type TEXT NOT NULL DEFAULT 'none' CHECK (extra_type IN ('none', 'wide', 'noball', 'bye', 'legbye')),
  is_legal BOOLEAN NOT NULL DEFAULT TRUE,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type TEXT,
  dismissed_player TEXT,
  commentary TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq
  ON balls (match_id, seq ASC);

CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings_over
  ON balls (match_id, cycle_id, innings, over_num);

CREATE TABLE IF NOT EXISTS predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_id INT NOT NULL DEFAULT 1,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  innings INT NOT NULL,
  over_num INT NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points_awarded INT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (match_id, cycle_id, user_id, innings, over_num)
);

CREATE INDEX IF NOT EXISTS idx_predictions_leaderboard
  ON predictions (match_id, user_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created
  ON chat_messages (match_id, created_at DESC);

CREATE TABLE IF NOT EXISTS innings_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_id INT NOT NULL DEFAULT 1,
  innings INT NOT NULL,
  summary_text TEXT NOT NULL,
  highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (match_id, cycle_id, innings)
);
