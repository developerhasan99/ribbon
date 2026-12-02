// Pure config validation, shared by the admin action and tests.
export function validateConfig(c) {
  const errors = [];
  if (!c || c.version !== 1) errors.push("version must be 1");
  if (!Array.isArray(c?.tiers) || c.tiers.length === 0) errors.push("at least one tier is required");
  if (c?.tiers?.length > 5) errors.push("max 5 tiers");
  if (c?.autoAdd !== undefined && typeof c.autoAdd !== "boolean") errors.push("autoAdd must be true/false");
  const ids = new Set();
  (c?.tiers || []).forEach((t, i) => {
    const n = `tier ${i + 1}`;
    if (!/^[a-z0-9_-]{1,16}$/i.test(t.id || "")) errors.push(`${n}: id must be 1-16 chars [a-z0-9_-]`);
    if (ids.has(t.id)) errors.push(`${n}: duplicate id`);
    ids.add(t.id);
    if (!(Number(t.threshold) > 0)) errors.push(`${n}: threshold must be > 0`);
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
