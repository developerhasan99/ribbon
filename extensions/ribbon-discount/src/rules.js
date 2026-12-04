// Ribbon rule engine — pure functions, no Shopify imports.
// The SAME logic is mirrored in extensions/ribbon-theme/assets/ribbon.js (keep them in sync;
// tests/rules.test.js and app/tests/ribbon.smoke.test.cjs are the contract both must satisfy).
//
// Config (JSON in metafields; full reference in docs/GUIDE.md §4):
// {
//   version: 1, enabled: true,
//   progress: "subtotal" | "quantity",         // what the goals count
//   autoAdd: true, lockGifts: true, loadingOverlay: true, highestGiftOnly: false, widgetOnly: false,
//   eligibility: { loggedIn, tags: [..], countries: { mode: "include"|"exclude", codes: [..] } },
//   tiers: [{ id, threshold, thresholds: { DKK: 444 },
//             reward: { type: "gift", variantId }
//                   | { type: "free_shipping", valueType: "percentage"|"fixed", value }
//                   | { type: "order_discount", valueType: "percentage"|"fixed", value },
//             message, label: { sv: "…" } }]
// }
// Subtotal thresholds are in the shop's base currency; `thresholds` pins an
// exact amount per presentment currency (otherwise base × rate).

export const GIFT_ATTRIBUTE = "_ribbon_gift";

const byThreshold = (a, b) => Number(a.threshold) - Number(b.threshold);

/** Money in the cart's currency, minor units: pinned amount wins, else base × rate. */
export function moneyCents(base, pinnedMap, currencyCode, rate) {
  const pinned = pinnedMap && pinnedMap[currencyCode];
  const major = pinned != null ? Number(pinned) : Number(base) * Number(rate || 1);
  return Math.round(major * 100);
}

/** Threshold for a tier in the cart's unit: minor units (subtotal) or item count (quantity). */
export function thresholdValue(config, tier, currencyCode, rate) {
  if (config.progress === "quantity") return Number(tier.threshold);
  return moneyCents(tier.threshold, tier.thresholds, currencyCode, rate);
}
/** @deprecated kept for callers/tests written before quantity progress existed. */
export function thresholdCents(tier, currencyCode, rate) {
  return moneyCents(tier.threshold, tier.thresholds, currencyCode, rate);
}

/** Progress of the cart: every line EXCEPT Ribbon gift lines, priced before discounts. */
export function progressValue(config, lines) {
  let total = 0;
  for (const l of lines) if (!l.isGift) total += config.progress === "quantity" ? l.quantity : l.cents;
  return total;
}
/** @deprecated subtotal-only helper, see progressValue. */
export function qualifyingCents(lines) {
  return progressValue({}, lines);
}

/**
 * Who may get the offer. ctx = { loggedIn, hasTag, country, inWindow } from the
 * function input (or Liquid on the storefront). Unknown facts never exclude.
 */
export function isEligible(config, ctx = {}) {
  if (ctx.inWindow === false) return false;
  const e = config.eligibility || {};
  if (e.loggedIn && !ctx.loggedIn) return false;
  if (Array.isArray(e.tags) && e.tags.length && !ctx.hasTag) return false;
  const codes = (e.countries && e.countries.codes) || [];
  if (codes.length && ctx.country) {
    const listed = codes.includes(ctx.country);
    if ((e.countries.mode === "exclude") === listed) return false;
  }
  return true;
}

/** Unlocked tiers, sorted by threshold. */
export function unlockedTiers(config, progress, currencyCode, rate, ctx) {
  if (!config || config.enabled === false || !Array.isArray(config.tiers)) return [];
  if (!isEligible(config, ctx)) return [];
  return config.tiers
    .filter((t) => progress >= thresholdValue(config, t, currencyCode, rate))
    .sort(byThreshold);
}

/** Gift tiers whose gift may be free (all unlocked, or only the highest). */
export function giftTiers(config, unlocked) {
  const gifts = unlocked.filter((t) => t.reward && t.reward.type === "gift");
  return config.highestGiftOnly && gifts.length ? [gifts[gifts.length - 1]] : gifts;
}

/**
 * Which gift lines may be free. Lines: [{ id, quantity, giftTier, variantId }].
 * The tier must be an entitled gift tier, the variant must match, and at most
 * ONE unit per tier is free (first matching line wins).
 */
export function entitledGiftLines(config, lines, unlocked) {
  const byId = new Map(giftTiers(config, unlocked).map((t) => [t.id, t]));
  const used = new Set();
  const out = [];
  for (const line of lines) {
    if (!line.giftTier) continue;
    const tier = byId.get(line.giftTier);
    if (!tier || used.has(tier.id)) continue;
    if (tier.reward.variantId !== line.variantId) continue;
    used.add(tier.id);
    out.push({ lineId: line.id, quantity: 1, tier });
  }
  return out;
}

/** The highest unlocked tier of a reward type (only one shipping / order discount applies). */
export function bestTier(unlocked, type) {
  const t = unlocked.filter((x) => x.reward && x.reward.type === type);
  return t.length ? t[t.length - 1] : null;
}

/** True when any unlocked tier grants a shipping discount. */
export function freeShippingUnlocked(unlocked) {
  return Boolean(bestTier(unlocked, "free_shipping"));
}

/** Function-API value for a shipping/order reward: { percentage } or { fixedAmount }. */
export function rewardValue(reward, currencyCode, rate) {
  if (reward.valueType === "fixed") {
    return { fixedAmount: { amount: (moneyCents(reward.value, reward.values, currencyCode, rate) / 100).toFixed(2) } };
  }
  return { percentage: { value: reward.value != null ? Number(reward.value) : 100 } };
}

/**
 * Units of gift product in the cart that are NOT entitled to be free.
 * Used by the checkout guard to block "gift at full price" surprises.
 */
export function unentitledGiftUnits(lines, entitled) {
  const ok = new Map(entitled.map((e) => [e.lineId, e.quantity]));
  let n = 0;
  for (const line of lines) {
    if (!line.giftTier) continue;
    n += line.quantity - (ok.get(line.id) || 0);
  }
  return n;
}

/** Parse the config JSON defensively. A broken config means "do nothing". */
export function parseConfig(raw) {
  try {
    const c = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!c || c.version !== 1 || !Array.isArray(c.tiers)) return null;
    return c;
  } catch {
    return null;
  }
}

/** Map Function-API cart lines to the engine's neutral line shape. */
export function normalizeFunctionLines(cartLines) {
  return cartLines.map((l) => ({
    id: l.id,
    quantity: l.quantity,
    cents: Math.round(Number(l.cost.subtotalAmount.amount) * 100),
    giftTier: (l.giftAttr && l.giftAttr.value) || null,
    isGift: Boolean(l.giftAttr && l.giftAttr.value),
    variantId: (l.merchandise && l.merchandise.id) || null,
  }));
}

/** Eligibility facts from a Function-API input (all optional). */
export function functionContext(input) {
  const buyer = input.cart && input.cart.buyerIdentity;
  const win = input.shop && input.shop.localTime && input.shop.localTime.dateTimeBetween;
  return {
    loggedIn: Boolean(buyer && buyer.isAuthenticated),
    hasTag: Boolean(buyer && buyer.customer && buyer.customer.hasAnyTag),
    country: (input.localization && input.localization.country && input.localization.country.isoCode) || null,
    inWindow: win === undefined ? undefined : Boolean(win),
  };
}

/** One call that evaluates a Function-API cart input. */
export function evaluate(input) {
  const config = parseConfig(input.discount?.metafield?.jsonValue ?? input.config);
  if (!config) return { config: null, lines: [], unlocked: [], entitled: [] };
  const lines = normalizeFunctionLines(input.cart.lines);
  const currency = input.cart.cost.subtotalAmount.currencyCode;
  const rate = input.presentmentCurrencyRate;
  const unlocked = unlockedTiers(config, progressValue(config, lines), currency, rate, functionContext(input));
  const entitled = config.widgetOnly ? [] : entitledGiftLines(config, lines, unlocked);
  return { config, lines, unlocked, entitled, currency, rate };
}
