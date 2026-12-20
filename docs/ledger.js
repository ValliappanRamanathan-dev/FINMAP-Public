let customCategories = [];
const categories = Object.assign(Object.create(null), FinmapCatalog.defaults);
function loadCategories(list = []) {
  const issue = FinmapCatalog.validate(list);
  if (issue) throw Error(issue);
  for (const { name } of customCategories) delete categories[name];
  for (const { name, icon, color, type } of list)
    categories[name] = ["", icon, color, type];
  customCategories = list;
}
function categoryType(name) {
  if (name === "Income" || name === "Transfers") return name;
  if (["Bills", "Housing", "Subscriptions"].includes(name)) return "Bill";
  return categories[name]?.[3] || "Expense";
}
// The sign of a repayment varies by export and by side of the transfer.
function cardPayment(r) {
  if (r.detail === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT") return true;
  return [r.name, r.description].some((raw) => {
    const text = String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (
      /\b(debit card|card purchase|merchant purchase|mortgage|auto loan|student loan)\b/.test(
        text,
      )
    )
      return false;
    if (
      r.card &&
      /^(?:auto ?pay|automatic payment|payment|payment received|mobile payment|online payment)$/.test(
        text,
      )
    )
      return true;
    if (
      /\b(capital one|capitalone|discover|citicards?|citi cards?|barclaycard|bankcard|synchrony|apple card) (mobile |online |ach |credit card )?(pmt|pymt|epay|payment|autopay)\b/.test(
        text,
      )
    )
      return true;
    return (
      /\b(credit card|cc|cardmember|card member|chase credit crd|amex|american express|applecard|discover card|citi card|capital one card|visa card|mastercard)\b.*\b(payments?|pymt|pmt|epay|epayment|autopay|auto pay|ach pmt)\b/.test(
        text,
      ) ||
      /\b(payment|pmt|pymt|autopay|auto pay) (to |for )?(chase|amex|american express|discover|citi|capital one|credit card|card|visa|mastercard|apple card)\b/.test(
        text,
      ) ||
      /\b(autopay|automatic|online|mobile|card) (payment|pmt|pymt) (received|thank you|thankyou)\b|\bpayment (thank you|thankyou)\b|\bchase credit crd\b|\bcardmember serv\b|\bamex epayment\b/.test(
        text,
      )
    );
  });
}
function classify(name, cents) {
  if (cardPayment({ name })) return "Transfers";
  for (const [key, [pattern]] of Object.entries(categories)) {
    if (
      pattern &&
      new RegExp(pattern, "i").test(name) &&
      (key !== "Income" || cents > 0)
    )
      return key;
  }
  return cents > 0 ? "Income" : "Other";
}
function parseDate(input, month) {
  const parts = input
    .trim()
    .split(/[T ]/)[0]
    .split(/[.\/-]/);
  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some((p) => !/^\d+$/.test(p))
  )
    return;
  let [m, d, y] = parts.map(Number);
  if (parts[0].length === 4) [y, m, d] = parts.map(Number);
  if (y === undefined)
    y = +month.slice(0, 4) - (m === 12 && month.endsWith("01") ? 1 : 0);
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d &&
    y >= 1900 &&
    y < 2200
  )
    return dt.toISOString().slice(0, 10);
}
function money(s) {
  const v = String(s || "").replace(/[$,\s]/g, "");
  if (!/^(?:[-+]?\d+(?:\.\d{1,2})?-?|\(\d+\.\d{2}\))(?:CR|DR)?$/i.test(v))
    return NaN;
  return (
    Math.round(Number(v.replace(/[^\d.]/g, "")) * 100) *
    (/[-(]|DR/i.test(v) ? -1 : 1)
  );
}
function csvRows(data, month) {
  const grid = Papa.parse(data, { skipEmptyLines: "greedy" });
  const aliases = [
    /^(transactiondate|date|postingdate|posteddate|postdate|dateposted|transdate)$/,
    /^(description|detailsdescription|merchantname|name|memo|payee|transactiondescription|merchant|originaldescription|details)$/,
    /^(amount|transactionamount|amountusd)$/,
    /^(debit|debitamount|withdrawal|withdrawals|charge|charges)$/,
    /^(credit|creditamount|deposit|deposits|credits)$/,
    /^(type|transactiontype|details)$/,
  ];
  let cols;
  const start = grid.data.findIndex((r) => {
    const keys = r.map((s) => s.toLowerCase().replace(/[^a-z]/g, ""));
    cols = aliases.map((re) => keys.findIndex((k) => re.test(k)));
    if (keys.includes("description")) cols[1] = keys.indexOf("description");
    return cols[0] >= 0 && cols[1] >= 0 && cols.slice(2, 5).some((i) => i >= 0);
  });
  if (start < 0)
    throw Error(
      "Expected Date, Description and Amount or Debit/Credit columns.",
    );
  let missed = 0,
    rows = [];
  for (const r of grid.data.slice(start + 1)) {
    let [raw, name, value, debit, credit, type] = cols.map(
      (i) => r[i]?.trim() || "",
    );
    const date = parseDate(raw, month);
    let cents = money(value);
    if (debit && money(debit)) cents = -Math.abs(money(debit));
    else if (credit && money(credit)) cents = Math.abs(money(credit));
    else if (/^(debit|sale|purchase|withdrawal)$/i.test(type))
      cents = -Math.abs(cents);
    else if (/^(credit|deposit|refund)$/i.test(type)) cents = Math.abs(cents);
    const account = r[grid.data[start].indexOf("Account")];
    const cat = r[grid.data[start].indexOf("Category")];
    if (date && name && cents)
      rows.push({
        date,
        name,
        cents,
        account,
        cat: Object.hasOwn(categories, cat) ? cat : undefined,
      });
    else missed++;
  }
  return { rows, missed, issues: grid.errors.length };
}
async function pdfRows(file, month) {
  const pdf = await import("./vendor/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.mjs";
  const doc = await pdf.getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
  }).promise;
  const rows = [];
  let missed = 0;
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p),
        lines = [];
      for (const item of (await page.getTextContent()).items) {
        if (!item.str?.trim()) continue;
        let line = lines.find((l) => Math.abs(l.y - item.transform[5]) < 2);
        if (!line) lines.push((line = { y: item.transform[5], parts: [] }));
        line.parts.push(item);
      }
      for (const line of lines) {
        const s = line.parts
          .sort((a, b) => a.transform[4] - b.transform[4])
          .map((t) => t.str.trim())
          .join(" ");
        const match = s.match(
          /^(\d{1,4}[\/-]\d{1,2}(?:[\/-]\d{2,4})?)\s+(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+)?(.+?)\s+([-+(]?[\$]?[\d,]+\.\d\d(?:\)|-| ?CR| ?DR)?)(?:\s+[-$\d,]+\.\d\d)?$/i,
        );
        if (!match) {
          if (/^\d+[/\-]\d+/.test(s)) missed++;
          continue;
        }
        const [, raw, name, value] = match,
          date = parseDate(raw, month);
        let cents = money(value);
        if (/balance|summary/i.test(name) || !date || !cents) {
          missed++;
          continue;
        }
        if (
          !/[-+(]|CR|DR/i.test(value) &&
          !/deposit|payroll|salary|refund|payment thank|interest earned/i.test(
            name,
          )
        )
          cents *= -1;
        rows.push({ date, name, cents });
      }
    }
  } finally {
    await doc.destroy();
  }
  return { rows, missed };
}
function totals(rows) {
  let income = 0,
    expenses = 0;
  for (const r of rows) {
    if (categoryType(r.cat) === "Income") income += r.cents;
    else if (r.cat !== "Transfers") expenses -= r.cents;
  }
  return { income, expenses, savings: income - expenses };
}
