import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReport } from '../reports.js';
import { readFile } from 'node:fs/promises';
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
  const read = async (period = 'day') => (await db.query('select public.luckyme_read($1,$2) as result', [day, period])).rows[0].result;
  const write = async (resource, id, entry) => (await db.query('select public.luckyme_write($1,$2,$3) as result', [resource, id, JSON.stringify(entry)])).rows[0].result;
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
});
