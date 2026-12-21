import { expenseCategories, peso, servicePrice, services, shiftDay, shopDate, supplies } from './model.js';

const paths = {
  washer: '<rect x="3" y="2.5" width="18" height="19" rx="3"/><path d="M3 7.5h18M6.5 5h.2m3 0h.2"/><circle cx="12" cy="14" r="4"/><path d="M8.2 14q1.8-1.8 3.8 0t3.8 0"/>',
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  sales: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM8.5 8h7m-7 4h7m-7 4h4"/>',
  inventory: '<path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10M7.5 5l9 4"/>',
  expenses: '<path d="M19 7V5a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V6m17 7h-4a2 2 0 0 0 0 4h4"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="2.5" fill="currentColor" stroke="none"/>',
  dry: '<path d="M3 8h11a2 2 0 1 0-2-2M3 12h16a2 2 0 1 1-2 2M3 16h8a2 2 0 1 1-2 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  left: '<path d="m14 7-5 5 5 5"/>',
  right: '<path d="m10 7 5 5-5 5"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  drop: '<path d="M12 2c4 5 7 8 7 12a7 7 0 1 1-14 0c0-4 3-7 7-12zM8 14a4 4 0 0 0 4 4"/>',
  flower: '<path d="M12 8c-4-7 7-7 4 0 8-1 5 9-1 5 3 7-7 8-6 1-6 5-10-4-3-5-4-5 4-8 6-1z"/><circle cx="12" cy="11" r="1"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  edit: '<path d="m13 6 5 5M4 20l5-1L20 8a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15z"/>',
};

function icon(name, className = '') {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

const views = { overview: 'Overview', sales: 'Sales', inventory: 'Inventory', expenses: 'Expenses' };
const main = document.querySelector('#main');
const shell = document.querySelector('#shell');
const dialog = document.querySelector('#entry');
const notice = document.querySelector('#notice');
const state = { view: 'overview', day: shopDate(), period: 'day', data: null };
let requestNumber = 0;
let noticeTimeout;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function formatted(day, options) {
  return new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', ...options }).format(new Date(day + 'T00:00:00Z'));
}

const shortDate = (day) => formatted(day, { month: 'short', day: 'numeric' });
const fullDate = (day) => formatted(day, { month: 'long', day: 'numeric', year: 'numeric' });
const cents = (value) => Math.round(Number(value) * 100);

function rangeLabel(data) {
  if (data.period === 'day') return fullDate(data.day);
  return `${shortDate(data.start)} – ${shortDate(data.end)}, ${data.end.slice(0, 4)}`;
}

async function api(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function renderNav() {
  shell.innerHTML = `
    <aside class="sidebar">
      <button class="brand" data-view="overview" aria-label="LuckyMe Laundry overview">
        <span class="brand-mark">${icon('washer')}</span>
        <span><b>LuckyMe</b><small>LAUNDRY</small></span>
      </button>
      <nav class="navigation" aria-label="Main navigation">
        ${Object.entries(views).map(([key, label]) => `
          <button data-view="${key}" ${state.view === key ? 'aria-current="page"' : ''}>
            ${icon(key)}<span>${label}</span>
          </button>`).join('')}
      </nav>
      <button class="settings-link" data-action="settings">${icon('settings')}<span>Pricing settings</span></button>
    </aside>`;
}

async function load() {
  const currentRequest = ++requestNumber;
  const params = new URLSearchParams({ day: state.day, period: state.view === 'inventory' ? 'day' : state.period });
  main.setAttribute('aria-busy', 'true');
  try {
    const data = await api('/api/shop?' + params);
    if (currentRequest !== requestNumber) return;
    state.data = data;
    render();
  } catch (error) {
    if (currentRequest !== requestNumber) return;
    state.data = null;
    main.innerHTML = `<div class="panel loading"><h1>Couldn’t load shop records</h1>
      <p>${escapeHtml(error.message)}</p><button class="button primary" data-action="reload">Try again</button></div>`;
  } finally {
    if (currentRequest === requestNumber) main.setAttribute('aria-busy', 'false');
  }
}

function action(label, type, iconName = 'plus', className = 'primary') {
  return `<button class="button ${className}" data-action="${type}">${icon(iconName)}${label}</button>`;
}

function pageHeader(title, description, button = '') {
  return `<header class="page-header">
    <div><h1>${title}</h1><p>${description}</p></div>
    <div class="header-actions">${button}
      <button class="button icon-button mobile-settings" data-action="settings" aria-label="Pricing settings">${icon('settings')}</button>
    </div>
  </header>`;
}

function dateControls(data, withPeriods = true) {
  const periodName = data.period === 'day' ? 'day' : data.period;
  return `<div class="date-toolbar">
    <div class="date-picker" aria-label="Report date">
      <button class="icon-button" data-shift="-1" aria-label="Previous ${periodName}" ${data.start <= '2000-01-01' ? 'disabled' : ''}>${icon('left')}</button>
      <label class="date-field">${icon('cal')}<span>${fullDate(data.day)}</span>
        <input type="date" id="view-date" aria-label="Choose report date" value="${data.day}" min="2000-01-01" max="${shopDate()}">
      </label>
      <button class="icon-button" data-shift="1" aria-label="Next ${periodName}" ${data.end >= shopDate() ? 'disabled' : ''}>${icon('right')}</button>
    </div>
    ${withPeriods ? `<div class="periods" aria-label="Report period">${Object.entries({ day: 'Day', week: 'Week', month: 'Month' })
      .map(([key, label]) => `<button data-period="${key}" aria-pressed="${data.period === key}">${label}</button>`).join('')}</div>` : ''}
  </div>`;
}

function metric(iconName, color, value, label) {
  return `<article class="metric panel">
    <span class="tile-icon ${color}">${icon(iconName)}</span>
    <div class="metric-text"><span>${label}</span><strong>${value}</strong></div>
  </article>`;
}

function cycleChart(trend) {
  const peak = Math.max(1, ...trend.flatMap((entry) => [entry.wash, entry.dry]));
  const step = Math.max(1, Math.ceil(peak / 2));
  const top = step * 2;
  return `<section class="panel chart-panel">
    <div class="panel-heading"><div><h2>Machine cycles</h2><p>7 days ending ${shortDate(trend.at(-1).day)}</p></div>
      <div class="legend"><span><i></i>Wash</span><span><i></i>Dry</span></div>
    </div>
    <div class="chart">
      <div class="axis" aria-hidden="true"><span>${top}</span><span>${step}</span><span>0</span></div>
      <div class="chart-area">
        <div class="gridlines" aria-hidden="true"><i></i><i></i><i></i></div>
        ${trend.map(({ day, wash, dry }) => `
          <div class="chart-day" role="img" aria-label="${shortDate(day)}, ${wash} wash and ${dry} dry cycles">
            <svg viewBox="0 0 36 100" preserveAspectRatio="none" aria-hidden="true">
              <rect x="5" y="${100 - wash / top * 100}" width="11" height="${wash / top * 100}" rx="2" class="wash-bar"/>
              <rect x="20" y="${100 - dry / top * 100}" width="11" height="${dry / top * 100}" rx="2" class="dry-bar"/>
            </svg>
            <span>${formatted(day, { weekday: 'short' })}</span>
          </div>`).join('')}
      </div>
    </div>
  </section>`;
}

function stockSnapshot(data) {
  const count = Object.values(data.inventory).filter((item) => item.closing !== null).length;
  return `<section class="panel stock-panel">
    <div class="panel-heading"><div><h2>Closing inventory</h2><p>${fullDate(data.day)}</p></div></div>
    <div class="stock-list">
      ${Object.entries(supplies).map(([key, label]) => `
        <div class="stock-item">
          <span class="tile-icon ${key === 'detergent' ? 'mint' : 'lavender'}">${icon(key === 'detergent' ? 'drop' : 'flower')}</span>
          <span>${label}</span>
          <strong>${data.inventory[key].closing === null ? 'Pending' : escapeHtml(data.inventory[key].closing) + ' doses'}</strong>
        </div>`).join('')}
    </div>
    <button class="text-button" data-view="inventory">${count < 2 ? 'Enter closing counts' : 'Review closing counts'} ${icon('arrow')}</button>
  </section>`;
}

function rowMarkup(item, isSale, withDate = true) {
  const saleLabel = isSale ? services[item.service].label : '';
  const title = isSale ? saleLabel : escapeHtml(item.note);
  const date = withDate ? shortDate(item.day) + ' · ' : '';
  const description = isSale ? `${item.quantity} × ${peso(item.unitPrice)} · ${item.wash} wash / ${item.dry} dry` : item.category;
  const addOns = isSale && (item.detergent || item.fabcon)
    ? ' · ' + [item.detergent ? item.detergent + ' extra detergent' : '', item.fabcon ? item.fabcon + ' extra Fabcon' : ''].filter(Boolean).join(' + ') : '';
  const amount = isSale ? item.quantity * item.unitPrice + item.addOnTotal : item.amount;
  return `<div class="entry-row">
    <span class="tile-icon ${isSale ? 'mint' : 'peach'}">${icon(isSale ? 'sales' : 'expenses')}</span>
    <div class="entry-description"><strong>${title}</strong><span>${date}${description}${addOns}</span></div>
    <b class="entry-amount">${isSale ? '' : '−'}${peso(amount)}</b>
    <button class="icon-button edit-entry" data-action="${isSale ? 'sale' : 'expense'}" data-id="${item.id}" aria-label="Edit ${isSale ? 'sale' : 'expense'}">${icon('edit')}</button>
  </div>`;
}

function recentActivity(data) {
  const rows = [
    ...data.sales.map((item) => ({ item, isSale: true })),
    ...data.expenses.map((item) => ({ item, isSale: false })),
  ].sort((a, b) => b.item.day.localeCompare(a.item.day) || b.item.updatedAt.localeCompare(a.item.updatedAt)).slice(0, 6);
  return `<section class="panel activity-panel">
    <div class="panel-heading"><div><h2>Recent activity</h2><p>${rangeLabel(data)}</p></div></div>
    ${rows.length ? rows.map(({ item, isSale }) => rowMarkup(item, isSale, data.period !== 'day')).join('') : `
      <div class="empty"><span class="tile-icon mint">${icon('sales')}</span><div>
        <strong>No entries yet</strong><p>Sales and expenses for this period will appear here.</p>
      </div></div>`}
  </section>`;
}

function overview(data) {
  const { totals } = data;
  const label = { day: 'Daily sales', week: 'Weekly sales', month: 'Monthly sales' }[data.period];
  return `${pageHeader('Shop overview', 'Sales, machine cycles, and daily stock.', action('New sale', 'sale'))}
    ${dateControls(data)}
    <div class="overview-summary">
      <section class="sales-hero">
        <div class="hero-content"><span>${label}</span><strong>${peso(totals.revenue)}</strong>
          <p>${totals.orders} ${totals.orders === 1 ? 'sale' : 'sales'} <span>·</span> ${totals.loads} ${totals.loads === 1 ? 'load or item' : 'loads and items'}</p>
        </div>
        <div class="hero-art" aria-hidden="true"><i></i><i></i><i></i><div class="hero-machine"><div class="machine-door"></div></div></div>
      </section>
      <div class="metrics">
        ${metric('washer', 'mint', totals.wash, 'Wash cycles')}
        ${metric('dry', 'lavender', totals.dry, 'Dry cycles')}
        ${metric('expenses', 'peach', peso(totals.expenses), 'Expenses')}
      </div>
    </div>
    <div class="overview-detail">${cycleChart(data.trend)}${stockSnapshot(data)}</div>
    ${recentActivity(data)}`;
}

function ledger(data, isSale) {
  const title = isSale ? 'Sales' : 'Expenses';
  const records = isSale ? data.sales : data.expenses;
  const description = isSale ? 'Log laundry services and supply add-ons.' : 'Track day-to-day shop spending.';
  return `${pageHeader(title, description, action(isSale ? 'New sale' : 'New expense', isSale ? 'sale' : 'expense'))}
    ${dateControls(data)}
    <div class="ledger-metrics">
      ${metric(isSale ? 'sales' : 'expenses', isSale ? 'mint' : 'peach', peso(isSale ? data.totals.revenue : data.totals.expenses), isSale ? 'Total sales' : 'Total expenses')}
      ${isSale ? metric('washer', 'mint', data.totals.wash, 'Wash cycles') + metric('dry', 'lavender', data.totals.dry, 'Dry cycles') : ''}
    </div>
    <section class="panel activity-panel">
      <div class="panel-heading"><div><h2>${isSale ? 'Sale records' : 'Expense records'}</h2><p>${rangeLabel(data)}</p></div></div>
      ${records.length ? records.map((item) => rowMarkup(item, isSale, data.period !== 'day')).join('') : `
        <div class="empty"><span class="tile-icon ${isSale ? 'mint' : 'peach'}">${icon(isSale ? 'sales' : 'expenses')}</span>
        <div><strong>No ${title.toLowerCase()} in this period</strong><p>Use the button above to add your first entry.</p></div></div>`}
    </section>`;
}

function inventoryPanel(data) {
  return `${pageHeader('Inventory', 'Count detergent and Fabcon in doses.', action('Edit counts', 'stock', 'edit'))}
    ${dateControls(data, false)}
    <div class="inventory-grid">
    ${Object.entries(supplies).map(([key, label]) => {
      const item = data.inventory[key];
      let comparison = 'Enter closing counts for this date and the previous day to compare usage.';
      let status = 'pending';
      if (item.difference === 0) {
        comparison = 'Matches logged wash cycles';
        status = 'matched';
      } else if (item.difference !== null) {
        comparison = `${Math.abs(item.difference)} ${Math.abs(item.difference) === 1 ? 'dose' : 'doses'} ${item.difference > 0 ? 'over' : 'under'} logged wash cycles`;
        status = 'variance';
      }
      return `<section class="panel inventory-card">
        <div class="panel-heading"><div class="heading-icon"><span class="tile-icon ${key === 'detergent' ? 'mint' : 'lavender'}">${icon(key === 'detergent' ? 'drop' : 'flower')}</span><h2>${label}</h2></div></div>
        <dl><div><dt>Previous day close</dt><dd>${item.opening ?? 'Pending'}</dd></div>
          <div><dt>Stock received</dt><dd>${item.received}</dd></div>
          <div><dt>Add-on doses sold</dt><dd>${item.addOns}</dd></div>
          <div><dt>Closing count</dt><dd>${item.closing ?? 'Pending'}</dd></div>
          <div><dt>Doses used for washes</dt><dd>${item.washDoses ?? 'Pending'}</dd></div>
          <div><dt>Logged wash cycles</dt><dd>${data.dailyWash}</dd></div>
        </dl>
        <p class="comparison ${status}">${escapeHtml(comparison)}</p>
      </section>`;
    }).join('')}
    </div>
    <p class="inventory-note">One standard dose of each supply is expected per wash. Wash doses are calculated from the previous close plus stock received, less today’s close and add-ons sold.</p>`;
}

function render() {
  const data = state.data;
  if (!data) return;
  renderNav();
  if (state.view === 'overview') main.innerHTML = overview(data);
  if (state.view === 'sales') main.innerHTML = ledger(data, true);
  if (state.view === 'expenses') main.innerHTML = ledger(data, false);
  if (state.view === 'inventory') main.innerHTML = inventoryPanel(data);
}

function field(label, name, value = '', options = {}) {
  const { type = 'number', min = 0, max = 999, step = 1, required = true, detail = '' } = options;
  const limits = type === 'number' ? `min="${min}" max="${max}" step="${step}" inputmode="${step === 1 ? 'numeric' : 'decimal'}"`
    : type === 'date' ? `min="2000-01-01" max="${shopDate()}"` : '';
  return `<label class="field"><span>${label}</span>
    <input type="${type}" name="${name}" value="${escapeHtml(value)}" ${limits} ${required ? 'required' : ''}>
    ${detail ? `<small>${detail}</small>` : ''}
  </label>`;
}

function selectField(label, name, options, selected) {
  return `<label class="field"><span>${label}</span><select name="${name}">
    ${Object.entries(options).map(([value, title]) => `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(title)}</option>`).join('')}
  </select></label>`;
}

const priceInput = { max: 100000, step: 0.01 };
const notesField = (label, value) => `<label class="field"><span>${label}</span><textarea name="note" rows="2" maxlength="240">${escapeHtml(value)}</textarea></label>`;

function saleFields(record) {
  const day = record?.day ?? state.day;
  const service = record?.service ?? 'full';
  const defaultPrice = servicePrice(service, day, state.data.openingDate);
  return `<div class="form-grid">
    ${selectField('Service', 'service', Object.fromEntries(Object.entries(services).map(([key, item]) => [key, item.label])), service)}
    ${field('Sale date', 'day', day, { type: 'date' })}
    ${field('Quantity', 'quantity', record?.quantity ?? 1, { min: 1 })}
    ${field('Unit price (₱)', 'unitPrice', (record?.unitPrice ?? defaultPrice ?? 0) / 100, priceInput)}
    </div>
    <div class="form-grid" id="custom-cycles" ${services[service].wash !== undefined ? 'hidden' : ''}>
      ${field('Wash cycles for this entry', 'wash', record?.wash ?? 0)}
      ${field('Dry cycles for this entry', 'dry', record?.dry ?? 0)}
    </div>
    <div class="sale-preview" id="cycle-preview"></div>
    <fieldset><legend>Supply add-ons</legend><div class="form-grid">
      ${field('Extra detergent doses', 'detergent', record?.detergent ?? 0)}
      ${field('Extra Fabcon doses', 'fabcon', record?.fabcon ?? 0)}
      ${field('Total add-on charge (₱)', 'addOnTotal', (record?.addOnTotal ?? 0) / 100, priceInput)}
    </div></fieldset>
    ${notesField('Notes (optional)', record?.note ?? '')}`;
}

function expenseFields(record) {
  return `<div class="form-grid">
    ${selectField('Category', 'category', Object.fromEntries(expenseCategories.map((category) => [category, category])), record?.category ?? 'Supplies')}
    ${field('Expense date', 'day', record?.day ?? state.day, { type: 'date' })}
    ${field('Amount (₱)', 'amount', record ? record.amount / 100 : '', { min: 0.01, max: 1000000, step: 0.01 })}
  </div>${notesField('What was it for?', record?.note ?? '')}`;
}

function stockFields(data) {
  return `<p class="form-context">${fullDate(data.day)} · One dose is one standard wash portion.</p>${Object.entries(supplies).map(([key, label]) => `
    <fieldset><legend>${label}</legend><div class="form-grid">
      ${field('Total received today', key + 'Received', data.inventory[key].received, { max: 1000000 })}
      ${field('Physical closing count', key + 'Closing', data.inventory[key].closing ?? '', { max: 1000000, required: false, detail: 'Leave blank if still pending.' })}
    </div></fieldset>`).join('')}`;
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function renderSalePreview(form) {
  const data = new FormData(form);
  const quantity = Number(data.get('quantity'));
  const service = services[data.get('service')];
  const wash = service.wash === undefined ? Number(data.get('wash')) : service.wash * quantity;
  const dry = service.dry === undefined ? Number(data.get('dry')) : service.dry * quantity;
  form.querySelector('#custom-cycles').hidden = service.wash !== undefined;
  form.querySelector('#cycle-preview').innerHTML = `<span>${wash} wash · ${dry} dry</span><strong>${peso(quantity * cents(data.get('unitPrice')) + cents(data.get('addOnTotal')))}</strong>`;
}

function openForm(type, id) {
  if (!state.data || dialog.open || main.getAttribute('aria-busy') === 'true') return;
  const record = id ? (type === 'sale' ? state.data.sales : state.data.expenses).find((row) => row.id === id) : null;
  if (id && !record) return;
  const label = {
    sale: record ? 'Edit sale' : 'New sale',
    expense: record ? 'Edit expense' : 'New expense',
    stock: 'Edit inventory counts',
    settings: 'Pricing settings',
  }[type];
  let fields;
  if (type === 'sale') fields = saleFields(record);
  if (type === 'expense') fields = expenseFields(record);
  if (type === 'stock') fields = stockFields(state.data);
  if (type === 'settings') fields = `
    <div class="settings-prices"><span>Full service <b>₱198</b></span><span>Wash only <b>₱99</b></span><span>Dry + Fold <b>₱119</b></span></div>
    ${field('Shop opening date', 'openingDate', state.data.openingDate, { type: 'date', required: false,
      detail: 'Set the opening date to apply ₱188 full-service pricing for the first 60 days.' })}`;
  dialog.innerHTML = `<form data-form="${type}" data-id="${record?.id ?? newId()}" data-day="${state.day}" data-custom-price="${Boolean(record)}">
    <div class="dialog-header"><h2 id="entry-title">${label}</h2><button type="button" class="icon-button" data-action="close" aria-label="Close">${icon('close')}</button></div>
    <div class="dialog-body">${fields}<p class="form-error" role="alert" hidden></p></div>
    <div class="dialog-footer"><button type="button" class="button secondary" data-action="close">Cancel</button>
      <button type="submit" class="button primary">Save ${{ sale: 'sale', expense: 'expense', stock: 'counts', settings: 'settings' }[type]}</button>
    </div>
    </form>`;
  dialog.setAttribute('aria-labelledby', 'entry-title');
  dialog.showModal();
  if (type === 'sale') renderSalePreview(dialog.querySelector('form'));
}

function toast(message) {
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => { notice.hidden = true; }, 3400);
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action: command, view, period, shift, id } = button.dataset;
  if (view) {
    if (view === state.view) return;
    state.view = view;
    renderNav();
    window.scrollTo(0, 0);
    load();
  }
  if (period) {
    state.period = period;
    load();
  }
  if (shift && state.data) {
    const anchor = shift === '-1' ? state.data.start : state.data.end;
    state.day = shiftDay(anchor, Number(shift));
    load();
  }
  if (command === 'close') dialog.close();
  if (command === 'reload') load();
  if (['sale', 'expense', 'stock', 'settings'].includes(command)) openForm(command, id);
});

document.addEventListener('change', (event) => {
  const input = event.target;
  if (input.id === 'view-date' && input.value && input.checkValidity()) {
    state.day = input.value;
    load();
  }
  const form = input.closest('form[data-form="sale"]');
  if (!form || !['service', 'day'].includes(input.name)) return;
  const day = form.elements.day.value;
  const price = day && form.elements.day.checkValidity() ? servicePrice(form.elements.service.value, day, state.data.openingDate) : undefined;
  if (input.name === 'service' || form.dataset.customPrice !== 'true') {
    form.elements.unitPrice.value = price === undefined ? '' : price / 100;
    if (input.name === 'service') form.dataset.customPrice = 'false';
  }
  renderSalePreview(form);
});

dialog.addEventListener('input', (event) => {
  const form = event.target.closest('form[data-form="sale"]');
  if (!form) return;
  if (event.target.name === 'unitPrice') form.dataset.customPrice = 'true';
  renderSalePreview(form);
});

dialog.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const { form: type, day, id } = form.dataset;
  const submit = form.querySelector('[type=submit]');
  if (submit.disabled) return;
  const raw = Object.fromEntries(new FormData(form));
  const errorNode = form.querySelector('.form-error');
  const numeric = (list) => Object.fromEntries(list.map((name) => [name, Number(raw[name])]));
  let endpoint;
  let data;
  if (type === 'sale') {
    endpoint = '/api/sales/' + id;
    data = { ...raw, ...numeric(['quantity', 'wash', 'dry', 'detergent', 'fabcon']),
      unitPrice: cents(raw.unitPrice), addOnTotal: cents(raw.addOnTotal) };
  }
  if (type === 'expense') {
    endpoint = '/api/expenses/' + id;
    data = { ...raw, amount: cents(raw.amount) };
  }
  if (type === 'stock') {
    endpoint = '/api/inventory/' + day;
    data = Object.fromEntries(Object.keys(supplies).map((key) => [
      key, { received: Number(raw[key + 'Received']), closing: raw[key + 'Closing'] === '' ? null : Number(raw[key + 'Closing']) },
    ]));
  }
  if (type === 'settings') {
    endpoint = '/api/settings';
    data = raw;
  }
  submit.disabled = true;
  errorNode.hidden = true;
  try {
    await api(endpoint, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    dialog.close();
    toast({ sale: 'Sale saved', expense: 'Expense saved', stock: 'Closing counts saved', settings: 'Pricing settings saved' }[type]);
    if (data.day) state.day = data.day;
    await load();
  } catch (error) {
    errorNode.textContent = error.message;
    errorNode.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

renderNav();
load();
