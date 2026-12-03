import { useCallback, useEffect, useState } from "react";
import { redirect, useFetcher, useLoaderData, useNavigate } from "react-router";
import {
  Badge,
  BlockStack,
  Box,
  Button,
  Card,
  EmptyState,
  Icon,
  IndexFilters,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Page,
  Text,
  useIndexResourceState,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import { AlertTriangleIcon, CheckCircleIcon } from "@shopify/polaris-icons";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  activateOffer,
  createOffer,
  deactivateOffer,
  deleteOffer,
  duplicateOffer,
  listOffers,
  shopFacts,
} from "../services/offers.server";
import { summary } from "../services/analytics.server";
import { themeStatus } from "../services/theme.server";
import { gql } from "../services/gql.server";
import { formatMoney, formatPercent, goalSummary } from "../components/format";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const to = new Date();
  const from = new Date(to - 30 * 864e5);
  const [offers, facts, stats, theme] = await Promise.all([
    listOffers(session.shop),
    shopFacts(admin),
    summary(session.shop, from, to).catch(() => null),
    themeStatus(admin, session.shop),
  ]);
  return {
    offers: offers.map((o) => ({
      id: o.id,
      name: o.name,
      status: o.status,
      updatedAt: o.updatedAt,
      summary: goalSummary(o.settings),
    })),
    currency: facts.currencyCode,
    stats,
    theme,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");
  const ids = JSON.parse(String(form.get("ids") ?? "[]"));

  if (intent === "create") {
    const loc = await gql(admin, `{ shopLocales(published: true) { locale primary } }`).catch(() => null);
    const primary = loc?.shopLocales.find((l) => l.primary)?.locale || "en";
    const offer = await createOffer(session.shop, { name: "Untitled offer", primaryLocale: primary });
    return redirect(`/app/offers/${offer.id}`);
  }

  const errors = [];
  for (const id of ids) {
    let r = { ok: true };
    if (intent === "activate") r = await activateOffer(admin, session.shop, id);
    else if (intent === "deactivate") r = await deactivateOffer(admin, session.shop, id);
    else if (intent === "duplicate") await duplicateOffer(session.shop, id);
    else if (intent === "delete") r = await deleteOffer(admin, session.shop, id);
    if (!r.ok) errors.push(...r.errors);
  }
  return { done: intent, errors };
};

function ThemeNotice({ theme }) {
  if (theme.state === "installed") return null;
  const unknown = theme.state === "unknown";
  return (
    <Box
      background="bg-surface-secondary"
      borderColor="border"
      borderWidth="025"
      borderStyle="dashed"
      borderRadius="300"
      padding="400"
    >
      <InlineStack align="space-between" blockAlign="center" gap="400">
        <InlineStack align="start" gap="400" blockAlign="center" wrap={false}>
          <Box background="bg-surface" borderColor="border" borderWidth="025" borderRadius="200" padding="300">
            <Icon source={AlertTriangleIcon} tone="caution" />
          </Box>
          <BlockStack gap="100" inlineAlign="start">
            <InlineStack align="start" gap="200" blockAlign="center">
              <Text as="h3" variant="headingSm">
                {unknown ? "Check your theme setup" : "Ribbon isn't switched on in the live theme"}
              </Text>
              <Badge tone="warning">{unknown ? "Not checked" : "App embed off"}</Badge>
            </InlineStack>
            <Text as="p" variant="bodyMd" tone="subdued">
              {unknown
                ? "Ribbon couldn't read your theme. Make sure the Ribbon app embed is on in the theme editor."
                : `Turn on the Ribbon app embed in “${theme.themeName}” so customers see the bar and get their gifts.`}
            </Text>
          </BlockStack>
        </InlineStack>
        <InlineStack gap="200">
          <Button url="/app/help">Setup guide</Button>
          <Button url={theme.activateUrl} target="_top" variant="primary">Turn on app embed</Button>
        </InlineStack>
      </InlineStack>
    </Box>
  );
}

function StatCard({ label, value, detail, tone }) {
  return (
    <Card>
      <BlockStack gap="100">
        <Text as="span" variant="bodyMd" tone="subdued">{label}</Text>
        <Text as="p" variant="headingLg" truncate>{value}</Text>
        {detail ? <Text as="span" variant="bodySm" tone={tone ?? "subdued"}>{detail}</Text> : null}
      </BlockStack>
    </Card>
  );
}

export default function Offers() {
  const { offers, currency, stats, theme } = useLoaderData();
  const fetcher = useFetcher();
  const createFetcher = useFetcher();
  const navigate = useNavigate();
  const shopify = useAppBridge();

  const active = offers.find((o) => o.status === "ACTIVE");
  const [queryValue, setQueryValue] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const { mode, setMode } = useSetIndexFiltersMode();

  const tabs = [
    { content: "All", id: "all" },
    { content: "Active", id: "active" },
    { content: "Drafts", id: "draft" },
  ].map((tab, index) => ({ ...tab, index, onAction: () => setSelectedTab(index) }));

  const filtered = offers.filter((o) => {
    if (selectedTab === 1 && o.status !== "ACTIVE") return false;
    if (selectedTab === 2 && o.status === "ACTIVE") return false;
    return !queryValue || o.name.toLowerCase().includes(queryValue.toLowerCase());
  });

  const resourceState = useIndexResourceState(filtered);
  const { selectedResources, allResourcesSelected, handleSelectionChange } = resourceState;

  const run = useCallback(
    (intent) => fetcher.submit({ intent, ids: JSON.stringify(selectedResources) }, { method: "POST" }),
    [fetcher, selectedResources],
  );

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data?.done) return;
    resourceState.clearSelection();
    if (fetcher.data.errors?.length) {
      shopify.toast.show(fetcher.data.errors[0], { isError: true, duration: 6000 });
      return;
    }
    const messages = {
      activate: "Offer is live",
      deactivate: "Offer switched off",
      duplicate: "Offer duplicated as a draft",
      delete: "Offer deleted",
    };
    shopify.toast.show(messages[fetcher.data.done] ?? "Done");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  const promotedBulkActions = [
    ...(selectedResources.length === 1 ? [{ content: "Activate", onAction: () => run("activate") }] : []),
    { content: "Deactivate", onAction: () => run("deactivate") },
    { content: "Duplicate", onAction: () => run("duplicate") },
    { content: "Delete", destructive: true, onAction: () => run("delete") },
  ];

  const create = () => createFetcher.submit({ intent: "create" }, { method: "POST" });
  const creating = createFetcher.state !== "idle";

  return (
    <Page
      title="Ribbon"
      subtitle="Cart progress bar offers: free gifts, free shipping and discounts that unlock as the cart grows."
      primaryAction={{ content: "Create offer", onAction: create, loading: creating }}
    >
      <TitleBar title="Ribbon" />
      <BlockStack gap="500">
        <ThemeNotice theme={theme} />

        <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="400">
          <StatCard
            label="Live offer"
            value={active ? active.name : "None"}
            detail={active ? active.summary : "Activate an offer to show the bar"}
            tone={active ? "success" : undefined}
          />
          {stats?.offerOrders ? (
            <>
              <StatCard
                label="Revenue from Ribbon offers · 30 days"
                value={formatMoney(stats.revenue, currency)}
                detail={stats.revenueChange != null ? `${stats.revenueChange >= 0 ? "+" : ""}${formatPercent(stats.revenueChange)} vs previous 30 days` : "First 30 days"}
                tone={stats.revenueChange != null ? (stats.revenueChange >= 0 ? "success" : "critical") : undefined}
              />
              <StatCard
                label="Orders with a Ribbon offer · 30 days"
                value={String(stats.offerOrders)}
                detail={`${formatPercent(stats.offerRate)} of ${stats.orders} orders`}
              />
              <StatCard
                label="AOV lift · 30 days"
                value={`${stats.aovLift >= 0 ? "+" : ""}${formatMoney(stats.aovLift, currency)}`}
                detail={`vs ${formatMoney(stats.baseline, currency)} for orders without any offer`}
                tone={stats.aovLift > 0 ? "success" : undefined}
              />
            </>
          ) : (
            <>
              <StatCard label="Revenue from Ribbon offers" value="—" detail="Counted from the first order that gets a Ribbon reward" />
              <StatCard label="Orders with a Ribbon offer" value="—" detail="No orders with a Ribbon reward yet" />
              <StatCard label="AOV lift" value="—" detail="Compared with orders that got no offer" />
            </>
          )}
        </InlineGrid>

        <Layout>
          <Layout.Section>
            <Card padding="0">
              {offers.length === 0 ? (
                <EmptyState
                  heading="Create your first offer"
                  action={{ content: "Create offer", onAction: create, loading: creating }}
                  image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
                >
                  <p>
                    Set goals like “spend 600 kr, get a free gift” and “spend 650 kr, get free shipping”.
                    Customers see their progress in the cart and rewards apply automatically.
                  </p>
                </EmptyState>
              ) : (
                <>
                  <IndexFilters
                    queryValue={queryValue}
                    queryPlaceholder="Search offers"
                    onQueryChange={setQueryValue}
                    onQueryClear={() => setQueryValue("")}
                    tabs={tabs}
                    selected={selectedTab}
                    onSelect={setSelectedTab}
                    filters={[]}
                    onClearAll={() => setQueryValue("")}
                    mode={mode}
                    setMode={setMode}
                    canCreateNewView={false}
                  />
                  <IndexTable
                    resourceName={{ singular: "offer", plural: "offers" }}
                    itemCount={filtered.length}
                    selectedItemsCount={allResourcesSelected ? "All" : selectedResources.length}
                    onSelectionChange={handleSelectionChange}
                    promotedBulkActions={promotedBulkActions}
                    headings={[{ title: "Offer" }, { title: "Status" }, { title: "Method" }, { title: "Last edited" }]}
                  >
                    {filtered.map((o, index) => (
                      <IndexTable.Row
                        id={o.id}
                        key={o.id}
                        position={index}
                        selected={selectedResources.includes(o.id)}
                        onClick={() => navigate(`/app/offers/${o.id}`)}
                      >
                        <IndexTable.Cell>
                          <BlockStack gap="050">
                            <Text as="span" variant="bodyMd" fontWeight="semibold">{o.name || "Untitled offer"}</Text>
                            <Text as="span" variant="bodySm" tone="subdued">{o.summary}</Text>
                          </BlockStack>
                        </IndexTable.Cell>
                        <IndexTable.Cell>
                          <Badge tone={o.status === "ACTIVE" ? "success" : undefined}>
                            {o.status === "ACTIVE" ? "Active" : "Draft"}
                          </Badge>
                        </IndexTable.Cell>
                        <IndexTable.Cell>
                          <Badge>Automatic</Badge>
                        </IndexTable.Cell>
                        <IndexTable.Cell>{new Date(o.updatedAt).toLocaleDateString()}</IndexTable.Cell>
                      </IndexTable.Row>
                    ))}
                  </IndexTable>
                </>
              )}
            </Card>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <BlockStack gap="400">
              <Card>
                <BlockStack gap="200">
                  <Text as="h2" variant="headingMd">How it works</Text>
                  <Text as="p" variant="bodyMd" tone="subdued">
                    <strong>Create</strong> an offer with up to five goals. Each goal unlocks a free gift,
                    a shipping discount or an order discount.
                  </Text>
                  <Text as="p" variant="bodyMd" tone="subdued">
                    <strong>Activate</strong> it. One offer is live at a time, so activating one switches
                    the previous offer off.
                  </Text>
                  <Text as="p" variant="bodyMd" tone="subdued">
                    <strong>Rewards are verified at checkout</strong> by Shopify itself. Nobody gets a gift
                    they didn&apos;t earn, even if the theme script fails.
                  </Text>
                </BlockStack>
              </Card>
              <Card>
                <BlockStack gap="200">
                  <InlineStack gap="200" blockAlign="center">
                    <Box>
                      <Icon
                        source={theme.state === "installed" ? CheckCircleIcon : AlertTriangleIcon}
                        tone={theme.state === "installed" ? "success" : "caution"}
                      />
                    </Box>
                    <Text as="h2" variant="headingMd">Theme</Text>
                  </InlineStack>
                  <Text as="p" variant="bodyMd" tone="subdued">
                    {theme.state === "installed"
                      ? `The Ribbon app embed is on in “${theme.themeName}”.`
                      : "Turn on the Ribbon app embed, then place the bar in your cart drawer and cart page."}
                  </Text>
                  <InlineStack>
                    <Button url="/app/help" variant="plain">Open setup guide</Button>
                  </InlineStack>
                </BlockStack>
              </Card>
            </BlockStack>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
