# Ribbon — theme install

Three edits, all in a **duplicated** theme first.

## 1. Add the files
- `snippets/ribbon-progress.liquid`
- `assets/ribbon.js`
- `assets/ribbon.css`

## 2. Render the bar
Above the line items, with where it is (the active offer's Placement decides where it actually shows):

```liquid
{% render 'ribbon-progress', location: 'drawer' %}   {%- comment -%} cart drawer / side cart {%- endcomment -%}
{% render 'ribbon-progress', location: 'page' %}     {%- comment -%} cart page {%- endcomment -%}
{% render 'ribbon-progress', location: 'product' %}  {%- comment -%} product page (optional) {%- endcomment -%}
```

If the drawer is re-rendered via the Section Rendering API, the `<div data-ribbon-bar>` comes back empty —
that's fine, call `Ribbon.render()`/`Ribbon.sync()` after swapping the HTML (step 3).

## 3. Tell Ribbon when the cart changes
Wherever the theme finishes a cart add/change/update, call:

```js
window.Ribbon && window.Ribbon.sync();
```

And when Ribbon itself changed the cart (added/removed a gift), refresh the drawer the way the theme normally does:

```js
document.addEventListener('ribbon:cart-updated', () => {
  // e.g. re-fetch the cart-drawer section and swap its HTML, then:
  window.Ribbon.render(); // repaint bar into the new markup (sync not needed)
});
```

**Dawn-based themes** — in `assets/global.js` (or wherever `PUB_SUB_EVENTS.cartUpdate` is subscribed):

```js
subscribe(PUB_SUB_EVENTS.cartUpdate, (event) => {
  if (event.source !== 'ribbon') window.Ribbon && window.Ribbon.sync();
});
document.addEventListener('ribbon:cart-updated', (e) => {
  publish(PUB_SUB_EVENTS.cartUpdate, { source: 'ribbon', cartData: e.detail.cart });
  // + re-render cart-drawer / cart-items sections as the theme does after cart/change
});
```

## 4. Gift lines: no qty selector, no remove button
In the cart line-item markup (drawer and page):

```liquid
{% if item.properties._ribbon_gift %}
  <span class="ribbon-gift-badge">{{ 'Gåva' }}</span>   {%- comment -%} instead of qty + trash {%- endcomment -%}
{% else %}
  …existing quantity input and remove button…
{% endif %}
```

Also hide `_`-prefixed properties if the theme prints line properties (most do by default).

## 5. Remove Kite from this theme copy
Theme editor → App embeds → turn off Kite; delete any Kite blocks/snippets in the cart.

## Manual gift mode
If the campaign has **Automatically add free gifts** off, the bar shows a button (`.ribbon__add`, text from
the campaign's "'Add gift' button text") under each unlocked gift goal. Nothing else to wire up: it fires the
same `ribbon:cart-updated` event as auto mode.

## Debug
```js
await Ribbon.sync()                         // force a reconcile
Ribbon.plan(await (await fetch('/cart.js')).json())  // what it would change
```
