# LuckyMe Laundry register deployment

The staff register uses the mobile checkout UI from the GitHub Pages demo. Supabase stores live sales, GCash confirmations, inventory counts, expenses, cash counts, and the opening date. The demo and staff register have different deployment targets.

## Backend

The Supabase project is LuckyMe Laundry in Singapore. Apply the migrations in `supabase/migrations/` in order for a new database. They create the private `luckyme` schema and expose the `luckyme_read` and `luckyme_write` RPCs through `public`. Keep the private schema outside the Data API's exposed schemas.

The browser uses a publishable key and the signed-in user's session. The API checks each request against the approved email list and requires a confirmed Supabase Auth account. The owner role can change the opening date. Keep email confirmation enabled.

Add approved staff in the project's SQL Editor. Do this before the staff member creates their login.

```sql
insert into luckyme.staff (email, role)
values (lower('staff@example.com'), 'staff');
```

Remove a staff member's entry to revoke shop access. Configure a production SMTP provider for signup invitations, confirmations, and password recovery. Supabase's built-in mail service only sends to addresses on the project team. Invite users through the project's Auth dashboard if using an invite-only enrollment process.

The live database starts empty. The GitHub Pages sample data is generated in memory. Any real records from another store need a separate import.

## Frontend

For the staff register, connect this repository to Cloudflare Workers with Static Assets. Use this branch and `site` as the root directory. Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. The Wrangler configuration serves the generated `dist` folder.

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
