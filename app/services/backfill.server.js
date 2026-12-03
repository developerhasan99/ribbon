// One-off import of historic orders (incl. Kite era) via a Bulk Operation.
// start() kicks it off; poll() is called by the dashboard loader and imports
// the JSONL once Shopify reports COMPLETED. Existing rows are never overwritten.
import prisma from "../db.server";
import { ribbonTitlesFrom, rowsFromJsonl } from "./order-stat";
import { gql } from "./gql.server";

const ordersQuery = (since) => `{
  orders(query: "created_at:>=${since}") {
    edges { node {
      id name createdAt presentmentCurrencyCode customAttributes { key value }
      customer { id }
      totalPriceSet { shopMoney { amount } }
      subtotalPriceSet { shopMoney { amount } }
      totalDiscountsSet { shopMoney { amount } }
      shippingLine { originalPriceSet { shopMoney { amount } } discountAllocations { allocatedAmountSet { shopMoney { amount } } discountApplication { index } } }
      lineItems { edges { node { quantity originalUnitPriceSet { shopMoney { amount } } customAttributes { key value } discountAllocations { allocatedAmountSet { shopMoney { amount } } discountApplication { index } } } } }
      discountApplications { edges { node { __typename index targetType ... on AutomaticDiscountApplication { title } } } }
    } }
  }
}`;


export async function startBackfill(admin, shop, days) {
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const d = await gql(admin, `mutation($q: String!) {
    bulkOperationRunQuery(query: $q) { bulkOperation { id } userErrors { message } }
  }`, { q: ordersQuery(since) });
  const r = d.bulkOperationRunQuery;
  if (r.userErrors.length) return { error: r.userErrors.map((e) => e.message).join(", ") };
  await prisma.ribbonSetting.upsert({
    where: { shop }, update: { backfillId: r.bulkOperation.id }, create: { shop, backfillId: r.bulkOperation.id },
  });
  return { started: true };
}

/** Returns null (nothing running), { status } while running, or { imported } when done. */
export async function pollBackfill(admin, shop) {
  const s = await prisma.ribbonSetting.findUnique({ where: { shop } });
  if (!s?.backfillId) return null;
  const d = await gql(admin, `query($id: ID!) {
    node(id: $id) { ... on BulkOperation { status url errorCode objectCount } }
  }`, { id: s.backfillId });
  const op = d.node;
  if (op && ["CREATED", "RUNNING"].includes(op.status)) return { status: op.status, objects: Number(op.objectCount) };

  // Finished one way or another: clear first so a parallel load doesn't import twice.
  await prisma.ribbonSetting.update({ where: { shop }, data: { backfillId: null } });
  if (op?.status !== "COMPLETED") return { error: `Backfill ${op?.status ?? "missing"} ${op?.errorCode ?? ""}`.trim() };
  if (!op.url) return { imported: 0 }; // no orders in range
  return { imported: await importJsonl(shop, await (await fetch(op.url)).text()) };
}

async function importJsonl(shop, text) {
  const offers = await prisma.offer.findMany({ where: { shop }, select: { name: true, settings: true } });
  const rows = rowsFromJsonl(shop, text, ribbonTitlesFrom(offers));
  let n = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    n += (await prisma.orderStat.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true })).count;
  }
  return n;
}
