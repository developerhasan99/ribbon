// Pure: offer settings (what the editor edits) -> what gets published.
//   config   -> discount + shop metafields (functions + theme read it)
//   vars     -> function input variables (customer tags, schedule window)
//   discount -> title / combinations / schedule of the automatic discount
// No I/O; unit-tested in app/tests/offer-settings.test.js.
import { validateConfig } from "./validate-config.js";

export const MAX_GOALS = 5;

export const DEFAULT_DESIGN = {
  barFill: "#1A1A1A", barEmpty: "#CCCCCC", text: "#000000", icon: "#000000",
  background: "", border: "", textSize: "small", spacingY: 10, paddingX: 10, radius: 10,
};

export function defaultSettings(primaryLocale = "en") {
  return {
    progress: "subtotal",
    basis: "before",
    goals: [],
    showHeading: true,
    remaining: { [primaryLocale]: "Spend {amount} more to unlock your next reward" },
    complete: { [primaryLocale]: "You've unlocked every reward!" },
    addLabel: { [primaryLocale]: "Add free gift" },
    guardMessage: "Your free gift no longer applies. Go back to the cart to update it.",
    display: { cartPage: true, sideCart: true, productPage: false },
    design: { ...DEFAULT_DESIGN },
    combinesWith: { order: true, product: true, shipping: true },
    schedule: { mode: "continuous", start: "", end: "" },
    eligibility: { loggedIn: false, tags: [], countries: { mode: "include", codes: [] } },
    autoAdd: true,
    lockGifts: true,
    loadingOverlay: true,
    highestGiftOnly: false,
    widgetOnly: false,
  };
}

export function newGoal(goals, type = "gift") {
  const used = new Set(goals.map((g) => g.id));
  let n = 1;
  while (used.has(`t${n}`)) n++;
  const last = goals.length ? Number(goals[goals.length - 1].threshold) || 0 : 0;
  return {
    id: `t${n}`,
    threshold: last ? last + 100 : 500,
    thresholds: {},
    reward: type === "gift" ? { type, variantId: "" } : { type, valueType: "percentage", value: type === "free_shipping" ? 100 : 10 },
    message: type === "gift" ? "Free gift" : type === "free_shipping" ? "Free shipping" : "Discount",
    label: {},
  };
}

/** Offset of `timeZone` from UTC at `date`, in ms. */
function tzOffset(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - date.getTime();
}

/** "2026-12-24T10:00" in the shop's time zone -> UTC ISO string. */
export function localToUtcIso(local, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local || "");
  if (!m) return null;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const first = asUtc - tzOffset(new Date(asUtc), timeZone || "UTC");
  // Second pass fixes the hour around DST switches.
  return new Date(asUtc - tzOffset(new Date(first), timeZone || "UTC")).toISOString();
}

const pruneMap = (m) => {
  const out = {};
  for (const [k, v] of Object.entries(m || {})) if (v != null && String(v).trim() !== "") out[k] = typeof v === "string" ? v.trim() : v;
  return Object.keys(out).length ? out : undefined;
};
const pruneNumbers = (m) => {
  const out = {};
  for (const [k, v] of Object.entries(m || {})) if (v !== "" && v != null && Number(v) > 0) out[k] = Number(v);
  return Object.keys(out).length ? out : undefined;
};

function goalToTier(g) {
  const r = g.reward || {};
  const reward = r.type === "gift"
    ? { type: "gift", variantId: r.variantId }
    : { type: r.type, valueType: r.valueType === "fixed" ? "fixed" : "percentage", value: Number(r.value) };
  return {
    id: String(g.id || "").trim(),
    threshold: Number(g.threshold),
    thresholds: pruneNumbers(g.thresholds),
    reward,
    message: (g.message || "").trim() || undefined,
    label: pruneMap(g.label),
  };
}

export function buildRuntime(settings, { active, name, timeZone }) {
  const s = { ...defaultSettings(), ...settings };
  const scheduled = s.schedule?.mode === "scheduled";
  const startsAt = scheduled ? localToUtcIso(s.schedule.start, timeZone) : null;
  const endsAt = scheduled ? localToUtcIso(s.schedule.end, timeZone) : null;
  const tags = (s.eligibility?.tags || []).map((t) => String(t).trim()).filter(Boolean);
  const codes = (s.eligibility?.countries?.codes || []).filter(Boolean);

  const config = {
    version: 1,
    enabled: Boolean(active),
    progress: s.progress === "quantity" ? "quantity" : "subtotal",
    basis: s.basis === "after" ? "after" : "before",
    autoAdd: s.autoAdd !== false,
    lockGifts: s.lockGifts !== false,
    loadingOverlay: s.loadingOverlay !== false,
    highestGiftOnly: Boolean(s.highestGiftOnly),
    widgetOnly: Boolean(s.widgetOnly),
    showHeading: s.showHeading !== false,
    remaining: pruneMap(s.remaining),
    complete: pruneMap(s.complete),
    addLabel: pruneMap(s.addLabel),
    guardMessage: (s.guardMessage || "").trim() || undefined,
    display: s.display,
    design: s.design,
    eligibility: { loggedIn: Boolean(s.eligibility?.loggedIn), tags, countries: { mode: s.eligibility?.countries?.mode === "exclude" ? "exclude" : "include", codes } },
    startsAt: startsAt || undefined,
    endsAt: endsAt || undefined,
    tiers: [...(s.goals || [])].map(goalToTier).sort((a, b) => a.threshold - b.threshold),
  };

  const secs = (local) => (local && local.length === 16 ? `${local}:00` : local);
  const vars = {
    tags,
    start: (startsAt && secs(s.schedule.start)) || "2000-01-01T00:00:00",
    end: (endsAt && secs(s.schedule.end)) || "2100-01-01T00:00:00",
  };

  const types = new Set(config.tiers.map((t) => t.reward.type));
  const discount = {
    title: name || "Ribbon offer",
    startsAt: startsAt || new Date().toISOString(),
    endsAt,
    combinesWith: {
      orderDiscounts: s.combinesWith?.order !== false,
      productDiscounts: s.combinesWith?.product !== false,
      shippingDiscounts: s.combinesWith?.shipping !== false,
    },
    discountClasses: [
      ...(types.has("gift") ? ["PRODUCT"] : []),
      ...(types.has("order_discount") ? ["ORDER"] : []),
      ...(types.has("free_shipping") ? ["SHIPPING"] : []),
    ],
  };
  return { config, vars, discount };
}

/** Errors a merchant can fix, in editor language. */
export function validateSettings(settings, { name, timeZone } = {}) {
  const errors = [];
  if (!String(name || "").trim()) errors.push("Give the offer a name.");
  const s = { ...defaultSettings(), ...settings };
  if (!s.goals?.length) errors.push("Add at least one goal.");
  if (s.goals?.length > MAX_GOALS) errors.push(`An offer can have at most ${MAX_GOALS} goals.`);
  s.goals?.forEach((g, i) => {
    const n = `Goal ${i + 1}`;
    if (g.reward?.type === "gift" && !g.reward.variantId) errors.push(`${n}: choose the free gift product.`);
    if (g.reward?.type !== "gift") {
      const v = Number(g.reward?.value);
      if (!(v > 0)) errors.push(`${n}: enter a discount value above 0.`);
      if (g.reward?.valueType !== "fixed" && v > 100) errors.push(`${n}: a percentage can't be more than 100.`);
    }
    if (s.progress === "quantity" && !Number.isInteger(Number(g.threshold))) errors.push(`${n}: item quantity must be a whole number.`);
  });
  if (s.schedule?.mode === "scheduled") {
    const a = localToUtcIso(s.schedule.start, timeZone);
    const b = s.schedule.end ? localToUtcIso(s.schedule.end, timeZone) : null;
    if (!a) errors.push("Schedule: choose a start date and time.");
    if (a && b && b <= a) errors.push("Schedule: the end must be after the start.");
  }
  if (s.eligibility?.countries?.codes?.length && !s.eligibility.countries.codes.every((c) => /^[A-Z]{2}$/.test(c)))
    errors.push("Eligibility: use 2-letter country codes, e.g. SE, DK.");
  if (errors.length) return errors;
  // Contract checks on the exact JSON the functions will read.
  return validateConfig(buildRuntime(s, { active: true, name, timeZone }).config);
}
