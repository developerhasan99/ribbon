// Smoke test for theme/assets/ribbon.js against a fake Ajax Cart API.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const SRC = fs.readFileSync(path.join(__dirname, "../assets/ribbon.js"), "utf8");
const GIFT = 51115135926342;
const CONFIG = {
  version: 1, enabled: true,
  remaining: { da: "{amount} til næste gave" },
  tiers: [
    { id: "t1", threshold: 444, reward: { type: "gift", variantId: "gid://shopify/ProductVariant/" + GIFT }, label: { da: "Køb for {amount} og få en 50 ml mystisk parfume!" } },
    { id: "t2", threshold: 485, reward: { type: "free_shipping" }, label: { da: "Køb for {amount} og få gratis fragt" } },
    { id: "t3", threshold: 485, reward: { type: "gift", variantId: "gid://shopify/ProductVariant/" + GIFT }, label: { da: "Køb for {amount} og få en 50 ml mystisk parfume!" } },
  ],
};

function boot(items, { soldOut = false, config = CONFIG } = {}) {
  let cart = { currency: "DKK", items };
  let nextKey = 1; const calls = [];
  const fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push(url.replace("/", "") + (body ? " " + JSON.stringify(body) : ""));
    const ok = (j) => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(j)) });
    if (url.endsWith("cart.js")) return ok(cart);
    if (url.endsWith("cart/update.js")) {
      cart.items = cart.items.flatMap((i) => (i.key in body.updates ? (body.updates[i.key] ? [{ ...i, quantity: body.updates[i.key] }] : []) : [i]));
      return ok(cart);
    }
    if (url.endsWith("cart/add.js")) {
      if (soldOut) return { ok: false, status: 422, json: async () => ({}) };
      body.items.forEach((it) => cart.items.push({ key: "k" + nextKey++, variant_id: it.id, quantity: it.quantity, original_line_price: 17499 * it.quantity, properties: it.properties }));
      return ok(cart);
    }
    throw new Error("unexpected " + url);
  };
  const bars = [{ innerHTML: "" }];
  const events = [];
  const document = {
    getElementById: (id) => (id === "ribbon-config" ? { textContent: JSON.stringify(config) } : null),
    querySelectorAll: () => bars,
    dispatchEvent: (e) => events.push(e),
  };
  const window = { RibbonContext: { locale: "da", currency: "DKK", rate: 1, routes: { root: "/" } } };
  vm.runInNewContext(SRC, { window, document, fetch, console, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o.detail; } }, Intl, Promise });
  return { Ribbon: window.Ribbon, get cart() { return cart; }, calls, bars, events };
}

const product = (cents) => ({ key: "p", variant_id: 1, quantity: 1, original_line_price: cents, properties: {} });
const gift = (key, tier, qty = 1) => ({ key, variant_id: GIFT, quantity: qty, original_line_price: 17499 * qty, properties: { _ribbon_gift: tier } });
const settle = (h) => h.Ribbon.sync().then(() => h.Ribbon.sync());

test("adds both gifts when all tiers unlocked, then is idempotent", async () => {
  const h = boot([product(50000)]);
  await settle(h);
  assert.deepEqual(h.cart.items.filter((i) => i.properties._ribbon_gift).map((i) => i.properties._ribbon_gift), ["t1", "t3"]);
  const before = h.calls.length;
  await h.Ribbon.sync();
  assert.equal(h.calls.filter((c, i) => i >= before && c.startsWith("cart/")).length, 0, "no writes when already correct");
  assert.match(h.bars[0].innerHTML, /width:100\.00%/);
  assert.ok(h.events.length >= 1);
});

test("removes gift when cart drops below threshold", async () => {
  const h = boot([product(40000), gift("g1", "t1")]);
  await settle(h);
  assert.equal(h.cart.items.length, 1);
  assert.match(h.bars[0].innerHTML, /44\skr\./); // 444 - 400 = 44 kr. remaining (Intl uses a no-break space)
});

test("clamps gift quantity to 1 and removes duplicates", async () => {
  const h = boot([product(45000), gift("g1", "t1", 3), gift("g2", "t1")]);
  await settle(h);
  const gifts = h.cart.items.filter((i) => i.properties._ribbon_gift);
  assert.deepEqual(gifts.map((g) => [g.key, g.quantity]), [["g1", 1]]);
});

test("gift price never counts toward the threshold", async () => {
  const h = boot([product(30000), gift("g1", "t1")]); // 300 + 174.99 gift
  await settle(h);
  assert.equal(h.cart.items.length, 1);
});

test("sold-out gift: no retry loop", async () => {
  const h = boot([product(45000)], { soldOut: true });
  await settle(h);
  assert.equal(h.calls.filter((c) => c.startsWith("cart/add.js")).length, 1);
});

test("concurrent sync calls are serialized", async () => {
  const h = boot([product(45000)]);
  await Promise.all([h.Ribbon.sync(), h.Ribbon.sync(), h.Ribbon.sync()]);
  assert.equal(h.cart.items.filter((i) => i.properties._ribbon_gift).length, 1);
});

test("manual mode: no auto-add, shows add button, addGift adds exactly one", async () => {
  const h = boot([product(45000)], { config: { ...CONFIG, autoAdd: false, addLabel: { da: "Tilføj gave" } } });
  await settle(h);
  assert.equal(h.calls.filter((c) => c.startsWith("cart/add.js")).length, 0);
  assert.match(h.bars[0].innerHTML, /data-ribbon-add="t1"[^>]*>Tilføj gave/);
  await h.Ribbon.addGift("t1");
  await settle(h);
  assert.deepEqual(h.cart.items.filter((i) => i.properties._ribbon_gift).map((i) => [i.properties._ribbon_gift, i.quantity]), [["t1", 1]]);
  assert.doesNotMatch(h.bars[0].innerHTML, /data-ribbon-add="t1"/);
});

test("manual mode still removes gifts that are no longer earned", async () => {
  const h = boot([product(40000), gift("g1", "t1")], { config: { ...CONFIG, autoAdd: false } });
  await settle(h);
  assert.equal(h.cart.items.length, 1);
});
