# Ribbon

In-house Shopify app replacing Kite on TryScent: tiered cart progress bar → free gifts + free shipping, plus analytics.
## Brief (from the owner — this decides every trade-off)
- Replace Kite (`free-gift-28` on store `globisoft`) with only what we use: **cart progress bar → free gifts + free shipping**, the **discount**, and **analytics**.
- **Simple and rock solid beats features.** No script/code injection, no widget builder, no fancy extras.
- Ribbon loads through an **app embed** (`extensions/ribbon-theme`); we place the bar in theme code by hand (`<div data-ribbon-bar data-ribbon-location="…">`).
- **Ship ASAP.**

Read `docs/GUIDE.md` (architecture, rules contract, cutover) and `docs/ROADMAP.md` (what's next) before changing behaviour.

## Status
- Engine (M0), app shell (M1 code) and admin UI (M2) done; see `docs/ROADMAP.md`. Next: link + deploy (`docs/DEPLOY.md`), theme QA (M3).
- One app for every store in the owner's Shopify Plus org; hosted on Railway (Dockerfile) with Postgres.
- Layout: `app/routes` (Offers home, offer editor `app.offers.$id`, Analytics, Help), `app/components` (editor sections, format),
  `app/services` (pure modules are tested; `*.server.js` touch Prisma/Admin API), `extensions/` (functions + `ribbon-theme` app embed), `prisma/`.
- Offers: many per shop, exactly one ACTIVE (published). Kite-parity options are documented in GUIDE §4.

## Tests
```bash
npm test          # functions/rules/guard/options, ribbon.js incl. preview mode, order parser, offer settings
npm run build     # app compiles
```
Analytics SQL has no unit test (needs Postgres); verify against a local Postgres when changing it.

## Invariants — don't break these
- **Pricing lives only in the discount function.** `extensions/ribbon-theme/assets/ribbon.js` is UX; if it fails nobody gets a free product.
- **`extensions/ribbon-discount/src/rules.js` is the contract.** `ribbon.js` mirrors it by hand — change both together,
  keep tests for the same cases on both sides. The guard imports rules.js via relative path (esbuild bundles it).
- Progress = non-gift lines (subtotal **before discounts**, or item quantity), in cart currency. Gift line = `_ribbon_gift=<tierId>` property;
  free only if tier unlocked, variant matches, 1 unit, first line per tier.
- Threshold in cart currency = `thresholds[CUR]` if pinned, else `threshold × presentmentCurrencyRate`, rounded to minor units.
- Broken/missing/`enabled:false`/`version≠1` config ⇒ do nothing (never throw in a function).
- Eligibility/schedule reach functions via **input variables** (`$app:ribbon/vars` on the discount and the validation).
- Guard only enforces at `CHECKOUT_*` steps, never on cart edits.
- No storefront → app-server calls. Theme reads `shop.metafields.ribbon.config`; functions read `$app:ribbon/config`.
  All three metafields are written in one atomic `metafieldsSet` (`app/services/config.server.js`).
- Webhook handler is idempotent (upsert by order GID) and makes no Admin API calls.
- `ribbon.js` sync is serialized, max 2 write passes, no retry on 422 (sold-out gift). It auto-syncs after theme fetch/XHR writes to `/cart/(add|change|update|clear)`; its own calls use the unwrapped fetch.
- Analytics credits a discount to Ribbon only if the order has the `_ribbon` cart attribute (set by `ribbon.js`).
- Tier `id`s are stored on cart lines and orders — never rename after launch.

## Conventions
- Plain JS (ESM); no runtime deps beyond the Shopify template. `ribbon.js` is ES5-ish, zero deps.
- Admin UI: **Polaris React** + App Bridge (`NavMenu`, `TitleBar`, `SaveBar`, toasts), same patterns and spacing as the owner's
  `~/Desktop/Shopify/magyx-cart-drawer` app (editor: 240px nav column, Section/Group blocks, fixed live preview on the right).
  Not Polaris web components.
- The editor preview runs the real `extensions/ribbon-theme/assets/ribbon.js` + `ribbon.css` in preview mode — style changes go in those files.
- Everything is per shop (`shop` column / per-shop metafields). Never hardcode a store, currency or time zone.
- Money in tests/engine = integer minor units (cents/öre). Thresholds in each shop's base currency; analytics stored in shop currency.
- Function API target/field names follow late-2025 docs — reconcile with `shopify app generate extension` output (GUIDE §7).
- Scope = Kite parity for the goal-based progress bar (owner asked for every option); not other Kite offer types.
