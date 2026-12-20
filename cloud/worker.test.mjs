import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "./worker.js";
import { seal, unseal, random, hash, write, read } from "./store.js";
import { applyPage, snapshot } from "./banks.js";
async function env() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
  const DB = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        bind(...params) {
          return {
            run: () => ({ meta: statement.run(...params) }),
            first: () => statement.get(...params),
          };
        },
        first: () => statement.get(),
        all: () => ({ results: statement.all() }),
      };
    },
  };
  const SITE = "https://finmap.example.org";
  return { DB, SITE, DATA_KEY: random(), SETUP_HASH: await hash("local-test") };
}
async function post(e, path, data = {}, cookie = "") {
  return worker.fetch(
    new Request(e.SITE + "/api/" + path, {
      method: "POST",
      headers: {
        origin: e.SITE,
        "content-type": "application/json",
        "X-FINMAP": "local",
        cookie,
      },
      body: JSON.stringify(data),
    }),
    e,
  );
}
test("A public visitor cannot access the ledger, start bank linking or claim an account without the setup key", async () => {
  const e = await env();
  for (const path of [
    "release",
    "save",
    "load",
    "snapshot",
    "start",
    "remove",
    "sync",
    "finish",
  ])
    assert.equal((await post(e, path)).status, 401);
  assert.equal((await post(e, "options", { code: "wrong" })).status, 403);
  const { options, register } = await (
    await post(e, "options", { code: "local-test" })
  ).json();
  assert.equal(register, true);
  assert.equal(options.rp.id, "finmap.example.org");
  assert.equal(options.authenticatorSelection.userVerification, "required");
});
test("D1 stores ciphertext and rejects conflicting edits from two devices", async () => {
  const e = await env();
  const entries = {
    rows: [
      {
        name: "Test purchase",
        cents: -135,
        date: "2026-01-09",
        account: "Checking",
        cat: "Other",
      },
    ],
    overrides: {},
  };
  await write(e, "ledger", 0, entries);
  assert(
    !e.DB.prepare("SELECT ciphertext FROM records")
      .first()
      .ciphertext.includes("Test purchase"),
  );
  await assert.rejects(write(e, "ledger", 0, {}), { status: 409 });
  assert.deepEqual((await read(e, "ledger")).value, entries);
  const encrypted = await seal(e, "bank:1", entries);
  await assert.rejects(unseal(e, "bank:2", encrypted));
});
test("Authenticated save, read, stale write and logout", async () => {
  const e = await env(),
    token = random();
  e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(token), random(), Date.now() + 60000)
    .run();
  const cookie = "__Host-finmap=" + token;
  const body = {
    rows: [
      {
        name: "Salary",
        date: "2026-03-01",
        account: "Test",
        cat: "Income",
        cents: 10000,
      },
    ],
    overrides: {},
  };
  assert.equal(
    (await post(e, "save", { ...body, rev: 0 }, cookie)).status,
    200,
  );
  assert.deepEqual(
    (await (await post(e, "load", {}, cookie)).json()).value,
    body,
  );
  assert.equal(
    (await post(e, "save", { ...body, rev: 0 }, cookie)).status,
    409,
  );
  await post(e, "logout", {}, cookie);
  assert.equal((await post(e, "load", {}, cookie)).status, 401);
});
test("Plaid duplicate, pending, modified and removed transactions stay consistent. Tokens never reach the browser.", () => {
  const bank = { rows: {}, accounts: {}, token: "example-sensitive", id: "1" };
  const row = {
    account_id: "a",
    transaction_id: "x",
    name: "Food",
    iso_currency_code: "USD",
    date: "2026-12-01",
    amount: 2.75,
  };
  const page = {
    accounts: [{ name: "Visa", type: "credit", account_id: "a" }],
    added: [row, row, { ...row, pending: true, transaction_id: "pending" }],
    modified: [],
    removed: [],
    next_cursor: "cursor",
  };
  applyPage(bank, page);
  assert.equal(Object.keys(bank.rows).length, 1);
  assert.equal(bank.rows.x.cents, -275);
  applyPage(bank, {
    ...page,
    added: [],
    modified: [{ ...row, amount: -2.75 }],
  });
  assert.equal(bank.rows.x.cents, 275);
  assert(
    !JSON.stringify(snapshot({}, [{ value: bank }])).includes(
      "example-sensitive",
    ),
  );
  applyPage(bank, { ...page, added: [], removed: [row] });
  assert.equal(Object.keys(bank.rows).length, 0);
});

test("Only signed-in owners can set up Plaid. Credentials never return in status or snapshots", async (t) => {
  const e = await env(),
    token = random(),
    cookie = "__Host-finmap=" + token;
  e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(token), random(), Date.now() + 60000)
    .run();
  const page = async (cookie = "") =>
    worker.fetch(
      new Request(e.SITE + "/api/plaid-setup", { headers: { cookie } }),
      e,
    );
  assert.equal((await page()).status, 303);
  const form = await page(cookie);
  assert.equal(form.status, 200);
  assert.match(
    form.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  assert.match(form.headers.get("cache-control"), /no-store/);
  assert.doesNotMatch(await form.text(), /script src=/);
  const settings = { client: random(), secret: random() };
  const send = (action, body = {}) =>
    post(e, action, { env: "production", ...body }, cookie);
  assert.equal((await post(e, "configure-plaid", settings)).status, 401);
  assert.equal(
    (await send("configure-plaid", { client: "wrong" })).status,
    400,
  );
  const initial = globalThis.fetch;
  t.after(() => (globalThis.fetch = initial));
  const calls = [];
  let valid = false;
  globalThis.fetch = async (url, opts) => {
    assert.equal(new URL(url).origin, "https://production.plaid.com");
    assert.equal(opts.redirect, "manual");
    const body = JSON.parse(opts.body);
    assert.equal(body.secret, settings.secret);
    assert.equal(body.client_id, settings.client);
    const path = new URL(url).pathname;
    calls.push(path);
    if (!valid)
      return Response.json({ error_code: settings.secret }, { status: 400 });
    if (path === "/institutions/get")
      return Response.json({ institutions: [] });
    if (path === "/link/token/create") {
      assert.equal(
        body.hosted_link.completion_redirect_uri,
        e.SITE + "/?connections=return",
      );
      assert.deepEqual(body.products, ["transactions"]);
      return Response.json({
        hosted_link_url: "https://secure.plaid.com/test",
        link_token: "fake-token",
        expiration: new Date(Date.now() + 60000).toISOString(),
      });
    }
    if (path === "/link/token/get")
      return Response.json({
        link_sessions: [
          {
            results: {
              item_add_results: [
                { public_token: "fake-public", institution: { name: "Demo" } },
              ],
            },
          },
        ],
      });
    if (path === "/item/public_token/exchange")
      return Response.json({ access_token: "fake-access" });
    if (path === "/transactions/sync")
      return Response.json({
        added: [],
        modified: [],
        removed: [],
        accounts: [],
        has_more: false,
        next_cursor: "done",
      });
    throw Error("Unexpected API call");
  };
  const failure = await send("configure-plaid", settings);
  assert.equal(failure.status, 400);
  assert(!(await failure.text()).includes(settings.secret));
  assert.equal((await read(e, "plaid-config")).rev, 0);
  valid = true;
  assert.deepEqual(await (await send("configure-plaid", settings)).json(), {
    ok: true,
  });
  assert.deepEqual((await read(e, "plaid-config")).value, settings);
  assert(
    !e.DB.prepare("SELECT ciphertext FROM records WHERE id='plaid-config'")
      .first()
      .ciphertext.includes(settings.secret),
  );
  assert.equal((await send("configure-plaid", settings)).status, 409);
  assert.equal((await page(cookie)).status, 303);
  assert.deepEqual(calls, ["/institutions/get", "/institutions/get"]);
  assert.equal((await send("start")).status, 403);
  assert.equal((await send("start", { confirm: "LINK" })).status, 200);
  assert.equal((await send("start", { confirm: "LINK" })).status, 409);
  assert.equal((await send("finish")).status, 200);
  assert.equal((await send("sync")).status, 200);
  for (const action of ["status", "snapshot"]) {
    const data = await (await send(action)).json();
    assert.equal(data.ready, true);
    if (action === "snapshot") assert.equal(data.items[0].name, "Demo");
    for (const s of [
      settings.client,
      settings.secret,
      "fake-access",
      "fake-token",
    ])
      assert(!JSON.stringify(data).includes(s));
  }
  const bound = { ...e, PLAID_CLIENT_ID: random(), PLAID_SECRET: random() };
  assert.equal(
    (await post(bound, "configure-plaid", settings, cookie)).status,
    409,
  );
});

test("Upgrading a populated installation preserves the owner, encrypted ledger and bank records", async () => {
  const e = await env();
  await e.DB.prepare("INSERT INTO owner VALUES(1,?)")
    .bind(JSON.stringify({ id: random(), publicKey: random(), counter: 2 }))
    .run();
  for (const id of ["ledger", "plaid-config", "bank:example"])
    await write(e, id, 0, { test: random() });
  const snapshot = async () =>
    JSON.stringify(
      await Promise.all(
        ["owner", "records"].map((name) =>
          e.DB.prepare("SELECT * FROM " + name).all(),
        ),
      ),
    );
  const before = await snapshot();
  const next = {
    ...e,
    SHARED_UPDATES: "on",
    ASSETS: {
      fetch: () =>
        Response.json({ app: "FINMAP", release: "2.0.0-123456789abc" }),
    },
  };
  for (const path of ["/", "/version.json"])
    assert.equal(
      (await worker.fetch(new Request(e.SITE + path), next)).status,
      200,
    );
  const options = await (await post(next, "options")).json();
  assert.equal(options.register, false);
  assert.equal(await snapshot(), before);
  for (const id of ["ledger", "plaid-config", "bank:example"])
    assert.equal((await read(next, id)).rev, 1);
});

test("Custom categories persist with rows and bank overrides and reject invalid definitions", async () => {
  const e = await env(),
    token = random();
  await e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(token), random(), Date.now() + 60000)
    .run();
  const cookie = "__Host-finmap=" + token;
  const custom = {
    name: "Art & music",
    type: "Bill",
    icon: "music",
    color: "#008893",
  };
  const body = {
    rows: [
      {
        name: "Lesson",
        account: "Checking",
        date: "2026-01-01",
        cents: -500,
        cat: custom.name,
      },
    ],
    overrides: { "bank:row": custom.name },
    custom: [custom],
  };
  const save = (custom, rev = 0) =>
    post(e, "save", { ...body, custom, rev }, cookie);
  assert.equal((await save([custom])).status, 200);
  assert.deepEqual(
    (await (await post(e, "load", {}, cookie)).json()).value,
    body,
  );
  for (const change of [
    { name: "<img>" },
    { icon: "unknown" },
    { color: "red" },
    { type: "Transfers" },
    { name: "dining" },
    { name: "constructor" },
  ])
    assert.equal((await save([{ ...custom, ...change }], 1)).status, 400);
  for (const list of [[], [custom, custom], null, Array(101).fill(custom)])
    assert.equal((await save(list, 1)).status, 400);
  assert.equal(
    (await post(e, "save", { rows: [], overrides: {}, rev: 1 }, cookie)).status,
    409,
  );
  assert.deepEqual((await read(e, "ledger")).value, body);
});
