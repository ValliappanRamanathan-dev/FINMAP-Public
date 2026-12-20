const $ = (s) => document.querySelector(s),
  dialog = $("dialog"),
  icon = (n) => `<i data-lucide="${n}"></i>`;
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const usd = (n, full = false) =>
  (n / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: full || n % 100 ? 2 : 0,
  });
const today = new Date(),
  now =
    today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0");
const isCloud = document.documentElement.hasAttribute("data-cloud");
if (!isCloud && !localStorage.finmap1 && localStorage.bloom1)
  localStorage.finmap1 = localStorage.bloom1;
let own = isCloud ? [] : JSON.parse(localStorage.finmap1 || "[]"),
  demo = !localStorage.finmap1,
  month =
    own
      .map((r) => r.date.slice(0, 7))
      .sort()
      .pop() || now,
  view = "Overview",
  filter = "",
  query = "";
const shift = (i, m = month) =>
  new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + i, 1))
    .toISOString()
    .slice(0, 7);
const label = (m, short = false) =>
  new Date(m + "-01T12:00").toLocaleString(
    "en-US",
    short ? { month: "short" } : { month: "long", year: "numeric" },
  );
const sample = Array.from({ length: 7 }, (_, j) =>
  [
    ["Northstar Payroll", 4250, "Income", 1],
    ["Oakwood Apartments", 1650, "Housing", 2],
    ["Whole Foods Market", 365, "Groceries", 4],
    ["Amazon", 246, "Shopping", 6],
    ["Metro Transit", 170, "Transport", 7],
    ["City Electric", 126, "Bills", 9],
    ["Sweetgreen", 128, "Dining", 10],
    ["Transfer to savings", 900, "Transfers", 11],
    ["Northstar Payroll", 4250, "Income", 15],
    ["Trader Joe’s", 214, "Groceries", 16],
    ["Target", 169, "Shopping", 18],
    ["Spotify", 12, "Subscriptions", 20],
    ["Uber", 32.8, "Transport", 21],
    ["Starbucks", 8.75, "Dining", 22],
    ["Whole Foods Market", 86.45, "Groceries", 23],
  ].map(([name, amount, cat, d], i) => ({
    name,
    cat,
    date: shift(-j, now) + "-" + String(d).padStart(2, "0"),
    account: i % 2 ? "Everyday Visa" : "Checking",
    cents: Math.round(
      amount *
        (cat === "Income" ? 100 : -100) *
        (cat === "Income"
          ? [1, 0.89, 0.96, 0.78, 0.91, 0.72, 0.84][j]
          : [1, 1.21, 0.84, 1.28, 0.93, 1.05, 0.8][j]),
    ),
  })),
).flat();
let testing = false,
  bankRows = [],
  sandboxRows = [];
const data = () =>
    testing ? sandboxRows : demo ? sample : own.concat(bankRows),
  at = (m) => data().filter((r) => r.date.startsWith(m));
const pages = {
  Overview: "layout-dashboard",
  Transactions: "arrow-left-right",
  Bills: "receipt-text",
  Transfers: "repeat-2",
  Statements: "files",
  Connections: "landmark",
};
function go(v, f = "") {
  window.scrollTo(0, 0);
  view = v;
  filter = f;
  query = "";
  render();
}
function switchMode() {
  sessionStorage.sampleChoice = "yes";
  demo = testing ? false : !demo;
  testing = false;
  month = demo
    ? now
    : data()
        .map((r) => r.date.slice(0, 7))
        .sort()
        .pop() || now;
  go("Overview");
}
const mobileNames = { Overview: "Home", Transactions: "Activity", Bills: "Bills", Transfers: "Moves", Statements: "Files", Connections: "Connections" };
function render() {
  $("nav").innerHTML = Object.entries(pages)
    .map(
      ([v, i]) =>
        `<button class="${v === view ? "active" : ""}" data-click="page:${v}">${icon(i)}<span class="wide">${v}</span><span class="narrow">${mobileNames[v]}</span></button>`,
    )
    .join("");
  $("#mode").innerHTML =
    icon(demo ? "sparkles" : "shield-check") +
    (testing
      ? "Plaid Sandbox"
      : demo
        ? "Sample data"
        : isCloud
          ? "Private ledger"
          : "Local workspace");
  $("#switch").textContent =
    testing || demo ? "Open my workspace →" : "View sample data";
  $("header").innerHTML =
    `<h1>${view}</h1><div class="picker"><button aria-label="Previous month" data-click="shift:-1">${icon("chevron-left")}</button><label>${label(month)}<input type="month" value="${month}" data-change="month"></label><button aria-label="Next month" data-click="shift:1">${icon("chevron-right")}</button></div><button class="primary" data-click="upload">${icon("upload")}Upload statements</button>`;
  const rows = at(month),
    t = totals(rows);
  $("#content").innerHTML =
    view === "Connections"
      ? connections()
      : view === "Overview"
        ? (!demo && !testing && !data().length
            ? `<article class="welcome"><h2>Start your ledger</h2><p>Connect a bank, upload statements or add transactions by hand.</p>${isCloud ? `<button class="primary" data-click="page:Connections">${icon("landmark")} Bank connections</button>` : ""}<div class="line"><button class="link" data-click="edit:-1">${icon("plus")} Add transaction</button><button class="link" data-click="switchMode">Explore sample data</button></div></article>`
            : "") +
          cards(t) +
          `<div class="charts">${flow()}${breakdown(rows)}</div><article><div class="line"><h2>Recent transactions</h2><button class="link" data-click="page:Transactions">View all ${icon("arrow-up-right")}</button></div>${table(rows, 5)}</article>`
        : view === "Statements"
          ? statements()
          : transactions(rows);
  lucide.createIcons();
}
function cards(t) {
  return (
    '<div class="cards">' +
    ["Income", "Expenses", "Savings"]
      .map((k, i) => {
        const key = k.toLowerCase(),
          n = t[key],
          prev = totals(at(shift(-1)))[key];
        const vals = Array.from(
          { length: 7 },
          (_, j) => totals(at(shift(j - 6)))[key],
        );
        const min = Math.min(...vals),
          range = Math.max(...vals) - min || 1;
        const path = vals
          .map((v, j) => {
            const x = j * 20,
              y = 44 - (36 * (v - min)) / range;
            return j ? ` S${x - 9} ${y} ${x} ${y}` : `M0 ${y}`;
          })
          .join("");
        return `<article><div class="metric"><b>${icon(["arrow-down-left", "arrow-up-right", "piggy-bank"][i])}</b>${k}</div><strong>${usd(n, true)}</strong><small>${prev ? `<em>${n >= prev ? "↑" : "↓"} ${Math.abs(((n - prev) / prev) * 100).toFixed(1)}%</em> vs last month` : "No prior comparison"}</small><svg class="spark" viewBox="0 0 120 56"><defs><linearGradient id="g${i}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path d="${path} L120 56H0Z" fill="url(#g${i})"/><path d="${path}" stroke="currentColor" stroke-width="3" fill="none"/></svg></article>`;
      })
      .join("") +
    "</div>"
  );
}
const dot = (c) => `<span class="dot" style="background:${c}"></span>`;
function flow() {
  const series = Array.from({ length: 6 }, (_, i) => {
    const m = shift(i - 5);
    return { m, ...totals(at(m)) };
  });
  const max =
    Math.ceil(
      Math.max(1, ...series.flatMap((r) => [r.income, Math.abs(r.expenses)])) /
        40000,
    ) * 40000;
  return `<article><div class="line"><h2>Cash flow</h2><small>Last 6 months</small></div><div class="keys">${dot("#7954ed")}Income ${dot("#ff936f")}Expenses</div><div class="plot">${[4, 3, 2, 1, 0].map((i) => `<div class="tick" style="bottom:${i * 25}%"><small>${usd((max * i) / 4)}</small></div>`).join("")}${series.map((r) => `<button data-click="month:${r.m}" title="${label(r.m)} • Income ${usd(r.income)} • Expenses ${usd(r.expenses)}">${["income", "expenses"].map((k) => `<span style="height:${(Math.max(0, r[k]) / max) * 100}%"></span>`).join("")}<small>${label(r.m, true)}</small></button>`).join("")}</div></article>`;
}
function breakdown(rows) {
  let list = Object.keys(categories)
    .slice(2)
    .map((k) => [k, totals(rows.filter((r) => r.cat === k)).expenses])
    .filter((r) => r[1] > 0)
    .sort((a, b) => b[1] - a[1]);
  const sum = list.reduce((a, r) => a + r[1], 0);
  let start = 0;
  const stops = list.map(([k, n]) => {
    const end = start + (n / sum) * 360,
      s =
        categories[k][2] +
        " " +
        start +
        "deg " +
        Math.max(start, end - 1.6) +
        "deg,white 0 " +
        end +
        "deg";
    start = end;
    return s;
  });
  return `<article><h2>Spending by category</h2><div class="break"><div class="ring" style="background:conic-gradient(${stops.join(",") || "#eee,#eee"})"><div><small>Spending</small><h2>${usd(sum)}</h2></div></div><div class="legend">${list.map(([k, n]) => `<button data-click="category:${esc(k)}">${dot(categories[k][2])}${k}<b>${usd(n)}</b></button>`).join("") || "No spending yet"}</div></div></article>`;
}
function table(rows, limit) {
  return (
    [...rows]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, limit)
      .map((r) => {
        const [_, ic, c] = categories[r.cat];
        return `<button class="row" data-click="edit:${data().indexOf(r)}"><b style="background:${c}22;color:${c}">${icon(ic)}</b><span>${esc(r.name)}</span><small>${new Date(r.date + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}</small><small>${dot(c)}${r.cat}</small><small>${esc(r.account)}</small><b style="color:${r.cents > 0 ? "#078565" : "inherit"}">${r.cents > 0 ? "+" : ""}${usd(r.cents, true)}</b></button>`;
      })
      .join("") ||
    "<p>No transactions here yet. Upload a statement or select another month.</p>"
  );
}
function options(cat) {
  return Object.keys(categories)
    .map((c) => `<option ${c === cat ? "selected" : ""}>${c}</option>`)
    .join("");
}
function selected(rows) {
  return rows.filter(
    (r) =>
      (view === "Bills"
        ? ["Housing", "Bills", "Subscriptions"].includes(r.cat)
        : view === "Transfers"
          ? r.cat === "Transfers"
          : !filter || filter === r.cat) &&
      [r.name, r.account].join(" ").toLowerCase().includes(query.toLowerCase()),
  );
}
function transactions(rows) {
  return `<article><div class="line"><input aria-label="Search transactions" placeholder="Search name or account" value="${esc(query)}" data-input="search">${view === "Transactions" ? `<select data-change="filter"><option value="">All categories</option>${options(filter)}</select>` : view === "Bills" ? "Housing, utilities & subscriptions" : "Excluded from cash flow"}<button class="link" data-click="edit:-1">+ Add transaction</button></div><div id="list">${listing(rows)}</div></article>`;
}
function listing(rows) {
  const items = selected(rows);
  return (
    `<p>${items.length} transactions · Net ${usd(
      items.reduce((a, r) => a + r.cents, 0),
      true,
    )}</p>` + table(items)
  );
}
function refreshList() {
  $("#list").innerHTML = listing(at(month));
  lucide.createIcons();
}
function updateSource() {
  if (!isCloud) return "";
  const release = esc(document.documentElement.dataset.release);
  return `<h2>Software updates</h2><p id="update-source">Installed on your Cloudflare site · v${release}</p>
  <p id="release-note" role="status">${esc(window.finmapCloud.notice || "Only you can install an update. Check GitHub for release information.")}</p>
  <button class="link" data-click="checkRelease">Check for updates</button>
  <label><input style="width:auto" type="checkbox" ${window.finmapCloud.auto ? "checked" : ""} data-change="auto"> Check daily on this device when I open FINMAP</label>
  <p><a rel="noopener noreferrer" target="_blank" href="https://github.com/ValliappanRamanathan-dev/FINMAP-Public/releases/latest">Review release on GitHub</a> · Install with FINMAP Setup on Mac or Windows.</p>`;
}
function statements() {
  const accounts = [...new Set(at(month).map((r) => r.account))];
  return `<article><h2>Monthly activity</h2><p>Totals include manual entries. Original files stay on your device.</p>${
    accounts
      .map((a) => {
        const rows = at(month).filter((r) => r.account === a);
        return `<div class="line source"><b>${esc(a)}</b><small>${rows.length} transactions</small><b>${usd(rows.reduce((n, r) => n + r.cents, 0))}</b></div>`;
      })
      .join("") || "No statements yet."
  }</article><article><h2>${isCloud ? "Cloud storage" : "Local storage"}</h2><p>${isCloud ? "Saved entries sync to your private ledger. Your original statements stay on this device. Protect your exported CSV, which contains unencrypted data." : "Manual entries and imports live in this browser profile. Clearing site data removes them. Synced transactions also live on this Mac. Save a copy before switching devices."}</p><button class="primary" data-click="download">Export all transactions</button>${updateSource()}</article>`;
}
function download() {
  const sheetText = value => /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'"+value : value;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        Papa.unparse(
          data().map((r) => ({
            Date: r.date,
            Description: sheetText(r.name),
            Amount: (r.cents / 100).toFixed(2),
            Category: r.cat,
            Account: sheetText(r.account),
          })),
        ),
      ],
      { type: "text/csv" },
    ),
  );
  a.download = demo
    ? "FINMAP-Sample.csv"
    : testing
      ? "FINMAP-Sandbox.csv"
      : "FINMAP.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
let pending = [],
  editing;
function modal(title, body) {
  dialog.innerHTML =
    `<div class="line"><h2>${title}</h2><button aria-label="Close" data-click="close">${icon("x")}</button></div>` +
    body;
  lucide.createIcons();
  dialog.showModal();
}
function upload() {
  if (testing)
    return alert(
      "Switch to your personal workspace before importing real statements.",
    );
  modal(
    "Upload statements",
    `<p>Choose multiple bank and card statements for ${label(month)}. Dates without a year use this period. Files are processed in your browser.</p><label class="drop">${icon("file-up")}Choose or drop files here<small>CSV or text-based PDF · USD · US dates</small><input type="file" multiple accept=".csv,.pdf" data-change="files"></label><p id="status">CSV needs date, description and amount or debit/credit columns. Scans and locked PDFs require a CSV export.</p>`,
  );
}
async function readFiles(files) {
  if (!files.length) return;
  $(".drop input").disabled = true;
  const batch = [];
  const status = $("#status");
  status.textContent = "Reading files…";

  let messages = [];
  for (const file of files) {
    try {
      const isPdf = /\.pdf$/i.test(file.name);
      const { rows, missed, issues } = isPdf
        ? await pdfRows(file, month)
        : csvRows(await file.text(), month);
      const account =
        file.name
          .replace(/\.\w+$/, "")
          .replace(/\d{4}[-_]\d{2}/g, "")
          .trim() || "Account";
      messages.push(
        esc(file.name) +
          ": " +
          rows.length +
          " found, " +
          missed +
          " skipped." +
          (issues ? " CSV formatting issues detected." : "") +
          (isPdf
            ? " Check PDF dates, amounts and signs against the original."
            : ""),
      );
      batch.push(
        ...rows.map((r) => ({
          ...r,
          account: r.account || account,
          cat: r.cat || classify(r.name, r.cents),
        })),
      );
    } catch (e) {
      messages.push(esc(file.name) + ": " + esc(e.message));
    }
  }

  if (!status.isConnected || !dialog.open) return;
  $(".drop input").disabled = false;
  pending = batch;
  editing = null;
  if (!pending.length) {
    $(".drop input").value = "";
    status.innerHTML =
      messages.join("<br>") + "<br>No readable transactions. Try a CSV export.";
    return;
  }
  review(messages.join("<br>"));
}
function edit(i) {
  if (i >= 0 && data()[i].pid) return bankEdit(data()[i]);
  if (testing)
    return alert("Switch to your personal workspace to add transactions.");
  editing = i;
  pending = [
    i < 0
      ? {
          date: month + "-01",
          name: "",
          account: "Checking",
          cents: 0,
          cat:
            filter ||
            (view === "Bills"
              ? "Bills"
              : view === "Transfers"
                ? "Transfers"
                : "Other"),
        }
      : { ...data()[i] },
  ];
  review(demo ? "Changes here affect sample data only." : "");
}
function review(message) {
  const importing = editing === null;
  modal(
    importing
      ? "Review statements"
      : editing < 0
        ? "Add transaction"
        : "Edit transaction",
    `<p>${message}</p><p>Use negative amounts for purchases and positive amounts for deposits. Mark card payments and internal moves as Transfers on both accounts. ${importing ? "Possible duplicates start unchecked. Imports always go to your personal workspace." : ""}</p>
 <form id="review"><div class="scroll">${[
   ...new Set(pending.map((r) => r.account)),
 ]
   .map(
     (account, j) =>
       `<div class="group">Account <input required value="${esc(account)}" data-change="account:${j}">${importing ? `<button type="button" data-click="flip:${j}">Reverse signs</button>` : ""}</div><div class="fields labels"><span></span><span>Date</span><span>Description</span><span>Amount ($)</span><span>Category</span></div>` +
       pending
         .map((r, i) => {
           if (r.account !== account) return "";
           r.group = j;
           return `<div class="fields" id="r${i}"><input type="checkbox" aria-label="Include" checked ${importing ? "" : "disabled"} data-change="summary"><input aria-label="Transaction date" type="date" required value="${r.date}" data-change="date:${i}"><input aria-label="Description" required value="${esc(r.name)}" data-change="name:${i}"><input aria-label="Amount in dollars" type="number" step=".01" required value="${r.cents / 100}" data-change="cents:${i}"><select aria-label="Category" data-change="cat:${i}">${options(r.cat)}</select></div>`;
         })
         .join(""),
   )
   .join(
     "",
   )}</div><div class="line actions"><small id="summary"></small>${editing !== null && editing >= 0 ? '<button type="button" data-click="removeRow">Delete</button>' : ""}<button class="primary" id="save">${importing ? "Import selected" : "Save"}</button></div></form>`,
  );
  $("#review").onsubmit = (e) => {
    e.preventDefault();
    const add = included().map(({ group, ...r }) => r);
    if (add.some((r) => !r.name || !r.cents || !r.account))
      return alert("Enter a name, account and nonzero amount.");
    const next = importing ? [...own, ...add] : [...(demo ? sample : own)];
    if (!importing) next.splice(editing < 0 ? next.length : editing, 1, ...add);
    save(
      next,
      importing,
      add
        .map((r) => r.date.slice(0, 7))
        .sort()
        .pop(),
    );
  };
  duplicates();
}
function included() {
  return pending.filter((r, i) => $("#r" + i + " input").checked);
}
function summary() {
  const items = included(),
    t = totals(items);
  $("#summary").textContent =
    items.length +
    " selected · Income " +
    usd(t.income) +
    " · Expenses " +
    usd(t.expenses);
  $("#save").disabled = !items.length;
}
function duplicates() {
  if (editing === null) {
    const key = (r) =>
      JSON.stringify([
        r.account.toLowerCase(),
        r.date,
        r.name.toLowerCase(),
        r.cents,
      ]);
    const seen = new Set(own.concat(bankRows).map(key));
    pending.forEach((r, i) => {
      const row = $("#r" + i),
        duplicate = seen.has(key(r));
      row.classList.toggle("duplicate", duplicate);
      row.title = duplicate ? "Possible duplicate" : "";
      if (
        row.dataset.key !== key(r) ||
        row.dataset.duplicate !== String(duplicate)
      )
        row.firstChild.checked = !duplicate;
      row.dataset.key = key(r);
      row.dataset.duplicate = String(duplicate);
      seen.add(key(r));
    });
  }
  summary();
}
function flip(j) {
  pending.forEach((r, i) => {
    if (r.group === j) {
      r.cents *= -1;
      r.cat = classify(r.name, r.cents);
      $("#r" + i + " input[type=number]").value = r.cents / 100;
      $("#r" + i + " select").value = r.cat;
    }
  });
  duplicates();
}
function removeRow() {
  if (confirm("Delete this transaction?")) {
    const next = [...(demo ? sample : own)];
    next.splice(editing, 1);
    save(next, false, month);
  }
}
async function save(next, importing, m) {
  if (demo && !importing) sample.splice(0, sample.length, ...next);
  else {
    try {
      if (isCloud) await finmapCloud.save(next);
      else localStorage.finmap1 = JSON.stringify(next);
    } catch (error) {
      if (isCloud) return alert(error.message);
      return alert("Browser storage unavailable or full. Nothing saved.");
    }
    own = next;
    if (bank?.env === "production" && bank.rows) reconcile(bank.rows);
    demo = false;
  }
  month = m;
  dialog.close();
  go(importing ? "Overview" : view);
}

// Data attributes are inert. Only these explicit UI actions can run.
if (typeof document !== "undefined") {
  document.addEventListener("click", event => {
    const button = event.target.closest("button[data-click]");
    if (!button || button.disabled) return;
    const [action, value, id] = button.dataset.click.split(":");
    switch(action) {
      case "page": if(Object.hasOwn(pages,value)) go(value); break;
      case "category": go("Transactions",value); break;
      case "shift": month=shift(Number(value)); render(); break;
      case "month": if(/^\d{4}-\d{2}$/.test(value)){month=value; render();} break;
      case "edit": edit(Number(value)); break;
      case "flip": flip(Number(value)); break;
      case "switchMode": switchMode(); break;
      case "upload": upload(); break;
      case "download": download(); break;
      case "removeRow": removeRow(); break;
      case "close": dialog.close(); break;
      case "lock": window.finmapCloud.lock(); break;
      case "checkRelease": window.finmapCloud.checkRelease(); break;
      case "showBankLedger": showBankLedger(); break;
      case "confirmLink": dialog.close(); bankAction("start",null,false,true); break;
      case "bank": if(["status","start","sync","finish","remove","cancel-link","fixture"].includes(value)) bankAction(value,id); break;
    }
  });
  document.addEventListener("input",({target})=>{
    if(target.dataset.input==="search"){query=target.value;refreshList();}
  });
  document.addEventListener("change",({target})=>{
    if(!target.dataset.change)return;
    const [action,index]=target.dataset.change.split(":");
    const value=target.value;
    switch(action){
      case "month": if(value){month=value;render();} break;
      case "filter": filter=value;refreshList();break;
      case "auto": window.finmapCloud.auto=target.checked;break;
      case "files": readFiles(target.files);break;
      case "account": pending.forEach(r=>{if(r.group===Number(index))r.account=value.trim()});duplicates();break;
      case "summary": summary();break;
      case "date": pending[index].date=value;duplicates();break;
      case "name": pending[index].name=value.trim();duplicates();break;
      case "cents": pending[index].cents=Math.round(value*100);duplicates();break;
      case "cat": pending[index].cat=value;summary();break;
    }
  });
}
