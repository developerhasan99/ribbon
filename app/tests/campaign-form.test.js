import { test } from "node:test";
import assert from "node:assert/strict";
import { configFromForm } from "../services/campaign-form.js";
import { validateConfig } from "../services/validate-config.js";

test("form fields -> valid config", () => {
  const c = configFromForm([
    ["enabled", "on"], ["remaining.sv", "Handla för {amount} till"], ["remaining.da", ""], ["guardMessage", "Nej"],
    ["order", "b,a"],
    ["tier.a.id", "t1"], ["tier.a.threshold", "600"], ["tier.a.type", "gift"],
    ["tier.a.variantId", "gid://shopify/ProductVariant/1"], ["tier.a.message", "FREEGIFT3"],
    ["tier.a.label.sv", "{amount} och få en doft"], ["tier.a.cur.DKK", "444"], ["tier.a.cur.EUR", ""],
    ["tier.b.id", "t2"], ["tier.b.threshold", "650"], ["tier.b.type", "free_shipping"], ["tier.b.variantId", ""],
  ]);
  assert.equal(c.enabled, true);
  assert.equal(c.autoAdd, false);
  assert.deepEqual(c.remaining, { sv: "Handla för {amount} till" });
  assert.deepEqual(c.tiers.map((t) => t.id), ["t2", "t1"]);
  assert.deepEqual(c.tiers[1].thresholds, { DKK: 444 });
  assert.deepEqual(c.tiers[0].reward, { type: "free_shipping" });
  assert.deepEqual(validateConfig(c), []);
});

test("validation catches bad tiers", () => {
  const c = configFromForm([["order", "a,b"], ["tier.a.id", "t1"], ["tier.a.threshold", "0"], ["tier.a.type", "gift"],
    ["tier.b.id", "t1"], ["tier.b.threshold", "10"], ["tier.b.type", "free_shipping"]]);
  const e = validateConfig(c).join("|");
  assert.match(e, /threshold must be > 0/);
  assert.match(e, /ProductVariant/);
  assert.match(e, /duplicate id/);
});
