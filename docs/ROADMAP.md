# Ribbon — Roadmap

Target: **live in ~2 weeks** with one developer. Each milestone ends with something testable.

## M0 — Engine (done ✅)
- [x] Rule engine `rules.js` + discount function (gifts + free shipping) — 15 tests incl. guard
- [x] Checkout guard function
- [x] Theme snippet + `ribbon.js` (bar, gift add/remove/clamp, serialized sync) — 6 tests
- [x] Analytics: order parser (Ribbon + Kite history) — 3 tests, aggregates, webhook route
- [x] Config validation + atomic publish service, Prisma models

## M1 — Scaffold & wire up (day 1–2)
- [ ] `shopify app init` (React Router template) in this folder; Postgres; deploy to host
- [ ] Copy `extensions/*`, `app-src/*` → `app/`, append `prisma/ribbon.prisma`; `prisma migrate`
- [ ] Reconcile function target/field names with generated templates (GUIDE §7); `npm test` stays green
- [ ] `shopify app deploy`; install on store via custom distribution
- [ ] Temporary: publish `docs/example-config.json` with a tiny script/route → see discount node "Ribbon — progress bar rewards" in admin
**Done when:** discount + validation exist in admin; `shop.metafields.ribbon.config` renders in a test theme.

## M2 — Admin UI (day 3–5)
- [ ] **Campaign page** (`app.campaign.jsx`): enable toggle; tier rows (threshold SEK, optional per-currency overrides from `shop.currencySettings`, reward type, variant via App Bridge resource picker, labels per published locale from `shopLocales`, message); remaining/complete texts; Save → `publishConfig` with inline errors
- [ ] **Dashboard** (`app._index.jsx`): date range (7/30/90 d), KPI tiles from `summary()`, daily chart from `daily()`
- [ ] Backfill job: bulk operation over orders (last 60 d, or more with `read_all_orders`) → `orderStatFromWebhook`-compatible rows → upsert
**Done when:** a non-dev can change a threshold and see it on the storefront after refresh; dashboard shows Kite-era history.

## M3 — Theme integration & QA (day 6–8)
- [ ] Follow `theme/INSTALL.md` on a duplicated theme (drawer + cart page, hide controls on gift lines, call `Ribbon.sync()`)
- [ ] Remove Kite embed/blocks in that theme copy only
- [ ] QA matrix (SE/SEK, DK/DKK, + every other active market):
  - below / exactly at / above each threshold; equal thresholds (485/485)
  - add & remove products from drawer and cart page; qty +/- on gift (must snap back to 1)
  - gift sold out → no loop, no error to customer
  - remove products in another tab, then go to checkout → guard blocks; return to cart → gift removed
  - forged `_ribbon_gift` via devtools on another product → not discounted
  - combines with "30% OFF", VIP (Subscribfy), Magyx free shipping, discount codes
  - mobile drawer, slow 3G, JS disabled (bar absent, checkout still correct)
  - order created → appears in dashboard; gift units & tiers correct
**Done when:** every row passes on the preview theme.

## M4 — Cutover (day 9–10)
- [ ] Do GUIDE §8 steps 1, 4. Watch: orders with `_ribbon_gift`, checkout errors, support inbox for 48 h.
- [ ] Rollback rehearsed once on the preview theme before going live.

## M5 — After launch (only if needed)
- Order tag `Ribbon: Gift` via `tagsAdd` (if ops/Flow used Kite tags)
- Exclude products from qualifying subtotal (VIP membership, shipping protection) via `hasAnyTag` in function input
- Storefront funnel analytics (bar seen → tier unlocked) via Web Pixel extension
- Gift COGS in dashboard (inventoryItem.unitCost)
- Schedule start/end dates
