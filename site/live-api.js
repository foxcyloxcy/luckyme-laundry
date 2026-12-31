import { createClient } from '@supabase/supabase-js';
import { buildReport } from './reports.js';
import { shopDate } from './model.js';

// Supabase's browser key is public. The signed-in user and database policies authorize each request.
const supabase = createClient("https://kxzkfxrskrcvsyarisuy.supabase.co", "sb_publishable_dwfZNjMb8jVoI41yyaFd2Q_q4vso08V", {
  auth: { flowType: 'pkce' },
});

export const auth = supabase.auth;

const dailyWriteEndpoints = new Map([
  ['inventory', 'luckyme_write_inventory'],
  ['cash', 'luckyme_write_cash_count'],
]);

export async function api(path, options) {
  const url = new URL(path, location.origin);
  if (url.pathname === '/api/shop') {
    const day = url.searchParams.get('day') ?? shopDate();
    const period = url.searchParams.get('period') ?? 'day';
    const endpoint = url.searchParams.has('inventory') ? 'luckyme_inventory_report'
      : url.searchParams.has('overview') ? 'luckyme_overview' : 'luckyme_read_v2';
    const { data, error } = await supabase.rpc(endpoint, { p_day: day, p_period: period });
    if (error) throw error;
    return buildReport(day, period, data);
  }
  const [, scope, resource, id] = url.pathname.split('/');
  if (scope !== 'api' || options?.method !== 'PUT') throw Error('Unknown register request.');
  const entry = JSON.parse(options.body);
  const dailyWrite = dailyWriteEndpoints.get(resource);
  const { data, error } = dailyWrite
    ? await supabase.rpc(dailyWrite, { p_day: id, p_data: entry })
    : await supabase.rpc('luckyme_write_v2', { p_resource: resource, p_id: id ?? null, p_data: entry });
  if (error) throw error;
  return data;
}
