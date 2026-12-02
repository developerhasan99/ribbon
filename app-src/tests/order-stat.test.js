import { test } from "node:test";
import assert from "node:assert/strict";
import { orderStatFromWebhook } from "../services/order-stat.js";

const base = {
  admin_graphql_api_id: "gid://shopify/Order/1", name: "#1", created_at: "2026-12-01T10:00:00Z",
  total_price_set: { shop_money: { amount: "549.00" } }, subtotal_price_set: { shop_money: { amount: "520.00" } },
  presentment_currency: "DKK", discount_applications: [],
};
const li = (price, qty, props = []) => ({ quantity: qty, price_set: { shop_money: { amount: price } }, properties: props });

test("ribbon gifts are counted", () => {
  const r = orderStatFromWebhook("s", { ...base, line_items: [
    li("269.99", 2), li("174.99", 1, [{ name: "_ribbon_gift", value: "t1" }]), li("174.99", 1, [{ name: "_ribbon_gift", value: "t3" }]),
  ], discount_applications: [{ target_type: "shipping_line", value_type: "percentage", value: "100.0" }] });
  assert.equal(r.giftSource, "ribbon");
  assert.equal(r.giftUnits, 2);
  assert.equal(r.giftRetailShop, 349.98);
  assert.equal(r.tiers, "t1,t3");
  assert.equal(r.freeShipping, true);
  assert.equal(r.totalShop, 549);
});

test("kite historic gifts are recognised", () => {
  const r = orderStatFromWebhook("s", { ...base, line_items: [
    li("269.99", 1), li("174.99", 1, [{ name: "_free_product", value: "true" }, { name: "_rule_id", value: "gCy12HKi" }]),
  ] });
  assert.equal(r.giftSource, "kite");
  assert.equal(r.tiers, "gCy12HKi");
});

test("order without gifts", () => {
  const r = orderStatFromWebhook("s", { ...base, line_items: [li("269.99", 1)] });
  assert.equal(r.giftSource, null);
  assert.equal(r.giftUnits, 0);
  assert.equal(r.freeShipping, false);
});
