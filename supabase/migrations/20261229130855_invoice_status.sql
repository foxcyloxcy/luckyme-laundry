begin;

alter table luckyme.sales
  add column customer_name text not null default '' check (char_length(customer_name) <= 120),
  add column invoice_status text check (invoice_status in ('paid', 'unpaid')),
  add column paid_day date,
  add constraint sales_invoice_details check (
    case invoice_status
      when 'unpaid' then paid_day is null and customer_name <> '' and confirmation is null
      when 'paid' then paid_day is not null and paid_day >= day
      else paid_day is null
    end
  );

create index sales_paid_day_idx on luckyme.sales(paid_day) where paid_day is not null;

create or replace function public.luckyme_read_v2(p_day text, p_period text) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  day_value date;
  start_day date;
  end_day date;
  snapshot jsonb;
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

  with receipts as (
    select s.day, s.updated_at, s.id, paid.on_day as payment_day,
      jsonb_build_object(
        'id', s.id, 'day', s.day, 'payment', s.payment, 'note', s.note,
        'customerName', s.customer_name, 'invoiceStatus', s.invoice_status, 'paidDay', s.paid_day,
        'confirmation', s.confirmation, 'discount', coalesce(d.amount, 0), 'updatedAt', s.updated_at,
        'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'type', li.type, 'quantity', li.quantity, 'unitPrice', li.unit_price,
          'wash', li.wash, 'dry', li.dry, 'machine', li.machine, 'supplyUse', li.supply_use
        )) order by li.position) from luckyme.sale_items li where li.sale_id = s.id), '[]'::jsonb)
      ) as entry
    from luckyme.sales s
    left join luckyme.sale_discounts d on d.sale_id = s.id
    cross join lateral (select case
      when s.invoice_status is not null then s.paid_day
      when s.payment = 'cash' or s.confirmation is not null then s.day
    end as on_day) paid
    where s.day between least(start_day, day_value - 6) and end_day
      or s.paid_day between start_day and end_day
      or paid.on_day is null
  )
  select jsonb_build_object(
    'owner', luckyme.has_access(true),
    'openingDate', coalesce((select opening_date::text from luckyme.settings), ''),
    'sales', coalesce((select jsonb_agg(entry order by day desc, updated_at desc, id)
      from receipts where day between least(start_day, day_value - 6) and end_day), '[]'::jsonb),
    'openInvoices', coalesce((select jsonb_agg(entry order by day desc, updated_at desc, id)
      from receipts where payment_day is null), '[]'::jsonb),
    'collections', coalesce((select jsonb_agg(entry order by payment_day desc, updated_at desc, id)
      from receipts where payment_day between start_day and end_day), '[]'::jsonb),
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
  ) into snapshot;
  return snapshot;
end;
$$;

-- Keep the existing receipt and line-item validation, including reference uniqueness.
do $migration$
declare
  definition text := pg_get_functiondef('public.luckyme_write_v2(text,text,jsonb)'::regprocedure);
  lock_start constant text := '      -- Lock the receipt through the upsert before replacing its line items.';
  upsert_end constant text := '        confirmation = null, updated_at = clock_timestamp();';
  validate constant text := $validation$
      if p_data ? 'invoiceStatus' then
        invoice_state := p_data->>'invoiceStatus';
        if invoice_state is null or invoice_state not in ('paid', 'unpaid') then
          raise exception 'Choose Paid or Unpaid.' using errcode = '22023';
        end if;
        if jsonb_typeof(p_data->'customerName') is distinct from 'string' then
          raise exception 'Enter a valid customer name.' using errcode = '22023';
        end if;
        buyer_name := regexp_replace(p_data->>'customerName', '^\s+|\s+$', '', 'g');
        if char_length(buyer_name) > 120 or (invoice_state = 'unpaid' and buyer_name = '') then
          raise exception 'Enter a valid customer name.' using errcode = '22023';
        end if;
        if invoice_state = 'unpaid' then
          payment_method := 'cashless';
          if coalesce(p_data->'confirmation', 'null'::jsonb) <> 'null'::jsonb then
            raise exception 'Remove the payment confirmation before saving as unpaid.' using errcode = '22023';
          end if;
        else
          if payment_method <> 'cash' and jsonb_typeof(p_data->'confirmation') is distinct from 'object' then
            raise exception 'Confirm the funds received before marking the invoice paid.' using errcode = '22023';
          end if;
          payment_day := luckyme.business_day(case when payment_method = 'cash' then p_data->>'paidDay'
            else p_data#>>'{confirmation,receivedDay}' end);
          if payment_day < business_date then
            raise exception 'Payment date cannot be before the sale date.' using errcode = '22023';
          end if;
        end if;
      end if;

$validation$;
  revised_upsert_end constant text := $upsert$        confirmation = null, updated_at = clock_timestamp(),
        customer_name = excluded.customer_name, invoice_status = excluded.invoice_status, paid_day = excluded.paid_day
      where case when invoice_state is null then luckyme.sales.invoice_status is null
        else luckyme.sales.updated_at = (p_data->>'expectedUpdatedAt')::timestamptz end;
      if not found then
        raise exception 'This sale has changed. Reopen it before saving.' using errcode = '22023';
      end if;$upsert$;
  legacy_guard constant text := $legacy$        confirmation = null, updated_at = clock_timestamp()
      where luckyme.sales.invoice_status is null;
      if not found then
        raise exception 'This sale has changed. Reopen it before saving.' using errcode = '22023';
      end if;$legacy$;
begin
  if strpos(definition, lock_start) = 0 or strpos(definition, upsert_end) = 0 then
    raise exception 'Unexpected receipt writer definition';
  end if;
  definition := replace(definition, '  payment_method text;', '  payment_method text;' || chr(10) ||
    '  invoice_state text;' || chr(10) || '  buyer_name text := '''';' || chr(10) || '  payment_day date;');
  definition := replace(definition, lock_start, validate || lock_start);
  definition := replace(definition, 'insert into luckyme.sales(id, day, payment, note, confirmation)',
    'insert into luckyme.sales(id, day, payment, note, confirmation, customer_name, invoice_status, paid_day)');
  definition := replace(definition, 'values (entry_uuid, business_date, payment_method, entry_note, null)',
    'values (entry_uuid, business_date, payment_method, entry_note, null, buyer_name, invoice_state, payment_day)');
  execute replace(definition, upsert_end, revised_upsert_end);

  definition := pg_get_functiondef('public.luckyme_write(text,text,jsonb)'::regprocedure);
  if strpos(definition, upsert_end) = 0 then
    raise exception 'Unexpected legacy receipt writer definition';
  end if;
  execute replace(definition, upsert_end, legacy_guard);
end;
$migration$;

commit;

