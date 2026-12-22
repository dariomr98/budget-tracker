-- Mandado: full schema for a new Supabase project. Paste it in the SQL Editor and run it once.
-- It is safe to run again: nothing is dropped and no data is changed.
--
-- Access model: clients never touch the tables directly. Every read and write goes through the
-- functions at the end, which take the household from the signed-in user, never from the client.

create sequence if not exists public.sync_seq;

-- ---------- Stores ----------
-- To add a store later: insert a row here and register its parser in js/parsers/index.js.
create table if not exists public.stores (
  id   text primary key,
  name text not null
);
insert into public.stores (id, name) values ('soriana', 'Soriana'), ('carnemart', 'Carne Mart')
  on conflict (id) do nothing;

-- ---------- Household ----------
create table if not exists public.households (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create table if not exists public.household_members (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  email        text not null,
  joined_at    timestamptz not null default now()
);
create table if not exists public.household_invites (
  email        text primary key check (email = lower(email)),
  household_id uuid not null references public.households (id) on delete cascade,
  created_at   timestamptz not null default now()
);

-- ---------- Synced tables ----------
-- Common columns:
--   edited_at  when the person made the edit (epoch ms). The latest one wins.
--   deleted    deletions travel as rows too, so they reach the other account.
--   seq        server order of arrival; each device asks for "everything after N".
create table if not exists public.settings (
  household_id uuid not null references public.households (id) on delete cascade,
  id uuid not null,
  first_day  int not null check (first_day between 1 and 15),
  second_day int not null check (second_day between 16 and 31),   -- 31 = last day of the month
  edited_at bigint not null, edited_by uuid, deleted boolean not null default false, seq bigint not null,
  primary key (household_id, id)
);

-- The budget in force for a fortnight is the latest row with start_date <= the fortnight's end.
create table if not exists public.budgets (
  household_id uuid not null references public.households (id) on delete cascade,
  id uuid not null,
  start_date date not null,
  amount numeric(12,2) not null check (amount >= 0),
  edited_at bigint not null, edited_by uuid, deleted boolean not null default false, seq bigint not null,
  primary key (household_id, id)
);

-- Catalog.
create table if not exists public.ingredients (
  household_id uuid not null references public.households (id) on delete cascade,
  id uuid not null,
  name text not null,
  unit text not null,                       -- usual unit: kg, pza
  edited_at bigint not null, edited_by uuid, deleted boolean not null default false, seq bigint not null,
  primary key (household_id, id)
);

-- A product as a store's ticket names it, and the ingredient it was matched to.
create table if not exists public.products (
  household_id uuid not null references public.households (id) on delete cascade,
  id uuid not null,
  store_id text not null references public.stores (id),
  sku text,                                 -- Soriana prints 3 digits only: not unique without the name
  name text not null,
  ingredient_id uuid,                       -- null = still to be matched
  unit text not null,
  content_qty numeric(12,3),                -- what one piece holds (e.g. 400 g), for recipes later
  content_unit text,
  edited_at bigint not null, edited_by uuid, deleted boolean not null default false, seq bigint not null,
  primary key (household_id, id),
  foreign key (household_id, ingredient_id) references public.ingredients (household_id, id)
);

create table if not exists public.purchases (
  household_id uuid not null references public.households (id) on delete cascade,
  id uuid not null,
  store_id text not null references public.stores (id),
  date date not null,
  total numeric(12,2) not null,
  source text not null default 'manual',    -- pdf, foto, manual
  fingerprint text,                         -- identifies the ticket, to avoid importing it twice
  edited_at bigint not null, edited_by uuid, deleted boolean not null default false, seq bigint not null,
  primary key (household_id, id)
);

-- One row per price paid. It is both the purchase detail and the price history.
create table if not exists public.price_records (
  household_id uuid not null references public.households (id) on delete cascade,
  id uuid not null,
  purchase_id uuid not null,
  product_id uuid,                          -- null = charge that is not a product (e.g. a donation)
  store_id text not null references public.stores (id),
  date date not null,
  name text not null,
  quantity numeric(12,3) not null,
  unit text not null,
  regular_price numeric(12,2) not null,     -- base price, per unit
  promo_price numeric(12,2),                -- per unit, only when there was a promotion
  total numeric(12,2) not null,
  position int not null default 0,
  edited_at bigint not null, edited_by uuid, deleted boolean not null default false, seq bigint not null,
  primary key (household_id, id),
  foreign key (household_id, purchase_id) references public.purchases (household_id, id),
  foreign key (household_id, product_id) references public.products (household_id, id)
);

create table if not exists public.lists (
  household_id uuid not null references public.households (id) on delete cascade,
  id uuid not null,
  name text not null,
  for_date date not null,                   -- the fortnight that contains it pays for the list
  edited_at bigint not null, edited_by uuid, deleted boolean not null default false, seq bigint not null,
  primary key (household_id, id)
);

create table if not exists public.list_items (
  household_id uuid not null references public.households (id) on delete cascade,
  id uuid not null,
  list_id uuid not null,
  ingredient_id uuid not null,
  store_id text references public.stores (id),
  quantity numeric(12,3) not null,
  unit text not null,
  price numeric(12,2),                      -- null = estimate it from the price history
  checked boolean not null default false,   -- already in the cart
  purchase_id uuid,                         -- already on a saved ticket
  position bigint not null default 0,
  edited_at bigint not null, edited_by uuid, deleted boolean not null default false, seq bigint not null,
  primary key (household_id, id),
  foreign key (household_id, list_id) references public.lists (household_id, id),
  foreign key (household_id, ingredient_id) references public.ingredients (household_id, id),
  foreign key (household_id, purchase_id) references public.purchases (household_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['settings','budgets','ingredients','products','purchases','price_records','lists','list_items'] loop
    execute format('create index if not exists %I on public.%I (household_id, seq)', t || '_seq_idx', t);
  end loop;
  -- RLS on with no policies: direct access is closed; only the functions below can read or write.
  foreach t in array array['stores','households','household_members','household_invites',
                           'settings','budgets','ingredients','products','purchases','price_records','lists','list_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.sync_seq from public, anon, authenticated;

-- ---------- Functions ----------

create or replace function public.my_household() returns uuid
language sql stable security definer set search_path = '' as $$
  select household_id from public.household_members where user_id = auth.uid()
$$;

-- Called after signing in. The first account creates the household; any other needs an invitation.
-- Returns {"household_id": null} for an account without access.
create or replace function public.join_household() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  hid uuid;
  mail text;
begin
  select lower(email) into mail from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if mail is null then raise exception 'not signed in' using errcode = '42501'; end if;

  perform pg_advisory_xact_lock(hashtextextended('mandado:join', 0));
  hid := public.my_household();
  if hid is null then
    delete from public.household_invites where email = mail returning household_id into hid;
    if hid is null and not exists (select 1 from public.households) then
      insert into public.households default values returning id into hid;
    end if;
    if hid is not null then
      insert into public.household_members (user_id, household_id, email) values (auth.uid(), hid, mail);
    end if;
  end if;
  if hid is null then return jsonb_build_object('household_id', null); end if;

  return jsonb_build_object(
    'household_id', hid,
    'members', (select jsonb_agg(m.email order by m.joined_at) from public.household_members m where m.household_id = hid),
    'invites', (select coalesce(jsonb_agg(i.email order by i.created_at), '[]') from public.household_invites i where i.household_id = hid)
  );
end $$;

create or replace function public.invite_member(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  hid uuid := public.my_household();
  mail text := lower(trim(p_email));
begin
  if hid is null then raise exception 'no household' using errcode = '42501'; end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023'; end if;
  insert into public.household_invites (email, household_id) values (mail, hid)
    on conflict (email) do nothing;
end $$;

create or replace function public.cancel_invite(p_email text) returns void
language sql security definer set search_path = '' as $$
  delete from public.household_invites where email = lower(trim(p_email)) and household_id = public.my_household()
$$;

-- p_changes: [{"table": "budgets", "row": {...}}, ...]. All or nothing.
-- Safe to repeat: sending the same edit twice leaves the same row.
create or replace function public.sync_push(p_changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  hid uuid := public.my_household();
  now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  c jsonb;
  t text;
  r jsonb;
  cols text;
  sets text;
begin
  if hid is null then raise exception 'no household' using errcode = '42501'; end if;
  -- One writer at a time per household, so seq numbers become visible in order and no pull skips one.
  perform pg_advisory_xact_lock(hashtextextended('mandado:' || hid, 0));

  for c in select value from jsonb_array_elements(p_changes) loop
    t := c->>'table';
    if t is null or t <> all (array['settings','budgets','ingredients','products','purchases','price_records','lists','list_items']) then
      raise exception 'unknown table %', t using errcode = '22023';
    end if;
    r := (c->'row') || jsonb_build_object(
      'household_id', hid,
      'edited_by', auth.uid(),
      'deleted', coalesce((c->'row'->>'deleted')::boolean, false),
      -- A phone with its clock ahead must not win every later conflict.
      'edited_at', least((c->'row'->>'edited_at')::bigint, now_ms),
      'seq', nextval('public.sync_seq'));

    select string_agg(format('%I', a.attname), ', '),
           string_agg(format('%1$I = excluded.%1$I', a.attname), ', ') filter (where a.attname not in ('household_id', 'id'))
      into cols, sets
      from pg_catalog.pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped;

    execute format(
      'insert into public.%1$I as cur (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)
       on conflict (household_id, id) do update set %3$s where cur.edited_at <= excluded.edited_at', t, cols, sets)
      using r;
  end loop;
end $$;

-- Rows that arrived after p_since, oldest first. The device repeats while "more" is true.
create or replace function public.sync_pull(p_since bigint, p_limit int default 500) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  hid uuid := public.my_household();
  result jsonb;
begin
  if hid is null then raise exception 'no household' using errcode = '42501'; end if;
  with found as (
    select * from (
      select 'settings' as t, x.seq, to_jsonb(x) as r from public.settings x where x.household_id = hid and x.seq > p_since
      union all select 'budgets', x.seq, to_jsonb(x) from public.budgets x where x.household_id = hid and x.seq > p_since
      union all select 'ingredients', x.seq, to_jsonb(x) from public.ingredients x where x.household_id = hid and x.seq > p_since
      union all select 'products', x.seq, to_jsonb(x) from public.products x where x.household_id = hid and x.seq > p_since
      union all select 'purchases', x.seq, to_jsonb(x) from public.purchases x where x.household_id = hid and x.seq > p_since
      union all select 'price_records', x.seq, to_jsonb(x) from public.price_records x where x.household_id = hid and x.seq > p_since
      union all select 'lists', x.seq, to_jsonb(x) from public.lists x where x.household_id = hid and x.seq > p_since
      union all select 'list_items', x.seq, to_jsonb(x) from public.list_items x where x.household_id = hid and x.seq > p_since
    ) u order by seq limit least(greatest(p_limit, 1), 1000)
  )
  select jsonb_build_object(
    'rows', coalesce(jsonb_agg(jsonb_build_object('table', t, 'row', r - 'household_id' - 'edited_by' - 'seq') order by seq), '[]'),
    'cursor', coalesce(max(seq), p_since),
    'more', count(*) = least(greatest(p_limit, 1), 1000)
  ) into result from found;
  return result;
end $$;

revoke all on function public.my_household(), public.join_household(), public.invite_member(text),
  public.cancel_invite(text), public.sync_push(jsonb), public.sync_pull(bigint, int) from public, anon, authenticated;
grant execute on function public.join_household(), public.invite_member(text), public.cancel_invite(text),
  public.sync_push(jsonb), public.sync_pull(bigint, int) to authenticated;
