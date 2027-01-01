-- comments holds the bubbles shown on the channel; original_comments keeps what the person wrote
alter table public.jb_recommendations add column original_comments jsonb;
