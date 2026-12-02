// Display helpers shared by the admin pages (client + server safe).

export function formatMoney(amount, currency, { decimals = 0 } = {}) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency || "USD",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number(amount) || 0);
  } catch {
    return `${Number(amount || 0).toFixed(decimals)} ${currency}`;
  }
}

export const formatPercent = (n, digits = 1) => `${((Number(n) || 0) * 100).toFixed(digits)}%`;

export const formatNumber = (n) => new Intl.NumberFormat().format(Number(n) || 0);

export const REWARD_LABEL = {
  gift: "Free gift",
  free_shipping: "Shipping discount",
  order_discount: "Order discount",
};

/** "3 goals · 2 free gifts, shipping discount" */
export function goalSummary(settings) {
  const goals = settings?.goals || [];
  if (!goals.length) return "No goals yet";
  const counts = {};
  for (const g of goals) counts[g.reward?.type] = (counts[g.reward?.type] || 0) + 1;
  const parts = [];
  if (counts.gift) parts.push(counts.gift === 1 ? "1 free gift" : `${counts.gift} free gifts`);
  if (counts.free_shipping) parts.push("shipping discount");
  if (counts.order_discount) parts.push(counts.order_discount === 1 ? "order discount" : `${counts.order_discount} order discounts`);
  return `${goals.length} ${goals.length === 1 ? "goal" : "goals"} · ${parts.join(", ")}`;
}
