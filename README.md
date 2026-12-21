# LuckyMe Laundry

A mobile-first shop operations app for sales, wash and dry cycles, detergent and Fabcon, and expenses. Records use the Asia/Manila business date and are stored in SQLite.

## Run locally

Requires Node.js 24 or newer. No dependencies to install.

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000). Use `npm run dev` to reload the server on changes or `npm test` to run the business-rule tests. The database is created at `data/luckyme.sqlite`. Set `LUCKYME_DB` to use a different path. Keep a current SQLite backup of any live records.

For access from another device, run behind an HTTPS reverse proxy and configure `LUCKYME_PASSWORD`. Staff sign in with username `luckyme` and the configured password. The app binds to loopback by default. Setting `HOST` to a network interface requires a password.

## Shop workflow

- **Sales** — Full service records one wash and one dry per load, wash only records one wash, and dry + fold records one dry. Jeans, comforter, bedsheet, and towel entries accept a unit price and actual wash and dry cycle totals for the entry. Supply add-ons can record both the extra doses sold and the total add-on charge.
- **Pricing** — Standard prices are ₱198 full service, ₱99 wash only, and ₱119 dry + fold. Enter the opening date in Pricing settings to default full service to ₱188 for the first 60 calendar days, including opening day. The price stored on each sale is editable.
- **Inventory** — Enter a closing count for the day before your first tracked day to establish the starting stock. Each day, enter total stock received and physical closing counts in standard doses. For each supply, the estimated standard wash doses are previous day’s closing count plus stock received, minus today’s closing count and extra doses sold. A missing close leaves the estimate pending. The app checks the result against one standard dose per logged wash cycle for each supply.
- **Expenses** — Record the date, amount, category, and description. The overview shows sales, expenses, and logged cycles by day, Monday–Sunday week, or calendar month.

Cycle totals come from recorded services. Inventory reconciliation provides a separate cross-check against physical stock. Machine telemetry can be added later when equipment counter access is available.
