import { test } from "node:test";
import assert from "node:assert/strict";
import { interfaceResponse, latestVersion } from "./interface.js";
test("Legacy settings cannot load code from a publisher", async () => {
  const SITE = "https://example.org";
  for (const path of ["/", "/version.json"]) {
    const req = new Request(SITE + path + "?query=private", {
      headers: { cookie: "private" },
    });
    const r = await interfaceResponse(req, {
      SITE,
      SHARED_UPDATES: "on",
      ASSETS: {
        fetch: (r) => {
          assert.equal(r.url, SITE + path);
          assert.equal([...r.headers].length, 0);
          return "packaged";
        },
      },
    });
    assert.equal(r, "packaged");
  }
});
test("The optional release check accepts only a release ID, never code or links", async () => {
  const asset = { name: "FINMAP-Setup.html", state: "uploaded" };
  for (const tag of [
    "v2.0.0-0123456789ab",
    "javascript:invalid",
    "v2.0.0-0123456789ab<script>",
    null,
  ]) {
    const v = await latestVersion(async (url, o) => {
      assert.equal(
        url,
        "https://api.github.com/repos/ValliappanRamanathan-dev/FINMAP-Public/releases/latest",
      );
      assert.equal(o.redirect, "error");
      assert.equal(o.credentials, "omit");
      assert.deepEqual(Object.keys(o.headers), ["Accept", "User-Agent"]);
      assert.equal(o.body, undefined);
      return Response.json({ tag_name: tag, body: "private", assets: [asset] });
    });
    assert.equal(v, tag === "v2.0.0-0123456789ab" ? tag.slice(1) : null);
  }
});
