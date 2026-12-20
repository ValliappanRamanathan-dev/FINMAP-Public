import { read, write, check, random } from "./store.js";
export const ready = (env) => !!(env.PLAID_CLIENT_ID && env.PLAID_SECRET);
async function call(env, path, params) {
  check(ready(env), "Live bank sync needs Production keys.", 400);
  const response = await fetch("https://production.plaid.com/" + path, {
    method: "POST",
    redirect: "error",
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
  const result = await response.json();
  check(response.ok, result.error_code || "Plaid request failed", 400);
  return result;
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
    ready: ready(env),
    env: "production",
    linking,
    items: items.map(({ value: b }) => ({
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
export function applyPage(bank, page) {
  for (const a of page.accounts || [])
    bank.accounts[a.account_id] = {
      type: a.type,
      label: a.name + (a.mask ? " • " + a.mask : ""),
    };
  for (const tx of [...page.added, ...page.modified]) {
    const account = bank.accounts[tx.account_id],
      id = tx.transaction_id;
    if (
      tx.pending ||
      tx.iso_currency_code !== "USD" ||
      !["depository", "credit"].includes(account?.type)
    ) {
      delete bank.rows[id];
      continue;
    }
    bank.rows[id] = {
      name: tx.merchant_name || tx.name || "Transaction",
      date: tx.date,
      account: account.label,
      cents: -Math.round(tx.amount * 100),
      primary: tx.personal_finance_category?.primary,
      detail: tx.personal_finance_category?.detailed,
    };
  }
  for (const tx of page.removed) delete bank.rows[tx.transaction_id];
  bank.cursor = page.next_cursor;
}
export async function sync(env) {
  for (const { key, value, rev } of await bankList(env)) {
    let next;
    for (let attempt = 0; attempt < 3; attempt++) {
      next = structuredClone(value);
      try {
        let page;
        do {
          page = await call(env, "transactions/sync", {
            access_token: value.token,
            cursor: next.cursor || "",
            count: 500,
          });
          applyPage(next, page);
        } while (page.has_more);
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
  }
}
export async function banking(env, path, body) {
  check(body.env === "production" || path === "status", "Reload FINMAP.", 409);
  if (path === "status")
    return { env: "production", ready: ready(env), items: [] };
  const link = await read(env, "link");
  const pending = link.value?.expires > Date.now();
  if (path === "start") {
    const args = {
      client_name: "FINMAP",
      country_codes: ["US"],
      language: "en",
      hosted_link: {},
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
  } else if (path === "sync") {
    await sync(env);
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
