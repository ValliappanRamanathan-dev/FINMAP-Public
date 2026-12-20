let bank = null,
  busy = false,
  notice = "",
  hosted = "",
  refreshTimer;
const overrides = () =>
  isCloud
    ? finmapCloud.overrides()
    : JSON.parse(
        localStorage["finmapCats-" + bank.env] ||
          localStorage["bloomCats-" + bank.env] ||
          "{}",
      );
function categoryFor(r) {
  const guess = classify(r.name, r.cents);
  if (
    r.detail === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" ||
    ["TRANSFER_IN", "TRANSFER_OUT"].includes(r.primary)
  )
    return "Transfers";
  if (guess === "Transfers" || guess === "Subscriptions") return guess;
  if (r.detail === "FOOD_AND_DRINK_GROCERIES") return "Groceries";
  if (
    ["RENT_AND_UTILITIES_RENT", "LOAN_PAYMENTS_MORTGAGE_PAYMENT"].includes(
      r.detail,
    )
  )
    return "Housing";
  return (
    {
      INCOME: "Income",
      MEDICAL: "Healthcare",
      ENTERTAINMENT: "Entertainment",
      TRAVEL: "Travel",
      BANK_FEES: "Bank fees",
      HOME_IMPROVEMENT: "Home improvement",
      PERSONAL_CARE: "Personal care",
      TRANSPORTATION: "Transport",
      FOOD_AND_DRINK: "Dining",
      RENT_AND_UTILITIES: "Bills",
      GENERAL_MERCHANDISE: "Shopping",
    }[r.primary] || guess
  );
}
function reconcile(rows) {
  const edits = overrides();
  for (const row of rows) row.cat = edits[row.pid] || categoryFor(row);
  if (bank.env === "sandbox") {
    sandboxRows = rows;
    return;
  }
  // Reconcile one matching manual row at a time, keeping genuine repeated purchases.
  const key = (r) =>
    JSON.stringify([
      r.date,
      r.cents,
      r.name.trim().toLowerCase(),
      r.account.trim().toLowerCase(),
    ]);
  const counts = new Map();
  for (const r of own) counts.set(key(r), (counts.get(key(r)) || 0) + 1);
  bankRows = rows.filter((r) => {
    const k = key(r);
    if (!counts.get(k)) return true;
    counts.set(k, counts.get(k) - 1);
    return false;
  });
}
function bankEdit(row) {
  modal(
    esc(row.name),
    `<p>${esc(row.account)} · ${esc(row.date)} · ${usd(row.cents, true)}</p><p>Synced with Plaid. Your category choice is saved in FINMAP.</p><div class="line"><select id="bankCat">${options(row.cat)}</select><button class="primary" id="changeCat">Save category</button></div>`,
  );
  $("#changeCat").onclick = async () => {
    const changes = overrides();
    changes[row.pid] = $("#bankCat").value;
    if (isCloud) {
      try {
        await finmapCloud.save(own, changes);
      } catch (e) {
        return alert(e.message);
      }
    } else localStorage["finmapCats-" + bank.env] = JSON.stringify(changes);
    row.cat = changes[row.pid];
    dialog.close();
    render();
  };
}
async function api(action, params = {}) {
  const result = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-FINMAP": "local" },
    body: JSON.stringify({ env: bank?.env, ...params }),
  });
  const payload = await result.json();
  if (isCloud && result.status === 401 && action !== "logout")
    location.reload();
  if (!result.ok) throw Error(payload.error || "Request failed");
  return payload;
}
function trialNotice() {
  if (bank?.env !== "production") return "";
  // Status alone can contain an empty list before the full snapshot arrives.
  const count =
    Array.isArray(bank.rows) && Array.isArray(bank.items)
      ? bank.items.length
      : null;
  return `<section class="trial-note" aria-label="Plaid Trial limits">
    <div class="line"><strong>Trial limit · 10 lifetime connections</strong>${
      count === null
        ? ""
        : `<span>${count} ${count === 1 ? "link" : "links"} in this workspace</span>`
    }</div>
    <p>One bank login can include several accounts. Duplicate connections count toward your Plaid team’s limit. Disconnecting never restores a slot. Use <b>Reconnect</b> to repair an existing link.</p>
    <p>Check lifetime usage in the <a href="https://dashboard.plaid.com/" target="_blank" rel="noopener noreferrer">Plaid Dashboard</a>. <a href="https://support.plaid.com/hc/en-us/articles/39994173227159-What-is-the-Plaid-Trial-plan" target="_blank" rel="noopener noreferrer">Trial rules</a></p>
  </section>`;
}
function connections() {
  const sandbox = bank?.env === "sandbox",
    items = bank?.items || [];
  const btn = (action, title, cls = "link") =>
    `<button class="${cls}" ${busy ? "disabled" : ""} data-click="${esc(action)}">${title}</button>`;
  return `<article class="connect"><div class="line"><h2>Plaid ${bank ? (sandbox ? "Sandbox" : "Production") : ""}</h2>${btn("bank:status", icon("refresh-cw") + "Check setup")}</div>
 <p role="status">${busy ? "Working…" : esc(notice)}</p>
 ${
   !bank
     ? isCloud
       ? "Refresh setup to check your bank connection."
       : "Start FINMAP with Open FINMAP.command to access Plaid."
     : !bank.ready
       ? isCloud
         ? `${
             bank.setupAvailable
               ? `<h2>Connect your bank or card</h2>
 <p>Start with your Plaid developer account. Sign in or create one, then verify your Production keys once on this FINMAP site.</p>
 <a class="primary setup-plaid" href="/api/plaid-setup">${icon("landmark")} Set up Plaid</a>`
               : `<p>${bank.inAppSetup ? "Existing Plaid settings are incomplete. Restore your original credentials before reconnecting." : "This installation needs the FINMAP 1.2 backend to set up Plaid here. Keep your existing site and database. Ask the site owner to update the Worker."}</p>`
           }
 <button class="link" data-click="upload">${icon("upload")}Import statements instead</button>`
         : `<h2>Set up ${sandbox ? "test" : "live"} access</h2><p>Open the <a href="https://dashboard.plaid.com/developers/keys" target="_blank" rel="noopener">Plaid Dashboard</a>. ${sandbox ? "Run <b>Set Up Sandbox.command</b> in the FINMAP folder and enter your Client ID and Sandbox secret." : "Follow the Production instructions in the README and confirm your Trial plan in Plaid."} Keys are stored in macOS Keychain. Return here and select Check setup.</p>`
       : `
 <p>${sandbox ? "Test with sample bank accounts. No personal data or Trial connections are used." : "Plaid is configured. Choose a US bank or credit card. For an existing institution, use Reconnect."}</p>
 ${bank.linking ? "" : `<div class="line">${btn("bank:start", icon("landmark") + "Connect a bank", "primary")}${sandbox ? btn("bank:fixture", "Add Sandbox test bank") : ""}</div>`}
 ${bank.linking ? `<p>If you finished with Plaid, check the connection before starting another.</p><div class="line">${hosted ? `<a class="primary" target="_blank" rel="noopener noreferrer" href="${esc(hosted)}">Open Plaid ↗</a>` : ""}${btn("bank:finish", "Check connection", "primary")}${bank.inAppSetup ? btn("bank:cancel-link", "Cancel unfinished setup") : ""}</div>` : ""}`
 }
 ${trialNotice()}
 </article><article><div class="line"><h2>Connected institutions</h2>${items.length ? btn("bank:sync", icon("refresh-cw") + "Sync now") : ""}</div>
 ${items.map((r) => `<div class="source line"><div><b>${esc(r.name)}</b><p>${r.count} posted USD transactions · ${r.synced ? new Date(r.synced * 1000).toLocaleString() : "Awaiting sync"}</p>${r.error ? `<p>Sync issue · ${esc(r.error)}</p>` : ""}</div><div>${btn("bank:start:" + r.id, "Reconnect")}${btn("bank:remove:" + r.id, "Disconnect")}</div></div>`).join("") || "<p>No institutions connected.</p>"}
 ${items.length ? btn("showBankLedger", "View " + (sandbox ? "Sandbox" : "personal") + " dashboard →", "primary") : ""}
 <p>FINMAP checks for updates every six hours${isCloud ? " when connected" : " while open"}. Initial history can take a few minutes. Use Sync now to check again. Only posted USD transactions from checking, savings and credit accounts are included. Avoid importing overlapping statement periods.</p></article>`;
}
function showBankLedger() {
  testing = bank.env === "sandbox";
  demo = false;
  month =
    data()
      .map((r) => r.date.slice(0, 7))
      .sort()
      .pop() || now;
  go("Overview");
}
async function bankAction(action, id, auto = false, confirmed = false) {
  if (busy) return;
  let confirmation;
  if (action === "start" && !id && bank.env === "production") {
    if (isCloud && !confirmed) {
      modal(
        "Connect a bank",
        `<p>Plaid Trial allows 10 lifetime connections. Duplicates count and disconnecting does not restore a slot. Use Reconnect for a bank already listed.</p>
        <p>Plaid and your bank will ask you to approve access. Return to FINMAP after approval.</p>
        <div class="line"><button class="primary" data-click="confirmLink">Continue to Plaid</button>
        <button class="link" data-click="close">Cancel</button></div>`,
      );
      return;
    }
    confirmation = isCloud
      ? "LINK"
      : prompt(
          "Connect a real bank? Plaid Trial allows 10 lifetime connections. Type LINK to continue.",
        );
    if (confirmation !== "LINK") return;
  }
  if (
    action === "remove" &&
    !confirm(
      bank.env === "sandbox"
        ? "Remove this test connection and its Sandbox transactions?"
        : "Disconnect this institution and remove its synced rows from FINMAP? Trial slots are not restored.",
    )
  )
    return;
  busy = true;
  notice = "";
  if (view === "Connections") render();
  try {
    if (action === "start") {
      hosted = (await api("start", { id, confirm: confirmation })).url;
      bank.linking = true;
      if (bank.inAppSetup) location.assign(hosted);
    } else {
      bank = await api(action, { id });
      if (action === "finish" || action === "fixture") bank = await api("sync");
      else if (action === "remove" || action === "status")
        bank = await api("snapshot");
      if (!bank.linking) hosted = "";
      if (bank.rows) {
        reconcile(bank.rows);
        if (
          bank.env === "production" &&
          bankRows.length &&
          !isCloud &&
          demo &&
          !localStorage.finmap1 &&
          !sessionStorage.sampleChoice
        ) {
          demo = false;
          month =
            data()
              .map((r) => r.date.slice(0, 7))
              .sort()
              .pop() || now;
        }
      }
      if (bank.items.length)
        notice = bank.items.some((i) => i.error)
          ? "Some accounts need attention. See below."
          : bank.rows.length
            ? "Your synced dashboard is ready."
            : "No posted transactions yet. Try Sync now in a few minutes.";
    }
  } catch (e) {
    notice = e.message;
  } finally {
    busy = false;
    if (!dialog.open && (view === "Connections" || !auto || testing || !demo))
      render();
  }
}
async function routine() {
  if (dialog.open || busy) return;
  await bankAction("status", null, true);
  if (
    bank?.ready &&
    bank.items.some((i) => Date.now() / 1000 - (i.synced || 0) >= 21600)
  )
    await bankAction("sync", null, true);
}
if (!isCloud) {
  render();
  routine();
  refreshTimer = setInterval(routine, 21600000);
}
