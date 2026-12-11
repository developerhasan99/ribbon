/*!
 * Ribbon — cart progress bar + automatic free gifts.
 * No dependencies. Exposes window.Ribbon = { sync, render, plan, addGift }.
 *
 * Loaded by the Ribbon app embed (extensions/ribbon-theme). Contract with the theme:
 *   - Bars go in <div data-ribbon-bar data-ribbon-location="drawer|page|product">.
 *     Bars added later (drawer re-rendered) are painted automatically.
 *   - Cart changes the theme makes via fetch/XHR to /cart/add|change|update|clear
 *     are detected automatically. Anything else: call window.Ribbon.sync().
 *   - When Ribbon itself changes the cart (gift in/out) it dispatches `ribbon:cart-updated`
 *     on document (detail.cart = fresh /cart.js), then re-renders the page's cart sections
 *     (drawer, cart page) via the Section Rendering API. A theme that refreshes itself can
 *     call event.preventDefault() in its listener to skip that.
 *
 * The discount function is the source of truth for pricing. This script only
 * keeps the cart tidy and shows progress; if it fails, nobody gets a free
 * product they didn't earn.
 *
 * Rule logic mirrors extensions/ribbon-discount/src/rules.js — keep in sync.
 *
 * Preview mode (admin editor): RibbonContext.preview = true → no network;
 * the editor posts { type: "ribbon:preview", config, cart } and we just render.
 */
(function () {
  "use strict";
  if (window.Ribbon) return; // loaded once

  var GIFT_ATTR = "_ribbon_gift";
  var MARK_ATTR = "_ribbon";
  var ctx = window.RibbonContext || {};
  // Ribbon's own requests bypass the cart watcher below (no feedback loop).
  var nativeFetch = window.fetch ? window.fetch.bind(window) : fetch;
  var root = (ctx.routes && ctx.routes.root) || "/";
  if (root.slice(-1) !== "/") root += "/";

  function readJSON(id) {
    var el = document.getElementById(id);
    if (!el) return null;
    try { return JSON.parse(el.textContent); } catch (e) { return null; }
  }
  function valid(c) { return c && c.version === 1 && c.enabled !== false && Array.isArray(c.tiers); }

  var config = readJSON("ribbon-config");
  if (!ctx.preview && !valid(config)) {
    window.Ribbon = { sync: function () { return Promise.resolve(); }, render: function () {}, plan: function () { return null; }, addGift: function () { return Promise.resolve(); } };
    return;
  }

  // ---- rule engine (mirror of rules.js) ----------------------------------
  function isQty() { return config.progress === "quantity"; }
  function moneyCents(base, pinned, currency, rate) {
    var p = pinned && pinned[currency];
    var major = p != null ? Number(p) : Number(base) * Number(rate || 1);
    return Math.round(major * 100);
  }
  function thresholdValue(tier, currency, rate) {
    return isQty() ? Number(tier.threshold) : moneyCents(tier.threshold, tier.thresholds, currency, rate);
  }
  function numericId(gid) { return Number(String(gid || "").split("/").pop()); }
  function giftTierOf(item) { return (item.properties && item.properties[GIFT_ATTR]) || null; }
  function sortedTiers() {
    return config.tiers.slice().sort(function (a, b) { return Number(a.threshold) - Number(b.threshold); });
  }

  /** Progress: non-gift lines. Subtotal "before" = original price, "after" = after line AND order discounts
   *  (other than Ribbon's own order discount, which would otherwise re-lock the tier that granted it). */
  function progress(cart) {
    var t = 0, after = !isQty() && config.basis === "after";
    cart.items.forEach(function (i) {
      if (giftTierOf(i)) return;
      if (isQty()) t += i.quantity;
      else t += after ? (i.final_line_price != null ? i.final_line_price : i.original_line_price) : i.original_line_price;
    });
    if (after) {
      var own = {};
      config.tiers.forEach(function (x) { if (x.reward && x.reward.type === "order_discount") own[x.message || "Rabatt"] = 1; });
      (cart.cart_level_discount_applications || []).forEach(function (a) {
        if (!own[a.title]) t -= a.total_allocated_amount || 0;
      });
    }
    return Math.max(0, t);
  }

  function currencyOf(cart) { return cart.currency || ctx.currency; }

  function eligible() {
    var now = Date.now();
    if (config.startsAt && now < Date.parse(config.startsAt)) return false;
    if (config.endsAt && now >= Date.parse(config.endsAt)) return false;
    var e = config.eligibility || {};
    var customer = ctx.customer || {};
    if (e.loggedIn && !customer.loggedIn) return false;
    if (e.tags && e.tags.length) {
      var mine = (customer.tags || []).map(function (x) { return String(x).toLowerCase(); });
      var hit = e.tags.some(function (x) { return mine.indexOf(String(x).toLowerCase()) >= 0; });
      if (!hit) return false;
    }
    var codes = (e.countries && e.countries.codes) || [];
    if (codes.length && ctx.country) {
      var listed = codes.indexOf(ctx.country) >= 0;
      if ((e.countries.mode === "exclude") === listed) return false;
    }
    return true;
  }

  function unlocked(cart) {
    if (!eligible()) return [];
    var cur = currencyOf(cart), p = progress(cart);
    return sortedTiers().filter(function (t) { return p >= thresholdValue(t, cur, ctx.rate); });
  }

  function giftTiers(list) {
    var g = list.filter(function (t) { return t.reward && t.reward.type === "gift"; });
    return config.highestGiftOnly && g.length ? [g[g.length - 1]] : g;
  }

  /** Compute the cart changes needed. Pure: returns { updates, adds }. */
  function plan(cart) {
    var open = {};
    giftTiers(unlocked(cart)).forEach(function (t) { if (!unavailable[t.id]) open[t.id] = t; });
    var seen = {}, updates = {}, adds = [], hasUpdates = false;

    cart.items.forEach(function (item) {
      var tierId = giftTierOf(item);
      if (!tierId) return;
      var tier = open[tierId];
      var ok = tier && !seen[tierId] && item.variant_id === numericId(tier.reward.variantId);
      if (!ok) { updates[item.key] = 0; hasUpdates = true; return; }
      seen[tierId] = true;
      if (item.quantity !== 1) { updates[item.key] = 1; hasUpdates = true; }
    });

    Object.keys(open).forEach(function (id) {
      if (seen[id] || config.autoAdd === false) return; // manual mode: customer adds via the bar button
      var p = {}; p[GIFT_ATTR] = id;
      adds.push({ id: numericId(open[id].reward.variantId), quantity: 1, properties: p });
    });

    // Mark the cart so analytics only credits Ribbon on carts the bar actually ran on.
    // Lands on the order as note attribute _ribbon.
    var mark = cart.items.length > 0 && !(cart.attributes && cart.attributes[MARK_ATTR]);
    return { updates: hasUpdates ? updates : null, adds: adds, mark: mark };
  }

  // ---- cart I/O -----------------------------------------------------------
  function api(path, body) {
    return nativeFetch(root + path, {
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
  var running = null, queued = false, lastCart = null;

  function sync(cartArg) {
    if (ctx.preview) { render(cartArg || lastCart); return Promise.resolve(lastCart); }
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
    if (!tier || !tier.reward || tier.reward.type !== "gift" || ctx.preview) return Promise.resolve();
    var p = {}; p[GIFT_ATTR] = tierId;
    showBusy();
    return api("cart/add.js", { items: [{ id: numericId(tier.reward.variantId), quantity: 1, properties: p }] })
      .catch(function (e) { if (e.status === 422) unavailable[tierId] = true; else throw e; })
      .then(function () { return api("cart.js"); })
      .then(function (cart) { return Promise.all([cartChanged(cart), sync(cart)]); })
      .then(function (r) { hideBusy(); return r[1]; }, function (e) { hideBusy(); if (window.console) console.warn(e); });
  }

  function doSync(cartArg) {
    var changed = false;
    function pass(n, cart) {
      var p = plan(cart);
      if (!p.updates && !p.mark && p.adds.length === 0) return Promise.resolve(cart);
      if (n >= 2) return Promise.resolve(cart); // never loop
      if (p.updates || p.adds.length) { changed = true; showBusy(); } // mark-only write: nothing to show or refresh
      var chain = Promise.resolve();
      if (p.updates || p.mark) {
        var body = { updates: p.updates || {} };
        if (p.mark) { body.attributes = {}; body.attributes[MARK_ATTR] = "1"; }
        chain = chain.then(function () { return api("cart/update.js", body); });
      }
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
      lockGifts(cart);
      if (changed) cartChanged(cart).then(hideBusy, hideBusy); else hideBusy();
      return cart;
    }, function (e) { hideBusy(); throw e; });
  }

  // ---- refresh the theme's cart markup after Ribbon changes the cart --------
  // 1. Dawn and its forks: <cart-drawer-items>/<cart-items> have onCartUpdate(), the theme's own
  //    refresh (their drawer is a snippet, not a section, so step 2 can't reach it).
  // 2. Otherwise: sections holding cart markup are re-fetched with ?sections= and swapped in,
  //    keeping each section's direct children (e.g. <cart-drawer class="active">) so an open
  //    drawer stays open.
  // Plus the header cart count (#cart-icon-bubble, Dawn convention) when the page has one.
  var CART_MARKUP = "[data-ribbon-bar],form[action*='/cart'],input[name='updates[]'],a[href*='/cart/change'],[name='checkout']";
  function cartChanged(cart) {
    var ev = new CustomEvent("ribbon:cart-updated", { detail: { cart: cart }, cancelable: true });
    if (document.dispatchEvent(ev) === false) return Promise.resolve(); // theme refreshes itself
    return refreshCart();
  }
  function refreshCart() {
    var hosts = document.querySelectorAll("cart-drawer-items,cart-items"), done = [], targets = [];
    for (var h = 0; h < hosts.length; h++) {
      if (typeof hosts[h].onCartUpdate !== "function") continue;
      try { done.push(Promise.resolve(hosts[h].onCartUpdate())); } catch (e) { /* fall through */ }
    }
    if (!done.length) {
      var els = document.querySelectorAll(".shopify-section[id^='shopify-section-']");
      for (var i = 0; i < els.length; i++) {
        if (els[i].querySelector(CART_MARKUP)) targets.push({ section: els[i].id.slice("shopify-section-".length), el: els[i] });
      }
    }
    var bubble = document.getElementById("cart-icon-bubble");
    if (bubble) targets.push({ section: "cart-icon-bubble", el: bubble });
    if (targets.length) done.push(fetchSections(targets.slice(0, 5))); // API limit: 5 per request
    return Promise.all(done).catch(function (e) { if (window.console) console.warn(e); });
  }
  function fetchSections(targets) {
    if (!window.DOMParser || !window.location) return Promise.resolve();
    var ids = targets.map(function (t) { return encodeURIComponent(t.section); }).join(",");
    return nativeFetch(window.location.pathname + "?sections=" + ids, { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (sections) {
        if (!sections) return;
        targets.forEach(function (t) {
          var doc = sections[t.section] && new window.DOMParser().parseFromString(sections[t.section], "text/html");
          var fresh = doc && doc.getElementById("shopify-section-" + t.section);
          if (fresh) swapSection(t.el, fresh);
        });
      });
  }
  function swapSection(old, fresh) {
    var a = old.children, b = fresh.children, same = a.length === b.length;
    for (var i = 0; same && i < a.length; i++) same = a[i].tagName === b[i].tagName;
    if (!same) { old.innerHTML = fresh.innerHTML; return; }
    for (var j = 0; j < a.length; j++) a[j].innerHTML = b[j].innerHTML;
  }

  // ---- loading overlay --------------------------------------------------------
  // While Ribbon changes the cart and the theme redraws it, cover the cart drawer / cart page box
  // that holds a bar. The overlay lives on <body> (position: fixed) and follows the box every frame:
  // drawers slide in from off-screen (Dawn: 0.2s) and the theme may swap the box's HTML mid-update.
  // Always cleared within 8s.
  var BOX = ".drawer__inner,[role=dialog],cart-drawer,form[action*='/cart'],.shopify-section";
  var busy = null;
  function showBusy() {
    if (busy || ctx.preview || config.loadingOverlay === false || !document.body || !document.createElement) return;
    busy = { overlays: [], boxes: [], timer: setTimeout(hideBusy, 8000), raf: null };
    placeBusy();
  }
  function placeBusy() {
    if (!busy) return;
    var bars = document.querySelectorAll("[data-ribbon-bar]"), boxes = [];
    for (var i = 0; i < bars.length; i++) {
      var box = bars[i].closest && bars[i].closest(BOX);
      if (box && boxes.indexOf(box) < 0 && box.getBoundingClientRect) boxes.push(box);
    }
    busy.boxes.forEach(function (b) { if (boxes.indexOf(b) < 0) b.removeAttribute("aria-busy"); });
    boxes.forEach(function (box, n) {
      var o = busy.overlays[n];
      if (!o) {
        o = busy.overlays[n] = document.createElement("div");
        o.className = "ribbon-busy";
        o.setAttribute("aria-hidden", "true");
        if (config.design && config.design.barFill) o.style.setProperty("--ribbon-fill", config.design.barFill);
        document.body.appendChild(o);
      }
      var r = box.getBoundingClientRect();
      var hidden = !r.width || !r.height || (window.getComputedStyle && getComputedStyle(box).visibility === "hidden");
      o.style.cssText = hidden ? "display:none" :
        "top:" + r.top + "px;left:" + r.left + "px;width:" + r.width + "px;height:" + r.height + "px";
      if (config.design && config.design.barFill) o.style.setProperty("--ribbon-fill", config.design.barFill);
      box.setAttribute("aria-busy", "true");
    });
    for (var e = boxes.length; e < busy.overlays.length; e++) busy.overlays[e].style.cssText = "display:none";
    busy.boxes = boxes;
    if (window.requestAnimationFrame) busy.raf = window.requestAnimationFrame(placeBusy);
  }
  function hideBusy() {
    if (!busy) return;
    clearTimeout(busy.timer);
    if (busy.raf && window.cancelAnimationFrame) window.cancelAnimationFrame(busy.raf);
    busy.overlays.forEach(function (o) { if (o.parentNode) o.parentNode.removeChild(o); });
    busy.boxes.forEach(function (b) { b.removeAttribute("aria-busy"); });
    busy = null;
  }

  // ---- gift lock ------------------------------------------------------------
  // Hide the theme's quantity selector and remove button on gift rows (a gift is always 1 and is
  // added/removed by Ribbon). Best-effort across themes: a row is found by the line key
  // (data-key/-line-key/-cart-item-key/-item-key, links with the key) or Dawn-style line index;
  // themes that don't match can put data-key="{{ item.key }}" on the row. Cosmetic only: sync()
  // still clamps gifts to 1 and re-adds a removed gift; the discount function frees only 1 unit.
  // Exact class tokens: substring matches would also hit wrappers like "drawer__cart-items-wrapper".
  var ROWS = "tr,.cart-item,.cart__item,.cart-drawer__item,.cart-drawer-item,.CartItem,.cart_item,.line-item,.lineitem,[data-cart-item]";
  var ROW = "li," + ROWS; // li can be a row, but rows also contain li (option lists), so the guard uses ROWS
  var CONTROLS = "quantity-input,quantity-popover,input[type=number],input[name='updates[]'],button[name=plus],button[name=minus]," +
    "[class*='quantity-selector' i],[class*='qty' i],cart-remove-button,button[name=remove],a[href*='quantity=0'],[class*='remove' i]";
  function lockGifts(cart) {
    if (ctx.preview || !cart || !document.querySelectorAll) return;
    // Undo the previous pass first: line indexes shift when the cart changes.
    var old = document.querySelectorAll("[data-ribbon-locked]");
    for (var o = 0; o < old.length; o++) old[o].removeAttribute("data-ribbon-locked");
    if (config.lockGifts === false) return;
    cart.items.forEach(function (item, i) {
      if (!giftTierOf(item)) return;
      var k = String(item.key).replace(/["\\]/g, ""), n = i + 1;
      var hits = document.querySelectorAll(['[data-key="' + k + '"]', '[data-line-key="' + k + '"]', '[data-cart-item-key="' + k + '"]',
        '[data-item-key="' + k + '"]', '[href*="' + k + '"]', 'input[data-index="' + n + '"]', 'input[data-line="' + n + '"]',
        '[id="CartItem-' + n + '"]', '[id="CartDrawer-Item-' + n + '"]'].join(","));
      for (var h = 0; h < hits.length; h++) {
        var row = hits[h].closest && hits[h].closest(ROW);
        // Never act on a container of several rows: that would hide every item's controls.
        if (!row || row.closest("[data-ribbon-bar]") || row.querySelector(ROWS)) continue;
        var ctl = row.querySelectorAll(CONTROLS);
        for (var c = 0; c < ctl.length; c++) ctl[c].setAttribute("data-ribbon-locked", "");
      }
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
  /** Number alone ("65,40") or symbol alone ("€"), in the storefront locale. */
  function moneyPart(cents, currency, part) {
    try {
      var f = new Intl.NumberFormat(ctx.locale || undefined, {
        style: "currency", currency: currency, currencyDisplay: "narrowSymbol",
        minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2,
      }).formatToParts(cents / 100);
      if (part === "currency") return f.filter(function (p) { return p.type === "currency"; }).map(function (p) { return p.value; }).join("");
      return f.filter(function (p) { return /^(integer|group|decimal|fraction|minusSign)$/.test(p.type); }).map(function (p) { return p.value; }).join("");
    } catch (e) { return part === "currency" ? currency : (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100)); }
  }
  /** {amount} = amount with currency, placed the local way ("65,40 €", "$65.40", "500 kr").
   *  Kite's "{{MIN_AMOUNT}} {{CURRENCY}}" (either order) renders the same; alone they give number / symbol. */
  function fill(text, value, currency) {
    var q = isQty(), amount = q ? String(value) : money(value, currency);
    return String(text)
      .replace(/\{\{\s*MIN_AMOUNT\s*\}\}\s*\{\{\s*CURRENCY\s*\}\}|\{\{\s*CURRENCY\s*\}\}\s*\{\{\s*MIN_AMOUNT\s*\}\}/g, amount)
      .replace(/\{\{\s*MIN_AMOUNT\s*\}\}/g, q ? String(value) : moneyPart(value, currency, "number"))
      .replace(/\{\{\s*CURRENCY\s*\}\}/g, q ? "" : moneyPart(value, currency, "currency"))
      .replace(/\{amount\}/g, amount);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /** Fill %: dots sit at column centres; interpolate between neighbours. */
  function fillPercent(p, ths) {
    var n = ths.length, prevT = 0, prevX = 0;
    for (var i = 0; i < n; i++) {
      var x = ((i + 0.5) / n) * 100;
      if (p < ths[i]) {
        var span = ths[i] - prevT;
        return prevX + (span > 0 ? ((p - prevT) / span) * (x - prevX) : 0);
      }
      prevT = ths[i]; prevX = x;
    }
    return 100;
  }

  var SIZES = { small: "13px", medium: "15px", large: "17px" };
  function styleVars() {
    var d = config.design || {};
    var v = {
      "--ribbon-fill": d.barFill, "--ribbon-empty": d.barEmpty, "--ribbon-text": d.text,
      "--ribbon-icon": d.icon, "--ribbon-bg": d.background, "--ribbon-border": d.border,
      "--ribbon-size": SIZES[d.textSize] || d.textSize,
      "--ribbon-py": d.spacingY != null ? d.spacingY + "px" : null,
      "--ribbon-px": d.paddingX != null ? d.paddingX + "px" : null,
      "--ribbon-radius": d.radius != null ? d.radius + "px" : null,
    };
    return Object.keys(v).filter(function (k) { return v[k] != null && v[k] !== ""; })
      .map(function (k) { return k + ":" + esc(v[k]); }).join(";");
  }

  var LOCATION_FLAG = { page: "cartPage", drawer: "sideCart", product: "productPage" };
  function shownAt(node) {
    var d = config.display;
    var flag = LOCATION_FLAG[node.getAttribute && node.getAttribute("data-ribbon-location")];
    return !d || !flag || d[flag] !== false;
  }

  function render(cart) {
    if (cart) lastCart = cart;
    cart = lastCart;
    var nodes = document.querySelectorAll("[data-ribbon-bar]");
    if (!nodes.length || !cart || !valid(config)) {
      for (var z = 0; z < nodes.length; z++) nodes[z].innerHTML = "";
      return;
    }
    var show = eligible();
    var cur = currencyOf(cart), p = progress(cart);
    var tiers = sortedTiers();
    var ths = tiers.map(function (tier) { return thresholdValue(tier, cur, ctx.rate); });
    var next = -1;
    for (var i = 0; i < ths.length; i++) if (p < ths[i]) { next = i; break; }
    var entitledGift = {};
    giftTiers(tiers.filter(function (x, idx) { return p >= ths[idx]; })).forEach(function (x) { entitledGift[x.id] = true; });

    var html = "";
    if (config.showHeading !== false) {
      if (next >= 0 && config.remaining) {
        html += '<p class="ribbon__heading">' + esc(fill(t(config.remaining), ths[next] - p, cur)) + "</p>";
      } else if (next < 0 && config.complete) {
        html += '<p class="ribbon__heading">' + esc(t(config.complete)) + "</p>";
      }
    }
    var inCart = {};
    cart.items.forEach(function (it) { var g = giftTierOf(it); if (g) inCart[g] = true; });

    html += '<div class="ribbon__track"><div class="ribbon__fill" style="width:' +
      fillPercent(p, ths).toFixed(2) + '%"></div></div><div class="ribbon__steps">';
    tiers.forEach(function (tier, idx) {
      var done = p >= ths[idx];
      var canAdd = done && config.autoAdd === false && entitledGift[tier.id] && !inCart[tier.id] && !unavailable[tier.id];
      html += '<div class="ribbon__step' + (done ? " is-done" : "") + '">' +
        '<span class="ribbon__dot" aria-hidden="true"></span>' +
        '<span class="ribbon__label">' + esc(fill(t(tier.label), ths[idx], cur)) +
        (done ? '<span class="ribbon__sr"> ✓</span>' : "") + "</span>" +
        (canAdd ? '<button type="button" class="ribbon__add" data-ribbon-add="' + esc(tier.id) + '">' +
          esc(t(config.addLabel) || "+") + "</button>" : "") + "</div>";
    });
    html += "</div>";
    var vars = styleVars();
    for (var k = 0; k < nodes.length; k++) {
      var visible = show && shownAt(nodes[k]);
      // Own root inside the theme's div: ribbon.css styles only .ribbon, never the theme's element.
      nodes[k].innerHTML = visible ? '<div class="ribbon">' + html + "</div>" : "";
      nodes[k].hidden = !visible;
      if (vars && nodes[k].setAttribute) nodes[k].setAttribute("style", vars);
      if (nodes[k].setAttribute) nodes[k].setAttribute("data-ribbon-painted", "");
    }
  }

  window.Ribbon = { sync: sync, render: render, plan: plan, addGift: addGift, version: "2.0.0" };

  if (document.addEventListener) document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-ribbon-add]");
    if (!b) return;
    e.preventDefault();
    b.disabled = true;
    addGift(b.getAttribute("data-ribbon-add"));
  });

  if (ctx.preview) {
    window.addEventListener("message", function (e) {
      var d = e.data;
      if (!d || d.type !== "ribbon:preview") return;
      if (d.config) config = d.config;
      if (d.context) for (var key in d.context) ctx[key] = d.context[key];
      render(d.cart || lastCart);
    });
    return;
  }

  // ---- watch the theme -----------------------------------------------------
  // Any cart write the theme makes → reconcile (gifts in/out). Ribbon's own calls use nativeFetch.
  var CART_WRITE = /\/cart\/(add|change|update|clear)(\.js|\.json)?(\?|$)/;
  function afterThemeWrite() { setTimeout(function () { sync(); }, 0); }
  if (window.fetch) {
    window.fetch = function (input) {
      var p = nativeFetch.apply(null, arguments);
      var url = typeof input === "string" ? input : (input && input.url) || "";
      if (CART_WRITE.test(url)) p.then(function (r) { if (r.ok) afterThemeWrite(); }, function () {});
      return p;
    };
  }
  if (window.XMLHttpRequest) {
    var xhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      if (CART_WRITE.test(String(url))) this.addEventListener("load", function () { if (this.status < 400) afterThemeWrite(); });
      return xhrOpen.apply(this, arguments);
    };
  }
  // Bars inserted later (drawer HTML swapped by the theme) get painted from the last known cart.
  if (window.MutationObserver && document.body) {
    // Attribute changes aren't observed, so painting/locking doesn't retrigger this.
    new MutationObserver(function () {
      if (!lastCart) return;
      if (document.querySelector("[data-ribbon-bar]:not([data-ribbon-painted])")) render();
      lockGifts(lastCart);
    }).observe(document.body, { childList: true, subtree: true });
  }

  // Paint instantly from the inline cart (no flash), then reconcile.
  var initial = readJSON("ribbon-cart");
  if (initial) { render(initial); lockGifts(initial); }
  sync(); // always reconcile against a fresh /cart.js
})();
