-- Only Ribbon's own rewards count as offers. Earlier rows counted Kite gifts and any
-- free-shipping discount; no Ribbon offer was live before this migration, so reset them.
ALTER TABLE "OrderStat" ADD COLUMN "ribbon" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrderStat" ADD COLUMN "orderDiscountShop" DECIMAL(12,2) NOT NULL DEFAULT 0;
UPDATE "OrderStat" SET "freeShipping" = false, "shippingWaivedShop" = 0, "tiers" = '',
  "giftUnits" = CASE WHEN "giftSource" = 'ribbon' THEN "giftUnits" ELSE 0 END,
  "giftRetailShop" = CASE WHEN "giftSource" = 'ribbon' THEN "giftRetailShop" ELSE 0 END,
  "ribbon" = COALESCE("giftSource" = 'ribbon', false);
