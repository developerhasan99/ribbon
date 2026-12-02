// Is Ribbon installed in the live theme? Best-effort: any failure (e.g. the
// read_themes scope not approved yet) reports "unknown" instead of breaking Home.
import { gql } from "./gql.server";

const FILES = ["snippets/ribbon-progress.liquid", "assets/ribbon.js", "assets/ribbon.css"];

export async function themeStatus(admin, shop) {
  try {
    const d = await gql(admin, `query($f: [String!]) {
      themes(first: 1, roles: [MAIN]) { nodes { id name files(filenames: $f, first: 10) { nodes { filename } } } }
    }`, { f: FILES });
    const theme = d.themes.nodes[0];
    if (!theme) return { state: "unknown" };
    const have = new Set(theme.files.nodes.map((n) => n.filename));
    const missing = FILES.filter((f) => !have.has(f));
    const id = theme.id.split("/").pop();
    return {
      state: missing.length ? "missing" : "installed",
      themeName: theme.name,
      missing,
      editorUrl: `https://${shop}/admin/themes/${id}/editor`,
      codeUrl: `https://admin.shopify.com/store/${shop.replace(".myshopify.com", "")}/themes/${id}`,
    };
  } catch (e) {
    console.error("[theme] " + e.message);
    return { state: "unknown" };
  }
}
