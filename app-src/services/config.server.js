// Validates the campaign config and publishes it everywhere it is read:
//   1. discount metafield  $app:ribbon/config  -> discount function
//   2. shop metafield      $app:ribbon/config  -> checkout guard function
//   3. shop metafield      ribbon/config       -> theme Liquid (shop.metafields.ribbon.config)
// All three are written in ONE metafieldsSet call (atomic: all or nothing).
import prisma from "../db.server";

const DISCOUNT_TITLE = "Ribbon — progress bar rewards";

export function validateConfig(c) {
  const errors = [];
  if (!c || c.version !== 1) errors.push("version must be 1");
  if (!Array.isArray(c?.tiers) || c.tiers.length === 0) errors.push("at least one tier is required");
  if (c?.tiers?.length > 5) errors.push("max 5 tiers");
  const ids = new Set();
  let prev = 0;
  (c?.tiers || []).forEach((t, i) => {
    const n = `tier ${i + 1}`;
    if (!/^[a-z0-9_-]{1,16}$/i.test(t.id || "")) errors.push(`${n}: id must be 1-16 chars [a-z0-9_-]`);
    if (ids.has(t.id)) errors.push(`${n}: duplicate id`);
    ids.add(t.id);
    if (!(Number(t.threshold) > 0)) errors.push(`${n}: threshold must be > 0`);
    if (Number(t.threshold) < prev) errors.push(`${n}: thresholds must be ascending`);
    prev = Number(t.threshold);
    const type = t.reward?.type;
    if (type !== "gift" && type !== "free_shipping") errors.push(`${n}: reward.type must be gift|free_shipping`);
    if (type === "gift" && !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(t.reward.variantId || ""))
      errors.push(`${n}: gift needs a ProductVariant gid`);
    for (const [cur, v] of Object.entries(t.thresholds || {}))
      if (!/^[A-Z]{3}$/.test(cur) || !(Number(v) > 0)) errors.push(`${n}: bad currency override ${cur}`);
  });
  if (JSON.stringify(c).length > 9000) errors.push("config too large");
  return errors;
}

async function gql(admin, query, variables) {
  const res = await admin.graphql(query, { variables });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

/** Create our automatic discount once; reuse it afterwards. */
async function ensureDiscount(admin, shop) {
  const setting = await prisma.ribbonSetting.findUnique({ where: { shop } });
  if (setting?.discountId) {
    const d = await gql(admin, `query($id: ID!){ discountNode(id: $id){ id } }`, { id: setting.discountId });
    if (d.discountNode) return setting.discountId;
  }
  const data = await gql(admin, `
    mutation($d: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $d) {
        automaticAppDiscount { discountId }
        userErrors { field message }
      }
    }`, {
    d: {
      title: DISCOUNT_TITLE,
      functionHandle: "ribbon-discount",
      discountClasses: ["PRODUCT", "SHIPPING"],
      startsAt: new Date().toISOString(),
      combinesWith: { orderDiscounts: true, productDiscounts: true, shippingDiscounts: true },
    },
  });
  const r = data.discountAutomaticAppCreate;
  if (r.userErrors.length) throw new Error(JSON.stringify(r.userErrors));
  const discountId = r.automaticAppDiscount.discountId;
  await prisma.ribbonSetting.upsert({
    where: { shop }, update: { discountId }, create: { shop, discountId },
  });
  return discountId;
}

/** Create the checkout guard validation once. */
async function ensureGuard(admin, shop) {
  const setting = await prisma.ribbonSetting.findUnique({ where: { shop } });
  if (setting?.guardId) return setting.guardId;
  const data = await gql(admin, `
    mutation($v: ValidationCreateInput!) {
      validationCreate(validation: $v) { validation { id } userErrors { field message } }
    }`, { v: { functionHandle: "ribbon-guard", enable: true, blockOnFailure: false, title: "Ribbon gift guard" } });
  const r = data.validationCreate;
  if (r.userErrors.length) throw new Error(JSON.stringify(r.userErrors));
  await prisma.ribbonSetting.update({ where: { shop }, data: { guardId: r.validation.id } });
  return r.validation.id;
}

export async function publishConfig(admin, shop, config) {
  const errors = validateConfig(config);
  if (errors.length) return { ok: false, errors };

  const discountId = await ensureDiscount(admin, shop);
  await ensureGuard(admin, shop);
  const { shop: s } = await gql(admin, `{ shop { id } }`);
  const value = JSON.stringify(config);

  const data = await gql(admin, `
    mutation($m: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $m) { metafields { id } userErrors { field message } }
    }`, {
    m: [
      { ownerId: discountId, namespace: "$app:ribbon", key: "config", type: "json", value },
      { ownerId: s.id, namespace: "$app:ribbon", key: "config", type: "json", value },
      { ownerId: s.id, namespace: "ribbon", key: "config", type: "json", value },
    ],
  });
  const ue = data.metafieldsSet.userErrors;
  if (ue.length) return { ok: false, errors: ue.map((e) => e.message) };
  return { ok: true, discountId };
}

export async function readConfig(admin) {
  const d = await gql(admin, `{ shop { metafield(namespace: "ribbon", key: "config") { jsonValue } } }`);
  return d.shop.metafield?.jsonValue ?? null;
}
