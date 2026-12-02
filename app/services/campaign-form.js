// Pure: campaign form fields -> config JSON (validated later by validateConfig).
// Field names:
//   enabled, autoAdd                       "on" when checked
//   remaining.<loc>, complete.<loc>, addLabel.<loc>, guardMessage
//   order                                   comma-separated row keys, in display order
//   tier.<row>.id | threshold | type | variantId | message
//   tier.<row>.label.<loc>                  per-locale label
//   tier.<row>.cur.<CUR>                    pinned threshold per currency (blank = convert)

export function configFromForm(form) {
  const f = form instanceof Map ? form : new Map(form);
  const get = (k) => String(f.get(k) ?? "").trim();
  const byPrefix = (prefix) => {
    const out = {};
    for (const [k, v] of f) if (k.startsWith(prefix) && String(v).trim()) out[k.slice(prefix.length)] = String(v).trim();
    return Object.keys(out).length ? out : undefined;
  };

  const tiers = get("order").split(",").filter(Boolean).map((row) => {
    const p = `tier.${row}.`;
    const type = get(p + "type");
    const pinned = byPrefix(p + "cur.");
    const tier = {
      id: get(p + "id"),
      threshold: Number(get(p + "threshold")),
      reward: type === "gift" ? { type, variantId: get(p + "variantId") } : { type },
      message: get(p + "message") || undefined,
      label: byPrefix(p + "label."),
    };
    if (pinned) tier.thresholds = Object.fromEntries(Object.entries(pinned).map(([c, v]) => [c, Number(v)]));
    return tier;
  });

  return {
    version: 1,
    enabled: f.get("enabled") === "on",
    autoAdd: f.get("autoAdd") === "on",
    remaining: byPrefix("remaining."),
    complete: byPrefix("complete."),
    addLabel: byPrefix("addLabel."),
    guardMessage: get("guardMessage") || undefined,
    tiers,
  };
}
