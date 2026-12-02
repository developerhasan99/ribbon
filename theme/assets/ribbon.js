/*!
 * Ribbon — cart progress bar + automatic free gifts.
 * No dependencies. Exposes window.Ribbon = { sync, render, plan }.
 *
 * Contract with the theme (see theme/INSTALL.md):
 *   - After ANY cart change the theme makes, call:  window.Ribbon.sync()
 *   - When Ribbon itself changes the cart it dispatches `ribbon:cart-updated`
 *     on document (detail.cart = fresh /cart.js) — re-render the drawer then.
 *
 * The discount function is the source of truth for pricing. This script only
 * keeps the cart tidy and shows progress; if it fails, nobody gets a free
 * product they didn't earn.
 *
 * Rule logic mirrors extensions/ribbon-discount/src/rules.js — keep in sync.
 */
(function () {
  "use strict";
  if (window.Ribbon) return; // snippet may be rendered twice (drawer + page)

  var GIFT_ATTR = "_ribbon_gift";
  var ctx = window.RibbonContext || {};
  var root = (ctx.routes && ctx.routes.root) || "/";
  if (root.slice(-1) !== "/") root += "/";

  function readJSON(id) {
    var el = document.getElementById(id);
    if (!el) return null;
    try { return JSON.parse(el.textContent); } catch (e) { return null; }
  }

  var config = readJSON("ribbon-config");
  if (!config || config.version !== 1 || config.enabled === false || !Array.isArray(config.tiers)) {
    window.Ribbon = { sync: function () { return Promise.resolve(); }, render: function () {}, plan: function () { return null; } };
    return;
  }

  // ---- rule engine (mirror of rules.js) ----------------------------------
  function thresholdCents(tier, currency, rate) {
    var pinned = tier.thresholds && tier.thresholds[currency];
    var major = pinned != null ? Number(pinned) : Number(tier.threshold) * Number(rate || 1);
    return Math.round(major * 100);
  }
  function numericId(gid) { return Number(String(gid || "").split("/").pop()); }
  function giftTierOf(item) { return (item.properties && item.properties[GIFT_ATTR]) || null; }

  function qualifyingCents(cart) {
    var t = 0;
    cart.items.forEach(function (i) { if (!giftTierOf(i)) t += i.original_line_price; });
    return t;
  }

  function currencyOf(cart) { return cart.currency || ctx.currency; }

  function unlocked(cart) {
    var cur = currencyOf(cart), sub = qualifyingCents(cart);
    return config.tiers.filter(function (t) { return sub >= thresholdCents(t, cur, ctx.rate); });
  }

  /** Compute the cart changes needed. Pure: returns { updates, adds }. */
  function plan(cart) {
    var open = {};
    unlocked(cart).forEach(function (t) {
      if (t.reward && t.reward.type === "gift" && !unavailable[t.id]) open[t.id] = t;
    });
    var seen = {}, updates = {}, adds = [], hasUpdates = false;

    cart.items.forEach(function (item) {
      var tierId = giftTierOf(item);
      if (!tierId) return;
      var tier = open[tierId];
      var valid = tier && !seen[tierId] && item.variant_id === numericId(tier.reward.variantId);
      if (!valid) { updates[item.key] = 0; hasUpdates = true; return; }
      seen[tierId] = true;
      if (item.quantity !== 1) { updates[item.key] = 1; hasUpdates = true; }
    });

    Object.keys(open).forEach(function (id) {
      if (seen[id] || config.autoAdd === false) return; // manual mode: customer adds via the bar button
      var p = {}; p[GIFT_ATTR] = id;
      adds.push({ id: numericId(open[id].reward.variantId), quantity: 1, properties: p });
    });

    return { updates: hasUpdates ? updates : null, adds: adds };
  }

  // ---- cart I/O -----------------------------------------------------------
  function api(path, body) {
    return fetch(root + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    }).then(function (r) {
      if (!r.ok) { var e = new Error("Ribbon: " + path + " " + r.status); e.status = r.status; throw e; }
      return r.json();
    });
  }

  var unavailable = {}; // tier ids whose gift can't be added (sold out) — per page view
  var running = null, queued = false;

  function sync(cartArg) {
    if (running) { queued = true; return running; }
    running = doSync(cartArg)
      .catch(function (e) { if (window.console) console.warn(e); })
      .then(function () {
        running = null;
        if (queued) { queued = false; return sync(); }
      });
    return running;
  }

  /** Manual mode: add the gift for one unlocked tier, then reconcile. */
  function addGift(tierId) {
    var tier = config.tiers.filter(function (t) { return t.id === tierId; })[0];
    if (!tier || !tier.reward || tier.reward.type !== "gift") return Promise.resolve();
    var p = {}; p[GIFT_ATTR] = tierId;
    return api("cart/add.js", { items: [{ id: numericId(tier.reward.variantId), quantity: 1, properties: p }] })
      .catch(function (e) { if (e.status === 422) unavailable[tierId] = true; else throw e; })
      .then(function () { return api("cart.js"); })
      .then(function (cart) {
        document.dispatchEvent(new CustomEvent("ribbon:cart-updated", { detail: { cart: cart } }));
        return sync(cart);
      })
      .catch(function (e) { if (window.console) console.warn(e); });
  }

  function doSync(cartArg) {
    var changed = false;
    function pass(n, cart) {
      var p = plan(cart);
      if (!p.updates && p.adds.length === 0) return Promise.resolve(cart);
      if (n >= 2) return Promise.resolve(cart); // never loop
      changed = true;
      var chain = Promise.resolve();
      if (p.updates) chain = chain.then(function () { return api("cart/update.js", { updates: p.updates }); });
      p.adds.forEach(function (item) {
        chain = chain.then(function () {
          return api("cart/add.js", { items: [item] }).catch(function (e) {
            if (e.status === 422) { // sold out / unavailable: stop retrying this tier
              unavailable[item.properties[GIFT_ATTR]] = true;
            } else { throw e; }
          });
        });
      });
      return chain.then(function () { return api("cart.js"); }).then(function (c) { return pass(n + 1, c); });
    }
    var start = cartArg && cartArg.items ? Promise.resolve(cartArg) : api("cart.js");
    return start.then(function (c) { return pass(0, c); }).then(function (cart) {
      render(cart);
      if (changed) document.dispatchEvent(new CustomEvent("ribbon:cart-updated", { detail: { cart: cart } }));
      return cart;
    });
  }

  // ---- rendering ----------------------------------------------------------
  function t(map) {
    if (!map) return "";
    if (typeof map === "string") return map;
    var loc = ctx.locale || "en";
    return map[loc] || map[loc.split("-")[0]] || map.en || map[Object.keys(map)[0]] || "";
  }
  function money(cents, currency) {
    try {
      return new Intl.NumberFormat(ctx.locale || undefined, {
        style: "currency", currency: currency,
        minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2,
      }).format(cents / 100);
    } catch (e) { return (cents / 100).toFixed(2) + " " + currency; }
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /** Fill %: dots sit at column centres; interpolate between neighbours. */
  function fillPercent(sub, ths) {
    var n = ths.length, prevT = 0, prevX = 0;
    for (var i = 0; i < n; i++) {
      var x = ((i + 0.5) / n) * 100;
      if (sub < ths[i]) {
        var span = ths[i] - prevT;
        return prevX + (span > 0 ? ((sub - prevT) / span) * (x - prevX) : 0);
      }
      prevT = ths[i]; prevX = x;
    }
    return 100;
  }

  function render(cart) {
    var nodes = document.querySelectorAll("[data-ribbon-bar]");
    if (!nodes.length || !cart) return;
    var cur = currencyOf(cart), sub = qualifyingCents(cart);
    var ths = config.tiers.map(function (tier) { return thresholdCents(tier, cur, ctx.rate); });
    var next = -1;
    for (var i = 0; i < ths.length; i++) if (sub < ths[i]) { next = i; break; }

    var html = "";
    if (next >= 0 && config.remaining) {
      html += '<p class="ribbon__remaining">' +
        esc(t(config.remaining).replace("{amount}", money(ths[next] - sub, cur))) + "</p>";
    } else if (next < 0 && config.complete) {
      html += '<p class="ribbon__remaining">' + esc(t(config.complete)) + "</p>";
    }
    html += '<div class="ribbon__track"><div class="ribbon__fill" style="width:' +
      fillPercent(sub, ths).toFixed(2) + '%"></div></div><div class="ribbon__steps">';
    var inCart = {};
    cart.items.forEach(function (i) { var g = giftTierOf(i); if (g) inCart[g] = true; });
    config.tiers.forEach(function (tier, idx) {
      var done = sub >= ths[idx];
      var canAdd = done && config.autoAdd === false && tier.reward && tier.reward.type === "gift" &&
        !inCart[tier.id] && !unavailable[tier.id];
      html += '<div class="ribbon__step' + (done ? " is-done" : "") + '">' +
        '<span class="ribbon__dot" aria-hidden="true"></span>' +
        '<span class="ribbon__label">' + esc(t(tier.label).replace("{amount}", money(ths[idx], cur))) +
        (done ? '<span class="visually-hidden"> ✓</span>' : "") + "</span>" +
        (canAdd ? '<button type="button" class="ribbon__add" data-ribbon-add="' + esc(tier.id) + '">' +
          esc(t(config.addLabel) || "+") + "</button>" : "") + "</div>";
    });
    html += "</div>";
    for (var k = 0; k < nodes.length; k++) nodes[k].innerHTML = html;
  }

  window.Ribbon = { sync: sync, render: render, plan: plan, addGift: addGift, version: "1.1.0" };

  if (document.addEventListener) document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-ribbon-add]");
    if (!b) return;
    e.preventDefault();
    b.disabled = true;
    addGift(b.getAttribute("data-ribbon-add"));
  });

  // Paint instantly from the inline cart (no flash), then reconcile.
  var initial = readJSON("ribbon-cart");
  if (initial) render(initial);
  sync(); // always reconcile against a fresh /cart.js
})();
