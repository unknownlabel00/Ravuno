-- Cost per piece from purchases, and monthly bills. Additive only: nothing is dropped or rewritten.
-- Undo: unlink every item first (select public.unlink_items(array_agg(id)) from public.items where cost_linked_at is not null;)
-- then the new columns, functions and the monthly_costs table can be dropped without touching anything that was there before.

-- purchases: how many pieces the buy was, what the inbound parcel cost, and which stock buy a laundry row belongs to
alter table public.purchases add column if not exists pieces integer check (pieces is null or pieces > 0);
alter table public.purchases add column if not exists parcel_rm numeric check (parcel_rm is null or parcel_rm >= 0);
alter table public.purchases add column if not exists for_purchase_id uuid references public.purchases(id) on delete set null;
create index if not exists purchases_for_purchase_id_idx on public.purchases(for_purchase_id);

-- items: the purchase a piece came from, and the cost it had before it was linked (so unlinking puts it back)
-- cost_linked_at not null = this item's cost comes from its purchase and cost_before_link holds the old one
alter table public.items add column if not exists purchase_id uuid references public.purchases(id) on delete set null;
alter table public.items add column if not exists cost_before_link numeric;
alter table public.items add column if not exists cost_linked_at timestamptz;
create index if not exists items_purchase_id_idx on public.items(purchase_id);

-- cost per piece = (purchase price + parcel + laundry rows linked to it) / stated pieces, 2 decimals
create or replace function public.purchase_piece_cost(p_purchase uuid) returns numeric
language sql stable security invoker set search_path = public as $$
  select case when p.pieces > 0 then round(
    (coalesce(p.cost, 0) + coalesce(p.parcel_rm, 0)
      + coalesce((select sum(coalesce(l.cost, 0)) from public.purchases l where l.for_purchase_id = p.id), 0)) / p.pieces, 2) end
  from public.purchases p where p.id = p_purchase;
$$;

-- link items to a purchase: their cost becomes the purchase's cost per piece; the first old cost is kept
create or replace function public.link_items_to_purchase(p_purchase uuid, p_items uuid[]) returns setof public.items
language plpgsql security invoker set search_path = public as $$
declare c numeric;
begin
  c := public.purchase_piece_cost(p_purchase);
  if c is null then raise exception 'Set how many pieces this purchase had first'; end if;
  return query
    update public.items i set
      cost_before_link = case when i.cost_linked_at is null then i.cost else i.cost_before_link end,
      cost_linked_at = coalesce(i.cost_linked_at, now()),
      purchase_id = p_purchase,
      cost = c
    where i.id = any(p_items)
    returning i.*;
end $$;

-- unlink: cost goes back to exactly what it was before the first link
create or replace function public.unlink_items(p_items uuid[]) returns setof public.items
language sql security invoker set search_path = public as $$
  update public.items i set cost = i.cost_before_link, purchase_id = null, cost_before_link = null, cost_linked_at = null
  where i.id = any(p_items) and i.cost_linked_at is not null
  returning i.*;
$$;

-- after pieces, parcel or laundry change on a purchase: give its linked items the new cost per piece
create or replace function public.recost_purchase(p_purchase uuid) returns setof public.items
language plpgsql security invoker set search_path = public as $$
declare c numeric;
begin
  c := public.purchase_piece_cost(p_purchase);
  if c is null then return; end if;
  return query update public.items i set cost = c where i.purchase_id = p_purchase and i.cost_linked_at is not null and i.cost is distinct from c returning i.*;
end $$;

revoke all on function public.purchase_piece_cost(uuid), public.link_items_to_purchase(uuid, uuid[]), public.unlink_items(uuid[]), public.recost_purchase(uuid) from public, anon;
grant execute on function public.purchase_piece_cost(uuid), public.link_items_to_purchase(uuid, uuid[]), public.unlink_items(uuid[]), public.recost_purchase(uuid) to authenticated;

-- monthly bills (Supabase, Netlify, ...). Kept apart from item cost on purpose.
create table if not exists public.monthly_costs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  rm_per_month numeric not null check (rm_per_month >= 0),
  starts_on date not null default current_date,
  ends_on date,
  created_at timestamptz not null default now()
);
alter table public.monthly_costs enable row level security;
drop policy if exists "Users manage their own monthly costs" on public.monthly_costs;
create policy "Users manage their own monthly costs" on public.monthly_costs for all to authenticated
  using (((select auth.uid()) = user_id) and (select public.is_admin()))
  with check (((select auth.uid()) = user_id) and (select public.is_admin()));
revoke all on public.monthly_costs from anon;
grant select, insert, update, delete on public.monthly_costs to authenticated;
