# LuckyMe Laundry register deployment

The [live staff register](https://luckyme-laundry-register.luckyllemos0909.workers.dev/) runs on Cloudflare Workers from the `site/` directory on `luckyme-register-backend`. Supabase stores the shop records. GitHub Pages serves the UI demo separately.

## Register workflows

- **Sales** supports multiple service and add-on lines, manual peso discounts, Cash and GCash payment tracking, and manual confirmation of cashless payments.
- **Pricing** uses the owner's opening date to apply the ₱188 full-service price for 60 days. The regular price is ₱198.
- **Inventory** tracks starting, closing, and wasted doses for detergent and fabcon. Tap either total to view its product breakdown. Enter product counts in Edit counts to calculate the total. The previous closing total and breakdown carry forward when the next starting count is blank. Each logged wash expects one dose of detergent and one dose of fabcon. Estimated wash usage subtracts closing stock, add-ons sold, and waste from starting stock. The report shows when the two supply estimates differ.
- **Cash** records opening cash, the day's total cash bank deposits, and counted closing cash. Expected closing cash equals opening cash plus cash sales minus cash expenses and cash bank deposits. Deposits are shown separately in day, week, and month totals.
- **Overview** shows loads, the 7-day machine-cycle chart, expense and payment totals, and average loads per week, month, and year from the first logged load. The averages include partial periods.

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
