begin;

create schema luckyme;
revoke all on schema luckyme from public, anon;
grant usage on schema luckyme to authenticated;

create table luckyme.staff (
  email text primary key check (email = lower(btrim(email))),
  role text not null check (role in ('owner', 'staff'))
);

create table luckyme.item_types (
  code text primary key,
  wash smallint check (wash in (0, 1)),
  dry smallint check (dry in (0, 1)),
  check ((wash is null) = (dry is null))
);
insert into luckyme.item_types values
  ('full', 1, 1), ('wash', 1, 0), ('dry', 0, 1),
  ('jeans', null, null), ('comforter', null, null), ('bedsheet', null, null), ('towel', null, null),
  ('comforter-single', 1, 1), ('comforter-double', 1, 1), ('comforter-queen', 1, 1), ('comforter-king', 1, 1),
  ('extra-dry', 0, 0), ('pre-wash', 0, 0), ('stain-treatment', 0, 0),
  ('detergent', 0, 0), ('fabcon', 0, 0),
  ('detergent-breeze', 0, 0), ('detergent-surf', 0, 0), ('detergent-tide', 0, 0), ('detergent-ariel', 0, 0),
  ('fabcon-downy-antibac', 0, 0), ('fabcon-downy-passion', 0, 0), ('fabcon-champion-antibac', 0, 0);

create table luckyme.sales (
  id uuid primary key,
  day date not null,
  payment text not null check (payment in ('cash', 'gcash', 'cashless')),
  note text not null check (char_length(note) <= 240),
  confirmation jsonb,
  updated_at timestamptz not null default clock_timestamp()
);
create index sales_day_idx on luckyme.sales(day);
create unique index sales_payment_reference_idx on luckyme.sales (
  payment, upper(regexp_replace(confirmation->>'reference', '\s+', '', 'g'))
) where coalesce(regexp_replace(confirmation->>'reference', '\s+', '', 'g'), '') <> '';

create table luckyme.sale_items (
  sale_id uuid not null references luckyme.sales(id) on delete cascade,
  position smallint not null check (position between 1 and 100),
  type text not null references luckyme.item_types(code),
  quantity integer not null check (quantity between 1 and 999),
  unit_price integer not null check (unit_price between 0 and 10000000),
  wash integer not null check (wash between 0 and 999),
  dry integer not null check (dry between 0 and 999),
  machine text check (machine is null or (type in ('wash', 'dry') and machine in (type || '-1', type || '-2', type || '-3'))),
  primary key (sale_id, position)
);

create table luckyme.expenses (
  id uuid primary key,
  day date not null,
  payment text not null check (payment in ('cash', 'gcash', 'cashless')),
  category text not null check (category in ('Supplies', 'LPG', 'Electricity', 'Water', 'Rent', 'Labor', 'Maintenance', 'Other')),
  amount integer not null check (amount between 1 and 100000000),
  note text not null check (char_length(note) between 1 and 240),
  updated_at timestamptz not null default clock_timestamp()
);
create index expenses_day_idx on luckyme.expenses(day);

create table luckyme.inventory (
  day date primary key,
  detergent_start integer check (detergent_start between 0 and 1000000),
  detergent_close integer check (detergent_close between 0 and 1000000),
  fabcon_start integer check (fabcon_start between 0 and 1000000),
  fabcon_close integer check (fabcon_close between 0 and 1000000)
);
create table luckyme.cash_counts (
  day date primary key,
  opening bigint not null check (opening between 0 and 1000000000),
  counted bigint check (counted between 0 and 1000000000)
);
create table luckyme.settings (
  singleton boolean primary key default true check (singleton),
  opening_date date
);
insert into luckyme.settings(singleton) values (true);

-- Look up the confirmed account at request time so access can be revoked immediately.
create function luckyme.has_access(owner_only boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from auth.users as account
    join luckyme.staff as member on member.email = lower(account.email)
    where account.id = (select auth.uid())
      and account.email_confirmed_at is not null
      and (not owner_only or member.role = 'owner')
  );
$$;
revoke all on function luckyme.has_access(boolean) from public, anon;
grant execute on function luckyme.has_access(boolean) to authenticated;

alter table luckyme.staff enable row level security;
alter table luckyme.item_types enable row level security;
create policy staff_select_catalog on luckyme.item_types for select to authenticated using ((select luckyme.has_access()));
grant select on luckyme.item_types to authenticated;

do $$
declare
  resource text;
begin
  foreach resource in array array['sales', 'sale_items', 'expenses', 'inventory', 'cash_counts'] loop
    execute format('alter table luckyme.%I enable row level security', resource);
    execute format('create policy staff_select on luckyme.%I for select to authenticated using ((select luckyme.has_access()))', resource);
    execute format('create policy staff_insert on luckyme.%I for insert to authenticated with check ((select luckyme.has_access()))', resource);
    execute format('create policy staff_update on luckyme.%I for update to authenticated using ((select luckyme.has_access())) with check ((select luckyme.has_access()))', resource);
    execute format('grant select, insert, update on luckyme.%I to authenticated', resource);
  end loop;
end
$$;
-- Sale line replacements are part of the same transaction as the receipt update.
create policy staff_replace_items on luckyme.sale_items for delete to authenticated using ((select luckyme.has_access()));
grant delete on luckyme.sale_items to authenticated;

alter table luckyme.settings enable row level security;
create policy staff_read_settings on luckyme.settings for select to authenticated using ((select luckyme.has_access()));
create policy owner_update_settings on luckyme.settings for update to authenticated
  using ((select luckyme.has_access(true))) with check ((select luckyme.has_access(true)));
grant select, update (opening_date) on luckyme.settings to authenticated;

create function luckyme.business_day(value text) returns date
language plpgsql stable security invoker set search_path = '' as $$
begin
  if value is null or value !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      or value::date > (current_timestamp at time zone 'Asia/Manila')::date then
    raise exception 'Choose a valid business date.' using errcode = '22023';
  end if;
  return value::date;
exception when invalid_datetime_format or datetime_field_overflow then
  raise exception 'Choose a valid business date.' using errcode = '22023';
end;
$$;

create function luckyme.whole(value jsonb, maximum bigint, minimum bigint default 0) returns bigint
language plpgsql immutable security invoker set search_path = '' as $$
begin
  if jsonb_typeof(value) is distinct from 'number' or value::text !~ '^[0-9]{1,16}$' then
    raise exception 'Enter a whole number within the allowed range.' using errcode = '22023';
  end if;
  if value::text::bigint not between minimum and maximum then
    raise exception 'Enter a whole number within the allowed range.' using errcode = '22023';
  end if;
  return value::text::bigint;
end;
$$;

create function public.luckyme_read(p_day text, p_period text) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  day_value date;
  start_day date;
  end_day date;
begin
  if not luckyme.has_access() then raise exception 'This account has no shop access.' using errcode = '42501'; end if;
  day_value := luckyme.business_day(p_day);
  case p_period
    when 'day' then start_day := day_value; end_day := day_value;
    when 'week' then start_day := date_trunc('week', day_value::timestamp)::date; end_day := start_day + 6;
    when 'month' then
      start_day := date_trunc('month', day_value::timestamp)::date;
      end_day := (start_day + interval '1 month')::date - 1;
    else raise exception 'Choose day, week, or month.' using errcode = '22023';
  end case;

  return jsonb_build_object(
    'owner', luckyme.has_access(true),
    'openingDate', coalesce((select opening_date::text from luckyme.settings), ''),
    'sales', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'day', s.day, 'payment', s.payment, 'note', s.note,
        'confirmation', s.confirmation, 'updatedAt', s.updated_at,
        'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'type', li.type, 'quantity', li.quantity, 'unitPrice', li.unit_price,
          'wash', li.wash, 'dry', li.dry, 'machine', li.machine
        )) order by li.position) from luckyme.sale_items li where li.sale_id = s.id), '[]'::jsonb)
      ) order by s.day desc, s.updated_at desc, s.id)
      from luckyme.sales s where s.day between least(start_day, day_value - 6) and end_day
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'day', e.day, 'payment', e.payment, 'category', e.category,
        'amount', e.amount, 'note', e.note, 'updatedAt', e.updated_at
      ) order by e.day desc, e.updated_at desc, e.id)
      from luckyme.expenses e where e.day between start_day and end_day
    ), '[]'::jsonb),
    'stock', coalesce((
      select jsonb_object_agg(day::text, jsonb_build_object(
        'detergent', jsonb_build_object('starting', detergent_start, 'closing', detergent_close),
        'fabcon', jsonb_build_object('starting', fabcon_start, 'closing', fabcon_close)
      )) from luckyme.inventory where day in (day_value, day_value - 1)
    ), '{}'::jsonb),
    'cashCounts', coalesce((
      select jsonb_object_agg(day::text, jsonb_build_object('opening', opening, 'counted', counted))
      from luckyme.cash_counts where day between start_day and end_day
    ), '{}'::jsonb)
  );
end;
$$;

create function public.luckyme_write(p_resource text, p_id text, p_data jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  entry_uuid uuid;
  business_date date;
  payment_method text;
  entry_note text;
  payment_confirmation jsonb;
  payment_reference text;
  received bigint;
  total bigint := 0;
  line jsonb;
  position_value integer := 0;
  catalog luckyme.item_types%rowtype;
  quantity_value integer;
  price_value integer;
  wash_value integer;
  dry_value integer;
begin
  if not luckyme.has_access() then raise exception 'This account has no shop access.' using errcode = '42501'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or pg_column_size(p_data) > 65536 then
    raise exception 'Send a valid entry.' using errcode = '22023';
  end if;

  if p_resource in ('sales', 'expenses') then
    entry_uuid := p_id::uuid;
    if entry_uuid is null then raise exception 'Missing entry ID.' using errcode = '22023'; end if;
    business_date := luckyme.business_day(p_data->>'day');
    payment_method := p_data->>'payment';
    entry_note := btrim(p_data->>'note');
    if payment_method is null or payment_method not in ('cash', 'gcash', 'cashless') then
      raise exception 'Choose a payment method.' using errcode = '22023';
    end if;
    if jsonb_typeof(p_data->'note') is distinct from 'string' or char_length(entry_note) > 240 then
      raise exception 'Use up to 240 characters for the note.' using errcode = '22023';
    end if;
  end if;

  case p_resource
    when 'sales' then
      if jsonb_typeof(p_data->'lines') is distinct from 'array' then
        raise exception 'Add items to the sale.' using errcode = '22023';
      end if;
      if jsonb_array_length(p_data->'lines') not between 1 and 100 then
        raise exception 'A sale can contain between 1 and 100 item lines.' using errcode = '22023';
      end if;

      -- Lock the receipt through the upsert before replacing its line items.
      insert into luckyme.sales(id, day, payment, note, confirmation)
        values (entry_uuid, business_date, payment_method, entry_note, null)
      on conflict (id) do update set day = excluded.day, payment = excluded.payment, note = excluded.note,
        confirmation = null, updated_at = clock_timestamp();
      delete from luckyme.sale_items as existing where existing.sale_id = entry_uuid;

      for line in select value from jsonb_array_elements(p_data->'lines') loop
        select * into catalog from luckyme.item_types where code = line->>'type';
        if not found then raise exception 'Choose a valid service or add-on.' using errcode = '22023'; end if;
        quantity_value := luckyme.whole(line->'quantity', 999, 1);
        price_value := luckyme.whole(line->'unitPrice', 10000000);
        wash_value := coalesce(catalog.wash * quantity_value, luckyme.whole(line->'wash', 999));
        dry_value := coalesce(catalog.dry * quantity_value, luckyme.whole(line->'dry', 999));
        if catalog.wash is null and wash_value + dry_value = 0 then
          raise exception 'Enter wash or dry cycles for each custom load.' using errcode = '22023';
        end if;
        position_value := position_value + 1;
        insert into luckyme.sale_items values (entry_uuid, position_value, catalog.code, quantity_value,
          price_value, wash_value, dry_value, nullif(line->>'machine', ''));
        total := total + quantity_value::bigint * price_value;
      end loop;

      if payment_method <> 'cash' and coalesce(p_data->'confirmation', 'null'::jsonb) <> 'null'::jsonb then
        payment_confirmation := p_data->'confirmation';
        received := luckyme.whole(payment_confirmation->'amount', 1000000000);
        if received <> total then raise exception 'The amount received must match the sale total.' using errcode = '22023'; end if;
        payment_reference := btrim(coalesce(payment_confirmation->>'reference', ''));
        if char_length(payment_reference) > 64 or
            (payment_method = 'gcash' and regexp_replace(payment_reference, '\s+', '', 'g') = '') then
          raise exception 'Enter a valid payment reference.' using errcode = '22023';
        end if;
        update luckyme.sales set confirmation = jsonb_build_object(
          'amount', received, 'reference', payment_reference, 'receivedDay', luckyme.business_day(payment_confirmation->>'receivedDay')
        ) where id = entry_uuid;
      end if;
    when 'expenses' then
      if entry_note = '' then raise exception 'Enter what the expense was for.' using errcode = '22023'; end if;
      insert into luckyme.expenses(id, day, payment, category, amount, note)
      values (entry_uuid, business_date, payment_method, p_data->>'category', luckyme.whole(p_data->'amount', 100000000, 1), entry_note)
      on conflict (id) do update set day = excluded.day, payment = excluded.payment, category = excluded.category,
        amount = excluded.amount, note = excluded.note, updated_at = clock_timestamp();
    when 'inventory' then
      if jsonb_typeof(p_data->'detergent') is distinct from 'object' or jsonb_typeof(p_data->'fabcon') is distinct from 'object' then
        raise exception 'Enter the detergent and fabcon counts.' using errcode = '22023';
      end if;
      insert into luckyme.inventory values (
        luckyme.business_day(p_id),
        case when p_data#>'{detergent,starting}' <> 'null'::jsonb then luckyme.whole(p_data#>'{detergent,starting}', 1000000) end,
        case when p_data#>'{detergent,closing}' <> 'null'::jsonb then luckyme.whole(p_data#>'{detergent,closing}', 1000000) end,
        case when p_data#>'{fabcon,starting}' <> 'null'::jsonb then luckyme.whole(p_data#>'{fabcon,starting}', 1000000) end,
        case when p_data#>'{fabcon,closing}' <> 'null'::jsonb then luckyme.whole(p_data#>'{fabcon,closing}', 1000000) end
      ) on conflict (day) do update set detergent_start = excluded.detergent_start, detergent_close = excluded.detergent_close,
        fabcon_start = excluded.fabcon_start, fabcon_close = excluded.fabcon_close;
    when 'cash' then
      insert into luckyme.cash_counts values (
        luckyme.business_day(p_id), luckyme.whole(p_data->'opening', 1000000000),
        case when p_data->'counted' <> 'null'::jsonb then luckyme.whole(p_data->'counted', 1000000000) end
      ) on conflict (day) do update set opening = excluded.opening, counted = excluded.counted;
    when 'settings' then
      if not luckyme.has_access(true) then raise exception 'Only the shop owner can change pricing settings.' using errcode = '42501'; end if;
      update luckyme.settings set opening_date = case when p_data->>'openingDate' <> ''
        then luckyme.business_day(p_data->>'openingDate') end;
    else raise exception 'Unknown register resource.' using errcode = '22023';
  end case;
  return jsonb_build_object('saved', true);
exception when unique_violation then
  raise exception 'That payment reference is already linked to another sale.' using errcode = '23505';
end;
$$;

revoke all on function public.luckyme_read(text, text), public.luckyme_write(text, text, jsonb) from public, anon;
grant execute on function public.luckyme_read(text, text), public.luckyme_write(text, text, jsonb) to authenticated;
revoke all on function luckyme.business_day(text), luckyme.whole(jsonb, bigint, bigint) from public, anon;
grant execute on function luckyme.business_day(text), luckyme.whole(jsonb, bigint, bigint) to authenticated;

commit;
