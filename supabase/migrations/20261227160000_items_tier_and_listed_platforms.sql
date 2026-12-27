-- Cross-listing kit: each item's tier and the marketplaces it's listed on.
-- listed_platforms maps a platform id to the day it was ticked, e.g. {"carousell": "2026-12-27"}.
-- Visitors (anon) only see the columns granted to them one by one, so these stay private to the owner.
alter table public.items add column if not exists tier text check (tier in ('A', 'B', 'C'));
alter table public.items add column if not exists listed_platforms jsonb not null default '{}'::jsonb;
