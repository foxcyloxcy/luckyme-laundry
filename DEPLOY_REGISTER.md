# LuckyMe Laundry register deployment

The [live staff register](https://luckyme-laundry-register.luckyllemos0909.workers.dev/) runs on Cloudflare Workers from the `site/` directory on `luckyme-register-backend`. Supabase stores the shop records. GitHub Pages serves the UI demo separately.

## Register workflows

- **Sales** supports multiple service and add-on lines, manual peso discounts, and paid or unpaid invoices. Enter a customer name when saving an unpaid invoice. In **Sales records**, **Unpaid** follows the selected sale date or period, and **Paid** follows the payment date or period. Use **View unpaid across all dates** to see the full outstanding list. Open an unpaid invoice to mark it paid, choose a payment method, and enter the received date. Cashless payments also require confirmation.
- **Pricing** uses the owner's opening date to apply the ₱188 full-service price for 60 days. The regular price is ₱198.
- **Inventory** shows detergent and fabcon side by side. The reconciliation through the selected date starts with the first opening count or recorded purchase, then adds purchases and subtracts recorded usage and waste. Enter new doses bought for the date in **Edit counts**. **Count variance** is the physical closing count less expected inventory. Open **Daily counts and usage** for the product breakdowns and daily counts. A closing count and its breakdown carry to the next day's daily details when its starting count is blank. Each logged wash uses one dose of each supply. Replacements count toward that dose. Extra doses used in washes, take-home doses, and add-ons with unrecorded use also reduce stock.
- **Cash** records opening cash, the day's total cash bank deposits, and counted closing cash. Expected closing cash equals opening cash plus cash received minus cash expenses and cash bank deposits. Payments on new invoices count on the date received. Services count on the original sale date, whether paid or unpaid. Legacy receipts retain their reported payment dates.
- **Overview** shows loads, the 7-day machine-cycle chart, expense and payment totals, and average loads per week, month, and year from the first logged load. The paid and unpaid counts follow the selected period and open their respective Sales views. The averages include partial periods.

## Backend

The Supabase project is LuckyMe Laundry in Singapore. Apply the migrations in `supabase/migrations/` in order for a new database. They create the private `luckyme` schema and expose authenticated RPCs through `public`. Keep the private schema outside the Data API's exposed schemas.

The browser uses a publishable key and the signed-in user's session. The API checks each request against the approved email list and requires a confirmed Supabase Auth account. The owner role can change the opening date. Keep email confirmation enabled.

Add approved staff in the project's SQL Editor. Do this before the staff member creates their login.

```sql
insert into luckyme.staff (email, role)
values (lower('staff@example.com'), 'staff');
```

Remove a staff member's entry to revoke shop access. Configure a production SMTP provider for signup invitations, confirmations, and password recovery. Supabase's built-in mail service only sends to addresses on the project team. Invite users through the project's Auth dashboard if using an invite-only enrollment process.

## Frontend

Production releases use direct static uploads to the `luckyme-laundry-register` Worker. Apply and verify any Supabase migration first. Run `npm run build --prefix site`, upload the contents of `site/dist/` as a new Worker deployment, and verify the production URL serves the updated assets. The repository also includes a Wrangler configuration for serving the same build.

After the production URL is assigned, set that URL as the Site URL and add the exact callback URL to Auth → URL Configuration in the dedicated Supabase project. The staff login setup page uses the site's root as the email confirmation redirect. Open the register and choose **Set up staff login** to create the account and confirm your email. Then sign in and verify that a receipt is visible from a second signed-in device.

## Verification

From the repository root, run:

```sh
npm ci --prefix site
npm test --prefix site
npm run build --prefix site
cd site
npx wrangler deploy --dry-run
```

The database test covers owner and staff access, anonymous denial, receipt replacement and rollback, duplicate payment references, stock and expenses, and the cash report.
