// Campaign editor: one progress-bar campaign per store.
// Plain form with named Polaris fields; the action turns FormData into config
// (services/campaign-form.js) and publishes it atomically (services/config.server.js).
import { useEffect, useState } from "react";
import { useActionData, useLoaderData, useNavigation, useSubmit } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { publishConfig, readConfig } from "../services/config.server";
import { configFromForm } from "../services/campaign-form";
import { gql } from "../services/gql.server";

const MAX_TIERS = 5;

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  // Optional lookups degrade instead of breaking the page; failures are logged with Shopify's message.
  const soft = (query, fallback) => gql(admin, query).catch((e) => {
    console.error("[campaign] " + e.message);
    return fallback;
  });
  const [config, { shop }, loc, cur] = await Promise.all([
    readConfig(admin),
    gql(admin, `{ shop { currencyCode } }`),
    soft(`{ shopLocales(published: true) { locale primary } }`, { shopLocales: [] }),
    soft(`{ shop { currencySettings(first: 50) { nodes { currencyCode enabled } } } }`, null),
  ]);
  const locales = loc.shopLocales.sort((a, b) => b.primary - a.primary).map((l) => l.locale);
  if (!locales.length) locales.push(...new Set([...Object.keys(config?.remaining || {}), "en"]));
  const currencies = (cur?.shop.currencySettings.nodes || [])
    .filter((c) => c.enabled && c.currencyCode !== shop.currencyCode).map((c) => c.currencyCode);

  // Titles for the gift variants already configured.
  const ids = (config?.tiers || []).map((t) => t.reward?.variantId).filter(Boolean);
  let titles = {};
  if (ids.length) {
    const r = await soft(`query { nodes(ids: ${JSON.stringify(ids)}) { ... on ProductVariant { id displayName } } }`, { nodes: [] });
    titles = Object.fromEntries(r.nodes.filter(Boolean).map((n) => [n.id, n.displayName]));
  }
  return { config, base: shop.currencyCode, currencies, locales, titles };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const config = configFromForm(await request.formData());
  try {
    return await publishConfig(admin, session.shop, config);
  } catch (e) {
    return { ok: false, errors: [String(e.message || e)] };
  }
};

const blankConfig = (locales) => ({
  version: 1, enabled: false, autoAdd: true,
  remaining: { [locales[0]]: "Spend {amount} more to unlock the next reward" },
  complete: { [locales[0]]: "You've unlocked every reward!" },
  tiers: [],
});

let rowSeq = 0;
const newRow = (tier) => ({ key: `r${rowSeq++}`, tier });

export default function Campaign() {
  const { config, base, currencies, locales, titles } = useLoaderData();
  const result = useActionData();
  const nav = useNavigation();
  const submit = useSubmit();
  const shopify = useAppBridge();
  const initial = config || blankConfig(locales);

  const [rows, setRows] = useState(() => initial.tiers.map(newRow));
  const [types, setTypes] = useState(() => Object.fromEntries(rows.map((r) => [r.key, r.tier.reward?.type || "gift"])));
  const [gifts, setGifts] = useState(() => Object.fromEntries(rows.map((r) => [r.key, {
    id: r.tier.reward?.variantId || "", title: titles[r.tier.reward?.variantId] || "",
  }])));

  useEffect(() => {
    if (result?.ok) shopify.toast.show("Campaign published");
  }, [result, shopify]);

  const addRow = () => {
    const used = new Set(rows.map((r) => r.tier.id));
    let n = 1;
    while (used.has(`t${n}`)) n++;
    const row = newRow({ id: `t${n}`, threshold: "", reward: { type: "gift" } });
    setRows([...rows, row]);
    setTypes({ ...types, [row.key]: "gift" });
  };

  const pickGift = async (key) => {
    const sel = await shopify.resourcePicker({ type: "variant", multiple: false });
    const v = sel?.[0];
    if (v) setGifts({ ...gifts, [key]: { id: v.id, title: v.displayName || `${v.product?.title ?? ""} ${v.title}` } });
  };

  const onSubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("order", rows.map((r) => r.key).join(","));
    submit(fd, { method: "post" });
  };

  const loc = (field, l) => initial[field]?.[l] ?? "";

  return (
    <s-page heading="Campaign">
      <form onSubmit={onSubmit}>
        {result && !result.ok && (
          <s-banner tone="critical" heading="Not published">
            <s-unordered-list>{result.errors.map((e) => <s-list-item key={e}>{e}</s-list-item>)}</s-unordered-list>
          </s-banner>
        )}

        <s-section heading="Settings">
          <s-stack direction="block" gap="base">
            <s-checkbox name="enabled" label="Campaign enabled" details="Off = bar hidden and no rewards granted (kill switch)." {...(initial.enabled ? { checked: true } : {})} />
            <s-checkbox name="autoAdd" label="Automatically add free gifts" details="Off = the bar shows an 'add gift' button instead." {...(initial.autoAdd !== false ? { checked: true } : {})} />
            {locales.map((l) => (
              <s-stack key={l} direction="block" gap="small-200">
                <s-heading>Texts · {l}</s-heading>
                <s-text-field name={`remaining.${l}`} label="Text above bar while goals remain" details="{amount} = amount left to next goal" value={loc("remaining", l)} />
                <s-text-field name={`complete.${l}`} label="Text when every goal is reached" value={loc("complete", l)} />
                <s-text-field name={`addLabel.${l}`} label="'Add gift' button text (manual mode)" value={loc("addLabel", l)} />
              </s-stack>
            ))}
            <s-text-field name="guardMessage" label="Checkout error if a gift is no longer earned" value={initial.guardMessage ?? ""} />
          </s-stack>
        </s-section>

        {rows.map((row, i) => {
          const t = row.tier;
          const p = `tier.${row.key}.`;
          return (
            <s-section key={row.key} heading={`Goal ${i + 1}`}>
              <s-stack direction="block" gap="base">
                <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                  <s-text-field name={p + "id"} label="Id (never change after launch)" value={t.id} />
                  <s-number-field name={p + "threshold"} label={`Min subtotal (${base})`} min={0} step={1} value={t.threshold === "" ? "" : String(t.threshold)} />
                  <s-select name={p + "type"} label="Reward" value={types[row.key]}
                    onInput={(e) => setTypes({ ...types, [row.key]: e.currentTarget.value })}
                    onChange={(e) => setTypes({ ...types, [row.key]: e.currentTarget.value })}>
                    <s-option value="gift">Free gift</s-option>
                    <s-option value="free_shipping">Free shipping</s-option>
                  </s-select>
                </s-grid>
                {types[row.key] === "gift" && (
                  <s-stack direction="inline" gap="base" alignItems="center">
                    <s-button onClick={() => pickGift(row.key)}>{gifts[row.key]?.id ? "Change gift" : "Choose gift"}</s-button>
                    <s-text>{gifts[row.key]?.title || gifts[row.key]?.id || "No gift chosen"}</s-text>
                  </s-stack>
                )}
                <input type="hidden" name={p + "variantId"} value={types[row.key] === "gift" ? gifts[row.key]?.id || "" : ""} />
                <s-text-field name={p + "message"} label="Cart label (discount title in cart/checkout)" value={t.message ?? ""} />
                {locales.map((l) => (
                  <s-text-field key={l} name={`${p}label.${l}`} label={`Goal text · ${l}`} details="{amount} = this goal's threshold" value={t.label?.[l] ?? ""} />
                ))}
                {currencies.length > 0 && (
                  <s-grid gridTemplateColumns="repeat(auto-fill, minmax(140px, 1fr))" gap="base">
                    {currencies.map((c) => (
                      <s-number-field key={c} name={`${p}cur.${c}`} label={`${c} (blank = auto)`} min={0} step={1} value={t.thresholds?.[c] != null ? String(t.thresholds[c]) : ""} />
                    ))}
                  </s-grid>
                )}
                <s-button tone="critical" variant="tertiary" onClick={() => setRows(rows.filter((r) => r.key !== row.key))}>Remove goal</s-button>
              </s-stack>
            </s-section>
          );
        })}

        <s-section>
          <s-button onClick={addRow} {...(rows.length >= MAX_TIERS ? { disabled: true } : {})}>Add goal</s-button>
          <s-paragraph>Goals are sorted by threshold when saved. Thresholds are in {base}; other currencies convert at the market rate unless pinned.</s-paragraph>
        </s-section>

        <s-section>
          <s-button type="submit" variant="primary" {...(nav.state === "submitting" ? { loading: true } : {})}>
            Save & publish
          </s-button>
        </s-section>
      </form>
    </s-page>
  );
}

export const headers = (headersArgs) => boundary.headers(headersArgs);
