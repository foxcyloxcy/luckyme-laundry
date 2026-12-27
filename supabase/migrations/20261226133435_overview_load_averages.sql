create function public.luckyme_overview(p_day text, p_period text) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  snapshot jsonb := public.luckyme_read_v2(p_day, p_period);
  through_day date := luckyme.business_day(p_day);
  load_history jsonb;
begin
  -- A service line contributes its load quantity once, even when it runs both machines.
  -- Add-ons have no wash or dry cycles in the sale item record.
  select jsonb_build_object('firstDay', min(sale.day), 'total', coalesce(sum(item.quantity), 0))
    into load_history
    from luckyme.sales as sale
    join luckyme.sale_items as item on item.sale_id = sale.id
    where sale.day <= through_day and (item.wash > 0 or item.dry > 0);

  return snapshot || jsonb_build_object('loadHistory', load_history);
end;
$$;

revoke all on function public.luckyme_overview(text, text) from public, anon;
grant execute on function public.luckyme_overview(text, text) to authenticated;
