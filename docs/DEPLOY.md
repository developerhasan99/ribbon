# Ribbon — Deploy (Railway) & install on stores

One app, one Railway service, installed on every store in the Shopify Plus organization
(Partner Dashboard → Distribution → **Custom distribution → Plus organization**).

## Current setup (2 Dec 2026)
| What | Where |
|---|---|
| Shopify app | "Ribbon", Dev Dashboard org MAGYX, client id `69d0a9b894e45b82887b04b12f73a003` (linked in `shopify.app.toml`) |
| Railway | project `vibrant-acceptance` → services `ribbon` (GitHub `developerhasan99/ribbon`, auto-deploys `main`) + `Postgres` |
| URL | https://ribbon-production.up.railway.app (port 8080) |
| Shopify API version | 2026-10 for app, webhooks and both functions — versions expire after ~12 months, bump all together |

Steps 1–3 below are done and the app is live (2 Dec 2026). `SHOPIFY_API_SECRET` is set in Railway by hand — never commit it.

## 1. Register the app (once, interactive, ~1 min)
```bash
cd ~/Desktop/ribbon
shopify app config link        # → your org → "Create new app" → name: Ribbon
```
This fills `client_id`, `application_url`, `[auth]` in `shopify.app.toml`.

## 2. Railway (once)
1. Push this folder to a private GitHub repo (`package-lock.json` must be committed).
2. Railway → New project → **Deploy from GitHub repo**. It builds the `Dockerfile`.
3. Add a **PostgreSQL** service to the project.
4. App service → Variables:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Railway reference) |
| `SHOPIFY_API_KEY` | Client ID (Partner Dashboard → app → Settings) |
| `SHOPIFY_API_SECRET` | Client secret |
| `SCOPES` | same string as `[access_scopes] scopes` in `shopify.app.toml` |
| `SHOPIFY_APP_URL` | the Railway public URL, e.g. `https://ribbon-production.up.railway.app` |
| `NODE_ENV` | `production` |

5. Settings → Networking → **Generate domain** (that's `SHOPIFY_APP_URL`). Healthcheck path: `/`.
Migrations run on every boot (`prisma migrate deploy`), so deploys are zero-touch.

## 3. Point Shopify at Railway and push extensions
In `shopify.app.toml` set `application_url` and `[auth] redirect_urls` to the Railway URL
(`https://…/auth/callback`, `https://…/auth/shopify/callback`, `https://…/api/auth/callback`), then:
```bash
shopify app deploy             # pushes config, webhooks, ribbon-discount, ribbon-guard
```
First deploy also generates `extensions/*/schema.graphql`; run `npm test` after any API-version bump.

## 4. Partner Dashboard (once)
- **API access → Protected customer data**: request Level 1 (orders webhooks + customer id for segments). Without it `orders/create` is not delivered.
- **API access → read_all_orders**: request it if you want to import more than 60 days of history.
- **Distribution → Custom → Plus organization**, then install on each store from the link.

## 5. Per store (each store in the org)
1. Install from the custom distribution link → open Ribbon → **Campaign** → set goals → **Save & publish**.
   This creates the "Ribbon — progress bar rewards" automatic discount + "Ribbon gift guard" validation.
2. Checkout settings → **Checkout rules**: confirm "Ribbon gift guard" is on.
3. Theme: follow the app's Help page (turn on the Ribbon app embed, place the bar) on a duplicated theme.
4. Analytics → **Import order history** (once).

## Rollback
Campaign → untick "Campaign enabled" → Save (bar disappears, nothing is discounted). Theme rollback per GUIDE §8.
