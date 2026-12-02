// Publishes the active offer everywhere it is read, in ONE metafieldsSet call
// (atomic: all or nothing):
//   discount   $app:ribbon/config + vars  -> ribbon-discount function
//   validation $app:ribbon/vars           -> ribbon-guard input variables
//   shop       $app:ribbon/config         -> ribbon-guard
//   shop       ribbon/config              -> theme Liquid (shop.metafields.ribbon.config)
// The single automatic discount is created once and then updated in place
// (title, combinations, schedule, classes follow the active offer).
import prisma from "../db.server";
import { validateConfig } from "./validate-config";
import { gql } from "./gql.server";
export { validateConfig };

const userErrors = (r) => {
  if (r.userErrors?.length) throw new Error(r.userErrors.map((e) => e.message).join("; "));
  return r;
};

async function ensureDiscount(admin, shop, discount) {
  const setting = await prisma.ribbonSetting.findUnique({ where: { shop } });
  const input = {
    title: discount.title,
    combinesWith: discount.combinesWith,
    startsAt: discount.startsAt,
    endsAt: discount.endsAt ?? null,
    ...(discount.discountClasses?.length ? { discountClasses: discount.discountClasses } : {}),
  };
  if (setting?.discountId) {
    const d = await gql(admin, `query($id: ID!){ discountNode(id: $id){ id } }`, { id: setting.discountId });
    if (d.discountNode) {
      const u = await gql(admin, `
        mutation($id: ID!, $d: DiscountAutomaticAppInput!) {
          discountAutomaticAppUpdate(id: $id, automaticAppDiscount: $d) { userErrors { field message } }
        }`, { id: setting.discountId, d: input });
      userErrors(u.discountAutomaticAppUpdate);
      return setting.discountId;
    }
  }
  const data = await gql(admin, `
    mutation($d: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $d) {
        automaticAppDiscount { discountId }
        userErrors { field message }
      }
    }`, { d: { ...input, functionHandle: "ribbon-discount", discountClasses: input.discountClasses || ["PRODUCT", "ORDER", "SHIPPING"] } });
  const discountId = userErrors(data.discountAutomaticAppCreate).automaticAppDiscount.discountId;
  await prisma.ribbonSetting.upsert({ where: { shop }, update: { discountId }, create: { shop, discountId } });
  return discountId;
}

async function ensureGuard(admin, shop) {
  const setting = await prisma.ribbonSetting.findUnique({ where: { shop } });
  if (setting?.guardId) {
    const v = await gql(admin, `query($id: ID!){ validation(id: $id){ id } }`, { id: setting.guardId });
    if (v.validation) return setting.guardId;
  }
  const data = await gql(admin, `
    mutation($v: ValidationCreateInput!) {
      validationCreate(validation: $v) { validation { id } userErrors { field message } }
    }`, { v: { functionHandle: "ribbon-guard", enable: true, blockOnFailure: false, title: "Ribbon gift guard" } });
  const guardId = userErrors(data.validationCreate).validation.id;
  await prisma.ribbonSetting.upsert({ where: { shop }, update: { guardId }, create: { shop, guardId } });
  return guardId;
}

/** runtime = buildRuntime(...) from offer-settings.js. */
export async function publishRuntime(admin, shop, runtime) {
  const errors = runtime.config.enabled ? validateConfig(runtime.config) : [];
  if (errors.length) return { ok: false, errors };

  const discountId = await ensureDiscount(admin, shop, runtime.discount);
  const guardId = await ensureGuard(admin, shop);
  const { shop: s } = await gql(admin, `{ shop { id } }`);
  const config = JSON.stringify(runtime.config);
  const vars = JSON.stringify(runtime.vars);

  const data = await gql(admin, `
    mutation($m: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $m) { metafields { id } userErrors { field message } }
    }`, {
    m: [
      { ownerId: discountId, namespace: "$app:ribbon", key: "config", type: "json", value: config },
      { ownerId: discountId, namespace: "$app:ribbon", key: "vars", type: "json", value: vars },
      { ownerId: guardId, namespace: "$app:ribbon", key: "vars", type: "json", value: vars },
      { ownerId: s.id, namespace: "$app:ribbon", key: "config", type: "json", value: config },
      { ownerId: s.id, namespace: "ribbon", key: "config", type: "json", value: config },
    ],
  });
  const ue = data.metafieldsSet.userErrors;
  if (ue.length) return { ok: false, errors: ue.map((e) => e.message) };
  return { ok: true, discountId };
}
