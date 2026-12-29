export const services = {
  full: { label: 'Full service', wash: 1, dry: 1, detail: 'Max 7 kg · detergent, fabcon & fold included' },
  wash: { label: 'Wash only', wash: 1, dry: 0, price: 9900, detail: 'Detergent & fabcon included' },
  dry: { label: 'Dry + Fold only', wash: 0, dry: 1, price: 11900 },
  jeans: { label: 'Jeans', detail: 'Max 5 kg' },
  comforter: { label: 'Comforter' },
  'comforter-single': { label: 'Comforter · Single', price: 20000, wash: 1, dry: 1 },
  'comforter-double': { label: 'Comforter · Double', price: 23000, wash: 1, dry: 1 },
  'comforter-queen': { label: 'Comforter · Queen', price: 26000, wash: 1, dry: 1 },
  'comforter-king': { label: 'Comforter · King', price: 29000, wash: 1, dry: 1 },
  bedsheet: { label: 'Bedsheets', detail: 'Max 5 kg' },
  towel: { label: 'Towels', detail: 'Max 5 kg' },
};

export const supplies = { detergent: 'Detergent', fabcon: 'Fabcon' };
export const supplyUses = { replacement: 'Replaces regular dose', extra: 'Extra dose in wash', 'take-home': 'Taken home' };
export const inventoryProducts = {
  detergent: { ariel: 'Ariel', breeze: 'Breeze', wings: 'Wings', surf: 'Surf detergent', tide: 'Tide' },
  fabcon: {
    del: 'Del',
    'downy-antibac': 'Downy Antibac',
    'downy-passion': 'Downy Passion',
    'champion-antibac': 'Champion Antibac',
    surf: 'Surf fabcon',
  },
};
export const supplyOptions = {
  detergent: {
    'detergent-breeze': { label: 'Breeze', price: 2300 },
    'detergent-surf': { label: 'Surf', price: 1500 },
    'detergent-tide': { label: 'Tide', price: 2000 },
    'detergent-ariel': { label: 'Ariel', price: 2000 },
  },
  fabcon: {
    'fabcon-downy-antibac': { label: 'Downy Antibac', price: 1500 },
    'fabcon-downy-passion': { label: 'Downy Passion', price: 2000 },
    'fabcon-champion-antibac': { label: 'Champion Antibac', price: 1500 },
  },
};

export const addOns = {
  'extra-dry': { label: 'Extra dry', price: 3000, wash: 0, dry: 0, detail: '10 minutes' },
  'pre-wash': { label: 'Pre-wash', price: 5000, wash: 0, dry: 0 },
  'stain-treatment': { label: 'Stain treatment', price: 5000, wash: 0, dry: 0, detail: 'Up to 5 pieces' },
  detergent: { label: 'Extra detergent', wash: 0, dry: 0, supply: 'detergent', legacy: true },
  fabcon: { label: 'Extra fabcon', wash: 0, dry: 0, supply: 'fabcon', legacy: true },
  ...Object.fromEntries(Object.entries(supplyOptions).flatMap(([supply, entries]) =>
    Object.entries(entries).map(([key, item]) => [key, { ...item, wash: 0, dry: 0, supply }]))),
};
export const saleItems = { ...services, ...addOns };
export const expenseCategories = ['Supplies', 'LPG', 'Electricity', 'Water', 'Rent', 'Labor', 'Maintenance', 'Other'];
export const paymentMethods = { cash: 'Cash', gcash: 'GCash', cashless: 'Other cashless' };
export const machineShortcuts = Object.fromEntries(['wash', 'dry'].flatMap((type) =>
  [1, 2, 3].map((number) => {
    const label = type === 'wash' ? 'Washer' : 'Dryer';
    return [`${type}-${number}`, { type, label: `${label} ${number}` }];
  })));

export function salePaid(sale) {
  if (sale.invoiceStatus != null) return sale.invoiceStatus === 'paid';
  return (sale.payment ?? 'cash') === 'cash' || sale.confirmation != null;
}

export function salePaymentDay(sale) {
  return salePaid(sale) ? sale.paidDay ?? sale.day : null;
}

const shopCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function shopDate(now = new Date()) {
  return shopCalendar.format(now);
}

export function shiftDay(day, days) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function dateRange(day, period) {
  if (period === 'week') {
    const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
    const start = shiftDay(day, -((weekday + 6) % 7));
    return { start, end: shiftDay(start, 6) };
  }
  if (period === 'month') {
    const date = new Date(day.slice(0, 7) + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + 1);
    return { start: day.slice(0, 7) + '-01', end: shiftDay(date.toISOString().slice(0, 10), -1) };
  }
  return { start: day, end: day };
}

export function servicePrice(service, day, openingDate) {
  if (service !== 'full') return saleItems[service]?.price;
  const promo = openingDate && day >= openingDate && day < shiftDay(openingDate, 60);
  return promo ? 18800 : 19800;
}

export function peso(cents) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency', currency: 'PHP', minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

export function lineTotals(line) {
  const item = saleItems[line.type];
  return {
    revenue: line.quantity * line.unitPrice,
    wash: item.wash === undefined ? line.wash : item.wash * line.quantity,
    dry: item.dry === undefined ? line.dry : item.dry * line.quantity,
    loads: Object.hasOwn(addOns, line.type) ? 0 : line.quantity,
    detergent: item.supply === 'detergent' ? line.quantity : 0,
    fabcon: item.supply === 'fabcon' ? line.quantity : 0,
  };
}

export function saleTotals(lines, discount = 0) {
  const totals = { revenue: 0, wash: 0, dry: 0, loads: 0, detergent: 0, fabcon: 0 };
  for (const line of lines) {
    const subtotal = lineTotals(line);
    for (const key of Object.keys(totals)) totals[key] += subtotal[key];
  }
  totals.revenue -= discount;
  return totals;
}

export function reconcile(carried, starting, closing, addOns, expectedWashDoses, waste = 0, otherStockOut = addOns) {
  const opening = starting ?? carried;
  const estimatedClosing = opening === null ? null : opening - expectedWashDoses - otherStockOut - waste;
  const washDoses = opening === null || closing === null ? null : opening - closing - otherStockOut - waste;
  return { carried, starting, opening, closing, addOns, waste, expectedWashDoses, estimatedClosing, washDoses,
    difference: washDoses === null ? null : washDoses - expectedWashDoses };
}
