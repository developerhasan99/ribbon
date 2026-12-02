import { test } from "node:test";
import assert from "node:assert/strict";
import { cartValidationsGenerateRun } from "../../ribbon-guard/src/cart_validations_generate_run.js";

const GIFT = "gid://shopify/ProductVariant/9";
const config = { version: 1, enabled: true, tiers: [{ id: "t1", threshold: 444, reward: { type: "gift", variantId: GIFT } }] };
const mk = (sub, step) => ({
  presentmentCurrencyRate: "1", buyerJourney: { step }, shop: { metafield: { jsonValue: config } },
  cart: { cost: { subtotalAmount: { amount: "0", currencyCode: "SEK" } }, lines: [
    { id: "a", quantity: 1, cost: { subtotalAmount: { amount: String(sub) } }, giftAttr: null, merchandise: { id: "gid://shopify/ProductVariant/1" } },
    { id: "g", quantity: 1, cost: { subtotalAmount: { amount: "174.99" } }, giftAttr: { value: "t1" }, merchandise: { id: GIFT } },
  ] },
});

test("guard blocks ineligible gift at checkout", () => {
  assert.equal(cartValidationsGenerateRun(mk(300, "CHECKOUT_COMPLETION")).operations.length, 1);
});
test("guard allows eligible gift", () => {
  assert.deepEqual(cartValidationsGenerateRun(mk(500, "CHECKOUT_COMPLETION")).operations, []);
});
test("guard never blocks cart edits", () => {
  assert.deepEqual(cartValidationsGenerateRun(mk(300, "CART_INTERACTION")).operations, []);
});
