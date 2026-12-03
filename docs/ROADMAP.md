# Ribbon — Roadmap

Target: **live in ~2 weeks** with one developer. Each milestone ends with something testable.

## M0 — Engine (done ✅)
- [x] Rule engine `rules.js` + discount function (gifts + free shipping) — 15 tests incl. guard
- [x] Checkout guard function
- [x] Theme snippet + `ribbon.js` (bar, gift add/remove/clamp, serialized sync) — 6 tests
- [x] Analytics: order parser (Ribbon + Kite history) — 3 tests, aggregates, webhook route
- [x] Config validation + atomic publish service, Prisma models

## M1 — Scaffold & wire up ✅ (code) · ⏳ (needs you)
- [x] React Router app shell merged in (official template, API 2026-10), Postgres schema + init migration
- [x] `shopify.app.toml`: scopes + `orders/create` webhook; Railway-ready `Dockerfile`; prod build boots
- [x] Multi-store: everything keyed by shop, analytics in each shop's own time zone/currency
- [ ] **You:** `shopify app config link`, Railway project, `shopify app deploy` — see `docs/DEPLOY.md`
- [ ] Confirm generated function target names (GUIDE §7) once `schema.graphql` exists; `npm test` stays green
**Done when:** discount + validation exist in admin; `shop.metafields.ribbon.config` renders in a test theme.

## M2 — Admin UI ✅
- [x] **Campaign page** (`app/routes/app.campaign.jsx`): enable, auto-add on/off, texts per published locale,
      goals (threshold, reward, gift via resource picker, cart label, label per locale, pinned per-currency amounts),
      Save → validate → atomic publish. Goals are sorted by threshold on save.
- [x] **Analytics** (`app/routes/app._index.jsx`): 7/30/90/365 d; Kite's metrics — revenue vs previous period,
      orders with offer %, AOV vs baseline, DER, threshold hit rate, first-time buyers, gift-hunter rate,
      per-goal table, customer segments, daily chart. Verified against Postgres with seeded data.
- [x] **Backfill**: bulk operation → JSONL → OrderStat (skips existing rows), started from the Analytics page.
**Done when:** a non-dev can change a threshold and see it on the storefront after refresh; dashboard shows Kite-era history.

## M2.5 — Redesign + Kite parity ✅ (2 Dec 2026)
- [x] Admin rebuilt in Polaris React following magyx-cart-drawer: Offers list (stats, theme status, bulk actions),
      offer editor (nav, live preview with the real ribbon.js, save bar), Analytics (date ranges, tooltips, chart,
      goal table, segments), Help & Support (setup guide with copyable code)
- [x] Every Kite "TryScent Days" option: progress subtotal/quantity, before/after discount, gift / shipping % or fixed /
      order % or fixed goals, per-currency amounts, translations, heading, placement, design, combinations, schedule,
      eligibility (tags, logged in, countries), auto-add, highest gift only, widget only
- [ ] Product subtotal/quantity progress (collection-scoped) — Kite has it, TryScent doesn't use it

## M3 — Theme integration & QA (day 6–8)
- [ ] On a duplicated theme: turn on the Ribbon app embed, place `<div data-ribbon-bar …>` in drawer + cart page, redraw drawer on `ribbon:cart-updated`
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
- Customer eligibility (markets / customer tags), "gift from highest tier only" — Kite has them, TryScent doesn't use them
