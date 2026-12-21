export const services = {
  full: { label: 'Full service', wash: 1, dry: 1 },
  wash: { label: 'Wash only', wash: 1, dry: 0, price: 9900 },
  dry: { label: 'Dry + Fold only', wash: 0, dry: 1, price: 11900 },
  jeans: { label: 'Jeans' },
  comforter: { label: 'Comforter' },
  bedsheet: { label: 'Bedsheet' },
  towel: { label: 'Towel' },
};

export const supplies = { detergent: 'Detergent', fabcon: 'Fabcon' };
export const expenseCategories = ['Supplies', 'LPG', 'Electricity', 'Water', 'Rent', 'Labor', 'Maintenance', 'Other'];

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
  if (service !== 'full') return services[service]?.price;
  const promo = openingDate && day >= openingDate && day < shiftDay(openingDate, 60);
  return promo ? 18800 : 19800;
}

export function peso(cents) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency', currency: 'PHP', minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

export function reconcile(opening, received, closing, addOns, loggedWash) {
  const usage = opening === null || closing === null ? null : opening + received - closing;
  const washDoses = usage === null ? null : usage - addOns;
  return { opening, received, closing, addOns, usage, washDoses, difference: washDoses === null ? null : washDoses - loggedWash };
}
