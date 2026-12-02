import { test } from "node:test";
import assert from "node:assert/strict";
import { cartLinesDiscountsGenerateRun } from "../src/cart_lines_discounts_generate_run.js";
import { cartDeliveryOptionsDiscountsGenerateRun } from "../src/cart_delivery_options_discounts_generate_run.js";
import { evaluate, unentitledGiftUnits, thresholdCents } from "../src/rules.js";

const GIFT = "gid://shopify/ProductVariant/51115135926342";
const CONFIG = {
  version: 1,
  enabled: true,
  tiers: [
    { id: "t1", threshold: 444, reward: { type: "gift", variantId: GIFT }, message: "FREEGIFT1" },
    { id: "t2", threshold: 485, reward: { type: "free_shipping" }, message: "FRIFRAKT" },
    { id: "t3", threshold: 485, reward: { type: "gift", variantId: GIFT }, message: "FREEGIFT2" },
  ],
};

const line = (id, amount, qty = 1, gift = null, variant = "gid://shopify/ProductVariant/1") => ({
  id, quantity: qty,
  cost: { subtotalAmount: { amount: String(amount) } },
  giftAttr: gift ? { value: gift } : null,
  merchandise: { __typename: "ProductVariant", id: gift ? GIFT : variant },
});

const input = (lines, { config = CONFIG, classes = ["PRODUCT", "SHIPPING"], currency = "SEK", rate = "1.0" } = {}) => ({
  presentmentCurrencyRate: rate,
  discount: { discountClasses: classes, metafield: config ? { jsonValue: config } : null },
  cart: {
    cost: { subtotalAmount: { amount: "0", currencyCode: currency } },
    lines,
    deliveryGroups: [{ id: "gid://shopify/CartDeliveryGroup/1" }],
  },
});

const freeLines = (out) =>
  (out.operations[0]?.productDiscountsAdd.candidates ?? []).map((c) => c.targets[0].cartLine);

test("below every tier: nothing is free", () => {
  const out = cartLinesDiscountsGenerateRun(input([line("a", 300), line("g1", 174.99, 1, "t1")]));
  assert.deepEqual(out.operations, []);
});

test("gift lines never count toward the threshold", () => {
  // 300 real + 174.99 gift = 474.99, but only 300 qualifies
  const { unlocked } = evaluate(input([line("a", 300), line("g1", 174.99, 1, "t1")]));
  assert.equal(unlocked.length, 0);
});

test("tier 1 unlocked: exactly one unit of the gift is free", () => {
  const out = cartLinesDiscountsGenerateRun(input([line("a", 450), line("g1", 349.98, 2, "t1")]));
  assert.deepEqual(freeLines(out), [{ id: "g1", quantity: 1 }]);
});

test("all tiers unlocked: two gifts free + free shipping", () => {
  const i = input([line("a", 500), line("g1", 174.99, 1, "t1"), line("g3", 174.99, 1, "t3")]);
  assert.deepEqual(freeLines(cartLinesDiscountsGenerateRun(i)), [
    { id: "g1", quantity: 1 }, { id: "g3", quantity: 1 },
  ]);
  const ship = cartDeliveryOptionsDiscountsGenerateRun(i);
  assert.equal(ship.operations[0].deliveryDiscountsAdd.candidates[0].value.percentage.value, 100);
});

test("free shipping not granted below its tier", () => {
  const out = cartDeliveryOptionsDiscountsGenerateRun(input([line("a", 450)]));
  assert.deepEqual(out.operations, []);
});

test("duplicate lines for the same tier: only the first is free", () => {
  const out = cartLinesDiscountsGenerateRun(input([line("a", 450), line("g1", 174.99, 1, "t1"), line("g2", 174.99, 1, "t1")]));
  assert.deepEqual(freeLines(out), [{ id: "g1", quantity: 1 }]);
});

test("forged attribute on a different product is ignored", () => {
  const forged = line("x", 999, 1, "t1");
  forged.merchandise.id = "gid://shopify/ProductVariant/EXPENSIVE";
  const out = cartLinesDiscountsGenerateRun(input([line("a", 450), forged]));
  assert.deepEqual(out.operations, []);
});

test("unknown tier id / free_shipping tier id on a line is ignored", () => {
  const out = cartLinesDiscountsGenerateRun(input([line("a", 500), line("g", 174.99, 1, "t2"), line("h", 174.99, 1, "nope")]));
  assert.deepEqual(out.operations, []);
});

test("missing, broken or disabled config does nothing", () => {
  const lines = [line("a", 999), line("g1", 174.99, 1, "t1")];
  assert.deepEqual(cartLinesDiscountsGenerateRun(input(lines, { config: null })).operations, []);
  assert.deepEqual(cartLinesDiscountsGenerateRun(input(lines, { config: "{not json" })).operations, []);
  assert.deepEqual(cartLinesDiscountsGenerateRun(input(lines, { config: { ...CONFIG, enabled: false } })).operations, []);
  assert.deepEqual(cartLinesDiscountsGenerateRun(input(lines, { config: { ...CONFIG, version: 2 } })).operations, []);
});

test("respects discount classes", () => {
  const lines = [line("a", 999), line("g1", 174.99, 1, "t1")];
  assert.deepEqual(cartLinesDiscountsGenerateRun(input(lines, { classes: ["SHIPPING"] })).operations, []);
  assert.deepEqual(cartDeliveryOptionsDiscountsGenerateRun(input(lines, { classes: ["PRODUCT"] })).operations, []);
});

test("currency: converts base threshold by rate, pinned value wins", () => {
  assert.equal(thresholdCents({ threshold: 444 }, "DKK", "0.65"), 28860);
  assert.equal(thresholdCents({ threshold: 444, thresholds: { DKK: 300 } }, "DKK", "0.65"), 30000);
  assert.equal(thresholdCents({ threshold: 444, thresholds: { DKK: 300 } }, "EUR", "0.09"), 3996);
  // 290 DKK at rate 0.65 => threshold 288.60, unlocked
  const { unlocked } = evaluate(input([line("a", 290)], { currency: "DKK", rate: "0.65" }));
  assert.deepEqual(unlocked.map((t) => t.id), ["t1"]);
});

test("guard: counts gift units that would be charged", () => {
  const i = input([line("a", 450), line("g1", 349.98, 2, "t1"), line("g3", 174.99, 1, "t3")]);
  const { lines, entitled } = evaluate(i);
  assert.equal(unentitledGiftUnits(lines, entitled), 2); // 1 extra unit of t1 + locked t3
});
