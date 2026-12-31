import { dateRange, lineTotals, paymentMethods, reconcile, saleItems, salePaid, salePaymentDay, saleTotals, shiftDay, supplies } from './model.js';

function sortedRange(entries, start, end) {
  return entries.filter(({ day }) => day >= start && day <= end)
    .sort((a, b) => b.day.localeCompare(a.day) || b.updatedAt.localeCompare(a.updatedAt));
}

function cycleTotals(receipts) {
  const discount = receipts.reduce((sum, sale) => sum + (sale.discount ?? 0), 0);
  return { ...saleTotals(receipts.flatMap((sale) => sale.lines), discount), discount, orders: receipts.length };
}

function paymentReport(collections, unpaid) {
  const pendingMethod = (sale) => sale.invoiceStatus === 'unpaid' ? 'unselected' : sale.payment;
  const labels = { ...paymentMethods };
  if (unpaid.some((sale) => pendingMethod(sale) === 'unselected')) labels.unselected = 'Awaiting payment';
  const methods = Object.entries(labels).map(([key, label]) => {
    const received = cycleTotals(collections.filter(({ payment = 'cash' }) => payment === key));
    const pending = cycleTotals(unpaid.filter((sale) => pendingMethod(sale) === key));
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

function cashFlow(collections, spending) {
  const cashIn = cycleTotals(collections.filter(({ payment = 'cash' }) => payment === 'cash')).revenue;
  const cashOut = spending.filter(({ payment = 'cash' }) => payment === 'cash')
    .reduce((sum, { amount }) => sum + amount, 0);
  return { cashIn, cashOut };
}

function drawerDay(day, collections, spending, cashCounts) {
  const { cashIn, cashOut } = cashFlow(collections.filter((sale) => salePaymentDay(sale) === day), spending.filter((expense) => expense.day === day));
  const { opening = 0, counted = null, bankDeposit = 0 } = cashCounts.get(day) ?? {};
  const movement = cashIn - cashOut - bankDeposit;
  const expected = opening + movement;
  return { day, cashIn, cashOut, bankDeposit, movement, opening, counted, expected, difference: counted === null ? null : counted - expected };
}

function cashReport(day, start, end, receipts, collections, spending, cashCounts) {
  const days = new Set([
    ...receipts.map((sale) => sale.day), ...collections.map(salePaymentDay), ...spending.map((expense) => expense.day),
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
  const daily = Array.from(days).sort().reverse().map((date) => drawerDay(date, collections, spending, cashCounts));
  const bankDeposit = daily.reduce((sum, entry) => sum + entry.bankDeposit, 0);
  const { cashIn, cashOut } = cashFlow(collections, spending);
  return {
    cashIn, cashOut, bankDeposit, movement: cashIn - cashOut - bankDeposit,
    close: daily.find((entry) => entry.day === day) ?? drawerDay(day, collections, spending, cashCounts),
    days: daily, items,
  };
}

function loadAverages(day, history) {
  if (!history?.firstDay) return null;
  const { total, firstDay } = history;
  const firstMonday = Date.parse(dateRange(firstDay, 'week').start);
  const lastMonday = Date.parse(dateRange(day, 'week').start);
  const weeks = (lastMonday - firstMonday) / (7 * 24 * 60 * 60 * 1000) + 1;
  const yearDifference = Number(day.slice(0, 4)) - Number(firstDay.slice(0, 4));
  const monthDifference = Number(day.slice(5, 7)) - Number(firstDay.slice(5, 7));
  return {
    firstDay,
    week: total / weeks,
    month: total / (yearDifference * 12 + monthDifference + 1),
    year: total / (yearDifference + 1),
  };
}

export function buildReport(day, period, data) {
  const { sales, expenses, openingDate, owner } = data;
  const stock = new Map(Object.entries(data.stock));
  const cashCounts = new Map(Object.entries(data.cashCounts));
  const { start, end } = dateRange(day, period);
  const orders = sortedRange(sales, start, end);
  const unpaidInvoices = orders.filter((sale) => !salePaid(sale));
  const collections = (data.collections ?? sales).filter((sale) => {
    const receivedDay = salePaymentDay(sale);
    return receivedDay && receivedDay >= start && receivedDay <= end;
  });
  const openInvoices = (data.openInvoices ?? sales).filter((sale) => !salePaid(sale));
  const spending = sortedRange(expenses, start, end);
  const dailySales = sales.filter((entry) => entry.day === day);
  const dailyTotals = cycleTotals(dailySales);
  const dayStock = stock.get(day);
  const previousStock = stock.get(shiftDay(day, -1));
  const usage = Object.fromEntries(Object.keys(supplies).map((key) => [
    key, { replacement: 0, extra: 0, 'take-home': 0, unclassified: 0 },
  ]));
  for (const { lines } of dailySales) {
    for (const { type, supplyUse, quantity } of lines) {
      const supply = saleItems[type].supply;
      if (supply) usage[supply][supplyUse ?? 'unclassified'] += quantity;
    }
  }
  const inventory = Object.fromEntries(Object.keys(supplies).map((key) => {
    const classified = usage[key];
    const extraWashDoses = dayStock?.[key].extraWashDoses ?? 0;
    const extraDoses = classified.extra + extraWashDoses;
    const otherStockOut = classified['take-home'] + classified.unclassified;
    return [key, {
      ...reconcile(previousStock?.[key].closing ?? null, dayStock?.[key].starting ?? null,
        dayStock?.[key].closing ?? null, dailyTotals[key], dailyTotals.wash + extraDoses, dayStock?.[key].waste ?? 0, otherStockOut),
      usage: classified, extraDoses, extraWashDoses,
      startingBreakdown: dayStock?.[key].startingBreakdown ?? {},
      carriedBreakdown: dayStock?.[key].starting == null ? previousStock?.[key].closingBreakdown ?? {} : {},
      closingBreakdown: dayStock?.[key].closingBreakdown ?? {},
    }];
  }));
  return {
    day, period, start, end, dailyWash: dailyTotals.wash, openingDate, owner, inventory, sales: orders, expenses: spending,
    inventoryReconciliation: data.reconciliation && Object.fromEntries(Object.entries(data.reconciliation).map(([key, stock]) => {
      const expected = stock.initialPurchase === null ? null : stock.initialPurchase + stock.purchased - stock.used - stock.waste;
      const actual = inventory[key].closing;
      return [key, { ...stock, expected, actual, variance: actual === null || expected === null ? null : actual - expected }];
    })),
    collections, unpaidInvoices, openInvoices, outstanding: cycleTotals(openInvoices).revenue,
    wasteTotals: data.wasteTotals ?? { detergent: 0, fabcon: 0 },
    loadAverages: loadAverages(day, data.loadHistory),
    cash: cashReport(day, start, end, orders, collections, spending, cashCounts),
    payments: paymentReport(collections, unpaidInvoices),
    totals: { ...cycleTotals(orders), expenses: spending.reduce((sum, expense) => sum + expense.amount, 0) },
    trend: Array.from({ length: 7 }, (_, index) => {
      const date = shiftDay(day, index - 6);
      return { day: date, ...cycleTotals(sales.filter((entry) => entry.day === date)) };
    }),
  };
}
