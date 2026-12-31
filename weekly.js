// The weekly review reads posted USD activity. Only owner annotations are saved.
const weeklyReview = (() => {
  const empty = () => ({ tags: {}, dismissed: [], large: 25000, low: 10000 });
  let personal = empty(),
    sampleState = empty(),
    revision = 0,
    available = false,
    saving = false;
  const preview = () => demo || testing;
  const state = () => (preview() ? sampleState : personal);
  const ready = () => preview() || available;
  const spend = (r) =>
    !r.pending &&
    Number.isSafeInteger(r.cents) &&
    !["Income", "Transfers"].includes(categoryType(r.cat));
  const key = (r) => (r.pid ? "bank:" + r.pid : "row:" + r.rid);
  const sum = (rows) => rows.reduce((n, r) => n - r.cents, 0);
  const dollars = (c) => usd(c, true);
  const offset = (day, n) =>
    new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
  const shortDay = (d) =>
    new Date(d + "T12:00").toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  const button = (act, title, value = "") =>
    `<button type="button" class="link" data-week="${act}" data-key="${esc(value)}">${esc(title)}</button>`;
  async function load() {
    try {
      const r = await api("weekly-review");
      if (!r.value || !Number.isSafeInteger(r.rev)) throw Error();
      personal = { ...empty(), ...r.value };
      revision = r.rev;
      available = true;
    } catch {
      available = false;
      personal = empty();
    }
  }
  // Assign reproducible identities to old manual rows in memory. Normal edits carry
  // them forward. Ordinals distinguish imported rows with identical source fields.
  async function identify(rows) {
    const counts = new Map();
    await Promise.all(
      rows.map(async (r) => {
        if (r.rid) return;
        const fingerprint = JSON.stringify([
          r.account,
          r.date,
          r.name,
          r.cents,
        ]);
        const ordinal = counts.get(fingerprint) || 0;
        counts.set(fingerprint, ordinal + 1);
        const bytes = new TextEncoder().encode(
          JSON.stringify([fingerprint, ordinal]),
        );
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        r.rid = Array.from(new Uint8Array(digest), (v) =>
          v.toString(16).padStart(2, "0"),
        ).join("");
      }),
    );
  }
  async function update(next) {
    if (saving || !ready()) return;
    saving = true;
    try {
      if (preview()) sampleState = next;
      else {
        const r = await api("save-weekly-review", { ...next, rev: revision });
        revision = r.rev;
        personal = next;
      }
      if (dialog.open) dialog.close();
      render();
    } catch (e) {
      alert(e.message);
    } finally {
      saving = false;
    }
  }
  function period(rows, date) {
    const day = Number(date.slice(-2)),
      elapsed = (day - 1) % 7;
    const start = offset(date, -elapsed),
      previous = offset(start, -7),
      priorEnd = offset(date, -7);
    const current = rows.filter(
      (r) => spend(r) && r.date >= start && r.date <= date,
    );
    const prior = rows.filter(
      (r) => spend(r) && r.date >= previous && r.date <= priorEnd,
    );
    return {
      start,
      end: date,
      previous,
      priorEnd,
      current,
      prior,
      net: sum(current),
      before: sum(prior),
    };
  }
  function focus(rows, date, week) {
    const budgets = spendingTools.activeBudgets().map((b) => ({
      category: b.category,
      p: spendingTools.pace(rows, b.category, b.limit, date),
    }));
    const used = (p) =>
      p.target ? p.week / p.target : p.week > 0 ? Infinity : 0;
    budgets.sort(
      (a, b) => used(b.p) - used(a.p) || a.p.weeklyLeft - b.p.weeklyLeft,
    );
    if (budgets.length) return budgets[0];
    const totals = new Map();
    for (const r of week.current)
      totals.set(r.cat, (totals.get(r.cat) || 0) - r.cents);
    const top = [...totals].sort((a, b) => b[1] - a[1])[0];
    return top ? { category: top[0], p: null } : null;
  }
  function home() {
    const rows = data(),
      date = insights.localDay(),
      week = period(rows, date),
      f = focus(rows, date, week);
    const summary = f?.p
      ? f.category +
        " · " +
        dollars(Math.abs(f.p.weeklyLeft)) +
        (f.p.weeklyLeft < 0 ? " over target" : " left this week")
      : dollars(week.net) + " net spending";
    return `<button class="weekly-entry" data-week="open">${icon("calendar-days")}<span><small>Weekly spending review</small><b>${esc(summary)}</b></span>${icon("chevron-right")}</button>`;
  }
  function tags(r) {
    return state().tags[key(r)] || [];
  }
  function tagEditor(id) {
    const r = data().find((r) => key(r) === id);
    if (!r || !spend(r) || r.cents >= 0 || !ready()) return;
    modal(
      "Spending tags",
      `<form class="spend-form"><b>${esc(r.name)} · ${dollars(-r.cents)}</b><small>${billDate(r.date)} · ${esc(r.account)} · ${esc(r.cat)}</small>
    <label>Context tags<input name="tags" maxlength="135" value="${esc(tags(r).join(", "))}" placeholder="Late shift, family meal" autocomplete="off"></label>
    <small>Separate up to four tags with commas. Clear the field to remove them.</small><button class="primary">Save tags</button></form>`,
    );
    const form = dialog.querySelector("form");
    form.onsubmit = (e) => {
      e.preventDefault();
      const input = form.elements.tags;
      const list = [
        ...new Set(
          input.value
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean),
        ),
      ];
      if (list.length > 4 || list.some((t) => t.length > 32)) {
        input.setCustomValidity("Use up to four tags of 32 characters each.");
        input.reportValidity();
        return;
      }
      const next = { ...state().tags };
      if (list.length) next[id] = list;
      else delete next[id];
      update({ ...state(), tags: next });
    };
    form.oninput = () => form.elements.tags.setCustomValidity("");
  }
  function tagButton(r) {
    if (!ready() || !spend(r) || r.cents >= 0 || (!r.pid && !r.rid)) return "";
    return button(
      "tag",
      tags(r).length ? tags(r).join(" · ") : "Add tags",
      key(r),
    );
  }
  function purchase(r) {
    return `<div class="week-purchase"><div><b>${esc(r.name)}</b><small>${shortDay(r.date)} · ${esc(r.account)}</small></div><b>${dollars(-r.cents)}</b>${tagButton(r)}</div>`;
  }
  function priceChanges(rows, date, skipped) {
    return insights
      .patterns(rows, date)
      .filter(
        (s) =>
          !s.income &&
          s.last.cat === "Subscriptions" &&
          s.delta !== 0 &&
          !skipped.includes(s.key),
      )
      .map((s) => {
        const times = s.step === 30 ? 12 : s.step === 14 ? 26 : 52;
        return {
          id: JSON.stringify([
            "price",
            key(s.last),
            s.last.cents,
            s.prev.cents,
          ]),
          s,
          times,
        };
      });
  }
  function comparison(week) {
    const count = week.current.filter((r) => r.cents < 0).length;
    if (!week.prior.length)
      return `<p>${count} purchases · No recorded spending in the comparison period, ${shortDay(week.previous)}–${shortDay(week.priorEnd)}.</p>`;
    const delta = week.net - week.before;
    return `<p>${count} purchases · ${delta ? dollars(Math.abs(delta)) + (delta > 0 ? " more" : " less") : "Same net spending"} compared with ${shortDay(week.previous)}–${shortDay(week.priorEnd)}.</p>`;
  }
  function weekCard(rows, date, week) {
    const f = focus(rows, date, week),
      p = f?.p;
    const categoryRows = week.current
      .filter((r) => r.cat === f?.category)
      .sort((a, b) => a.cents - b.cents);
    const top = categoryRows.find((r) => r.cents < 0);
    const merchants = new Map();
    for (const r of categoryRows)
      merchants.set(r.name, (merchants.get(r.name) || 0) - r.cents);
    const leading = [...merchants]
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])[0];
    return `<article class="week-hero"><small>${shortDay(week.start)} – ${shortDay(date)} · week to date</small><h2>Weekly spending review</h2><strong>${outlook.drill("Weekly spending", week.current, dollars(week.net), week.start + " – " + date)}</strong><small>Net posted spending across categories</small>${comparison(week)}</article>
    <article><div class="line"><h2>${esc(f?.category || "Weekly activity")}</h2>${p ? "<small>Budget in focus</small>" : ""}</div>
    ${p ? calcRow(p.weeklyLeft < 0 ? "Over weekly target" : "Left this week", Math.abs(p.weeklyLeft), "Weekly target " + dollars(p.target), true) : ""}
    ${
      leading
        ? `<p><b>${esc(leading[0])}</b> accounts for ${outlook.drill(
            leading[0],
            categoryRows.filter((r) => r.name === leading[0]),
            dollars(leading[1]),
            week.start + " – " + date,
          )} of net ${esc(f.category.toLowerCase())} spending this week.</p>`
        : "<p>No posted purchases for this category during the period.</p>"
    }
    ${top ? `<details><summary>See ${esc(f.category)} activity (${categoryRows.length})</summary>${categoryRows.map(purchase).join("")}</details>` : ""}
    <div class="budget-actions">${button("preview", "Preview a purchase", f?.category || "Dining")}${button("budgets", "Weekly budgets")}</div></article>`;
  }
  function priceCard(changes) {
    return `<article><h2>Subscription price changes</h2><p>Latest posted pair for each active subscription. Annual estimates assume the new amount repeats.</p>
    ${
      changes
        .map(({ s, id, times }) => {
          const checked = state().dismissed.includes(id);
          return `<div class="week-event"><b>${esc(s.last.name)}</b><small>${esc(s.last.account)} · ${times === 12 ? "Monthly" : times === 26 ? "Every two weeks" : "Weekly"}</small>
      ${calcRow(shortDay(s.prev.date), -s.prev.cents, "Previous charge") + calcRow(shortDay(s.last.date), -s.last.cents, "Latest charge")}
      <b class="week-change">${dollars(Math.abs(s.delta * times))} ${s.delta > 0 ? "more" : "less"} per year</b>
      ${button(checked ? "restore" : "dismiss", checked ? "Reviewed · undo" : "Mark reviewed", id)}</div>`;
        })
        .join("") ||
      "<p>No price change found in the latest comparable subscription charges.</p>"
    }</article>`;
  }
  function queue(rows, date, accounts, changes) {
    const st = state(),
      list = [];
    for (const r of rows) {
      if (
        !spend(r) ||
        r.cents >= 0 ||
        r.date > date ||
        r.date < offset(date, -29)
      )
        continue;
      const reasons = [];
      if (r.cat === "Other") reasons.push("Uncategorized purchase");
      if (st.large > 0 && -r.cents >= st.large) reasons.push("Large purchase");
      if (reasons.length)
        list.push({
          id: JSON.stringify(["purchase", key(r), r.cents]),
          title: r.name,
          detail: reasons.join(" · ") + " · " + billDate(r.date),
          amount: -r.cents,
          row: r,
        });
    }
    for (const a of accounts) {
      const balance = a.available ?? a.current;
      if (
        a.type === "depository" &&
        Number.isSafeInteger(balance) &&
        st.low > 0 &&
        balance < st.low
      )
        list.unshift({
          id: JSON.stringify(["low", a.ref, balance]),
          title: a.label,
          detail:
            "Low " +
            (a.available == null ? "current" : "available") +
            " balance · checked " +
            stamp(a.checked ? new Date(a.checked * 1000).toISOString() : null),
          amount: balance,
        });
    }
    for (const { s, id } of changes.filter((c) => c.s.delta > 0))
      list.unshift({
        id,
        title: s.last.name,
        detail: "Subscription increase · " + billDate(s.last.date),
        amount: s.delta,
      });
    return list;
  }
  function thresholds() {
    modal(
      "Review thresholds",
      `<form class="spend-form">${[
        ["large", "Large purchase at or above ($)"],
        ["low", "Low bank balance below ($)"],
      ]
        .map(
          ([name, title]) =>
            `<label>${title}<input type="number" step=".01" min="0" max="1000000000" required name="${name}" value="${state()[name] / 100}"></label>`,
        )
        .join(
          "",
        )}<small>Enter zero to turn off a threshold. Changes apply to your review immediately.</small><button class="primary">Save thresholds</button></form>`,
    );
    dialog.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target.elements;
      update({
        ...state(),
        large: Math.round(f.large.valueAsNumber * 100),
        low: Math.round(f.low.valueAsNumber * 100),
      });
    };
  }
  function queueCard(items) {
    const reviewed = items.filter((i) => state().dismissed.includes(i.id)),
      open = items.filter((i) => !state().dismissed.includes(i.id));
    const row = (i, done) =>
      `<div class="week-event"><div class="line"><b>${esc(i.title)}</b><b>${dollars(i.amount)}</b></div><small>${esc(i.detail)}</small><div class="budget-actions">${i.row ? button("edit", "View transaction", key(i.row)) : ""}${button(done ? "restore" : "dismiss", done ? "Restore" : "Mark reviewed", i.id)}</div></div>`;
    return `<article><div class="line"><h2>Items to check · ${open.length}</h2>${button("limits", "Thresholds")}</div><small>Purchases from the last 30 days, subscription increases and latest reported balances.</small>
    ${
      open
        .slice(0, 4)
        .map((i) => row(i, false))
        .join("") || "<p>All caught up.</p>"
    }${
      open.length > 4
        ? `<details><summary>${open.length - 4} more items</summary>${open
            .slice(4)
            .map((i) => row(i, false))
            .join("")}</details>`
        : ""
    }
    ${reviewed.length ? `<details><summary>Reviewed (${reviewed.length})</summary>${reviewed.map((i) => row(i, true)).join("")}</details>` : ""}</article>`;
  }
  function contextCard(week) {
    const purchases = week.current.filter((r) => r.cents < 0);
    const totals = new Map();
    let tagged = 0;
    for (const r of purchases) {
      if (tags(r).length) tagged++;
      for (const t of tags(r)) totals.set(t, (totals.get(t) || 0) - r.cents);
    }
    return `<article><h2>Spending context</h2><p>${tagged} of ${purchases.length} purchases tagged this week. Each tag includes the full purchase amount.</p>
    ${[...totals]
      .sort((a, b) => b[1] - a[1])
      .map(
        ([t, n]) =>
          `<div class="calc-row"><span>${esc(t)}</span>${outlook.drill(
            t,
            purchases.filter((r) => tags(r).includes(t)),
            dollars(n),
            week.start + " – " + week.end,
          )}</div>`,
      )
      .join("")}
    ${purchases.length ? `<details><summary>Tag this week’s purchases</summary>${purchases.map(purchase).join("")}</details>` : ""}</article>`;
  }
  function html(rows, date, accounts, skipped) {
    if (!ready())
      return "<article><h2>Weekly spending review</h2><p>Review settings are unavailable. Reopen FINMAP to retry.</p></article>";
    const week = period(rows, date),
      changes = priceChanges(rows, date, skipped);
    return (
      '<div class="week-layout">' +
      weekCard(rows, date, week) +
      priceCard(changes) +
      contextCard(week) +
      queueCard(queue(rows, date, accounts, changes)) +
      "</div>"
    );
  }
  function action(act, id) {
    if (act === "open") {
      go("Insights");
      insights.action("Review");
      return;
    }
    if (act === "budgets") {
      insights.action("Budgets");
      return;
    }
    if (act === "preview") {
      spendingTools.handle("whatif", id);
      return;
    }
    if (!ready()) return;
    if (act === "tag") return tagEditor(id);
    if (act === "edit") {
      const i = data().findIndex((r) => key(r) === id);
      if (i >= 0) edit(i);
      return;
    }
    if (act === "limits") return thresholds();
    const dismissed = state().dismissed.filter((k) => k !== id);
    if (act === "dismiss") dismissed.push(id);
    if (act === "dismiss" || act === "restore")
      update({ ...state(), dismissed: dismissed.slice(-2000) });
  }
  return {
    identify,
    load,
    home,
    html,
    action,
    tagButton,
    period,
    priceChanges,
  };
})();
