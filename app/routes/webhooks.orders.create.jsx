// Drop into app/routes/. Subscribed in shopify.app.toml (see docs/GUIDE.md §6).
// Idempotent (upsert by order id) so Shopify's retries are harmless.
// Must answer fast: no Admin API calls here (one small DB read for Ribbon's discount titles).
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { orderStatFromWebhook, ribbonTitlesFrom } from "../services/order-stat";

export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);
  const offers = await prisma.offer.findMany({ where: { shop }, select: { name: true, settings: true } });
  const row = orderStatFromWebhook(shop, payload, ribbonTitlesFrom(offers));
  await prisma.orderStat.upsert({ where: { id: row.id }, update: row, create: row });
  return new Response();
};
