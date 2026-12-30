-- A player belongs to an account of Neon Auth. Whoever deletes the account takes the player, the runs and the settings along.
alter table players drop column key_hash;
alter table players add column user_id uuid not null unique references neon_auth."user" (id) on delete cascade;
