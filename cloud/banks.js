import { read, write, check, random } from "./store.js";
export const ready = (env) => !!(env.PLAID_CLIENT_ID && env.PLAID_SECRET);
async function call(env, path, params) {
  check(ready(env), "Live bank sync needs Production keys.", 400);
  const response = await fetch("https://production.plaid.com/" + path, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: {
      "content-type": "application/json",
      "Plaid-Version": "2020-09-14",
    },
    body: JSON.stringify({
      ...params,
      client_id: env.PLAID_CLIENT_ID,
      secret: env.PLAID_SECRET,
    }),
  });
  check(
    response.status < 300 || response.status >= 400,
    "Unexpected Plaid redirect.",
    502,
  );
  const result = await response.json();
  check(response.ok, result.error_code || "Plaid request failed", 400);
  return result;
}
// Retain existing Worker secrets. Never publish or return saved credentials.
export async function withPlaid(env) {
  if (env.PLAID_CLIENT_ID || env.PLAID_SECRET) return env;
  const { value } = await read(env, "plaid-config");
  return value
    ? { ...env, PLAID_CLIENT_ID: value.client, PLAID_SECRET: value.secret }
    : env;
}
export async function configurePlaid(env, { client, secret }) {
  check(
    !env.PLAID_CLIENT_ID && !env.PLAID_SECRET,
    "Existing Plaid settings are protected. Return to Connections.",
    409,
  );
  check(
    !(await env.DB.prepare(
      "SELECT id FROM records WHERE id LIKE 'bank:%' LIMIT 1",
    ).first()),
    "Existing bank links need their original Plaid settings.",
    409,
  );
  check(
    [client, secret].every(
      (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{16,128}$/.test(v),
    ),
    "Check both Production values.",
    400,
  );
  try {
    const result = await call(
      { ...env, PLAID_CLIENT_ID: client, PLAID_SECRET: secret },
      "institutions/get",
      { country_codes: ["US"], count: 1, offset: 0 },
    );
    check(Array.isArray(result.institutions), "Invalid Plaid response.", 502);
  } catch (error) {
    check(
      false,
      [
        "INVALID_API_KEYS",
        "INVALID_CREDENTIALS",
        "INVALID_FIELD",
        "INVALID_INPUT",
      ].includes(error.message)
        ? "Plaid rejected these values. Check your Client ID and Production secret."
        : "Cannot verify with Plaid. Check Production access and try again.",
      400,
    );
  }
  await write(env, "plaid-config", 0, { client, secret });
  return { ok: true };
}
export async function bankList(env) {
  const keys = (
    await env.DB.prepare("SELECT id FROM records WHERE id LIKE 'bank:%'").all()
  ).results;
  return Promise.all(
    keys.map(async ({ id }) => ({ key: id, ...(await read(env, id)) })),
  );
}
export function snapshot(env, items, linking = false) {
  return {
    inAppSetup: true,
    setupAvailable: !env.PLAID_CLIENT_ID && !env.PLAID_SECRET && !items.length,
    ready: ready(env),
    env: "production",
    linking,
    items: items.map(({ value: b, rev }) => ({
      rev,
      accounts: publicAccounts(b),
      history: b.history,
      bankUpdated: b.bankUpdated,
      balanceError: b.balanceError,
      statusError: b.statusError,
      billError: b.billError,
      pendingIncomplete: b.pendingIncomplete,
      pending: Object.values(b.pending || {}),
      id: b.id,
      name: b.name,
      synced: b.synced,
      count: Object.keys(b.rows).length,
      error: b.error,
    })),
    rows: items.flatMap(({ value: b }) =>
      Object.entries(b.rows).map(([tid, row]) => ({
        ...row,
        pid: b.id + ":" + tid,
      })),
    ),
  };
}
const centsOf = (value) =>
  typeof value === "number" && Number.isSafeInteger(Math.round(value * 100))
    ? Math.round(value * 100)
    : null;
function remember(bank, accounts) {
  for (const a of accounts || []) {
    if (!["credit", "depository"].includes(a.type)) continue;
    const old = bank.accounts[a.account_id] || {};
    const account = (bank.accounts[a.account_id] = {
      ...old,
      ref: old.ref || crypto.randomUUID(),
      type: a.type,
      label: a.name + (a.mask ? " • " + a.mask : ""),
    });
    if (a.balances) {
      account.usd = a.balances.iso_currency_code === "USD";
      account.current = account.usd ? centsOf(a.balances.current) : null;
      account.available = account.usd ? centsOf(a.balances.available) : null;
      account.checked = Math.floor(Date.now() / 1000);
    }
  }
}
function publicAccounts(b) {
  return Object.values(b.accounts || {})
    .filter((a) => a.ref && !a.inactive && a.usd !== false)
    .map(({ ref, label, type, current, available, checked, bill, manual }) => ({
      ref,
      label,
      type,
      current,
      available,
      checked,
      bill,
      manual,
    }));
}
export function applyPage(bank, page) {
  remember(bank, page.accounts);
  bank.pending ||= {};
  for (const tx of [...page.added, ...page.modified]) {
    const a = bank.accounts[tx.account_id],
      id = tx.transaction_id;
    delete bank.rows[id];
    delete bank.pending[id];
    if (tx.pending_transaction_id)
      delete bank.pending[tx.pending_transaction_id];
    if (
      tx.iso_currency_code !== "USD" ||
      !["credit", "depository"].includes(a?.type)
    )
      continue;
    const row = {
      name: tx.merchant_name || tx.name || "Transaction",
      date: tx.date,
      account: a.label,
      ref: a.ref,
      cents: -Math.round(tx.amount * 100),
      primary: tx.personal_finance_category?.primary,
      detail: tx.personal_finance_category?.detailed,
    };
    if (tx.name && tx.name !== row.name) row.description = tx.name;
    (tx.pending ? bank.pending : bank.rows)[id] = row;
  }
  for (const { transaction_id: id } of page.removed) {
    delete bank.rows[id];
    delete bank.pending[id];
  }
  bank.cursor = page.next_cursor;
  if (page.transactions_update_status)
    bank.history = page.transactions_update_status;
}
async function details(env, b) {
  let observations = [];
  const params = { access_token: b.token };
  try {
    const { accounts } = await call(env, "accounts/get", params);
    remember(b, accounts);
    const active = new Set(accounts.map((a) => a.account_id));
    for (const [id, a] of Object.entries(b.accounts))
      a.inactive = !active.has(id);
    observations = accounts
      .filter(
        (a) =>
          a.balances?.iso_currency_code === "USD" &&
          Number.isSafeInteger(centsOf(a.balances.current)) &&
          b.accounts[a.account_id]?.ref,
      )
      .map((a) => ({
        ref: b.accounts[a.account_id].ref,
        current: centsOf(a.balances.current),
        checked: b.accounts[a.account_id].checked,
      }));
    b.balanceError = false;
  } catch {
    b.balanceError = true;
  }
  try {
    const { status, item } = await call(env, "item/get", params);
    const updated = status?.transactions?.last_successful_update;
    if (Number.isFinite(Date.parse(updated))) b.bankUpdated = updated;
    b.statusError = false;
    // Never activate a subscription. Only read a product already active on this Item.
    if (
      Array.isArray(item?.billed_products) &&
      item.billed_products.includes("liabilities")
    ) {
      try {
        const { liabilities } = await call(env, "liabilities/get", params);
        for (const a of Object.values(b.accounts)) delete a.bill;
        for (const card of liabilities?.credit || []) {
          const a = b.accounts[card.account_id];
          if (a?.type !== "credit" || !a.usd) continue;
          const previous = a.lastClose;
          const end = card.last_statement_issue_date;
          if (end && previous && previous < end) {
            const days = (Date.parse(end) - Date.parse(previous)) / 86400000;
            a.periodStart =
              days >= 20 && days <= 40
                ? new Date(Date.parse(previous) + 86400000)
                    .toISOString()
                    .slice(0, 10)
                : null;
          }
          if (end) a.lastClose = end;
          a.bill = {
            end,
            start: a.periodStart || null,
            due: card.next_payment_due_date,
            statement: centsOf(card.last_statement_balance),
            minimum: centsOf(card.minimum_payment_amount),
          };
        }
        b.billError = false;
      } catch {
        b.billError = true;
      }
    } else {
      for (const a of Object.values(b.accounts)) delete a.bill;
      b.billError = false;
    }
  } catch {
    b.statusError = true;
  }
  return observations;
}
// Each account's observations are encrypted separately from its bank link.
export async function recordBalances(env, observations) {
  for (const { ref, current, checked } of observations) {
    const id = "balance-history:" + ref,
      day = new Date(checked * 1000).toISOString().slice(0, 10);
    for (let attempt = 0; attempt < 3; attempt++) {
      const record = await read(env, id, {});
      if (record.value[day]?.[0] >= checked) break;
      try {
        await write(env, id, record.rev, {
          ...record.value,
          [day]: [checked, current],
        });
        break;
      } catch (e) {
        if (e.status !== 409 || attempt === 2) throw e;
      }
    }
  }
}
export async function balanceHistory(env) {
  const groups = await bankList(env),
    series = Object.create(null);
  for (const { value } of groups)
    for (const a of publicAccounts(value)) {
      const { value: days } = await read(env, "balance-history:" + a.ref, {});
      series[a.ref] = Object.fromEntries(
        Object.entries(days).map(([d, pair]) => [d, pair[1]]),
      );
    }
  return { series };
}
function validDate(x) {
  return (
    typeof x === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().slice(0, 10) === x
  );
}
async function saveBill(env, body) {
  const key = "bank:" + body.id;
  const { value: b, rev } = await read(env, key);
  check(
    b && b.id === body.id && body.rev === rev,
    "Reload to get the latest account details.",
    409,
  );
  const a = Object.values(b.accounts).find(
    (x) => x.ref === body.ref && x.ref && !x.inactive && x.type === "credit",
  );
  check(a, "Card not found.", 404);
  if (body.bill === null) delete a.manual;
  else {
    const { start, end, due, statement, minimum, remaining } = body.bill || {};
    check(
      validDate(start) &&
        validDate(end) &&
        start <= end &&
        Date.parse(end) - Date.parse(start) <= 62 * 86400000 &&
        (due === null || (validDate(due) && due >= end)) &&
        [statement, minimum, remaining].every(
          (n) => n === null || (Number.isSafeInteger(n) && n >= 0 && n < 1e12),
        ),
      "Check the statement dates and amounts.",
      400,
    );
    a.manual = { start, end, due, statement, minimum, remaining };
  }
  await write(env, key, rev, b);
}
export async function sync(env, initialOnly = false) {
  for (const { key, value, rev } of await bankList(env)) {
    if (
      initialOnly &&
      (value.history === "HISTORICAL_UPDATE_COMPLETE" ||
        Date.now() / 1000 - value.synced < 15)
    )
      continue;
    let next,
      observations = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      next = structuredClone(value);
      try {
        for (const a of Object.values(next.accounts))
          a.ref ||= crypto.randomUUID();
        let page;
        do {
          page = await call(env, "transactions/sync", {
            access_token: value.token,
            cursor: next.cursor || "",
            count: 500,
          });
          applyPage(next, page);
        } while (page.has_more);
        // Pre-2.2 builds discarded pending records. Recover only those and stable
        // account references without resetting the installed cursor or replacing history.
        if (value.cursor && (!value.pending || value.pendingIncomplete)) {
          try {
            const copy = {
              accounts: structuredClone(next.accounts),
              rows: {},
              pending: {},
            };
            do {
              page = await call(env, "transactions/sync", {
                access_token: value.token,
                cursor: copy.cursor || "",
                count: 500,
              });
              applyPage(copy, page);
            } while (page.has_more);
            for (const [id, row] of Object.entries(copy.rows))
              if (next.rows[id]) {
                next.rows[id].ref = row.ref;
                if (row.description)
                  next.rows[id].description = row.description;
              }
            next.pending = copy.pending;
            next.accounts = copy.accounts;
            next.pendingIncomplete = false;
          } catch {
            next.pendingIncomplete = true;
          }
        }
        observations = await details(env, next);
        for (const row of Object.values(next.rows)) {
          if (row.ref) continue;
          const matches = Object.values(next.accounts).filter(
            (a) => a.label === row.account,
          );
          if (matches.length === 1) row.ref = matches[0].ref;
        }
        next.error = null;
        next.synced = Math.floor(Date.now() / 1000);
        break;
      } catch (e) {
        if (
          e.message === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" &&
          attempt < 2
        )
          continue;
        next = {
          ...value,
          error: e.safe ? e.message : "Sync unavailable. Please retry.",
        };
        break;
      }
    }
    await write(env, key, rev, next);
    if (!next.error && observations.length) {
      try {
        await recordBalances(env, observations);
      } catch {
        console.warn("Daily balance history could not be recorded.");
      }
    }
  }
}
export async function banking(env, path, body) {
  check(body.env === "production" || path === "status", "Reload FINMAP.", 409);
  if (path === "status")
    return { env: "production", ready: ready(env), items: [] };
  const link = await read(env, "link");
  const pending = link.value?.expires > Date.now();
  if (path === "start") {
    check(!pending, "Finish the current connection first.", 409);
    const args = {
      client_name: "FINMAP",
      country_codes: ["US"],
      language: "en",
      hosted_link: {
        completion_redirect_uri: env.SITE + "/?connections=return",
      },
      user: { client_user_id: await userID(env) },
    };
    if (body.id) {
      const b = await item(env, body.id);
      args.access_token = b.token;
    } else {
      check(body.confirm === "LINK", "Confirm this live connection first.");
      args.products = ["transactions"];
      args.transactions = { days_requested: 90 };
    }
    const response = await call(env, "link/token/create", args);
    const url = new URL(response.hosted_link_url);
    check(url.protocol === "https:" && url.hostname.endsWith(".plaid.com"));
    await write(env, "link", link.rev, {
      token: response.link_token,
      expires: Date.parse(response.expiration),
      id: body.id,
    });
    return { url: url.href };
  }
  if (path === "cancel-link") {
    if (pending) await write(env, "link", link.rev, null);
    return snapshot(env, await bankList(env));
  }
  if (path === "finish") {
    check(pending, "Start a new connection.", 400);
    const result = await call(env, "link/token/get", {
      link_token: link.value.token,
    });
    const sessions = result.link_sessions || [];
    const added = sessions
      .flatMap((s) => s.results?.item_add_results || [])
      .find((i) => i.public_token);
    if (link.value.id)
      check(
        sessions.some(
          (s) =>
            s.on_success || s.events?.some((e) => e.event_name === "HANDOFF"),
        ),
        "Finish at your bank and check again.",
        400,
      );
    else {
      check(added, "Finish at your bank and check again.", 400);
      const exchange = await call(env, "item/public_token/exchange", {
        public_token: added.public_token,
      });
      const id = crypto.randomUUID();
      await write(env, "bank:" + id, 0, {
        id,
        token: exchange.access_token,
        name: added.institution?.name || "Bank",
        accounts: {},
        rows: {},
      });
    }
    await write(env, "link", link.rev, null);
  } else if (path === "remove") {
    const b = await item(env, body.id);
    await call(env, "item/remove", { access_token: b.token });
    await env.DB.prepare("DELETE FROM records WHERE id=?")
      .bind("bank:" + b.id)
      .run();
    for (const a of Object.values(b.accounts || {}))
      if (a.ref)
        await env.DB.prepare("DELETE FROM records WHERE id=?")
          .bind("balance-history:" + a.ref)
          .run();
  } else if (path === "bill") {
    await saveBill(env, body);
  } else if (path === "sync" || path === "initial-sync") {
    await sync(env, path === "initial-sync");
  } else check(path === "snapshot", "Unknown request", 404);
  return snapshot(env, await bankList(env), pending && path !== "finish");
}
async function userID(env) {
  const row = await read(env, "user");
  if (row.value) return row.value;
  const uid = random();
  await write(env, "user", 0, uid);
  return uid;
}
async function item(env, id) {
  const b = (await read(env, "bank:" + id)).value;
  check(b && b.id === id, "Connection not found.", 404);
  return b;
}
