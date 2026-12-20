const categories = {
  Income: [
    "payroll|direct dep|salary|interest paid|interest earned|dividend",
    "banknote",
    "#18ae88",
  ],
  Transfers: [
    "transfer|xfer|autopay payment|payment thank|payment received|payment to .*card|card payment|card pmt|card pymt|cc payment|epayment|autopay thank|cardmember|online payment|payment - thank|amex epayment|chase credit crd",
    "repeat-2",
    "#6993ed",
  ],
  Housing: ["\\brent\\b|mortgage|apartment", "house", "#8258ee"],
  Groceries: [
    "market|trader joe|whole foods|kroger|costco|grocery|aldi|safeway",
    "shopping-basket",
    "#ff916b",
  ],
  Dining: [
    "coffee|restaurant|cafe|pizza|doordash|starbucks|chipotle|grill|uber eats",
    "utensils",
    "#ff68a3",
  ],
  Shopping: [
    "amazon|amzn|target|walmart|nike|store|etsy",
    "shopping-bag",
    "#ecae27",
  ],
  Transport: [
    "uber|lyft|transit|fuel|shell|parking|metro|exxon",
    "car",
    "#289fd6",
  ],
  Bills: [
    "utility|utilities|electric|insurance|comcast|internet|water|verizon|at&t|t-mobile|phone|energy",
    "receipt",
    "#25bba4",
  ],
  Subscriptions: [
    "netflix|spotify|hulu|disney|apple.com/bill|membership|youtube",
    "tv",
    "#ad70cf",
  ],
  Other: ["", "shapes", "#9295af"],
};
function classify(name, cents) {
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
    if (r.cat === "Income") income += r.cents;
    else if (r.cat !== "Transfers") expenses -= r.cents;
  }
  return { income, expenses, savings: income - expenses };
}
