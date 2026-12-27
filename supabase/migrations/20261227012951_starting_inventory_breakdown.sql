begin;

alter table luckyme.inventory
  add column detergent_start_breakdown jsonb not null default '{}'::jsonb,
  add column fabcon_start_breakdown jsonb not null default '{}'::jsonb;

create function luckyme.product_count_total(breakdown jsonb, products text[]) returns integer
language plpgsql immutable security invoker set search_path = '' as $$
declare
  item record;
  doses bigint := 0;
begin
  if jsonb_typeof(breakdown) is distinct from 'object' then
    raise exception 'Enter product counts from the inventory list.' using errcode = '22023';
  end if;
  for item in select key, value from jsonb_each(breakdown) loop
    if not (item.key = any(products)) then
      raise exception 'Enter product counts from the inventory list.' using errcode = '22023';
    end if;
    doses := doses + luckyme.whole(item.value, 1000000);
  end loop;
  return luckyme.whole(to_jsonb(doses), 1000000);
end;
$$;

create function luckyme.sync_starting_breakdown() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- A cached count-only form can replace the starting total; discard detail that no longer matches.
    if new.detergent_start is distinct from old.detergent_start
       and new.detergent_start_breakdown = old.detergent_start_breakdown then
      new.detergent_start_breakdown := '{}'::jsonb;
    end if;
    if new.fabcon_start is distinct from old.fabcon_start
       and new.fabcon_start_breakdown = old.fabcon_start_breakdown then
      new.fabcon_start_breakdown := '{}'::jsonb;
    end if;
  end if;

  if new.detergent_start_breakdown <> '{}'::jsonb then
    new.detergent_start := luckyme.product_count_total(
      new.detergent_start_breakdown, array['ariel','breeze','wings','surf','tide']);
  end if;
  if new.fabcon_start_breakdown <> '{}'::jsonb then
    new.fabcon_start := luckyme.product_count_total(
      new.fabcon_start_breakdown, array['del','downy-antibac','downy-passion','champion-antibac','surf']);
  end if;
  return new;
end;
$$;

revoke all on function luckyme.product_count_total(jsonb, text[]), luckyme.sync_starting_breakdown() from public, anon;
grant execute on function luckyme.product_count_total(jsonb, text[]) to authenticated;
create trigger sync_starting_breakdown before insert or update on luckyme.inventory
  for each row execute function luckyme.sync_starting_breakdown();

create or replace function public.luckyme_read_v2(p_day text, p_period text) returns jsonb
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
        'detergent', jsonb_build_object('starting', detergent_start, 'closing', detergent_close, 'waste', detergent_waste, 'startingBreakdown', detergent_start_breakdown),
        'fabcon', jsonb_build_object('starting', fabcon_start, 'closing', fabcon_close, 'waste', fabcon_waste, 'startingBreakdown', fabcon_start_breakdown)
      )) from luckyme.inventory where day in (day_value, day_value - 1)
    ), '{}'::jsonb),
    'wasteTotals', (
      select jsonb_build_object(
        'detergent', coalesce(sum(detergent_waste), 0),
        'fabcon', coalesce(sum(fabcon_waste), 0)
      ) from luckyme.inventory where day between start_day and end_day
    ),
    'cashCounts', coalesce((
      select jsonb_object_agg(day::text, jsonb_build_object('opening', opening, 'counted', counted, 'bankDeposit', bank_deposit))
      from luckyme.cash_counts where day between start_day and end_day
    ), '{}'::jsonb)
  );
end;
$$;

create or replace function public.luckyme_write_inventory(p_day text, p_data jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  detergent_loss integer;
  fabcon_loss integer;
begin
  if not luckyme.has_access() then raise exception 'This account has no shop access.' using errcode = '42501'; end if;
  if jsonb_typeof(p_data->'detergent') is distinct from 'object' or jsonb_typeof(p_data->'fabcon') is distinct from 'object' then
    raise exception 'Enter the detergent and fabcon counts.' using errcode = '22023';
  end if;
  detergent_loss := case when p_data->'detergent' ? 'waste' then luckyme.whole(p_data#>'{detergent,waste}', 1000000) end;
  fabcon_loss := case when p_data->'fabcon' ? 'waste' then luckyme.whole(p_data#>'{fabcon,waste}', 1000000) end;

  insert into luckyme.inventory as counts
    (day, detergent_start, detergent_close, fabcon_start, fabcon_close, detergent_waste, fabcon_waste,
      detergent_start_breakdown, fabcon_start_breakdown)
  values (
    luckyme.business_day(p_day),
    case when p_data#>'{detergent,starting}' <> 'null'::jsonb then luckyme.whole(p_data#>'{detergent,starting}', 1000000) end,
    case when p_data#>'{detergent,closing}' <> 'null'::jsonb then luckyme.whole(p_data#>'{detergent,closing}', 1000000) end,
    case when p_data#>'{fabcon,starting}' <> 'null'::jsonb then luckyme.whole(p_data#>'{fabcon,starting}', 1000000) end,
    case when p_data#>'{fabcon,closing}' <> 'null'::jsonb then luckyme.whole(p_data#>'{fabcon,closing}', 1000000) end,
    coalesce(detergent_loss, 0), coalesce(fabcon_loss, 0),
    coalesce(p_data#>'{detergent,startingBreakdown}', '{}'::jsonb),
    coalesce(p_data#>'{fabcon,startingBreakdown}', '{}'::jsonb)
  ) on conflict (day) do update set
    detergent_start = excluded.detergent_start,
    detergent_close = excluded.detergent_close,
    fabcon_start = excluded.fabcon_start,
    fabcon_close = excluded.fabcon_close,
    detergent_waste = coalesce(detergent_loss, counts.detergent_waste),
    fabcon_waste = coalesce(fabcon_loss, counts.fabcon_waste),
    detergent_start_breakdown = coalesce(p_data#>'{detergent,startingBreakdown}', counts.detergent_start_breakdown),
    fabcon_start_breakdown = coalesce(p_data#>'{fabcon,startingBreakdown}', counts.fabcon_start_breakdown);

  return jsonb_build_object('saved', true);
end;
$$;

commit;
