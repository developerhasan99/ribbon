import { bestTier, evaluate, rewardValue } from "./rules.js";

// Enum string values from the Function API schema (identical to ../generated/api).
const PRODUCT = "PRODUCT";
const ORDER = "ORDER";
const ALL = "ALL";
const FIRST = "FIRST";

export function cartLinesDiscountsGenerateRun(input) {
  const classes = input.discount.discountClasses;
  const { config, entitled, unlocked, lines, currency, rate } = evaluate(input);
  if (!config || config.widgetOnly) return { operations: [] };
  const operations = [];

  if (classes.includes(PRODUCT) && entitled.length) {
    operations.push({
      productDiscountsAdd: {
        selectionStrategy: ALL,
        candidates: entitled.map((e) => ({
          message: e.tier.message || "Gratis gåva",
          targets: [{ cartLine: { id: e.lineId, quantity: e.quantity } }],
          value: { percentage: { value: 100 } },
        })),
      },
    });
  }

  const order = bestTier(unlocked, "order_discount");
  if (classes.includes(ORDER) && order) {
    operations.push({
      orderDiscountsAdd: {
        selectionStrategy: FIRST,
        candidates: [{
          message: order.message || "Rabatt",
          // Gifts are already free; never let them inflate the order discount.
          targets: [{ orderSubtotal: { excludedCartLineIds: lines.filter((l) => l.isGift).map((l) => l.id) } }],
          value: rewardValue(order.reward, currency, rate),
        }],
      },
    });
  }

  return { operations };
}
