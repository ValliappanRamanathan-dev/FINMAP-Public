// Updates never run the new-site provisioning path.
import { execFileSync, spawnSync } from "node:child_process";
import {
  randomBytes,
  createHash,
  createCipheriv,
  scryptSync,
} from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  rmSync,
  mkdtempSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
process.env.WRANGLER_SEND_METRICS = "false";
process.env.WRANGLER_HIDE_BANNER = "true";
const cli = "node_modules/wrangler/bin/wrangler.js";
const stop = (message) => {
  throw new Error(message);
};
const run = (args) =>
  execFileSync(process.execPath, [cli, ...args], { stdio: "inherit" });
function query(...args) {
  const result = spawnSync(process.execPath, [cli, ...args, "--json"], {
    encoding: "utf8",
    timeout: 60000,
    stdio: ["ignore", "pipe", "ignore"],
  });
  let data;
  try {
    data = JSON.parse(result.stdout);
  } catch {
    stop("Could not reach Cloudflare or refresh your login. See HELP.txt.");
  }
  // A new user gets valid JSON and exit status 1 until the browser login.
  if (args[0] === "whoami" && data?.loggedIn === false && result.status === 1)
    return data;
  if (result.status !== 0 || !data)
    stop("Check your Wrangler login and connection.");
  return data;
}
function configure(account, name, site, database, id) {
  const config = `name = "${name}"
account_id = "${account.id}"
main = "cloud/worker.js"
compatibility_date = "2026-10-01"
compatibility_flags = ["nodejs_compat"]
workers_dev = true
preview_urls = false
keep_vars = true
[assets]
directory = "./dist"
binding = "ASSETS"
run_worker_first = ["/", "/version.json", "/api/*"]
[vars]
SITE = "${site}"
SHARED_UPDATES = "off"
[[d1_databases]]
binding = "DB"
database_name = "${database}"
database_id = "${id}"
[triggers]
crons = ["17 */6 * * *"]
`;
  writeFileSync("wrangler.toml", config, { flag: "wx", mode: 0o600 });
}
async function upgrade({ account, token, sub, existing, prompt }) {
  if (existing.length !== 1)
    stop(
      "Expected exactly one standard FINMAP site. Check the account and Workers & Pages. No changes made.",
    );
  const name = existing[0].id;
  const site = "https://" + name + "." + sub + ".workers.dev";
  const get = async (path) => {
    const r = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" + account.id + path,
      {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!r.ok)
      stop(
        "Cloudflare could not verify this installation. Check your permissions.",
      );
    const data = await r.json();
    if (!data.success || !data.result)
      stop("Cannot verify the original installation.");
    return data.result;
  };
  const base = "/workers/scripts/" + name;
  async function inspect() {
    const { bindings } = await get(base + "/settings");
    const binding = (n, t) =>
      bindings.find((b) => b.name === n && b.type === t);
    const id = binding("DB", "d1")?.id;
    if (
      binding("SITE", "plain_text")?.text !== site ||
      !binding("DATA_KEY", "secret_text") ||
      !binding("SETUP_HASH", "secret_text") ||
      !binding("ASSETS", "assets") ||
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
      bindings.some(
        (b) =>
          ![
            "SITE",
            "DB",
            "ASSETS",
            "DATA_KEY",
            "SETUP_HASH",
            "SHARED_UPDATES",
            "PLAID_CLIENT_ID",
            "PLAID_SECRET",
          ].includes(b.name),
      )
    )
      stop(
        "Unexpected site, keys or bindings. Use a manual review for customized deployments.",
      );
    const database = query("d1", "list").find((db) => db.uuid === id)?.name;
    if (
      database !== name &&
      !(name === "finmap" && database === "finmap-personal")
    )
      stop("D1 identity mismatch. Stopping.");
    const { schedules } = await get(base + "/schedules");
    if (schedules?.length !== 1 || schedules[0].cron !== "17 */6 * * *")
      stop("Custom schedule detected. Review this site manually.");
    const versions = (await get(base + "/deployments")).deployments?.[0]
      ?.versions;
    if (versions?.length !== 1 || !versions[0].version_id)
      stop("Cannot identify a single deployed Worker version.");
    return {
      id,
      database,
      previous: versions[0].version_id,
      secrets: bindings
        .filter((b) => b.type === "secret_text")
        .map((b) => b.name)
        .sort(),
    };
  }
  const before = await inspect();
  const { database, id, previous } = before;
  execFileSync(process.execPath, ["cloud/build.mjs"], { stdio: "inherit" });
  const { release } = JSON.parse(readFileSync("dist/version.json", "utf8"));
  console.log(
    "Update in place to " +
      release +
      "\nAccount: " +
      account.name +
      "\nSite: " +
      site +
      "\nD1: " +
      database +
      " …" +
      id.slice(-6) +
      "\nNo database or key replacement. Close FINMAP after saving your work.",
  );
  if (
    (
      await prompt.question(
        "Verify the exact address. Type UPDATE " + name + " to install: ",
      )
    ).trim() !==
    "UPDATE " + name
  ) {
    console.log("Cancelled. No changes made.");
    return;
  }
  if (JSON.stringify(before) !== JSON.stringify(await inspect()))
    stop("Deployment changed during review. Stop and check Cloudflare.");
  configure(account, name, site, database, id);
  const { bookmark } = query("d1", "time-travel", "info", database);
  if (!bookmark || typeof bookmark !== "string")
    stop("Cannot confirm a D1 recovery point. Nothing deployed.");
  writeFileSync(
    ".owner-recovery.json",
    JSON.stringify(
      {
        site,
        previous,
        database,
        id,
        bookmark,
        release,
        at: new Date().toISOString(),
      },
      null,
      2,
    ),
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Saved .owner-recovery.json privately. Keep this folder. No database migration is required.",
  );
  run(["deploy", "--keep-vars"]);
  const after = await inspect();
  if (
    after.id !== id ||
    JSON.stringify(after.secrets) !== JSON.stringify(before.secrets)
  )
    stop("Review the deployed bindings in Cloudflare immediately.");
  for (let i = 0; i < 8; i++) {
    try {
      const r = await fetch(site + "/version.json", {
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      const v = await r.json();
      if (r.ok && v.app === "FINMAP" && v.release === release) {
        console.log(
          "Update verified. Reopen the same FINMAP icon on iPhone. Check your passkey, ledger and Connections. Do not enroll again.",
        );
        return;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  stop(
    "Deployment sent but version unconfirmed. Check Workers & Pages and HELP.txt. Do not create another site.",
  );
}
async function main() {
  const update = process.argv[2] === "--update";
  if (process.argv.length > 2 && !update) stop("Unknown mode.");
  if (parseInt(process.versions.node) < 24)
    stop("Install Node.js 24 LTS first.");
  if (!existsSync(cli)) stop("Run npm ci first.");
  if (existsSync("wrangler.toml") || existsSync(".owner-backup.json"))
    stop(
      "This folder is already configured. Do not initialize it again. See HELP.txt.",
    );
  console.log(
    update
      ? "FINMAP • Update an existing site. No new database or keys."
      : "FINMAP • New personal installation. Use your own Cloudflare Free account.",
  );
  let user = query("whoami");
  if (!user.loggedIn) {
    run([
      "login",
      "--use-keyring",
      "--scopes",
      "account:read",
      "user:read",
      "workers:write",
      "workers_scripts:write",
      "d1:write",
    ]);
    user = query("whoami");
  }
  if (!user.accounts?.length) stop("No Cloudflare account available.");
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  let account = user.accounts[0];
  if (user.accounts.length > 1) {
    user.accounts.forEach((a, i) =>
      console.log(i + 1 + ". " + a.name + " (" + a.id.slice(-6) + ")"),
    );
    account =
      user.accounts[
        Number(
          await prompt.question("Enter your account number from the list: "),
        ) - 1
      ];
    if (!account) stop("No valid account selected.");
  }
  if (!/^[a-f0-9]{32}$/.test(account.id))
    stop("Could not identify your Cloudflare account.");
  process.env.CLOUDFLARE_ACCOUNT_ID = account.id;
  const token = query("auth", "token").token;
  if (!token) stop("Sign in with Wrangler first.");
  const response = await fetch(
    "https://api.cloudflare.com/client/v4/accounts/" +
      account.id +
      "/workers/subdomain",
    {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!response.ok)
    stop(
      "Open Workers & Pages in Cloudflare, set your workers.dev subdomain and check Wrangler access. Then run npm run setup again.",
    );
  const sub = (await response.json()).result?.subdomain;
  if (!/^[a-z0-9-]{1,63}$/.test(sub))
    stop("Set your workers.dev subdomain in Cloudflare first.");
  const scripts = await fetch(
    "https://api.cloudflare.com/client/v4/accounts/" +
      account.id +
      "/workers/scripts",
    {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    },
  );
  const listing = scripts.ok && (await scripts.json());
  if (!listing.success || !Array.isArray(listing.result))
    stop("Could not check for existing installations. No site created.");
  const existing = listing.result.filter((s) =>
    /^finmap(?:-[a-z0-9-]+)?$/.test(s.id),
  );
  if (update) {
    try {
      await upgrade({ account, token, sub, existing, prompt });
    } finally {
      prompt.close();
    }
    return;
  }
  if (existing.length) {
    console.log(
      "Found a FINMAP Worker. No changes made. Confirm the site in Workers & Pages and choose Use existing site in the wizard.",
    );
    for (const worker of existing)
      console.log("https://" + worker.id + "." + sub + ".workers.dev");
    prompt.close();
    return;
  }
  const name = "finmap-" + randomBytes(6).toString("hex");
  const site = "https://" + name + "." + sub + ".workers.dev";
  console.log(
    "Account: " +
      account.name +
      "\nSite: " +
      site +
      "\nOne Worker, one D1 database and a six-hour schedule. No paid upgrade request.\nYour site runs this packaged version. Software changes require an owner deployment. Review the source and trust the release before continuing.",
  );

  try {
    if (
      (
        await prompt.question(
          "Check your account and Free plan. Type CREATE to continue: ",
        )
      ).trim() !== "CREATE"
    )
      return;
  } finally {
    prompt.close();
  }
  execFileSync(process.execPath, ["cloud/build.mjs"], { stdio: "inherit" });
  run(["d1", "create", name, "--no-update-config"]);
  const id = query("d1", "list").find((db) => db.name === name)?.uuid;
  if (!/^[0-9a-f-]{36}$/.test(id))
    stop(
      "Could not verify the new D1 database. Stop here and check Workers & Pages and D1.",
    );
  configure(account, name, site, name, id);
  run([
    "d1",
    "execute",
    name,
    "--remote",
    "--file",
    "cloud/schema.sql",
    "--yes",
  ]);
  const code = randomBytes(12).toString("hex").match(/.{4}/g).join("-");
  const key = randomBytes(32),
    salt = randomBytes(16),
    iv = randomBytes(12);
  const wrap = createCipheriv("aes-256-gcm", scryptSync(code, salt, 32), iv);
  const encrypted = Buffer.concat([wrap.update(key), wrap.final()]);
  const backup = {
    site,
    version: 1,
    salt: salt.toString("base64url"),
    iv: iv.toString("base64url"),
    tag: wrap.getAuthTag().toString("base64url"),
    wrapped: encrypted.toString("base64url"),
  };
  writeFileSync(".owner-backup.json", JSON.stringify(backup), {
    flag: "wx",
    mode: 0o600,
  });
  console.log(
    "\nPrivate setup code (include hyphens): " +
      code +
      "\nSave it in a password manager. Keep .owner-backup.json separately. Do not share the terminal or this folder.",
  );
  const dir = mkdtempSync(join(tmpdir(), "finmap-"));
  try {
    const file = join(dir, "secrets.json");
    writeFileSync(
      file,
      JSON.stringify({
        DATA_KEY: key.toString("base64url"),
        SETUP_HASH: createHash("sha256").update(code).digest("base64url"),
      }),
      { flag: "wx", mode: 0o600 },
    );
    run(["deploy", "--secrets-file", file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const handoff = "Continue on iPhone.html";
  const template = readFileSync("phone.template", "utf8");
  writeFileSync(handoff, template.replace("__FINMAP_SITE__", site), {
    flag: "wx",
    mode: 0o600,
  });
  if (process.platform === "darwin") spawnSync("/usr/bin/open", [handoff]);
  if (process.platform === "win32")
    spawnSync(join(process.env.SystemRoot, "System32", "rundll32.exe"), [
      "url.dll,FileProtocolHandler",
      pathToFileURL(join(process.cwd(), handoff)).href,
    ]);
  console.log(
    "Open " +
      site +
      " on your iPhone in Safari. Enter the setup code and create your passkey.",
  );
}
main().catch((err) => {
  console.error("Setup stopped.", err.message);
  process.exit(1);
});
