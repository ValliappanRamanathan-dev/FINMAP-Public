// Amounts are signed integer cents. New settings use a separate encrypted record.
const spendingTools = (() => {
  const empty = () => ({ budgets: [], checks: [] });
  let personal = empty(),
    example = empty(),
    revision = 0,
    available = false,
    saving = false;
  let trendCategory = "Dining",
    trendLength = 6;
  const preview = () => demo || testing;
  const book = () => (preview() ? example : personal);
  const today = () => insights.localDay();
  const monthEnd = (m) =>
    new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
  const spendCats = () =>
    Object.keys(categories).filter(
      (c) => !["Income", "Transfers"].includes(categoryType(c)),
    );
  const posted = (r) => !r.pending && Number.isSafeInteger(r.cents);
  const total = (rows, fn) => rows.reduce((n, r) => n + fn(r), 0);
  const field = (name, markup) => `<label>${esc(name)}${markup}</label>`;
  const options = (values, selected) =>
    values
      .map(
        (v) =>
          `<option ${v === selected ? "selected" : ""} value="${esc(v)}">${esc(v)}</option>`,
      )
      .join("");
  const cashInput = (name, value = "", min = "") =>
    `<input type="number" step=".01" inputmode="decimal" name="${name}" value="${value}" ${min !== "" ? 'min="' + min + '"' : ""} max="1000000000" required>`;
  const cents = (input) => Math.round(input.valueAsNumber * 100);
  const action = (key, title, value = "") =>
    `<button type="button" class="link" data-spend="${key}" data-value="${esc(value)}">${title}</button>`;
  async function load() {
    try {
      const r = await api("spending-settings");
      if (!Array.isArray(r.value?.budgets) || !Array.isArray(r.value?.checks))
        throw Error("Settings unavailable");
      personal = r.value;
      revision = r.rev;
      available = true;
    } catch {
      available = false;
    }
  }
  async function save(next) {
    if (saving) return;
    saving = true;
    try {
      if (preview()) example = next;
      else {
        if (!available) throw Error("Reopen FINMAP to load your settings.");
        const r = await api("save-spending-settings", {
          ...next,
          rev: revision,
        });
        revision = r.rev;
        personal = next;
      }
      dialog.close();
      render();
    } catch (e) {
      alert(e.message);
    } finally {
      saving = false;
    }
  }
  function pace(rows, category, limit, date) {
    const m = date.slice(0, 7),
      day = Number(date.slice(-2)),
      days = monthEnd(m);
    const first = 1 + 7 * Math.floor((day - 1) / 7),
      last = Math.min(first + 6, days);
    const current = rows.filter(
      (r) =>
        posted(r) &&
        r.cat === category &&
        r.date.startsWith(m) &&
        r.date <= date,
    );
    const spent = -total(current, (r) => r.cents);
    const week = -total(
      current.filter((r) => +r.date.slice(-2) >= first),
      (r) => r.cents,
    );
    const target = Math.max(
      0,
      Math.round(
        ((limit - spent + week) * (last - first + 1)) / (days - first + 1),
      ),
    );
    return {
      first,
      last,
      spent,
      week,
      target,
      left: limit - spent,
      weeklyLeft: target - week,
    };
  }
  function status(p) {
    if (p.left < 0) return "Over monthly budget";
    if (p.left === 0) return "Monthly budget reached";
    if (p.weeklyLeft < 0) return "Over weekly target";
    if (p.week > 0 && p.weeklyLeft === 0) return "Weekly target reached";
    if (p.week > 0 && p.week >= 0.8 * p.target) return "Near weekly target";
    return "";
  }
  function homeAlert() {
    if (!available && !preview()) return "";
    const warnings = book()
      .budgets.map((b) => ({
        b,
        p: pace(data(), b.category, b.limit, today()),
      }))
      .filter((x) => status(x.p));
    if (!warnings.length) return "";
    const { b, p } = warnings[0];
    return `<button class="account-link budget-alert" data-spend="budgets">${icon("bell")} ${esc(b.category)} · ${status(p)}<span>${warnings.length > 1 ? warnings.length + " alerts" : "View budget"} ${icon("chevron-right")}</span></button>`;
  }
  function budgets() {
    const date = today(),
      m = date.slice(0, 7);
    const header = `<article class="budget-intro"><small>${label(m)}</small><h2>Weekly budgets</h2><p>Set a monthly amount. Each week starts with a share of what remains, weighted by the days left in the month.</p><div class="budget-actions">${outlook.action("scenario", "Recurring what if")}${action("limit", icon("plus") + " Set category budget")}${action("whatif", "What if I spend this?")}</div></article>`;
    if (!preview() && !available)
      return "<article>Budget settings are unavailable. Reopen FINMAP to retry.</article>";
    return (
      header +
      book()
        .budgets.map(({ category, limit }) => {
          const p = pace(data(), category, limit, date),
            warning = status(p);
          return `<article class="budget-card"><div class="line"><h2>${esc(category)}</h2>${action("limit", "Edit", category)}</div>
      <small>${label(m, true)} ${p.first}–${p.last} · weekly target ${usd(p.target, true)}</small>
      <h3>${usd(Math.abs(p.weeklyLeft), true)} ${p.weeklyLeft < 0 ? "over this week" : "left this week"}</h3>
      <progress max="${Math.max(1, p.target)}" value="${Math.max(0, p.week)}" aria-label="Weekly target used"></progress>
      ${warning ? `<p class="budget-alert" role="status">${icon("bell")} ${warning}</p>` : ""}
      ${["week", "month"]
        .map((part) => {
          const included = data().filter(
            (r) =>
              posted(r) &&
              r.cat === category &&
              r.date.startsWith(m) &&
              r.date <= date &&
              (part === "month" || +r.date.slice(-2) >= p.first),
          );
          return `<div class="calc-row"><span>Spent this ${part}</span>${outlook.drill(category, included, usd(part === "week" ? p.week : p.spent, true), part === "week" ? m + " · days " + p.first + "–" + p.last : label(m))}</div>`;
        })
        .join(
          "",
        )}<small>Monthly budget ${usd(limit, true)}</small>${calcRow(p.left < 0 ? "Over monthly budget" : "Left this month", Math.abs(p.left))}
      ${action("whatif", "Preview a purchase", category)}</article>`;
        })
        .join("") +
      `<small>Weeks start on days 1, 8, 15, 22 and 29. In-app alerts appear at 80% of the weekly target and when a limit is reached or exceeded. Posted refunds reduce spending.</small>`
    );
  }
  function editLimit(category) {
    const existing = book().budgets.find((b) => b.category === category);
    const cats = existing ? [category] : spendCats();
    modal(
      existing ? "Edit monthly budget" : "Set category budget",
      `<form class="spend-form">
      ${field("Category", `<select name="category">${options(cats, category || "Dining")}</select>`)}
      ${field("Monthly budget ($)", cashInput("amount", existing ? existing.limit / 100 : "", "0.01"))}
      <p>This target repeats each month until you change it. Editing updates this month’s pace.</p>
      <button class="primary">Save budget</button>${existing ? action("delete", "Remove this budget", category) : ""}</form>`,
    );
    dialog.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target.elements,
        cat = f.category.value;
      save({
        ...book(),
        budgets: [
          ...book().budgets.filter((b) => b.category !== cat),
          { category: cat, limit: cents(f.amount) },
        ],
      });
    };
  }
  function whatIf(category) {
    const date = today(),
      base = insights.forecast(30);
    modal(
      "What if I spend this?",
      `<form class="spend-form">${field("Category", `<select name="category">${options(spendCats(), category || "Dining")}</select>`)}
      ${field("Purchase today ($)", cashInput("amount", "", "0.01"))}
      ${field("Pay with", '<select name="method"><option value="cash">Checking or cash</option><option value="card">Credit card</option></select>')}
      <label hidden id="repay-label">Expected card payment date (optional)<input name="repay" type="date" min="${date}"></label>
      <small>Preview an additional purchase. Only posted transactions count toward your budget.</small><output aria-live="polite"></output></form>`,
    );
    const form = dialog.querySelector("form"),
      f = form.elements,
      out = form.querySelector("output");
    function update() {
      const card = f.method.value === "card";
      dialog.querySelector("#repay-label").hidden = !card;
      const n = cents(f.amount);
      if (
        !f.amount.checkValidity() ||
        !Number.isSafeInteger(n) ||
        (card && !f.repay.checkValidity())
      ) {
        out.innerHTML = "";
        return;
      }
      const budget = book().budgets.find(
        (b) => b.category === f.category.value,
      );
      let lines =
        "<p>Set a category budget to see weekly and monthly impact.</p>";
      if (budget) {
        const p = pace(data(), budget.category, budget.limit, date);
        lines =
          calcRow("Weekly budget after purchase", p.weeklyLeft - n) +
          calcRow("Monthly budget after purchase", p.left - n);
      }
      if (base && base.safe !== null) {
        const debitDate = card ? f.repay.value : date;
        const lowest = Math.min(
          ...base.days.map(
            (d) => d.running - (debitDate && d.date >= debitDate ? n : 0),
          ),
        );
        lines +=
          calcRow(
            "Safe to spend after purchase",
            Math.max(0, base.safe - n),
            "30-day plan · before " + usd(Math.max(0, base.safe), true),
          ) + calcRow("Lowest projected closing cash", lowest);
        if (base.safe < n) lines += calcRow("Below plan target", n - base.safe);
      } else
        lines +=
          "<p>Open Cash plan to supply starting cash for the 30-day forecast.</p>";
      if (card)
        lines +=
          "<p>The purchase reduces safe to spend today. Projected cash changes on the payment date you enter.</p>";
      out.innerHTML = lines;
    }
    form.oninput = update;
    form.onsubmit = (e) => e.preventDefault();
  }

  function series(rows, category, endMonth, asOf, length) {
    const cutoff = endMonth === asOf.slice(0, 7) ? +asOf.slice(-2) : 31;
    const months = Array.from({ length }, (_, i) => ({
      month: shift(i - length + 1, endMonth),
      count: 0,
      gross: 0,
      credits: 0,
      observed: false,
    }));
    const byMonth = new Map(months.map((p) => [p.month, p]));
    for (const r of rows) {
      const p = byMonth.get(r.date.slice(0, 7));
      if (!p || !posted(r) || r.date > asOf || +r.date.slice(-2) > cutoff)
        continue;
      p.observed = true;
      if (!isSpendingCategory(r.cat) || (category !== "" && r.cat !== category))
        continue;
      if (r.cents < 0) {
        p.gross -= r.cents;
        p.count++;
      } else p.credits += r.cents;
    }
    return months;
  }
  function isSpendingCategory(c) {
    return !["Transfers", "Income"].includes(categoryType(c));
  }
  function trends() {
    const cats = spendCats();
    if (trendCategory && !cats.includes(trendCategory)) trendCategory = "";
    const date = today(),
      periods = series(data(), trendCategory, month, date, trendLength);
    const net = (p) => p.gross - p.credits;
    const current = periods.at(-1),
      prior = periods.at(-2);
    const peak = Math.max(1, ...periods.map((p) => Math.abs(net(p))));
    const comparable = current.observed && prior.observed;
    const avg = (p) =>
      p.count ? usd(Math.round(p.gross / p.count), true) : "—";
    const difference = net(current) - net(prior);
    const direction =
      difference === 0
        ? "unchanged from"
        : usd(Math.abs(difference), true) +
          (difference > 0 ? " higher than" : " lower than");
    const driver = comparable
      ? `<p>Net spending is ${direction} ${label(prior.month, true)}. Purchases went from ${prior.count} to ${current.count}, and the average purchase went from ${avg(prior)} to ${avg(current)}.</p>`
      : "<p>A month-to-month comparison needs ledger activity in both months.</p>";
    return `<article><h2>Spending trends</h2><div class="trend-controls">${field("Category", `<select data-trend="category"><option value="">All spending</option>${options(cats, trendCategory)}</select>`)}
      ${field("History", `<select data-trend="length">${[3, 6, 12].map((n) => `<option value="${n}" ${n === trendLength ? "selected" : ""}>${n} months</option>`)}</select>`)}</div>
      ${outlook.spendChart(data(), trendCategory, month >= date.slice(0, 7) ? date : month + "-" + monthEnd(month))}
      <h2>Compare months</h2><small>${month === date.slice(0, 7) ? "Each month through day " + Number(date.slice(-2)) : "Calendar months"} · posted activity</small>${driver}
      ${periods
        .map(
          (p) => `<div class="trend-row"><b>${label(p.month)}</b><span>${
            p.observed
              ? outlook.drill(
                  trendCategory || "Monthly spending",
                  data().filter(
                    (r) =>
                      posted(r) &&
                      r.date.startsWith(p.month) &&
                      r.date <= date &&
                      (!trendCategory || r.cat === trendCategory) &&
                      (month !== date.slice(0, 7) ||
                        +r.date.slice(-2) <= +date.slice(-2)),
                  ),
                  usd(net(p), true),
                  label(p.month),
                )
              : "No ledger activity"
          }</span>
      ${p.observed ? `<progress max="${peak}" value="${Math.abs(net(p))}" aria-label="Magnitude of monthly net spending"></progress><small>${p.count} purchases · ${avg(p)} average · ${usd(p.credits, true)} in credits</small>` : ""}</div>`,
        )
        .join("")}
      <p>Totals reflect the accounts and dates in your ledger. A partial import can understate spending. Transfers and card payments classified as transfers are excluded.</p></article>`;
  }
  function checkTotals(rows, start, end, opening) {
    const activity = rows
      .filter((r) => posted(r) && r.date >= start && r.date <= end)
      .sort((a, b) => a.date.localeCompare(b.date));
    let charges = 0,
      payments = 0,
      credits = 0;
    for (const r of activity) {
      if (
        cardPayment({ ...r, card: true }) &&
        !/revers|return(?:ed)? payment/i.test(
          r.name + " " + (r.description || ""),
        )
      )
        payments += Math.abs(r.cents);
      else if (r.cents < 0) charges -= r.cents;
      else credits += r.cents;
    }
    return {
      activity,
      charges,
      payments,
      credits,
      closing: opening + charges - payments - credits,
    };
  }
  function sources() {
    const imported = preview() ? data().filter((r) => !r.ref) : own;
    const linked = preview()
      ? []
      : allAccounts().filter((a) => a.type === "credit");
    return [
      ...linked.map((a) => ({
        key: "bank/" + a.ref,
        name: a.label + " · bank",
        bill: billInfo(a),
        rows: (bank.rows || []).filter((r) => r.ref === a.ref),
      })),
      ...[...new Set(imported.map((r) => r.account))].map((name) => ({
        key: "import/" + name,
        name: name + " · ledger",
        rows: imported.filter((r) => r.account === name),
      })),
    ];
  }
  function statement(ref = "") {
    const choices = sources(),
      initial = choices.find((s) => s.key === "bank/" + ref) || choices[0];
    if (!initial)
      return modal(
        "Check card statement",
        "<p>Connect a credit card or import its transactions in Files first.</p>",
      );
    modal(
      "Check card statement",
      `<form class="spend-form">
      ${field("Card activity source", `<select name="source">${choices.map((s) => `<option value="${esc(s.key)}" ${s === initial ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>`)}
      <small>Select the bank feed or the imported credit card ledger for this cycle.</small>
      <label>Saved checks<select name="saved"></select></label>
      <div class="trend-controls">${field("Cycle start", '<input type="date" name="start" required>')}${field("Cycle end", '<input type="date" name="end" required>')}</div>
      ${field("Opening statement balance ($)", cashInput("opening"))}${field("Closing statement balance ($)", cashInput("closing"))}
      <button class="primary">Check statement</button><output aria-live="polite"></output></form>`,
    );
    const form = dialog.querySelector("form"),
      f = form.elements,
      out = form.querySelector("output");
    const source = () => choices.find((s) => s.key === f.source.value);
    function fill(record) {
      const bill = source().bill || {},
        start = bill.start || month + "-01",
        end = bill.end || month + "-" + monthEnd(month);
      f.start.value = record?.start || start;
      f.end.value = record?.end || end;
      f.opening.value = record ? record.opening / 100 : "";
      f.closing.value = record
        ? record.closing / 100
        : bill.statement != null
          ? bill.statement / 100
          : "";
      out.innerHTML = "";
    }
    function selectSource() {
      const checks = book()
        .checks.filter((c) => c.source === f.source.value)
        .sort((a, b) => b.end.localeCompare(a.end));
      f.saved.innerHTML =
        '<option value="">New check</option>' +
        options(
          checks.map((c) => c.end),
          "",
        );
      fill();
    }
    f.source.onchange = selectSource;
    f.saved.onchange = () =>
      fill(
        book().checks.find(
          (c) => c.source === f.source.value && c.end === f.saved.value,
        ),
      );
    form.oninput = () => {
      out.innerHTML = "";
      f.end.setCustomValidity("");
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (f.end.value < f.start.value) {
        f.end.setCustomValidity("Choose an end date on or after the start.");
        f.end.reportValidity();
        return;
      }
      const record = {
        source: f.source.value,
        start: f.start.value,
        end: f.end.value,
        opening: cents(f.opening),
        closing: cents(f.closing),
      };
      const result = checkTotals(
          source().rows,
          record.start,
          record.end,
          record.opening,
        ),
        gap = record.closing - result.closing;
      out.innerHTML =
        calcRow("Opening balance", record.opening) +
        calcRow("Charges, fees and interest", result.charges) +
        calcRow("Card payments", -result.payments) +
        calcRow("Refunds and other credits", -result.credits) +
        calcRow("Calculated closing balance", result.closing) +
        calcRow("Statement closing balance", record.closing) +
        calcRow(
          gap === 0 ? "Balances match" : "Difference to review",
          gap,
          "Statement less calculated",
          true,
        ) +
        `<small>${result.activity.length} posted entries. Verify cycle dates, missing charges and payment descriptions against the issuer.</small><details><summary>Review transactions</summary>${result.activity.map((r) => calcRow(r.name, r.cents, billDate(r.date))).join("") || "<p>No posted entries in this cycle.</p>"}</details><button type="button" class="link" id="save-check">Save cycle for review</button>`;
      out.querySelector("button").onclick = () =>
        save({
          ...book(),
          checks: [
            ...book().checks.filter(
              (c) => c.source !== record.source || c.end !== record.end,
            ),
            record,
          ],
        });
    };
    selectSource();
  }
  function handle(key, value) {
    if (key === "budgets") {
      go("Insights");
      insights.action("Budgets");
    }
    if (key === "limit") editLimit(value);
    if (key === "whatif") whatIf(value);
    if (key === "statement") statement(value);
    if (key === "delete" && confirm("Remove this category budget?"))
      save({
        ...book(),
        budgets: book().budgets.filter((b) => b.category !== value),
      });
  }
  function change(key, value) {
    if (key === "length") trendLength = Number(value);
    if (key === "category") trendCategory = value;
    render();
  }
  return {
    load,
    homeAlert,
    activeBudgets: () => (available || preview() ? book().budgets : []),
    budgets,
    trends,
    handle,
    change,
    pace,
    series,
    checkTotals,
  };
})();
