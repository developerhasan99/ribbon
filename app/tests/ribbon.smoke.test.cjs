// Smoke test for extensions/ribbon-theme/assets/ribbon.js against a fake Ajax Cart API.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const SRC = fs.readFileSync(path.join(__dirname, "../../extensions/ribbon-theme/assets/ribbon.js"), "utf8");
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

function boot(items, { soldOut = false, config = CONFIG, context = {}, watch = false, dom = [], section = null, prevent = false, hosts = [], overlay = false } = {}) {
  let cart = { currency: "DKK", items };
  let nextKey = 1; const calls = [];
  const fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push(url.replace("/", "") + (body ? " " + JSON.stringify(body) : ""));
    const ok = (j) => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(j)) });
    if (url.endsWith("cart.js")) return ok(cart);
    if (url.includes("?sections=")) return ok({ "cart-drawer": "<div>fresh</div>" });
    if (url.endsWith("cart/update.js")) {
      if (body.attributes) cart.attributes = { ...cart.attributes, ...body.attributes };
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
  // overlay: the bar sits in a visible drawer box; record overlays added to / removed from <body>.
  const shown = [], body = { live: [], appendChild(el) { el.parentNode = body; body.live.push(el); shown.push(el); },
    removeChild(el) { body.live = body.live.filter((x) => x !== el); } };
  if (overlay) bars[0].closest = () => ({ getBoundingClientRect: () => ({ top: 0, left: 0, width: 400, height: 800 }), setAttribute() {}, removeAttribute() {} });
  const events = [];
  const document = {
    getElementById: (id) => (id === "ribbon-config" ? { textContent: JSON.stringify(config) } : section && id === section.id ? section : null),
    // dom: fake cart controls [{ key, tagName }] found by their row's data-key.
    querySelectorAll: (sel) => sel === "[data-ribbon-bar]" ? bars
      : sel.startsWith(".shopify-section") ? (section ? [section] : [])
      : sel === "cart-drawer-items,cart-items" ? hosts
      : sel === "[data-ribbon-locked]" ? dom.filter((e) => e.locked)
      : dom.filter((e) => sel.includes(`[data-key="${e.key}"]`)).map((e) => ({ closest: (s) => (s === "[data-ribbon-bar]" ? null : { closest: () => null, querySelector: () => null, querySelectorAll: () => [e] }) })),
    dispatchEvent: (e) => { events.push(e); return !prevent; },
    body: overlay ? body : undefined,
    createElement: () => ({ style: { setProperty() {} }, setAttribute() {} }),
  };
  const window = { RibbonContext: { locale: "da", currency: "DKK", rate: 1, routes: { root: "/" }, ...context } };
  if (watch) window.fetch = fetch; // theme's fetch, wrapped by ribbon.js
  if (section) {
    window.location = { pathname: "/products/x" };
    // The server's fresh copy of the section: same <cart-drawer> wrapper, new contents.
    window.DOMParser = class { parseFromString() { return { getElementById: () => ({ children: [{ tagName: "CART-DRAWER", innerHTML: "new items" }] }) }; } };
  }
  vm.runInNewContext(SRC, { window, document, fetch, console, setTimeout, clearTimeout, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o.detail; } }, Intl, Promise });
  return { Ribbon: window.Ribbon, window, shown, body, get cart() { return cart; }, calls, bars, events };
}

const product = (cents) => ({ key: "p", variant_id: 1, quantity: 1, original_line_price: cents, properties: {} });
const gift = (key, tier, qty = 1) => ({ key, variant_id: GIFT, quantity: qty, original_line_price: 17499 * qty, properties: { _ribbon_gift: tier } });
const settle = (h) => h.Ribbon.sync().then(() => h.Ribbon.sync());

test("adds both gifts when all tiers unlocked, then is idempotent", async () => {
  const h = boot([product(50000)]);
  await settle(h);
  assert.deepEqual(h.cart.items.filter((i) => i.properties._ribbon_gift).map((i) => i.properties._ribbon_gift), ["t1", "t3"]);
  assert.equal(h.cart.attributes._ribbon, "1"); // analytics marker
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

const giftsOf = (h) => h.cart.items.filter((i) => i.properties._ribbon_gift).map((i) => i.properties._ribbon_gift);

test("after-discount basis: line and order discounts from other offers count, Ribbon's own order discount doesn't", async () => {
  const cfg = { ...CONFIG, basis: "after", tiers: [CONFIG.tiers[0], { id: "od", threshold: 9999, message: "Ribbon 10%", reward: { type: "order_discount", value: 10 } }] };
  // 600 kr. before discounts, 30% product sale → 420 < 444: no gift.
  const sale = { ...product(60000), final_line_price: 42000 };
  const h = boot([sale], { config: cfg });
  await settle(h);
  assert.deepEqual(giftsOf(h), []);
  // 600 kr., 30% order-level discount (180 kr.) → 420: no gift.
  const h2 = boot([product(60000)], { config: cfg });
  h2.cart.cart_level_discount_applications = [{ title: "SALE30", total_allocated_amount: 18000 }];
  await settle(h2);
  assert.deepEqual(giftsOf(h2), []);
  // 700 kr. − 30% = 490 ≥ 444: gift added; Ribbon's own order discount is ignored.
  const h3 = boot([{ ...product(70000), final_line_price: 49000 }], { config: cfg });
  h3.cart.cart_level_discount_applications = [{ title: "Ribbon 10%", total_allocated_amount: 4900 }];
  await settle(h3);
  assert.deepEqual(giftsOf(h3), ["t1"]);
  // Same carts with basis "before" (default): 600 kr. unlocks.
  const h4 = boot([sale]);
  await settle(h4);
  assert.ok(giftsOf(h4).includes("t1"));
});

test("quantity progress: gifts unlock by item count", async () => {
  const cfg = { ...CONFIG, progress: "quantity", tiers: [{ id: "q", threshold: 3, reward: CONFIG.tiers[0].reward, label: { da: "Køb {amount} stk" } }] };
  const two = { ...product(1000), quantity: 2 };
  const h = boot([two], { config: cfg });
  await settle(h);
  assert.deepEqual(giftsOf(h), []);
  assert.match(h.bars[0].innerHTML, /Køb 3 stk/);
  const h3 = boot([{ ...two, quantity: 3 }], { config: cfg });
  await settle(h3);
  assert.deepEqual(giftsOf(h3), ["q"]);
});

test("highest gift only: only the top unlocked gift is added", async () => {
  const h = boot([product(50000)], { config: { ...CONFIG, highestGiftOnly: true } });
  await settle(h);
  assert.deepEqual(giftsOf(h), ["t3"]);
});

test("ineligible customer: no gift, bar hidden", async () => {
  const h = boot([product(50000)], { config: { ...CONFIG, eligibility: { loggedIn: true } }, context: { customer: { loggedIn: false } } });
  await settle(h);
  assert.deepEqual(giftsOf(h), []);
  assert.equal(h.bars[0].innerHTML, "");
  const vip = boot([product(50000)], { config: { ...CONFIG, eligibility: { tags: ["VIP"] } }, context: { customer: { loggedIn: true, tags: ["vip"] } } });
  await settle(vip);
  assert.deepEqual(giftsOf(vip), ["t1", "t3"]);
});

test("schedule: before start nothing happens", async () => {
  const h = boot([product(50000)], { config: { ...CONFIG, startsAt: new Date(Date.now() + 864e5).toISOString() } });
  await settle(h);
  assert.deepEqual(giftsOf(h), []);
});

test("{{MIN_AMOUNT}} / {{CURRENCY}} placeholders render", async () => {
  const cfg = { ...CONFIG, tiers: [{ ...CONFIG.tiers[1], label: { da: "Køb for {{MIN_AMOUNT}} {{CURRENCY}} og få gratis fragt" } }] };
  const h = boot([product(10000)], { config: cfg });
  await settle(h);
  assert.match(h.bars[0].innerHTML, /Køb for 485\skr\. og få gratis fragt/);
});

test("currency placeholders: symbol placed per locale, EUR not shown as a code", async () => {
  const label = (t) => ({ ...CONFIG, tiers: [{ ...CONFIG.tiers[1], threshold: 65.4, label: { fi: t, en: t } }] });
  const render = async (t, locale) => {
    const h = boot([{ ...product(1000) }], { config: label(t), context: { locale, currency: "EUR" } });
    h.cart.currency = "EUR";
    await settle(h);
    return h.bars[0].innerHTML;
  };
  assert.match(await render("Yli {{MIN_AMOUNT}} {{CURRENCY}} tilauksiin", "fi"), /Yli 65,40\s€ tilauksiin/);
  assert.match(await render("Over {amount}!", "en"), /Over €65\.40!/);
  assert.match(await render("{{CURRENCY}}{{MIN_AMOUNT}} and up", "en"), /€65\.40 and up/);
  assert.match(await render("Symbol {{CURRENCY}}, number {{MIN_AMOUNT}}", "fi"), /Symbol €, number 65,40/);
});

test("preview mode (admin editor): renders posted config, never calls the cart API", () => {
  const calls = [];
  const bars = [{ innerHTML: "", getAttribute: () => "drawer", setAttribute() {} }];
  let onMessage;
  const window = { RibbonContext: { preview: true, locale: "sv", currency: "SEK", rate: 1 }, addEventListener: (t, f) => { if (t === "message") onMessage = f; } };
  const document = { getElementById: () => null, querySelectorAll: () => bars, addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(SRC, { window, document, fetch: (u) => { calls.push(u); throw new Error("no network in preview"); }, console, Intl, Promise, Date });
  const config = { ...CONFIG, design: { barFill: "#ff0000" }, tiers: [{ ...CONFIG.tiers[0], label: { sv: "Köp för {amount}" } }] };
  onMessage({ data: { type: "ribbon:preview", config, cart: { currency: "SEK", items: [{ key: "p", quantity: 1, original_line_price: 50000, properties: {} }] } } });
  assert.match(bars[0].innerHTML, /Köp för 444\skr/);
  assert.match(bars[0].innerHTML, /width:100\.00%/);
  assert.equal(calls.length, 0);
});

test("theme cart writes are detected: gift added without the theme calling sync()", async () => {
  const h = boot([], { watch: true });
  await h.Ribbon.sync();
  h.cart.items.push(product(50000)); // the theme's add lands in the cart...
  await h.window.fetch("/cart/add.js", { method: "POST", body: JSON.stringify({ items: [] }) }).catch(() => {});
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(h.cart.items.filter((i) => i.properties._ribbon_gift).map((i) => i.properties._ribbon_gift), ["t1", "t3"]);
  const n = h.calls.length;
  await h.window.fetch("/cart.js"); // reads are ignored
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.calls.length, n + 1);
});

const control = (key, tagName) => ({ key, tagName, readOnly: false, disabled: false, locked: false,
  setAttribute() { this.locked = true; }, removeAttribute() { this.locked = false; } });

test("gift rows: quantity + remove controls hidden, other rows untouched; lockGifts:false leaves them", async () => {
  const qty = control("g1", "INPUT"), remove = control("g1", "CART-REMOVE-BUTTON"), other = control("p", "INPUT");
  const h = boot([product(50000), gift("g1", "t1")], { dom: [qty, remove, other] });
  await h.Ribbon.sync();
  assert.deepEqual([qty.locked, remove.locked, other.locked], [true, true, false]);

  const off = control("g1", "BUTTON");
  const h2 = boot([product(50000), gift("g1", "t1")], { dom: [off], config: { ...CONFIG, lockGifts: false } });
  await h2.Ribbon.sync();
  assert.equal(off.locked, false);
});

const drawerSection = () => ({ id: "shopify-section-cart-drawer", querySelector: () => ({}),
  children: [{ tagName: "CART-DRAWER", className: "drawer active", innerHTML: "old items" }] });

test("after adding a gift, the drawer section is re-rendered and stays open", async () => {
  const section = drawerSection();
  const h = boot([product(50000)], { section });
  await h.Ribbon.sync();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(h.calls.includes("products/x?sections=cart-drawer"));
  assert.deepEqual([section.children[0].innerHTML, section.children[0].className], ["new items", "drawer active"]);
});

test("theme listener calling preventDefault() skips Ribbon's refresh", async () => {
  const section = drawerSection();
  const h = boot([product(50000)], { section, prevent: true });
  await h.Ribbon.sync();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.calls.some((c) => c.includes("?sections=")), false);
  assert.equal(section.children[0].innerHTML, "old items");
});

test("Dawn-style theme: Ribbon calls the drawer's own onCartUpdate() instead of swapping sections", async () => {
  let refreshed = 0;
  const section = drawerSection();
  const h = boot([product(50000)], { section, hosts: [{ onCartUpdate: () => { refreshed++; return Promise.resolve(); } }] });
  await h.Ribbon.sync();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(refreshed, 1);
  assert.equal(h.calls.some((c) => c.includes("?sections=")), false);
});

test("loading overlay covers the drawer while a gift is added, then goes away; off when disabled", async () => {
  const h = boot([product(50000)], { overlay: true });
  await h.Ribbon.sync();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.shown.length, 1, "shown once for the whole update");
  assert.equal(h.body.live.length, 0, "removed after the cart redraw");

  const idle = boot([product(50000), gift("g1", "t1"), gift("g3", "t3")], { overlay: true });
  await idle.Ribbon.sync();
  assert.equal(idle.shown.length, 0, "nothing to change: no overlay");

  const off = boot([product(50000)], { overlay: true, config: { ...CONFIG, loadingOverlay: false } });
  await off.Ribbon.sync();
  assert.equal(off.shown.length, 0);
});
