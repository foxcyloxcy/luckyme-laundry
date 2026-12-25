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
export const addOns = {
  'extra-dry': { label: 'Extra dry', price: 3000, wash: 0, dry: 0, detail: '10 minutes' },
  'pre-wash': { label: 'Pre-wash', price: 5000, wash: 0, dry: 0 },
  'stain-treatment': { label: 'Stain treatment', price: 5000, wash: 0, dry: 0, detail: 'Up to 5 pieces' },
  detergent: { label: 'Extra detergent', menuLabel: 'Premium detergent', wash: 0, dry: 0, supply: 'detergent', detail: 'Price varies by brand' },
  fabcon: { label: 'Extra fabcon', menuLabel: 'Premium fabcon', wash: 0, dry: 0, supply: 'fabcon', detail: 'Price varies by brand' },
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
  return (sale.payment ?? 'cash') === 'cash' || sale.confirmation != null;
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

export function saleTotals(lines) {
  const totals = { revenue: 0, wash: 0, dry: 0, loads: 0, detergent: 0, fabcon: 0 };
  for (const line of lines) {
    const subtotal = lineTotals(line);
    for (const key of Object.keys(totals)) totals[key] += subtotal[key];
  }
  return totals;
}

export function reconcile(carried, starting, closing, addOns, loggedWash) {
  const opening = starting ?? carried;
  const washDoses = opening === null || closing === null ? null : opening - closing - addOns;
  return { carried, starting, opening, closing, addOns, washDoses, difference: washDoses === null ? null : washDoses - loggedWash };
}
