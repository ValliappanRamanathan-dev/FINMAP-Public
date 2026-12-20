// Offline tests. All subprocesses use temporary, synthetic credentials and a fake Wrangler.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), "finmap test "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = (s) => join(dir, s);
  const put = (name, s) => writeFileSync(path(name), s);
  const read = (name) => readFileSync(path(name), "utf8");
  mkdirSync(path("node_modules/wrangler/bin"), { recursive: true });
  mkdirSync(path("cloud"));
  copyFileSync(new URL("setup.mjs", import.meta.url), path("setup.mjs"));
  put(
    "cloud/build.mjs",
    "import fs from 'node:fs';fs.mkdirSync('dist');fs.writeFileSync('dist/version.json',JSON.stringify({release:'2.0.0-112233445566'}))",
  );
  put("phone.template", "QR __FINMAP_SITE__");
  put(
    "mock.mjs",
    `
    Object.defineProperty(process,'platform',{value:'linux'});
    globalThis.fetch=async url=>{
      if(url.endsWith('/workers/subdomain'))return Response.json({result:{subdomain:'test'}});
      const scenario=process.env.SCENARIO;
      const ok=result=>Response.json({success:true,result});
      if(url.endsWith("/settings"))return ok({bindings:[
        {name:"ASSETS",type:"assets"},
        {name:"SITE",type:"plain_text",text:scenario==="update-wrong"?"https://wrong.test":"https://finmap.test.workers.dev"},
        {name:"DB",type:"d1",id:"11111111-2222-3333-4444-555555555555"},
        {name:"DATA_KEY",type:scenario==="update-nokey"?"missing":"secret_text"},
        {name:"SETUP_HASH",type:"secret_text"},
        {name:"PLAID_SECRET",type:"secret_text"},
        {name:"PLAID_CLIENT_ID",type:"secret_text"}]});
      if(url.endsWith("/schedules"))return ok({schedules:[{cron:"17 */6 * * *"}]});
      if(url.endsWith("/deployments"))return ok({deployments:[{versions:[{version_id:"prior"}]}]});
      if(url.endsWith("/version.json"))return Response.json({app:"FINMAP",release:"2.0.0-112233445566"});
      if(url.endsWith('/workers/scripts')&&scenario.startsWith("update"))return ok(scenario==="update-none"?[]:[{id:"finmap"}]);
      if(!url.endsWith('/workers/scripts'))throw Error('unexpected request');
      if(process.env.SCENARIO==='offline')return new Response('',{status:503});
      return Response.json({success:true,result:process.env.SCENARIO==='existing'?[{id:'finmap'}]:[]});
    };
  `,
  );
  put(
    "node_modules/wrangler/bin/wrangler.js",
    `
    const fs=require('node:fs'),args=process.argv.slice(2),out=o=>console.log(JSON.stringify(o));
    if(process.env.SCENARIO.startsWith("update")) {
      fs.appendFileSync("calls",args.join(" ")+"\\n");
      if(args[0]==="d1"&&args[1]==="list"){
        out([{name:process.env.SCENARIO==="update-other"?"foreign":"finmap-personal",uuid:"11111111-2222-3333-4444-555555555555"}]);process.exit(0);
      }
      if(args[0]==="d1"&&args[1]==="time-travel"){out({bookmark:process.env.SCENARIO==="update-nobackup"?null:"saved"});process.exit(0);}
      if(args[0]==="deploy"&&args[1]==="--keep-vars")process.exit(0);
    }
    switch(args[0]){
      case 'whoami':
      if(!fs.existsSync('login')){out({loggedIn:false});process.exit(1)}
      out({loggedIn:true,accounts:[{name:'demo',id:'1'.repeat(32)}]});break;
      case 'login':fs.writeFileSync('login','');break;
      case 'auth':out({token:'test'});break;
      case 'd1':
      if(args[1]==='create')fs.writeFileSync('created',args[2]);
      else if(args[1]==='list')out([{name:fs.readFileSync('created','utf8'),uuid:'11111111-2222-3333-4444-555555555555'}]);
      else if(args[1]!=='execute')process.exit(1);break;
      case 'deploy':
      if(args[1]!=='--secrets-file')process.exit(2);
      const secrets=JSON.parse(fs.readFileSync(args[2],'utf8'));
      fs.writeFileSync('receipt',JSON.stringify({file:args[2],...secrets}));break;
      default:process.exit(3);
    }
  `,
  );
  return {
    read,
    path,
    run: (scenario, input = "CREATE\n") =>
      spawnSync(
        process.execPath,
        [
          "--import",
          "./mock.mjs",
          "setup.mjs",
          ...(scenario.startsWith("update") ? ["--update"] : []),
        ],
        {
          cwd: dir,
          encoding: "utf8",
          input,
          timeout: 12000,
          env: { ...process.env, SCENARIO: scenario },
        },
      ),
  };
}
for (const scenario of ["existing", "offline", "cancel"])
  test("No creation on " + scenario, (t) => {
    const { run, path } = sandbox(t);
    const r = run(scenario, scenario === "cancel" ? "CANCEL\n" : "CREATE\n");
    assert.equal(r.status, scenario === "offline" ? 1 : 0);
    if (scenario === "existing")
      assert.match(r.stdout, /Found a FINMAP Worker/);
    assert(!existsSync(path("created")));
    assert(!existsSync(path("wrangler.toml")));
  });
test("New deployment passes only the site to the phone, protects keys and refuses a rerun", (t) => {
  const { read, run } = sandbox(t);
  const r = run("new");
  assert.equal(r.status, 0);
  const code = r.stdout.match(/: ([a-f0-9-]{29})\n/)[1];
  const receipt = JSON.parse(read("receipt"));
  assert.equal(
    createHash("sha256").update(code).digest("base64url"),
    receipt.SETUP_HASH,
  );
  assert.equal(Buffer.from(receipt.DATA_KEY, "base64url").length, 32);
  assert(!existsSync(receipt.file));
  assert.equal(
    read("Continue on iPhone.html"),
    "QR https://" + read("created") + ".test.workers.dev",
  );
  assert(!read(".owner-backup.json").includes(receipt.DATA_KEY));
  assert.equal(run("new").status, 1);
});
for (const scenario of [
  "update",
  "update-wrong",
  "update-other",
  "update-nokey",
  "update-none",
  "update-nobackup",
  "update-cancel",
]) {
  test("Owner upgrade safeguards • " + scenario, (t) => {
    const { run, read, path } = sandbox(t);
    const r = run(
      scenario,
      scenario === "update-cancel" ? "CREATE\n" : "UPDATE finmap\n",
    );
    assert.equal(
      r.status,
      ["update", "update-cancel"].includes(scenario) ? 0 : 1,
      r.stderr,
    );
    assert.doesNotMatch(
      read("calls"),
      /d1 (create|execute|delete)|secrets-file|secret put|restore/,
    );
    assert(!existsSync(path(".owner-backup.json")));
    if (scenario === "update") {
      assert.match(read("calls"), /deploy --keep-vars/);
      assert.match(read("wrangler.toml"), /database_name = "finmap-personal"/);
      assert.match(read("wrangler.toml"), /SHARED_UPDATES = "off"/);
      assert.equal(JSON.parse(read(".owner-recovery.json")).bookmark, "saved");
      assert.match(r.stdout, /Update verified/);
    } else assert.doesNotMatch(read("calls"), /deploy/);
  });
}
