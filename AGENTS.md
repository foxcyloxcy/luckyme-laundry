# LuckyMe Laundry

- The live staff register lives in `site/` on `luckyme-register-backend`. It runs on Cloudflare Workers with Supabase. See [DEPLOY_REGISTER.md](DEPLOY_REGISTER.md) for the deployed URL, current workflows, and release steps.
- Keep register changes mobile-first. Use the existing date, payment, inventory, and report helpers. Business dates use Asia/Manila. Store money as integer centavos and inventory as whole doses.
- Keep changes to deployed database migrations additive. Preserve existing records and support cached register tabs when adding fields. Keep staff and owner authorization on the server. Use the Supabase publishable key in the browser.
- Run `npm test --prefix site` and `npm run build --prefix site`. When modifying a form or report, verify the affected flow at phone width. Apply and verify database migrations before publishing a frontend that uses them.
- Update the register documentation when a change affects shop workflows, reporting rules, or release steps.
