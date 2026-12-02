import { bestTier, evaluate, rewardValue } from "./rules.js";

const SHIPPING = "SHIPPING";
const ALL = "ALL";

export function cartDeliveryOptionsDiscountsGenerateRun(input) {
  if (!input.discount.discountClasses.includes(SHIPPING)) return { operations: [] };
  const { config, unlocked, currency, rate } = evaluate(input);
  if (!config || config.widgetOnly) return { operations: [] };
  const tier = bestTier(unlocked, "free_shipping");
  if (!tier) return { operations: [] };

  return {
    operations: [
      {
        deliveryDiscountsAdd: {
          selectionStrategy: ALL,
          candidates: input.cart.deliveryGroups.map((g) => ({
            message: tier.message || "Fri frakt",
            targets: [{ deliveryGroup: { id: g.id } }],
            value: rewardValue(tier.reward, currency, rate),
          })),
        },
      },
    ],
  };
}
