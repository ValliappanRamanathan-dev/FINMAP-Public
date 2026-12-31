import "../categories.js";
import { interfaceResponse, latestVersion } from "./interface.js";
import { auth, cookies, getSession } from "./auth.js";
import { plaidSetup } from "./plaid-setup.js";
import {
  balanceHistory,
  banking,
  ready,
  sync,
  withPlaid,
  configurePlaid,
} from "./banks.js";
import { check, read, write } from "./store.js";
const reply = (data, status = 200, headers = {}) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
function ledger(body) {
  const custom = body.custom === undefined ? [] : body.custom;
  const issue = FinmapCatalog.validate(custom);
  check(!issue, issue, 400);
  const categories = new Set([
    ...Object.keys(FinmapCatalog.defaults),
    ...custom.map((c) => c.name),
  ]);
  check(
    Array.isArray(body.rows) &&
      body.overrides &&
      typeof body.overrides === "object",
    "Invalid ledger",
    400,
  );
  const ids = new Set();
  const rows = body.rows.map(({ name, account, date, cat, cents, rid }) => {
    check(
      [name, account].every(
        (s) => typeof s === "string" && s.trim() && s.length <= 1024,
      ) &&
        /^\d{4}-\d\d-\d\d$/.test(date) &&
        typeof date === "string" &&
        categories.has(cat) &&
        Number.isSafeInteger(cents),
      "Check transaction details.",
      400,
    );
    if (rid !== undefined || body.rowIds) {
      check(
        typeof rid === "string" &&
          /^(?:[a-f0-9]{64}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(
            rid,
          ) &&
          !ids.has(rid),
        "Reload and check transaction IDs.",
        400,
      );
      ids.add(rid);
    }
    return { name, account, date, cat, cents, ...(rid ? { rid } : {}) };
  });
  check(
    Object.values(body.overrides).every((c) => categories.has(c)),
    "Invalid category",
    400,
  );
  return {
    rows,
    overrides: body.overrides,
    ...(custom.length ? { custom } : {}),
  };
}
export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url),
        path = url.pathname.slice(5);
      if (
        url.origin === env.SITE &&
        (url.pathname === "/" || url.pathname === "/version.json") &&
        ["GET", "HEAD"].includes(req.method)
      ) {
        return await interfaceResponse(req, env);
      }
      check(
        env.DATA_KEY && env.SETUP_HASH,
        "Private deployment is awaiting configuration.",
        503,
      );
      if (
        url.origin === env.SITE &&
        url.pathname === "/api/plaid-setup" &&
        req.method === "GET"
      ) {
        if (!(await getSession(req, env)))
          return Response.redirect(env.SITE + "/?connections", 303);
        const config = await withPlaid(env);
        if (config.PLAID_CLIENT_ID || config.PLAID_SECRET)
          return Response.redirect(env.SITE + "/?connections", 303);
        return plaidSetup();
      }
      check(
        url.origin === env.SITE &&
          req.method === "POST" &&
          req.headers.get("origin") === env.SITE &&
          req.headers.get("X-FINMAP") === "local" &&
          req.headers.get("content-type") === "application/json",
      );
      const size = Number(req.headers.get("content-length"));
      check(size <= 1500000, "Import fewer rows at once.", 413);
      if (path === "logout") {
        const id = await getSession(req, env);
        if (id)
          await env.DB.prepare("DELETE FROM sessions WHERE digest=?")
            .bind(id)
            .run();
        return reply({ ok: true }, 200, cookies("", 0));
      }
      const body = await req.json();
      if (path === "options" || path === "verify")
        return await auth(env, path, body, reply);
      const session = await getSession(req, env);
      if (path === "session") return reply({ active: !!session });
      check(session, "Please unlock FINMAP again.", 401);

      if (path === "balance-history") return reply(await balanceHistory(env));
      if (path === "recurring-scenario")
        return reply(await read(env, "recurring-scenario", null));
      if (path === "save-recurring-scenario") {
        const { title, direction, amount, freq, start, days, rev } = body;
        check(
          typeof title === "string" &&
            title.trim().length > 0 &&
            title.length <= 64 &&
            ["save", "cost"].includes(direction) &&
            Number.isSafeInteger(amount) &&
            amount > 0 &&
            amount <= 1e11 &&
            ["weekly", "fortnight", "monthly"].includes(freq) &&
            [7, 30, 90].includes(days) &&
            typeof start === "string" &&
            /^\d{4}-\d\d-\d\d$/.test(start) &&
            Number.isFinite(Date.parse(start)) &&
            new Date(start).toISOString().slice(0, 10) === start &&
            Number.isSafeInteger(rev) &&
            rev >= 0,
          "Check recurring scenario fields.",
          400,
        );
        return reply({
          rev: await write(env, "recurring-scenario", rev, {
            title: title.trim(),
            direction,
            amount,
            freq,
            start,
            days,
          }),
        });
      }
      if (path === "weekly-review")
        return reply(
          await read(env, "weekly-review", {
            tags: {},
            dismissed: [],
            large: 25000,
            low: 10000,
          }),
        );
      if (path === "save-weekly-review") {
        const { rev, tags, dismissed, large, low } = body;
        const threshold = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e11;
        check(
          Number.isSafeInteger(rev) &&
            rev >= 0 &&
            threshold(large) &&
            threshold(low),
          "Check review thresholds.",
          400,
        );
        check(
          tags &&
            typeof tags === "object" &&
            !Array.isArray(tags) &&
            Object.keys(tags).length <= 5000 &&
            Array.isArray(dismissed) &&
            dismissed.length <= 2000 &&
            dismissed.every(
              (k) => typeof k === "string" && k.length > 0 && k.length <= 2048,
            ),
          "Check review size.",
          400,
        );
        for (const [id, list] of Object.entries(tags)) {
          check(
            /^(bank|row):/.test(id) &&
              id.length <= 1024 &&
              Array.isArray(list) &&
              list.length <= 4 &&
              list.every(
                (t) =>
                  typeof t === "string" &&
                  t.trim().length > 0 &&
                  t.length <= 32,
              ),
            "Check spending tags.",
            400,
          );
        }
        return reply({
          rev: await write(env, "weekly-review", rev, {
            tags,
            dismissed,
            large,
            low,
          }),
        });
      }
      if (path === "spending-settings")
        return reply(
          await read(env, "spending-settings", { budgets: [], checks: [] }),
        );
      if (path === "save-spending-settings") {
        const { budgets, checks, rev } = body;
        const amount = (n) => Number.isSafeInteger(n) && Math.abs(n) <= 1e11;
        const name = (s, max) =>
          typeof s === "string" && s.trim().length > 0 && s.length <= max;
        const date = (s) =>
          typeof s === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(s) &&
          Number.isFinite(Date.parse(s)) &&
          new Date(s).toISOString().slice(0, 10) === s;
        check(
          Number.isSafeInteger(rev) &&
            rev >= 0 &&
            Array.isArray(budgets) &&
            budgets.length <= 100 &&
            Array.isArray(checks) &&
            checks.length <= 1000,
          "Check the settings size.",
          400,
        );
        const limits = budgets.map((b) => {
          check(
            name(b?.category, 100) &&
              !["Income", "Transfers"].includes(b.category) &&
              amount(b.limit) &&
              b.limit > 0,
            "Check the category and budget amount.",
            400,
          );
          return { category: b.category, limit: b.limit };
        });
        check(
          new Set(limits.map((b) => b.category)).size === limits.length,
          "Duplicate category budget.",
          400,
        );
        const cycles = checks.map((c) => {
          check(
            name(c?.source, 1100) &&
              date(c.start) &&
              date(c.end) &&
              c.start <= c.end &&
              amount(c.opening) &&
              amount(c.closing),
            "Check the statement dates and amounts.",
            400,
          );
          return {
            source: c.source,
            start: c.start,
            end: c.end,
            opening: c.opening,
            closing: c.closing,
          };
        });
        return reply({
          rev: await write(env, "spending-settings", rev, {
            budgets: limits,
            checks: cycles,
          }),
        });
      }
      if (path === "plan") return reply(await read(env, "plan", {}));
      if (path === "save-plan") {
        const { reserve, entries, skip, rev } = body;
        const amount = (n) => Number.isSafeInteger(n) && Math.abs(n) <= 1e12;
        check(
          amount(reserve) &&
            reserve >= 0 &&
            Array.isArray(entries) &&
            entries.length <= 100 &&
            Array.isArray(skip) &&
            skip.length <= 200 &&
            skip.every((k) => typeof k === "string" && k.length <= 4096),
          "Check the reserve or plan size.",
          400,
        );
        const validated = entries.map((entry) => {
          const { name, date, cents } = entry || {};
          check(
            typeof name === "string" &&
              name.trim() &&
              name.length <= 65 &&
              typeof date === "string" &&
              /^\d{4}-\d\d-\d\d$/.test(date) &&
              Number.isFinite(Date.parse(date)) &&
              new Date(date).toISOString().slice(0, 10) === date &&
              amount(cents) &&
              cents !== 0,
            "Check event names, dates and amounts.",
            400,
          );
          return { name, date, cents };
        });
        return reply({
          rev: await write(env, "plan", rev, {
            reserve,
            entries: validated,
            skip,
          }),
        });
      }
      if (path === "release") {
        const version = await latestVersion().catch(() => null);
        check(version, "Could not check GitHub. Try again later.", 503);
        return reply({ version });
      }
      if (path === "load")
        return reply(await read(env, "ledger", { rows: [], overrides: {} }));
      if (path === "save") {
        if (
          !body.rowIds &&
          (await read(env, "ledger"))?.value?.rows?.some((r) => r.rid)
        )
          check(false, "Reload FINMAP to preserve transaction tags.", 409);
        // A tab open before this release cannot erase newer category definitions.
        if (
          body.custom === undefined &&
          (await read(env, "ledger"))?.value?.custom?.length
        )
          check(false, "Reload FINMAP to keep your custom categories.", 409);
        return reply({
          rev: await write(env, "ledger", body.rev, ledger(body)),
        });
      }
      const configured = await withPlaid(env);
      if (path === "configure-plaid")
        return reply(await configurePlaid(configured, body));
      return reply(await banking(configured, path, body));
    } catch (e) {
      return reply(
        { error: e.safe ? e.message : "Request failed. Please retry." },
        e.safe ? e.status : 500,
      );
    }
  },
  async scheduled(event, env) {
    await env.DB.prepare("DELETE FROM sessions WHERE expires<?")
      .bind(Date.now())
      .run();
    const configured = await withPlaid(env);
    if (ready(configured)) await sync(configured);
  },
};
