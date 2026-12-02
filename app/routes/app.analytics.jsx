import { useEffect, useMemo, useState } from "react";
import { useFetcher, useLoaderData, useNavigate, useRevalidator } from "react-router";
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  ButtonGroup,
  Card,
  DatePicker,
  EmptyState,
  Icon,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Page,
  Popover,
  ProgressBar,
  Select,
  Text,
  Tooltip,
} from "@shopify/polaris";
import { CalendarIcon, InfoIcon } from "@shopify/polaris-icons";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { daily, summary } from "../services/analytics.server";
import { pollBackfill, startBackfill } from "../services/backfill.server";
import { listOffers, shopFacts } from "../services/offers.server";
import { REWARD_LABEL, formatMoney, formatNumber, formatPercent } from "../components/format";

const DAY = 864e5;
const PRESETS = [
  { id: "7", label: "Last 7 days" },
  { id: "30", label: "Last 30 days" },
  { id: "90", label: "Last 90 days" },
  { id: "qtd", label: "Quarter to date" },
];

function rangeFrom(url) {
  const p = url.searchParams;
  const to = p.get("to") ? new Date(`${p.get("to")}T23:59:59.999Z`) : new Date();
  if (p.get("from")) return { id: "custom", from: new Date(`${p.get("from")}T00:00:00Z`), to };
  const id = p.get("range") || "30";
  if (id === "qtd") {
    const now = new Date();
    return { id, from: new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1)), to };
  }
  return { id, from: new Date(to - Number(id) * DAY), to };
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const range = rangeFrom(new URL(request.url));
  const [facts, offers, backfill] = await Promise.all([
    shopFacts(admin),
    listOffers(session.shop),
    pollBackfill(admin, session.shop).catch((e) => ({ error: String(e.message || e) })),
  ]);
  const [s, series] = await Promise.all([
    summary(session.shop, range.from, range.to),
    daily(session.shop, range.from, range.to, facts.ianaTimezone),
  ]);
  // Goal ids -> readable names, newest offers first (ids like t1 repeat across offers).
  const goalNames = { free_shipping: "Free shipping (any goal)" };
  for (const o of [...offers].reverse()) {
    for (const g of o.settings?.goals || []) {
      const what = g.reward?.type === "gift" ? g.gift?.title || "Free gift" : REWARD_LABEL[g.reward?.type];
      goalNames[g.id] = `${what} · ${o.name}`;
    }
  }
  return {
    range: { id: range.id, from: range.from.toISOString(), to: range.to.toISOString() },
    currency: facts.currencyCode,
    s,
    series,
    backfill,
    goalNames,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const days = Number((await request.formData()).get("days")) || 60;
  return startBackfill(admin, session.shop, days);
};

function Metric({ label, help, value, detail, tone }) {
  return (
    <Card>
      <BlockStack gap="100">
        <InlineStack gap="100" blockAlign="center">
          <Text as="span" variant="bodyMd" tone="subdued">{label}</Text>
          {help ? (
            <Tooltip content={help} dismissOnMouseOut>
              <Icon source={InfoIcon} tone="subdued" />
            </Tooltip>
          ) : null}
        </InlineStack>
        <Text as="p" variant="headingLg">{value}</Text>
        {detail ? <Text as="span" variant="bodySm" tone={tone ?? "subdued"}>{detail}</Text> : null}
      </BlockStack>
    </Card>
  );
}

/** Daily revenue bars with offer-order share; plain SVG, Polaris tokens. */
function DailyChart({ series, currency }) {
  const [hover, setHover] = useState(null);
  if (!series.length) {
    return <Box padding="800"><Text as="p" alignment="center" tone="subdued">No orders in this period.</Text></Box>;
  }
  const max = Math.max(1, ...series.map((d) => d.revenue));
  const W = 100 / series.length;
  const ticks = [0, 0.5, 1].map((f) => max * f);
  const h = hover != null ? series[hover] : null;
  return (
    <BlockStack gap="300">
      <InlineStack gap="400" blockAlign="center">
        <InlineStack gap="150" blockAlign="center"><span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--p-color-bg-fill-brand)" }} /><Text as="span" variant="bodySm">Revenue</Text></InlineStack>
        <InlineStack gap="150" blockAlign="center"><span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--p-color-bg-fill-success)" }} /><Text as="span" variant="bodySm">Share from offer orders</Text></InlineStack>
        <Text as="span" variant="bodySm" tone="subdued">
          {h ? `${new Date(h.day).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: ${formatMoney(h.revenue, currency)} · ${h.offerOrders} of ${h.orders} orders with an offer` : "Hover a day for details"}
        </Text>
      </InlineStack>
      <div style={{ display: "grid", gridTemplateColumns: "64px 1fr", gap: 8 }}>
        <div style={{ position: "relative", height: 200 }}>
          {ticks.map((t, i) => (
            <div key={i} style={{ position: "absolute", right: 0, bottom: `${(t / max) * 100}%`, transform: "translateY(50%)" }}>
              <Text as="span" variant="bodyXs" tone="subdued">{formatMoney(t, currency)}</Text>
            </div>
          ))}
        </div>
        <div style={{ position: "relative", height: 200, borderBottom: "var(--p-border-width-025) solid var(--p-color-border)" }} onMouseLeave={() => setHover(null)}>
          {[0.5, 1].map((f) => (
            <div key={f} style={{ position: "absolute", left: 0, right: 0, bottom: `${f * 100}%`, borderTop: "var(--p-border-width-025) dashed var(--p-color-border-secondary)" }} />
          ))}
          {series.map((d, i) => {
            const total = (d.revenue / max) * 100;
            const share = d.orders ? d.offerOrders / d.orders : 0;
            return (
              <div
                key={d.day}
                onMouseEnter={() => setHover(i)}
                style={{ position: "absolute", bottom: 0, left: `${i * W}%`, width: `${W}%`, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center" }}
              >
                <div style={{ width: "70%", maxWidth: 28, height: `${total}%`, minHeight: d.revenue ? 2 : 0, borderRadius: "3px 3px 0 0", overflow: "hidden", display: "flex", flexDirection: "column-reverse", background: "var(--p-color-bg-fill-brand)", opacity: hover == null || hover === i ? 1 : 0.55 }}>
                  <div style={{ height: `${share * 100}%`, background: "var(--p-color-bg-fill-success)" }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <InlineStack align="space-between">
        <Text as="span" variant="bodyXs" tone="subdued">{new Date(series[0].day).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</Text>
        <Text as="span" variant="bodyXs" tone="subdued">{new Date(series[series.length - 1].day).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</Text>
      </InlineStack>
    </BlockStack>
  );
}

function RangePicker({ range }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => ({ month: new Date(range.to).getMonth(), year: new Date(range.to).getFullYear() }));
  const [selected, setSelected] = useState({ start: new Date(range.from), end: new Date(range.to) });
  const day = (d) => d.toISOString().slice(0, 10);
  return (
    <InlineStack gap="200" blockAlign="center">
      <ButtonGroup variant="segmented">
        {PRESETS.map((p) => (
          <Button key={p.id} pressed={range.id === p.id} onClick={() => navigate(`/app/analytics?range=${p.id}`)}>{p.label}</Button>
        ))}
      </ButtonGroup>
      <Popover
        active={open}
        onClose={() => setOpen(false)}
        activator={<Button icon={CalendarIcon} pressed={range.id === "custom"} onClick={() => setOpen((o) => !o)}>Custom</Button>}
      >
        <Box padding="400" minWidth="300px">
          <BlockStack gap="300">
            <DatePicker
              month={month.month}
              year={month.year}
              onMonthChange={(m, y) => setMonth({ month: m, year: y })}
              onChange={setSelected}
              selected={selected}
              allowRange
              disableDatesAfter={new Date()}
            />
            <InlineStack align="end">
              <Button variant="primary" onClick={() => { setOpen(false); navigate(`/app/analytics?from=${day(selected.start)}&to=${day(selected.end)}`); }}>Apply</Button>
            </InlineStack>
          </BlockStack>
        </Box>
      </Popover>
    </InlineStack>
  );
}

export default function Analytics() {
  const { range, currency, s, series, backfill, goalNames } = useLoaderData();
  const importer = useFetcher();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();
  const [days, setDays] = useState("60");
  const running = backfill?.status || importer.data?.started;

  useEffect(() => {
    if (!running) return undefined;
    const t = setTimeout(() => revalidator.revalidate(), 5000);
    return () => clearTimeout(t);
  }, [running, revalidator, backfill]);

  useEffect(() => {
    if (backfill?.imported != null) shopify.toast.show(`Imported ${backfill.imported} orders`);
  }, [backfill?.imported, shopify]);

  const m = (n) => formatMoney(n, currency);
  const label = range.id === "custom"
    ? `${new Date(range.from).toLocaleDateString()} – ${new Date(range.to).toLocaleDateString()}`
    : PRESETS.find((p) => p.id === range.id)?.label;
  const seg = s.segments;
  const segPct = (n) => (seg.customers ? n / seg.customers : 0);
  const derTone = s.der > 0.3 ? "critical" : s.der > 0.15 ? "caution" : "success";

  const insight = useMemo(() => {
    if (!seg.customers) return null;
    if (s.giftHunterRate > 0.3) return `${formatPercent(s.giftHunterRate)} of customers only buy when an offer applies. Consider raising thresholds.`;
    return `${formatPercent(segPct(seg.loyalists))} are loyalists who buy with or without offers. ${formatPercent(segPct(seg.firstTimers))} are first-time buyers — a post-purchase email could turn them into repeat customers.`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, seg]);

  return (
    <Page title="Analytics" subtitle="How your progress bar offers drive orders and order value.">
      <TitleBar title="Analytics" />
      <BlockStack gap="500">
        <RangePicker range={range} />

        {backfill?.error ? <Banner tone="critical" title="Import failed">{backfill.error}</Banner> : null}
        {importer.data?.error ? <Banner tone="critical" title="Import not started">{importer.data.error}</Banner> : null}
        {running ? (
          <Banner tone="info" title="Importing order history…">
            {backfill?.objects ? `${formatNumber(backfill.objects)} records read so far.` : "Starting."} This page refreshes by itself.
          </Banner>
        ) : null}

        {s.offerOrders === 0 && !running ? (
          <Card>
            <EmptyState
              heading="No orders with a Ribbon offer in this period"
              action={{ content: "Import order history", onAction: () => importer.submit({ days: "365" }, { method: "POST" }) }}
              image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
            >
              <p>
                Only rewards given by Ribbon are counted, never other apps or discount codes. Numbers appear after
                the first order that gets a Ribbon gift, shipping or order discount. Importing past orders gives the
                baseline (orders without any offer) more history.
              </p>
            </EmptyState>
          </Card>
        ) : (
          <>
            <BlockStack gap="200">
              <Text as="h2" variant="headingMd">Performance · {label}</Text>
              <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="400">
                <Metric
                  label="Revenue collected"
                  help="What customers paid on orders that got a Ribbon reward (after discounts)."
                  value={m(s.revenue)}
                  detail={s.revenueChange == null ? "No previous period data" : `${s.revenueChange >= 0 ? "+" : ""}${formatPercent(s.revenueChange)} vs previous period`}
                  tone={s.revenueChange == null ? undefined : s.revenueChange >= 0 ? "success" : "critical"}
                />
                <Metric
                  label="Orders with offers"
                  help="Orders that got a free gift, shipping discount or order discount from Ribbon. Other apps and discount codes never count."
                  value={formatNumber(s.offerOrders)}
                  detail={`${formatPercent(s.offerRate)} of ${formatNumber(s.orders)} orders`}
                />
                <Metric
                  label="Average order value"
                  help="Revenue ÷ orders, for orders with a Ribbon reward. Baseline = orders with no offer at all."
                  value={m(s.aov)}
                  detail={`${s.aovLift >= 0 ? "+" : ""}${m(s.aovLift)} vs ${m(s.baseline)} baseline`}
                  tone={s.aovLift >= 0 ? "success" : "critical"}
                />
                <Metric
                  label="DER"
                  help="Discount efficiency ratio: Ribbon reward cost ÷ revenue. Cost = gift list price + shipping and order discounts given. Lower is better."
                  value={formatPercent(s.der)}
                  detail={`${m(s.cost)} in rewards`}
                  tone={derTone}
                />
              </InlineGrid>
            </BlockStack>

            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">Free gifts</Text>
                <InlineGrid columns={{ xs: 2, md: 4 }} gap="400">
                  {[
                    ["AOV lift", `${s.aovLift >= 0 ? "+" : ""}${m(s.aovLift)}`, `vs ${m(s.baseline)} baseline`, "How much offers raise the average order."],
                    ["Threshold hit rate", formatPercent(s.hitRate), `${formatNumber(s.giftOrders)} of ${formatNumber(s.orders)} orders`, "Share of all orders that reached a gift and claimed it."],
                    ["First-time buyers", formatPercent(s.firstTimeRate), "of orders with an offer", "Offer orders that were the customer's first order."],
                    ["Gift hunter rate", formatPercent(s.giftHunterRate), s.giftHunterRate > 0.3 ? "High (over 30%)" : "Healthy (under 30%)", "Customers who only buy when an offer applies. Watch it if it goes over 30%."],
                  ].map(([l, v, d, help]) => (
                    <Box key={l} padding="300" background="bg-surface-secondary" borderRadius="200">
                      <BlockStack gap="100">
                        <InlineStack gap="100" blockAlign="center">
                          <Text as="span" variant="bodySm" tone="subdued">{l}</Text>
                          <Tooltip content={help}><Icon source={InfoIcon} tone="subdued" /></Tooltip>
                        </InlineStack>
                        <Text as="p" variant="headingMd">{v}</Text>
                        <Text as="span" variant="bodyXs" tone={l === "Gift hunter rate" && s.giftHunterRate > 0.3 ? "critical" : "subdued"}>{d}</Text>
                      </BlockStack>
                    </Box>
                  ))}
                </InlineGrid>
                <InlineStack gap="400">
                  <Text as="span" variant="bodySm" tone="subdued">{formatNumber(s.giftsGiven)} gifts given ({m(s.giftCost)} at list price)</Text>
                  <Text as="span" variant="bodySm" tone="subdued">{formatNumber(s.freeShippingOrders)} free-shipping orders</Text>
                </InlineStack>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">Daily revenue</Text>
                <DailyChart series={series} currency={currency} />
              </BlockStack>
            </Card>

            <Layout>
              <Layout.Section>
                <Card padding="0">
                  <Box padding="400"><Text as="h2" variant="headingMd">Goal performance</Text></Box>
                  <IndexTable
                    resourceName={{ singular: "goal", plural: "goals" }}
                    itemCount={s.tiers.length}
                    selectable={false}
                    headings={[{ title: "Goal" }, { title: "Orders", alignment: "end" }, { title: "AOV", alignment: "end" }, { title: "Revenue", alignment: "end" }, { title: "DER", alignment: "end" }]}
                    emptyState={<Box padding="400"><Text as="p" tone="subdued">No goals reached in this period.</Text></Box>}
                  >
                    {s.tiers.map((t, i) => (
                      <IndexTable.Row id={t.tier} key={t.tier} position={i}>
                        <IndexTable.Cell>
                          <BlockStack gap="0">
                            <Text as="span" fontWeight="semibold">{goalNames[t.tier] || (/^t\d+$/.test(t.tier) ? `Goal ${t.tier}` : "Kite rule")}</Text>
                            <Text as="span" variant="bodyXs" tone="subdued">{t.tier}</Text>
                          </BlockStack>
                        </IndexTable.Cell>
                        <IndexTable.Cell><Text as="span" alignment="end" numeric>{formatNumber(t.orders)}</Text></IndexTable.Cell>
                        <IndexTable.Cell><Text as="span" alignment="end" numeric>{m(t.aov)}</Text></IndexTable.Cell>
                        <IndexTable.Cell><Text as="span" alignment="end" numeric>{m(t.revenue)}</Text></IndexTable.Cell>
                        <IndexTable.Cell>
                          <InlineStack align="end"><Badge tone={t.der > 0.3 ? "critical" : t.der > 0.15 ? "warning" : "success"}>{formatPercent(t.der)}</Badge></InlineStack>
                        </IndexTable.Cell>
                      </IndexTable.Row>
                    ))}
                  </IndexTable>
                </Card>
              </Layout.Section>
              <Layout.Section variant="oneThird">
                <Card>
                  <BlockStack gap="400">
                    <InlineStack align="space-between">
                      <Text as="h2" variant="headingMd">Customer segments</Text>
                      <Text as="span" tone="subdued">{formatNumber(seg.customers)} customers</Text>
                    </InlineStack>
                    {[
                      ["Loyalists", seg.loyalists, "success", "Buy with or without an offer"],
                      ["First-timers", seg.firstTimers, "highlight", "One order so far"],
                      ["Gift hunters", seg.giftHunters, "critical", "Only buy when an offer applies"],
                    ].map(([n, v, tone, d]) => (
                      <BlockStack key={n} gap="150">
                        <InlineStack align="space-between">
                          <Text as="span" fontWeight="medium">{n}</Text>
                          <Text as="span" tone="subdued">{formatPercent(segPct(v))} ({formatNumber(v)})</Text>
                        </InlineStack>
                        <ProgressBar progress={segPct(v) * 100} tone={tone} size="small" />
                        <Text as="span" variant="bodyXs" tone="subdued">{d}</Text>
                      </BlockStack>
                    ))}
                    {insight ? <Banner tone="info">{insight}</Banner> : null}
                  </BlockStack>
                </Card>
              </Layout.Section>
            </Layout>
          </>
        )}

        <Card>
          <InlineStack align="space-between" blockAlign="end" gap="400">
            <BlockStack gap="100">
              <Text as="h2" variant="headingMd">Import order history</Text>
              <Text as="p" tone="subdued">
                Adds past orders so the baseline (orders without any offer) has more history. Only Ribbon rewards are
                ever counted as offers. Safe to run again: orders already imported are skipped.
              </Text>
            </BlockStack>
            <InlineStack gap="200" blockAlign="end">
              <Select
                label="How far back"
                labelHidden
                options={[{ label: "60 days", value: "60" }, { label: "1 year", value: "365" }, { label: "3 years", value: "1095" }]}
                value={days}
                onChange={setDays}
              />
              <Button onClick={() => importer.submit({ days }, { method: "POST" })} loading={importer.state !== "idle"} disabled={Boolean(running)}>Import</Button>
            </InlineStack>
          </InlineStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
