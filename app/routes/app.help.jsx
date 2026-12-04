import { useLoaderData } from "react-router";
import { Badge, BlockStack, Box, Button, Card, InlineStack, Layout, Page, Text } from "@shopify/polaris";
import { ClipboardIcon } from "@shopify/polaris-icons";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { themeStatus } from "../services/theme.server";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  return { theme: await themeStatus(admin, session.shop) };
};

const SNIPPETS = {
  drawer: '<div data-ribbon-bar data-ribbon-location="drawer"></div>',
  page: '<div data-ribbon-bar data-ribbon-location="page"></div>',
  product: '<div data-ribbon-bar data-ribbon-location="product"></div>',
  refresh: `document.addEventListener('ribbon:cart-updated', (event) => {
  event.preventDefault(); // Ribbon skips its own redraw
  // redraw the drawer your theme's way (event.detail.cart = the new cart)
});`,
};

function Code({ code }) {
  const shopify = useAppBridge();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      shopify.toast.show("Copied");
    } catch {
      shopify.toast.show("Select the code and copy it manually", { isError: true });
    }
  };
  return (
    <Box background="bg-surface-secondary" borderRadius="200" padding="300" borderColor="border" borderWidth="025">
      <InlineStack align="space-between" blockAlign="start" gap="300" wrap={false}>
        <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontFamily: "var(--p-font-family-mono)", fontSize: "var(--p-font-size-275)", lineHeight: 1.5 }}>{code}</pre>
        <Button icon={ClipboardIcon} variant="tertiary" accessibilityLabel="Copy code" onClick={copy} />
      </InlineStack>
    </Box>
  );
}

function Step({ n, title, children }) {
  return (
    <InlineStack gap="400" blockAlign="start" wrap={false}>
      <Box minWidth="28px">
        <div style={{ width: 28, height: 28, borderRadius: "50%", display: "grid", placeItems: "center", background: "var(--p-color-bg-fill-secondary)", fontWeight: 600 }}>{n}</div>
      </Box>
      <BlockStack gap="200">
        <Text as="h3" variant="headingSm">{title}</Text>
        {children}
      </BlockStack>
    </InlineStack>
  );
}

export default function Help() {
  const { theme } = useLoaderData();
  return (
    <Page title="Help & Support" subtitle="Switch Ribbon on in your theme, place the bar, then activate an offer.">
      <TitleBar title="Help & Support" />
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="500">
                <Text as="h2" variant="headingMd">Theme setup</Text>
                <Step n="1" title="Turn on the app embed">
                  <Text as="p" tone="subdued">
                    Theme editor → App embeds → switch on <strong>Ribbon</strong> and save. This loads Ribbon on every page;
                    nothing to upload.
                  </Text>
                  <InlineStack><Button url={theme.activateUrl} target="_top">Open theme editor</Button></InlineStack>
                </Step>
                <Step n="2" title="Place the bar">
                  <Text as="p" tone="subdued">In the theme code, paste this where the bar should appear, above the items in the cart drawer:</Text>
                  <Code code={SNIPPETS.drawer} />
                  <Text as="p" tone="subdued">On the cart page, and optionally under the add-to-cart button on product pages:</Text>
                  <Code code={SNIPPETS.page} />
                  <Code code={SNIPPETS.product} />
                </Step>
                <Step n="3" title="Nothing to wire up for cart updates">
                  <Text as="p" tone="subdued">
                    Ribbon notices cart changes on its own, adds or removes the free gift, and redraws the cart drawer and
                    cart page so the gift shows right away. Only if your theme should redraw the drawer its own way, listen
                    for the event and call <code>preventDefault()</code>:
                  </Text>
                  <Code code={SNIPPETS.refresh} />
                </Step>
                <Step n="4" title="Check the free gift can't be changed">
                  <Text as="p" tone="subdued">
                    With <strong>Hide quantity and remove buttons on gifts</strong> on (offer → Advanced, on by default),
                    the gift row in the cart has no quantity selector or remove button. If they still show in your theme,
                    add <code>{'data-key="{{ item.key }}"'}</code> to the cart row element.
                  </Text>
                </Step>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Common questions</Text>
                <BlockStack gap="200">
                  <Text as="p" fontWeight="semibold">The bar doesn&apos;t show.</Text>
                  <Text as="p" tone="subdued">
                    Check that an offer is <strong>Active</strong>, the app embed is on, the bar is placed there, and the
                    offer&apos;s Placement includes it. Customers who don&apos;t match the eligibility rules, or visit
                    outside the schedule, don&apos;t see the bar.
                  </Text>
                  <Text as="p" fontWeight="semibold">A gift was added but charged at full price.</Text>
                  <Text as="p" tone="subdued">
                    It can&apos;t reach payment: the checkout rule blocks it and asks the customer to return to the cart,
                    where the gift is removed. Make sure “Ribbon gift guard” is on under Settings → Checkout → Checkout rules.
                  </Text>
                  <Text as="p" fontWeight="semibold">The gift is added but the drawer doesn&apos;t show it until I reload.</Text>
                  <Text as="p" tone="subdued">
                    Your theme&apos;s drawer may not be a normal theme section. Use the event in step 3 to redraw it the
                    theme&apos;s way. If the gift isn&apos;t added at all, call <code>window.Ribbon.sync()</code> after the theme changes the cart.
                  </Text>
                  <Text as="p" fontWeight="semibold">Switching it off quickly.</Text>
                  <Text as="p" tone="subdued">Set the offer to Draft and save. The bar disappears and no rewards apply.</Text>
                </BlockStack>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>

        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="300">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">Live theme</Text>
                  <Badge tone={theme.state === "installed" ? "success" : "warning"}>
                    {theme.state === "installed" ? "On" : theme.state === "missing" ? "Off" : "Unknown"}
                  </Badge>
                </InlineStack>
                <Text as="p" tone="subdued">
                  {theme.state === "installed"
                    ? `The Ribbon app embed is on in “${theme.themeName}”.`
                    : theme.state === "missing"
                      ? `The Ribbon app embed is off in “${theme.themeName}”.`
                      : "Ribbon can't read your theme yet."}
                </Text>
                {theme.state !== "installed" ? <InlineStack><Button url={theme.activateUrl} target="_top">Turn on app embed</Button></InlineStack> : null}
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Contact us</Text>
                <Text as="p" tone="subdued">Found a bug or need a hand with the theme setup? We usually reply within one business day.</Text>
                <InlineStack>
                  <Button url="mailto:developerhasan99@gmail.com" external variant="primary">Email support</Button>
                </InlineStack>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
