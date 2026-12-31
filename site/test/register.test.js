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

  const productDay = '2004-01-19';
  const productCounts = {
    detergent: {startingBreakdown: {ariel: 35, breeze: 24, wings: 114, surf: 28, tide: 28}, closing: 225, waste: 1},
    fabcon: {startingBreakdown: {del: 30, 'downy-antibac': 28, 'downy-passion': 28, 'champion-antibac': 12, surf: 30}, closing: 125},
  };
  await writeInventory(productDay, productCounts);
  const itemized = buildReport(productDay, 'day', await overview(productDay));
  assert.equal(itemized.inventory.detergent.opening, 229);
  assert.equal(itemized.inventory.fabcon.opening, 128);
  assert.equal(itemized.inventory.detergent.washDoses, 3);
  assert.deepEqual(itemized.inventory.fabcon.startingBreakdown, productCounts.fabcon.startingBreakdown);
  await assert.rejects(() => writeInventory(productDay, {
    ...productCounts, detergent: {startingBreakdown: {del: 30}},
  }), {code: '22023'});
  await assert.rejects(() => writeInventory(productDay, {
    ...productCounts, detergent: {startingBreakdown: {ariel: -1}},
  }), {code: '22023'});

  await writeInventory(productDay, {detergent: {starting: 229, closing: 224}, fabcon: {starting: 128, closing: 124}});
  assert.equal((await overview(productDay)).stock[productDay].detergent.startingBreakdown.wings, 114);
  await writeInventory(productDay, { ...productCounts, detergent: {startingBreakdown: {ariel: 0}, closing: null} });
  assert.equal((await overview(productDay)).stock[productDay].detergent.starting, 0);
  await write('inventory', productDay, {detergent: {starting: 40, closing: 35}, fabcon: {starting: 128, closing: 124}});
  const manual = (await overview(productDay)).stock[productDay];
  assert.deepEqual(manual.detergent.startingBreakdown, {});
  assert.equal(manual.detergent.starting, 40);
  assert.equal(manual.fabcon.startingBreakdown.surf, 30);
  const carriedProductDay = buildReport('2004-01-20', 'day', await overview('2004-01-20'));
  assert.equal(carriedProductDay.inventory.detergent.opening, 35);
  assert.deepEqual(carriedProductDay.inventory.detergent.startingBreakdown, {});

  const recordedCloseDay = '2004-01-21';
  const itemizedClose = {
    detergent: {starting: 229, closingBreakdown: {ariel: 34, breeze: 24, wings: 97, surf: 28, tide: 28}, waste: 0},
    fabcon: {starting: 128, closingBreakdown: {del: 30, 'downy-antibac': 21, 'downy-passion': 28, 'champion-antibac': 12, surf: 24}, waste: 0},
  };
  await writeInventory(recordedCloseDay, itemizedClose);
  const recordedClose = buildReport(recordedCloseDay, 'day', await overview(recordedCloseDay));
  assert.equal(recordedClose.inventory.detergent.closing, 211);
  assert.equal(recordedClose.inventory.fabcon.closing, 115);
  assert.deepEqual(recordedClose.inventory.fabcon.closingBreakdown, itemizedClose.fabcon.closingBreakdown);
  await writeInventory(recordedCloseDay, {detergent: {starting: 229, closing: 211}, fabcon: {starting: 128, closing: 115}});
  assert.equal((await overview(recordedCloseDay)).stock[recordedCloseDay].detergent.closingBreakdown.wings, 97);
  const inheritedClose = buildReport('2004-01-22', 'day', await overview('2004-01-22'));
  assert.equal(inheritedClose.inventory.detergent.opening, 211);
  assert.equal(inheritedClose.inventory.fabcon.opening, 115);
  assert.deepEqual(inheritedClose.inventory.detergent.carriedBreakdown, itemizedClose.detergent.closingBreakdown);
  await writeInventory('2004-01-22', {detergent: {starting: 13}, fabcon: {starting: null}});
  const override = buildReport('2004-01-22', 'day', await overview('2004-01-22'));
  assert.deepEqual(override.inventory.detergent.carriedBreakdown, {});
  assert.deepEqual(override.inventory.fabcon.carriedBreakdown, itemizedClose.fabcon.closingBreakdown);
  await assert.rejects(() => writeInventory(recordedCloseDay, {
    ...itemizedClose, detergent: {closingBreakdown: {ariel: -1}},
  }), {code: '22023'});
  await write('inventory', recordedCloseDay, {detergent: {starting: 229, closing: 210}, fabcon: {starting: 128, closing: 115}});
  assert.deepEqual((await overview(recordedCloseDay)).stock[recordedCloseDay].detergent.closingBreakdown, {});

  const usageDay = '2004-03-23';
  const usageSaleId = '01a00000-0000-4000-a000-000000000023';
  const supplySale = {
    day: usageDay, payment: 'cash', note: '', doseUsageVersion: 1,
    lines: [
      {type: 'full', quantity: 18, unitPrice: 18800},
      {type: 'detergent-ariel', quantity: 1, unitPrice: 2000, supplyUse: 'replacement'},
      {type: 'fabcon-downy-antibac', quantity: 8, unitPrice: 1500, supplyUse: 'replacement'},
      {type: 'fabcon-downy-passion', quantity: 1, unitPrice: 1800, supplyUse: 'take-home'},
    ],
  };
  await write('sales', usageSaleId, supplySale);
  await assert.rejects(() => write('sales', usageSaleId, {...supplySale, doseUsageVersion: undefined}), /Refresh the register/);
  apiVersion = '';
  await assert.rejects(() => write('sales', usageSaleId, supplySale), /Refresh the register/);
  apiVersion = '_v2';
  await writeInventory(usageDay, {
    detergent: {starting: 229, closing: 211}, fabcon: {starting: 128, closing: 114, extraWashDoses: 1},
  });
  await writeInventory(usageDay, {detergent: {starting: 229, closing: 211}, fabcon: {starting: 128, closing: 114}});
  const usageReport = buildReport(usageDay, 'day', await overview(usageDay));
  assert.equal(usageReport.dailyWash, 18);
  assert.equal(usageReport.inventory.detergent.washDoses, 18);
  assert.equal(usageReport.inventory.detergent.difference, 0);
  assert.equal(usageReport.inventory.fabcon.washDoses, 13);
  assert.equal(usageReport.inventory.fabcon.expectedWashDoses, 19);
  assert.equal(usageReport.inventory.fabcon.estimatedClosing, 108);
  assert.equal(usageReport.inventory.fabcon.difference, -6);
  assert.equal(usageReport.inventory.fabcon.usage['take-home'], 1);
  await write('sales', usageSaleId, {...supplySale, lines: supplySale.lines.map(line =>
    line.supplyUse === 'take-home' ? {...line, supplyUse: 'extra'} : line)});
  assert.equal(buildReport(usageDay, 'day', await overview(usageDay)).inventory.fabcon.expectedWashDoses, 20);

  const saveCashCount = async (day, count) =>
    (await db.query('select public.luckyme_write_cash_count($1,$2) as result', [day, JSON.stringify(count)])).rows[0].result;
  const depositDay = '2004-01-08';
  const cashSale = {day: depositDay, payment: 'cash', note: '', lines: [{type: 'full', quantity: 2, unitPrice: 18800}]};
  const cashExpense = {day: depositDay, payment: 'cash', amount: 1000, category: 'Water', note: 'Water'};
  await write('sales', '01a00000-0000-4000-a000-000000000011', cashSale);
  await write('sales', '01a00000-0000-4000-a000-000000000012', {...cashSale, payment: 'gcash'});
  await write('expenses', '01a00000-0000-4000-a000-000000000013', cashExpense);
  await write('expenses', '01a00000-0000-4000-a000-000000000014', {...cashExpense, payment: 'gcash'});
  const openingAndCount = {opening: 10000, counted: 34075};
  await write('cash', depositDay, openingAndCount);
  const cashWithoutDeposit = buildReport(depositDay, 'day', await overview(depositDay));
  assert.equal(cashWithoutDeposit.cash.close.difference, -12525);
  await saveCashCount(depositDay, {...openingAndCount, bankDeposit: 12525});
  await assert.rejects(() => saveCashCount(depositDay, {...openingAndCount, bankDeposit: -1}), {code: '22023'});
  await assert.rejects(() => saveCashCount(depositDay, {...openingAndCount, bankDeposit: 1.5}), {code: '22023'});
  await write('cash', depositDay, openingAndCount);
  const cashAfterDeposit = buildReport(depositDay, 'day', await overview(depositDay));
  assert.equal(cashAfterDeposit.cash.close.expected, 34075);
  assert.equal(cashAfterDeposit.cash.close.difference, 0);
  assert.equal(cashAfterDeposit.cash.bankDeposit, 12525);
  assert.equal(cashAfterDeposit.cash.cashIn, 37600);
  assert.equal(cashAfterDeposit.cash.cashOut, 1000);
  assert.equal(cashAfterDeposit.totals.revenue, 75200);
  assert.equal(cashAfterDeposit.totals.expenses, 2000);
  await saveCashCount('2004-01-15', {opening: 15000, counted: null, bankDeposit: 1000});
  await saveCashCount('2004-02-01', {opening: 15000, counted: null, bankDeposit: 2000});
  const weeklyCash = buildReport(depositDay, 'week', await overview(depositDay, 'week')).cash;
  const monthlyCash = buildReport(depositDay, 'month', await overview(depositDay, 'month')).cash;
  assert.equal(weeklyCash.bankDeposit, 12525);
  assert.equal(weeklyCash.days.find(({day}) => day === depositDay).difference, 0);
  assert.equal(monthlyCash.bankDeposit, 13525);
  assert.equal(monthlyCash.movement, 23075);
  assert.equal(monthlyCash.days.find(({day}) => day === '2004-01-15').difference, null);
  await saveCashCount(depositDay, {...openingAndCount, bankDeposit: 0});
  assert.equal((await overview(depositDay)).cashCounts[depositDay].bankDeposit, 0);

  const invoiceId = '01a00000-0000-4000-a000-000000000041';
  const issuedDay = '2004-04-27';
  const paidDay = '2004-05-08';
  const invoice = {
    ...cashSale, day: issuedDay, customerName: '  Maria Santos  ', invoiceStatus: 'unpaid',
    discount: 600, doseUsageVersion: 1, expectedUpdatedAt: null,
  };
  await assert.rejects(() => write('sales', invoiceId, {...invoice, customerName: ' \t '}), /valid customer name/);
  await write('sales', invoiceId, invoice);
  const issuedReport = buildReport(issuedDay, 'day', await overview(issuedDay));
  assert.equal(issuedReport.totals.wash, 2);
  assert.equal(issuedReport.cash.cashIn, 0);
  assert.equal(issuedReport.payments.pending, 37000);
  assert.equal(issuedReport.payments.received, 0);
  assert.deepEqual(issuedReport.unpaidInvoices.map(({id}) => id), [invoiceId]);
  const laterSnapshot = await overview(paidDay);
  const outstanding = laterSnapshot.openInvoices.find(({id}) => id === invoiceId);
  assert.equal(outstanding.customerName, 'Maria Santos');
  assert.equal(laterSnapshot.sales.some(({id}) => id === invoiceId), false);
  const laterReport = buildReport(paidDay, 'day', laterSnapshot);
  assert.deepEqual(laterReport.unpaidInvoices, []);
  assert.ok(laterReport.openInvoices.some(({id}) => id === invoiceId));
  await assert.rejects(() => write('sales', invoiceId, cashSale), /sale has changed/);
  const settle = {...invoice, invoiceStatus: 'paid', paidDay, expectedUpdatedAt: outstanding.updatedAt};
  await assert.rejects(() => write('sales', invoiceId, {...settle, payment: 'gcash'}), /Confirm the funds/);
  await assert.rejects(() => write('sales', invoiceId, {...settle, paidDay: '2004-04-26'}), /Payment date cannot be before/);
  await write('sales', invoiceId, settle);
  await assert.rejects(() => write('sales', invoiceId, settle), /sale has changed/);
  const collectedReport = buildReport(paidDay, 'day', await overview(paidDay));
  assert.equal(collectedReport.collections.find(({id}) => id === invoiceId).paidDay, paidDay);
  assert.equal(collectedReport.openInvoices.some(({id}) => id === invoiceId), false);
  assert.equal(collectedReport.cash.cashIn, 37000);
  assert.equal(collectedReport.payments.received, 37000);
  assert.equal(collectedReport.totals.wash, 0);
  assert.equal(buildReport(issuedDay, 'month', await overview(issuedDay, 'month')).cash.cashIn, 0);

  const gcashId = '01a00000-0000-4000-a000-000000000042';
  await write('sales', gcashId, {...settle, payment: 'gcash', expectedUpdatedAt: null,
    confirmation: {amount: 37000, reference: 'invoice-42', receivedDay: paidDay}});
  const mixedPayments = buildReport(paidDay, 'day', await overview(paidDay));
  assert.equal(mixedPayments.cash.cashIn, 37000);
  assert.equal(mixedPayments.payments.received, 74000);

  const firstStockDay = '2003-12-26';
  const lastStockDay = '2003-12-30';
  const inventoryReport = async (day, period = 'day') => (await db.query(
    'select public.luckyme_inventory_report($1,$2) as result', [day, period],
  )).rows[0].result;
  await writeInventory(firstStockDay, {
    detergent: {starting: 229, closing: 211},
    fabcon: {starting: 128, closing: 115, extraWashDoses: 1},
  });
  await write('sales', '01a00000-0000-4000-a000-000000000043', {
    day: '2003-12-28', payment: 'cash', note: '', doseUsageVersion: 1,
    lines: [
      {type: 'full', quantity: 79, unitPrice: 18800},
      {type: 'detergent-ariel', quantity: 3, unitPrice: 2000, supplyUse: 'extra'},
      {type: 'fabcon-downy-antibac', quantity: 4, unitPrice: 1500, supplyUse: 'extra'},
      {type: 'detergent-tide', quantity: 3, unitPrice: 2000, supplyUse: 'replacement'},
    ],
  });
  await writeInventory(lastStockDay, {
    detergent: {purchased: 60, closing: 202, waste: 2},
    fabcon: {purchased: 70, closing: 130, waste: 1},
  });
  await writeInventory(lastStockDay, {detergent: {closing: 202}, fabcon: {closing: 130}});
  const stock = buildReport(lastStockDay, 'day', await inventoryReport(lastStockDay)).inventoryReconciliation;
  assert.deepEqual(stock.detergent, {
    firstDay: firstStockDay, initialPurchase: 229, purchased: 60, purchasedToday: 60,
    used: 82, waste: 2, expected: 205, actual: 202, variance: -3,
  });
  assert.deepEqual(stock.fabcon, {
    firstDay: firstStockDay, initialPurchase: 128, purchased: 70, purchasedToday: 70,
    used: 84, waste: 1, expected: 113, actual: 130, variance: 17,
  });
  const earlierStock = buildReport('2003-12-29', 'day', await inventoryReport('2003-12-29')).inventoryReconciliation;
  assert.equal(earlierStock.detergent.expected, 147);
  assert.equal(earlierStock.detergent.variance, null);
  await assert.rejects(() => writeInventory(lastStockDay, {
    detergent: {purchased: -2}, fabcon: {},
  }), {code: '22023'});

  await login('stranger');
  await assert.rejects(() => inventoryReport(lastStockDay), {code: '42501'});
  await assert.rejects(() => overview(day), {code: '42501'});
  await assert.rejects(() => writeInventory(day, counts), {code: '42501'});
  await assert.rejects(() => saveCashCount(day, openingAndCount), {code: '42501'});
  await login();
  await assert.rejects(() => inventoryReport(lastStockDay), {code: '42501'});
  await assert.rejects(() => overview(day), {code: '42501'});
  await assert.rejects(() => writeInventory(day, counts), {code: '42501'});
  await assert.rejects(() => saveCashCount(day, openingAndCount), {code: '42501'});
});

test('December 29 unpaid invoices follow the selected day, week, and month', () => {
  const unpaid = (day) => ({
    id: day, day, updatedAt: day + 'T02:00:00Z', invoiceStatus: 'unpaid',
    lines: [{ type: 'full', quantity: 1, unitPrice: 18800 }],
  });
  const sales = ['2026-12-24', '2026-12-29', '2026-12-30'].map(unpaid);
  const data = { sales, openInvoices: sales, expenses: [], stock: {}, cashCounts: {} };
  const scope = (period) => buildReport('2026-12-29', period, data);
  assert.deepEqual(scope('day').unpaidInvoices.map(({day}) => day), ['2026-12-29']);
  assert.equal(scope('day').payments.pending, 18800);
  assert.deepEqual(scope('week').unpaidInvoices.map(({day}) => day), ['2026-12-30', '2026-12-29']);
  assert.equal(scope('month').unpaidInvoices.length, 3);
  assert.equal(scope('day').openInvoices.length, 3);
});
