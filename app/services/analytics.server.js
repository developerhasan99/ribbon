// Dashboard numbers for a date range, mirroring Kite's analytics page.
// Money in shop currency. "Offer order" = got a RIBBON reward (gift, shipping or
// order discount) — see order-stat.js. Nothing else is credited to Ribbon.
// Definitions (same as Kite's tooltips):
//   revenue        what customers paid on offer orders (after discounts)
//   aov / baseline AOV of offer orders vs orders with no offer at all (Ribbon or Kite)
//   der            reward cost ÷ revenue; cost = gift list price + waived shipping + order discount
//   hitRate        orders that got a gift ÷ all orders
//   firstTime      offer orders that were the customer's first order ÷ offer orders
//   segments       customers with an order in range, by their whole history:
//                  firstTimers = 1 order, giftHunters = ≥2 orders all with an offer,
//                  loyalists = ≥2 orders, at least one without an offer
import prisma from "../db.server";

const OFFER = `"ribbon"`;
// Baseline excludes Kite-gift orders too, so the old app doesn't inflate or deflate it.
const BASELINE = `(NOT "ribbon" AND "giftSource" IS NULL)`;

async function totals(shop, from, to) {
  const [r] = await prisma.$queryRawUnsafe(`
    SELECT count(*)::int                                              AS orders,
           count(*) FILTER (WHERE ${OFFER})::int                      AS "offerOrders",
           count(*) FILTER (WHERE "giftUnits" > 0)::int               AS "giftOrders",
           count(*) FILTER (WHERE "freeShipping")::int                AS "freeShippingOrders",
           coalesce(sum("totalShop") FILTER (WHERE ${OFFER}), 0)::float AS revenue,
           coalesce(avg("totalShop") FILTER (WHERE ${OFFER}), 0)::float AS aov,
           coalesce(avg("totalShop") FILTER (WHERE ${BASELINE}), 0)::float AS baseline,
           coalesce(sum("giftUnits"), 0)::int                         AS "giftsGiven",
           coalesce(sum("giftRetailShop"), 0)::float                  AS "giftCost",
           coalesce(sum("shippingWaivedShop"), 0)::float              AS "shippingCost",
           coalesce(sum("orderDiscountShop"), 0)::float               AS "orderDiscountCost"
    FROM "OrderStat" WHERE shop = $1 AND "createdAt" >= $2 AND "createdAt" < $3`, shop, from, to);
  return r;
}

export async function summary(shop, from, to) {
  const span = to - from;
  const [cur, prev, firstTime, segments, tiers] = await Promise.all([
    totals(shop, from, to),
    totals(shop, new Date(from - span), from),
    prisma.$queryRawUnsafe(`
      SELECT count(*)::int AS n FROM "OrderStat" o
      WHERE o.shop = $1 AND o."createdAt" >= $2 AND o."createdAt" < $3 AND ${OFFER}
        AND o."customerId" IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM "OrderStat" p WHERE p.shop = o.shop
                        AND p."customerId" = o."customerId" AND p."createdAt" < o."createdAt")`, shop, from, to),
    prisma.$queryRawUnsafe(`
      WITH c AS (
        SELECT "customerId", count(*) AS n, bool_and(${OFFER}) AS all_offer
        FROM "OrderStat" WHERE shop = $1 AND "createdAt" < $3 AND "customerId" IN (
          SELECT "customerId" FROM "OrderStat"
          WHERE shop = $1 AND "createdAt" >= $2 AND "createdAt" < $3 AND "customerId" IS NOT NULL)
        GROUP BY 1)
      SELECT count(*)::int AS customers,
             count(*) FILTER (WHERE n = 1)::int                AS "firstTimers",
             count(*) FILTER (WHERE n > 1 AND all_offer)::int     AS "giftHunters",
             count(*) FILTER (WHERE n > 1 AND NOT all_offer)::int AS loyalists
      FROM c`, shop, from, to),
    prisma.$queryRawUnsafe(`
      SELECT t AS tier, count(*)::int AS orders,
             sum("totalShop")::float AS revenue, avg("totalShop")::float AS aov,
             sum("giftRetailShop" + "shippingWaivedShop" + "orderDiscountShop")::float AS cost
      FROM (SELECT *, unnest(string_to_array("tiers", ',')) AS t
            FROM "OrderStat" WHERE shop = $1 AND "ribbon" AND "createdAt" >= $2 AND "createdAt" < $3) x
      WHERE t <> '' GROUP BY t ORDER BY orders DESC`, shop, from, to),
  ]);

  const pct = (a, b) => (b ? a / b : 0);
  const cost = cur.giftCost + cur.shippingCost + cur.orderDiscountCost;
  const seg = segments[0];
  return {
    ...cur,
    revenueChange: prev.revenue ? cur.revenue / prev.revenue - 1 : null,
    offerRate: pct(cur.offerOrders, cur.orders),
    aovLift: cur.aov - cur.baseline,
    cost,
    der: pct(cost, cur.revenue),
    hitRate: pct(cur.giftOrders, cur.orders),
    firstTimeRate: pct(firstTime[0].n, cur.offerOrders),
    segments: seg,
    giftHunterRate: pct(seg.giftHunters, seg.customers),
    tiers: tiers.map((t) => ({ ...t, der: pct(t.cost, t.revenue) })),
  };
}

/** Daily series for the chart, bucketed in the shop's own time zone. */
export async function daily(shop, from, to, timeZone) {
  return prisma.$queryRawUnsafe(`
    SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE $4), 'YYYY-MM-DD') AS day,
           count(*)::int                                   AS orders,
           count(*) FILTER (WHERE ${OFFER})::int           AS "offerOrders",
           coalesce(sum("totalShop"), 0)::float            AS revenue
    FROM "OrderStat"
    WHERE shop = $1 AND "createdAt" >= $2 AND "createdAt" < $3
    GROUP BY 1 ORDER BY 1`, shop, from, to, timeZone || "UTC");
}
