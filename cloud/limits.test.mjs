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

function insightsRun(body) {
  const asset = (name) =>
    readFileSync(new URL("../" + name, import.meta.url), "utf8");
  const code = [
    asset("categories.js"),
    asset("docs/ledger.js"),
    script,
    asset("insights.js"),
  ].join("\n");
  return JSON.parse(
    runInNewContext(
      code +
        `
 const shift=(n,m)=>new Date(Date.UTC(+m.slice(0,4),+m.slice(-2)-1+n,1)).toISOString().slice(0,7);
 const row=(date,cents,cat="Bills",name="Utility")=>({date,cents,cat,name,account:"One"});
 const base={entries:[],skip:[],reserve:1000,cash:10000};
 JSON.stringify((()=>{${body}})())`,
      { isCloud: true },
    ),
  );
}
test("Insights compare like days, flag same-day repeats and exclude transfers and pending activity", () => {
  assert.deepEqual(
    insightsRun(`
 const rows=[row("2026-04-09",-500),row("2026-04-09",-500),row("2026-04-10",-7000,"Transfers"),{...row("2026-04-09",-650),pending:true},row("2026-03-10",-200),row("2026-03-20",-900)];
 const r=insights.analyze(rows,"2026-04","2026-04-10");
 return [r.expenses,r.changes[0].avg,r.duplicates[0].count];
 `),
    [1000, 200, 2],
  );
});
test("Sankey sources match uses even with refunds, shortfalls and pooled categories", () => {
  assert.equal(
    insightsRun(`
 for(const net of [-75000,0,100,80000]){
  const rows=[row("2026-01-01",net,"Income"),row("2026-01-04",1800,"Shopping"),...Array.from({length:11},(_,i)=>row("2026-01-01",-200,"Cat "+i))];
  const r=insights.analyze(rows,"2026-01","2026-02-01");
  const sums=insights.flowParts(r).map(side=>side.reduce((s,p)=>s+p.amount,0));
  if(sums[0]!==sums[1]||!sums[0])return false;
 }return true;
 `),
    true,
  );
});
test("Monthly renewals use the last price, calendar month ends and opt-outs", () => {
  assert.deepEqual(
    insightsRun(`
 const rows=[row("2026-01-31",-1100),row("2026-02-28",-1200)];
 const s=insights.patterns(rows,"2026-03-05")[0];
 return [s.delta,s.annual,s.next,s.when(2),insights.project(rows,[],{...base,skip:[s.key]},"2026-03-05",90).events.length]
 `),
    [100, 14400, "2026-03-31", "2026-04-30", 0],
  );
});
test("Reserve known bills without spending future pay or counting repayments twice", () => {
  assert.deepEqual(
    insightsRun(`
 const rows=[row("2026-02-04",-500,"Transfers"),row("2026-03-04",-500,"Transfers"),...["01","02","03"].map(m=>({...row("2026-"+m+"-10",-900,"Subscriptions"),card:true}))];
 const accounts=[{label:"Card",type:"credit",current:4000,manual:{remaining:1600,statement:1900,due:"2026-04-09"}}];
 const plan={...base,entries:[{name:"Pay",date:"2026-04-07",cents:3000}]};
 const f=insights.project(rows,accounts,plan,"2026-04-01",30);
 return [f.safe,f.bills,f.days.at(-1).running,f.events.length,insights.project([],[],{...base,cash:null},"2026-04-01",7).safe]
 `),
    [6500, 2500, 11400, 3, null],
  );
});

test("Linked cash, undated reserves and outstanding cards reconcile to the displayed totals", () => {
  assert.deepEqual(
    insightsRun(`
 const deposit={label:"Bank",type:"depository",available:7000,current:9100};
 const card={label:"Card",type:"credit",current:4000,manual:{remaining:1500}};
 const credit={label:"Credit",type:"credit",current:-500};
 const plan={...base,cash:null,entries:[{date:"2026-04-02",name:"Pay",cents:3500},{date:"2026-04-05",name:"Rent",cents:-5000}]};
 const f=insights.project([], [deposit,card,credit], plan,"2026-04-01",7);
 return [sumBalance([deposit]),sumBalance([card,credit],true),sumBalance([deposit,{}]),f.cash,f.undated[0].cents,f.unallocated,f.safe,f.days.at(-1).running]
 `),
    [9100, 4000, null, 7000, 1500, 1500, -500, 5500],
  );
});

test("Phone menu, calculation rows and accessible info controls", () => {
  const code = readFileSync(new URL("../docs/app.js", import.meta.url), "utf8");
  const dialog = {
    querySelector: () => ({}),
    setAttribute() {},
    showModal() {},
  };
  const context = {
    document: {
      documentElement: { hasAttribute: () => true },
      querySelector: () => dialog,
      addEventListener() {},
    },
    lucide: { createIcons() {} },
    localStorage: {},
  };
  runInNewContext(code + "\nopenMenu()", context);
  for (const page of ["Bills", "Transfers", "Statements", "Connections"])
    assert.ok(dialog.innerHTML.includes("page:" + page));
  assert.doesNotMatch(dialog.innerHTML, /page:Accounts/);
  assert.match(
    runInNewContext('infoButton("flow","Cash flow")', context),
    /aria-label="Cash flow calculation"/,
  );
  const line = runInNewContext('calcRow("<Test>",-0,"<Merchant>")', context);
  assert.match(line, /&lt;Test&gt;/);
  assert.match(line, /&lt;Merchant&gt;/);
  assert.ok(line.includes("$0.00") && !line.includes("-$0.00"));
});

test("Budget recovery, short final weeks, comparable trends and card checks use posted cents", () => {
  const paths = ["categories.js", "docs/ledger.js", "spending.js"];
  const js = paths
    .map((f) => readFileSync(new URL("../" + f, import.meta.url), "utf8"))
    .join("\n");
  const result = runInNewContext(
    js +
      `
    const row=(date,cents,cat="Dining",name="Cafe")=>({date,cents,cat,name});
    const shift=(n,m)=>new Date(Date.UTC(+m.slice(0,4),+m.slice(-2)-1+n,1)).toISOString().slice(0,7);
    const rows=[row("2026-06-03",-7000),row("2026-06-08",-3000),{...row("2026-06-08",-2000),pending:true},row("2026-06-09",500),row("2026-06-09",-4000,"Transfers"),row("2026-05-21",-500)];
    const week=spendingTools.pace(rows,"Dining",20000,"2026-06-08");
    const last=spendingTools.pace([],"Dining",31000,"2026-01-31");
    const trend=spendingTools.series(rows,"Dining","2026-06","2026-06-09",3);
    const check=spendingTools.checkTotals([...rows,row("2026-06-10",-8000,"Transfers","AMEX EPAYMENT"),row("2026-06-11",-250,"Bank fees","Interest")],"2026-06-01","2026-06-30",10000);
    JSON.stringify([week.target,week.weeklyLeft,week.left,last.target,trend.map(p=>[p.observed,p.count,p.gross,p.credits]),check.charges,check.payments,check.credits,check.closing])
  `,
    {},
  );
  assert.deepEqual(JSON.parse(result), [
    3957,
    957,
    10000,
    31000,
    [
      [false, 0, 0, 0],
      [false, 0, 0, 0],
      [true, 2, 10000, 500],
    ],
    14250,
    8000,
    500,
    15750,
  ]);
});

test("Weekly comparison respects month boundaries, refunds and pending transfers", () => {
  const source = readFileSync(new URL("../weekly.js", import.meta.url), "utf8");
  const week = runInNewContext(
    source +
      `
 const rows=[
 ["2026-06-24","Dining",-1600],["2026-06-25","Dining",-600],
 ["2026-06-26","Dining",-500],["2026-07-01","Dining",-2500],
 ["2026-07-02","Dining",400],["2026-07-02","Transfers",-90000],
 ["2026-07-02","Income",125000],["2026-07-03","Dining",-100]
 ].map(([date,cat,cents])=>({date,cat,cents}));
 rows.push({...rows[3],pending:true});
 weeklyReview.period(rows,"2026-07-02")
 `,
    { categoryType: (c) => c },
  );
  assert.deepEqual(
    [week.start, week.previous, week.priorEnd, week.net, week.before],
    ["2026-07-01", "2026-06-24", "2026-06-25", 2100, 2200],
  );
});

test("Payoff and recurring scenarios handle zero interest, inadequate payments and calendar month ends", () => {
  const source = readFileSync(
    new URL("../outlook.js", import.meta.url),
    "utf8",
  );
  const result = runInNewContext(
    source +
      `
 const shift=(n,m)=>new Date(Date.UTC(+m.slice(0,4),+m.slice(-2)-1+n,1)).toISOString().slice(0,7);
 JSON.stringify([outlook.payoff(120000,0,10000),outlook.payoff(120000,21.99,15000),!!outlook.payoff(120000,24,2000).reason,
 outlook.occurrences("2024-01-31","monthly","2024-02-01","2024-04-30"),outlook.occurrences("2025-01-01","fortnight","2026-06-08","2026-06-20"),
 outlook.rangeStart("qtd","2026-04-15"),outlook.rangeStart("14d","2026-01-05")])
 `,
    {},
  );
  assert.deepEqual(JSON.parse(result), [
    { months: 12, interest: 0 },
    { months: 9, interest: 10974 },
    true,
    ["2024-02-29", "2024-03-31", "2024-04-30"],
    ["2026-06-17"],
    "2026-04-01",
    "2025-12-23",
  ]);
});
