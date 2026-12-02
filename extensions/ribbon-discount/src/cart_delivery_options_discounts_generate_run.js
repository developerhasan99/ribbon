import { evaluate, freeShippingUnlocked } from "./rules.js";

const SHIPPING = "SHIPPING";
const SELECT_ALL = "ALL";

export function cartDeliveryOptionsDiscountsGenerateRun(input) {
  if (!input.discount.discountClasses.includes(SHIPPING)) return { operations: [] };

  const { unlocked } = evaluate(input);
  if (!freeShippingUnlocked(unlocked)) return { operations: [] };
  const tier = unlocked.find((t) => t.reward?.type === "free_shipping");

  return {
    operations: [
      {
        deliveryDiscountsAdd: {
          selectionStrategy: SELECT_ALL,
          candidates: input.cart.deliveryGroups.map((g) => ({
            message: tier.message || "Fri frakt",
            targets: [{ deliveryGroup: { id: g.id } }],
            value: { percentage: { value: 100 } },
          })),
        },
      },
    ],
  };
}
