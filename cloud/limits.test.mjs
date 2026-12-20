import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(
  new URL("../docs/connections.js", import.meta.url),
  "utf8",
);
const show = (data) =>
  runInNewContext(script + "\nbank = data; trialNotice()", {
    isCloud: true,
    data,
  });

test("Production explains the Trial limit without guessing remaining slots", () => {
  for (const n of [0, 1, 3, 10]) {
    const html = show({
      env: "production",
      items: Array(n).fill({}),
      rows: [],
    });
    assert.match(html, /10 lifetime connections/);
    assert.ok(
      html.includes(n + (n === 1 ? " link " : " links ") + "in this workspace"),
    );
    assert.match(html, /Duplicate connections count/);
    assert.match(html, /Disconnecting never restores/);
    assert.doesNotMatch(html, /remaining|slots left|[0-9] *\/ *10/);
  }
});
test("No misleading count during setup and no live warning in Sandbox", () => {
  assert.equal(show(null), "");
  assert.equal(show({ env: "sandbox", items: [], rows: [] }), "");
  const html = show({ env: "production", items: [], ready: false });
  assert.match(html, /10 lifetime connections/);
  assert.doesNotMatch(html, /links in this workspace/);
});

test("Catalogue covers statement suggestions, custom financial types and bank overrides", () => {
  const folder = new URL("../docs/", import.meta.url);
  const source = ["ledger.js", "connections.js"]
    .map((file) => readFileSync(new URL(file, folder), "utf8"))
    .join("\n");
  const catalog = readFileSync(
    new URL("../categories.js", import.meta.url),
    "utf8",
  );
  const run = (code) =>
    runInNewContext(catalog + "\n" + source + "\n" + code, {
      isCloud: true,
      finmapCloud: { overrides: () => ({ manual: "Tutoring" }) },
    });
  assert.equal(run("Object.keys(categories).length"), 24);
  assert.equal(run('classify("Local Pharmacy",-1100)'), "Healthcare");
  assert.equal(
    run('categoryFor({name:"Delta",primary:"TRAVEL",cents:-50})'),
    "Travel",
  );
  assert.equal(
    run('categoryFor({name:"Delta",primary:"TRANSFER_OUT",cents:-50})'),
    "Transfers",
  );
  assert.equal(
    run(`
   loadCategories([{name:"Tutoring",icon:"tag",color:"#7044ea",type:"Income"}]);
   bank={env:"sandbox"};const sandboxRowsTest=[{pid:"manual",name:"Test",cents:200}];let sandboxRows;
   reconcile(sandboxRowsTest);
   totals([...sandboxRows,{cat:"Travel",cents:-50},{cat:"Transfers",cents:300}]).savings
 `),
    150,
  );
});

test("Card repayments on both sides are transfers even with two negative amounts. Equal purchases still count.", () => {
  const ledger = readFileSync(
    new URL("../docs/ledger.js", import.meta.url),
    "utf8",
  );
  const catalogue = readFileSync(
    new URL("../categories.js", import.meta.url),
    "utf8",
  );
  const result = runInNewContext(
    catalogue +
      "\n" +
      ledger +
      "\n" +
      script +
      `
 const entries=["American Express ACH PMT","AUTOPAY PAYMENT - THANK YOU","Online payment to Chase credit card","CAPITAL ONE MOBILE PMT","AMEX EPAYMENT","CREDIT CARD PAYMENT","Payment Thank You","Cardmember Serv"];
 const rows=entries.flatMap(name=>[-23600,23600].map(cents=>({name,cents,cat:classify(name,cents)})));
 rows.push({cents:-23600,cat:categoryFor({name:"Retailer",detail:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",cents:-23600})});
 rows.push({cents:-23600,cat:categoryFor({name:"Amex",description:"AMEX ACH PMT",cents:-23600})});
 rows.push({cents:-23600,cat:categoryFor({name:"Grocery store",cents:-23600})});
 rows.push({cents:-23600,cat:categoryFor({name:"Debit card payment • restaurant",cents:-23600})});
 JSON.stringify(totals(rows))`,
    { isCloud: true },
  );
  assert.deepEqual(JSON.parse(result), {
    income: 0,
    expenses: 47200,
    savings: -47200,
  });
});
