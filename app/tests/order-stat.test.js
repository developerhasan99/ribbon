import { test } from "node:test";
import assert from "node:assert/strict";
import { orderStatFromWebhook, ribbonTitlesFrom, rowsFromJsonl } from "../services/order-stat.js";

const base = {
  admin_graphql_api_id: "gid://shopify/Order/1", name: "#1", created_at: "2026-12-01T10:00:00Z",
  total_price_set: { shop_money: { amount: "549.00" } }, subtotal_price_set: { shop_money: { amount: "520.00" } },
  presentment_currency: "DKK", discount_applications: [],
};
const li = (price, qty, props = [], allocations = []) => ({ quantity: qty, price_set: { shop_money: { amount: price } }, properties: props, discount_allocations: allocations });
const alloc = (amount, index) => ({ amount_set: { shop_money: { amount } }, discount_application_index: index });
const ship = (price, allocations = []) => [{ price_set: { shop_money: { amount: price } }, discount_allocations: allocations }];
const MARK = [{ name: "_ribbon", value: "1" }]; // cart attribute set by ribbon.js
const TITLES = ribbonTitlesFrom([{ name: "TryScent Days", settings: { goals: [{ message: "SHIPPING2" }, { message: "FREEGIFT3" }, { message: "10% OFF" }] } }]);

test("ribbon gifts and Ribbon's own shipping discount are counted", () => {
  const r = orderStatFromWebhook("s", { ...base, note_attributes: MARK, line_items: [
    li("269.99", 2), li("174.99", 1, [{ name: "_ribbon_gift", value: "t1" }]), li("174.99", 1, [{ name: "_ribbon_gift", value: "t3" }]),
  ], shipping_lines: ship("49.00", [alloc("49.00", 0)]),
  discount_applications: [{ type: "automatic", title: "SHIPPING2", target_type: "shipping_line", value_type: "percentage", value: "100.0" }] }, TITLES);
  assert.equal(r.ribbon, true);
  assert.equal(r.giftSource, "ribbon");
  assert.equal(r.giftUnits, 2);
  assert.equal(r.giftRetailShop, 349.98);
  assert.equal(r.tiers, "t1,t3,free_shipping");
  assert.equal(r.freeShipping, true);
  assert.equal(r.shippingWaivedShop, 49);
  assert.equal(r.totalShop, 549);
});

test("free shipping from another discount or app is NOT credited to Ribbon", () => {
  const r = orderStatFromWebhook("s", { ...base, line_items: [li("520.00", 1)], shipping_lines: ship("49.00", [alloc("49.00", 0)]),
    discount_applications: [{ type: "automatic", title: "Magyx free shipping", target_type: "shipping_line", value_type: "percentage", value: "100.0" }] }, TITLES);
  assert.deepEqual([r.ribbon, r.freeShipping, r.shippingWaivedShop], [false, false, 0]);
  const code = orderStatFromWebhook("s", { ...base, line_items: [li("520.00", 1)], shipping_lines: ship("49.00", [alloc("49.00", 0)]),
    discount_applications: [{ type: "discount_code", title: "SHIPPING2", target_type: "shipping_line" }] }, TITLES);
  assert.equal(code.ribbon, false, "a discount code that happens to share a label is not Ribbon");
});

test("Kite gifts are recorded but never counted as Ribbon results", () => {
  const r = orderStatFromWebhook("s", { ...base, line_items: [
    li("269.99", 1), li("174.99", 1, [{ name: "_free_product", value: "true" }, { name: "_rule_id", value: "gCy12HKi" }]),
  ] }, TITLES);
  assert.deepEqual([r.giftSource, r.ribbon, r.giftUnits, r.giftRetailShop, r.tiers], ["kite", false, 0, 0, ""]);
});

test("Ribbon order discount amount comes from its allocations", () => {
  const r = orderStatFromWebhook("s", { ...base, note_attributes: MARK,
    line_items: [li("300.00", 1, [], [alloc("30.00", 1), alloc("50.00", 0)]), li("200.00", 1, [], [alloc("20.00", 1)])],
    discount_applications: [
      { type: "discount_code", title: "WELCOME50", target_type: "line_item" },
      { type: "automatic", title: "10% OFF", target_type: "line_item", value_type: "percentage", value: "10.0" },
    ] }, TITLES);
  assert.deepEqual([r.ribbon, r.orderDiscountShop, r.tiers], [true, 50, "order_discount"]);
});

test("same-titled discount without the Ribbon cart marker is NOT credited (Kite's FREEGIFT3)", () => {
  const r = orderStatFromWebhook("s", { ...base,
    line_items: [li("520.00", 1), li("174.99", 1, [{ name: "_free_product", value: "true" }], [alloc("174.99", 0)])],
    shipping_lines: ship("49.00", [alloc("49.00", 1)]),
    discount_applications: [
      { type: "automatic", title: "FREEGIFT3", target_type: "line_item" },
      { type: "automatic", title: "SHIPPING2", target_type: "shipping_line" },
    ] }, TITLES);
  assert.deepEqual([r.ribbon, r.orderDiscountShop, r.shippingWaivedShop, r.tiers], [false, 0, 0, ""]);
});

test("a Ribbon gift's own discount is not also counted as an order discount", () => {
  const r = orderStatFromWebhook("s", { ...base, note_attributes: MARK,
    line_items: [li("520.00", 1), li("174.99", 1, [{ name: "_ribbon_gift", value: "t1" }], [alloc("174.99", 0)])],
    discount_applications: [{ type: "automatic", title: "FREEGIFT3", target_type: "line_item" }] }, TITLES);
  assert.deepEqual([r.ribbon, r.giftRetailShop, r.orderDiscountShop, r.tiers], [true, 174.99, 0, "t1"]);
});

test("order without any offer", () => {
  const r = orderStatFromWebhook("s", { ...base, customer: { id: 42 }, total_discounts_set: { shop_money: { amount: "10.00" } }, line_items: [li("269.99", 1)] }, TITLES);
  assert.deepEqual([r.giftSource, r.ribbon, r.giftUnits, r.freeShipping, r.customerId, r.discountsShop], [null, false, 0, false, "42", 10]);
});

test("bulk JSONL backfill applies the same attribution", () => {
  const money = (a) => ({ shopMoney: { amount: a } });
  const al = (a, i) => ({ allocatedAmountSet: money(a), discountApplication: { index: i } });
  const jsonl = [
    { id: "gid://shopify/Order/1", name: "#1", createdAt: "2026-11-01T10:00:00Z", presentmentCurrencyCode: "SEK", customAttributes: [{ key: "_ribbon", value: "1" }],
      customer: { id: "gid://shopify/Customer/7" }, totalPriceSet: money("520.00"), subtotalPriceSet: money("520.00"),
      totalDiscountsSet: money("223.99"), shippingLine: { originalPriceSet: money("49.00"), discountAllocations: [al("49.00", 0)] } },
    { __parentId: "gid://shopify/Order/1", quantity: 1, originalUnitPriceSet: money("520.00"), customAttributes: [], discountAllocations: [] },
    { __parentId: "gid://shopify/Order/1", quantity: 1, originalUnitPriceSet: money("174.99"),
      customAttributes: [{ key: "_ribbon_gift", value: "t1" }], discountAllocations: [al("174.99", 1)] },
    { __parentId: "gid://shopify/Order/1", __typename: "AutomaticDiscountApplication", index: 0, title: "SHIPPING2", targetType: "SHIPPING_LINE" },
    { __parentId: "gid://shopify/Order/1", __typename: "AutomaticDiscountApplication", index: 1, title: "FREEGIFT3", targetType: "LINE_ITEM" },
    { id: "gid://shopify/Order/2", name: "#2", createdAt: "2026-11-02T10:00:00Z", presentmentCurrencyCode: "DKK",
      customer: null, totalPriceSet: money("100.00"), subtotalPriceSet: money("100.00"), totalDiscountsSet: money("0") },
  ].map((o) => JSON.stringify(o)).join("\n");
  const [a, b] = rowsFromJsonl("s", jsonl, TITLES);
  assert.deepEqual([a.ribbon, a.giftSource, a.giftUnits, a.giftRetailShop, a.freeShipping, a.shippingWaivedShop, a.customerId],
    [true, "ribbon", 1, 174.99, true, 49, "7"]);
  assert.deepEqual([b.ribbon, b.giftUnits, b.customerId, b.presentment], [false, 0, null, "DKK"]);
});
