-- Instagram trial reels: shown to non-followers only until graduated in the app.
alter table public.social_posts add column if not exists ig_trial boolean not null default false;
