import { useLoaderData } from "react-router";
import { Badge, BlockStack, Box, Button, Card, InlineStack, Layout, List, Page, Text } from "@shopify/polaris";
import { ClipboardIcon } from "@shopify/polaris-icons";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { themeStatus } from "../services/theme.server";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  return { theme: await themeStatus(admin, session.shop) };
};

const SNIPPETS = {
  drawer: "{% render 'ribbon-progress', location: 'drawer' %}",
  page: "{% render 'ribbon-progress', location: 'page' %}",
  product: "{% render 'ribbon-progress', location: 'product' %}",
  sync: "window.Ribbon && window.Ribbon.sync();",
  refresh: `document.addEventListener('ribbon:cart-updated', () => {
  // re-render the cart drawer the way your theme does after cart/change, then:
  window.Ribbon.render();
});`,
  gift: `{% if item.properties._ribbon_gift %}
  <span class="ribbon-gift-badge">Gift</span>
{% else %}
  …quantity selector and remove button…
{% endif %}`,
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
    <Page title="Help & Support" subtitle="Add the progress bar to your theme, then create and activate an offer.">
      <TitleBar title="Help & Support" />
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="500">
                <Text as="h2" variant="headingMd">Theme setup</Text>
                <Text as="p" tone="subdued">
                  Do this on a <strong>duplicate</strong> of your live theme first (Online Store → Themes → … → Duplicate), test it, then publish.
                </Text>
                <Step n="1" title="Add the files">
                  <Text as="p" tone="subdued">
                    In the code editor, add <code>snippets/ribbon-progress.liquid</code>, <code>assets/ribbon.js</code> and{" "}
                    <code>assets/ribbon.css</code> from the Ribbon repository (<code>theme/</code> folder).
                  </Text>
                </Step>
                <Step n="2" title="Render the bar">
                  <Text as="p" tone="subdued">Above the line items in the cart drawer:</Text>
                  <Code code={SNIPPETS.drawer} />
                  <Text as="p" tone="subdued">On the cart page, and optionally under the add-to-cart button on product pages:</Text>
                  <Code code={SNIPPETS.page} />
                  <Code code={SNIPPETS.product} />
                </Step>
                <Step n="3" title="Tell Ribbon when the cart changes">
                  <Text as="p" tone="subdued">Wherever the theme finishes a cart add, change or update:</Text>
                  <Code code={SNIPPETS.sync} />
                  <Text as="p" tone="subdued">When Ribbon adds or removes a gift, refresh the drawer:</Text>
                  <Code code={SNIPPETS.refresh} />
                </Step>
                <Step n="4" title="Lock gift lines">
                  <Text as="p" tone="subdued">In the cart line markup (drawer and page), hide quantity and remove controls on gifts:</Text>
                  <Code code={SNIPPETS.gift} />
                </Step>
                <Step n="5" title="Turn the old app off in this theme copy">
                  <Text as="p" tone="subdued">Theme editor → App embeds → switch off Kite, and delete any Kite blocks in the cart.</Text>
                </Step>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Common questions</Text>
                <BlockStack gap="200">
                  <Text as="p" fontWeight="semibold">The bar doesn&apos;t show.</Text>
                  <Text as="p" tone="subdued">
                    Check that an offer is <strong>Active</strong>, the snippet is rendered in that place, and the
                    offer&apos;s Placement includes it. Customers who don&apos;t match the eligibility rules, or visit
                    outside the schedule, don&apos;t see the bar.
                  </Text>
                  <Text as="p" fontWeight="semibold">A gift was added but charged at full price.</Text>
                  <Text as="p" tone="subdued">
                    It can&apos;t reach payment: the checkout rule blocks it and asks the customer to return to the cart,
                    where the gift is removed. Make sure “Ribbon gift guard” is on under Settings → Checkout → Checkout rules.
                  </Text>
                  <Text as="p" fontWeight="semibold">Gifts aren&apos;t added in the side cart.</Text>
                  <Text as="p" tone="subdued">
                    The theme must call <code>Ribbon.sync()</code> after its own cart updates (step 3).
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
                    {theme.state === "installed" ? "Installed" : theme.state === "missing" ? "Not installed" : "Unknown"}
                  </Badge>
                </InlineStack>
                {theme.state === "missing" ? (
                  <>
                    <Text as="p" tone="subdued">Missing in “{theme.themeName}”:</Text>
                    <List>{theme.missing.map((f) => <List.Item key={f}>{f}</List.Item>)}</List>
                  </>
                ) : (
                  <Text as="p" tone="subdued">
                    {theme.state === "installed" ? `Ribbon files are in “${theme.themeName}”.` : "Ribbon can't read your themes yet."}
                  </Text>
                )}
                {theme.codeUrl ? <InlineStack><Button url={theme.codeUrl} external>Open theme</Button></InlineStack> : null}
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
