// Pure: order -> OrderStat row. No I/O, unit-tested.
// Recognises Ribbon gifts AND Kite's historic gift lines so analytics are
// continuous across the migration.
//   orderStatFromWebhook: REST payload (orders/create webhook)
//   orderStatFromBulk:    GraphQL bulk-operation order + its child rows (backfill)

const prop = (line, name) => (line.properties || []).find((p) => p.name === name)?.value;
const money = (set, fallback) => Number(set?.shop_money?.amount ?? fallback ?? 0);
const r2 = (n) => Math.round(n * 100) / 100;

export function orderStatFromWebhook(shop, o) {
  let giftUnits = 0, giftRetail = 0, source = null;
  const tiers = new Set();

  for (const li of o.line_items || []) {
    const ribbon = prop(li, "_ribbon_gift");
    const kite = prop(li, "_free_product") === "true";
    if (!ribbon && !kite) continue;
    source = ribbon ? "ribbon" : source || "kite";
    giftUnits += li.quantity;
    giftRetail += money(li.price_set, li.price) * li.quantity;
    tiers.add(ribbon || prop(li, "_rule_id") || "kite");
  }

  const freeShipping = (o.discount_applications || []).some(
    (d) => d.target_type === "shipping_line" && d.value_type === "percentage" && Number(d.value) === 100,
  );
  const shippingWaived = freeShipping
    ? (o.shipping_lines || []).reduce((s, l) => s + money(l.price_set, l.price), 0)
    : 0;
  const customerId = o.customer?.id != null ? String(o.customer.id).split("/").pop() : null;

  return {
    id: o.admin_graphql_api_id,
    shop,
    name: o.name,
    createdAt: new Date(o.created_at),
    customerId,
    totalShop: money(o.total_price_set, o.total_price),
    subtotalShop: money(o.subtotal_price_set, o.subtotal_price),
    discountsShop: money(o.total_discounts_set, o.total_discounts),
    presentment: o.presentment_currency || o.currency,
    giftSource: source,
    giftUnits,
    giftRetailShop: r2(giftRetail),
    tiers: [...tiers].join(","),
    freeShipping,
    shippingWaivedShop: r2(shippingWaived),
  };
}

/** GraphQL shape (see BULK_ORDERS_QUERY) -> REST shape, then reuse the webhook parser. */
export function orderStatFromBulk(shop, o, lineItems = [], discountApps = []) {
  const set = (s) => ({ shop_money: { amount: s?.shopMoney?.amount ?? "0" } });
  return orderStatFromWebhook(shop, {
    admin_graphql_api_id: o.id,
    name: o.name,
    created_at: o.createdAt,
    customer: o.customer ? { id: o.customer.id } : null,
    total_price_set: set(o.totalPriceSet),
    subtotal_price_set: set(o.subtotalPriceSet),
    total_discounts_set: set(o.totalDiscountsSet),
    presentment_currency: o.presentmentCurrencyCode,
    shipping_lines: o.shippingLine ? [{ price_set: set(o.shippingLine.originalPriceSet) }] : [],
    line_items: lineItems.map((li) => ({
      quantity: li.quantity,
      price_set: set(li.originalUnitPriceSet),
      properties: (li.customAttributes || []).map((a) => ({ name: a.key, value: a.value })),
    })),
    discount_applications: discountApps.map((d) => ({
      target_type: String(d.targetType || "").toLowerCase(),
      value_type: d.value?.percentage != null ? "percentage" : "fixed_amount",
      value: d.value?.percentage ?? d.value?.amount,
    })),
  });
}

/** Bulk-operation JSONL (orders, then their lineItems/discountApplications) -> rows. */
export function rowsFromJsonl(shop, text) {
  const rows = [];
  let cur = null;
  const flush = () => cur && rows.push(orderStatFromBulk(shop, cur.o, cur.lines, cur.discounts));
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const obj = JSON.parse(line);
    if (!obj.__parentId) { flush(); cur = { o: obj, lines: [], discounts: [] }; continue; }
    if (!cur || obj.__parentId !== cur.o.id) continue; // children always follow their parent
    if ("quantity" in obj) cur.lines.push(obj); else if ("targetType" in obj) cur.discounts.push(obj);
  }
  flush();
  return rows;
}
