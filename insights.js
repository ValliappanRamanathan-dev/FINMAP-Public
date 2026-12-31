// All analysis stays in this browser. Amounts are signed integer cents.
const insights = (() => {
  const dayMs = 86400000;
  const iso = (d) => d.toISOString().slice(0, 10);
  function localDay() {
    const d = new Date();
    return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
  }
  const add = (d, n) => iso(new Date(Date.parse(d) + n * dayMs));
  const distance = (a, b) =>
    Math.round((Date.parse(b) - Date.parse(a)) / dayMs);
  const endDay = (m) => Number(add(shift(1, m) + "-01", -1).slice(-2));
  function anniversary(date, n, anchor) {
    const m = shift(n, date.slice(0, 7));
    return m + "-" + String(Math.min(anchor, endDay(m))).padStart(2, "0");
  }
  const sum = (rows, f = (r) => r.cents) => rows.reduce((s, r) => s + f(r), 0);
  const merchant = (name) =>
    name
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+#\d+$/, "")
      .replace(/\s+/g, " ")
      .trim();
  const posted = (r) =>
    !r.pending &&
    r.cat !== "Transfers" &&
    Number.isSafeInteger(r.cents) &&
    r.cents !== 0;
  function patterns(input, asOf) {
    const groups = new Map();
    for (const r of input) {
      if (!posted(r) || r.date > asOf || distance(r.date, asOf) > 400) continue;
      const income = categoryType(r.cat) === "Income";
      if (income !== r.cents > 0) continue;
      const key = JSON.stringify([
        merchant(r.name),
        r.ref || r.account,
        income,
      ]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    const result = [];
    for (const [key, rows] of groups) {
      rows.sort((a, b) => a.date.localeCompare(b.date));
      const last = rows.at(-1),
        prev = rows.at(-2);
      if (!prev) continue;
      const days = distance(prev.date, last.date);
      const step =
        days >= 26 && days <= 35
          ? 30
          : Math.abs(days - 14) <= 2
            ? 14
            : Math.abs(days - 7) <= 1
              ? 7
              : 0;
      if (!step || distance(last.date, asOf) > step + 5) continue;
      const bill = categoryType(last.cat) === "Bill",
        income = last.cents > 0;
      let n = 2;
      while (n < rows.length) {
        const gap = distance(rows.at(-n - 1).date, rows.at(-n).date);
        if (Math.abs(gap - step) > (step === 30 ? 5 : 2)) break;
        n++;
      }
      if (n < 3 && (!bill || step !== 30)) continue;
      const recent = rows.slice(-n);
      if (!bill && !income) {
        const values = recent.map((r) => Math.abs(r.cents));
        if (Math.max(...values) > Math.min(...values) * 1.25) continue;
      }
      const anchor = Math.max(
        ...recent.slice(-3).map((r) => Number(r.date.slice(-2))),
      );
      const when = (i) =>
        step === 30
          ? anniversary(last.date, i, anchor)
          : add(last.date, step * i);
      const annual =
        Math.abs(last.cents) * (step === 30 ? 12 : step === 14 ? 26 : 52);
      result.push({
        key,
        last,
        prev,
        n,
        step,
        annual,
        when,
        income,
        delta: Math.abs(last.cents) - Math.abs(prev.cents),
        next: when(1),
      });
    }
    return result.sort((a, b) => a.next.localeCompare(b.next));
  }
  function analyze(rows, m, asOf) {
    const until = m === asOf.slice(0, 7) ? Number(asOf.slice(-2)) : 31;
    const period = (key) =>
      rows.filter(
        (r) =>
          posted(r) &&
          r.date.startsWith(key) &&
          Number(r.date.slice(-2)) <= until &&
          r.date <= asOf,
      );
    const current = period(m),
      prior = [1, 2, 3]
        .map((i) => period(shift(-i, m)))
        .filter((p) => p.length);
    const byCategory = (list) => {
      const out = new Map();
      for (const r of list)
        if (categoryType(r.cat) !== "Income")
          out.set(r.cat, (out.get(r.cat) || 0) - r.cents);
      return out;
    };
    const grouped = byCategory(current),
      past = prior.map(byCategory);
    const changes = [...grouped]
      .map(([name, value]) => {
        const avg = past.length
          ? Math.round(sum(past, (p) => p.get(name) || 0) / past.length)
          : 0;
        return { name, value, avg, diff: value - avg };
      })
      .filter((v) => v.avg > 0 && v.diff !== 0)
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    const matches = new Map();
    for (const r of current.filter(
      (r) => r.cents < 0 && categoryType(r.cat) !== "Income",
    )) {
      const k = JSON.stringify([
        merchant(r.name),
        r.date,
        r.cents,
        r.ref || r.account,
      ]);
      matches.set(k, { row: r, count: (matches.get(k)?.count || 0) + 1 });
    }
    return {
      current,
      prior,
      changes,
      grouped,
      duplicates: [...matches.values()].filter((x) => x.count > 1),
      ...totals(current),
    };
  }
  // The two sides balance even with refunds, a deficit or negative income.
  function flowParts(report) {
    const left = [],
      right = [];
    const part = (name, amount, color, cat) => ({ name, amount, color, cat });
    if (report.income > 0) left.push(part("Income", report.income, "#129f82"));
    if (report.income < 0)
      right.push(part("Income reversals", -report.income, "#bc5379"));
    for (const [name, value] of report.grouped) {
      if (value > 0)
        right.push(part(name, value, categories[name]?.[2] || "#7583a8", name));
      if (value < 0)
        left.push(part(name + " credits", -value, "#1489ac", name));
    }
    if (report.savings > 0)
      right.push(part("Surplus", report.savings, "#17ad8c"));
    if (report.savings < 0)
      left.push(part("Shortfall", -report.savings, "#f27652"));
    const fold = (parts) => {
      parts.sort((a, b) => b.amount - a.amount);
      if (parts.length > 7)
        parts.splice(
          6,
          parts.length - 6,
          part(
            "Other flows",
            sum(parts.slice(6), (x) => x.amount),
            "#908baa",
          ),
        );
      return parts;
    };
    return [fold(left), fold(right)];
  }
  const depositCash = (a) =>
    Number.isSafeInteger(a.available ?? a.current)
      ? Math.min(a.available ?? Infinity, a.current ?? Infinity)
      : null;
  function project(rows, accounts, plan, start, horizon) {
    const end = add(start, horizon - 1),
      events = [],
      warnings = [];
    const deposits = accounts.filter((a) => a.type === "depository"),
      cards = accounts.filter((a) => a.type === "credit");
    const cash =
      plan.cash ??
      (deposits.length && deposits.every((a) => depositCash(a) != null)
        ? sum(deposits, depositCash)
        : null);
    const streams = patterns(rows, start);
    const addEvent = (date, name, cents, kind, charge = false) => {
      if (date >= start && date <= end)
        events.push({ date, name, cents, kind, charge });
    };
    for (const s of streams) {
      if (plan.skip.includes(s.key)) continue;
      const charge =
        !!s.last.card || cards.some((a) => a.ref && a.ref === s.last.ref);
      for (let i = 1; i <= 16 && s.when(i) <= end; i++)
        addEvent(
          s.when(i),
          s.last.name,
          s.last.cents,
          s.income
            ? "Expected income"
            : charge
              ? "Expected card charge"
              : "Expected bill",
          charge,
        );
    }
    const undated = [];
    for (const a of cards) {
      const bill = billInfo(a);
      const amount = bill.remaining ?? bill.statement;
      if (amount != null && bill.due) {
        if (amount > 0)
          addEvent(
            bill.due < start ? start : bill.due,
            a.label,
            -amount,
            bill.due < start ? "Past due · verify" : "Card payment · verify",
          );
        if (amount > 0 && bill.remaining == null)
          warnings.push(
            "Full statement amounts may include payments already made.",
          );
      } else if (amount !== 0) {
        undated.push({
          name: a.label,
          cents: Math.max(0, amount ?? a.current ?? 0),
        });
        warnings.push(
          "Missing card due dates or amounts. Check Accounts. Known amounts without dates are reserved today.",
        );
      }
    }
    for (const r of plan.entries) addEvent(r.date, r.name, r.cents, "Planned");
    events.sort((a, b) => a.date.localeCompare(b.date) || a.cents - b.cents);
    const unallocated = sum(undated);
    const bills = -sum(events.filter((e) => e.cents < 0));
    const safe =
      cash === null ? null : cash - bills - plan.reserve - unallocated;
    const days = [];
    let running = cash;
    for (let i = 0; i < horizon; i++) {
      const date = add(start, i),
        list = events.filter((e) => e.date === date);
      if (running !== null)
        running += sum(list, (e) => (e.charge ? 0 : e.cents));
      days.push({ date, list, running });
    }
    return {
      cash,
      bills,
      safe,
      days,
      end,
      events,
      streams,
      unallocated,
      undated,
      warnings: [...new Set(warnings)],
    };
  }
  const blank = () => ({ reserve: 0, entries: [], skip: [], cash: null });
  let plan = blank(),
    samplePlan = blank(),
    rev = 0,
    unavailable = false,
    screen = "Spending",
    horizon = 30,
    selected = "",
    saving = false;
  const isPreview = () => demo || testing;
  function settings() {
    return isPreview() ? samplePlan : plan;
  }
  async function load() {
    try {
      const payload = await api("plan");
      plan = { ...blank(), ...payload.value };
      rev = payload.rev || 0;
      unavailable = false;
    } catch {
      unavailable = true;
    }
  }
  async function persist(next) {
    if (saving) return;
    saving = true;
    try {
      if (isPreview()) samplePlan = next;
      else {
        if (unavailable)
          throw Error("Planning is unavailable. Reopen FINMAP to retry.");
        const result = await api("save-plan", {
          reserve: next.reserve,
          entries: next.entries,
          skip: next.skip,
          rev,
        });
        rev = result.rev;
        plan = next;
      }
      if (dialog.open) dialog.close();
      render();
    } catch (e) {
      alert(e.message);
    } finally {
      saving = false;
    }
  }
  const amount = (c) => (c == null ? "—" : usd(c, true));
  const button = (key, name, cls = "link") =>
    `<button type="button" class="${cls}" data-insight="${key}">${name}</button>`;
  const moneyRow = (title, n) =>
    `<div class="ix-row"><span>${title}</span><b>${amount(n)}</b></div>`;
  function sankey(report) {
    const [left, right] = flowParts(report),
      total = sum(left, (x) => x.amount);
    if (!total)
      return "<p>Add income or purchases to see how your money flows.</p>";
    const scale = 146 / total,
      height = 146 + (Math.max(left.length, right.length) - 1) * 15 + 12;
    function side(parts, source) {
      let y = 6 + (height - 158 - (parts.length - 1) * 15) / 2,
        cy = (height - 146) / 2;
      return parts
        .map((p, i) => {
          const h = p.amount * scale,
            x = source ? 6 : 314,
            z = 160,
            dir = source ? 1 : -1;
          const ribbon = `<path fill="${p.color}" opacity=".42" d="M ${x} ${y} C ${x + dir * 76} ${y},${z - dir * 76} ${cy},${z} ${cy} v ${h} C ${z - dir * 76} ${cy + h},${x + dir * 76} ${y + h},${x} ${y + h} Z"><title>${esc(p.name)} · ${amount(p.amount)}</title></path>
       <rect x="${source ? 0 : 314}" y="${y}" width="6" height="${Math.max(h, 1)}" rx="1" fill="${p.color}"/>`;
          y += h + 15;
          cy += h;
          return ribbon;
        })
        .join("");
    }
    const legend = (parts) =>
      parts
        .map((p) => {
          const line = `<span class="ix-dot" style="background:${p.color}"></span><span>${esc(p.name)}</span><b>${amount(p.amount)}</b>`;
          return p.cat
            ? `<button class="ix-key" data-click="category:${esc(p.cat)}">${line}</button>`
            : `<div class="ix-key">${line}</div>`;
        })
        .join("");
    return `<div class="ix-row"><b>Sources</b><b>Uses</b></div><svg class="ix-flow" viewBox="0 0 320 ${height}" role="img" aria-label="Money flow for ${label(month)}. Amounts listed below.">${side(left, true)}${side(right, false)}<rect x="157" y="${(height - 146) / 2}" width="6" height="146" rx="2" fill="#6445ce"/></svg>
    <div class="ix-legends"><div>${legend(left)}</div><div>${legend(right)}</div></div><small>Width represents dollars. Transfers and pending items are excluded. Select a category for its transactions.</small>`;
  }
  function spending(rows, start) {
    const r = analyze(rows, month, start),
      before = r.prior[0],
      diff = before ? r.savings - totals(before).savings : 0;
    const highlight = r.changes[0];
    const compare = month === start.slice(0, 7) ? "the same days in" : "";
    return `<div class="ix-columns"><div class="ix-stack"><article class="ix-hero">
   <span>${icon("sparkles")} ${label(month)}${infoButton("net", "Monthly surplus or shortfall")}</span><h2>${amount(Math.abs(r.savings))} ${r.savings < 0 ? "shortfall" : "surplus"}</h2>
   <div class="ix-row">Income <b>${amount(r.income)}</b></div><div class="ix-row">Net spending <b>${outlook.drill("Net spending",r.current,amount(r.expenses),label(month))}</b></div></article>
   <article><h2>What changed?</h2>
   ${
     !r.current.length
       ? "<p>No posted activity in this month.</p>"
       : !before
         ? "<p>Add an earlier month of statements for comparisons.</p>"
         : `<p>Your surplus is <b>${amount(Math.abs(diff))} ${diff < 0 ? "lower" : "higher"}</b> than ${compare} ${label(before[0].date.slice(0, 7))}.</p>
   ${highlight ? `<p>Largest shift · <b>${esc(highlight.name)}</b> is ${Math.round((Math.abs(highlight.diff) / highlight.avg) * 100)}% ${highlight.diff > 0 ? "above" : "below"} average.</p>` : ""}
   ${r.changes
     .slice(0, 4)
     .map(
       (c) =>
         `<button class="ix-row" data-click="category:${esc(c.name)}"><span>${esc(c.name)}<small>${amount(c.value)} vs ${amount(c.avg)}</small></span><b class="${c.diff > 0 ? "ix-out" : "ix-in"}">${c.diff > 0 ? "+" : ""}${amount(c.diff)}</b></button>`,
     )
     .join("")}
   <small>Compared with ${compare} ${r.prior.length} earlier month(s) with activity in the last three months. Partial imports can skew these figures.</small>`
   }
   </article>
   ${
     r.duplicates.length
       ? `<article><h2>Check similar charges</h2>${r.duplicates
           .slice(0, 5)
           .map(({ row, count }) =>
             moneyRow(
               esc(row.name) +
                 " × " +
                 count +
                 "<small>" +
                 billDate(row.date) +
                 " · " +
                 esc(row.account) +
                 "</small>",
               Math.abs(row.cents),
             ),
           )
           .join(
             "",
           )}<small>Same account, merchant, date and amount. Nothing was removed.</small></article>`
       : ""
   }
   </div><article><h2>Money flow${infoButton("net", "Money flow")}</h2>${sankey(r)}</article></div>`;
  }
  function recurringTotals(streams, p) {
    const list = streams.filter((s) => !s.income),
      active = list.filter((s) => !p.skip.includes(s.key));
    const annual = sum(active, (s) => s.annual);
    return { list, active, annual };
  }
  function recurring(streams, p) {
    const { list, active, annual } = recurringTotals(streams, p);
    return `<article class="ix-hero ix-mint"><span>${icon("repeat-2")} ${active.length} recurring charges${infoButton("repeat", "Recurring charges")}</span><h2>${amount(Math.round(annual / 12))} / month</h2>${amount(annual)} annualized at the latest amounts</article>
   <article><h2>Subscriptions &amp; recurring bills</h2><p>Estimates based on recent posted charges. Ignore a false match to remove it from your forecast. This does not cancel a service.</p>
    ${
      list
        .map((s) => {
          const muted = p.skip.includes(s.key);
          return `<div class="ix-stream"><div><b>${esc(s.last.name)}</b><small>${esc(s.last.account)} · ${s.n} payments · ${s.step === 30 ? "Monthly" : s.step === 14 ? "Every two weeks" : "Weekly"}</small>
       <small>Next estimate · ${billDate(s.next)}</small></div><div><b>${amount(-s.last.cents)}</b><small>${amount(s.annual)} / year</small>
       <small class="${s.delta > 0 ? "ix-out" : "ix-in"}">${s.delta ? (s.delta > 0 ? "Up " : "Down ") + amount(Math.abs(s.delta)) : "Unchanged"}</small></div>
       ${button("mute-" + streams.indexOf(s), muted ? "Restore" : "Ignore")}</div>`;
        })
        .join("") ||
      "<p>No pattern yet. Look for two monthly bills or three similar recurring charges on the same account.</p>"
    }</article>`;
  }
  function calendar(f, start) {
    const months = [...new Set(f.days.map((d) => d.date.slice(0, 7)))];
    const chosen = f.days.find((d) => d.date === selected);
    const events = chosen ? chosen.list : f.events;
    return `<article class="ix-calendar"><h2>Financial calendar</h2><p>Projected pay, bills and card due dates. Select a day to see the expected closing cash balance.</p>
   <div class="ix-cal-grid">${months
     .map(
       (m) => `<div><h3>${label(m)}</h3><div class="ix-week">${"SMTWTFS"
         .split("")
         .map((s) => `<small>${s}</small>`)
         .join("")}
    ${"<span></span>".repeat(new Date(m + "-01T12:00").getDay())}
    ${Array.from({ length: endDay(m) }, (_, i) => {
      const date = m + "-" + String(i + 1).padStart(2, "0"),
        d = f.days.find((x) => x.date === date);
      return d
        ? `<button data-insight="day-${date}" aria-label="${billDate(date)}, ${d.list.length} events" aria-pressed="${date === selected}" class="${date === start ? "ix-today" : ""}">${i + 1}<span>${d.list.some((x) => x.cents > 0) ? '<i class="ix-income"></i>' : ""}${d.list.some((x) => x.cents < 0) ? '<i class="ix-cost"></i>' : ""}</span></button>`
        : `<span>${i + 1}</span>`;
    }).join("")}</div></div>`,
     )
     .join("")}</div>
    <div class="ix-row"><span><i class="ix-income"></i> Income &nbsp; <i class="ix-cost"></i> Bills</span>${chosen ? button("all", "Show all dates") : ""}</div>
    ${chosen ? moneyRow(billDate(chosen.date) + " · Closing cash", chosen.running) : ""}
    ${events.map((e) => moneyRow(esc(e.name) + "<small>" + billDate(e.date) + " · " + e.kind + "</small>", e.cents)).join("") || "<p>No projected events here. Add upcoming bills or pay in Plan settings.</p>"}</article>`;
  }
  function planning(rows, accounts, p, start) {
    const f = project(rows, accounts, p, start, horizon),
      last = f.days.at(-1);
    const low = f.days.reduce((a, d) => (d.running < a.running ? d : a));
    const line = [f.cash, ...f.days.map((d) => d.running)],
      min = Math.min(...line),
      max = Math.max(...line);
    const points = line
      .map((n, i) =>
        [(i * 300) / horizon, 80 - ((n - min) / (max - min || 1)) * 70].join(
          ",",
        ),
      )
      .join(" ");
    return `<div class="budget-actions">${outlook.action("scenario","Recurring what if") + outlook.action("debt","Compare debt payments")}</div><div class="ix-row ix-controls"><div>${[7, 30, 90].map((n) => `<button data-insight="range-${n}" aria-pressed="${n === horizon}">${n} days</button>`).join("")}</div>${button("settings", icon("sliders-horizontal") + " Plan settings")}</div>
   <div class="ix-columns"><article class="ix-hero"><span>${icon("wallet")} Safe to spend · estimate${infoButton("safe", "Safe to spend")}</span><h2>${f.safe === null ? "Enter your cash" : amount(Math.max(0, f.safe))}</h2>
   ${f.safe < 0 ? `<p>${amount(-f.safe)} below your target</p>` : ""}
   ${moneyRow(p.cash == null ? "Linked cash" : "Cash entered", f.cash)}${moneyRow("Expected outflows", -f.bills)}${f.unallocated ? moneyRow("Undated card reserve", -f.unallocated) : ""}${moneyRow("Savings reserve", -p.reserve)}
   <small>Through ${billDate(f.end)}. No future income included. Review missing bills and unplanned expenses before spending.</small></article>
   <article><h2>Projected cash${infoButton("cash", "Projected cash")}</h2><p>${billDate(f.end)} · <b>${amount(last.running)}</b></p>
   ${
     f.cash === null
       ? "<p>Enter starting cash in Plan settings or sync a deposit account.</p>"
       : `<svg class="ix-flow" viewBox="-3 0 306 92" role="img" aria-label="Projected cash from ${amount(f.cash)} to ${amount(last.running)}"><polygon points="0,91 ${points} 300,91" fill="#e7e1ff"/><polyline points="${points}" fill="none" stroke="#7345e8" stroke-linejoin="round" stroke-width="3"/></svg>
   ${moneyRow("Lowest close · " + billDate(low.date), low.running)}`
   }
   <small>Includes projected pay and dated cash movements. Savings are still cash. Future card charges reduce safe-to-spend but are not deducted from cash until a payment is planned.</small>
   </article></div>
   <details class="ix-help"><summary>How the estimate works</summary><p>Linked cash uses the lower of current and available balances where both are supplied. Your manual cash replaces linked cash. Known card payments use remaining amounts first, then statement balances. Past due amounts are reserved today. Check pending items, missing accounts, charge dates and your next statement. Recurring amounts use the last charge. Do not enter a bill twice.</p></details>
   ${f.warnings.map((w) => `<div class="sync-warning">${w}</div>`).join("")}
   ${calendar(f, start)}`;
  }
  function editPlan() {
    const p = settings();
    modal(
      "Plan settings",
      `<form id="ix-form">
    <p>Use USD. Changes affect only these estimates. ${isPreview() ? "Sample settings last until you close this page." : "Your reserve and planned events are encrypted on your site."}</p>
    <label>Starting cash today<input name="cash" type="number" step=".01" placeholder="Use linked balances" value="${p.cash == null ? "" : p.cash / 100}"></label>
    <small>Optional override for this session. Clear it to return to linked cash.</small>
    <label>Savings to set aside<input name="reserve" type="number" min="0" step=".01" required value="${p.reserve / 100}"></label>
    <div class="ix-row"><b>One-time plans</b><button type="button" id="ix-add" class="link">+ Add event</button></div>
    <small>Use negative amounts for bills and positive amounts for income. Avoid duplicating predicted events.</small>
    <div id="ix-entries"></div><button class="primary">Save plan</button></form>`,
    );
    const form = $("#ix-form");
    function addRow(e) {
      const row = document.createElement("div");
      row.className = "ix-event";
      row.innerHTML = `<input aria-label="Event name" placeholder="Bill or paycheck" required maxlength="65" value="${esc(e?.name || "")}"><input aria-label="Event date" type="date" required value="${e?.date || localDay()}"><input aria-label="Event amount" type="number" required step=".01" placeholder="± USD" value="${e ? e.cents / 100 : ""}"><button type="button" aria-label="Remove event">×</button>`;
      row.querySelector("button").onclick = () => row.remove();
      $("#ix-entries").append(row);
    }
    p.entries.forEach(addRow);
    $("#ix-add").onclick = () => addRow();
    form.onsubmit = (e) => {
      e.preventDefault();
      const entries = [...form.querySelectorAll(".ix-event")].map((row) => {
        const [name, date, cents] = row.querySelectorAll("input");
        return {
          name: name.value.trim(),
          date: date.value,
          cents: Math.round(cents.valueAsNumber * 100),
        };
      });
      if (entries.some((e) => !e.name || !e.cents))
        return alert("Enter a name and a nonzero amount for each event.");
      persist({
        ...p,
        cash:
          form.elements.cash.value === ""
            ? null
            : Math.round(form.elements.cash.valueAsNumber * 100),
        reserve: Math.round(form.elements.reserve.valueAsNumber * 100),
        entries,
      });
    };
  }
  function html() {
    const rows = data(),
      start = localDay(),
      p = settings(),
      preview = isPreview();
    const items = preview ? [] : bank?.items || [];
    const alerts = items.some(
      (b) =>
        b.error || b.history !== "HISTORICAL_UPDATE_COMPLETE" || b.balanceError,
    );
    return `<div class="ix-tabs">${["Spending", "Review", "Budgets", "Trends", "Recurring", "Plan"].map((s) => `<button data-insight="${s}" aria-pressed="${s === screen}">${s === "Plan" ? "Cash plan" : s}</button>`).join("")}</div>
  ${preview ? '<div class="sync-warning">Sample workspace · your linked balances and personal plan are hidden.</div>' : ""}
  ${alerts ? '<div class="sync-warning">History or balances may be incomplete. Check Accounts before relying on estimates.</div>' : ""}
  ${unavailable && !preview ? '<div class="sync-warning">Planning settings unavailable. Reopen FINMAP to retry.</div>' : ""}
  ${screen === "Review" ? weeklyReview.html(rows, start, preview ? [] : allAccounts(), p.skip) : screen === "Budgets" ? spendingTools.budgets() : screen === "Trends" ? spendingTools.trends() : screen === "Spending" ? spending(rows, start) : unavailable && !preview ? "" : screen === "Recurring" ? recurring(patterns(rows, start), p) : planning(rows, preview ? [] : allAccounts(), p, start)}
  ${items.length ? `<article><h2>Last successful bank refresh</h2>${items.map((b) => `<div class="ix-row"><span>${esc(b.name)}</span><b>${stamp(b.bankUpdated)}</b></div>`).join("")}<small>Plaid transaction timestamps in your local time. FINMAP checks separately.</small></article>` : ""}`;
  }
  function explain(key) {
    const start = localDay(),
      p = settings(),
      rows = data();
    if (key === "net") {
      const report = analyze(rows, month, start);
      const period =
        label(month) +
        (month === start.slice(0, 7) ? " through " + billDate(start) : "");
      const categories = [...report.grouped]
        .sort((a, b) => b[1] - a[1])
        .map(([name, n]) => calcRow(name, n))
        .join("");
      return showCalculation(
        "Money flow",
        period,
        "Surplus or shortfall = income − net spending",
        netRows(report, report.savings < 0 ? "Shortfall" : "Surplus") +
          (categories
            ? `<details open><summary>Net spending by category</summary>${categories}${calcRow("Net spending", report.expenses, "", true)}</details>`
            : ""),
        "Only posted entries through today are included. Refunds reduce spending. Transfers and card payments classified as transfers are excluded. A shortfall means spending exceeded income.",
      );
    }
    if (key === "repeat") {
      const { active, annual } = recurringTotals(patterns(rows, start), p);
      return showCalculation(
        "Recurring charges",
        "Based on the latest charge for each match",
        "Monthly estimate = total annual cost ÷ 12",
        active
          .map((s) =>
            calcRow(
              s.last.name,
              s.annual,
              amount(-s.last.cents) +
                " × " +
                (s.step === 30 ? 12 : s.step === 14 ? 26 : 52) +
                " per year",
            ),
          )
          .join("") +
          calcRow("Yearly estimate", annual) +
          calcRow("Monthly estimate", Math.round(annual / 12), "", true),
        "Monthly charges count 12 times a year, every two weeks 26 times, and weekly 52 times. Ignored matches and income are excluded.",
      );
    }
    if (!["cash", "safe"].includes(key)) return;
    const accounts = isPreview() ? [] : allAccounts();
    const f = project(rows, accounts, p, start, horizon),
      safe = key === "safe";
    const events = f.events.filter((e) => (safe ? e.cents < 0 : !e.charge));
    let lines = calcRow(
      p.cash == null ? "Linked cash" : "Cash entered",
      f.cash,
    );
    if (safe) {
      lines +=
        calcRow("Expected outflows", -f.bills) +
        calcRow("Undated card reserve", -f.unallocated) +
        calcRow("Savings reserve", -p.reserve);
      if (f.safe < 0)
        lines += calcRow("Shortfall", f.safe, "Spending limit set to zero");
      lines += calcRow(
        "Safe to spend",
        f.safe == null ? null : Math.max(0, f.safe),
        "",
        true,
      );
    } else {
      lines +=
        calcRow("Expected cash in", sum(events.filter((e) => e.cents > 0))) +
        calcRow("Expected cash out", sum(events.filter((e) => e.cents < 0))) +
        calcRow("Projected cash", f.days.at(-1).running, billDate(f.end), true);
    }
    if (f.cash == null)
      lines +=
        "<p>Enter starting cash in Plan settings or sync all deposit balances to get an estimate.</p>";
    const deposits = accounts.filter((a) => a.type === "depository");
    if (p.cash == null && deposits.length)
      lines += `<details><summary>Linked cash by account</summary><p>Uses the lower of available and current balances when both are reported.</p>${deposits.map((a) => calcRow(a.label, depositCash(a), a.bank.name)).join("")}</details>`;
    if (safe && f.unallocated)
      lines += `<details><summary>Undated card reserve</summary>${f.undated.map((a) => calcRow(a.name, -a.cents)).join("")}</details>`;
    lines += `<details open><summary>${safe ? "Expected outflows" : "Dated cash movements"} (${events.length})</summary>${events.map((e) => calcRow(e.name, e.cents, billDate(e.date) + " · " + e.kind)).join("") || "<p>No matching events in this period.</p>"}</details>`;
    lines += f.warnings.map((w) => `<p>${esc(w)}</p>`).join("");
    showCalculation(
      safe ? "Safe to spend" : "Projected cash",
      billDate(start) + " – " + billDate(f.end),
      safe
        ? "Starting cash − expected outflows − undated card reserve − savings reserve"
        : "Starting cash + expected cash in − expected cash out",
      lines,
      safe
        ? "Future income is excluded. Expected bills, card payments, new card charges and planned expenses reduce this estimate. Check for missing bills or duplicates."
        : "Includes expected income and dated payments. Reserves remain in cash. Future card charges affect cash only when a payment is scheduled.",
    );
  }
  function action(key) {
    if (
      ["Spending", "Review", "Budgets", "Trends", "Recurring", "Plan"].includes(
        key,
      )
    )
      screen = key;
    else if (key === "settings") return editPlan();
    else if (key.startsWith("range-")) {
      horizon = Number(key.slice(6));
      selected = "";
    } else if (key.startsWith("day-"))
      selected = selected === key.slice(4) ? "" : key.slice(4);
    else if (key === "all") selected = "";
    else if (key.startsWith("mute-")) {
      const p = settings(),
        s = patterns(data(), localDay())[Number(key.slice(5))];
      if (!s) return;
      return persist({
        ...p,
        skip: p.skip.includes(s.key)
          ? p.skip.filter((k) => k !== s.key)
          : [...p.skip, s.key],
      });
    }
    render();
  }
  return {
    html,
    load,
    action,
    explain,
    patterns,
    project,
    analyze,
    flowParts,
    localDay,
    forecast(days) {
      if (unavailable && !isPreview()) return null;
      return project(
        data(),
        isPreview() ? [] : allAccounts(),
        settings(),
        localDay(),
        days,
      );
    },
    get monthly() {
      return screen === "Spending" || screen === "Trends";
    },
  };
})();
