import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { InputError, openStore } from './store.js';
import { shopDate } from './public/model.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const password = process.env.LUCKYME_PASSWORD;
if (!['localhost', '127.0.0.1', '::1'].includes(host) && !password) {
  throw new Error('Set LUCKYME_PASSWORD before listening on a network interface.');
}
const credential = password ? Buffer.from('luckyme:' + password) : null;
const path = resolve(process.env.LUCKYME_DB || 'data/luckyme.sqlite');
mkdirSync(dirname(path), { recursive: true });
const store = openStore(path);
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/model.js': ['model.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
};

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

async function body(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new InputError('Send the entry as JSON.');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length <= 8192) chunks.push(chunk);
  }
  if (length > 8192) throw new InputError('This entry is too large.');
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks));
  } catch {
    throw new InputError('Invalid entry.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new InputError('Invalid entry.');
  return data;
}

function authorized(request) {
  if (!credential) return true;
  const [method, token] = (request.headers.authorization ?? '').split(' ');
  if (method?.toLowerCase() !== 'basic' || !token) return false;
  const received = Buffer.from(token, 'base64');
  return received.length === credential.length && timingSafeEqual(received, credential);
}

createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (!authorized(request)) {
    response.setHeader('WWW-Authenticate', 'Basic realm="LuckyMe Laundry"');
    return json(response, 401, { error: 'Sign in to LuckyMe Laundry.' });
  }
  try {
    const url = new URL(request.url, 'http://local');
    if (request.method === 'GET' && Object.hasOwn(files, url.pathname)) {
      const [file, type] = files[url.pathname];
      response.writeHead(200, { 'Content-Type': type });
      return response.end(readFileSync(new URL('public/' + file, import.meta.url)));
    }
    if (request.method === 'GET' && url.pathname === '/api/shop') {
      const period = url.searchParams.get('period') || 'day';
      if (!['day', 'week', 'month'].includes(period)) throw new InputError('Choose day, week, or month.');
      return json(response, 200, store.snapshot(url.searchParams.get('day') || shopDate(), period));
    }
    if (request.method === 'PUT') {
      const site = request.headers['sec-fetch-site'];
      if (site && site !== 'same-origin' && site !== 'none') return json(response, 403, { error: 'Open the app directly to save changes.' });
      const [, api, resource, id, extra] = url.pathname.split('/');
      if (api === 'api' && !extra) {
        if (resource === 'sales' && id) return json(response, 200, store.saveSale(id, await body(request)));
        if (resource === 'expenses' && id) return json(response, 200, store.saveExpense(id, await body(request)));
        if (resource === 'inventory' && id) {
          store.saveInventory(id, await body(request));
          return json(response, 200, { saved: true });
        }
        if (resource === 'settings' && !id) {
          store.setOpeningDate((await body(request)).openingDate);
          return json(response, 200, { saved: true });
        }
      }
    }
    return json(response, 404, { error: 'Page or entry not found.' });
  } catch (error) {
    if (error instanceof InputError) return json(response, 400, { error: error.message });
    console.error(error);
    return json(response, 500, { error: 'The server could not complete the request.' });
  }
}).listen(port, host, () => console.log(`LuckyMe Laundry is listening on port ${port}`));
