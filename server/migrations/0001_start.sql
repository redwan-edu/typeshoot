-- Who plays, what they played, and their settings. Every time is in milliseconds since 1970, as in the game.
create table players (
  id integer primary key,
  -- The account at Clerk.
  user_id text not null unique,
  nickname text check (length(nickname) between 3 and 16),
  created_at integer not null
) strict;

create table runs (
  -- Made by the game, so sending a run twice never stores it twice.
  id text primary key,
  player_id integer not null references players on delete cascade,
  difficulty text not null check (difficulty in ('easy', 'normal', 'hard')),
  score integer not null check (score > 0),
  kills integer not null check (kills >= 0),
  wpm real not null check (wpm >= 0),
  accuracy real not null check (accuracy between 0 and 1),
  best_combo integer not null check (best_combo >= 0),
  tier integer not null check (tier >= 1),
  duration real not null check (duration >= 0),
  missed text not null check (json_valid(missed)),
  version text not null,
  played_at integer not null,
  received_at integer not null
) strict, without rowid;

-- How much someone sent today.
create index runs_of_player on runs (player_id, received_at);

-- The best run of each player, for all time and for each week. D1 counts every row it has to read,
-- so a leaderboard must not have to look through all runs.
create table bests (
  player_id integer not null references players on delete cascade,
  difficulty text not null,
  -- The Monday on which the week began, or 0 for all time.
  since integer not null,
  run_id text not null,
  score integer not null,
  played_at integer not null,
  primary key (player_id, difficulty, since)
) strict, without rowid;

create index bests_by_score on bests (difficulty, since, score desc, played_at, player_id);

create table settings (
  player_id integer primary key references players on delete cascade,
  chosen text not null check (json_valid(chosen)),
  updated_at integer not null
) strict;
