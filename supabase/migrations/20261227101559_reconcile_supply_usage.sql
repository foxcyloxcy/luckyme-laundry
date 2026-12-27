begin;

alter table luckyme.sale_items
  add column supply_use text check (supply_use is null or (
    supply_use in ('replacement','extra','take-home')
    and (type in ('detergent','fabcon') or starts_with(type,'detergent-') or starts_with(type,'fabcon-'))));

alter table luckyme.inventory
  add column detergent_extra_wash integer not null default 0 check (detergent_extra_wash between 0 and 1000000),
  add column fabcon_extra_wash integer not null default 0 check (fabcon_extra_wash between 0 and 1000000);

-- The original writer can still edit receipts that carry no classifications.
create function luckyme.preserve_sale_supply_usage() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_setting('luckyme.discount_receipt', true) is distinct from old.id::text
      and exists (select 1 from luckyme.sale_items where sale_id = old.id and supply_use is not null) then
    raise exception 'Refresh the register before editing a sale with classified supply usage.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function luckyme.preserve_sale_supply_usage() from public, anon;
create trigger preserve_sale_supply_usage before update on luckyme.sales
  for each row execute function luckyme.preserve_sale_supply_usage();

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
          'wash', li.wash, 'dry', li.dry, 'machine', li.machine, 'supplyUse', li.supply_use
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
        'detergent', jsonb_build_object('starting', detergent_start, 'closing', detergent_close, 'waste', detergent_waste, 'extraWashDoses', detergent_extra_wash, 'startingBreakdown', detergent_start_breakdown, 'closingBreakdown', detergent_close_breakdown),
        'fabcon', jsonb_build_object('starting', fabcon_start, 'closing', fabcon_close, 'waste', fabcon_waste, 'extraWashDoses', fabcon_extra_wash, 'startingBreakdown', fabcon_start_breakdown, 'closingBreakdown', fabcon_close_breakdown)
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

-- Extend the existing receipt writer in place without replacing its other write paths.
do $migration$
declare
  definition text := pg_get_functiondef('public.luckyme_write_v2(text,text,jsonb)'::regprocedure);
  upsert_end constant text := 'confirmation = null, updated_at = clock_timestamp();';
  line_end constant text := $line$price_value, wash_value, dry_value, nullif(line->>'machine', ''));$line$;
  guard constant text := $guard$
      if p_data->>'doseUsageVersion' is distinct from '1' and exists (
        select 1 from luckyme.sale_items where sale_id = entry_uuid and supply_use is not null
      ) then
        raise exception 'Refresh the register before editing a sale with classified supply usage.' using errcode = '22023';
      end if;$guard$;
  classified_end constant text := $line$price_value, wash_value, dry_value, nullif(line->>'machine', ''), nullif(line->>'supplyUse', ''));$line$;
begin
  if strpos(definition, upsert_end) = 0 or strpos(definition, line_end) = 0 then
    raise exception 'Unexpected receipt writer definition';
  end if;
  execute replace(replace(definition, upsert_end, upsert_end || guard), line_end, classified_end);
end;
$migration$;

create or replace function public.luckyme_write_inventory(p_day text, p_data jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  detergent_loss integer;
  fabcon_loss integer;
  detergent_extra integer;
  fabcon_extra integer;
begin
  if not luckyme.has_access() then raise exception 'This account has no shop access.' using errcode = '42501'; end if;
  if jsonb_typeof(p_data->'detergent') is distinct from 'object' or jsonb_typeof(p_data->'fabcon') is distinct from 'object' then
    raise exception 'Enter the detergent and fabcon counts.' using errcode = '22023';
  end if;
  detergent_loss := case when p_data->'detergent' ? 'waste' then luckyme.whole(p_data#>'{detergent,waste}', 1000000) end;
  fabcon_loss := case when p_data->'fabcon' ? 'waste' then luckyme.whole(p_data#>'{fabcon,waste}', 1000000) end;

  detergent_extra := case when p_data->'detergent' ? 'extraWashDoses' then luckyme.whole(p_data#>'{detergent,extraWashDoses}', 1000000) end;
  fabcon_extra := case when p_data->'fabcon' ? 'extraWashDoses' then luckyme.whole(p_data#>'{fabcon,extraWashDoses}', 1000000) end;

  insert into luckyme.inventory as counts
    (day, detergent_start, detergent_close, fabcon_start, fabcon_close, detergent_waste, fabcon_waste,
      detergent_start_breakdown, fabcon_start_breakdown, detergent_close_breakdown, fabcon_close_breakdown,
      detergent_extra_wash, fabcon_extra_wash)
  values (
    luckyme.business_day(p_day),
    case when p_data#>'{detergent,starting}' <> 'null'::jsonb then luckyme.whole(p_data#>'{detergent,starting}', 1000000) end,
    case when p_data#>'{detergent,closing}' <> 'null'::jsonb then luckyme.whole(p_data#>'{detergent,closing}', 1000000) end,
    case when p_data#>'{fabcon,starting}' <> 'null'::jsonb then luckyme.whole(p_data#>'{fabcon,starting}', 1000000) end,
    case when p_data#>'{fabcon,closing}' <> 'null'::jsonb then luckyme.whole(p_data#>'{fabcon,closing}', 1000000) end,
    coalesce(detergent_loss, 0), coalesce(fabcon_loss, 0),
    coalesce(p_data#>'{detergent,startingBreakdown}', '{}'::jsonb),
    coalesce(p_data#>'{fabcon,startingBreakdown}', '{}'::jsonb),
    coalesce(p_data#>'{detergent,closingBreakdown}', '{}'::jsonb),
    coalesce(p_data#>'{fabcon,closingBreakdown}', '{}'::jsonb),
    coalesce(detergent_extra, 0), coalesce(fabcon_extra, 0)
  ) on conflict (day) do update set
    detergent_start = excluded.detergent_start,
    detergent_close = excluded.detergent_close,
    fabcon_start = excluded.fabcon_start,
    fabcon_close = excluded.fabcon_close,
    detergent_waste = coalesce(detergent_loss, counts.detergent_waste),
    fabcon_waste = coalesce(fabcon_loss, counts.fabcon_waste),
    detergent_start_breakdown = coalesce(p_data#>'{detergent,startingBreakdown}', counts.detergent_start_breakdown),
    fabcon_start_breakdown = coalesce(p_data#>'{fabcon,startingBreakdown}', counts.fabcon_start_breakdown),
    detergent_close_breakdown = coalesce(p_data#>'{detergent,closingBreakdown}', counts.detergent_close_breakdown),
    fabcon_close_breakdown = coalesce(p_data#>'{fabcon,closingBreakdown}', counts.fabcon_close_breakdown),
    detergent_extra_wash = coalesce(detergent_extra, counts.detergent_extra_wash),
    fabcon_extra_wash = coalesce(fabcon_extra, counts.fabcon_extra_wash);

  return jsonb_build_object('saved', true);
end;
$$;

commit;
