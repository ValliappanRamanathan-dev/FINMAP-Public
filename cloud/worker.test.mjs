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
