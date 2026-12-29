-- Players have no email and no password. Only a fingerprint of the access key is kept, never the key.
create table players (
  id uuid primary key default gen_random_uuid(),
  nickname text check (char_length(nickname) between 3 and 16),
  key_hash text not null unique,
  created_at timestamptz not null default now()
);

create table runs (
  -- Made by the game, so sending a run twice never stores it twice.
  id uuid primary key,
  player_id uuid not null references players on delete cascade,
  difficulty text not null check (difficulty in ('easy', 'normal', 'hard')),
  score integer not null check (score > 0),
  kills integer not null check (kills >= 0),
  wpm real not null check (wpm >= 0),
  accuracy real not null check (accuracy between 0 and 1),
  best_combo integer not null check (best_combo >= 0),
  tier smallint not null check (tier >= 1),
  duration real not null check (duration >= 0),
  missed jsonb not null default '{}',
  version text not null,
  played_at timestamptz not null,
  received_at timestamptz not null default now()
);

-- Personal bests, and how much someone sent today.
create index runs_of_player on runs (player_id, difficulty, score desc);
-- Leaderboards.
create index runs_by_score on runs (difficulty, score desc);

create table settings (
  player_id uuid primary key references players on delete cascade,
  chosen jsonb not null,
  updated_at timestamptz not null
);
