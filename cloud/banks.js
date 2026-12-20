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
