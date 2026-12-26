import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReport } from '../reports.js';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
test('Register access, atomic receipt edits, and daily reports', async (t) => {
  const db = await PGlite.create();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text not null, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated;
  `);
  await db.exec(await readFile(new URL('../../supabase/migrations/20261226020758_luckyme_register.sql', import.meta.url), 'utf8'));
  const [{ day }] = (await db.query("select (current_timestamp at time zone 'Asia/Manila')::date::text as day")).rows;
  const identity = {
    owner: '1cc10104-9bea-4a4e-911d-3e02780ab001',
    staff: '1cc10104-9bea-4a4e-911d-3e02780ab002',
    stranger: '1cc10104-9bea-4a4e-911d-3e02780ab003',
    unverified: '1cc10104-9bea-4a4e-911d-3e02780ab004',
  };
  for (const [role, id] of Object.entries(identity)) {
    await db.query('insert into auth.users values ($1, $2, $3)', [
      id, role + '@example.com', role === 'unverified' ? null : new Date().toISOString(),
    ]);
  }
  await db.exec("insert into luckyme.staff values ('owner@example.com','owner'),('staff@example.com','staff'),('unverified@example.com','staff')");
  const login = async (kind) => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [identity[kind] ?? '']);
    await db.exec(kind ? 'set role authenticated' : 'set role anon');
  };
  let apiVersion = '';
  const read = async (period = 'day') => (await db.query(`select public.luckyme_read${apiVersion}($1,$2) as result`, [day, period])).rows[0].result;
  const write = async (resource, id, entry) => (await db.query(`select public.luckyme_write${apiVersion}($1,$2,$3) as result`, [resource, id, JSON.stringify(entry)])).rows[0].result;
  const saleId = '0000000000004000a000000000000001';
  const secondId = '0000000000004000a000000000000002';
  const sale = {
    day, note: '', payment: 'gcash',
    lines: [
      { type: 'full', quantity: 2, unitPrice: 18800 },
      { type: 'detergent-breeze', quantity: 1, unitPrice: 2300 },
      { type: 'fabcon-downy-passion', quantity: 1, unitPrice: 2000 },
    ],
    confirmation: { amount: 41900, reference: 'TEST 0123', receivedDay: day },
  };

  await login();
  await assert.rejects(read, {code: '42501'});
  await login('stranger');
  await assert.rejects(read, {code: '42501'});
  await assert.rejects(() => write('sales', saleId, sale), {code: '42501'});
  await login('unverified');
  await assert.rejects(read, {code: '42501'});

  await login('owner');
  assert.deepEqual((await read()).sales, []);
  await write('settings', null, {openingDate: day});
  await write('sales', saleId, sale);
  await db.exec('reset role');
  const migrations = new URL('../../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort().slice(1)) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }
  apiVersion = '_v2';
  await login('owner');
  for (const version of ['', '_v2']) {
    apiVersion = version;
    // Hosted PostgreSQL rejects an update without a row filter.
    const [{ definition }] = (await db.query('select pg_get_functiondef($1::regprocedure) as definition',
      [`public.luckyme_write${version}(text,text,jsonb)`])).rows;
    assert.match(definition, /update luckyme\.settings set opening_date[^;]+where singleton = true;/);
    await write('settings', null, {openingDate: ''});
    assert.equal((await read()).openingDate, '');
    await write('settings', null, {openingDate: day});
    assert.equal((await read()).openingDate, day);
  }
  assert.equal((await read()).sales[0].discount, 0);
  await write('sales', saleId, sale);
  await assert.rejects(() => write('sales', secondId, {
    ...sale, confirmation: {...sale.confirmation, reference: 'test0123'},
  }), {code: '23505'});
  await assert.rejects(() => write('sales', saleId, {
    ...sale, lines: [...sale.lines, {type: 'invalid', quantity: 1, unitPrice: 10}],
  }), {code: '22023'});
  await assert.rejects(() => write('sales', saleId, {
    ...sale, confirmation: {...sale.confirmation, amount: 100},
  }), {code: '22023'});

  await login('staff');
  assert.equal((await read()).owner, false);
  await assert.rejects(() => write('settings', null, {openingDate: ''}), {code: '42501'});
  await write('expenses', secondId, {day, note: 'Water', category: 'Water', payment: 'cash', amount: 15000});
  await write('inventory', day, {
    detergent: {starting: 10, closing: 7}, fabcon: {starting: 10, closing: 7},
  });
  await write('cash', day, {opening: 40000, counted: 25000});
  const snapshot = await read('month');
  assert.equal(snapshot.openingDate, day);
  assert.equal(snapshot.sales.length, 1);
  assert.equal(snapshot.sales[0].lines.length, 3);
  assert.equal(snapshot.sales[0].lines[0].wash, 2);
  assert.equal(snapshot.sales[0].confirmation.amount, 41900);
  assert.equal(snapshot.expenses[0].amount, 15000);
  assert.equal(snapshot.stock[day].fabcon.closing, 7);
  assert.equal(snapshot.cashCounts[day].counted, 25000);
  const report = buildReport(day, 'day', await read());
  assert.equal(report.payments.received, 41900);
  assert.equal(report.totals.revenue, 41900);
  assert.equal(report.totals.wash, 2);
  assert.equal(report.inventory.detergent.addOns, 1);
  assert.equal(report.inventory.detergent.washDoses, 2);
  assert.equal(report.cash.close.difference, 0);
  await login('owner');
  await write('sales', saleId, {...sale, payment: 'cash', confirmation: null, lines: [sale.lines[0]]});
  assert.equal((await read()).sales[0].lines.length, 1);
  assert.equal((await read()).sales[0].confirmation, null);

  const discountedSale = { ...sale, discount: 2525, confirmation: { ...sale.confirmation, amount: 39375 }};
  await write('sales', saleId, discountedSale);
  await assert.rejects(() => write('sales', saleId, { ...discountedSale, discount: -1 }), {code: '22023'});
  await assert.rejects(() => write('sales', saleId, { ...discountedSale, discount: 41901 }), /Discount cannot exceed/);
  await assert.rejects(() => write('sales', saleId, { ...discountedSale, confirmation: sale.confirmation }), /amount received must match/);
  const saved = (await read()).sales[0];
  assert.equal(saved.discount, 2525);
  assert.equal(saved.confirmation.amount, 39375);
  apiVersion = '';
  await assert.rejects(() => write('sales', saleId, sale), /Refresh the register/);
  apiVersion = '_v2';
  // An edit through v2 may omit the field; keep the stored amount.
  await write('sales', saleId, { ...sale, confirmation: discountedSale.confirmation });
  const discounted = buildReport(day, 'day', await read());
  assert.equal(discounted.totals.revenue, 39375);
  assert.equal(discounted.totals.discount, 2525);
  assert.equal(discounted.payments.received, 39375);
  assert.equal(discounted.inventory.detergent.addOns, 1);
  assert.equal(discounted.totals.wash, 2);
  await write('sales', saleId, { ...discountedSale, payment: 'cash', confirmation: null });
  assert.equal(buildReport(day, 'week', await read('week')).cash.close.expected, 64375);
  await write('sales', saleId, { ...discountedSale, discount: 41900, payment: 'cash', confirmation: null });
  assert.equal(buildReport(day, 'day', await read()).cash.close.cashIn, 0);

  const overview = async (day, period = 'day') =>
    (await db.query('select public.luckyme_overview($1,$2) as result', [day, period])).rows[0].result;
  const writeInventory = async (day, counts) =>
    (await db.query('select public.luckyme_write_inventory($1,$2) as result', [day, JSON.stringify(counts)])).rows[0].result;
  await write('sales', '01a00000-0000-4000-a000-000000000001', {
    day: '2003-12-21', payment: 'cash', note: '', lines: [{type: 'detergent-breeze', quantity: 8, unitPrice: 2300}],
  });
  const empty = await overview('2003-12-21');
  assert.equal(buildReport('2003-12-21', 'day', empty).loadAverages, null);
  await write('sales', '01a00000-0000-4000-a000-000000000002', {
    day: '2003-12-22', payment: 'cash', note: '', lines: [
      {type: 'full', quantity: 2, unitPrice: 19800},
      {type: 'extra-dry', quantity: 3, unitPrice: 3000},
    ],
  });
  await write('sales', '01a00000-0000-4000-a000-000000000003', {
    day: '2004-01-05', payment: 'gcash', note: '', lines: [{type: 'dry', quantity: 4, unitPrice: 11900}],
  });
  const historical = await overview('2004-01-05', 'month');
  assert.deepEqual(historical.loadHistory, {firstDay: '2003-12-22', total: 6});
  const overviewReport = buildReport('2004-01-05', 'month', historical);
  assert.deepEqual(overviewReport.loadAverages, {firstDay: '2003-12-22', week: 2, month: 3, year: 3});
  assert.equal(overviewReport.totals.loads, 4);
  assert.equal(overviewReport.trend.at(-1).dry, 4);
  assert.equal((await overview('2003-12-28')).loadHistory.total, 2);

  await login('staff');
  await writeInventory('2004-01-04', {
    detergent: {starting: 20, closing: 15, waste: 2},
    fabcon: {starting: 18, closing: 12, waste: 3},
  });
  const counts = {detergent: {starting: null, closing: 12, waste: 3}, fabcon: {starting: null, closing: 11, waste: 1}};
  await writeInventory('2004-01-05', counts);
  await writeInventory('2004-01-06', {
    detergent: {starting: null, closing: null, waste: 1},
    fabcon: {starting: null, closing: null, waste: 0},
  });
  await writeInventory('2004-01-12', {
    detergent: {starting: null, closing: null, waste: 2},
    fabcon: {starting: null, closing: null, waste: 0},
  });
  await assert.rejects(() => writeInventory('2004-01-05', { ...counts, fabcon: { ...counts.fabcon, waste: -1 } }), {code: '22023'});
  await assert.rejects(() => writeInventory('2004-01-05', { ...counts, fabcon: { ...counts.fabcon, waste: 1.5 } }), {code: '22023'});

  // Older register tabs can save counts without overwriting recorded waste.
  await write('inventory', '2004-01-05', {
    detergent: {starting: null, closing: 12}, fabcon: {starting: null, closing: 11},
  });
  const dayWithWaste = buildReport('2004-01-05', 'day', await overview('2004-01-05'));
  assert.equal(dayWithWaste.inventory.detergent.opening, 15);
  assert.equal(dayWithWaste.inventory.detergent.waste, 3);
  assert.equal(dayWithWaste.inventory.detergent.washDoses, 0);
  assert.equal(dayWithWaste.inventory.fabcon.washDoses, 0);
  assert.deepEqual(dayWithWaste.wasteTotals, {detergent: 3, fabcon: 1});
  assert.deepEqual((await overview('2004-01-05', 'week')).wasteTotals, {detergent: 4, fabcon: 1});
  assert.deepEqual((await overview('2004-01-05', 'month')).wasteTotals, {detergent: 8, fabcon: 4});
  const followingDay = buildReport('2004-01-06', 'day', await overview('2004-01-06'));
  assert.equal(followingDay.inventory.detergent.opening, 12);
  assert.equal(followingDay.inventory.detergent.washDoses, null);
  await writeInventory('2004-01-05', { ...counts, detergent: { ...counts.detergent, waste: 0 } });
  assert.equal((await overview('2004-01-05')).wasteTotals.detergent, 0);

  await login('stranger');
  await assert.rejects(() => overview(day), {code: '42501'});
  await assert.rejects(() => writeInventory(day, counts), {code: '42501'});
  await login();
  await assert.rejects(() => overview(day), {code: '42501'});
  await assert.rejects(() => writeInventory(day, counts), {code: '42501'});
});
