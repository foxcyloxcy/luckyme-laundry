import { dateRange, reconcile, services, shiftDay, shopDate, supplies } from './model.js';

const today = shopDate();
const sales = [];
const expenses = [];
const stock = new Map();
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
    detergent: { received: 0, closing: startingCount },
    fabcon: { received: 0, closing: startingCount },
  });
  for (const [index, loads] of dailyLoads.entries()) {
    const day = shiftDay(firstDate, index);
    const orders = exampleServices.map((service, item) => {
      const preset = services[service];
      const quantity = item === 0 ? loads - 7 : item === 2 || item === 5 ? 2 : 1;
      return {
        id: `sample-sale-${index}-${item}`, day, service, quantity,
        unitPrice: preset.price ?? (service === 'comforter' ? 26000 : 19800),
        wash: (preset.wash ?? 1) * quantity, dry: (preset.dry ?? 1) * quantity,
        detergent: item === 0 ? 2 : 0, fabcon: item === 2 ? 1 : 0,
        addOnTotal: item === 0 ? 2000 : item === 2 ? 1000 : 0, note: '',
        updatedAt: `${day} 0${item + 1}:00:00`,
      };
    });
    sales.push(...orders);
    const count = Object.fromEntries(Object.keys(supplies).map((key) => {
      const received = index === 3 ? 60 : index === 6 ? 30 : 0;
      balances[key] += received - orders.reduce((total, order) => total + order.wash + order[key], 0);
      return [key, { received, closing: balances[key] }];
    }));
    stock.set(day, count);
    if (index % 2 === 0) {
      const [category, note, amount] = expenseLabels[(index / 2) % expenseLabels.length];
      expenses.push({ id: `sample-expense-${index}`, day, category, note, amount, updatedAt: day + ' 08:00:00' });
    }
  }
}

addExamples();

function orderTotal(order) {
  return order.quantity * order.unitPrice + order.addOnTotal;
}

function sortedRange(entries, start, end) {
  return entries.filter(({ day }) => day >= start && day <= end)
    .sort((a, b) => b.day.localeCompare(a.day) || b.updatedAt.localeCompare(a.updatedAt));
}

function cycleTotals(orders) {
  return orders.reduce((sum, order) => ({
    revenue: sum.revenue + orderTotal(order),
    wash: sum.wash + order.wash,
    dry: sum.dry + order.dry,
    loads: sum.loads + order.quantity,
    orders: sum.orders + 1,
  }), { revenue: 0, wash: 0, dry: 0, loads: 0, orders: 0 });
}

function report(day, period) {
  const { start, end } = dateRange(day, period);
  const orders = sortedRange(sales, start, end);
  const spending = sortedRange(expenses, start, end);
  const todayOrders = sales.filter((entry) => entry.day === day);
  const dailyWash = cycleTotals(todayOrders).wash;
  const dayStock = stock.get(day);
  const previousStock = stock.get(shiftDay(day, -1));
  const inventory = Object.fromEntries(Object.keys(supplies).map((key) => [
    key, reconcile(previousStock?.[key].closing ?? null, dayStock?.[key].received ?? 0,
      dayStock?.[key].closing ?? null, todayOrders.reduce((sum, order) => sum + order[key], 0), dailyWash),
  ]));
  return {
    day, period, start, end, dailyWash, openingDate, inventory, sales: orders, expenses: spending,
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

export async function demoApi(path, options) {
  const url = new URL(path, location.origin);
  if (url.pathname === '/api/shop') {
    return report(url.searchParams.get('day') ?? today, url.searchParams.get('period') ?? 'day');
  }
  const [, , resource, id] = url.pathname.split('/');
  const data = JSON.parse(options.body);
  if (resource === 'sales') {
    const preset = services[data.service];
    const wash = preset.wash === undefined ? data.wash : preset.wash * data.quantity;
    const dry = preset.dry === undefined ? data.dry : preset.dry * data.quantity;
    if (!wash && !dry) throw new Error('Enter at least one wash or dry cycle for this service.');
    if (data.addOnTotal && !data.detergent && !data.fabcon) {
      throw new Error('Add a detergent or Fabcon dose for the add-on charge.');
    }
    return save(sales, id, { ...data, wash, dry });
  }
  if (resource === 'expenses') {
    if (!data.note.trim()) throw new Error('Enter what the expense was for.');
    return save(expenses, id, data);
  }
  if (resource === 'inventory') stock.set(id, data);
  if (resource === 'settings') openingDate = data.openingDate;
  return { saved: true };
}
