// Ribbon rule engine — pure functions, no Shopify imports.
// The SAME logic is mirrored in theme/assets/ribbon.js (keep them in sync;
// tests/rules.test.js is the contract both must satisfy).
//
// Config shape (stored as JSON in metafields, see docs/GUIDE.md §4):
// {
//   "version": 1,
//   "enabled": true,
//   "tiers": [
//     { "id": "t1", "threshold": 444, "thresholds": { "DKK": 444 },
//       "reward": { "type": "gift", "variantId": "gid://shopify/ProductVariant/123" },
//       "message": "FREEGIFT1", "label": { "da": "Køb for {amount} ..." } },
//     { "id": "t2", "threshold": 485, "reward": { "type": "free_shipping" }, ... }
//   ]
// }
// `threshold` is in the shop's base currency (SEK). `thresholds` optionally
// pins an exact amount per presentment currency (otherwise base * rate).

export const GIFT_ATTRIBUTE = "_ribbon_gift";

/** Threshold for a tier in the cart's currency, in minor units (öre/cents). */
export function thresholdCents(tier, currencyCode, rate) {
  const pinned = tier.thresholds && tier.thresholds[currencyCode];
  const major = pinned != null ? Number(pinned) : Number(tier.threshold) * Number(rate || 1);
  return Math.round(major * 100);
}

/**
 * Qualifying subtotal in minor units: every line EXCEPT Ribbon gift lines,
 * priced before discounts. Lines: [{ cents, isGift }].
 */
export function qualifyingCents(lines) {
  let total = 0;
  for (const l of lines) if (!l.isGift) total += l.cents;
  return total;
}

/** Returns the tiers the cart has unlocked, in config order. */
export function unlockedTiers(config, subtotalCents, currencyCode, rate) {
  if (!config || config.enabled === false || !Array.isArray(config.tiers)) return [];
  return config.tiers.filter(
    (t) => subtotalCents >= thresholdCents(t, currencyCode, rate),
  );
}

/**
 * Which gift lines may be free. Lines: [{ id, quantity, giftTier, variantId }].
 * Rules:
 *  - the tier must be unlocked and be a gift tier,
 *  - the line's variant must match that tier's configured variant,
 *  - at most ONE unit per tier (first matching line wins).
 * Returns [{ lineId, quantity: 1, tier }].
 */
export function entitledGiftLines(config, lines, unlocked) {
  const byId = new Map(unlocked.map((t) => [t.id, t]));
  const used = new Set();
  const out = [];
  for (const line of lines) {
    if (!line.giftTier) continue;
    const tier = byId.get(line.giftTier);
    if (!tier || used.has(tier.id)) continue;
    if (!tier.reward || tier.reward.type !== "gift") continue;
    if (tier.reward.variantId !== line.variantId) continue;
    used.add(tier.id);
    out.push({ lineId: line.id, quantity: 1, tier });
  }
  return out;
}

/** True when any unlocked tier grants free shipping. */
export function freeShippingUnlocked(unlocked) {
  return unlocked.some((t) => t.reward && t.reward.type === "free_shipping");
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

/** One call that evaluates a Function-API cart input. */
export function evaluate(input) {
  const config = parseConfig(input.discount?.metafield?.jsonValue ?? input.config);
  if (!config) return { config: null, lines: [], unlocked: [], entitled: [] };
  const lines = normalizeFunctionLines(input.cart.lines);
  const currency = input.cart.cost.subtotalAmount.currencyCode;
  const unlocked = unlockedTiers(config, qualifyingCents(lines), currency, input.presentmentCurrencyRate);
  const entitled = entitledGiftLines(config, lines, unlocked);
  return { config, lines, unlocked, entitled };
}
