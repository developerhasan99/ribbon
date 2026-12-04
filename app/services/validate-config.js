// Pure validation of the runtime config JSON (the contract the functions and
// ribbon.js read). Editor-level checks live in offer-settings.js.
const REWARDS = new Set(["gift", "free_shipping", "order_discount"]);

export function validateConfig(c) {
  const errors = [];
  if (!c || c.version !== 1) errors.push("version must be 1");
  if (!Array.isArray(c?.tiers) || c.tiers.length === 0) errors.push("at least one tier is required");
  if (c?.tiers?.length > 5) errors.push("max 5 tiers");
  if (c?.autoAdd !== undefined && typeof c.autoAdd !== "boolean") errors.push("autoAdd must be true/false");
  if (c?.lockGifts !== undefined && typeof c.lockGifts !== "boolean") errors.push("lockGifts must be true/false");
  if (c?.loadingOverlay !== undefined && typeof c.loadingOverlay !== "boolean") errors.push("loadingOverlay must be true/false");
  if (c?.progress !== undefined && !["subtotal", "quantity"].includes(c.progress)) errors.push("progress must be subtotal|quantity");
  const ids = new Set();
  (c?.tiers || []).forEach((t, i) => {
    const n = `tier ${i + 1}`;
    if (!/^[a-z0-9_-]{1,16}$/i.test(t.id || "")) errors.push(`${n}: id must be 1-16 chars [a-z0-9_-]`);
    if (ids.has(t.id)) errors.push(`${n}: duplicate id`);
    ids.add(t.id);
    if (!(Number(t.threshold) > 0)) errors.push(`${n}: threshold must be > 0`);
    const type = t.reward?.type;
    if (!REWARDS.has(type)) errors.push(`${n}: reward.type must be gift|free_shipping|order_discount`);
    if (type === "gift" && !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(t.reward.variantId || ""))
      errors.push(`${n}: gift needs a ProductVariant gid`);
    if ((type === "order_discount" || (type === "free_shipping" && t.reward.value != null)) && !(Number(t.reward.value) > 0))
      errors.push(`${n}: discount value must be > 0`);
    for (const [cur, v] of Object.entries(t.thresholds || {}))
      if (!/^[A-Z]{3}$/.test(cur) || !(Number(v) > 0)) errors.push(`${n}: bad currency override ${cur}`);
  });
  // Function input metafields are capped at 10 kB.
  if (JSON.stringify(c).length > 9500) errors.push("config too large (shorten texts or remove a language)");
  return errors;
}
