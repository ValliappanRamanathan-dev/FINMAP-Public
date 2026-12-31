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

test("Accounts sync uses cached balances, tracks pending to posted, and never starts a new product", async (t) => {
  const e = await env(),
    id = "test",
    cookieToken = random(),
    cookie = "__Host-finmap=" + cookieToken;
  e.PLAID_CLIENT_ID = random();
  e.PLAID_SECRET = random();
  await e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(cookieToken), random(), Date.now() + 60000)
    .run();
  await write(e, "bank:" + id, 0, {
    name: "Example",
    token: "private-token",
    id,
    accounts: {},
    rows: {},
  });
  const before = globalThis.fetch;
  t.after(() => (globalThis.fetch = before));
  let pass = 0,
    active = false;
  const paths = [];
  const account = {
    name: "Gold",
    type: "credit",
    account_id: "private-id",
    balances: { current: 2600, iso_currency_code: "USD" },
  };
  const tx = {
    transaction_id: "t",
    account_id: account.account_id,
    name: "Shop",
    amount: 236,
    iso_currency_code: "USD",
    date: "2026-04-03",
    pending: true,
  };
  globalThis.fetch = async (url, opts) => {
    const path = new URL(url).pathname;
    paths.push(path);
    const out = Response.json.bind(Response);
    if (path === "/transactions/sync") {
      const posted = pass++ > 0;
      return out({
        accounts: [account],
        added: [
          posted
            ? {
                ...tx,
                transaction_id: "posted",
                pending_transaction_id: "t",
                pending: false,
              }
            : tx,
        ],
        removed: [],
        modified: [],
        next_cursor: "c" + pass,
        transactions_update_status: posted
          ? "HISTORICAL_UPDATE_COMPLETE"
          : "INITIAL_UPDATE_COMPLETE",
      });
    }
    if (path === "/accounts/get") return out({ accounts: [account] });
    if (path === "/item/get")
      return out({
        item: {
          available_products: ["liabilities"],
          billed_products: active
            ? ["transactions", "liabilities"]
            : ["transactions"],
        },
        status: {
          transactions: { last_successful_update: "2026-04-03T22:00:00Z" },
        },
      });
    if (path === "/liabilities/get")
      return out({
        liabilities: {
          credit: [
            {
              account_id: account.account_id,
              minimum_payment_amount: 50,
              next_payment_due_date: "2026-05-01",
              last_statement_issue_date: "2026-04-05",
              last_statement_balance: 2000,
            },
          ],
        },
      });
    throw Error("No extra calls");
  };
  const send = async (action, data = {}) =>
    post(e, action, { env: "production", ...data }, cookie);
  const initial = await (await send("initial-sync")).json();
  assert.equal(initial.rows.length, 0);
  const b = initial.items[0],
    a = b.accounts[0];
  assert.equal(b.pending.length, 1);
  assert.equal(b.history, "INITIAL_UPDATE_COMPLETE");
  assert.equal(a.current, 260000);
  const observed = (await (await send("balance-history")).json()).series[a.ref];
  assert.deepEqual(Object.values(observed), [260000]);
  assert.equal(b.bankUpdated, "2026-04-03T22:00:00Z");
  assert.deepEqual(paths, ["/transactions/sync", "/accounts/get", "/item/get"]);
  assert.doesNotMatch(JSON.stringify(initial), /private-token|private-id/);
  const form = {
    id,
    ref: a.ref,
    rev: b.rev,
    bill: {
      start: "2026-03-01",
      end: "2026-03-30",
      due: "2026-04-20",
      statement: 40000,
      minimum: null,
      remaining: 10000,
    },
  };
  assert.equal((await post(e, "bill", form)).status, 401);
  assert.equal(
    (await send("bill", { ...form, bill: { ...form.bill, start: "bad" } }))
      .status,
    400,
  );
  assert.equal((await send("bill", form)).status, 200);
  assert.equal((await send("bill", form)).status, 409);
  const posted = await (await send("sync")).json();
  assert.equal(posted.items[0].pending.length, 0);
  assert.equal(posted.rows[0].ref, a.ref);
  assert.equal(posted.items[0].accounts[0].manual.remaining, 10000);
  assert.equal(posted.items[0].history, "HISTORICAL_UPDATE_COMPLETE");
  assert.equal(paths.length, 6);
  await send("initial-sync");
  assert.equal(paths.length, 6);
  active = true;
  const existing = await (await send("sync")).json();
  assert.equal(existing.items[0].accounts[0].bill.statement, 200000);
  assert.equal(existing.items[0].accounts[0].bill.minimum, 5000);
  assert.equal(paths.filter((path) => path === "/liabilities/get").length, 1);
  assert.equal((await read(e, "ledger")).rev, 0);
});

test("Legacy sync retains a saved transaction and original cursor while recovering pending activity", async (t) => {
  const e = await env();
  e.PLAID_CLIENT_ID = random();
  e.PLAID_SECRET = random();
  const token = random(),
    cookie = "__Host-finmap=" + token;
  await e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(token), random(), Date.now() + 60000)
    .run();
  const row = {
    name: "Groceries",
    account: "Card",
    date: "2026-01-05",
    cents: -3900,
  };
  await write(e, "bank:example", 0, {
    id: "example",
    name: "Test",
    token: random(),
    accounts: { a: { label: "Card", type: "credit" } },
    rows: { existing: row },
    cursor: "previous",
  });
  const initial = globalThis.fetch;
  t.after(() => (globalThis.fetch = initial));
  const cursors = [];
  globalThis.fetch = async (url, opts) => {
    const page = JSON.parse(opts.body);
    if (url.endsWith("/transactions/sync")) {
      cursors.push(page.cursor);
      return Response.json({
        next_cursor: page.cursor ? "continuation" : "backfill",
        accounts: [],
        added: page.cursor
          ? []
          : [
              {
                account_id: "a",
                transaction_id: "hold",
                pending: true,
                amount: 17,
                iso_currency_code: "USD",
                date: "2026-01-06",
                name: "Hotel",
              },
            ],
        modified: [],
        removed: [],
        transactions_update_status: "HISTORICAL_UPDATE_COMPLETE",
      });
    }
    return Response.json({ error_code: "UNAVAILABLE" }, { status: 503 });
  };
  const result = await (
    await post(e, "sync", { env: "production" }, cookie)
  ).json();
  assert.deepEqual(cursors, ["previous", ""]);
  assert.equal(result.items[0].pending.length, 1);
  assert.equal(result.rows[0].ref, result.items[0].accounts[0].ref);
  assert.equal(result.items[0].balanceError, true);
  assert.equal(result.rows[0].pid, "example:existing");
  assert.equal((await read(e, "bank:example")).value.cursor, "continuation");
});

test("Planning data requires authentication, is encrypted separately and rejects conflicting saves", async () => {
  const e = await env(),
    secret = random(),
    cookie = "__Host-finmap=" + secret;
  await e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(secret), random(), Date.now() + 60000)
    .run();
  const plan = {
    reserve: 1200,
    entries: [{ date: "2026-11-25", name: "Medical invoice", cents: -4000 }],
    skip: ["Test stream"],
  };
  for (const path of ["plan", "save-plan"])
    assert.equal((await post(e, path, plan)).status, 401);
  const save = (p) => post(e, "save-plan", { ...plan, rev: 0, ...p }, cookie);
  assert.equal((await save({ reserve: -100 })).status, 400);
  assert.equal(
    (
      await save({
        entries: [{ date: "2026-02-30", name: "Invalid date", cents: 200 }],
      })
    ).status,
    400,
  );
  assert.equal((await save({ cash: 1234 })).status, 200);
  assert.equal((await save({})).status, 409);
  assert.deepEqual(
    (await (await post(e, "plan", {}, cookie)).json()).value,
    plan,
  );
  assert.equal((await read(e, "ledger")).rev, 0);
  assert(
    !e.DB.prepare("SELECT ciphertext FROM records WHERE id='plan'")
      .first()
      .ciphertext.includes("Medical invoice"),
  );
});

test("Category budgets and saved cycles are private and preserve existing records on edits or conflicts", async () => {
  const e = await env(),
    secret = random(),
    cookie = "__Host-finmap=" + secret;
  await e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(secret), random(), Date.now() + 60000)
    .run();
  const value = {
    budgets: [{ category: "Dining", limit: 20000 }],
    checks: [
      {
        source: "bank/ref",
        start: "2026-06-01",
        end: "2026-06-30",
        opening: 20000,
        closing: 30000,
      },
    ],
  };
  assert.equal((await post(e, "spending-settings", {})).status, 401);
  assert.equal((await post(e, "save-spending-settings", value)).status, 401);
  const save = (changes) =>
    post(e, "save-spending-settings", { ...value, rev: 0, ...changes }, cookie);
  assert.equal(
    (await save({ budgets: [{ category: "Dining", limit: -1 }] })).status,
    400,
  );
  assert.equal(
    (await save({ checks: [{ ...value.checks[0], end: "2026-06-31" }] }))
      .status,
    400,
  );
  assert.equal((await save({})).status, 200);
  assert.equal((await save({ checks: [] })).status, 409);
  assert.deepEqual(
    await (await post(e, "spending-settings", {}, cookie)).json(),
    { value, rev: 1 },
  );
  assert.equal((await read(e, "ledger")).rev, 0);
  assert.equal((await read(e, "plan")).rev, 0);
});

test("Weekly annotations require owner login, preserve other records and reject stale settings", async () => {
  const e = await env(),
    secret = random(),
    cookie = "__Host-finmap=" + secret;
  await e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(secret), random(), Date.now() + 60000)
    .run();
  const row = {
    name: "Lunch",
    cat: "Dining",
    date: "2026-06-09",
    cents: -1200,
    account: "Sample",
  };
  const saved = {
    tags: { "bank:fake-id": ["after work"] },
    dismissed: ["low-check"],
    large: 35000,
    low: 1000,
  };
  const save = (extra) =>
    post(e, "save-weekly-review", { ...saved, rev: 0, ...extra }, cookie);
  for (const route of ["weekly-review", "save-weekly-review"])
    assert.equal((await post(e, route, {})).status, 401);
  assert.equal(
    (await post(e, "save", { rows: [row], overrides: {}, rev: 0 }, cookie))
      .status,
    200,
  );
  assert.equal(
    (await save({ tags: { "bank:1": ["a".repeat(33)] } })).status,
    400,
  );
  assert.equal((await save({ low: -1 })).status, 400);
  assert.equal((await save({})).status, 200);
  assert.equal((await save({ dismissed: [] })).status, 409);
  assert.deepEqual(await (await post(e, "weekly-review", {}, cookie)).json(), {
    value: saved,
    rev: 1,
  });
  assert.deepEqual((await read(e, "ledger")).value.rows, [row]);
  assert.equal((await read(e, "spending-settings")).rev, 0);
  const identified = { ...row, rid: crypto.randomUUID() };
  const ledger = { rev: 1, rows: [identified], rowIds: true, overrides: {} };
  assert.equal(
    (
      await post(
        e,
        "save",
        { ...ledger, rows: [identified, identified] },
        cookie,
      )
    ).status,
    400,
  );
  assert.equal((await post(e, "save", ledger, cookie)).status, 200);
  assert.equal(
    (
      await post(
        e,
        "save",
        { ...ledger, rev: 2, rowIds: false, rows: [row] },
        cookie,
      )
    ).status,
    409,
  );
  assert.deepEqual((await read(e, "ledger")).value.rows, [identified]);
});

test("Balance history keeps daily observations and scenario edits are isolated and revision checked", async () => {
  const e = await env(),
    secret = random(),
    cookie = "__Host-finmap=" + secret;
  await e.DB.prepare("INSERT INTO sessions VALUES(?,?,?)")
    .bind(await hash(secret), random(), Date.now() + 60000)
    .run();
  const { recordBalances } = await import("./banks.js");
  const checked = Date.parse("2026-06-12T12:00:00Z") / 1000;
  for (const [seconds, current] of [
    [0, 500],
    [-10, 450],
    [10, 600],
    [86400, 700],
  ])
    await recordBalances(e, [
      { ref: "sample", current, checked: checked + seconds },
    ]);
  const { value: days } = await read(e, "balance-history:sample");
  assert.deepEqual(
    Object.values(days).map((x) => x[1]),
    [600, 700],
  );
  for (const route of [
    "balance-history",
    "recurring-scenario",
    "save-recurring-scenario",
  ])
    assert.equal((await post(e, route, {})).status, 401);
  assert.deepEqual(
    await (await post(e, "balance-history", {}, cookie)).json(),
    { series: {} },
  );
  const scenario = {
    title: "Less takeout",
    direction: "save",
    amount: 2500,
    freq: "monthly",
    start: "2026-01-31",
    days: 90,
  };
  const save = (changes) =>
    post(
      e,
      "save-recurring-scenario",
      { ...scenario, rev: 0, ...changes },
      cookie,
    );
  assert.equal((await save({ start: "2026-02-31" })).status, 400);
  assert.equal((await save({})).status, 200);
  assert.equal((await save({ amount: 3500 })).status, 409);
  assert.deepEqual((await read(e, "recurring-scenario")).value, scenario);
  for (const id of ["ledger", "plan", "spending-settings"])
    assert.equal((await read(e, id)).rev, 0);
});
