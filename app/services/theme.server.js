// Is the Ribbon app embed switched on in the live theme? Best-effort: any failure (e.g. the
// read_themes scope not approved yet) reports "unknown" instead of breaking the page.
import { gql } from "./gql.server.js";

/** Pure: settings_data.json text → is the ribbon-embed block present and not disabled? */
export function embedEnabled(settingsData) {
  const json = JSON.parse(String(settingsData).replace(/^\s*\/\*[\s\S]*?\*\//, ""));
  const blocks = Object.values(json.current?.blocks || {});
  return blocks.some((b) => String(b.type).includes("/blocks/ribbon-embed/") && !b.disabled);
}

export async function themeStatus(admin, shop) {
  const store = shop.replace(".myshopify.com", "");
  const activateUrl = `https://admin.shopify.com/store/${store}/themes/current/editor?context=apps&activateAppId=${process.env.SHOPIFY_API_KEY}/ribbon-embed`;
  try {
    const d = await gql(admin, `{
      themes(first: 1, roles: [MAIN]) { nodes { id name
        files(filenames: ["config/settings_data.json"], first: 1) { nodes { body { ... on OnlineStoreThemeFileBodyText { content } } } }
      } }
    }`);
    const theme = d.themes.nodes[0];
    const content = theme?.files.nodes[0]?.body?.content;
    if (!content) return { state: "unknown", activateUrl };
    return { state: embedEnabled(content) ? "installed" : "missing", themeName: theme.name, activateUrl };
  } catch (e) {
    console.error("[theme] " + e.message);
    return { state: "unknown", activateUrl };
  }
}
