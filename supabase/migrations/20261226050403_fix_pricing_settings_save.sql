-- Target the single pricing row in both register APIs, including open older tabs.
do $migration$
declare
  signature regprocedure;
  definition text;
  previous_update constant text := $previous$update luckyme.settings set opening_date = case when p_data->>'openingDate' <> ''
        then luckyme.business_day(p_data->>'openingDate') end;$previous$;
  scoped_update constant text := $scoped$update luckyme.settings set opening_date = case when p_data->>'openingDate' <> ''
        then luckyme.business_day(p_data->>'openingDate') end
      where singleton = true;$scoped$;
begin
  foreach signature in array array[
    'public.luckyme_write(text,text,jsonb)'::regprocedure,
    'public.luckyme_write_v2(text,text,jsonb)'::regprocedure
  ] loop
    definition := pg_get_functiondef(signature);
    if strpos(definition, previous_update) = 0 then
      raise exception 'Unexpected pricing update in %', signature;
    end if;
    execute replace(definition, previous_update, scoped_update);
  end loop;
end;
$migration$;
