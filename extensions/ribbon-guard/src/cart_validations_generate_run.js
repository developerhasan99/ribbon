// esbuild (used by `shopify app build`) bundles this relative import.
import { evaluate, unentitledGiftUnits } from "../../ribbon-discount/src/rules.js";

// Only enforce at checkout. Enforcing on cart edits would make /cart/change.js
// fail in the split second between "customer removes a product" and
// "ribbon.js removes the now-ineligible gift".
const ENFORCE_AT = new Set(["CHECKOUT_INTERACTION", "CHECKOUT_COMPLETION"]);

export function cartValidationsGenerateRun(input) {
  const step = input.buyerJourney?.step;
  if (step && !ENFORCE_AT.has(step)) return { operations: [] };

  const { lines, entitled, config } = evaluate({
    ...input,
    config: input.shop?.metafield?.jsonValue,
  });
  // Widget-only offers charge gifts on purpose; nothing to guard.
  if (!config || config.widgetOnly) return { operations: [] };
  if (unentitledGiftUnits(lines, entitled) === 0) return { operations: [] };

  return {
    operations: [
      {
        validationAdd: {
          errors: [
            {
              message: config.guardMessage || "Din gratis gåva gäller inte längre. Gå tillbaka till varukorgen.",
              target: "$.cart",
            },
          ],
        },
      },
    ],
  };
}
