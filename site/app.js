import { api, auth } from './live-api.js';
import { registerError } from './errors.js';
import { addOns, expenseCategories, inventoryProducts, lineTotals, machineShortcuts, paymentMethods, peso, saleItems, salePaid, salePaymentDay, saleTotals, servicePrice, services, shiftDay, shopDate, supplies, supplyOptions, supplyUses } from './model.js';

const paths = {
  washer: '<rect x="3" y="2.5" width="18" height="19" rx="3"/><path d="M3 7.5h18M6.5 5h.2m3 0h.2"/><circle cx="12" cy="14" r="4"/><path d="M8.2 14q1.8-1.8 3.8 0t3.8 0"/>',
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  sales: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM8.5 8h7m-7 4h7m-7 4h4"/>',
  inventory: '<path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10M7.5 5l9 4"/>',
  expenses: '<path d="M19 7V5a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V6m17 7h-4a2 2 0 0 0 0 4h4"/>',
  cash: '<rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 12h.2m10.6 0h.2"/>',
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
  logout: '<path d="M10 4H5v16h5m3-12 4 4-4 4m-4-4h12"/>',
};

function icon(name, className = '') {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

const views = { overview: 'Overview', sales: 'Sales', cash: 'Cash', inventory: 'Inventory', expenses: 'Expenses' };
const main = document.querySelector('#main');
const shell = document.querySelector('#shell');
const dialog = document.querySelector('#entry');
const notice = document.querySelector('#notice');
const state = { view: 'overview', day: shopDate(), period: 'day', data: null, paymentBreakdownOpen: false, salesView: 'register', invoiceFilter: 'all' };
let quickSale = { id: newId(), day: shopDate(), lines: [] };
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

function renderNav() {
  shell.innerHTML = `
    <aside class="sidebar">
      <button class="brand" data-view="overview" aria-label="LuckyMe Laundry overview">
        <img class="brand-mark" src="./luckyme-washer.webp" alt="" width="49" height="49">
        <span><b>LuckyMe</b><small>LAUNDRY</small></span>
      </button>
      <nav class="navigation" aria-label="Main navigation">
        ${Object.entries(views).map(([key, label]) => `
          <button data-view="${key}" ${state.view === key ? 'aria-current="page"' : ''}>
            ${icon(key)}<span>${label}</span>
          </button>`).join('')}
      </nav>
      <div class="account-actions">
        ${state.data?.owner ? `<button class="settings-link" data-action="settings" aria-label="Pricing settings">${icon('settings')}<span>Pricing settings</span></button>` : ''}
        <button class="settings-link" data-action="sign-out" aria-label="Sign out">${icon('logout')}<span>Sign out</span></button>
      </div>
    </aside>`;
}

function showSignIn(createAccount = false, feedback = '') {
  requestNumber += 1;
  state.data = null;
  state.view = 'overview';
  state.day = shopDate();
  state.period = 'day';
  state.salesView = 'register';
  quickSale = { id: newId(), day: shopDate(), lines: [] };
  if (dialog.open) dialog.close();
  shell.replaceChildren();
  main.removeAttribute('aria-busy');
  main.classList.add('sign-in');
  main.innerHTML = `<section class="panel sign-in-card">
    <img src="./luckyme-washer.webp" alt="" width="70" height="70">
    <h1>${createAccount ? 'Set up staff login' : 'LuckyMe Laundry'}</h1>
    <p>${createAccount ? 'Use the email approved by your shop owner.' : 'Sign in to the shop register.'}</p>
    <form data-account="${createAccount ? 'signup' : 'signin'}">
      <label class="field"><span>Email</span><input type="email" name="email" autocomplete="username" required></label>
      <label class="field"><span>Password</span><input type="password" name="password" required
        autocomplete="${createAccount ? 'new-password' : 'current-password'}" ${createAccount ? 'minlength="12"' : ''}></label>
      <p class="form-error" role="alert" ${feedback ? '' : 'hidden'}>${escapeHtml(feedback)}</p>
      <button class="button primary" type="submit">${createAccount ? 'Create login' : 'Sign in'}</button>
      <button class="text-button" type="button" data-action="${createAccount ? 'login-mode' : 'signup-mode'}">
        ${createAccount ? 'Back to sign in' : 'Set up staff login'}
      </button>
    </form>
  </section>`;
}

function showRegister() {
  main.classList.remove('sign-in');
  renderNav();
  load();
}

async function load() {
  const currentRequest = ++requestNumber;
  const params = new URLSearchParams({ day: state.day, period: state.period });
  if (state.view === 'overview') params.set('overview', 'true');
  if (state.view === 'inventory') params.set('inventory', 'true');
  main.setAttribute('aria-busy', 'true');
  try {
    const data = await api('/api/shop?' + params);
    if (currentRequest !== requestNumber) return;
    state.data = data;
    render();
  } catch (error) {
    if (currentRequest !== requestNumber) return;
    state.data = null;
    main.innerHTML = `<div class="panel loading"><div role="alert"><h1>Couldn’t load shop records</h1>
      <p>${escapeHtml(registerError(error, 'read'))}</p></div><button class="button primary" data-action="reload">Try again</button></div>`;
  } finally {
    if (currentRequest === requestNumber) main.setAttribute('aria-busy', 'false');
  }
}

function action(label, type, iconName = 'plus', className = 'primary') {
  return `<button class="button ${className}" data-action="${type}">${icon(iconName)}${label}</button>`;
}

function pageHeader(title, description, button = '') {
  return `<header class="page-header">
    <div class="page-heading"><h1>${title}</h1>
      ${description ? `<p class="page-description">${description}</p>` : ''}</div>
    ${button ? `<div class="header-actions">${button}</div>` : ''}
  </header>`;
}

function dateControls(data, withPeriods = true, compactDate = false) {
  const periodName = data.period === 'day' ? 'day' : data.period;
  const dateLabel = compactDate
    ? formatted(data.day, { month: 'short', day: 'numeric', year: 'numeric' }) : fullDate(data.day);
  return `<div class="date-toolbar">
    <div class="date-picker" aria-label="Report date">
      <button class="icon-button" data-shift="-1" aria-label="Previous ${periodName}" ${data.start <= '2000-01-01' ? 'disabled' : ''}>${icon('left')}</button>
      <label class="date-field">${icon('cal')}<span>${dateLabel}</span>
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

function wasteSummary(data) {
  const title = { day: 'Daily waste', week: 'Weekly waste', month: 'Monthly waste' }[data.period];
  return `<div class="waste-summary">
    <h3>${title}</h3>
    <dl>${Object.entries(supplies).map(([key, label]) => {
      const amount = data.wasteTotals[key];
      return `<div><dt>${label}</dt><dd>${amount} ${amount === 1 ? 'dose' : 'doses'}</dd></div>`;
    }).join('')}</dl>
  </div>`;
}

function stockSnapshot(data) {
  const count = Object.values(data.inventory).filter((item) => item.closing !== null).length;
  return `<section class="panel stock-panel">
    <div class="panel-heading"><div><h2>Closing inventory</h2><p>${fullDate(data.day)}</p></div></div>
    <div class="stock-list">
      ${Object.entries(supplies).map(([key, label]) => `
        <div class="stock-item">
          <span class="tile-icon ${key === 'detergent' ? 'sky' : 'gold'}">${icon(key === 'detergent' ? 'drop' : 'flower')}</span>
          <span>${label}</span>
          <strong>${data.inventory[key].closing === null ? 'Pending' : escapeHtml(data.inventory[key].closing) + ' doses'}</strong>
        </div>`).join('')}
    </div>
    ${wasteSummary(data)}
    <button class="text-button" data-view="inventory">${count < 2 ? 'Enter closing counts' : 'Review closing counts'} ${icon('arrow')}</button>
  </section>`;
}

function rowMarkup(item, isSale, withDate = true) {
  const discount = isSale ? item.discount ?? 0 : 0;
  const totals = isSale ? saleTotals(item.lines, discount) : null;
  const singleLine = item.lines?.length === 1;
  const service = isSale ? (singleLine ? saleItems[item.lines[0].type].label : `Sale · ${item.lines.length} items`) : '';
  const title = isSale ? item.customerName || service : item.note;
  const date = withDate ? shortDate(item.day) + ' · ' : '';
  const payment = item.invoiceStatus === 'unpaid' ? '' : paymentMethods[item.payment ?? 'cash'];
  const paymentStatus = isSale ? (salePaid(item) ? 'Paid' : 'Unpaid') : '';
  const paidDay = isSale ? salePaymentDay(item) : null;
  const description = isSale
    ? item.lines.map((line) => {
      const machine = machineShortcuts[line.machine]?.label;
      return `${line.quantity} × ${singleLine && !item.customerName ? peso(line.unitPrice) : saleItems[line.type].label}${machine ? ` (${machine})` : ''}`;
    }).join(' · ')
    : item.category;
  const cycles = isSale && totals.loads ? `${totals.wash} wash · ${totals.dry} dry` : '';
  const amount = isSale ? totals.revenue : item.amount;
  const paymentDetails = [payment, paymentStatus].filter(Boolean).join(' · ');
  const details = [cycles, discount ? `Discount −${peso(discount)}` : '',
    paidDay && paidDay !== item.day ? `Paid ${shortDate(paidDay)}` : ''].filter(Boolean);
  const editLabel = [`Edit ${isSale ? 'sale' : 'expense'}`, title, `${date}${paymentDetails} · ${description}`, ...details, peso(amount)].filter(Boolean).join(', ');
  return `<button class="entry-row" data-action="${isSale ? 'sale' : 'expense'}" data-id="${item.id}" aria-label="${escapeHtml(editLabel)}">
    <span class="tile-icon ${isSale ? 'sky' : 'coral'}">${icon(isSale ? 'sales' : 'expenses')}</span>
    <span class="entry-description"><strong>${escapeHtml(title)}</strong>
      <span>${date}${payment}${paymentStatus ? `${payment ? ' · ' : ''}<b class="payment-status ${paymentStatus === 'Unpaid' ? 'payment-pending' : ''}">${paymentStatus}</b>` : ''} · ${description}</span>
      ${details.length ? `<span>${details.join(' · ')}</span>` : ''}
    </span>
    <b class="entry-amount">${isSale ? '' : '−'}${peso(amount)}</b>
    ${icon('right', 'entry-chevron')}
  </button>`;
}

function recentActivity(data) {
  const rows = [
    ...data.sales.map((item) => ({ item, isSale: true })),
    ...data.expenses.map((item) => ({ item, isSale: false })),
  ].sort((a, b) => b.item.day.localeCompare(a.item.day) || b.item.updatedAt.localeCompare(a.item.updatedAt)).slice(0, 6);
  return `<section class="panel activity-panel">
    <div class="panel-heading"><div><h2>Recent activity</h2><p>${rangeLabel(data)}</p></div></div>
    ${rows.length ? rows.map(({ item, isSale }) => rowMarkup(item, isSale, data.period !== 'day')).join('') : `
      <div class="empty"><span class="tile-icon sky">${icon('sales')}</span><div>
        <strong>No entries yet</strong><p>Sales and expenses for this period will appear here.</p>
      </div></div>`}
  </section>`;
}

const averageNumber = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 1 });

function loadAverages(averages) {
  const periods = { week: 'Per week', month: 'Per month', year: 'Per year' };
  return `<section class="panel load-averages" aria-labelledby="load-averages-title">
    <h2 id="load-averages-title">Average loads</h2>
    <dl>${Object.entries(periods).map(([key, label]) => `<div>
      <dt>${label}</dt><dd>${averages ? averageNumber.format(averages[key]) : '—'}</dd>
    </div>`).join('')}</dl>
    <p>${averages ? `Since ${fullDate(averages.firstDay)} · Includes partial periods`
      : 'Averages appear after the first logged load.'}</p>
  </section>`;
}

function overview(data) {
  const { totals } = data;
  const label = { day: 'Daily sales', week: 'Weekly sales', month: 'Monthly sales' }[data.period];
  return `<div class="overview-page">
    ${pageHeader('Shop overview', '', action('New sale', 'register'))}
    ${dateControls(data, true, true)}
    <div class="overview-summary">
      <section class="sales-hero">
        <div class="hero-content"><span>${label} received</span><strong>${peso(data.payments.received)}</strong>
          <div class="invoice-shortcuts" aria-label="Invoice records">
            <button type="button" data-invoice-view="paid">${data.payments.receivedCount} paid</button>
            <button type="button" data-invoice-view="unpaid">${data.unpaidInvoices.length} unpaid</button>
          </div>
        </div>
        <div class="hero-art" aria-hidden="true"><i></i><i></i><i></i><img class="hero-logo" src="./luckyme-washer.webp" alt="" width="164" height="164"></div>
      </section>
      <div class="metrics">
        ${metric('sales', 'sky', totals.loads, 'Loads')}
        ${metric('washer', 'sky', totals.wash, 'Wash cycles')}
        ${metric('dry', 'gold', totals.dry, 'Dry cycles')}
        ${metric('expenses', 'coral', peso(totals.expenses), 'Expenses')}
      </div>
    </div>
    ${loadAverages(data.loadAverages)}
    <div class="overview-detail">${cycleChart(data.trend)}${stockSnapshot(data)}</div>
    ${recentActivity(data)}
    </div>`;
}

function paymentBreakdown(data) {
  const { methods, received, receivedCount, pending, pendingCount } = data.payments;
  const value = (amount, count) => `${peso(amount)}<small>${count} ${count === 1 ? 'sale' : 'sales'}</small>`;
  return `<details class="panel payment-panel" ${state.paymentBreakdownOpen ? 'open' : ''}>
    <summary><strong>Payment breakdown</strong><span>${pendingCount} unpaid · ${peso(pending)}</span></summary>
    <p class="form-context">${rangeLabel(data)} · by payment date for received and sale date for unpaid</p>
    <table class="cash-table payment-table">
      <thead><tr><th scope="col">Method</th><th scope="col">Received</th><th scope="col">Unpaid</th></tr></thead>
      <tbody>${methods.map((method) => `<tr><th scope="row">${method.label}</th>
        <td>${value(method.received, method.receivedCount)}</td><td>${value(method.pending, method.pendingCount)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">Total</th><td>${value(received, receivedCount)}</td><td>${value(pending, pendingCount)}</td></tr></tfoot>
    </table>
  </details>`;
}

function salesTabs() {
  return `<div class="sales-tabs" aria-label="Sales views">
    <button data-sales-view="register" aria-pressed="${state.salesView === 'register'}">Checkout</button>
    <button data-sales-view="records" aria-pressed="${state.salesView === 'records'}">Sales records</button>
  </div>`;
}

function quickPrice(type) {
  const price = servicePrice(type, quickSale.day, state.data.openingDate);
  return price === undefined ? 'Set price' : peso(price);
}

function quickTile(type, tone, { label, suffix = '' } = {}) {
  const item = saleItems[type];
  const quantity = quickSale.lines.reduce((total, line) => total + (line.type === type ? line.quantity : 0), 0);
  return `<button class="quick-tile ${tone}" data-action="quick-add" data-type="${type}" ${quantity ? 'data-selected' : ''}>
    <strong>${label ?? item.label}</strong><small><span data-quick-price>${quickPrice(type)}</span>${suffix}</small>
    <span class="quick-badge" ${quantity ? '' : 'hidden'}>${quantity ? `×${quantity}` : ''}</span>
  </button>`;
}

function itemCount() {
  const units = quickSale.lines.reduce((total, line) => total + line.quantity, 0);
  return `${units} ${units === 1 ? 'item' : 'items'}`;
}

function quickQuantityControls(line, index) {
  const { label } = saleItems[line.type];
  const decrease = line.quantity === 1 ? 'Remove' : 'Decrease';
  return `<div class="quick-quantity">
    <button type="button" data-action="quick-step" data-line="${index}" data-step="-1" aria-label="${decrease} ${label}">−</button>
    <b aria-label="Quantity ${line.quantity}">${line.quantity}</b>
    <button type="button" data-action="quick-step" data-line="${index}" data-step="1" aria-label="Increase ${label}" ${line.quantity >= 999 ? 'disabled' : ''}>+</button>
  </div>`;
}

function quickReceiptDetails() {
  const { lines } = quickSale;
  const { revenue, wash, dry, discount, invalidDiscount, unpriced } = quickReceiptTotals();
  return `<div class="quick-receipt-head"><p>${shortDate(quickSale.day)} · ${itemCount()}</p>
    <strong data-quick-amount>${peso(revenue)}</strong></div>
    ${lines.length ? `<ul class="quick-lines">${lines.map((line, index) => {
      const { label } = saleItems[line.type];
      return `<li><div class="quick-line-label"><strong>${label}</strong>
        <small>${line.unitPrice === null ? 'Price needed' : `${peso(lineTotals(line).revenue)} total`}</small></div>
        ${quickQuantityControls(line, index)}</li>`;
    }).join('')}</ul>`
      : '<p class="cash-empty quick-empty">Tap an item to start the sale.</p>'}
    <div class="quick-cycle-summary">${wash} wash · ${dry} dry${unpriced ? ' · Price needed' : ''}
      ${invalidDiscount ? ' · Check discount' : discount ? ` · Discount −${peso(discount)}` : ''}</div>`;
}

function quickReceiptTotals() {
  const { lines, discount = 0 } = quickSale;
  const totals = saleTotals(lines);
  const invalidDiscount = discount > totals.revenue;
  return { ...totals, revenue: invalidDiscount ? totals.revenue : totals.revenue - discount,
    discount, invalidDiscount, unpriced: lines.some((line) => line.unitPrice === null) };
}

function quickPay() {
  return `<button class="button primary" data-action="quick-review" ${quickSale.lines.length ? '' : 'disabled'}>Review sale ${icon('arrow')}</button>`;
}

function quickReceipt() {
  const { revenue, unpriced, invalidDiscount } = quickReceiptTotals();
  return `<div class="quick-receipt-details"><h2>Current sale</h2>${quickReceiptDetails()}</div>
    <div class="header-actions quick-footer">
      <button class="quick-mobile-total" data-action="quick-view-receipt" aria-label="View current receipt" aria-haspopup="dialog">
        <span>${itemCount()}${unpriced || invalidDiscount ? ' · Subtotal' : ''}</span><strong>${peso(revenue)}</strong>
      </button>
      ${quickPay()}
    </div>`;
}

function registerPage() {
  if (!quickSale.lines.length) quickSale.day = shopDate();
  return `<div class="register-heading">${pageHeader('Sales', 'Add services and review the receipt.')}
    ${salesTabs()}
    </div>
    <div class="register-layout">
      <div class="panel register-catalog">
        <section class="quick-group quick-group-services">
          <h2>Services</h2>
          <div class="quick-grid quick-services">
            ${quickTile('full', 'quick-full', { suffix: ' · 7 kg' })}
            ${quickTile('wash', 'quick-wash')}
            ${quickTile('dry', 'quick-dry', { label: 'Dry + Fold' })}
          </div>
        </section>
        <section class="quick-group quick-group-addons">
          <h2>Add-ons</h2>
          <div class="quick-grid quick-addons">
            ${quickTile('extra-dry', 'quick-extra', { suffix: ' · 10 min' })}
            ${quickTile('pre-wash', 'quick-extra')}
            ${quickTile('stain-treatment', 'quick-extra', { suffix: ' · 5 pcs max' })}
          </div>
        </section>
        <section class="quick-group quick-group-comforters">
          <h2>Comforters</h2>
          <div class="quick-grid quick-comforters">
            ${Object.entries({ single: 'Single', double: 'Double', queen: 'Queen', king: 'King' })
              .map(([size, label]) => quickTile(`comforter-${size}`, 'quick-comforter', { label })).join('')}
          </div>
        </section>
        ${Object.entries(supplyOptions).map(([supply, items]) => `
          <section class="quick-group quick-group-${supply}">
            <h2>${supplies[supply]}</h2>
            <div class="quick-grid quick-supplies">
              ${Object.keys(items).map((type) => quickTile(type, `quick-${supply}`)).join('')}
            </div>
          </section>`).join('')}
      </div>
      <section class="panel quick-receipt" id="quick-receipt">${quickReceipt()}</section>
      <p id="quick-announcement" class="sr-only" role="status"></p>
    </div>`;
}

function updateQuickReceipt(message) {
  if (!quickSale.lines.length) {
    quickSale.day = shopDate();
    quickSale.discount = 0;
  }
  const quantities = new Map();
  for (const { type, quantity } of quickSale.lines) {
    quantities.set(type, (quantities.get(type) ?? 0) + quantity);
  }
  for (const tile of main.querySelectorAll('.quick-tile')) {
    const quantity = quantities.get(tile.dataset.type) ?? 0;
    const badge = tile.querySelector('.quick-badge');
    tile.toggleAttribute('data-selected', quantity > 0);
    badge.hidden = quantity === 0;
    badge.textContent = quantity ? `×${quantity}` : '';
    tile.querySelector('[data-quick-price]').textContent = quickPrice(tile.dataset.type);
  }
  main.querySelector('#quick-receipt').innerHTML = quickReceipt();
  if (message) main.querySelector('#quick-announcement').textContent = message;
  if (dialog.open && dialog.dataset.sheet === 'register-receipt') {
    dialog.querySelector('.dialog-body').innerHTML = quickReceiptDetails();
    dialog.querySelector('.dialog-footer').innerHTML = quickPay();
  }
}

function addQuickItem(type) {
  const item = saleItems[type];
  const unitPrice = servicePrice(type, quickSale.day, state.data.openingDate) ?? null;
  const existing = quickSale.lines.find((line) => line.type === type && line.unitPrice === unitPrice);
  if (existing) {
    if (existing.quantity >= 999) return;
    existing.quantity += 1;
  } else {
    quickSale.lines.push({ type, quantity: 1, wash: 0, dry: 0, unitPrice });
  }
  updateQuickReceipt(`${item.label} added`);
}

function openQuickReceipt() {
  if (dialog.open) return;
  dialog.dataset.sheet = 'register-receipt';
  dialog.innerHTML = `<div class="register-sheet">
    <div class="dialog-header"><h2 id="entry-title">Current sale</h2>
      <button type="button" class="icon-button" data-action="close" aria-label="Close">${icon('close')}</button>
    </div>
    <div class="dialog-body">${quickReceiptDetails()}</div>
    <div class="dialog-footer">${quickPay()}</div>
    </div>`;
  dialog.setAttribute('aria-labelledby', 'entry-title');
  dialog.showModal();
  fitSheetToViewport();
}

function ledger(data, isSale) {
  const title = isSale ? 'Sales' : 'Expenses';
  const filter = isSale ? state.invoiceFilter : 'all';
  const allDates = filter === 'outstanding';
  const records = isSale ? {
    all: data.sales, paid: data.collections, unpaid: data.unpaidInvoices, outstanding: data.openInvoices,
  }[filter] : data.expenses;
  const range = rangeLabel(data);
  const recordScope = {
    all: range, paid: `${range} · by payment date`,
    unpaid: `${range} · ${peso(data.payments.pending)} outstanding`,
    outstanding: `All dates · ${peso(data.outstanding)} outstanding`,
  }[filter];
  const empty = {
    all: `No ${title.toLowerCase()} in this period`, paid: 'No payments received in this period',
    unpaid: 'No unpaid invoices in this period', outstanding: 'No unpaid invoices',
  }[filter];
  const description = isSale ? 'Log laundry services and supply add-ons.' : 'Track day-to-day shop spending.';
  return `${pageHeader(title, description, action(isSale ? 'New sale' : 'New expense', isSale ? 'register' : 'expense'))}
    ${isSale ? salesTabs() : ''}
    ${allDates ? '' : `${dateControls(data)}
    <div class="ledger-metrics ${isSale ? 'sales-metrics' : 'expense-metrics'}">
      ${metric(isSale ? 'sales' : 'expenses', isSale ? 'sky' : 'coral', peso(isSale ? data.payments.received : data.totals.expenses), isSale ? 'Payments received' : 'Total expenses')}
      ${isSale ? metric('washer', 'sky', data.totals.wash, 'Wash cycles') + metric('dry', 'gold', data.totals.dry, 'Dry cycles') : ''}
    </div>`}
    <section class="panel activity-panel">
      <div class="panel-heading"><div><h2>${allDates ? 'Unpaid invoices' : isSale ? 'Sale records' : 'Expense records'}</h2><p>${recordScope}</p></div></div>
      ${isSale && !allDates ? `<div class="sales-tabs invoice-filter" aria-label="Filter invoices">${Object.entries({ all: 'All', paid: 'Paid', unpaid: 'Unpaid' }).map(([value, label]) =>
        `<button type="button" data-invoice-filter="${value}" aria-pressed="${filter === value}">${label}</button>`).join('')}</div>` : ''}
      ${filter === 'unpaid' ? '<button type="button" class="text-button invoice-scope-link" data-invoice-view="outstanding">View unpaid across all dates</button>' : ''}
      ${allDates ? '<button type="button" class="text-button invoice-scope-link" data-invoice-filter="unpaid">Back to date filter</button>' : ''}
      ${records.length ? records.map((item) => rowMarkup(item, isSale, filter !== 'all' || data.period !== 'day')).join('') : `
        <div class="empty"><span class="tile-icon ${isSale ? 'sky' : 'coral'}">${icon(isSale ? 'sales' : 'expenses')}</span>
        <div><strong>${empty}</strong></div></div>`}
    </section>
    ${isSale && !allDates ? paymentBreakdown(data) : ''}`;
}

function cashDifference(difference) {
  if (difference === null) return 'Pending';
  if (difference === 0) return 'Balanced';
  return `${peso(Math.abs(difference))} ${difference < 0 ? 'short' : 'over'}`;
}

function drawerPanel(data) {
  const { opening, bankDeposit, expected, counted, difference } = data.cash.close;
  return `<section class="panel cash-panel">
    <div class="panel-heading"><div><h2>Drawer count</h2><p>${fullDate(data.day)}</p></div></div>
    <dl class="drawer-count">
      <div><dt>Opening cash</dt><dd>${peso(opening)}</dd></div>
      <div><dt>Bank deposit</dt><dd>${peso(bankDeposit)}</dd></div>
      <div><dt>Expected closing cash</dt><dd>${peso(expected)}</dd></div>
      <div><dt>Counted at closing</dt><dd>${counted === null ? 'Pending' : peso(counted)}</dd></div>
      <div><dt>Difference</dt><dd class="${difference ? 'cash-variance' : ''}">${cashDifference(difference)}</dd></div>
    </dl>
    <p class="inventory-note">Expected closing cash is opening cash plus cash sales, minus cash expenses and bank deposits.</p>
  </section>`;
}

function cashItemsPanel(data) {
  const { items, cashIn, cashOut } = data.cash;
  const { totals } = data;
  return `<section class="panel cash-panel">
    <div class="panel-heading"><div><h2>Sales and services</h2>
      <p>${totals.orders} ${totals.orders === 1 ? 'sale' : 'sales'} · ${totals.wash} wash · ${totals.dry} dry</p></div></div>
    ${items.length ? `<table class="cash-table">
      <thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Sales</th></tr></thead>
      <tbody>${items.map((item) => `<tr><th scope="row">${item.label}</th><td>${item.quantity}</td><td>${peso(item.revenue)}</td></tr>`).join('')}</tbody>
      <tfoot>
        ${totals.discount ? `<tr><th scope="row" colspan="2">Discounts</th><td>−${peso(totals.discount)}</td></tr>` : ''}
        <tr><th scope="row" colspan="2">Recorded sales</th><td>${peso(totals.revenue)}</td></tr>
      </tfoot>
    </table>` : '<p class="cash-empty">No sales in this period.</p>'}
    <dl class="drawer-count cashless-totals">
      <div><dt>Cashless received</dt><dd>${peso(data.payments.received - cashIn)}</dd></div>
      <div><dt><button type="button" class="cash-day-link" data-invoice-view="outstanding">Unpaid invoices (all dates)</button></dt><dd>${peso(data.outstanding)}</dd></div>
      <div><dt>Cashless expenses</dt><dd>${peso(totals.expenses - cashOut)}</dd></div>
    </dl>
  </section>`;
}

function dailyCashPanel(data) {
  const { days } = data.cash;
  const counted = days.filter((entry) => entry.counted !== null).length;
  return `<section class="panel cash-panel">
    <div class="panel-heading"><div><h2>Daily cash tally</h2><p>${counted} of ${days.length} recorded days counted</p></div></div>
    ${days.length ? `<table class="cash-table">
      <thead><tr><th scope="col">Date</th><th scope="col">Net cash</th><th scope="col">Drawer check</th></tr></thead>
      <tbody>${days.map((entry) => `<tr>
        <th scope="row"><button class="cash-day-link" data-cash-day="${entry.day}" aria-label="View cash for ${fullDate(entry.day)}">${shortDate(entry.day)}</button></th>
        <td>${peso(entry.movement)}</td>
        <td class="${entry.difference ? 'cash-variance' : ''}">${cashDifference(entry.difference)}</td>
      </tr>`).join('')}</tbody>
    </table>` : '<p class="cash-empty">No cash records in this period.</p>'}
  </section>`;
}

function cashView(data) {
  const { cashIn, cashOut, bankDeposit, movement, close } = data.cash;
  const countAction = data.period === 'day'
    ? action(close.counted === null ? 'Record count' : 'Edit count', 'cash-count', 'edit')
    : '';
  return `${pageHeader('Cash', 'Track cash in and out, and compare it with the closing count.', countAction)}
    ${dateControls(data)}
    <div class="ledger-metrics cash-metrics">
      ${metric('cash', 'sky', peso(cashIn), 'Cash received')}
      ${metric('expenses', 'coral', peso(cashOut), 'Cash expenses')}
      ${metric('cash', 'sky', peso(bankDeposit), 'Bank deposits')}
      ${metric('sales', 'gold', peso(movement), 'Net cash movement')}
    </div>
    <div class="cash-grid">
      ${data.period === 'day' ? drawerPanel(data) : dailyCashPanel(data)}
      ${cashItemsPanel(data)}
    </div>`;
}

function stockCount(key, label, total, breakdown) {
  const products = Object.entries(inventoryProducts[key]).filter(([code]) => Object.hasOwn(breakdown, code));
  return `<details class="stock-count">
    <summary><span>${label}</span><strong>${total ?? 'Pending'} ${icon('right')}</strong></summary>
    ${products.length ? `<ul>${products.map(([code, label]) => `<li><span>${label}</span><b>${breakdown[code]}</b></li>`).join('')}</ul>`
      : '<p>No product breakdown recorded for this date.</p>'}
  </details>`;
}

function inventoryReconciliation(data) {
  const stock = data.inventoryReconciliation;
  const firstDay = Object.values(stock).map((item) => item.firstDay).filter(Boolean).sort()[0];
  const period = firstDay ? `${shortDate(firstDay)}–${fullDate(data.day)} · Doses` : `Through ${fullDate(data.day)} · Doses`;
  const rows = [
    ['initialPurchase', 'First purchase'],
    ['purchased', 'Additional purchases'],
    ['used', 'Doses used'],
    ['waste', 'Waste'],
    ['expected', 'Expected closing inventory'],
    ['actual', 'Actual closing count'],
    ['variance', 'Count variance'],
  ];
  return `<section class="panel inventory-card" aria-labelledby="inventory-reconciliation-heading">
    <div class="panel-heading"><div><h2 id="inventory-reconciliation-heading">Inventory reconciliation</h2><p>${period}</p></div></div>
    <table class="cash-table inventory-table" aria-labelledby="inventory-reconciliation-heading">
      <thead><tr><th scope="col">Movement</th>${Object.values(supplies).map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([key, label]) => `<tr class="${key === 'variance' ? 'inventory-variance' : ''}">
        <th scope="row">${label}</th>
        ${Object.keys(supplies).map(supply => {
          const value = stock[supply][key];
          const variance = key === 'variance' && value !== null && value !== 0;
          const display = variance ? `${Math.abs(value)} ${value < 0 ? 'short' : 'over'}` : value ?? 'Pending';
          return `<td class="${variance ? 'cash-variance' : ''}">${display}</td>`;
        }).join('')}
      </tr>`).join('')}</tbody>
    </table>
  </section>`;
}

function inventoryPanel(data) {
  return `${pageHeader('Inventory', '', action('Edit counts', 'stock', 'edit'))}
    ${dateControls(data)}
    ${inventoryReconciliation(data)}
    ${data.period === 'day' ? '' : `<section class="panel inventory-waste-panel">${wasteSummary(data)}</section>`}
    <details class="panel inventory-card inventory-daily">
    <summary>Daily counts and usage</summary>
    <div class="inventory-grid">
    ${Object.entries(supplies).map(([key, label]) => {
      const item = data.inventory[key];
      return `<section>
        <h3>${label}</h3>
        ${stockCount(key, 'Starting count', item.opening, item.starting === null ? item.carriedBreakdown : item.startingBreakdown)}
        ${stockCount(key, 'Closing count', item.closing, item.closingBreakdown)}
        <dl>
          <div><dt>Purchases (doses)</dt><dd>${data.inventoryReconciliation[key].purchasedToday}</dd></div>
          <div><dt>Add-on doses sold</dt><dd>${item.addOns}</dd></div>
          ${item.usage.replacement ? `<div><dt>Paid replacements used in washes</dt><dd>${item.usage.replacement}</dd></div>` : ''}
          ${item.extraDoses ? `<div><dt>Extra doses used in washes</dt><dd>${item.extraDoses}</dd></div>` : ''}
          ${item.usage['take-home'] ? `<div><dt>Take-home doses</dt><dd>${item.usage['take-home']}</dd></div>` : ''}
          ${item.usage.unclassified ? `<div><dt>Add-ons with usage unrecorded</dt><dd>${item.usage.unclassified}</dd></div>` : ''}
          <div><dt>Waste (doses)</dt><dd>${item.waste}</dd></div>
          <div><dt>Wash doses logged</dt><dd>${item.expectedWashDoses}</dd></div>
        </dl>
      </section>`;
    }).join('')}
    </div>
    <p class="inventory-note">Each wash expects one dose of each supply. Replacements count toward that dose, and extras increase expected usage. Take-home and unclassified add-ons are counted as stock out.</p>
    </details>`;
}

function render() {
  const data = state.data;
  if (!data) return;
  renderNav();
  if (state.view === 'overview') main.innerHTML = overview(data);
  if (state.view === 'sales') main.innerHTML = state.salesView === 'register' ? registerPage() : ledger(data, true);
  if (state.view === 'cash') main.innerHTML = cashView(data);
  if (state.view === 'expenses') main.innerHTML = ledger(data, false);
  if (state.view === 'inventory') main.innerHTML = inventoryPanel(data);
}

function field(label, name, value = '', options = {}) {
  const { type = 'number', min = 0, max = 999, step = 1, required = true, readOnly = false, detail = '', placeholder = '' } = options;
  const limits = type === 'number' ? `min="${min}" max="${max}" step="${step}" inputmode="${step === 1 ? 'numeric' : 'decimal'}"`
    : type === 'date' ? `min="2000-01-01" max="${shopDate()}"` : '';
  return `<label class="field"><span>${label}</span>
    <input type="${type}" name="${name}" value="${escapeHtml(value)}" ${limits} ${required ? 'required' : ''} ${readOnly ? 'readonly' : ''} ${placeholder ? `placeholder="${escapeHtml(placeholder)}"` : ''}>
    ${detail ? `<small>${detail}</small>` : ''}
  </label>`;
}

function selectField(label, name, options, selected) {
  return `<label class="field"><span>${label}</span><select name="${name}">
    ${Object.entries(options).map(([value, title]) => `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(title)}</option>`).join('')}
  </select></label>`;
}

const priceInput = { max: 100000, step: 0.01 };
const notesField = (label, value, required = false) => `<label class="field"><span>${label}</span><textarea name="note" rows="2" maxlength="240" ${required ? 'required' : ''}>${escapeHtml(value)}</textarea></label>`;

function discountField(discount) {
  return `<div class="sale-discount">
    <div><span>Subtotal</span><strong data-sale-subtotal></strong></div>
    <label class="field"><span>Discount (₱)</span>
      <input type="number" name="discount" min="0" step="0.01" inputmode="decimal" placeholder="0.00"
        value="${discount ? discount / 100 : ''}" aria-describedby="sale-discount-error">
    </label>
    <p id="sale-discount-error" class="form-error" role="status" hidden></p>
  </div>`;
}

function saleLineFields(day, type, line) {
  const price = line ? line.unitPrice : servicePrice(type, day, state.data.openingDate);
  const options = (items) => Object.entries(items).filter(([value, item]) => value === type || (!item.legacy && value !== 'comforter')).map(([value, item]) =>
    `<option value="${value}" ${value === type ? 'selected' : ''}>${item.label}</option>`).join('');
  const machine = machineShortcuts[line?.machine]?.type === type ? line.machine : '';
  return `<fieldset class="sale-item" data-sale-line data-custom-price="${Boolean(line)}" data-machine="${machine}">
    <legend>Item</legend>
    <p class="machine-label" ${machine ? '' : 'hidden'}>${machineShortcuts[machine]?.label ?? ''}</p>
    <div class="sale-item-top">
      <label class="field"><span>Service or add-on</span><select name="itemType" required>
        <option value="" disabled ${type === '' ? 'selected' : ''}>Choose an item</option>
        <optgroup label="Laundry services">${options(services)}</optgroup>
        <optgroup label="Add-ons">${options(addOns)}</optgroup>
      </select></label>
      <button type="button" class="icon-button remove-item" data-action="remove-sale-item" aria-label="Remove item">${icon('close')}</button>
    </div>
    <div class="form-grid item-values">
      <div class="field">
        <span data-quantity-label>Quantity</span>
        <div class="quantity-stepper">
          <button type="button" data-quantity-step="-1" aria-label="Decrease quantity">−</button>
          <input type="number" name="itemQuantity" aria-label="Quantity" inputmode="numeric" min="1" max="999" required value="${line?.quantity ?? 1}">
          <button type="button" data-quantity-step="1" aria-label="Increase quantity">+</button>
        </div>
      </div>
      ${field('Unit price (₱)', 'itemPrice', price == null ? '' : price / 100, priceInput)}
    </div>
    <div data-supply-use ${saleItems[type]?.supply ? '' : 'hidden'}>${supplyUseField(line?.supplyUse)}</div>
    <p class="form-context" data-item-detail ${saleItems[type]?.detail ? '' : 'hidden'}>${saleItems[type]?.detail ?? ''}</p>
    <div class="form-grid item-cycles" hidden>
      ${field('Total wash cycles', 'itemWash', line?.wash ?? 0)}
      ${field('Total dry cycles', 'itemDry', line?.dry ?? 0)}
    </div>
    <div class="item-total" hidden><span></span><strong></strong></div>
  </fieldset>`;
}

function supplyUseField(value, required = false) {
  return `<label class="field"><span>Add-on use</span><select name="supplyUse" ${required ? 'required' : ''}>
    <option value="">${required ? 'Choose use' : 'Usage not recorded'}</option>
    ${Object.entries(supplyUses).map(([key, label]) => `<option value="${key}" ${key === value ? 'selected' : ''}>${label}</option>`).join('')}
  </select></label>`;
}

function saleFields(record) {
  const day = record?.day ?? state.day;
  const lines = record ? record.lines.map((line) => saleLineFields(day, line.type, line)).join('') : saleLineFields(day, 'full');
  return `${invoiceFields(record)}
    ${field('Sale date', 'day', day, { type: 'date' })}
    <div id="sale-items">${lines}</div>
    <div class="sale-item-actions">
      <button type="button" class="button secondary" data-action="add-sale-item">${icon('plus')}Add item</button>
    </div>
    ${discountField(record?.discount)}
    ${invoicePaymentFields(record, false)}
    ${notesField('Notes (optional)', record?.note ?? '')}`;
}

function checkoutFields(record) {
  return `<section class="checkout-order" aria-labelledby="checkout-order-title">
      <div class="checkout-order-heading"><h3 id="checkout-order-title">Order</h3><span data-checkout-count></span></div>
      <ul data-checkout-lines class="checkout-lines"></ul>
      <p class="cash-empty" data-checkout-empty hidden>No items in this sale.</p>
    </section>
    ${discountField(record.discount)}
    ${invoiceFields(record)}
    ${invoicePaymentFields(record, true)}
    <details class="checkout-sale-details"><summary>Sale date and notes</summary><div class="checkout-details-fields">
      ${field('Sale date', 'day', record.day, { type: 'date' })}
      ${notesField('Notes (optional)', record?.note ?? '')}
    </div></details>`;
}

function choiceField(label, name, options, selected, className = '') {
  return `<fieldset class="checkout-payment ${className}">
    <legend>${label}</legend>
    <div class="checkout-payment-options">${Object.entries(options).map(([key, option]) =>
      `<label><input type="radio" name="${name}" value="${key}" ${key === selected ? 'checked' : ''}><span>${option}</span></label>`).join('')}</div>
  </fieldset>`;
}

function invoiceFields(record) {
  const status = record?.updatedAt && !salePaid(record) ? 'unpaid' : 'paid';
  return `<div class="invoice-fields">
    <label class="field"><span>Customer name</span>
      <input type="text" name="customerName" maxlength="120" value="${escapeHtml(record?.customerName ?? '')}">
    </label>
    ${choiceField('Invoice status', 'invoiceStatus', { paid: 'Paid', unpaid: 'Unpaid' }, status, 'invoice-status')}
  </div>`;
}

function invoicePaymentFields(record, checkout) {
  const payment = record?.invoiceStatus === 'unpaid' ? 'cash' : record?.payment ?? 'cash';
  return `<div data-invoice-payment>
    ${checkout ? choiceField('Payment method', 'payment', paymentMethods, payment)
      : selectField('Payment method', 'payment', paymentMethods, payment)}
    ${!checkout ? `<div data-cash-payment-day>${field('Payment date', 'cashPaidDay',
      record && salePaid(record) ? salePaymentDay(record) : shopDate(), { type: 'date' })}</div>` : ''}
    ${paymentConfirmationFields(record?.confirmation)}
  </div>`;
}

function paymentConfirmationFields(confirmation) {
  return `<fieldset class="payment-confirmation" hidden><legend>Payment confirmation</legend>
    <label class="confirm-payment"><input type="checkbox" name="confirmPayment" ${confirmation ? 'checked' : ''}>Confirm funds received</label>
    <p class="form-context">Match the amount and reference against the receiving account.</p>
    <div class="payment-confirmation-fields" hidden>
      ${field('Amount received (₱)', 'receivedAmount', confirmation ? confirmation.amount / 100 : '', { max: 10000000, step: 0.01 })}
      <label class="field"><span>Payment reference</span>
        <input type="text" name="paymentReference" maxlength="64" value="${escapeHtml(confirmation?.reference ?? '')}">
      </label>
      ${field('Received date', 'receivedDay', confirmation?.receivedDay ?? shopDate(), { type: 'date' })}
    </div>
  </fieldset>`;
}

function renderInvoicePayment(form) {
  const paid = form.elements.invoiceStatus.value === 'paid';
  const payment = form.elements.payment.value;
  const cashless = paid && payment !== 'cash';
  form.elements.customerName.required = !paid;
  const paymentFields = form.querySelector('[data-invoice-payment]');
  paymentFields.hidden = !paid;
  for (const control of form.querySelectorAll('[name="payment"]')) control.disabled = !paid;
  const cashDay = form.querySelector('[data-cash-payment-day]');
  if (cashDay) {
    cashDay.hidden = !paid || cashless;
    form.elements.cashPaidDay.disabled = cashDay.hidden;
    form.elements.cashPaidDay.min = form.elements.day.value;
  }
  const check = form.elements.confirmPayment;
  const fields = form.querySelector('.payment-confirmation-fields');
  check.disabled = !cashless;
  check.required = cashless;
  form.querySelector('.payment-confirmation').hidden = !cashless;
  fields.hidden = !cashless || !check.checked;
  for (const input of fields.querySelectorAll('input')) input.disabled = fields.hidden;
  form.elements.paymentReference.required = payment === 'gcash';
  form.elements.receivedDay.min = form.elements.day.value;
}

function expenseFields(record) {
  return `<div class="form-grid">
    ${selectField('Category', 'category', Object.fromEntries(expenseCategories.map((category) => [category, category])), record?.category ?? 'Supplies')}
    ${field('Expense date', 'day', record?.day ?? state.day, { type: 'date' })}
    ${field('Amount (₱)', 'amount', record ? record.amount / 100 : '', { min: 0.01, max: 1000000, step: 0.01 })}
    ${selectField('Payment method', 'payment', paymentMethods, record?.payment ?? 'cash')}
  </div>${notesField('What was it for?', record?.note ?? '', true)}`;
}

function cashCountFields(data) {
  const { opening, bankDeposit, counted, cashIn, cashOut } = data.cash.close;
  const money = { max: 1000000, step: 0.01 };
  return `<p class="form-context cash-count-context">${fullDate(data.day)} · Cash from sales less expenses ${peso(cashIn - cashOut)}</p>
    ${field('Opening cash (₱)', 'opening', opening / 100, { ...money, detail: 'Cash in the drawer at the start of the day.' })}
    ${field('Bank deposit (₱)', 'bankDeposit', bankDeposit ? bankDeposit / 100 : '', {
      ...money, required: false, placeholder: '0.00', detail: 'Total cash taken from the drawer for bank deposits on this date.',
    })}
    ${field('Counted at closing (₱)', 'counted', counted === null ? '' : counted / 100, {
      ...money, required: false, detail: 'Leave blank if the drawer has yet to be counted.',
    })}`;
}

const stockCountInput = { max: 1000000, required: false };

function stockProductFields(key, label, kind, totalField, counts, carried = {}) {
  return `<details class="product-count-form" data-count-total="${totalField}">
    <summary>${label} count by product ${icon('right')}</summary>
    <p class="form-context">Enter the full product count to calculate the ${label.toLowerCase()} total.</p>
    <div class="form-grid">
      ${Object.entries(inventoryProducts[key]).map(([code, name]) =>
        field(name, `${key}-${kind}-${code}`, counts[code] ?? '', {
          ...stockCountInput, placeholder: carried[code] === undefined ? '' : String(carried[code]),
        })).join('')}
    </div>
  </details>`;
}

function stockFields(data) {
  return `<p class="form-context">${fullDate(data.day)} · One dose is one standard wash portion.</p>${Object.entries(supplies).map(([key, label]) => {
    const { starting, startingBreakdown, carried, carriedBreakdown, closing, closingBreakdown, waste, addOns, extraWashDoses } = data.inventory[key];
    return `<fieldset><legend>${label}</legend><div class="form-grid">
        ${field('Starting count', key + 'Starting', starting ?? '', {
          ...stockCountInput, readOnly: Object.keys(startingBreakdown).length > 0, placeholder: carried === null ? 'Pending' : String(carried),
          detail: 'Leave blank to use the previous close.',
        })}
        ${field('Closing count', key + 'Closing', closing ?? '', {
          ...stockCountInput, readOnly: Object.keys(closingBreakdown).length > 0, detail: 'Leave blank if still pending.',
        })}
        ${field('Purchases (doses)', key + 'Purchased', data.inventoryReconciliation[key].purchasedToday || '', {
          ...stockCountInput, placeholder: '0', detail: 'Enter the total new doses bought on this date.',
        })}
        ${field('Waste (doses)', key + 'Waste', waste || '', { ...stockCountInput, placeholder: '0', detail: 'Spilled or discarded doses.' })}
        ${field('Extra doses used (unsold)', key + 'ExtraWash', extraWashDoses || '', {
          ...stockCountInput, placeholder: '0', detail: 'Extra doses given during a wash that are not on a sale.',
        })}
      </div>
      ${stockProductFields(key, 'Starting', 'start', key + 'Starting', startingBreakdown, carriedBreakdown)}
      ${stockProductFields(key, 'Closing', 'close', key + 'Closing', closingBreakdown)}
      <div class="item-total"><span>Add-on doses sold</span><strong>${addOns}</strong></div></fieldset>`;
  }).join('')}`;
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readSaleLine(card) {
  const value = (name) => card.querySelector(`[name="${name}"]`).value;
  return {
    type: value('itemType'),
    quantity: Number(value('itemQuantity')),
    unitPrice: cents(value('itemPrice')),
    wash: Number(value('itemWash')),
    dry: Number(value('itemDry')),
    ...(saleItems[value('itemType')]?.supply ? { supplyUse: value('supplyUse') || null } : {}),
    ...(card.dataset.machine ? { machine: card.dataset.machine } : {}),
  };
}

function renderSalePreview(form) {
  const cards = Array.from(form.querySelectorAll('[data-sale-line]'));
  const lines = cards.map((card, index) => {
    const line = readSaleLine(card);
    const item = saleItems[line.type];
    const remove = card.querySelector('.remove-item');
    const name = `Item ${index + 1}`;
    card.querySelector('legend').textContent = name;
    remove.setAttribute('aria-label', `Remove item ${index + 1}`);
    remove.hidden = cards.length === 1;
    const quantityLabel = item?.supply ? 'Doses' : 'Quantity';
    card.querySelector('[data-quantity-label]').textContent = quantityLabel;
    card.querySelector('[name="itemQuantity"]').setAttribute('aria-label', quantityLabel);
    const cycleFields = card.querySelector('.item-cycles');
    const supplyUse = card.querySelector('[data-supply-use]');
    supplyUse.hidden = !item?.supply;
    supplyUse.querySelector('select').disabled = !item?.supply;
    const customCycles = item && item.wash === undefined;
    cycleFields.hidden = !customCycles;
    for (const input of cycleFields.querySelectorAll('input')) input.disabled = !customCycles;
    const detail = card.querySelector('[data-item-detail]');
    detail.hidden = !item?.detail;
    detail.textContent = item?.detail ?? '';
    const subtotal = card.querySelector('.item-total');
    subtotal.hidden = !item;
    if (item) {
      const totals = lineTotals(line);
      subtotal.querySelector('span').textContent = item.supply ? 'Inventory add-on' : `${totals.wash} wash · ${totals.dry} dry`;
      subtotal.querySelector('strong').textContent = peso(totals.revenue);
    }
    return line;
  });
  renderSaleTotal(form, lines.filter((line) => line.type));
}

function renderSaleTotal(form, lines) {
  const totals = saleTotals(lines);
  const discountInput = form.elements.discount;
  discountInput.max = totals.revenue / 100;
  const validDiscount = discountInput.validity.valid;
  const discount = validDiscount ? cents(discountInput.value) : 0;
  const error = form.querySelector('#sale-discount-error');
  discountInput.setAttribute('aria-invalid', String(!validDiscount));
  error.textContent = validDiscount ? '' : discountInput.validity.rangeOverflow
    ? 'Discount cannot exceed the subtotal.' : 'Enter a valid discount in pesos.';
  error.hidden = validDiscount;
  form.querySelector('[data-sale-subtotal]').textContent = peso(totals.revenue);
  form.querySelector('[data-sale-total-label]').textContent = !validDiscount || lines.some((line) => line.unitPrice === null)
    ? 'Subtotal' : 'Total';
  form.querySelector('[data-sale-cycles]').textContent = `${totals.wash} wash · ${totals.dry} dry`;
  form.querySelector('[data-sale-amount]').textContent = peso(totals.revenue - discount);
}

function renderCheckoutTotal(form) {
  const { lines } = quickSale;
  form.querySelector('[data-checkout-count]').textContent = itemCount();
  form.querySelector('[data-checkout-empty]').hidden = lines.length > 0;
  form.querySelector('[type="submit"]').disabled = !lines.length || form.hasAttribute('aria-busy');
  if (!lines.length) form.elements.discount.value = '';
  renderSaleTotal(form, lines);
}

function renderCheckoutOrder(form) {
  const list = form.querySelector('[data-checkout-lines]');
  const scrollTop = list.scrollTop;
  list.innerHTML = quickSale.lines.map((line, index) => {
    const item = saleItems[line.type];
    const customPrice = servicePrice(line.type, quickSale.day, state.data.openingDate) === undefined;
    const cycles = item.wash === undefined;
    return `<li data-checkout-line="${index}">
      <span class="checkout-line-name"><strong>${item.label}</strong>
        <small data-checkout-unit>${line.unitPrice === null ? 'Price needed' : `${peso(line.unitPrice)} each`}</small></span>
      ${quickQuantityControls(line, index)}
      <strong class="checkout-line-end" data-checkout-price>${line.unitPrice === null ? '—' : peso(lineTotals(line).revenue)}</strong>
      ${item.supply ? `<div class="checkout-supply-use">${supplyUseField(line.supplyUse, true)}
        ${line.quantity > 1 ? `<button type="button" class="text-button" data-action="split-supply" data-line="${index}">Split doses</button>` : ''}</div>` : ''}
      ${customPrice || cycles ? `<div class="checkout-line-fields">
        ${customPrice ? field('Unit price (₱)', 'unitPrice', line.unitPrice === null ? '' : line.unitPrice / 100, priceInput) : ''}
        ${cycles ? `${field('Wash cycles', 'wash', line.wash)}${field('Dry cycles', 'dry', line.dry)}` : ''}
      </div>` : ''}
    </li>`;
  }).join('');
  list.scrollTop = scrollTop;
  renderCheckoutTotal(form);
}

function openForm(type, id, draft) {
  if (!state.data || dialog.open || main.getAttribute('aria-busy') === 'true') return;
  const record = draft ?? (id ? (type === 'sale'
    ? [...state.data.sales, ...state.data.openInvoices, ...state.data.collections] : state.data.expenses).find((row) => row.id === id) : null);
  if (id && !record) return;
  const label = {
    sale: draft ? 'Review sale' : record ? 'Edit sale' : 'New sale',
    expense: record ? 'Edit expense' : 'New expense',
    stock: 'Edit inventory counts',
    'cash-count': 'Daily cash count',
    settings: 'Pricing settings',
  }[type];
  dialog.dataset.sheet = draft ? 'checkout' : type;
  let fields;
  if (type === 'sale') fields = draft ? checkoutFields(draft) : saleFields(record);
  if (type === 'expense') fields = expenseFields(record);
  if (type === 'stock') fields = stockFields(state.data);
  if (type === 'cash-count') fields = cashCountFields(state.data);
  if (type === 'settings') fields = `
    <div class="settings-prices"><span>Full service <b>${peso(servicePrice('full', shopDate(), state.data.openingDate))}</b></span><span>Wash only <b>₱99</b></span><span>Dry + Fold <b>₱119</b></span></div>
    ${field('Shop opening date', 'openingDate', state.data.openingDate, { type: 'date', required: false,
      detail: 'Set the opening date to apply ₱188 full-service pricing for the first 60 days.' })}`;
  dialog.innerHTML = `<form data-form="${type}" data-id="${record?.id ?? newId()}" data-day="${state.day}"
    data-updated-at="${escapeHtml(record?.updatedAt ?? '')}" ${draft ? 'data-checkout' : ''}>
    <div class="dialog-header"><h2 id="entry-title">${label}</h2><button type="button" class="icon-button" data-action="close" aria-label="Close">${icon('close')}</button></div>
    <div class="dialog-body">${fields}<p class="form-error" data-save-error role="alert" hidden></p></div>
    <div class="dialog-footer">
      ${type === 'sale' ? `<div class="sale-total" aria-live="polite"><span data-sale-total-label>Total</span>
        <strong data-sale-amount></strong><span data-sale-cycles></span></div>` : ''}
      ${draft ? '' : '<button type="button" class="button secondary" data-action="close">Cancel</button>'}
      <button type="submit" class="button primary">Save ${{ sale: 'sale', expense: 'expense', stock: 'counts', 'cash-count': 'count', settings: 'settings' }[type]}</button>
    </div>
    </form>`;
  dialog.setAttribute('aria-labelledby', 'entry-title');
  dialog.showModal();
  fitSheetToViewport();
  if (type === 'sale') {
    const form = dialog.querySelector('form');
    if (draft) renderCheckoutOrder(form);
    else renderSalePreview(form);
    renderInvoicePayment(form);
  }
}

function fitSheetToViewport() {
  const viewport = window.visualViewport;
  if (!dialog.open || !viewport || viewport.scale !== 1) return;
  const offset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
  dialog.style.setProperty('--sheet-height', `${viewport.height}px`);
  dialog.style.setProperty('--sheet-offset', `${offset}px`);
}

window.visualViewport?.addEventListener('resize', fitSheetToViewport);
window.visualViewport?.addEventListener('scroll', fitSheetToViewport);
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  if (dialog.dataset.sheet === 'register-receipt') {
    main.querySelector('[data-action="quick-view-receipt"]')?.focus({ preventScroll: true });
  }
  if (dialog.dataset.sheet === 'checkout') {
    const target = main.querySelector('[data-action="quick-review"]:enabled') ?? main.querySelector('.quick-tile');
    target?.focus({ preventScroll: true });
  }
});

function toast(message) {
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => { notice.hidden = true; }, 3400);
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action: command, view, period, shift, id, cashDay, salesView, invoiceView, invoiceFilter, type } = button.dataset;
  if (command === 'signup-mode' || command === 'login-mode') {
    showSignIn(command === 'signup-mode');
    return;
  }
  if (command === 'sign-out') {
    auth.signOut({ scope: 'local' }).then(({ error }) => {
      if (error) throw error;
    }).catch((error) => toast(registerError(error, 'signout')));
    return;
  }
  if (invoiceView) {
    state.invoiceFilter = invoiceView;
    state.salesView = 'records';
    state.view = 'sales';
    window.scrollTo(0, 0);
    load();
    return;
  }
  if (invoiceFilter) {
    state.invoiceFilter = invoiceFilter;
    render();
    main.querySelector(`[data-invoice-filter="${invoiceFilter}"]`).focus({ preventScroll: true });
    return;
  }
  if (salesView || command === 'register') {
    state.salesView = salesView ?? 'register';
    state.view = 'sales';
    window.scrollTo(0, 0);
    load();
    return;
  }
  if (command === 'quick-add') {
    addQuickItem(type);
    return;
  }
  if (command === 'split-supply') {
    const form = button.closest('form[data-checkout]');
    const index = Number(button.dataset.line);
    const line = quickSale.lines[index];
    if (!form || form.hasAttribute('aria-busy') || line.quantity < 2 || quickSale.lines.length >= 100) return;
    line.quantity -= 1;
    quickSale.lines.splice(index + 1, 0, { ...line, quantity: 1, supplyUse: null });
    updateQuickReceipt();
    renderCheckoutOrder(form);
    form.querySelector(`[data-checkout-line="${index + 1}"] [name="supplyUse"]`).focus();
    return;
  }
  if (command === 'quick-step') {
    if (button.closest('form[aria-busy="true"]')) return;
    const index = Number(button.dataset.line);
    const line = quickSale.lines[index];
    line.quantity = Math.min(999, line.quantity + Number(button.dataset.step));
    if (line.quantity === 0) quickSale.lines.splice(index, 1);
    updateQuickReceipt('Receipt updated');
    if (dialog.open && dialog.dataset.sheet === 'checkout') renderCheckoutOrder(button.closest('form'));
    const focusLine = Math.min(index, quickSale.lines.length - 1);
    const receipt = dialog.open ? dialog : main;
    const target = receipt.querySelector(`[data-line="${focusLine}"][data-step="${button.dataset.step}"]:enabled`)
      ?? receipt.querySelector(`[data-line="${focusLine}"]:enabled`);
    (target ?? receipt.querySelector(dialog.open ? '[data-action="close"]' : '[data-action="quick-add"]')).focus({ preventScroll: true });
    return;
  }
  if (command === 'quick-review' && quickSale.lines.length) {
    if (dialog.open && dialog.dataset.sheet === 'register-receipt') dialog.close();
    openForm('sale', undefined, quickSale);
    return;
  }
  if (command === 'quick-view-receipt') {
    openQuickReceipt();
    return;
  }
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
  if (cashDay) {
    state.day = cashDay;
    state.period = 'day';
    window.scrollTo(0, 0);
    load();
  }
  if (shift && state.data) {
    const anchor = shift === '-1' ? state.data.start : state.data.end;
    state.day = shiftDay(anchor, Number(shift));
    load();
  }
  if (command === 'close') dialog.close();
  if (command === 'reload') load();
  if (['sale', 'expense', 'stock', 'cash-count', 'settings'].includes(command)) openForm(command, id);
});

document.addEventListener('change', (event) => {
  const input = event.target;
  if (input.id === 'view-date' && input.value && input.checkValidity()) {
    state.day = input.value;
    load();
  }
  const form = input.closest('form[data-form="sale"]');
  if (form && input.name === 'payment') {
    form.elements.confirmPayment.checked = false;
    form.elements.receivedAmount.value = '';
    form.elements.paymentReference.value = '';
    form.elements.receivedDay.value = shopDate();
    renderInvoicePayment(form);
    return;
  }
  if (form && ['confirmPayment', 'invoiceStatus'].includes(input.name)) {
    renderInvoicePayment(form);
    return;
  }
  if (!form || !['itemType', 'day'].includes(input.name)) return;
  const day = form.elements.day.value;
  if (!day || !form.elements.day.checkValidity()) return;
  if (input.name === 'day') renderInvoicePayment(form);
  if (form.hasAttribute('data-checkout')) {
    quickSale.day = day;
    for (const line of quickSale.lines) {
      line.unitPrice = servicePrice(line.type, day, state.data.openingDate) ?? line.unitPrice;
    }
    updateQuickReceipt();
    renderCheckoutOrder(form);
    return;
  }
  const changedItem = input.closest('[data-sale-line]');
  if (changedItem) {
    changedItem.dataset.customPrice = 'false';
    changedItem.dataset.machine = '';
    changedItem.querySelector('.machine-label').hidden = true;
    changedItem.querySelector('[name="itemWash"]').value = 0;
    changedItem.querySelector('[name="itemDry"]').value = 0;
    changedItem.querySelector('[name="supplyUse"]').value = '';
  }
  for (const card of changedItem ? [changedItem] : form.querySelectorAll('[data-sale-line]')) {
    if (card.dataset.customPrice === 'true') continue;
    const price = servicePrice(card.querySelector('[name="itemType"]').value, day, state.data.openingDate);
    card.querySelector('[name="itemPrice"]').value = price === undefined ? '' : price / 100;
  }
  renderSalePreview(form);
});

dialog.addEventListener('invalid', (event) => {
  const disclosure = event.target.closest('.checkout-sale-details, .product-count-form');
  if (disclosure) disclosure.open = true;
}, true);

document.addEventListener('toggle', (event) => {
  if (event.target.matches('.payment-panel')) state.paymentBreakdownOpen = event.target.open;
}, true);

dialog.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  const form = button?.closest('form[data-form="sale"]:not([data-checkout])');
  if (!form) return;
  const list = form.querySelector('#sale-items');
  const { action, quantityStep } = button.dataset;
  if (action === 'add-sale-item') {
    list.insertAdjacentHTML('beforeend', saleLineFields(form.elements.day.value || state.day, ''));
    list.lastElementChild.querySelector('[name="itemType"]').focus();
  } else if (action === 'remove-sale-item' && list.childElementCount > 1) {
    const card = button.closest('[data-sale-line]');
    const focusCard = card.nextElementSibling ?? card.previousElementSibling;
    card.remove();
    focusCard.querySelector('[name="itemType"]').focus();
  } else if (quantityStep) {
    const input = button.closest('.quantity-stepper').querySelector('input');
    const next = Number(input.value) + Number(quantityStep);
    input.value = Math.min(Number(input.max), Math.max(Number(input.min), next));
  } else {
    return;
  }
  renderSalePreview(form);
});

dialog.addEventListener('input', (event) => {
  const input = event.target;
  const productCounts = input.closest('.product-count-form');
  if (productCounts) {
    const total = input.form.elements[productCounts.dataset.countTotal];
    const entered = Array.from(productCounts.querySelectorAll('input')).filter((field) => field.value !== '');
    if (!total.readOnly) productCounts.dataset.manualTotal = total.value;
    total.readOnly = entered.length > 0;
    total.value = entered.length ? entered.reduce((sum, field) => sum + Number(field.value), 0) : productCounts.dataset.manualTotal ?? '';
    return;
  }
  if (input.name === 'discount' && input.form.dataset.form === 'sale') {
    if (input.form.hasAttribute('data-checkout')) {
      const discount = cents(input.value);
      if (Number.isSafeInteger(discount) && !input.validity.badInput && !input.validity.rangeUnderflow && !input.validity.stepMismatch) {
        quickSale.discount = discount;
      }
      updateQuickReceipt();
      renderCheckoutTotal(input.form);
    } else {
      renderSalePreview(input.form);
    }
    return;
  }
  const orderRow = input.closest('[data-checkout-line]');
  if (orderRow) {
    const line = quickSale.lines[Number(orderRow.dataset.checkoutLine)];
    if (input.name === 'unitPrice') {
      line.unitPrice = input.validity.valid ? cents(input.value) : null;
      orderRow.querySelector('[data-checkout-unit]').textContent = line.unitPrice === null ? 'Price needed' : `${peso(line.unitPrice)} each`;
      orderRow.querySelector('[data-checkout-price]').textContent = line.unitPrice === null ? '—' : peso(lineTotals(line).revenue);
    } else if (input.name === 'supplyUse') {
      line.supplyUse = input.value || null;
    } else {
      line[input.name] = input.validity.valid ? Number(input.value) : 0;
    }
    updateQuickReceipt();
    renderCheckoutTotal(input.form);
    return;
  }
  const card = input.closest('[data-sale-line]');
  if (!card) return;
  if (event.target.name === 'itemPrice') card.dataset.customPrice = 'true';
  renderSalePreview(card.closest('form'));
});

dialog.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const { form: type, day, id } = form.dataset;
  const submit = form.querySelector('[type=submit]');
  if (submit.disabled) return;
  const raw = Object.fromEntries(new FormData(form));
  const errorNode = form.querySelector('[data-save-error]');
  let endpoint;
  let data;
  if (type === 'sale') {
    endpoint = '/api/sales/' + id;
    const confirmation = raw.confirmPayment
      ? { amount: cents(raw.receivedAmount), reference: raw.paymentReference, receivedDay: raw.receivedDay } : null;
    const lines = form.hasAttribute('data-checkout') ? quickSale.lines : Array.from(form.querySelectorAll('[data-sale-line]'), readSaleLine);
    const customerName = raw.customerName.trim();
    if (raw.invoiceStatus === 'unpaid' && !customerName) {
      errorNode.textContent = 'Enter a customer name for the unpaid invoice.';
      errorNode.hidden = false;
      form.elements.customerName.focus();
      return;
    }
    data = {
      day: raw.day, note: raw.note, payment: raw.payment ?? 'cashless', confirmation,
      customerName, invoiceStatus: raw.invoiceStatus, paidDay: raw.cashPaidDay ?? raw.receivedDay ?? raw.day,
      expectedUpdatedAt: form.dataset.updatedAt || null, discount: cents(raw.discount), lines, doseUsageVersion: 1,
    };
  }
  if (type === 'expense') {
    endpoint = '/api/expenses/' + id;
    data = { ...raw, amount: cents(raw.amount) };
  }
  if (type === 'stock') {
    endpoint = '/api/inventory/' + day;
    const count = (name) => raw[name] === '' ? null : Number(raw[name]);
    const breakdown = (key, kind) => Object.fromEntries(Object.keys(inventoryProducts[key])
      .map((code) => [code, count(`${key}-${kind}-${code}`)]).filter(([, value]) => value !== null));
    data = Object.fromEntries(Object.keys(supplies).map((key) => [key, {
      starting: count(key + 'Starting'), closing: count(key + 'Closing'), waste: count(key + 'Waste') ?? 0,
      purchased: count(key + 'Purchased') ?? 0,
      extraWashDoses: count(key + 'ExtraWash') ?? 0,
      startingBreakdown: breakdown(key, 'start'), closingBreakdown: breakdown(key, 'close'),
    }]));
  }
  if (type === 'cash-count') {
    endpoint = '/api/cash/' + day;
    data = {
      opening: cents(raw.opening),
      bankDeposit: cents(raw.bankDeposit),
      counted: raw.counted === '' ? null : cents(raw.counted),
    };
  }
  if (type === 'settings') {
    endpoint = '/api/settings';
    data = raw;
  }
  submit.disabled = true;
  form.setAttribute('aria-busy', 'true');
  errorNode.hidden = true;
  try {
    await api(endpoint, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (form.hasAttribute('data-checkout')) quickSale = { id: newId(), day: shopDate(), lines: [] };
    dialog.close();
    toast({ sale: 'Sale saved', expense: 'Expense saved', stock: 'Inventory counts saved', 'cash-count': 'Cash count saved', settings: 'Pricing settings saved' }[type]);
    if (data.day && (type !== 'sale' || !form.dataset.updatedAt)) state.day = data.day;
    await load();
  } catch (error) {
    errorNode.textContent = registerError(error, type);
    errorNode.hidden = false;
    errorNode.scrollIntoView({ block: 'nearest' });
  } finally {
    form.removeAttribute('aria-busy');
    submit.disabled = form.hasAttribute('data-checkout') && !quickSale.lines.length;
  }
});

main.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!form.matches('[data-account]')) return;
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const input = Object.fromEntries(new FormData(form));
  const credentials = { email: input.email.trim(), password: input.password };
  const status = form.querySelector('[role="alert"]');
  const createAccount = form.dataset.account === 'signup';
  submit.disabled = true;
  status.hidden = true;
  try {
    const { data, error } = createAccount
      ? await auth.signUp({ ...credentials, options: { emailRedirectTo: new URL('.', location.href).href } })
      : await auth.signInWithPassword(credentials);
    if (error) throw error;
    if (data.session) showRegister();
    else showSignIn(false, 'Check your email for a confirmation link. If it doesn’t arrive, ask the shop owner to set up your login.');
  } catch (error) {
    status.textContent = registerError(error, createAccount ? 'signup' : 'signin');
    status.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') showSignIn();
});
auth.getSession().then(({ data, error }) => {
  if (error) throw error;
  if (data.session) showRegister();
  else showSignIn();
}).catch((error) => showSignIn(false, registerError(error, 'session')));
