import { test } from "node:test";
import assert from "node:assert/strict";
import { orderStatFromWebhook, rowsFromJsonl } from "../services/order-stat.js";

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

test("customer, discounts and waived shipping are captured", () => {
  const r = orderStatFromWebhook("s", { ...base, customer: { id: 42 }, total_discounts_set: { shop_money: { amount: "174.99" } },
    shipping_lines: [{ price_set: { shop_money: { amount: "49.00" } } }], line_items: [li("520.00", 1)],
    discount_applications: [{ target_type: "shipping_line", value_type: "percentage", value: "100.0" }] });
  assert.equal(r.customerId, "42");
  assert.equal(r.discountsShop, 174.99);
  assert.equal(r.shippingWaivedShop, 49);
});

test("bulk JSONL backfill matches the webhook parser", () => {
  const money = (a) => ({ shopMoney: { amount: a } });
  const jsonl = [
    { id: "gid://shopify/Order/1", name: "#1", createdAt: "2026-11-01T10:00:00Z", presentmentCurrencyCode: "SEK",
      customer: { id: "gid://shopify/Customer/7" }, totalPriceSet: money("520.00"), subtotalPriceSet: money("520.00"),
      totalDiscountsSet: money("174.99"), shippingLine: { originalPriceSet: money("49.00") } },
    { __parentId: "gid://shopify/Order/1", quantity: 1, originalUnitPriceSet: money("520.00"), customAttributes: [] },
    { __parentId: "gid://shopify/Order/1", quantity: 1, originalUnitPriceSet: money("174.99"),
      customAttributes: [{ key: "_free_product", value: "true" }, { key: "_rule_id", value: "r9" }] },
    { __parentId: "gid://shopify/Order/1", targetType: "SHIPPING_LINE", value: { percentage: 100 } },
    { id: "gid://shopify/Order/2", name: "#2", createdAt: "2026-11-02T10:00:00Z", presentmentCurrencyCode: "DKK",
      customer: null, totalPriceSet: money("100.00"), subtotalPriceSet: money("100.00"), totalDiscountsSet: money("0") },
  ].map((o) => JSON.stringify(o)).join("\n");
  const [a, b] = rowsFromJsonl("s", jsonl);
  assert.deepEqual([a.giftSource, a.giftUnits, a.giftRetailShop, a.tiers, a.freeShipping, a.shippingWaivedShop, a.customerId],
    ["kite", 1, 174.99, "r9", true, 49, "7"]);
  assert.deepEqual([b.giftUnits, b.customerId, b.presentment], [0, null, "DKK"]);
});
