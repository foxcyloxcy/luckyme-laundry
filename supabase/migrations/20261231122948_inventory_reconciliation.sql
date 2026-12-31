begin;

alter table luckyme.inventory
  add column detergent_purchased integer not null default 0 check (detergent_purchased between 0 and 1000000),
  add column fabcon_purchased integer not null default 0 check (fabcon_purchased between 0 and 1000000);

create function public.luckyme_inventory_report(p_day text, p_period text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with snapshot as materialized (
    select public.luckyme_read_v2(p_day, p_period) as entry, luckyme.business_day(p_day) as through_day
  ), stock_days as (
    select i.day, stock.*
    from luckyme.inventory i cross join snapshot
    cross join lateral (values
      ('detergent', i.detergent_start, i.detergent_purchased, i.detergent_waste, i.detergent_extra_wash),
      ('fabcon', i.fabcon_start, i.fabcon_purchased, i.fabcon_waste, i.fabcon_extra_wash)
    ) as stock(supply, starting, purchased, waste, extra)
    where i.day <= snapshot.through_day
  ), baselines as (
    select distinct on (supply) supply, day, coalesce(starting, purchased) as initial_purchase,
      case when starting is null then purchased else 0 end as purchase_in_baseline
    from stock_days
    where starting is not null or purchased > 0
    order by supply, day
  ), sale_usage as (
    select s.day, sum(i.wash) as washes,
      coalesce(sum(i.quantity) filter (where (i.type = 'detergent' or starts_with(i.type, 'detergent-'))
        and i.supply_use is distinct from 'replacement'), 0) as detergent_add_ons,
      coalesce(sum(i.quantity) filter (where (i.type = 'fabcon' or starts_with(i.type, 'fabcon-'))
        and i.supply_use is distinct from 'replacement'), 0) as fabcon_add_ons
    from luckyme.sales s join luckyme.sale_items i on i.sale_id = s.id cross join snapshot
    where s.day <= snapshot.through_day
    group by s.day
  )
  select snapshot.entry || jsonb_build_object('reconciliation', (
    select jsonb_object_agg(kind.supply, jsonb_build_object(
      'firstDay', baseline.day,
      'initialPurchase', baseline.initial_purchase,
      'purchased', coalesce(movements.purchased, 0) - coalesce(baseline.purchase_in_baseline, 0),
      'purchasedToday', coalesce(movements.purchased_today, 0),
      'used', coalesce(usage.used, 0) + coalesce(movements.extra, 0),
      'waste', coalesce(movements.waste, 0)
    ))
    from (values ('detergent'), ('fabcon')) as kind(supply)
    left join baselines baseline on baseline.supply = kind.supply
    cross join lateral (
      select sum(purchased) as purchased, sum(purchased) filter (where day = snapshot.through_day) as purchased_today,
        sum(waste) as waste, sum(extra) as extra
      from stock_days
      where supply = kind.supply and day >= coalesce(baseline.day, date '2000-01-01')
    ) movements
    cross join lateral (
      select sum(washes + case kind.supply when 'detergent' then detergent_add_ons else fabcon_add_ons end) as used
      from sale_usage
      where day >= coalesce(baseline.day, date '2000-01-01')
    ) usage
  ))
  from snapshot;
$$;

revoke all on function public.luckyme_inventory_report(text, text) from public, anon;
grant execute on function public.luckyme_inventory_report(text, text) to authenticated;

-- Older inventory forms omit purchases. Preserve these values when they save counts.
do $migration$
declare
  definition text := pg_get_functiondef('public.luckyme_write_inventory(text,jsonb)'::regprocedure);
  column_anchor constant text := 'detergent_extra_wash, fabcon_extra_wash)';
  value_anchor constant text := 'coalesce(detergent_extra, 0), coalesce(fabcon_extra, 0)';
  update_anchor constant text := 'fabcon_extra_wash = coalesce(fabcon_extra, counts.fabcon_extra_wash);';
begin
  if strpos(definition, column_anchor) = 0 or strpos(definition, value_anchor) = 0 or strpos(definition, update_anchor) = 0 then
    raise exception 'Unexpected inventory writer definition';
  end if;
  definition := replace(definition, column_anchor,
    'detergent_extra_wash, fabcon_extra_wash, detergent_purchased, fabcon_purchased)');
  definition := replace(definition, value_anchor, value_anchor ||
    ', case when p_data->''detergent'' ? ''purchased'' then luckyme.whole(p_data#>''{detergent,purchased}'', 1000000) else 0 end' ||
    ', case when p_data->''fabcon'' ? ''purchased'' then luckyme.whole(p_data#>''{fabcon,purchased}'', 1000000) else 0 end');
  definition := replace(definition, update_anchor, $updates$
    fabcon_extra_wash = coalesce(fabcon_extra, counts.fabcon_extra_wash),
    detergent_purchased = case when p_data->'detergent' ? 'purchased' then excluded.detergent_purchased else counts.detergent_purchased end,
    fabcon_purchased = case when p_data->'fabcon' ? 'purchased' then excluded.fabcon_purchased else counts.fabcon_purchased end;
$updates$);
  execute definition;
end;
$migration$;

commit;
