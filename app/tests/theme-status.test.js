import { test } from "node:test";
import assert from "node:assert/strict";
import { embedEnabled } from "../services/theme.server.js";

const data = (disabled) => `/* auto-generated */
{"current":{"blocks":{"123":{"type":"shopify://apps/ribbon/blocks/ribbon-embed/abc","disabled":${disabled},"settings":{}}}}}`;

test("app embed detection reads settings_data.json", () => {
  assert.equal(embedEnabled(data(false)), true);
  assert.equal(embedEnabled(data(true)), false);
  assert.equal(embedEnabled('{"current":{}}'), false);
});
