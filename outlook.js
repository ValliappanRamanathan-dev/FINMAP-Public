// Financial calculations use integer cents. The owner controls all saved scenarios.
const outlook = (() => {
  const usd2 = (n) => usd(n, true),
    dayMs = 86400000;
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const add = (d, n) => iso(Date.parse(d) + n * dayMs);
  const preview = () => demo || testing;
  const ranges = {
    "7d": "7 days",
    "14d": "14 days",
    "30d": "30 days",
    qtd: "Quarter to date",
    "90d": "90 days",
    "1y": "1 year",
    "3y": "3 years",
    all: "All history",
  };
  const action = (id, title) =>
    `<button class="link" type="button" data-outlook="${id}">${esc(title)}</button>`;
  const select = (label, name, choices, current) =>
    `<label>${esc(label)}<select name="${name}">${Object.entries(choices)
      .map(
        ([v, t]) =>
          `<option value="${esc(v)}" ${v === current ? "selected" : ""}>${esc(t)}</option>`,
      )
      .join("")}</select></label>`;
  function rangeStart(key, end, earliest) {
    if (key === "all") return earliest && earliest < end ? earliest : end;
    if (key === "qtd")
      return (
        end.slice(0, 4) +
        "-" +
        String(1 + 3 * Math.floor((+end.slice(5, 7) - 1) / 3)).padStart(
          2,
          "0",
        ) +
        "-01"
      );
    if (key.endsWith("y")) {
      const d = new Date(end + "T00:00:00Z");
      d.setUTCFullYear(d.getUTCFullYear() - parseInt(key));
      return add(iso(d), 1);
    }
    return add(end, 1 - parseInt(key));
  }
  const expense = (r) =>
    categoryType(r.cat) !== "Income" && r.cat !== "Transfers";
  let drills = [];
  function reset() {
    drills = [];
  }
  function drill(label, rows, caption, scope = "") {
    const list = rows.filter(expense);
    const index = drills.push({ label, rows: list, scope }) - 1;
    return `<button class="expense-value" type="button" data-drill="${index}" aria-label="${esc(label)} transactions">${esc(caption ?? usd2(totals(list).expenses))}</button>`;
  }
  function breakdown(id) {
    const detail = drills[Number(id)];
    if (!detail) return;
    const { rows, label, scope } = detail;
    const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date));
    const gross = -rows.reduce((n, r) => n + Math.min(0, r.cents), 0),
      refunds = rows.reduce((n, r) => n + Math.max(0, r.cents), 0);
    modal(
      esc(label),
      `<div class="metric-detail"><small>${esc(scope)} · ${rows.length} transactions</small>${calcRow("Purchases and charges", gross) + calcRow("Refunds and credits", -refunds) + calcRow("Net expenses", gross - refunds, "", true)}
    ${sorted.map((r) => calcRow(r.name, -r.cents, billDate(r.date) + " · " + r.account + " · " + r.cat)).join("") || "<p>No matching activity in this period.</p>"}</div>`,
    );
  }
  let spendRange = "30d";
  function spendChart(rows, category, end) {
    const history = rows.filter((r) => !r.pending && r.date <= end);
    const first = rangeStart(
      spendRange,
      end,
      history.reduce((a, r) => (r.date < a ? r.date : a), end),
    );
    const days = 1 + Math.round((Date.parse(end) - Date.parse(first)) / dayMs);
    const bucket = (d) =>
      days <= 31
        ? d
        : days <= 100
          ? add(
              first,
              7 * Math.floor((Date.parse(d) - Date.parse(first)) / (7 * dayMs)),
            )
          : days <= 1098
            ? d.slice(0, 7)
            : d.slice(0, 4);
    const groups = new Map();
    for (let date = first; date <= end; date = add(date, 1)) {
      const k = bucket(date);
      if (!groups.has(k)) groups.set(k, []);
    }
    for (const r of history)
      if (r.date >= first && expense(r) && (!category || category === r.cat))
        groups.get(bucket(r.date)).push(r);
    const entries = [...groups],
      values = entries.map(([, list]) => totals(list).expenses);
    const peak = Math.max(1, ...values.map(Math.abs));
    const all = entries.flatMap(([, v]) => v);
    return `<article class="out-chart"><div class="line"><h2>Expense history</h2>${drill(category || "All expenses", all, undefined, first + " – " + end)}</div>
      ${select("Chart range", "expenseRange", ranges, spendRange)}<p>${esc(category || "All categories")} · ${first} – ${end}</p>
      <div class="expense-bars">${entries
        .map(([k, list], i) => {
          const n = values[i];
          return `<div title="${k} · ${usd2(n)}" style="--bar:${Math.max(2, (Math.abs(n) * 100) / peak)}%;--tone:${n < 0 ? "#129f82" : "#7752da"}">${drill(k, list, usd2(n), category || "All categories")}</div>`;
        })
        .join("")}</div>
      <div class="line"><small>${first}</small><small>${end}</small></div><small>Tap a bar to see its transactions. Green shows net credits. Empty periods have no recorded spending.</small></article>`;
  }
  function payoff(principal, apr, payment) {
    let balance = principal,
      interest = 0,
      months = 0;
    while (balance > 0 && months < 600) {
      const charge = Math.round((balance * apr) / 1200);
      if (payment <= charge)
        return { reason: "Payment does not cover monthly interest" };
      interest += charge;
      balance = Math.max(0, balance + charge - payment);
      months++;
    }
    return balance
      ? { reason: "Beyond 50-year comparison" }
      : { months, interest };
  }
  const amountInput = (name, label, value, min = "0") =>
    `<label>${label}<input type="number" name="${name}" min="${min}" max="1000000000" step=".01" required value="${value}" inputmode="decimal"></label>`;
  function debt() {
    const cards = preview()
      ? []
      : allAccounts().filter(
          (a) =>
            a.type === "credit" &&
            Number.isSafeInteger(a.current) &&
            a.current > 0,
        );
    const choices = Object.fromEntries(cards.map((a) => [a.ref, a.label]));
    choices.manual = "Enter a balance";
    const selected = cards[0];
    modal(
      "Debt payoff comparison",
      `<form class="spend-form">${select("Card or manual balance", "card", choices, selected?.ref || "manual")}
      <div class="trend-controls">${amountInput("balance", "Balance ($)", selected ? selected.current / 100 : "", "0.01")}
      <label>Annual percentage rate (%)<input name="apr" required type="number" inputmode="decimal" step=".01" min="0" max="100" placeholder="Enter APR"></label></div>
      <div class="trend-controls">${amountInput("pay", "Monthly payment ($)", selected && billInfo(selected).minimum > 0 ? billInfo(selected).minimum / 100 : "", "0.01") + amountInput("extra", "Extra each month ($)", 50)}</div>
      <output aria-live="polite"></output><small>Estimate uses fixed monthly payments and APR, with interest rounded monthly. Assumes the first payment is in one month and there are no new charges or fees.</small></form>`,
    );
    const form = dialog.querySelector("form"),
      f = form.elements,
      out = form.querySelector("output");
    function update() {
      if (!form.checkValidity()) {
        out.textContent = "Enter your balance, APR and monthly payment.";
        return;
      }
      const principal = Math.round(f.balance.valueAsNumber * 100),
        pay = Math.round(f.pay.valueAsNumber * 100),
        extra = Math.round(f.extra.valueAsNumber * 100);
      const base = payoff(principal, f.apr.valueAsNumber, pay),
        alt = payoff(principal, f.apr.valueAsNumber, pay + extra);
      out.innerHTML =
        [
          ["Current payment", base],
          ["With extra payment", alt],
        ]
          .map(([name, r]) =>
            r.reason
              ? `<p><b>${name}</b> · ${r.reason}</p>`
              : calcRow(
                  name + " · interest",
                  r.interest,
                  r.months +
                    " payments · finish " +
                    label(shift(r.months, insights.localDay().slice(0, 7))),
                ),
          )
          .join("") +
        (base.months && alt.months
          ? calcRow(
              "Estimated interest saved",
              base.interest - alt.interest,
              base.months - alt.months + " months sooner",
              true,
            )
          : "");
    }
    f.card.onchange = () => {
      const a = cards.find((a) => a.ref === f.card.value);
      f.balance.value = a ? a.current / 100 : "";
      f.pay.value =
        a && billInfo(a).minimum > 0 ? billInfo(a).minimum / 100 : "";
      f.apr.value = "";
      update();
    };
    form.oninput = update;
    form.onsubmit = (e) => e.preventDefault();
    update();
  }
  function comparisonChart(before, after, start, end) {
    const min = Math.min(...before, ...after),
      max = Math.max(...before, ...after);
    const points = (values) =>
      values
        .map(
          (n, i) =>
            3 +
            (300 * i) / (values.length - 1) +
            "," +
            (max === min ? 46 : 83 - (76 * (n - min)) / (max - min)),
        )
        .join(" ");
    return `<details><summary>Compare daily cash forecasts</summary><small>Baseline (dashed purple) and scenario (solid teal) · ${usd2(min)} to ${usd2(max)}</small>
    <svg class="history-plot" viewBox="0 0 306 92" role="img" aria-label="Baseline and scenario daily closing cash"><polyline points="${points(before)}" fill="none" stroke="#693fb4" stroke-dasharray="4 3" stroke-width="2"/><polyline points="${points(after)}" fill="none" stroke="#007777" stroke-width="2"/></svg><div class="line"><small>${start}</small><small>${end}</small></div></details>`;
  }
  function scenarioDates(start, frequency, until) {
    const dates = [];
    for (let i = 0; i <= 92; i++) {
      let date;
      if (frequency === "monthly") {
        const m = shift(i, start.slice(0, 7)),
          last = +add(shift(1, m) + "-01", -1).slice(-2);
        date =
          m + "-" + String(Math.min(+start.slice(-2), last)).padStart(2, "0");
      } else date = add(start, i * (frequency === "weekly" ? 7 : 14));
      if (date > until) break;
      dates.push(date);
    }
    return dates;
  }
  let example = null;
  function scenario() {
    const today = insights.localDay(),
      isSample = preview();
    modal(
      "Recurring what if",
      '<div id="scenario-body"><p>Loading scenario…</p></div>',
    );
    const target = dialog.querySelector("#scenario-body");
    const load = isSample
      ? Promise.resolve({ value: example, rev: 0 })
      : api("recurring-scenario");
    load
      .then(({ value, rev }) => {
        if (!dialog.open || !target.isConnected) return;
        const v = value || {};
        target.innerHTML = `<form class="spend-form"><label>Scenario name<input name="title" maxlength="64" required value="${esc(v.title || "One fewer takeout order")}"></label>
      <div class="trend-controls">${select("Change", "direction", { save: "Spend less", cost: "Spend more" }, v.direction || "save") + amountInput("amount", "Amount per occurrence ($)", v.amount ? v.amount / 100 : 25, "0.01")}</div>
      <div class="trend-controls">${select("Repeat", "freq", { weekly: "Weekly", fortnight: "Every two weeks", monthly: "Monthly" }, v.freq || "weekly")}
      <label>First occurrence<input type="date" name="start" required value="${v.start || today}"></label></div>
      ${select("Compare over", "days", { 7: "7 days", 30: "30 days", 90: "90 days" }, String(v.days || 90))}
      <output aria-live="polite"></output><small>Spending less assumes this cost is already in the baseline. Changes affect projected cash on each occurrence. Only this comparison is saved.</small>
      <button class="primary">Save scenario</button><small role="status"></small></form>`;
        const form = target.querySelector("form"),
          f = form.elements,
          out = form.querySelector("output"),
          msg = form.querySelector("[role=status]");
        const values = () => ({
          title: f.title.value.trim(),
          direction: f.direction.value,
          amount: Math.round(f.amount.valueAsNumber * 100),
          freq: f.freq.value,
          start: f.start.value,
          days: Number(f.days.value),
        });
        function update() {
          msg.textContent = "";
          if (!form.checkValidity()) {
            out.textContent = "Complete the scenario fields.";
            return;
          }
          const s = values(),
            end = add(today, s.days - 1),
            dates = occurrences(s.start, s.freq, today, end);
          const step = s.amount * (s.direction === "save" ? 1 : -1),
            change = step * dates.length,
            base = insights.forecast(s.days);
          let result = calcRow(
            "Change to cash",
            change,
            dates.length + " occurrences through " + billDate(end),
            true,
          );
          if (base?.cash != null) {
            const baseline = base.days.at(-1).running;
            const adjusted = [];
            let delta = 0,
              low = Infinity;
            for (const d of base.days) {
              if (dates.includes(d.date)) delta += step;
              low = Math.min(low, d.running + delta);
              adjusted.push(d.running + delta);
            }
            result +=
              calcRow("Baseline closing cash", baseline) +
              calcRow("Scenario closing cash", baseline + change) +
              calcRow("Lowest scenario closing cash", low) +
              comparisonChart(
                base.days.map((d) => d.running),
                adjusted,
                today,
                end,
              );
          } else
            result +=
              "<p>Enter starting cash in Cash plan to compare projected balances.</p>";
          out.innerHTML =
            result +
            `<details><summary>Occurrence dates</summary>${dates.map((d) => calcRow(billDate(d), step)).join("") || "<p>No occurrence in range.</p>"}</details>`;
        }
        form.oninput = update;
        form.onsubmit = async (e) => {
          e.preventDefault();
          const s = values();
          if (!s.title) {
            msg.textContent = "Enter a scenario name.";
            return;
          }
          const btn = form.querySelector("button");
          btn.disabled = true;
          try {
            if (isSample) example = s;
            else
              rev = (await api("save-recurring-scenario", { ...s, rev })).rev;
            msg.textContent = "Scenario saved.";
          } catch (err) {
            msg.textContent = err.message;
          } finally {
            btn.disabled = false;
          }
        };
        update();
      })
      .catch(() => {
        if (target.isConnected)
          target.textContent =
            "Could not load your scenario. Close and reopen to retry.";
      });
  }
  function occurrences(start, freq, from, end) {
    if (start >= from) return scenarioDates(start, freq, end);
    if (freq !== "monthly") {
      const step = freq === "weekly" ? 7 : 14,
        elapsed = (Date.parse(from) - Date.parse(start)) / dayMs;
      return scenarioDates(
        add(start, Math.ceil(elapsed / step) * step),
        freq,
        end,
      );
    }
    const anchor = +start.slice(-2),
      dates = [];
    for (let m = from.slice(0, 7); m <= end.slice(0, 7); m = shift(1, m)) {
      const last = +add(shift(1, m) + "-01", -1).slice(-2),
        d = m + "-" + String(Math.min(anchor, last)).padStart(2, "0");
      if (d >= from && d <= end) dates.push(d);
    }
    return dates;
  }

  function history() {
    const accounts = preview()
      ? []
      : allAccounts().filter((a) => ["credit", "depository"].includes(a.type));
    modal(
      "Account balance history",
      '<div class="metric-detail" id="history-body"><p>Loading observations…</p></div>',
    );
    const target = dialog.querySelector("#history-body");
    if (!accounts.length) {
      target.textContent =
        "Balance history starts with observations from a connected USD deposit account or credit card.";
      return;
    }
    api("balance-history")
      .then(({ series }) => {
        if (!target.isConnected || !dialog.open) return;
        const choices = {
          net: "Tracked cash less card balances",
          ...Object.fromEntries(accounts.map((a) => [a.ref, a.label])),
        };
        const observed = new Map(
          accounts.map((a) => {
            const points = new Map(Object.entries(series[a.ref] || {}));
            // The last locally cached observation can predate installation.
            if (
              !a.bank.balanceError &&
              a.checked &&
              Number.isSafeInteger(a.current)
            ) {
              const day = iso(a.checked * 1000);
              if (!points.has(day)) points.set(day, a.current);
            }
            return [a.ref, points];
          }),
        );
        target.innerHTML = `<div class="trend-controls">${select("Account", "historyAccount", choices, "net") + select("Chart range", "historyRange", ranges, "30d")}</div><div id="history-plot"></div>`;
        const plot = target.querySelector("#history-plot");
        function draw() {
          const ref = target.querySelector("[name=historyAccount]").value,
            group =
              ref === "net" ? accounts : accounts.filter((a) => a.ref === ref);
          const dates = [
              ...new Set(group.flatMap((a) => [...observed.get(a.ref).keys()])),
            ].sort(),
            end = iso(Date.now()),
            start = rangeStart(
              target.querySelector("[name=historyRange]").value,
              end,
              dates[0],
            );
          const points = dates
            .filter((d) => d >= start && d <= end)
            .map((d) => {
              const values = group.map((a) => observed.get(a.ref).get(d));
              const n = values.every(Number.isSafeInteger)
                ? values.reduce(
                    (sum, n, i) =>
                      sum +
                      n *
                        (ref === "net" && group[i].type === "credit" ? -1 : 1),
                    0,
                  )
                : null;
              return { d, n };
            });
          const valid = points.filter((p) => p.n !== null);
          const header = `<p>${esc(choices[ref])} · ${start} – ${end}</p>`;
          if (!valid.length) {
            plot.innerHTML =
              header +
              "<p>No complete observations in this range. Select an individual account or a longer range.</p>";
            return;
          }
          const min = Math.min(...valid.map((p) => p.n)),
            max = Math.max(...valid.map((p) => p.n)),
            span = Date.parse(end) - Date.parse(start) || dayMs;
          let prev = "",
            path = "",
            dots = "";
          for (const { d, n } of valid) {
            const x = 4 + (304 * (Date.parse(d) - Date.parse(start))) / span,
              y = max === min ? 46 : 82 - (72 * (n - min)) / (max - min);
            path += (prev === add(d, -1) ? "L" : "M") + x + " " + y + " ";
            prev = d;
            dots += `<circle cx="${x}" cy="${y}" r="2" fill="#057c82"><title>${d} · ${usd2(n)}</title></circle>`;
          }
          const last = valid.at(-1);
          plot.innerHTML =
            header +
            calcRow("Latest observed balance", last.n, billDate(last.d), true) +
            `<small>Observed range · ${usd2(min)} to ${usd2(max)}</small><svg class="history-plot" viewBox="0 0 312 92" role="img" aria-label="Daily balance observations"><path d="${path}" fill="none" stroke="#057c82" stroke-width="2"/>${dots}</svg>
        <div class="line"><small>${start}</small><small>${end}</small></div><p>Daily current balances in USD, grouped by UTC date. Gaps mean no observation. The combined view requires a balance for each currently tracked account on that date.</p>
        <details><summary>Daily observations (${valid.length})</summary>${points
          .slice()
          .reverse()
          .map((p) => calcRow(billDate(p.d), p.n))
          .join("")}</details>`;
        }
        target.onchange = draw;
        draw();
      })
      .catch(() => {
        if (target.isConnected)
          target.textContent =
            "Could not load balance history. Reopen to retry.";
      });
  }
  function handle(key) {
    if (key === "history") history();
    if (key === "debt") debt();
    if (key === "scenario") scenario();
  }
  return {
    action,
    handle,
    drill,
    reset,
    breakdown,
    rangeStart,
    spendChart,
    setRange(v) {
      if (Object.hasOwn(ranges, v)) spendRange = v;
    },
    occurrences,
    payoff,
  };
})();
