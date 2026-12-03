-- Discounts now count as Ribbon only when the order carries the `_ribbon` cart attribute
-- (set by ribbon.js). No order has it before this release, so every title-matched credit
-- so far was another app's discount (e.g. Kite's FREEGIFT3). Keep only Ribbon gift lines.
UPDATE "OrderStat" SET "freeShipping" = false, "shippingWaivedShop" = 0, "orderDiscountShop" = 0,
  "tiers" = CASE WHEN "giftSource" = 'ribbon'
                 THEN array_to_string(array_remove(array_remove(string_to_array("tiers", ','), 'free_shipping'), 'order_discount'), ',')
                 ELSE '' END,
  "ribbon" = COALESCE("giftSource" = 'ribbon', false);
