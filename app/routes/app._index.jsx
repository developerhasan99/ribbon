// Analytics dashboard (Kite-equivalent metrics, see services/analytics.server.js)
// + one-off backfill of historic orders.
import { useEffect } from "react";
import { Form, useActionData, useLoaderData, useNavigation, useRevalidator } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { daily, summary } from "../services/analytics.server";
import { pollBackfill, startBackfill } from "../services/backfill.server";

const RANGES = [7, 30, 90, 365];

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const days = Number(new URL(request.url).searchParams.get("days")) || 30;
  const to = new Date();
  const from = new Date(to - days * 864e5);
  const shopRes = await (await admin.graphql(`{ shop { currencyCode ianaTimezone } }`)).json();
  const { currencyCode, ianaTimezone } = shopRes.data.shop;
  const backfill = await pollBackfill(admin, session.shop).catch((e) => ({ error: String(e.message || e) }));
  const [s, series] = await Promise.all([
    summary(session.shop, from, to),
    daily(session.shop, from, to, ianaTimezone),
  ]);
  return { days, currencyCode, s, series, backfill };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const days = Number((await request.formData()).get("days")) || 60;
  return startBackfill(admin, session.shop, days);
};

export default function Dashboard() {
  const { days, currencyCode, s, series, backfill } = useLoaderData();
  const started = useActionData();
  const nav = useNavigation();
  const revalidator = useRevalidator();
  const running = backfill?.status || started?.started;

  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => revalidator.revalidate(), 5000);
    return () => clearTimeout(t);
  }, [running, revalidator, backfill]);

  const kr = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: currencyCode, maximumFractionDigits: 0 }).format(n);
  const pct = (n) => `${(n * 100).toFixed(1)}%`;
  const maxRev = Math.max(1, ...series.map((d) => d.revenue));

  const Tile = ({ label, value, sub, tone }) => (
    <s-box padding="base" borderWidth="base" borderRadius="base">
      <s-stack direction="block" gap="small-200">
        <s-text color="subdued">{label}</s-text>
        <s-heading>{value}</s-heading>
        {sub && <s-text tone={tone}>{sub}</s-text>}
      </s-stack>
    </s-box>
  );

  return (
    <s-page heading="Analytics">
      <s-section>
        <s-stack direction="inline" gap="small-200">
          {RANGES.map((d) => (
            <s-button key={d} href={`/app?days=${d}`} variant={d === days ? "primary" : "secondary"}>Last {d} days</s-button>
          ))}
        </s-stack>
      </s-section>

      {backfill?.error && <s-banner tone="critical" heading="Import failed">{backfill.error}</s-banner>}
      {backfill?.imported != null && <s-banner tone="success" heading="Import finished">{backfill.imported} historic orders imported.</s-banner>}
      {started?.error && <s-banner tone="critical" heading="Import not started">{started.error}</s-banner>}
      {running && <s-banner tone="info" heading="Importing historic orders…">{backfill?.objects ? `${backfill.objects} objects so far.` : "Starting."} This page refreshes by itself.</s-banner>}

      <s-section heading={`Performance (last ${days} days)`}>
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(200px, 1fr))" gap="base">
          <Tile label="Revenue from offer orders" value={kr(s.revenue)}
            sub={s.revenueChange == null ? "no previous data" : `${s.revenueChange >= 0 ? "+" : ""}${pct(s.revenueChange)} vs previous period`}
            tone={s.revenueChange >= 0 ? "success" : "critical"} />
          <Tile label="Orders with offers" value={s.offerOrders} sub={`${pct(s.offerRate)} of ${s.orders} orders`} />
          <Tile label="AOV with offer" value={kr(s.aov)} sub={`${s.aovLift >= 0 ? "+" : ""}${kr(s.aovLift)} vs ${kr(s.baseline)} baseline`} tone={s.aovLift >= 0 ? "success" : "critical"} />
          <Tile label="DER (reward cost ÷ revenue)" value={pct(s.der)} sub={`${kr(s.cost)} = gifts ${kr(s.giftCost)} + shipping ${kr(s.shippingCost)}`} />
        </s-grid>
      </s-section>

      <s-section heading="Free gifts">
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(200px, 1fr))" gap="base">
          <Tile label="Threshold hit rate" value={pct(s.hitRate)} sub={`${s.giftOrders} of ${s.orders} orders got a gift`} />
          <Tile label="Gifts given" value={s.giftsGiven} sub={`${kr(s.giftCost)} at list price`} />
          <Tile label="First-time buyers" value={pct(s.firstTimeRate)} sub="of offer orders" />
          <Tile label="Gift hunter rate" value={pct(s.giftHunterRate)} sub={s.giftHunterRate > 0.3 ? "High (over 30%)" : "Healthy (under 30%)"} tone={s.giftHunterRate > 0.3 ? "critical" : "success"} />
          <Tile label="Free-shipping orders" value={s.freeShippingOrders} />
        </s-grid>
      </s-section>

      <s-section heading="By goal">
        <s-table>
          <s-table-header-row>
            <s-table-header>Goal</s-table-header>
            <s-table-header format="numeric">Orders</s-table-header>
            <s-table-header format="numeric">AOV</s-table-header>
            <s-table-header format="numeric">Revenue</s-table-header>
            <s-table-header format="numeric">DER</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {s.tiers.map((t) => (
              <s-table-row key={t.tier}>
                <s-table-cell>{t.tier}</s-table-cell>
                <s-table-cell>{t.orders}</s-table-cell>
                <s-table-cell>{kr(t.aov)}</s-table-cell>
                <s-table-cell>{kr(t.revenue)}</s-table-cell>
                <s-table-cell>{pct(t.der)}</s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
      </s-section>

      <s-section heading={`Customer segments (${s.segments.customers} customers)`}>
        <s-stack direction="block" gap="small-200">
          {[["Loyalists", "buy with or without offers", s.segments.loyalists],
            ["First-timers", "one order so far", s.segments.firstTimers],
            ["Gift hunters", "only buy when an offer applies", s.segments.giftHunters]].map(([name, desc, n]) => (
            <s-text key={name}>{name} — {n} ({pct(s.segments.customers ? n / s.segments.customers : 0)}) · {desc}</s-text>
          ))}
        </s-stack>
      </s-section>

      <s-section heading="Daily revenue">
        <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 160 }}>
          {series.map((d) => (
            <div key={d.day} title={`${d.day}: ${kr(d.revenue)} · ${d.offerOrders}/${d.orders} orders with offer`}
              style={{ flex: 1, height: `${(d.revenue / maxRev) * 100}%`, minHeight: 1, background: "#303030", borderRadius: 2 }} />
          ))}
        </div>
        <s-text color="subdued">Hover a bar for the day's numbers.</s-text>
      </s-section>

      <s-section heading="Import order history">
        <s-paragraph>Imports past orders (including Kite gifts) so the numbers above include history. Safe to run again — existing orders are skipped.</s-paragraph>
        <Form method="post">
          <s-stack direction="inline" gap="base" alignItems="end">
            <s-select name="days" label="How far back">
              <s-option value="60">60 days</s-option>
              <s-option value="365">1 year</s-option>
              <s-option value="1095">3 years</s-option>
            </s-select>
            <s-button type="submit" {...(running || nav.state === "submitting" ? { disabled: true } : {})}>Import</s-button>
          </s-stack>
        </Form>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => boundary.headers(headersArgs);
