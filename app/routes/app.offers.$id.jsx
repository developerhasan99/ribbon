import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { redirect, useFetcher, useLoaderData, useNavigate } from "react-router";
import {
  ActionList,
  Badge,
  Banner,
  BlockStack,
  Box,
  Card,
  Icon,
  InlineStack,
  List,
  Page,
  RangeSlider,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import {
  CalendarIcon,
  DiscountCodeIcon,
  LanguageTranslateIcon,
  LayoutSidebarRightIcon,
  PaintBrushFlatIcon,
  PersonIcon,
  SettingsIcon,
  TargetIcon,
  ChartVerticalIcon,
} from "@shopify/polaris-icons";
import { SaveBar, TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { deleteOffer, duplicateOffer, getOffer, saveOffer } from "../services/offers.server";
import { buildRuntime, defaultSettings } from "../services/offer-settings";
import { gql } from "../services/gql.server";
import { formatMoney } from "../components/format";
import {
  AdvancedSection,
  CombinationsSection,
  DesignSection,
  EligibilitySection,
  GeneralSection,
  GoalsSection,
  PlacementSection,
  ScheduleSection,
  TranslationsSection,
} from "../components/offer-editor/sections";

// eslint-disable-next-line no-undef
const THEME_ASSETS = path.join(process.cwd(), "extensions", "ribbon-theme", "assets");

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const offer = await getOffer(session.shop, params.id);
  if (!offer) throw new Response("Offer not found", { status: 404 });

  const soft = (q, fallback) => gql(admin, q).catch((e) => { console.error("[offer] " + e.message); return fallback; });
  const [facts, loc, cur, ribbonCss, ribbonJs] = await Promise.all([
    gql(admin, `{ shop { currencyCode ianaTimezone shipsToCountries } }`),
    soft(`{ shopLocales(published: true) { locale primary } }`, { shopLocales: [] }),
    soft(`{ shop { currencySettings(first: 100) { nodes { currencyCode enabled } } } }`, null),
    readFile(path.join(THEME_ASSETS, "ribbon.css"), "utf8"),
    readFile(path.join(THEME_ASSETS, "ribbon.js"), "utf8"),
  ]);
  const { currencyCode, ianaTimezone, shipsToCountries } = facts.shop;
  const locales = loc.shopLocales.sort((a, b) => b.primary - a.primary).map((l) => l.locale);
  const settings = { ...defaultSettings(locales[0] || "en"), ...offer.settings };

  // Fill in gift product cards for goals saved before display info existed.
  const missing = settings.goals.filter((g) => g.reward?.type === "gift" && g.reward.variantId && !g.gift).map((g) => g.reward.variantId);
  if (missing.length) {
    const r = await gql(admin, `query($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id title price image { url } product { title featuredImage { url } } } } }`, { ids: missing })
      .catch(() => ({ nodes: [] }));
    const byId = Object.fromEntries(r.nodes.filter(Boolean).map((n) => [n.id, n]));
    settings.goals = settings.goals.map((g) => {
      const v = byId[g.reward?.variantId];
      return v ? { ...g, gift: { title: v.product.title, variantTitle: v.title, image: v.image?.url || v.product.featuredImage?.url || "", price: formatMoney(v.price, currencyCode, { decimals: 2 }) } } : g;
    });
  }

  return {
    offer: { id: offer.id, name: offer.name, status: offer.status, settings },
    ctx: {
      currency: currencyCode,
      timeZone: ianaTimezone,
      locales: locales.length ? locales : ["en"],
      currencies: (cur?.shop.currencySettings.nodes || []).filter((c) => c.enabled && c.currencyCode !== currencyCode).map((c) => c.currencyCode),
      countries: shipsToCountries || [],
    },
    assets: { ribbonCss, ribbonJs },
  };
};

export const action = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "save") {
    const r = await saveOffer(admin, session.shop, params.id, {
      name: String(form.get("name") ?? ""),
      status: String(form.get("status") ?? "DRAFT"),
      settings: JSON.parse(String(form.get("settings") ?? "{}")),
    });
    return { done: "save", ...r };
  }
  if (intent === "duplicate") {
    const copy = await duplicateOffer(session.shop, params.id);
    return redirect(`/app/offers/${copy.id}`);
  }
  if (intent === "delete") {
    const r = await deleteOffer(admin, session.shop, params.id);
    if (!r.ok) return { done: "delete", ...r };
    return redirect("/app");
  }
  return { done: null };
};

const EDITOR_NAV = [
  {
    title: "Offer",
    items: [
      { id: "general", label: "Progress", icon: ChartVerticalIcon, Component: GeneralSection },
      { id: "goals", label: "Goals", icon: TargetIcon, Component: GoalsSection },
    ],
  },
  {
    title: "Storefront",
    items: [
      { id: "placement", label: "Placement", icon: LayoutSidebarRightIcon, Component: PlacementSection },
      { id: "design", label: "Design", icon: PaintBrushFlatIcon, Component: DesignSection },
      { id: "translations", label: "Translations", icon: LanguageTranslateIcon, Component: TranslationsSection },
    ],
  },
  {
    title: "Rules",
    items: [
      { id: "combinations", label: "Combinations", icon: DiscountCodeIcon, Component: CombinationsSection },
      { id: "schedule", label: "Schedule", icon: CalendarIcon, Component: ScheduleSection },
      { id: "eligibility", label: "Eligibility", icon: PersonIcon, Component: EligibilitySection },
    ],
  },
  {
    title: null,
    items: [{ id: "advanced", label: "Advanced", icon: SettingsIcon, Component: AdvancedSection }],
  },
];
const EDITOR_SECTIONS = EDITOR_NAV.flatMap((g) => g.items);

/** Self-contained preview page: the real ribbon.css + ribbon.js in preview mode,
 * inside a mock cart. Settings arrive via postMessage, so typing updates it live. */
function buildPreviewDoc({ ribbonCss, ribbonJs }, currency, locale) {
  const skeleton = (w) => `<div class="sk" style="width:${w}"></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${ribbonCss}</style>
<style>
  html,body{margin:0;height:100%;background:#f1f1f1;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#303030}
  .shell{background:#fff;min-height:100%;box-sizing:border-box;padding:18px 18px 24px}
  .head{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;margin-bottom:14px}
  .row{display:flex;gap:12px;align-items:center;margin-top:18px}
  .img{width:64px;height:64px;border-radius:8px;background:#ececec}
  .sk{height:10px;border-radius:5px;background:#ececec;margin:6px 0}
  .lines{flex:1}
  .foot{margin-top:26px;border-top:1px solid #eee;padding-top:16px}
  .btn{margin-top:14px;height:42px;border-radius:8px;background:#303030}
</style></head><body><div class="shell">
<div class="head"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 4h2l2 9h8l2-6H6"/><circle cx="8" cy="16.5" r="1"/><circle cx="14" cy="16.5" r="1"/></svg>Your cart</div>
<div class="ribbon" data-ribbon-bar data-ribbon-location="drawer"></div>
<div class="row"><div class="img"></div><div class="lines">${skeleton("70%")}${skeleton("40%")}</div>${skeleton("40px")}</div>
<div class="row"><div class="img"></div><div class="lines">${skeleton("60%")}${skeleton("30%")}</div>${skeleton("40px")}</div>
<div class="foot">${skeleton("50%")}${skeleton("35%")}<div class="btn"></div></div>
</div>
<script>window.RibbonContext={preview:true,locale:${JSON.stringify(locale)},currency:${JSON.stringify(currency)},rate:1,routes:{root:"/"}};</script>
<script>${ribbonJs}</script></body></html>`;
}

const PREVIEW_WIDTH = 420;

export default function OfferEditor() {
  const { offer, ctx, assets } = useLoaderData();
  const fetcher = useFetcher();
  const actionFetcher = useFetcher();
  const navigate = useNavigate();
  const shopify = useAppBridge();

  const [name, setName] = useState(offer.name);
  const [status, setStatus] = useState(offer.status);
  const [settings, setSettings] = useState(offer.settings);
  const [saved, setSaved] = useState({ name: offer.name, status: offer.status, settings: offer.settings });
  const [activeSection, setActiveSection] = useState("goals");
  const [previewOpen, setPreviewOpen] = useState(true);
  const [errors, setErrors] = useState([]);
  const iframeRef = useRef(null);

  const isDirty = name !== saved.name || status !== saved.status || JSON.stringify(settings) !== JSON.stringify(saved.settings);
  const isSaving = fetcher.state !== "idle";
  const update = useCallback((patch) => setSettings((s) => ({ ...s, ...patch })), []);

  const handleSave = useCallback(() => {
    setErrors([]);
    fetcher.submit({ intent: "save", name, status, settings: JSON.stringify(settings) }, { method: "POST" });
  }, [fetcher, name, status, settings]);

  const handleDiscard = useCallback(() => {
    setName(saved.name);
    setStatus(saved.status);
    setSettings(saved.settings);
    setErrors([]);
  }, [saved]);

  useEffect(() => {
    if (fetcher.state !== "idle" || fetcher.data?.done !== "save") return;
    if (!fetcher.data.ok) {
      setErrors(fetcher.data.errors || ["Couldn't save the offer."]);
      shopify.toast.show(status === "ACTIVE" ? "Not published — fix the issues above" : "Couldn't save", { isError: true });
      return;
    }
    const statusChanged = status !== saved.status;
    setSaved({ name, status, settings });
    shopify.toast.show(statusChanged ? (status === "ACTIVE" ? "Offer is live" : "Offer switched off") : status === "ACTIVE" ? "Live offer updated" : "Offer saved");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  useEffect(() => {
    if (actionFetcher.state === "idle" && actionFetcher.data?.errors?.length) {
      shopify.toast.show(actionFetcher.data.errors[0], { isError: true });
    }
  }, [actionFetcher.state, actionFetcher.data, shopify]);

  /* ---------------- preview ---------------- */
  const qty = settings.progress === "quantity";
  const maxGoal = Math.max(0, ...(settings.goals || []).map((g) => Number(g.threshold) || 0));
  const sliderMax = Math.max(qty ? 5 : 100, Math.ceil(maxGoal * 1.15));
  const [simValue, setSimValue] = useState(() => Math.round(maxGoal * 0.6) || (qty ? 1 : 50));
  const [previewLocale, setPreviewLocale] = useState(ctx.locales[0]);

  const previewDoc = useMemo(() => buildPreviewDoc(assets, ctx.currency, ctx.locales[0]), [assets, ctx]);

  const postPreview = useCallback(() => {
    const { config } = buildRuntime(settings, { active: true, name, timeZone: ctx.timeZone });
    // The preview always shows the bar: rules that hide it are about real customers.
    const previewConfig = { ...config, display: undefined, eligibility: undefined, startsAt: undefined, endsAt: undefined, tiers: config.tiers.filter((t) => t.threshold > 0) };
    const value = Math.min(simValue, sliderMax);
    const cart = {
      currency: ctx.currency,
      items: [{
        key: "preview", quantity: qty ? value : 1, properties: {},
        original_line_price: qty ? 10000 * value : Math.round(value * 100),
        final_line_price: qty ? 10000 * value : Math.round(value * 100),
      }],
    };
    iframeRef.current?.contentWindow?.postMessage({ type: "ribbon:preview", config: previewConfig, cart, context: { locale: previewLocale } }, "*");
  }, [settings, name, ctx, simValue, sliderMax, qty, previewLocale]);

  useEffect(() => { if (previewOpen) postPreview(); }, [previewOpen, postPreview]);

  const isLive = saved.status === "ACTIVE";
  const active = EDITOR_SECTIONS.find((s) => s.id === activeSection) ?? EDITOR_SECTIONS[0];
  const ActiveComponent = active.Component;

  return (
    <div style={{ paddingRight: previewOpen ? `${PREVIEW_WIDTH}px` : 0, paddingBottom: "80px", transition: "padding-right 0.3s ease-in-out" }}>
      <Page
        backAction={{ content: "Offers", url: "/app" }}
        title={name || "Untitled offer"}
        titleMetadata={<Badge tone={isLive ? "success" : undefined}>{isLive ? "Active" : "Draft"}</Badge>}
        secondaryActions={[
          { content: previewOpen ? "Hide preview" : "Show preview", onAction: () => setPreviewOpen((o) => !o) },
          { content: "Duplicate", onAction: () => actionFetcher.submit({ intent: "duplicate" }, { method: "POST" }) },
          { content: "Delete", destructive: true, onAction: () => actionFetcher.submit({ intent: "delete" }, { method: "POST" }) },
        ]}
        fullWidth
      >
        <TitleBar title={name || "Untitled offer"} />

        <div style={{ display: "grid", gridTemplateColumns: "240px minmax(0, 1fr)", gap: "var(--p-space-400)", alignItems: "start" }}>
          {/* Left column: publishing + section nav */}
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingSm">Status</Text>
                <Select
                  label="Status"
                  labelHidden
                  options={[{ label: "Active", value: "ACTIVE" }, { label: "Draft", value: "DRAFT" }]}
                  value={status}
                  onChange={setStatus}
                />
                <Text as="p" variant="bodySm" tone="subdued">
                  {status === "ACTIVE"
                    ? "Live on your storefront when saved. Switches off any other active offer."
                    : "Not visible to customers."}
                </Text>
              </BlockStack>
            </Card>
            <Card padding="200">
              <ActionList
                sections={EDITOR_NAV.map((group) => ({
                  title: group.title ?? undefined,
                  items: group.items.map((s) => ({
                    content: s.label,
                    prefix: <Icon source={s.icon} />,
                    active: s.id === activeSection,
                    onAction: () => setActiveSection(s.id),
                    suffix: s.id === "goals" ? <Badge size="small">{String(settings.goals?.length || 0)}</Badge> : undefined,
                  })),
                }))}
              />
            </Card>
          </BlockStack>

          {/* Main column */}
          <BlockStack gap="400">
            {errors.length ? (
              <Banner tone="critical" title={status === "ACTIVE" ? "The offer wasn't published" : "The offer wasn't saved"} onDismiss={() => setErrors([])}>
                <List>{errors.map((e) => <List.Item key={e}>{e}</List.Item>)}</List>
              </Banner>
            ) : null}
            <Card>
              <TextField
                label="Offer name"
                value={name}
                onChange={setName}
                autoComplete="off"
                placeholder="e.g. TryScent Days"
                helpText="Also the discount's name in Shopify admin and on orders."
              />
            </Card>
            <Card>
              <ActiveComponent settings={settings} update={update} ctx={ctx} />
            </Card>
          </BlockStack>
        </div>

        {previewOpen && (
          <div style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: `${PREVIEW_WIDTH}px`, zIndex: 200, display: "flex", flexDirection: "column", background: "var(--p-color-bg-surface)", borderLeft: "var(--p-border-width-025) solid var(--p-color-border)" }}>
            <Box padding="400" borderBlockEndWidth="025" borderColor="border">
              <BlockStack gap="300">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingSm">Preview</Text>
                  {ctx.locales.length > 1 ? (
                    <Select
                      label="Language"
                      labelInline
                      options={ctx.locales.map((l) => ({ label: l.toUpperCase(), value: l }))}
                      value={previewLocale}
                      onChange={setPreviewLocale}
                    />
                  ) : null}
                </InlineStack>
                <RangeSlider
                  label={qty ? "Items in cart" : "Cart subtotal"}
                  min={0}
                  max={sliderMax}
                  step={qty ? 1 : Math.max(1, Math.round(sliderMax / 200))}
                  value={Math.min(simValue, sliderMax)}
                  onChange={setSimValue}
                  output
                  suffix={<Text as="span" variant="bodySm">{qty ? `${Math.min(simValue, sliderMax)} items` : formatMoney(Math.min(simValue, sliderMax), ctx.currency)}</Text>}
                />
              </BlockStack>
            </Box>
            <iframe
              ref={iframeRef}
              title="Progress bar preview"
              srcDoc={previewDoc}
              sandbox="allow-scripts"
              onLoad={postPreview}
              style={{ border: 0, width: "100%", flex: 1, display: "block" }}
            />
          </div>
        )}

        <SaveBar id="offer-save-bar" open={isDirty || isSaving}>
          <button variant="primary" onClick={handleSave} loading={isSaving ? "" : undefined}>
            {status === "ACTIVE" ? "Save & publish" : "Save"}
          </button>
          <button onClick={handleDiscard}>Discard</button>
        </SaveBar>
      </Page>
    </div>
  );
}
