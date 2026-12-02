// Offer CRUD + publishing. Exactly one offer per shop can be ACTIVE; activating
// one publishes it and moves the previous active offer back to DRAFT.
import prisma from "../db.server";
import { buildRuntime, defaultSettings, validateSettings } from "./offer-settings";
import { publishRuntime } from "./config.server";
import { gql } from "./gql.server";

export const listOffers = (shop) =>
  prisma.offer.findMany({ where: { shop }, orderBy: [{ status: "asc" }, { updatedAt: "desc" }] });

export const getOffer = (shop, id) => prisma.offer.findFirst({ where: { shop, id } });

export async function shopFacts(admin) {
  const d = await gql(admin, `{ shop { currencyCode ianaTimezone } }`);
  return d.shop;
}

export function createOffer(shop, { name, primaryLocale }) {
  return prisma.offer.create({ data: { shop, name: name || "Untitled offer", settings: defaultSettings(primaryLocale) } });
}

export async function duplicateOffer(shop, id) {
  const o = await getOffer(shop, id);
  if (!o) return null;
  return prisma.offer.create({ data: { shop, name: `${o.name} (copy)`, settings: o.settings } });
}

/** Publish `offer` as live (active) or as switched off (inactive). */
async function publish(admin, shop, offer, active, timeZone) {
  const runtime = buildRuntime(offer.settings, { active, name: offer.name, timeZone });
  return publishRuntime(admin, shop, runtime);
}

export async function activateOffer(admin, shop, id) {
  const offer = await getOffer(shop, id);
  if (!offer) return { ok: false, errors: ["Offer not found."] };
  const { ianaTimezone } = await shopFacts(admin);
  const errors = validateSettings(offer.settings, { name: offer.name, timeZone: ianaTimezone });
  if (errors.length) return { ok: false, errors };
  const r = await publish(admin, shop, offer, true, ianaTimezone);
  if (!r.ok) return r;
  await prisma.$transaction([
    prisma.offer.updateMany({ where: { shop, status: "ACTIVE", NOT: { id } }, data: { status: "DRAFT" } }),
    prisma.offer.update({ where: { id }, data: { status: "ACTIVE" } }),
  ]);
  return { ok: true };
}

export async function deactivateOffer(admin, shop, id) {
  const offer = await getOffer(shop, id);
  if (!offer) return { ok: false, errors: ["Offer not found."] };
  if (offer.status === "ACTIVE") {
    const { ianaTimezone } = await shopFacts(admin);
    const r = await publish(admin, shop, offer, false, ianaTimezone);
    if (!r.ok) return r;
  }
  await prisma.offer.update({ where: { id }, data: { status: "DRAFT" } });
  return { ok: true };
}

export async function deleteOffer(admin, shop, id) {
  const offer = await getOffer(shop, id);
  if (!offer) return { ok: true };
  if (offer.status === "ACTIVE") {
    const r = await deactivateOffer(admin, shop, id);
    if (!r.ok) return r;
  }
  await prisma.offer.delete({ where: { id } });
  return { ok: true };
}

/**
 * Editor save. Validates before writing when the offer is (or becomes) live,
 * so a broken edit never replaces a working storefront offer.
 */
export async function saveOffer(admin, shop, id, { name, settings, status }) {
  const offer = await getOffer(shop, id);
  if (!offer) return { ok: false, errors: ["Offer not found."] };
  const { ianaTimezone } = await shopFacts(admin);
  const goLive = status === "ACTIVE";
  if (goLive) {
    const errors = validateSettings(settings, { name, timeZone: ianaTimezone });
    if (errors.length) return { ok: false, errors };
  }
  const updated = await prisma.offer.update({ where: { id }, data: { name: String(name || "").trim() || offer.name, settings } });
  if (goLive) return activateOffer(admin, shop, id);
  if (offer.status === "ACTIVE") return deactivateOffer(admin, shop, id);
  return { ok: true, offer: updated };
}
