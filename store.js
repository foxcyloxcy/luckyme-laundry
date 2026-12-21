import { DatabaseSync } from 'node:sqlite';
import { dateRange, expenseCategories, reconcile, services, shiftDay, supplies } from './public/model.js';

export class InputError extends Error {}

export function validDay(day) {
  if (typeof day !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(day)) {
    throw new InputError('Choose a valid date.');
  }
  const parsed = new Date(day + 'T00:00:00Z');
  if (isNaN(parsed) || parsed.toISOString().slice(0, 10) !== day) {
    throw new InputError('Choose a valid date.');
  }
  return day;
}

function count(value, max = 1000000, min = 0) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new InputError('Enter a whole number within the allowed range.');
  }
  return value;
}

function entryId(id) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new InputError('Invalid entry ID.');
  return id;
}

function note(value) {
  if (typeof value !== 'string' || value.length > 240) throw new InputError('Use up to 240 characters.');
  return value.trim();
}

const salesColumns = `id, day, service, quantity, unit_price AS unitPrice,
  wash, dry, detergent, fabcon, add_on_total AS addOnTotal, note, updated_at AS updatedAt`;
const expenseColumns = 'id, day, category, amount, note, updated_at AS updatedAt';
const saleAmount = 'quantity * unit_price + add_on_total';

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, service TEXT NOT NULL, quantity INTEGER NOT NULL,
      unit_price INTEGER NOT NULL, wash INTEGER NOT NULL, dry INTEGER NOT NULL,
      detergent INTEGER NOT NULL, fabcon INTEGER NOT NULL, add_on_total INTEGER NOT NULL,
      note TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sales_day ON sales(day);
    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL,
      note TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
    CREATE INDEX IF NOT EXISTS expenses_day ON expenses(day);
    CREATE TABLE IF NOT EXISTS inventory (
      day TEXT PRIMARY KEY, detergent_received INTEGER NOT NULL, detergent_close INTEGER,
      fabcon_received INTEGER NOT NULL, fabcon_close INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  `);

  function saveSale(id, data) {
    const { service, quantity, unitPrice, detergent, fabcon, addOnTotal } = data;
    if (!Object.hasOwn(services, service)) throw new InputError('Choose a service.');
    count(quantity, 999, 1);
    count(detergent, 999);
    count(fabcon, 999);
    count(addOnTotal, 10000000);
    if (addOnTotal && !detergent && !fabcon) throw new InputError('Add a detergent or Fabcon dose for the add-on charge.');
    const preset = services[service];
    const wash = preset.wash === undefined ? count(data.wash, 999) : preset.wash * quantity;
    const dry = preset.dry === undefined ? count(data.dry, 999) : preset.dry * quantity;
    if (!wash && !dry) throw new InputError('Enter at least one wash or dry cycle for this service.');
    return db.prepare(`
      INSERT INTO sales (id, day, service, quantity, unit_price, wash, dry, detergent, fabcon, add_on_total, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET day=excluded.day, service=excluded.service, quantity=excluded.quantity,
        unit_price=excluded.unit_price, wash=excluded.wash, dry=excluded.dry,
        detergent=excluded.detergent, fabcon=excluded.fabcon, add_on_total=excluded.add_on_total,
        note=excluded.note, updated_at=CURRENT_TIMESTAMP
      RETURNING ${salesColumns}
    `).get(entryId(id), validDay(data.day), service, quantity, count(unitPrice, 10000000),
      wash, dry, detergent, fabcon, addOnTotal, note(data.note));
  }

  function saveExpense(id, data) {
    if (!expenseCategories.includes(data.category)) throw new InputError('Choose an expense category.');
    const description = note(data.note);
    if (!description) throw new InputError('Enter what the expense was for.');
    return db.prepare(`
      INSERT INTO expenses (id, day, category, amount, note)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET day=excluded.day, category=excluded.category, amount=excluded.amount,
        note=excluded.note, updated_at=CURRENT_TIMESTAMP
      RETURNING ${expenseColumns}
    `).get(entryId(id), validDay(data.day), data.category, count(data.amount, 100000000, 1), description);
  }

  function saveInventory(day, data) {
    const { detergent, fabcon } = data;
    if (!detergent || !fabcon) throw new InputError('Enter the detergent and Fabcon counts.');
    const closing = (item) => item.closing === null ? null : count(item.closing);
    db.prepare(`
      INSERT INTO inventory (day, detergent_received, detergent_close, fabcon_received, fabcon_close)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(day) DO UPDATE SET detergent_received=excluded.detergent_received,
        detergent_close=excluded.detergent_close, fabcon_received=excluded.fabcon_received,
        fabcon_close=excluded.fabcon_close
    `).run(validDay(day), count(detergent.received), closing(detergent), count(fabcon.received), closing(fabcon));
  }

  function setOpeningDate(day) {
    if (day !== '') validDay(day);
    db.prepare("INSERT INTO settings VALUES ('openingDate', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(day);
  }

  function snapshot(day, period) {
    validDay(day);
    const { start, end } = dateRange(day, period);
    const sales = db.prepare(`SELECT ${salesColumns} FROM sales WHERE day BETWEEN ? AND ? ORDER BY day DESC, updated_at DESC, id`).all(start, end);
    const expenses = db.prepare(`SELECT ${expenseColumns} FROM expenses WHERE day BETWEEN ? AND ? ORDER BY day DESC, updated_at DESC, id`).all(start, end);
    const totals = sales.reduce((sum, sale) => {
      sum.revenue += sale.quantity * sale.unitPrice + sale.addOnTotal;
      sum.wash += sale.wash;
      sum.dry += sale.dry;
      sum.loads += sale.quantity;
      return sum;
    }, { revenue: 0, wash: 0, dry: 0, loads: 0, orders: sales.length });
    totals.expenses = expenses.reduce((total, expense) => total + expense.amount, 0);

    const previous = shiftDay(day, -1);
    const close = db.prepare('SELECT * FROM inventory WHERE day = ?');
    const todayStock = close.get(day);
    const priorStock = close.get(previous);
    const stockSales = db.prepare(`SELECT COALESCE(SUM(wash), 0) AS wash,
      COALESCE(SUM(detergent), 0) AS detergent, COALESCE(SUM(fabcon), 0) AS fabcon FROM sales WHERE day = ?`).get(day);
    const inventory = Object.fromEntries(Object.keys(supplies).map((key) => [
      key, reconcile(priorStock?.[key + '_close'] ?? null, todayStock?.[key + '_received'] ?? 0,
        todayStock?.[key + '_close'] ?? null, stockSales[key], stockSales.wash),
    ]));
    const chartStart = shiftDay(day, -6);
    const entries = db.prepare(`SELECT day, SUM(wash) AS wash, SUM(dry) AS dry, SUM(${saleAmount}) AS revenue
      FROM sales WHERE day BETWEEN ? AND ? GROUP BY day`).all(chartStart, day);
    const byDay = new Map(entries.map((entry) => [entry.day, entry]));
    const trend = Array.from({ length: 7 }, (_, index) => {
      const date = shiftDay(chartStart, index);
      return byDay.get(date) ?? { day: date, wash: 0, dry: 0, revenue: 0 };
    });
    const openingDate = db.prepare("SELECT value FROM settings WHERE key = 'openingDate'").get()?.value ?? '';
    return { day, period, start, end, totals, sales, expenses, inventory, dailyWash: stockSales.wash, trend, openingDate };
  }

  return { saveSale, saveExpense, saveInventory, setOpeningDate, snapshot, close: () => db.close() };
}
