import assert from 'node:assert/strict';
import test from 'node:test';
import { dateRange, servicePrice, shopDate } from '../public/model.js';
import { openStore } from '../store.js';

const day = '2026-12-21';
const saleId = 'a'.repeat(32);
const entry = {
  day, service: 'full', quantity: 2, unitPrice: 18800, wash: 99, dry: 99,
  detergent: 1, fabcon: 2, addOnTotal: 1500, note: '',
};

test('recorded sales scale standard cycles and retries preserve totals', (t) => {
  const store = openStore(':memory:');
  t.after(store.close);
  store.saveSale(saleId, entry);
  store.saveSale(saleId, entry);
  const report = store.snapshot(day, 'day');
  assert.deepEqual(report.totals, { revenue: 39100, wash: 2, dry: 2, loads: 2, orders: 1, expenses: 0 });
  store.saveSale(saleId, { ...entry, service: 'dry', quantity: 1, unitPrice: 11900 });
  assert.equal(store.snapshot(day, 'day').totals.wash, 0);
  assert.equal(store.snapshot(day, 'day').totals.dry, 1);
  store.saveSale(saleId, { ...entry, service: 'wash', quantity: 3, unitPrice: 9900 });
  assert.equal(store.snapshot(day, 'day').totals.wash, 3);
  assert.equal(store.snapshot(day, 'day').totals.dry, 0);
});

test('closing stock subtracts extra doses, includes receipts, and keeps missing counts pending', (t) => {
  const store = openStore(':memory:');
  t.after(store.close);
  store.saveInventory('2026-12-20', {
    detergent: { received: 0, closing: 9 }, fabcon: { received: 0, closing: 5 },
  });
  store.saveSale(saleId, entry);
  store.saveInventory(day, {
    detergent: { received: 10, closing: 16 }, fabcon: { received: 0, closing: null },
  });
  const { inventory } = store.snapshot(day, 'day');
  assert.deepEqual(inventory.detergent, { opening: 9, received: 10, closing: 16, addOns: 1, usage: 3, washDoses: 2, difference: 0 });
  assert.equal(inventory.fabcon.washDoses, null);
  store.saveInventory(day, {
    detergent: { received: 10, closing: 16 }, fabcon: { received: 0, closing: 0 },
  });
  assert.equal(store.snapshot(day, 'day').inventory.fabcon.difference, 1);
  assert.equal(store.snapshot('2026-12-23', 'day').inventory.detergent.opening, null);
});

test('specialty cycles are explicit and costs aggregate for the selected period', (t) => {
  const store = openStore(':memory:');
  t.after(store.close);
  store.saveSale(saleId, { ...entry, service: 'comforter', wash: 1, dry: 2 });
  assert.throws(() => store.saveSale('b'.repeat(32), { ...entry, service: 'towel', wash: 0, dry: 0 }));
  store.saveExpense('c'.repeat(32), { day: '2026-12-22', category: 'LPG', amount: 39900, note: 'Refill' });
  assert.equal(store.snapshot(day, 'day').totals.expenses, 0);
  assert.equal(store.snapshot(day, 'week').totals.expenses, 39900);
  assert.equal(store.snapshot(day, 'month').totals.wash, 1);
  assert.equal(store.snapshot(day, 'month').totals.dry, 2);
});

test('business dates use Manila midnight and promo ends exactly 60 days after opening', () => {
  assert.equal(shopDate(new Date('2026-12-20T16:30:00Z')), day);
  assert.deepEqual(dateRange(day, 'week'), { start: day, end: '2026-12-27' });
  assert.deepEqual(dateRange(day, 'month'), { start: '2026-12-01', end: '2026-12-31' });
  assert.equal(servicePrice('full', day, ''), 19800);
  assert.equal(servicePrice('full', '2026-12-20', day), 19800);
  assert.equal(servicePrice('full', day, day), 18800);
  assert.equal(servicePrice('full', '2027-02-18', day), 18800);
  assert.equal(servicePrice('full', '2027-02-19', day), 19800);
});
