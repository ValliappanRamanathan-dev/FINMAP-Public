"use strict";
const $ = (s) => document.querySelector(s);
const preset = "__FINMAP_SITE__";
const handoff = !$("#archive").textContent;
const stages = ["Workspace", "Cloudflare", "iPhone", "Transactions", "Finish"];
const cf = "https://dash.cloudflare.com/",
  plaid = "https://dashboard.plaid.com/",
  authGuide =
    "https://developers.cloudflare.com/fundamentals/user-profiles/2fa/";
const ico = (name) => '<i data-lucide="' + name + '"></i>';
const link = (url, label, btn = false) =>
  '<a href="' +
  url +
  '" target="_blank" rel="noopener noreferrer" class="' +
  (btn ? "inline" : "") +
  '">' +
  label +
  (btn ? ico("arrow-up-right") : "") +
  "</a>";
const note = (text, tone = "") =>
  '<div class="note ' +
  tone +
  '">' +
  ico(
    tone === "good"
      ? "shield-check"
      : tone === "warn"
        ? "triangle-alert"
        : "info",
  ) +
  "<span>" +
  text +
  "</span></div>";
const option = (id, icon, tone, title, desc) =>
  '<button class="opt" id="' +
  id +
  '"><span class="tile ' +
  tone +
  '">' +
  ico(icon) +
  "</span><span><strong>" +
  title +
  "</strong><small>" +
  desc +
  "</small></span>" +
  ico("chevron-right") +
  "</button>";
const steps = (...lines) =>
  "<ol>" +
  lines.map((line) => "<li><span>" + line + "</span></li>").join("") +
  "</ol>";
const detail = (title, text) =>
  "<details><summary>" + title + "</summary><p>" + text + "</p></details>";
const check = (label) =>
  '<label class="check"><input id="confirm" type="checkbox"><span>' +
  label +
  "</span></label>";
const input =
  '<label class="field" for="url">Your FINMAP web address</label><input id="url" autocomplete="off" spellcheck="false" type="url" placeholder="https://finmap.example.workers.dev" aria-describedby="error"><div role="alert" class="error" id="error"></div>';
const findSite =
  "In " +
  link(cf, "Cloudflare") +
  ", open <b>Workers &amp; Pages</b> and select your FINMAP Worker. Copy its workers.dev address. If you already have an iPhone passkey, keep the exact address it was created for.";
const mfa =
  "Open " +
  link(cf, "Cloudflare") +
  " and choose <b>My Profile → Authentication → Two-Factor Authentication</b>. Add a security key or authenticator if needed. Save your recovery codes privately. " +
  link(authGuide, "See instructions") +
  ".";
function valid(value) {
  const address = value.trim().replace(/\/$/, "").toLowerCase();
  return /^https:\/\/finmap(?:-[a-z0-9-]{1,56})?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(
    address,
  )
    ? address
    : "";
}
const initial = valid(preset);
let site = initial,
  existing = true,
  windows = /win/i.test(navigator.platform),
  method = "",
  newAccount = false;
const on = (id, fn) => {
  $("#" + id).onclick = fn;
};
on("help", () => $("#info").showModal());
on("close", () => $("#info").close());
function view(index, title, lede, content, back, cta, action) {
  $("nav").innerHTML = stages
    .map(
      (s, i) =>
        '<div class="stage ' +
        (i === index ? "active" : i < index ? "done" : "") +
        '" ' +
        (i === index ? 'aria-current="step"' : "") +
        "><span>" +
        (i < index ? ico("check") : i + 1) +
        "</span>" +
        s +
        "</div>",
    )
    .join("");
  $("#counter").textContent =
    "Step " + (index + 1) + " of 5  ·  " + stages[index];
  $("#page").innerHTML =
    '<h1 tabindex="-1">' +
    title +
    '</h1><p class="lede">' +
    lede +
    "</p>" +
    content;
  $("footer").innerHTML =
    (back
      ? '<button class="back" id="back">' + ico("arrow-left") + "Back</button>"
      : '<span class="soft">' + ico("laptop") + "Windows &amp; Mac</span>") +
    (cta
      ? '<button class="primary" id="next">' +
        cta +
        ico("arrow-right") +
        "</button>"
      : '<span class="soft">' +
        ico("lock-keyhole") +
        "Local setup guide</span>");
  if (back) on("back", back);
  if (cta) on("next", action);
  if ($("#confirm") && cta) {
    $("#next").disabled = true;
    $("#confirm").onchange = (e) => ($("#next").disabled = !e.target.checked);
  }
  if ($("#url")) {
    $("#url").value = site;
    $("#url").onkeydown = (e) => {
      if (e.key === "Enter") $("#next").click();
    };
    $("#url").oninput = () => {
      $("#error").textContent = "";
    };
  }
  lucide.createIcons();
  $("h1").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function start() {
  method = "";
  view(
    0,
    initial ? "Welcome back to FINMAP" : "Let’s set up FINMAP",
    "Use your laptop for setup. Once FINMAP is on your iPhone, you can turn the laptop off.",
    option(
      "old",
      "smartphone",
      "mint",
      "Use existing site",
      initial
        ? "Keep your current address, ledger and passkey."
        : "I already have a FINMAP address or passkey.",
    ) +
      (handoff
        ? ""
        : option(
            "upgrade",
            "download",
            "mint",
            "Update existing FINMAP",
            "Install this release on your current site. Keep the same address and passkey.",
          )) +
      (handoff
        ? ""
        : option(
            "recover",
            "shield-check",
            "",
            "Repair & recovery",
            "Check an interrupted update or return to a working version.",
          )) +
      option(
        "fresh",
        "cloud",
        "",
        "Set up a new site",
        "Use a new or existing Cloudflare account for a separate workspace.",
      ) +
      note(
        "Have a Cloudflare or Plaid account but no FINMAP site? Choose <b>Set up a new site</b>. You can reuse those accounts.",
      ),
  );
  if (!handoff) {
    on("upgrade", upgrade);
    on("recover", recover);
  }
  on("old", () => {
    existing = true;
    site = initial;
    reuse();
  });
  on("fresh", () => {
    existing = false;
    site = "";
    accounts();
  });
}
function capture() {
  const value = valid($("#url").value);
  if (!value) {
    $("#error").textContent =
      "Use just your HTTPS FINMAP workers.dev address. Remove any path, setup code or extra text.";
    $("#url").focus();
    return;
  }
  site = value;
  phone();
}
function reuse() {
  existing = true;
  view(
    1,
    "Keep your existing setup",
    "Confirm the site from your Cloudflare account. You can skip installation and go directly to your iPhone.",
    input +
      detail("Find my site address", findSite) +
      note(mfa, "warn") +
      note(
        "Your FINMAP passkey and your Cloudflare login are separate. This wizard never asks for either.",
      ),
    handoff ? null : start,
    "Show iPhone QR",
    capture,
  );
}
function accounts() {
  view(
    1,
    "Do you have Cloudflare?",
    "Cloudflare hosts your personal FINMAP app and database. Keep it on the Free plan and check usage in your dashboard.",
    option(
      "have",
      "user-check",
      "mint",
      "I have an account",
      "Sign in to your existing Cloudflare account.",
    ) +
      option(
        "need",
        "user-plus",
        "",
        "I need an account",
        "Create your account and verify your email.",
      ) +
      detail(
        "Already deployed FINMAP?",
        findSite + " Go back and choose Use existing site.",
      ),
    start,
  );
  on("have", () => {
    newAccount = false;
    prepare();
  });
  on("need", () => {
    newAccount = true;
    prepare();
  });
}
function prepare() {
  view(
    1,
    newAccount
      ? "Create your Cloudflare account"
      : "Prepare your Cloudflare account",
    "Use the links below, then return to this tab. You control the data and the hosting account.",
    steps(
      newAccount
        ? link(cf + "sign-up", "Create a free account", true) +
            " Verify the email address you use."
        : link(cf, "Sign in to Cloudflare", true) +
            " Select the account you want to use.",
      mfa,
      "Open <b>Workers &amp; Pages</b>. Set your workers.dev subdomain if asked. If you see an existing FINMAP Worker, use its address instead.",
    ) +
      '<button class="inline" id="switch">I found an existing site</button>' +
      check("I checked my Free plan and secured my account."),
    accounts,
    "Continue to install",
    install,
  );
  on("switch", reuse);
}
function download() {
  const bytes = Uint8Array.from(atob($("#archive").textContent), (c) =>
    c.charCodeAt(0),
  );
  const url = URL.createObjectURL(
    new Blob([bytes], { type: "application/zip" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "FINMAP-Install.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  $("#download").textContent = "Download again";
}
function recover() {
  view(
    1,
    "Repair & recovery",
    "Keep your existing site and keys. Never use Create to repair a site.",
    steps(
      "Check the original address and passkey. If you see a new setup prompt, stop. Keep your original folder and backups.",
      "Open " +
        link(cf, "Cloudflare") +
        " → Workers &amp; Pages → your Worker → Deployments. Compare the active version to the previous ID recorded in the update folder’s hidden .owner-recovery.json.",
      "If an update broke the site, roll back to a compatible version. Disable shared updates on older versions. Reopen your original address.",
      "A Worker rollback leaves D1 unchanged. Restore D1 only for confirmed data loss with expert help. Restoring can erase later changes. Read HELP.txt before proceeding.",
    ) +
      note(
        "Never share recovery files, setup codes or account credentials.",
        "warn",
      ),
    start,
  );
}
function upgrade() {
  view(
    1,
    "Update existing FINMAP",
    "Install the interface and backend together. This release keeps your database and requires no schema changes.",
    '<div class="chips"><button id="win" aria-pressed="' +
      windows +
      '">Windows</button><button id="mac" aria-pressed="' +
      !windows +
      '">Mac</button></div>' +
      steps(
        "Save open edits. Confirm you can unlock your existing site. Keep your original setup folder and a secure backup. Check the release in " +
          link(
            "https://github.com/ValliappanRamanathan-dev/FINMAP-Public/releases/latest",
            "GitHub Releases",
          ) +
          ".",
        "Install " +
          link("https://nodejs.org/en/download/", "Node.js 24 LTS") +
          " with npm if needed. " +
          '<button class="inline" id="download">Save update ZIP</button> ' +
          (windows ? "Use Extract All" : "Double-click the ZIP") +
          " in a new empty folder. Never merge with your original folder.",
        "Run <b>Update on " +
          (windows ? "Windows.cmd" : "Mac.command") +
          "</b>. Sign in to your own Cloudflare account. Verify the exact site and database before typing the UPDATE phrase shown.",
        "Wait for verification. Keep the recovery file private. Reopen your existing iPhone icon and check your ledger and Connections. No new passkey or bank login is required.",
      ) +
      note(
        "If anything looks unfamiliar, cancel and use Repair &amp; recovery. This updater supports standard FINMAP installations only.",
        "warn",
      ),
    start,
  );
  on("download", download);
  on("win", () => {
    windows = true;
    upgrade();
  });
  on("mac", () => {
    windows = false;
    upgrade();
  });
}
function install() {
  view(
    1,
    "Install your private site",
    "Choose your laptop. You keep your own database, passkey and bank keys. Your site runs the version you install. Review the release before granting Cloudflare access.",
    '<div class="chips"><button id="win" aria-pressed="' +
      windows +
      '">Windows 11</button><button id="mac" aria-pressed="' +
      !windows +
      '">Mac</button></div>' +
      steps(
        "Install " +
          link("https://nodejs.org/en/download/", "Node.js 24 LTS") +
          " with npm if needed. " +
          (windows ? "Use the Windows installer." : "Use the macOS installer."),
        '<button id="download" class="inline">' +
          ico("download") +
          "Save installer ZIP</button> " +
          (windows
            ? "Right-click the ZIP and choose <b>Extract All</b>."
            : "Double-click the ZIP to extract it.") +
          " Keep the folder private.",
        "Open the extracted folder. Double-click <b>Install on " +
          (windows ? "Windows.cmd" : "Mac.command") +
          "</b>. Approve Cloudflare sign-in. Check the account and type <b>CREATE</b> only for a new workspace.",
        "Save the private setup code in a password manager. Keep <b>.owner-backup.json</b> separately. Wait for the iPhone page to open automatically.",
      ) +
      detail(
        "If the installer stops",
        "Read HELP.txt in the extracted folder. Never turn off device security. If setup stopped after CREATE, preserve the folder and check for an existing Worker and D1 database before retrying.",
      ) +
      '<button class="inline" style="margin-top:15px" id="found">I have the site address</button>',
    prepare,
  );
  on("download", download);
  on("win", () => {
    windows = true;
    install();
  });
  on("mac", () => {
    windows = false;
    install();
  });
  on("found", manual);
}
function manual() {
  view(
    1,
    "Confirm your site address",
    "Paste the HTTPS address printed by the installer. Keep the setup code private.",
    input +
      detail("Where do I find it?", findSite) +
      note(
        "If the installer found an existing site, use the passkey you already have.",
      ),
    install,
    "Show iPhone QR",
    capture,
  );
}
const passkeyHelp =
  "This wizard’s QR opens FINMAP on your iPhone. A second QR after <b>Unlock FINMAP</b> on your computer signs you in on that computer. If it stays on Connecting, turn on Bluetooth on both devices, keep them nearby and scan a fresh code with Camera. To use just your iPhone, open the address directly in Safari and unlock with Face ID.";
function phone() {
  if (!valid(site)) return reuse();
  view(
    2,
    "Continue on your iPhone",
    "Check the address before scanning. The QR contains only the site address.",
    '<div id="phone"><div id="qr"></div><div>' +
      steps(
        "Open <b>Camera</b>, scan the code and open the link in Safari.",
        "<b>Unlock FINMAP</b> with your saved passkey. If your new site asks for a code, enter it on your phone and tap <b>Create passkey</b>.",
        "In Safari choose <b>Share → Add to Home Screen</b>. Turn on <b>Open as Web App</b> and tap <b>Add</b>.",
      ) +
      "</div></div>" +
      '<div class="address">' +
      link(site, site) +
      "</div>" +
      note(passkeyHelp) +
      detail(
        "Having trouble?",
        "If your default browser opens instead, open the same address in Safari. For an existing site, an unexpected setup prompt means you should stop and check the address. " +
          link(
            "https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios",
            "Apple’s Home Screen guide",
          ),
      ) +
      check("I opened my FINMAP workspace on my iPhone."),
    existing ? reuse : manual,
    "Choose how to add data",
    money,
  );
  const qr = qrcode(0, "M");
  qr.addData(site);
  qr.make();
  $("#qr").innerHTML = qr.createSvgTag({
    cellSize: 4,
    margin: 16,
    scalable: true,
    alt: "Open your FINMAP site",
  });
}
function money() {
  view(
    3,
    "How will you add transactions?",
    "Choose what works today. You can change your mind later in FINMAP.",
    option(
      "manual",
      "file-text",
      "mint",
      "Upload statements",
      "Use CSV or searchable PDFs. No Plaid account required.",
    ) +
      option(
        "sync",
        "landmark",
        "",
        "Connect a bank",
        "Set up Plaid, use your approved Trial or check an existing connection.",
      ) +
      option(
        "later",
        "clock",
        "peach",
        "Decide later",
        "Try a sample transaction first.",
      ),
    phone,
  );
  on("manual", () => {
    method = "manual";
    imports();
  });
  on("sync", bank);
  on("later", () => {
    method = "later";
    finish();
  });
}
function imports() {
  view(
    3,
    "Import one statement",
    "Start with one account and compare the result against your statement.",
    steps(
      "On your iPhone select the statement month and tap <b>Upload statements</b>. Choose a CSV or unlocked PDF with selectable text.",
      "Check account names, US dates and USD amounts. Purchases should be negative and deposits positive. Check flagged duplicates.",
      "Mark both sides of a credit card payment as <b>Transfers</b>. Choose <b>Import selected</b> and compare totals on Home.",
    ) +
      note(
        "Your browser reads the statement. FINMAP saves the selected transactions to your Cloudflare database. Avoid overlapping dates with bank sync.",
      ),
    money,
    "Finish guide",
    finish,
  );
}
function bank() {
  view(
    3,
    "Where are you with Plaid?",
    "Check Connections in FINMAP first. If this is your first time, sign in or create a Plaid account below.",
    '<div class="chips">' +
      link(plaid, "Sign in to Plaid", true) +
      link(plaid + "signup", "Create Plaid account", true) +
      "</div>" +
      "<p>" +
      link(site + "/?connections", "Open FINMAP Connections", true) +
      "</p>" +
      option(
        "linked",
        "check-check",
        "mint",
        "My bank is already connected",
        "Check the latest transactions without adding a duplicate.",
      ) +
      option(
        "ready",
        "link",
        "",
        "Connect a bank is available",
        "My FINMAP site already has the Production keys.",
      ) +
      option(
        "approved",
        "key-round",
        "peach",
        "My Trial is approved",
        "Finish one-time setup inside FINMAP.",
      ) +
      option(
        "apply",
        "user-plus",
        "",
        "I need Trial access",
        "Use an existing Plaid login or sign up.",
      ),
    money,
  );
  on("linked", linked);
  on("ready", connect);
  on("approved", keys);
  on("apply", apply);
}
function apply() {
  view(
    3,
    "Get Plaid access",
    "Plaid is optional. You can start with statements while you wait.",
    steps(
      link(plaid, "Sign in to Plaid", true) +
        " or " +
        link(plaid + "signup", "create an account") +
        ".",
      "Check your plan and request Trial access for <b>Transactions</b> if eligible. Review terms directly with Plaid. You can leave this page and return later.",
      "After approval, choose <b>My Trial is approved</b> below.",
    ) +
      note(
        "Trial allows up to 10 Production connections. Duplicate links count and disconnecting does not return a slot. " +
          link(
            "https://support.plaid.com/hc/en-us/articles/39994173227159-What-is-the-Plaid-Trial-plan",
            "Check eligibility and limits",
          ),
      ) +
      '<br><button class="inline" id="skip">Use statements for now</button>',
    bank,
    "My Trial is approved",
    keys,
  );
  on("skip", () => {
    method = "manual";
    imports();
  });
}
function keys() {
  view(
    3,
    "Set up Plaid in FINMAP",
    "Plaid sign-in opens the dashboard. Each personal FINMAP site also needs one-time API authorization.",
    steps(
      link(site + "/?connections", "Open Connections", true) +
        " on your computer or use <b>Menu → Connections</b> on iPhone. Unlock with your passkey.",
      "Choose <b>Set up Plaid</b>. If you already see <b>Connect a bank</b>, skip this step.",
      "Use " +
        link(plaid + "developers/keys", "Plaid Production keys") +
        " to copy your Client ID and Production secret into your own FINMAP site. Tap <b>Verify and save</b>.",
    ) +
      note(
        "Your site verifies and encrypts the values. Never paste credentials into a chat, the downloaded wizard or a public page. Bank sign-in happens later.",
      ) +
      check("Connect a bank is available in FINMAP."),
    bank,
    "Continue to bank",
    connect,
  );
}
function connect() {
  method = "connect";
  view(
    3,
    "Link one bank at a time",
    "If the institution is already listed in Connections, use Reconnect instead of adding it again.",
    steps(
      "On iPhone, tap <b>Menu → Connections</b>. Select <b>Connect a bank</b>. Review the Trial warning and tap <b>Continue to Plaid</b>.",
      "Select your institution and approve the accounts you want to share. Follow the bank’s sign-in prompts.",
      "FINMAP checks the link when Plaid sends you back. If needed, return to <b>Connections → Check connection</b> and tap <b>Sync now</b>. Initial history may take a few minutes.",
    ) +
      note(
        "Only link real accounts after verifying your Trial plan. A duplicate connection can permanently use another Trial slot.",
        "warn",
      ) +
      check("My institution is listed in Connections."),
    bank,
    "Finish guide",
    finish,
  );
}
function linked() {
  method = "linked";
  view(
    3,
    "Check your existing connection",
    "Keep your current bank connection.",
    steps(
      "In <b>Connections</b>, review the institution and last sync. Use <b>Sync now</b> if necessary.",
      "If action is required, tap <b>Reconnect</b> for that institution and follow Plaid’s prompts.",
      "Check <b>Activity</b> for posted transactions. Pending charges may appear later.",
    ) +
      note(
        "Your Cloudflare Worker checks for updates every six hours even with the laptop off.",
        "good",
      ),
    bank,
    "Finish guide",
    finish,
  );
}
function finish() {
  const bankMode = ["linked", "connect"].includes(method);
  view(
    4,
    "Your iPhone takes it from here",
    "Open FINMAP from your Home Screen whenever you need it. You can close this wizard and turn off your computer.",
    note(
      "Cloudflare hosts the app and stores your encrypted ledger. You need an internet connection on your phone.",
      "good",
    ) +
      "<br><h2>What to check next</h2>" +
      steps(
        bankMode
          ? "Check <b>Connections</b> for your last successful sync. Compare posted transactions with your bank."
          : method === "manual"
            ? "Review this month’s <b>Home</b> totals and check categories in <b>Activity</b>."
            : "Try <b>Activity → Add transaction</b>. Save a $4.50 coffee as -4.50. Reopen FINMAP and delete the test entry.",
        "Keep your passkey recoverable. Use the lock icon to sign out. Back up transactions from <b>Menu → Files → Export all transactions</b>. Protect the unencrypted CSV.",
        "Bookmark your address. " + link(site, site),
      ) +
      note(passkeyHelp) +
      '<br><button class="inline" id="again">Review transaction options</button>',
    { linked, connect, manual: imports, later: money }[method],
    "Open FINMAP on this computer",
    () => window.open(site, "_blank", "noopener,noreferrer"),
  );
  on("again", money);
}
if (handoff) {
  existing = true;
  phone();
} else start();
