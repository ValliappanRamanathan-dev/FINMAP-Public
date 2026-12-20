// This address is fixed at build time. The request to the publisher is a
// new GET for one public artifact, never a forwarded browser or API request.
const channel =
  "https://valliappanramanathan-dev.github.io/FINMAP-Public/interface.json";

export function compatible(ui) {
  return (
    ui?.app === "FINMAP" &&
    ui.protocol === 1 &&
    /^\d{1,5}\.\d{1,5}\.\d{1,5}-[a-f0-9]{12}$/.test(ui.release) &&
    ["ledger", "appCode", "banks", "style"].every(
      (k) =>
        typeof ui[k] === "string" &&
        ui[k].length > 100 &&
        !/<\/(?:script|style)/i.test(ui[k]) &&
        !/\{[%{]/.test(ui[k]),
    )
  );
}

async function readChannel(get) {
  const r = await get(channel, {
    method: "GET",
    redirect: "manual",
    credentials: "omit",
    signal: AbortSignal.timeout(4500),
    headers: { Accept: "application/json" },
    cf: { cacheEverything: true, cacheTtl: 90 },
  });
  if (
    !r.ok ||
    !r.headers.get("content-type")?.includes("application/json") ||
    Number(r.headers.get("content-length")) > 300000
  )
    return null;
  const text = await r.text();
  if (text.length > 300000) return null;
  const ui = JSON.parse(text);
  return compatible(ui) ? ui : null;
}

// Keep the original hostname and session boundary. The login bundle, vendor
// libraries, headers and entire API remain local to the installation.
export function renderShell(template, ui) {
  const scripts = ["ledger", "appCode", "banks"]
    .map((k) => "<script>" + ui[k] + "<" + "/script>")
    .join("\n");
  const html = template
    .replace(/data-release="[^"]+"/, 'data-release="' + ui.release + '"')
    .replace(
      /<script defer src="(?:app|ledger|connections)\.js[^"]*"><\/script>/g,
      "",
    )
    .replaceAll('<script defer src="vendor/', '<script src="vendor/')
    .replace(
      /<link rel="stylesheet" href="style\.css[^"]*"\s*\/>/,
      () => "<style>" + ui.style + "</style>",
    )
    .replace("</body>", () => scripts + "\n</body>");
  if (
    !html.includes('data-release="' + ui.release + '"') ||
    !html.includes(scripts) ||
    !html.includes("<style>")
  )
    throw Error("Incompatible app shell");
  return html;
}
export async function interfaceResponse(request, env, get = fetch) {
  const path = new URL(request.url).pathname;
  const local = () =>
    env.ASSETS.fetch(
      new Request(new URL(path, env.SITE), { method: request.method }),
    );
  if (env.SHARED_UPDATES !== "on") return local();
  const ui = await readChannel(get).catch(() => null);
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (path === "/version.json") {
    // A feed outage must not initiate a downgrade or interrupt a session.
    return new Response(
      request.method === "HEAD"
        ? null
        : JSON.stringify(ui ? { app: ui.app, release: ui.release } : {}),
      {
        status: ui ? 200 : 503,
        headers: { ...headers, "Content-Type": "application/json" },
      },
    );
  }
  const fallback = await local();
  if (!ui || !fallback.ok || request.method === "HEAD") return fallback;
  try {
    const shell = renderShell(await fallback.clone().text(), ui);
    const safe = new Headers(fallback.headers);
    for (const name of [
      "etag",
      "last-modified",
      "content-length",
      "content-encoding",
      "accept-ranges",
    ])
      safe.delete(name);
    safe.set("Cache-Control", "private, no-store");
    safe.set("Content-Type", "text/html; charset=utf-8");
    safe.set("Referrer-Policy", "no-referrer");
    safe.set("X-Frame-Options", "DENY");
    safe.set("X-Content-Type-Options", "nosniff");
    safe.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
    );
    return new Response(shell, { headers: safe });
  } catch {
    return fallback;
  }
}
