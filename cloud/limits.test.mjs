import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(
  new URL("../docs/connections.js", import.meta.url),
  "utf8",
);
const show = (data) =>
  runInNewContext(script + "\nbank = data; trialNotice()", {
    isCloud: true,
    data,
  });

test("Production explains the Trial limit without guessing remaining slots", () => {
  for (const n of [0, 1, 3, 10]) {
    const html = show({
      env: "production",
      items: Array(n).fill({}),
      rows: [],
    });
    assert.match(html, /10 lifetime connections/);
    assert.ok(
      html.includes(n + (n === 1 ? " link " : " links ") + "in this workspace"),
    );
    assert.match(html, /Duplicate connections count/);
    assert.match(html, /Disconnecting never restores/);
    assert.doesNotMatch(html, /remaining|slots left|[0-9] *\/ *10/);
  }
});
test("No misleading count during setup and no live warning in Sandbox", () => {
  assert.equal(show(null), "");
  assert.equal(show({ env: "sandbox", items: [], rows: [] }), "");
  const html = show({ env: "production", items: [], ready: false });
  assert.match(html, /10 lifetime connections/);
  assert.doesNotMatch(html, /links in this workspace/);
});
