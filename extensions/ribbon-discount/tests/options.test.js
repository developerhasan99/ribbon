// Kite-parity options: quantity progress, order/shipping values, highest gift only,
// eligibility (tags, logged in, country, schedule window), widget-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cartLinesDiscountsGenerateRun as lines } from "../src/cart_lines_discounts_generate_run.js";
import { cartDeliveryOptionsDiscountsGenerateRun as ship } from "../src/cart_delivery_options_discounts_generate_run.js";
import { cartValidationsGenerateRun as guard } from "../../ribbon-guard/src/cart_validations_generate_run.js";

const GIFT = "gid://shopify/ProductVariant/9";
const gift = (id) => ({ type: "gift", variantId: GIFT });
const line = (id, amount, qty = 1, tier = null) => ({
  id, quantity: qty, cost: { subtotalAmount: { amount: String(amount) } },
  giftAttr: tier ? { value: tier } : null,
  merchandise: { __typename: "ProductVariant", id: tier ? GIFT : "gid://shopify/ProductVariant/1" },
});
const input = (config, cartLines, { ctx = {}, currency = "SEK", rate = "1.0" } = {}) => ({
  presentmentCurrencyRate: rate,
  discount: { discountClasses: ["PRODUCT", "ORDER", "SHIPPING"], metafield: { jsonValue: config } },
  localization: { country: { isoCode: ctx.country ?? "SE" } },
  shop: { localTime: { dateTimeBetween: ctx.inWindow ?? true } },
  cart: {
    cost: { subtotalAmount: { amount: "0", currencyCode: currency } },
    buyerIdentity: { isAuthenticated: Boolean(ctx.loggedIn), customer: ctx.loggedIn ? { hasAnyTag: Boolean(ctx.hasTag) } : null },
    lines: cartLines,
    deliveryGroups: [{ id: "gid://shopify/CartDeliveryGroup/1" }],
  },
});
const ops = (out, key) => out.operations.filter((o) => o[key]).map((o) => o[key]);
const base = (tiers, extra = {}) => ({ version: 1, enabled: true, tiers, ...extra });

test("quantity progress counts items, never gift units", () => {
  const c = base([{ id: "q", threshold: 3, reward: gift() }], { progress: "quantity" });
  assert.equal(ops(lines(input(c, [line("a", 10, 2), line("g", 175, 1, "q")])), "productDiscountsAdd").length, 0);
  assert.equal(ops(lines(input(c, [line("a", 10, 3), line("g", 175, 1, "q")])), "productDiscountsAdd").length, 1);
});

test("order discount: highest unlocked tier, percentage and fixed (converted), gifts excluded", () => {
  const c = base([
    { id: "o1", threshold: 500, reward: { type: "order_discount", valueType: "percentage", value: 10 }, message: "10%" },
    { id: "o2", threshold: 800, reward: { type: "order_discount", valueType: "fixed", value: 100 }, message: "100 kr" },
    { id: "g", threshold: 400, reward: gift() },
  ]);
  const [o] = ops(lines(input(c, [line("a", 600), line("g1", 175, 1, "g")])), "orderDiscountsAdd");
  assert.deepEqual(o.candidates[0].value, { percentage: { value: 10 } });
  assert.deepEqual(o.candidates[0].targets[0].orderSubtotal.excludedCartLineIds, ["g1"]);
  const [o2] = ops(lines(input(c, [line("a", 1300)], { currency: "DKK", rate: "0.65" })), "orderDiscountsAdd");
  assert.deepEqual(o2.candidates[0].value, { fixedAmount: { amount: "65.00" } });
  assert.equal(o2.candidates[0].message, "100 kr");
});

test("shipping discount supports a fixed amount and partial percentage", () => {
  const fixed = base([{ id: "s", threshold: 100, reward: { type: "free_shipping", valueType: "fixed", value: 29 } }]);
  assert.deepEqual(ops(ship(input(fixed, [line("a", 200)])), "deliveryDiscountsAdd")[0].candidates[0].value, { fixedAmount: { amount: "29.00" } });
  const half = base([{ id: "s", threshold: 100, reward: { type: "free_shipping", valueType: "percentage", value: 50 } }]);
  assert.deepEqual(ops(ship(input(half, [line("a", 200)])), "deliveryDiscountsAdd")[0].candidates[0].value, { percentage: { value: 50 } });
});

test("highest gift only: lower gift tier is not free", () => {
  const c = base([{ id: "t1", threshold: 600, reward: gift() }, { id: "t3", threshold: 890, reward: gift() }], { highestGiftOnly: true });
  const free = ops(lines(input(c, [line("a", 900), line("g1", 175, 1, "t1"), line("g3", 175, 1, "t3")])), "productDiscountsAdd");
  assert.deepEqual(free[0].candidates.map((x) => x.targets[0].cartLine.id), ["g3"]);
});

test("eligibility: tags, logged in, countries, schedule window", () => {
  const t = [{ id: "t1", threshold: 100, reward: gift() }];
  const cart = [line("a", 500), line("g1", 175, 1, "t1")];
  const free = (c, ctx) => ops(lines(input(c, cart, { ctx })), "productDiscountsAdd").length;
  assert.equal(free(base(t, { eligibility: { tags: ["VIP"] } }), { loggedIn: true, hasTag: false }), 0);
  assert.equal(free(base(t, { eligibility: { tags: ["VIP"] } }), { loggedIn: true, hasTag: true }), 1);
  assert.equal(free(base(t, { eligibility: { loggedIn: true } }), { loggedIn: false }), 0);
  assert.equal(free(base(t, { eligibility: { countries: { mode: "include", codes: ["DK"] } } }), { country: "SE" }), 0);
  assert.equal(free(base(t, { eligibility: { countries: { mode: "exclude", codes: ["DK"] } } }), { country: "SE" }), 1);
  assert.equal(free(base(t), { inWindow: false }), 0);
});

test("widget only: no discounts and the guard never blocks", () => {
  const c = base([{ id: "t1", threshold: 100, reward: gift() }, { id: "s", threshold: 100, reward: { type: "free_shipping" } }], { widgetOnly: true });
  const i = input(c, [line("a", 500), line("g1", 175, 1, "t1")]);
  assert.deepEqual(lines(i).operations, []);
  assert.deepEqual(ship(i).operations, []);
  assert.deepEqual(guard({ ...i, buyerJourney: { step: "CHECKOUT_COMPLETION" }, shop: { ...i.shop, metafield: { jsonValue: c } } }).operations, []);
});

test("guard blocks a gift for an ineligible customer at checkout", () => {
  const c = base([{ id: "t1", threshold: 100, reward: gift() }], { eligibility: { loggedIn: true } });
  const i = input(c, [line("a", 500), line("g1", 175, 1, "t1")]);
  const out = guard({ ...i, buyerJourney: { step: "CHECKOUT_COMPLETION" }, shop: { ...i.shop, metafield: { jsonValue: c } } });
  assert.equal(out.operations.length, 1);
});
