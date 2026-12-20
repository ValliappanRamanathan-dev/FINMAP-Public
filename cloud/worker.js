import "../categories.js";
import { interfaceResponse, latestVersion } from "./interface.js";
import { auth, cookies, getSession } from "./auth.js";
import { plaidSetup } from "./plaid-setup.js";
import { banking, ready, sync, withPlaid, configurePlaid } from "./banks.js";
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
  const rows = body.rows.map(({ name, account, date, cat, cents }) => {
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
    return { name, account, date, cat, cents };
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

      if (path === "release") {
        const version = await latestVersion().catch(() => null);
        check(version, "Could not check GitHub. Try again later.", 503);
        return reply({ version });
      }
      if (path === "load")
        return reply(await read(env, "ledger", { rows: [], overrides: {} }));
      if (path === "save") {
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
