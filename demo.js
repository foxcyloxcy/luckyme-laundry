import { dateRange, lineTotals, machineShortcuts, paymentMethods, reconcile, saleItems, salePaid, saleTotals, services, shiftDay, shopDate, supplies } from './model.js?v=checkout-supplies-1';

const today = shopDate();
const sales = [];
const expenses = [];
const stock = new Map();
const cashCounts = new Map();
let openingDate = '';

const exampleServices = ['full', 'wash', 'full', 'dry', 'comforter', 'full'];
const dailyLoads = [18, 14, 19, 15, 23, 21, 17];
const expenseLabels = [
  ['Water', 'Water refill', 18000],
  ['Supplies', 'Detergent refill', 28000],
  ['LPG', 'LPG refill', 80000],
];

function addExamples() {
  const firstDate = shiftDay(today, -6);
  const startingCount = 100;
  const balances = { detergent: startingCount, fabcon: startingCount };
  stock.set(shiftDay(firstDate, -1), {
    detergent: { starting: null, closing: startingCount },
    fabcon: { starting: null, closing: startingCount },
  });
  for (const [index, loads] of dailyLoads.entries()) {
    const day = shiftDay(firstDate, index);
    const orders = exampleServices.map((service, item) => {
      const preset = services[service];
      const quantity = item === 0 ? loads - 7 : item === 2 || item === 5 ? 2 : 1;
      return {
        type: service, quantity,
        unitPrice: preset.price ?? (service === 'comforter' ? 26000 : 19800),
        wash: 1, dry: 1,
      };
    });
    const mixedSale = [
      orders[0], orders[3],
      { type: 'detergent', quantity: 2, unitPrice: 1000 },
      { type: 'fabcon', quantity: 1, unitPrice: 1000 },
    ];
    const dailySales = [mixedSale, ...[1, 2, 4, 5].map((item) => [orders[item]])].map((lines, item) => ({
      id: `sample-sale-${index}-${item}`, day, lines, note: '', updatedAt: `${day} 0${item + 4}:00:00`,
      payment: item === 3 ? 'gcash' : 'cash',
      confirmation: item === 3 && index !== 6
        ? { amount: saleTotals(lines).revenue, reference: `DEMO-GCASH-${index}`, receivedDay: day } : null,
    }));
    sales.push(...dailySales);
    const totals = saleTotals(dailySales.flatMap((sale) => sale.lines));
    const count = Object.fromEntries(Object.keys(supplies).map((key) => {
      const adjustment = index === 1 ? 60 : index === 4 ? 30 : 0;
      const currentCount = balances[key] + adjustment;
      balances[key] = currentCount - totals.wash - totals[key];
      return [key, { starting: adjustment ? currentCount : null, closing: balances[key] }];
    }));
    stock.set(day, count);
    if (index % 2 === 0) {
      const [category, note, amount] = expenseLabels[(index / 2) % expenseLabels.length];
      expenses.push({ id: `sample-expense-${index}`, day, category, note, amount, payment: index === 2 ? 'gcash' : 'cash', updatedAt: day + ' 08:00:00' });
    }
    const opening = 50000;
    const { movement } = cashFlow(dailySales, expenses.filter((expense) => expense.day === day));
    cashCounts.set(day, { opening, counted: day === today ? null : opening + movement - (index === 3 ? 2000 : 0) });
  }
}

addExamples();

function sortedRange(entries, start, end) {
  return entries.filter(({ day }) => day >= start && day <= end)
    .sort((a, b) => b.day.localeCompare(a.day) || b.updatedAt.localeCompare(a.updatedAt));
}

function cycleTotals(receipts) {
  return { ...saleTotals(receipts.flatMap((sale) => sale.lines)), orders: receipts.length };
}

function paymentReport(receipts) {
  const methods = Object.entries(paymentMethods).map(([key, label]) => {
    const salesForMethod = receipts.filter(({ payment = 'cash' }) => payment === key);
    const received = cycleTotals(salesForMethod.filter(salePaid));
    const pending = cycleTotals(salesForMethod.filter((sale) => !salePaid(sale)));
    return { label, received: received.revenue, receivedCount: received.orders, pending: pending.revenue, pendingCount: pending.orders };
  });
  return {
    methods,
    received: methods.reduce((total, method) => total + method.received, 0),
    receivedCount: methods.reduce((total, method) => total + method.receivedCount, 0),
    pending: methods.reduce((total, method) => total + method.pending, 0),
    pendingCount: methods.reduce((total, method) => total + method.pendingCount, 0),
  };
}

function cashFlow(receipts, spending) {
  const cashIn = cycleTotals(receipts.filter(({ payment = 'cash' }) => payment === 'cash')).revenue;
  const cashOut = spending.filter(({ payment = 'cash' }) => payment === 'cash')
    .reduce((sum, { amount }) => sum + amount, 0);
  return { cashIn, cashOut, movement: cashIn - cashOut };
}

function drawerDay(day, receipts, spending) {
  const flow = cashFlow(receipts.filter((sale) => sale.day === day), spending.filter((expense) => expense.day === day));
  const { opening, counted } = cashCounts.get(day) ?? { opening: 0, counted: null };
  const expected = opening + flow.movement;
  return { day, ...flow, opening, counted, expected, difference: counted === null ? null : counted - expected };
}

function cashReport(day, start, end, receipts, spending) {
  const days = new Set([
    ...receipts.map((sale) => sale.day), ...spending.map((expense) => expense.day),
    ...Array.from(cashCounts.keys()).filter((date) => date >= start && date <= end),
  ]);
  const grouped = new Map();
  for (const { lines } of receipts) {
    for (const line of lines) {
      const group = grouped.get(line.type) ?? { quantity: 0, revenue: 0 };
      group.quantity += line.quantity;
      group.revenue += lineTotals(line).revenue;
      grouped.set(line.type, group);
    }
  }
  const items = Object.keys(saleItems).filter((type) => grouped.has(type)).map((type) => ({
    label: saleItems[type].label, ...grouped.get(type),
  }));
  return {
    ...cashFlow(receipts, spending), close: drawerDay(day, receipts, spending),
    days: Array.from(days).sort().reverse().map((date) => drawerDay(date, receipts, spending)), items,
  };
}

function report(day, period) {
  const { start, end } = dateRange(day, period);
  const orders = sortedRange(sales, start, end);
  const spending = sortedRange(expenses, start, end);
  const dailyTotals = cycleTotals(sales.filter((entry) => entry.day === day));
  const dayStock = stock.get(day);
  const previousStock = stock.get(shiftDay(day, -1));
  const inventory = Object.fromEntries(Object.keys(supplies).map((key) => [
    key, reconcile(previousStock?.[key].closing ?? null, dayStock?.[key].starting ?? null,
      dayStock?.[key].closing ?? null, dailyTotals[key], dailyTotals.wash),
  ]));
  return {
    day, period, start, end, dailyWash: dailyTotals.wash, openingDate, inventory, sales: orders, expenses: spending,
    cash: cashReport(day, start, end, orders, spending),
    payments: paymentReport(orders),
    totals: { ...cycleTotals(orders), expenses: spending.reduce((sum, expense) => sum + expense.amount, 0) },
    trend: Array.from({ length: 7 }, (_, index) => {
      const date = shiftDay(day, index - 6);
      return { day: date, ...cycleTotals(sales.filter((entry) => entry.day === date)) };
    }),
  };
}

function save(entries, id, data) {
  const entry = { ...data, id, updatedAt: new Date().toISOString().replace('T', ' ') };
  const index = entries.findIndex((item) => item.id === id);
  if (index < 0) entries.push(entry);
  else entries[index] = entry;
  return entry;
}

function confirmedPayment(id, sale) {
  if (sale.payment === 'cash' || !sale.confirmation) return null;
  const { amount, receivedDay } = sale.confirmation;
  const reference = sale.confirmation.reference.trim();
  if (!Number.isSafeInteger(amount) || amount !== saleTotals(sale.lines).revenue) {
    throw new Error('The amount received must match the sale total.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(receivedDay) || receivedDay > shopDate()) {
    throw new Error('Enter the date the payment was received.');
  }
  if (sale.payment === 'gcash' && !reference) throw new Error('Enter the GCash reference number.');
  const normalize = (value) => value.replace(/\s+/g, '').toUpperCase();
  const duplicate = reference && sales.some((entry) => entry.id !== id && entry.payment === sale.payment
    && entry.confirmation && normalize(entry.confirmation.reference) === normalize(reference));
  if (duplicate) throw new Error('That payment reference is already linked to another sale.');
  return { amount, reference, receivedDay };
}

export async function demoApi(path, options) {
  const url = new URL(path, location.origin);
  if (url.pathname === '/api/shop') {
    return report(url.searchParams.get('day') ?? today, url.searchParams.get('period') ?? 'day');
  }
  const [, , resource, id] = url.pathname.split('/');
  const data = JSON.parse(options.body);
  if (['sales', 'expenses'].includes(resource) && !Object.hasOwn(paymentMethods, data.payment)) {
    throw new Error('Choose how the sale or expense was paid.');
  }
  if (resource === 'sales') {
    if (!Array.isArray(data.lines) || !data.lines.length) throw new Error('Add at least one item to the sale.');
    for (const line of data.lines) {
      if (!Object.hasOwn(saleItems, line.type)) throw new Error('Choose a service or add-on for each item.');
      if (line.machine && machineShortcuts[line.machine]?.type !== line.type) {
        throw new Error('The machine shortcut does not match the selected service.');
      }
      if (!Number.isInteger(line.quantity) || line.quantity < 1 || !Number.isSafeInteger(line.unitPrice) || line.unitPrice < 0) {
        throw new Error('Enter a valid quantity and unit price for each item.');
      }
      const item = saleItems[line.type];
      if (item.wash === undefined && (!line.wash && !line.dry)) {
        throw new Error(`Enter a wash or dry cycle count for ${item.label}.`);
      }
    }
    return save(sales, id, { ...data, confirmation: confirmedPayment(id, data) });
  }
  if (resource === 'expenses') {
    if (!data.note.trim()) throw new Error('Enter what the expense was for.');
    return save(expenses, id, data);
  }
  if (resource === 'inventory') stock.set(id, data);
  if (resource === 'cash') {
    if (![data.opening, data.counted ?? 0].every((amount) => Number.isSafeInteger(amount) && amount >= 0)) {
      throw new Error('Enter valid opening and closing cash amounts.');
    }
    cashCounts.set(id, data);
  }
  if (resource === 'settings') openingDate = data.openingDate;
  return { saved: true };
}
