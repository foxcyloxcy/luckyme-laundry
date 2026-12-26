begin;

create table luckyme.sale_discounts (
  sale_id uuid primary key references luckyme.sales(id) on delete cascade,
  amount bigint not null check (amount >= 0)
);

alter table luckyme.sale_discounts enable row level security;
create policy staff_manage_discounts on luckyme.sale_discounts for all to authenticated
  using ((select luckyme.has_access())) with check ((select luckyme.has_access()));
grant select, insert, update on luckyme.sale_discounts to authenticated;

-- Reject edits of discounted receipts from register tabs opened before this release.
create function luckyme.require_discount_aware_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_setting('luckyme.discount_receipt', true) is distinct from old.id::text and
      exists (select 1 from luckyme.sale_discounts where sale_id = old.id and amount > 0) then
    raise exception 'Refresh the register before editing this discounted sale.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function luckyme.require_discount_aware_write() from public, anon;
create trigger require_discount_aware_write before update on luckyme.sales
  for each row execute function luckyme.require_discount_aware_write();

create function public.luckyme_read_v2(p_day text, p_period text) returns jsonb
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
        'confirmation', s.confirmation, 'discount', coalesce(d.amount, 0), 'updatedAt', s.updated_at,
        'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'type', li.type, 'quantity', li.quantity, 'unitPrice', li.unit_price,
          'wash', li.wash, 'dry', li.dry, 'machine', li.machine
        )) order by li.position) from luckyme.sale_items li where li.sale_id = s.id), '[]'::jsonb)
      ) order by s.day desc, s.updated_at desc, s.id)
      from luckyme.sales s left join luckyme.sale_discounts d on d.sale_id = s.id where s.day between least(start_day, day_value - 6) and end_day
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

create function public.luckyme_write_v2(p_resource text, p_id text, p_data jsonb) returns jsonb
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
  discount_value bigint;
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
      perform set_config('luckyme.discount_receipt', entry_uuid::text, true);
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

      if p_data ? 'discount' then
        discount_value := luckyme.whole(p_data->'discount', 999000000000);
      else
        discount_value := coalesce((select amount from luckyme.sale_discounts where sale_id = entry_uuid), 0);
      end if;
      if discount_value > total then
        raise exception 'Discount cannot exceed the subtotal.' using errcode = '22023';
      end if;
      if discount_value > 0 or p_data ? 'discount' then
        insert into luckyme.sale_discounts values (entry_uuid, discount_value)
          on conflict (sale_id) do update set amount = excluded.amount;
      end if;

      if payment_method <> 'cash' and coalesce(p_data->'confirmation', 'null'::jsonb) <> 'null'::jsonb then
        payment_confirmation := p_data->'confirmation';
        received := luckyme.whole(payment_confirmation->'amount', 1000000000);
        if received <> total - discount_value then raise exception 'The amount received must match the sale total.' using errcode = '22023'; end if;
        payment_reference := btrim(coalesce(payment_confirmation->>'reference', ''));
        if char_length(payment_reference) > 64 or
            (payment_method = 'gcash' and regexp_replace(payment_reference, '\s+', '', 'g') = '') then
          raise exception 'Enter a valid payment reference.' using errcode = '22023';
        end if;
        update luckyme.sales set confirmation = jsonb_build_object(
          'amount', received, 'reference', payment_reference, 'receivedDay', luckyme.business_day(payment_confirmation->>'receivedDay')
        ) where id = entry_uuid;
      end if;
      perform set_config('luckyme.discount_receipt', '', true);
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

revoke all on function public.luckyme_read_v2(text, text), public.luckyme_write_v2(text, text, jsonb) from public, anon;
grant execute on function public.luckyme_read_v2(text, text), public.luckyme_write_v2(text, text, jsonb) to authenticated;

commit;
