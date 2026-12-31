-- Optional 1200x630 picture for the store's link preview (WhatsApp, Threads, Facebook...).
-- Null means the preview uses the store's logo card, as before.
alter table public.storefronts add column if not exists share_image_url text;
grant select (share_image_url) on public.storefronts to anon, authenticated;
