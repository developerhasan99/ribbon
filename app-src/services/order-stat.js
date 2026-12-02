// Pure: REST order webhook payload -> OrderStat row. No I/O, unit-tested.
// Recognises Ribbon gifts AND Kite's historic gift lines so analytics are
// continuous across the migration.

const prop = (line, name) => (line.properties || []).find((p) => p.name === name)?.value;
const money = (set, fallback) => Number(set?.shop_money?.amount ?? fallback ?? 0);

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

  return {
    id: o.admin_graphql_api_id,
    shop,
    name: o.name,
    createdAt: new Date(o.created_at),
    totalShop: money(o.total_price_set, o.total_price),
    subtotalShop: money(o.subtotal_price_set, o.subtotal_price),
    presentment: o.presentment_currency || o.currency,
    giftSource: source,
    giftUnits,
    giftRetailShop: Math.round(giftRetail * 100) / 100,
    tiers: [...tiers].join(","),
    freeShipping,
  };
}
