-- Only Ribbon gift lines are tracked; drop any other gift source recorded earlier.
UPDATE "OrderStat" SET "giftSource" = NULL WHERE "giftSource" IS DISTINCT FROM 'ribbon';
