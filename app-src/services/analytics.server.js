// Dashboard numbers for a date range. All money in shop currency (SEK).
import prisma from "../db.server";

export async function summary(shop, from, to) {
  const where = { shop, createdAt: { gte: from, lt: to } };
  const [all, withGift, freeShip, byTier] = await Promise.all([
    prisma.orderStat.aggregate({ where, _count: true, _sum: { totalShop: true }, _avg: { totalShop: true } }),
    prisma.orderStat.aggregate({
      where: { ...where, giftUnits: { gt: 0 } },
      _count: true, _sum: { totalShop: true, giftUnits: true, giftRetailShop: true }, _avg: { totalShop: true },
    }),
    prisma.orderStat.count({ where: { ...where, freeShipping: true } }),
    prisma.orderStat.groupBy({ by: ["tiers"], where: { ...where, giftUnits: { gt: 0 } }, _count: true }),
  ]);
  const noGift = await prisma.orderStat.aggregate({
    where: { ...where, giftUnits: 0 }, _avg: { totalShop: true },
  });

  const n = (x) => Number(x ?? 0);
  const orders = all._count, giftOrders = withGift._count;
  return {
    orders,
    revenue: n(all._sum.totalShop),
    aov: n(all._avg.totalShop),
    giftOrders,
    giftOrderRate: orders ? giftOrders / orders : 0,          // "% of orders that unlocked a gift"
    giftRevenue: n(withGift._sum.totalShop),                  // revenue from orders with a gift
    aovWithGift: n(withGift._avg.totalShop),
    aovWithoutGift: n(noGift._avg.totalShop),
    giftsGiven: n(withGift._sum.giftUnits),
    giftRetailValue: n(withGift._sum.giftRetailShop),          // cost to us at list price
    freeShippingOrders: freeShip,
    tierCombos: byTier.map((r) => ({ tiers: r.tiers, orders: r._count })),
  };
}

/** Daily series for the chart. Raw SQL keeps it to one query (PostgreSQL). */
export async function daily(shop, from, to) {
  return prisma.$queryRaw`
    SELECT date_trunc('day', "createdAt" AT TIME ZONE 'Europe/Stockholm')::date AS day,
           count(*)::int                                   AS orders,
           count(*) FILTER (WHERE "giftUnits" > 0)::int    AS "giftOrders",
           coalesce(sum("totalShop"), 0)::float            AS revenue,
           coalesce(avg("totalShop"), 0)::float            AS aov
    FROM "OrderStat"
    WHERE shop = ${shop} AND "createdAt" >= ${from} AND "createdAt" < ${to}
    GROUP BY 1 ORDER BY 1`;
}
