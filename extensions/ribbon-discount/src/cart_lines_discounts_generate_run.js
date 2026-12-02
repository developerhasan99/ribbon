import { evaluate } from "./rules.js";

// Enum string values from the Function API schema. After scaffolding you can
// import them from "../generated/api" instead; the values are identical.
const PRODUCT = "PRODUCT";
const SELECT_ALL = "ALL";

export function cartLinesDiscountsGenerateRun(input) {
  if (!input.discount.discountClasses.includes(PRODUCT)) return { operations: [] };

  const { entitled } = evaluate(input);
  if (entitled.length === 0) return { operations: [] };

  return {
    operations: [
      {
        productDiscountsAdd: {
          selectionStrategy: SELECT_ALL,
          candidates: entitled.map((e) => ({
            message: e.tier.message || "Gratis gåva",
            targets: [{ cartLine: { id: e.lineId, quantity: e.quantity } }],
            value: { percentage: { value: 100 } },
          })),
        },
      },
    ],
  };
}
