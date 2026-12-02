import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRuntime, defaultSettings, localToUtcIso, newGoal, validateSettings } from "../services/offer-settings.js";

const GIFT = "gid://shopify/ProductVariant/51115135926342";
const tryscent = () => ({
  ...defaultSettings("sv"),
  goals: [
    { ...newGoal([], "free_shipping"), id: "t2", threshold: 650, message: "SHIPPING2", label: { sv: "{{CURRENCY}}{{MIN_AMOUNT}} och få gratis frakt", en: "" } },
    { id: "t3", threshold: 890, thresholds: { DKK: "", EUR: "80" }, reward: { type: "gift", variantId: GIFT }, message: "FREEGIFT4", label: {} },
    { id: "t1", threshold: 600, thresholds: {}, reward: { type: "gift", variantId: GIFT }, message: "FREEGIFT3", label: {} },
  ],
});

test("TryScent Days -> sorted tiers, pruned maps, all discount classes", () => {
  const { config, vars, discount } = buildRuntime(tryscent(), { active: true, name: "TryScent Days", timeZone: "Europe/Stockholm" });
  assert.deepEqual(config.tiers.map((t) => t.id), ["t1", "t2", "t3"]);
  assert.deepEqual(config.tiers[1].reward, { type: "free_shipping", valueType: "percentage", value: 100 });
  assert.deepEqual(config.tiers[2].thresholds, { EUR: 80 });
  assert.deepEqual(config.tiers[1].label, { sv: "{{CURRENCY}}{{MIN_AMOUNT}} och få gratis frakt" });
  assert.equal(config.enabled, true);
  assert.deepEqual(vars, { tags: [], start: "2000-01-01T00:00:00", end: "2100-01-01T00:00:00" });
  assert.deepEqual(discount.discountClasses, ["PRODUCT", "SHIPPING"]);
  assert.equal(discount.title, "TryScent Days");
  assert.deepEqual(validateSettings(tryscent(), { name: "TryScent Days" }), []);
});

test("schedule: shop-local times become UTC for the discount and stay local for the function", () => {
  const s = { ...tryscent(), schedule: { mode: "scheduled", start: "2026-12-24T10:00", end: "2026-07-01T10:00" } };
  assert.match(validateSettings(s, { name: "x", timeZone: "Europe/Stockholm" }).join(), /end must be after/);
  s.schedule.end = "2027-07-01T10:00";
  const { config, vars, discount } = buildRuntime(s, { active: true, name: "x", timeZone: "Europe/Stockholm" });
  assert.equal(config.startsAt, "2026-12-24T09:00:00.000Z"); // CET = UTC+1
  assert.equal(config.endsAt, "2027-07-01T08:00:00.000Z");   // CEST = UTC+2
  assert.equal(discount.startsAt, config.startsAt);
  assert.deepEqual([vars.start, vars.end], ["2026-12-24T10:00:00", "2027-07-01T10:00:00"]);
  assert.equal(localToUtcIso("2026-03-29T03:30", "Europe/Stockholm"), "2026-03-29T01:30:00.000Z"); // DST day
});

test("eligibility + order discount are carried through", () => {
  const s = { ...tryscent(), eligibility: { loggedIn: true, tags: [" VIP ", ""], countries: { mode: "exclude", codes: ["DK"] } } };
  s.goals.push({ ...newGoal(s.goals, "order_discount"), threshold: 1200 });
  const { config, vars, discount } = buildRuntime(s, { active: false, name: "x" });
  assert.equal(config.enabled, false);
  assert.deepEqual(config.eligibility, { loggedIn: true, tags: ["VIP"], countries: { mode: "exclude", codes: ["DK"] } });
  assert.deepEqual(vars.tags, ["VIP"]);
  assert.deepEqual(discount.discountClasses, ["PRODUCT", "ORDER", "SHIPPING"]);
});

test("validation speaks the merchant's language", () => {
  const s = { ...defaultSettings(), goals: [{ ...newGoal([], "gift") }, { ...newGoal([], "order_discount"), id: "t2", reward: { type: "order_discount", valueType: "percentage", value: 150 } }] };
  const e = validateSettings(s, { name: "" }).join("|");
  assert.match(e, /Give the offer a name/);
  assert.match(e, /Goal 1: choose the free gift product/);
  assert.match(e, /Goal 2: a percentage can't be more than 100/);
  assert.match(validateSettings(defaultSettings(), { name: "x" }).join(), /Add at least one goal/);
});
