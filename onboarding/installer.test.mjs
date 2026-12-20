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
  put("cloud/build.mjs", "");
  put("phone.template", "QR __FINMAP_SITE__");
  put(
    "mock.mjs",
    `
    Object.defineProperty(process,'platform',{value:'linux'});
    globalThis.fetch=async url=>{
      if(url.endsWith('/workers/subdomain'))return Response.json({result:{subdomain:'test'}});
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
      spawnSync(process.execPath, ["--import", "./mock.mjs", "setup.mjs"], {
        cwd: dir,
        encoding: "utf8",
        input,
        timeout: 12000,
        env: { ...process.env, SCENARIO: scenario },
      }),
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
