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
  if (cardPayment(r) || ["TRANSFER_IN", "TRANSFER_OUT"].includes(r.primary))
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
    }[r.primary] || (r.card && guess === "Income" ? "Other" : guess)
  );
}
function reconcile(rows) {
  const edits = overrides();
  const credit = new Set(
    (bank.items || []).flatMap((b) =>
      (b.accounts || []).filter((a) => a.type === "credit").map((a) => a.ref),
    ),
  );
  for (const row of rows) {
    row.card = credit.has(row.ref);
    row.cat = edits[row.pid] || categoryFor(row);
  }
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
  return (
    (isCloud ? accountsLink() : "") +
    `<article class="connect"><div class="line"><h2>Plaid ${bank ? (sandbox ? "Sandbox" : "Production") : ""}</h2>${btn("bank:status", icon("refresh-cw") + "Check setup")}</div>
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
 ${items.map((r) => `<div class="source line"><div><b>${esc(r.name)}</b><p>${r.count} posted USD transactions · ${r.synced ? new Date(r.synced * 1000).toLocaleString() : "Awaiting sync"}</p>${isCloud ? `<p>${historyLabel(r)} · Last successful bank refresh ${stamp(r.bankUpdated)}</p>` : ""}${r.error ? `<p>Sync issue · ${esc(r.error)}</p>` : ""}</div><div>${btn("bank:start:" + r.id, "Reconnect")}${btn("bank:remove:" + r.id, "Disconnect")}</div></div>`).join("") || "<p>No institutions connected.</p>"}
 ${items.length ? btn("showBankLedger", "View " + (sandbox ? "Sandbox" : "personal") + " dashboard →", "primary") : ""}
 <p>FINMAP checks for updates every six hours${isCloud ? " when connected" : " while open"}. Initial history can take a few minutes. Use Sync now to check again. Only posted USD transactions count toward totals. Pending activity appears separately in Accounts. Avoid importing overlapping statement periods.</p></article>`
  );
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
  if (view === "Connections" || view === "Accounts") render();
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
    if (
      !dialog.open &&
      (view === "Connections" ||
        view === "Accounts" ||
        !auto ||
        testing ||
        !demo)
    )
      render();
    if (action === "finish") historyDelay = 20000;
    if (isCloud) queueHistory();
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

// Follow the initial import while the owner is active. Scheduled sync continues
// on the Worker when the phone is closed. Never force a paid refresh.
let historyTimer,
  historyDelay = 20000,
  cycleView = false;
function queueHistory() {
  clearTimeout(historyTimer);
  if (
    !bank?.ready ||
    !bank.items.some(
      (b) =>
        (!b.error || b.error === "PRODUCT_NOT_READY") &&
        b.history !== "HISTORICAL_UPDATE_COMPLETE",
    )
  ) {
    historyDelay = 20000;
    return;
  }
  historyTimer = setTimeout(() => {
    if (
      document.hidden ||
      document.documentElement.classList.contains("locked") ||
      busy ||
      bank.linking ||
      document.querySelector("dialog[open]") ||
      document.activeElement?.matches("input,textarea,select")
    )
      return queueHistory();
    historyDelay = Math.min(300000, historyDelay * 2);
    bankAction("initial-sync", null, true);
  }, historyDelay);
}
function historyLabel(b) {
  if (b.error === "PRODUCT_NOT_READY") return "Preparing first import";
  if (b.error) return "Sync needs attention";
  return (
    {
      HISTORICAL_UPDATE_COMPLETE: "History complete",
      INITIAL_UPDATE_COMPLETE: "Loading older transactions",
      NOT_READY: "Preparing first import",
    }[b.history] ||
    (b.synced ? "History unconfirmed" : "Waiting for first sync")
  );
}
const stamp = (t) =>
  t && Number.isFinite(Date.parse(t))
    ? new Date(t).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZoneName: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Unavailable";
const billDate = (d) =>
  d && Number.isFinite(Date.parse(d))
    ? new Date(d + "T12:00").toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Unavailable";
const moneyLabel = (c) => (Number.isSafeInteger(c) ? usd(c, true) : "—");
function allAccounts() {
  return (bank?.items || []).flatMap((b) =>
    (b.accounts || []).map((a) => ({ ...a, bank: b })),
  );
}
function accountsLink() {
  return `<button class="account-link" data-click="page:Accounts">${icon("wallet")} Accounts &amp; Balances <span>View bills ${icon("chevron-right")}</span></button>`;
}
function billInfo(a) {
  const newer = a.bill?.end && a.manual?.end && a.bill.end > a.manual.end;
  return !newer && a.manual ? { ...a.manual, manual: true } : a.bill || {};
}
function billsPanel() {
  const cards = allAccounts()
    .filter((a) => a.type === "credit")
    .sort((a, b) =>
      (billInfo(a).due || "z").localeCompare(billInfo(b).due || "z"),
    );
  if (!cards.length) return "";
  return `<article class="due-panel"><div class="line"><h2>Bills to pay</h2><span>Credit cards</span></div>
 ${cards
   .map((a) => {
     const bill = billInfo(a);
     const remaining = bill.remaining;
     const due = bill.due
       ? "Due " + billDate(bill.due)
       : "Due date unavailable";
     return `<div class="due-row"><div><strong>${esc(a.label)}</strong><small>${due} · ${bill.manual ? "Entered by you" : a.bill ? "From bank" : "Add statement"}</small></div>
  <div><strong>${remaining === 0 ? "Paid" : remaining != null ? moneyLabel(remaining) : bill.statement != null ? moneyLabel(bill.statement) : "—"}</strong>
  <small>${remaining != null ? "Recorded remaining" : bill.statement != null ? "Statement balance" : "Check issuer"}</small></div>
  <button class="link" data-click="bill:${a.ref}" aria-label="Edit statement for ${esc(a.label)}">${icon(bill.manual ? "pencil" : "plus")}${bill.manual ? "Edit" : "Set bill"}</button></div>`;
   })
   .join("")}
 <small>Statement balances may include payments already made. Verify the amount still due with your issuer. Recording a bill never adds an expense or sends money.</small></article>`;
}
function accountPeriod(a) {
  const bill = billInfo(a);
  if (a.type === "credit" && cycleView) {
    if (!bill.start || !bill.end) return null;
    return {
      label: billDate(bill.start) + " – " + billDate(bill.end),
      matches: (r) => r.date >= bill.start && r.date <= bill.end,
    };
  }
  return { label: label(month), matches: (r) => r.date.startsWith(month) };
}
function accountDetails(a) {
  const b = a.bank,
    card = a.type === "credit",
    period = accountPeriod(a),
    bill = billInfo(a);
  const rows = (bank.rows || []).filter(
    (r) => r.ref === a.ref && period?.matches(r),
  );
  const holds = (b.pending || []).filter((r) => r.ref === a.ref);
  const spend = totals(rows).expenses;
  const held = holds.reduce(
    (sum, r) =>
      sum +
      (r.cents < 0 && categoryFor({ ...r, card }) !== "Transfers"
        ? -r.cents
        : 0),
    0,
  );
  const line = (title, value) =>
    `<div class="line"><span>${title}</span><strong>${value}</strong></div>`;
  const amount =
    a.current == null
      ? "—"
      : moneyLabel(card ? Math.abs(a.current) : a.current);
  return `<article class="account-card ${card ? "credit" : "cash"}">
 <div class="balance-face"><div class="line"><span>${icon(card ? "credit-card" : "landmark")}${esc(b.name)}</span><small>${card ? "CREDIT" : "DEPOSIT"}</small></div>
 <h2>${esc(a.label)}</h2><strong>${amount}</strong>
 <small>${card ? (a.current < 0 ? "Credit in your favor" : "Current outstanding") : "Current balance"} · Cached</small></div>
 <div class="balance-lines">
 ${card && isCloud ? `<button class="link" data-spend="statement" data-value="${esc(a.ref)}">${icon("list-checks")} Check statement</button>` : ""}
 ${b.balanceError || b.error ? '<small class="sync-warning">Balance may be stale. Verify with your bank.</small>' : ""}
 ${card ? line("Statement balance", moneyLabel(bill.statement)) + line("Minimum payment", moneyLabel(bill.minimum)) + line("Due date", billDate(bill.due)) : line("Available", moneyLabel(a.available))}
 ${period ? line("Posted spending", isCloud?outlook.drill(a.label+" spending",rows,moneyLabel(spend),period.label):moneyLabel(spend)) + `<small>${period.label} · ${rows.length} posted · Transfers excluded</small>` : `<button class="link" data-click="bill:${a.ref}">Set billing cycle dates</button>`}
 <details><summary>Pending activity · ${holds.length}${holds.length ? " · " + moneyLabel(held) + " in charges" : ""}</summary>${holds.map((r) => line(esc(r.name), moneyLabel(r.cents))).join("") || "<small>No pending items reported.</small>"}<small>Excluded from spending. Your bank may omit authorizations.</small></details>
 ${
   period
     ? `<details><summary>Posted activity · ${rows.length}</summary>${
         rows
           .slice()
           .sort((x, y) => y.date.localeCompare(x.date))
           .map(
             (r) =>
               line(esc(r.name), moneyLabel(r.cents)) +
               `<small>${billDate(r.date)} · ${esc(r.cat)}</small>`,
           )
           .join("") ||
         "<small>No transactions returned for this period.</small>"
       }</details>`
     : ""
 }
 </div></article>`;
}
function balanceValue(a, debt) {
  if (!Number.isSafeInteger(a.current)) return null;
  return debt ? Math.max(0, a.current) : a.current;
}
function sumBalance(list, debt = false) {
  return list.length && list.every((a) => balanceValue(a, debt) != null)
    ? list.reduce((n, a) => n + balanceValue(a, debt), 0)
    : null;
}
function explainBalances(key) {
  const debt = key === "outstanding",
    title = debt ? "Card outstanding" : "Bank balances";
  const list = allAccounts().filter(
    (a) => a.type === (debt ? "credit" : "depository"),
  );
  showCalculation(
    title,
    "Latest reported balances",
    debt
      ? "Sum of positive current card balances"
      : "Sum of current deposit account balances",
    list
      .map((a) =>
        calcRow(
          a.label,
          balanceValue(a, debt),
          debt && a.current < 0 ? "Credit balance counts as zero" : a.bank.name,
        ),
      )
      .join("") + calcRow(title, sumBalance(list, debt), "", true),
    "A dash means there are no matching accounts or a balance is unavailable. " +
      (debt
        ? "The outstanding balance can differ from the statement due and from monthly purchases."
        : "Your cash plan can use a lower available balance or a starting amount you enter."),
  );
}
function accountsDashboard() {
  const tools27 = isCloud ? `<article class="out-tools"><h2>Balance &amp; debt planning</h2><div class="budget-actions">${outlook.action("history","Account balance history")+outlook.action("debt","Compare debt payments")}</div></article>`:"";
  if (demo)
    return tools27+'<article><h2>Sample workspace</h2><button class="link" data-click="switchMode">Open my workspace to view private balances</button></article>';
  const items = bank?.items || [],
    accounts = allAccounts();
  const cards = accounts.filter((a) => a.type === "credit"),
    cash = accounts.filter((a) => a.type === "depository");
  const cardMode = cycleView && cards.length;
  if (!items.length)
    return tools27+`<article><h2>Bring your accounts together</h2><p>${esc(notice || "Connect a bank or card to view balances, pending activity and bills.")}</p><button class="primary" data-click="page:Connections">Open Connections</button></article>`;
  return `<div class="balance-overview"><div><span>${icon("credit-card")}Card outstanding${infoButton("outstanding", "Card outstanding")}</span><strong>${moneyLabel(sumBalance(cards, true))}</strong></div><div><span>${icon("landmark")}Bank balances${infoButton("balances", "Bank balances")}</span><strong>${moneyLabel(sumBalance(cash))}</strong></div></div>
 <small class="balance-note">Cached USD balances for reported accounts. A dash means unavailable. Balances are separate from monthly spending.</small>
 ${items.some((b) => b.history !== "HISTORICAL_UPDATE_COMPLETE" || b.error) ? `<div class="sync-warning">${items.some((b) => b.error && b.error !== "PRODUCT_NOT_READY") ? "Sync needs attention. Check Connections." : "History is not confirmed yet. FINMAP checks again while open."} Spending may be incomplete.</div>` : ""}
 ${tools27}${billsPanel()}
 <div class="period-switch"><button data-click="period:month" aria-pressed="${!cardMode}">Calendar month</button><button data-click="period:cycle" aria-pressed="${!!cardMode}" ${!cards.length ? "disabled" : ""}>Card billing cycle</button></div>
 ${!cardMode || cash.length ? `<div class="line month-change"><button data-click="shift:-1" aria-label="Previous month">${icon("chevron-left")}</button>${cardMode ? "Deposits · " : ""}${label(month)}<button data-click="shift:1" aria-label="Next month">${icon("chevron-right")}</button></div>` : ""}
 ${accounts.length ? `<div class="account-grid">${[...cards, ...cash].map(accountDetails).join("")}</div>` : "<article>Waiting for account details. Select Sync now to check Plaid.</article>"}
 <article class="sync-summary"><div class="line"><h2>Sync status</h2><button class="link" data-click="page:Connections">Connections</button></div>
 ${items
   .map(
     (
       b,
     ) => `<div class="sync-source"><strong>${esc(b.name)}</strong><span>${historyLabel(b)}</span><small>Last successful bank refresh · ${stamp(b.bankUpdated)}<br>FINMAP sync · ${stamp(b.synced ? new Date(b.synced * 1000).toISOString() : null)} · ${b.count} posted</small>
 ${b.error ? `<p>${esc(b.error)}</p>` : ""}${b.balanceError || b.statusError || b.billError || b.pendingIncomplete ? "<p>Some bank details could not be updated. Previously saved values may be stale.</p>" : ""}</div>`,
   )
   .join("")}
 <small role="status">${esc(notice)}</small><p>Sync now retrieves available Plaid data. Bank refresh refers to transactions. History complete means Plaid finished the requested import, which may cover only part of a statement.</p></article>`;
}
function editBill(ref) {
  const a = allAccounts().find((a) => a.ref === ref && a.type === "credit");
  if (!a || busy) return;
  const bill = billInfo(a);
  const date = (key, title, required) =>
    `<label>${title}<input type="date" name="${key}" value="${esc(bill[key] || "")}" ${required ? "required" : ""}></label>`;
  const amount = (key, title) =>
    `<label>${title}<input type="number" name="${key}" min="0" step=".01" inputmode="decimal" placeholder="Optional" value="${bill[key] == null ? "" : (bill[key] / 100).toFixed(2)}"></label>`;
  modal(
    "Card statement",
    `<p>${esc(a.label)} · Enter the dates and amounts from your issuer. This replaces the saved cycle for this card. Leave unknown fields blank.</p>
 <form id="bill-form">${date("start", "Cycle start", true)}${date("end", "Cycle end", true)}${date("due", "Payment due", false)}
 ${amount("statement", "Statement balance ($)")}${amount("minimum", "Minimum due ($)")}${amount("remaining", "Still to pay ($)")}
 <small>Enter zero in Still to pay after paying in full. Update this yourself when you pay. No payment will be made.</small>
 <span role="alert" id="bill-error"></span><div class="line">${a.manual ? '<button type="button" class="link" id="clear-bill">Clear entry</button>' : ""}<button class="primary" type="submit">Save statement</button></div></form>`,
  );
  const form = $("#bill-form");
  async function submit(clear) {
    if (busy) return;
    busy = true;
    const data = Object.fromEntries(new FormData(form));
    for (const key of ["statement", "minimum", "remaining"])
      data[key] = data[key] === "" ? null : Math.round(Number(data[key]) * 100);
    if (!data.due) data.due = null;
    try {
      bank = await api("bill", {
        id: a.bank.id,
        rev: a.bank.rev,
        ref,
        bill: clear ? null : data,
      });
      reconcile(bank.rows);
      if (form.isConnected) dialog.close();
      render();
    } catch (e) {
      form.querySelector("#bill-error").textContent = e.message;
    } finally {
      busy = false;
      if (!dialog.open) render();
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    submit(false);
  };
  if ($("#clear-bill")) $("#clear-bill").onclick = () => submit(true);
}
