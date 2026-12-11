# Ribbon — Build Guide

Ribbon replaces **Kite: Discount & Free Gift** on TryScent with a small, in-house app that does exactly what we use:
a tiered **cart progress bar** that unlocks **free gifts** and **free shipping**, plus **analytics**.
No script injection, no widgets builder, no upsells. The theme is edited by us, by hand.

---

## 1. What Kite does today (from the live store, 2 Dec 2026)

| Thing | What we found |
|---|---|
| App | `Kite: Discount & Free Gift` (handle `free-gift-28`) |
| Discount | One automatic app discount **"TryScent Days"**, function type *Combined Custom Discount*, classes `PRODUCT` + `SHIPPING`, combines with everything. All progress-bar rewards run through this one node. |
| Other Kite discounts | Code discounts on Kite's *Consolidated Buy X Get Y* function: `TMP-1PLUS1` (**ACTIVE**), `FUEL04-30ML`, `FUEL04-100ML`, `FUEL09-MYSTERY` (expired). ⚠️ These die when Kite is uninstalled. |
| Gift line properties | `_free_product=true`, `_rule_id=<id>`, `_kite_promo_name="TryScent Days_GBPB_WIDGET"` |
| Order tags | `Kite: Free Product Added`, `Kite: Goal Based Progress Bar Discount` |
| Gift products | Hidden "Mystik Parfym" products (tags `hidden`, `giftbox_ghost_product`): SKU `M50` variant `51115135926342` (174.99 SEK), SKU `M30` variant `51115135860806` (194.99 SEK) |
| Bar (screenshot, Danish market) | 3 steps: 444 kr → 50 ml mystery perfume · 485 kr → free shipping · 485 kr → 50 ml mystery perfume. Gift lines show 0,00 kr with discount titles `FREEGIFT3`/`FREEGIFT4`. |
| Config storage | App-owned metafields, not readable by us → **copy the exact tier values from the Kite admin screen before cutover.** |

### Live "TryScent Days" settings (read from Kite admin, 2 Dec 2026)
| Setting | Value | Ribbon |
|---|---|---|
| Progress type | Cart subtotal | same |
| Consider subtotal | **After discount** | before discount — the 30% sale is separate from the campaign (owner, 2 Dec); Functions can only verify before-discount |
| Goals (SEK) | 600 → gift `FREEGIFT3` · 650 → free shipping (all methods, 100%) `SHIPPING2` · 890 → gift `FREEGIFT4` | `docs/example-config.json` |
| Per-currency / multi-language | yes (per goal) | `thresholds` / `label` per locale |
| Show on | cart page + side cart | same (theme snippet) |
| Combines with | order, product, shipping | same |
| Schedule / eligibility | continuous / none | built (schedule, tags, logged in, countries) |
| Auto-add free gift | on | `autoAdd` (on/off) |
| Gift from highest tier only | off | built (`highestGiftOnly`) |
| Other Kite discounts | FUEL04-30ML, FUEL04-100ML, FUEL09-MYSTERY disabled; TMP-1PLUS1 in test mode | not migrated |

### Kite analytics definitions (tooltips) → Ribbon
Revenue collected = paid total of offer orders · Orders with offers (% of all) · AOV of offer orders vs baseline (orders without offer) ·
DER = discount cost ÷ revenue (Ribbon counts gift list price + waived shipping) · Threshold hit rate = orders that claimed a gift ÷ all orders ·
First-time buyers · Gift hunter rate = customers who only buy with an offer (flag > 30%) · Segments: loyalists / first-timers / gift hunters.
All implemented in `app/services/analytics.server.js`.
"Offer order" = a `_ribbon_gift` line, or a Ribbon-titled automatic discount **on an order with the `_ribbon` cart attribute**
(set by `ribbon.js`). Title alone isn't proof: goal cart labels are copied from Kite (FREEGIFT3). See `app/services/order-stat.js`.

Shop base currency is **SEK**; the screenshot is in **DKK** → Ribbon must handle multiple presentment currencies (it does: base threshold × rate, or a pinned per-currency amount).

---

## 2. Scope

**In v1**
- Up to 5 tiers, each: threshold → reward (`gift` variant **or** `free_shipping`), per-locale label, discount message.
- Gift auto-added / removed / qty-clamped in cart. Gifts are not customer-removable (the theme hides the qty/remove controls on gift lines).
- Discount function = the only thing that makes anything free. Server-side verified.
- Checkout guard: blocks checkout if a gift would be charged at full price.
- Per-currency thresholds.
- Analytics dashboard (orders, gift orders, gift rate, AOV with vs without gift, gifts given, gift retail value, free-shipping orders, daily chart), backfilled incl. Kite history.
- Kill switch (`enabled: false`) → bar disappears, function grants nothing.

**Not in v1 (deliberately)** — script/code injection, theme app extension, A/B tests, gift choice pickers, scheduling, segments/customer tags, product exclusions, multiple campaigns, storefront impression tracking.

---

## 3. Architecture

```
 Admin (Ribbon app, React Router + Polaris, Prisma/Postgres)
   │  Save campaign ──► metafieldsSet (atomic, 3 metafields)
   │                      ├─ Discount  $app:ribbon/config ──► ribbon-discount  (Function)
   │                      ├─ Shop      $app:ribbon/config ──► ribbon-guard     (Function)
   │                      └─ Shop      ribbon/config      ──► theme Liquid + ribbon.js
   │
   └─ Dashboard ◄── OrderStat table ◄── orders/create webhook (+ one-off backfill)

 Storefront (app embed extensions/ribbon-theme + bar <div>s placed by us)
   blocks/ribbon-embed.liquid → inlines config + cart JSON, loads ribbon.js/css on every page
   assets/ribbon.js           → paints every <div data-ribbon-bar>, reconciles gift lines via Ajax Cart API,
                                auto-syncs after the theme's cart writes, re-renders cart sections after its own
```

**Why this is stable**
1. **No storefront → app server calls.** The bar reads config from a metafield rendered by Liquid. If our server is down, the store keeps working.
2. **Pricing lives only in the Function.** It runs inside Shopify, and it re-checks every gift line on every cart/checkout evaluation. `ribbon.js` is just UX. If it fails, nobody gets a free product they didn't earn.
3. **One engine, one contract.** `extensions/ribbon-discount/src/rules.js` is used by both functions; `ribbon.js` mirrors it; both have tests for the same cases.
4. **Our app is inert until the theme opts in.** The function only discounts lines carrying `_ribbon_gift`, so it can be live in production while we test on an unpublished theme.
5. **Idempotent everything.** Webhook = upsert by order id. `ribbon.js` sync is serialized, max 2 write passes, no retry loops on sold-out gifts. Config publishing is one atomic mutation.

### Rules (the contract)
- **Qualifying subtotal** = sum of `original_line_price` of every line **except Ribbon gift lines**, **before discounts**, in the cart's currency.
  > Decided (2 Dec 2026): before discounts. Kite is set to "after discount", but the store's 30% sale is independent of the campaign, and Functions can only verify before-discount exactly.
- **Threshold in cart currency** = `tier.thresholds[CUR]` if set, else `tier.threshold × presentmentCurrencyRate`, rounded to minor units.
- A tier is **unlocked** when qualifying subtotal ≥ threshold. Tiers are cumulative.
- A gift line (`_ribbon_gift = <tierId>`) gets **100% off on exactly 1 unit** only if the tier is unlocked, is a gift tier, the line's variant equals the tier's variant, and it's the first line for that tier.
- **Free shipping**: 100% off all delivery groups when any unlocked tier is `free_shipping`.

---

## 4. Offers and the runtime config

Merchants edit **offers** in the admin (Prisma `Offer`, settings JSON). One offer per shop is **Active**;
activating publishes it (`app/services/offer-settings.js` → `buildRuntime`) as:

| Published | Where | Read by |
|---|---|---|
| `config` JSON | discount `$app:ribbon/config`, shop `$app:ribbon/config`, shop `ribbon/config` | discount fn, guard fn, theme |
| `vars` JSON `{ tags, start, end }` | discount + validation `$app:ribbon/vars` | function **input variables** (customer tags, schedule window in shop-local time) |
| discount settings | the one automatic discount (title, combinesWith, startsAt/endsAt, classes) | Shopify |

Runtime config fields (all optional except `version`, `tiers`):

| Field | Notes |
|---|---|
| `version` | must be `1` (anything else → nothing happens) |
| `enabled` | false when no offer is active (kill switch) |
| `progress` | `subtotal` (default) or `quantity` |
| `basis` | `before` (default) / `after` — storefront only (line + cart-level discounts from other offers, minus Ribbon's own order discount); functions always verify before-discount |
| `autoAdd`, `highestGiftOnly`, `widgetOnly` | gift behaviour (Kite "Advanced settings") |
| `eligibility` | `{ loggedIn, tags: [], countries: { mode: include\|exclude, codes: [] } }` |
| `startsAt` / `endsAt` | UTC ISO; storefront hides the bar outside the window |
| `showHeading`, `remaining`, `complete`, `addLabel` | texts per locale; placeholders below |
| `display` | `{ cartPage, sideCart, productPage }` ↔ snippet `location: page\|drawer\|product` |
| `design` | `{ barFill, barEmpty, text, icon, background, border, textSize, spacingY, paddingX, radius }` → CSS variables |
| `tiers[]` | `{ id, threshold, thresholds: {CUR: n}, reward, message, label: {loc} }` |
| `reward` | `{ type: "gift", variantId }` · `{ type: "free_shipping"\|"order_discount", valueType: "percentage"\|"fixed", value }` |

**Text placeholders** (goal labels, heading, remaining/complete texts):

| Placeholder | Renders (fi / en / sv) |
|---|---|
| `{amount}` | amount + symbol, placed per locale: `65,40 €` / `€65.40` / `500 kr` (item count in quantity mode) |
| `{{MIN_AMOUNT}} {{CURRENCY}}` | Kite form, either order: same as `{amount}` |
| `{{MIN_AMOUNT}}` alone | number only, locale separators: `65,40` |
| `{{CURRENCY}}` alone | symbol only: `€`, `$`, `kr` |

Only one shipping and one order discount apply (the highest unlocked goal of each); every unlocked gift applies
(or only the highest with `highestGiftOnly`). Gifts never count toward progress and are excluded from order discounts.

## 5. Repository layout

```
ribbon/
├─ docs/                       GUIDE (this), ROADMAP, example-config.json
├─ extensions/
│  ├─ ribbon-discount/         Discount Function (product + delivery) + rules.js + tests  ✅ written, 15 tests incl. guard
│  ├─ ribbon-guard/            Cart & Checkout Validation Function                       ✅ written
│  └─ ribbon-theme/            app embed: blocks/ribbon-embed.liquid, assets/ribbon.js+css (tests: app/tests/ribbon.smoke.test.cjs)
├─ app-src/                    files to drop into the scaffolded app (see ROADMAP M1)
│  ├─ services/config.server.js     validate + publish config, create discount & guard   ✅
│  ├─ services/order-stat.js        order → analytics row (Ribbon + Kite history)         ✅ 3 tests
│  ├─ services/analytics.server.js  dashboard aggregates + daily series                  ✅
│  └─ routes/webhooks.orders.create.jsx                                                  ✅
└─ prisma/ribbon.prisma        OrderStat + RibbonSetting models                          ✅
```

---

## 6. App setup (custom app, single store — no App Store review, no billing)

```bash
shopify app init --name ribbon --template reactRouter   # inside this folder, then move our files in
```

`shopify.app.toml` essentials:

```toml
[access_scopes]
scopes = "write_discounts,read_orders,read_products,write_validations"
# + read_all_orders if the backfill must go further back than 60 days

[webhooks]
api_version = "2025-10"
  [[webhooks.subscriptions]]
  topics = ["orders/create"]
  uri = "/webhooks/orders/create"
  [[webhooks.subscriptions]]
  topics = ["app/uninstalled"]
  uri = "/webhooks/app/uninstalled"
```

Distribution: **Partner Dashboard → Custom distribution → globisoft store**. Host on Fly.io/Render/Railway with managed Postgres (one small instance is plenty: traffic = admin users + one webhook per order).

---

## 7. Things to verify against the CLI when scaffolding

These follow the current Function APIs as of late 2025, but **diff them against what `shopify app generate extension` produces** and adopt the generated names if they differ:
- discount function targets `cart.lines.discounts.generate.run` / `cart.delivery-options.discounts.generate.run` and the `productDiscountsAdd` / `deliveryDiscountsAdd` operation shapes;
- validation target `cart.validations.generate.run`, `validationAdd`, `buyerJourney.step` values, and that `shop.metafield` is available in its input;
- `currencyCode` on `cart.cost.subtotalAmount` in function input;
- `discountAutomaticAppCreate` accepting `functionHandle` + `discountClasses`; `validationCreate` input fields and scope name.

Then run `shopify app function run` with the JSON fixtures from the tests to confirm.

---

## 8. Cutover plan (Kite → Ribbon)

1. **Before:** screenshot every Kite setting (tiers, thresholds per market, labels per language, gift variants). Check Shopify **Flow** / ops for anything keyed on `Kite:` order tags or `_free_product` properties. Recreate `TMP-1PLUS1` as a native Shopify BXGY code if it's still needed.
2. Install Ribbon, publish config. Our discount is live but inert.
3. Duplicate the live theme → add Ribbon snippet/script → **remove Kite's app embed/blocks in that copy** → test (checklist in ROADMAP M3).
4. **Cutover (low-traffic hour):** publish the theme, then immediately set Kite's "TryScent Days" discount to inactive. Keep Kite installed for 1 week as rollback.
5. **Rollback:** republish the old theme + reactivate "TryScent Days" (+ set Ribbon `enabled:false`). Takes < 2 minutes.
6. After a clean week: uninstall Kite.
