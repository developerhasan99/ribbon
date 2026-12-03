// Pure: order -> OrderStat row. No I/O, unit-tested.
//   orderStatFromWebhook: REST payload (orders/create webhook)
//   orderStatFromBulk:    GraphQL bulk-operation order + its child rows (backfill)
//
// Attribution — only what RIBBON gave counts as a Ribbon offer (`ribbon: true`):
//   - a gift line carrying `_ribbon_gift`, or
//   - an automatic discount whose title is one of the shop's Ribbon titles
//     (offer names + goal cart labels, passed in as `ribbonTitles`) AND the order
//     carries the `_ribbon` note attribute that ribbon.js sets on the cart. Titles
//     alone aren't enough: goal labels are often copied from Kite (e.g. FREEGIFT3).
// Kite gift lines are recorded (giftSource "kite") so the baseline can exclude
// them during the switch, but they are never counted as Ribbon results.

const prop = (line, name) => (line.properties || []).find((p) => p.name === name)?.value;
const money = (set, fallback) => Number(set?.shop_money?.amount ?? fallback ?? 0);
const r2 = (n) => Math.round(n * 100) / 100;

/** Allocated amount of the given discount applications on lines (line items or shipping lines). */
function allocated(lines, indexes) {
  let sum = 0;
  for (const l of lines || [])
    for (const a of l.discount_allocations || [])
      if (indexes.has(a.discount_application_index)) sum += money(a.amount_set, a.amount);
  return sum;
}

export function orderStatFromWebhook(shop, o, ribbonTitles = new Set()) {
  let giftUnits = 0, giftRetail = 0, source = null;
  const tiers = new Set();

  for (const li of o.line_items || []) {
    const ribbonGift = prop(li, "_ribbon_gift");
    const kite = prop(li, "_free_product") === "true";
    if (!ribbonGift && !kite) continue;
    if (ribbonGift) {
      source = "ribbon";
      // Only Ribbon gifts count toward Ribbon's gift numbers.
      giftUnits += li.quantity;
      giftRetail += money(li.price_set, li.price) * li.quantity;
      tiers.add(ribbonGift);
    } else {
      source = source || "kite";
    }
  }

  // Ribbon's own shipping / order discounts, by title.
  const apps = (o.discount_applications || []).map((d, index) => ({ ...d, index }));
  // ponytail: title match — another automatic discount with exactly the same title as a Ribbon
  // offer/cart label would be counted too; store the discount id per order if that ever happens.
  const marked = (o.note_attributes || []).some((a) => a.name === "_ribbon");
  const isRibbon = (d) => marked && d.type === "automatic" && ribbonTitles.has(String(d.title || d.description || "").trim());
  const shipIdx = new Set(apps.filter((d) => d.target_type === "shipping_line" && isRibbon(d)).map((d) => d.index));
  const orderIdx = new Set(apps.filter((d) => d.target_type === "line_item" && isRibbon(d)).map((d) => d.index));
  const shippingWaived = allocated(o.shipping_lines, shipIdx);
  // Gift lines are already costed at list price (giftRetail); their free-gift discount isn't an order discount.
  const paidLines = (o.line_items || []).filter((l) => !prop(l, "_ribbon_gift") && prop(l, "_free_product") !== "true");
  const orderDiscount = allocated(paidLines, orderIdx);
  if (shipIdx.size) tiers.add("free_shipping");
  if (orderDiscount > 0) tiers.add("order_discount");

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
    ribbon: source === "ribbon" || shipIdx.size > 0 || orderDiscount > 0,
    freeShipping: shipIdx.size > 0,
    shippingWaivedShop: r2(shippingWaived),
    orderDiscountShop: r2(orderDiscount),
  };
}

/** GraphQL shape (see backfill query) -> REST shape, then reuse the webhook parser. */
export function orderStatFromBulk(shop, o, lineItems = [], discountApps = [], ribbonTitles) {
  const set = (s) => ({ shop_money: { amount: s?.shopMoney?.amount ?? "0" } });
  const allocs = (list) => (list || []).map((a) => ({ amount_set: set(a.allocatedAmountSet), discount_application_index: a.discountApplication?.index }));
  const apps = [...discountApps].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return orderStatFromWebhook(shop, {
    admin_graphql_api_id: o.id,
    name: o.name,
    created_at: o.createdAt,
    customer: o.customer ? { id: o.customer.id } : null,
    total_price_set: set(o.totalPriceSet),
    subtotal_price_set: set(o.subtotalPriceSet),
    total_discounts_set: set(o.totalDiscountsSet),
    presentment_currency: o.presentmentCurrencyCode,
    note_attributes: (o.customAttributes || []).map((a) => ({ name: a.key, value: a.value })),
    shipping_lines: o.shippingLine ? [{ price_set: set(o.shippingLine.originalPriceSet), discount_allocations: allocs(o.shippingLine.discountAllocations) }] : [],
    line_items: lineItems.map((li) => ({
      quantity: li.quantity,
      price_set: set(li.originalUnitPriceSet),
      properties: (li.customAttributes || []).map((a) => ({ name: a.key, value: a.value })),
      discount_allocations: allocs(li.discountAllocations),
    })),
    // REST indexes applications by position; keep GraphQL's index order.
    discount_applications: apps.map((d) => ({
      type: d.__typename === "DiscountCodeApplication" ? "discount_code" : d.__typename === "AutomaticDiscountApplication" ? "automatic" : "other",
      title: d.title,
      target_type: String(d.targetType || "").toLowerCase(),
    })),
  }, ribbonTitles);
}

/** Bulk-operation JSONL (orders, then their lineItems/discountApplications) -> rows. */
export function rowsFromJsonl(shop, text, ribbonTitles) {
  const rows = [];
  let cur = null;
  const flush = () => cur && rows.push(orderStatFromBulk(shop, cur.o, cur.lines, cur.discounts, ribbonTitles));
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

/** Titles that identify Ribbon's discounts on orders: offer names + goal cart labels. */
export function ribbonTitlesFrom(offers) {
  const t = new Set();
  for (const o of offers || []) {
    if (o.name) t.add(String(o.name).trim());
    for (const g of o.settings?.goals || []) if (g.message) t.add(String(g.message).trim());
  }
  return t;
}
