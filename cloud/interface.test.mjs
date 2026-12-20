import { test } from "node:test";
import assert from "node:assert/strict";
import { Script, runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { compatible, interfaceResponse } from "./interface.js";
const asset = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const ui = {
  app: "FINMAP",
  protocol: 1,
  release: "1.1.2-0123456789ab",
  ledger: asset("docs/ledger.js"),
  appCode: asset("docs/app.js"),
  banks: asset("docs/connections.js"),
  style: asset("docs/style.css"),
};
const env = {
  SITE: "https://finmap.test.workers.dev",
  SHARED_UPDATES: "on",
  ASSETS: {
    fetch: () =>
      new Response(
        asset("index.html").replace(
          '<html lang="en">',
          '<html data-cloud data-release="local">',
        ),
        { headers: { etag: "local" } },
      ),
  },
};
const request = (path = "/") =>
  new Request(env.SITE + path + "?private=sentinel", {
    headers: { Cookie: "test-cookie", Authorization: "secret" },
  });
test("Shared UI sends no browser credentials, user URL or ledger to the publisher", async () => {
  const get = async (url, opts) => {
    assert.equal(new URL(url).pathname, "/FINMAP-Public/interface.json");
    assert.equal(new URL(url).search, "");
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.redirect, "manual");
    assert.deepEqual(opts.headers, { Accept: "application/json" });
    assert.equal(opts.body, undefined);
    return Response.json(ui);
  };
  const root = await interfaceResponse(request(), env, get);
  const html = await root.text();
  assert(html.includes(ui.appCode));
  assert(html.includes(ui.release));
  assert(html.includes(ui.banks));
  assert(!html.includes('src="connections.js'));
  assert(!root.headers.has("etag"));
  assert.match(
    root.headers.get("content-security-policy"),
    /connect-src 'self'/,
  );
  assert.deepEqual(
    await (await interfaceResponse(request("/version.json"), env, get)).json(),
    { app: ui.app, release: ui.release },
  );
});
test("Unavailable or incompatible UI falls back locally without initiating reload", async () => {
  for (const get of [
    async () => {
      throw Error("offline");
    },
    async () => Response.redirect("https://example.org"),
    async () => Response.json({ ...ui, protocol: 2 }),
    async () => Response.json({ ...ui, style: "</style>".repeat(20) }),
  ]) {
    assert(
      (await (await interfaceResponse(request(), env, get)).text()).includes(
        'data-release="local"',
      ),
    );
    assert.equal(
      (await interfaceResponse(request("/version.json"), env, get)).status,
      503,
    );
  }
  assert.equal(compatible({ ...ui, release: "malformed" }), false);
});
test("Owner can disable shared code", async () => {
  let attempted = false;
  await interfaceResponse(
    request(),
    { ...env, SHARED_UPDATES: "off" },
    async () => {
      attempted = true;
    },
  );
  assert.equal(attempted, false);
});

test("The release loads as classic scripts and Files identifies the running interface", () => {
  new Script([ui.ledger, ui.appCode, ui.banks].join("\n"));
  const code = ui.appCode.slice(
    ui.appCode.indexOf("function updateSource()"),
    ui.appCode.indexOf("function statements()"),
  );
  function show(isCloud, bundled) {
    return runInNewContext(code + "\nupdateSource()", {
      isCloud,
      $: (selector) => bundled && selector === 'script[src^="app.js"]',
      esc: String,
      document: { documentElement: { dataset: { release: ui.release } } },
    });
  }
  assert.equal(show(false, true), "");
  assert.match(show(true, false), /Shared interface/);
  assert.ok(show(true, false).includes(ui.release));
  assert.match(show(true, true), /Bundled interface/);
});
