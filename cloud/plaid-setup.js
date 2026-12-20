// Served by the owner's Worker, outside the shared UI. No third-party scripts,
// URL parameters, local storage, analytics or credential read-back.
import { random } from "./store.js";
export function plaidSetup() {
  const nonce = random();
  return new Response(
    `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Set up Plaid · FINMAP</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f7f7fc;color:#26223f;font:16px/1.5 system-ui,sans-serif}
main{max-width:520px;margin:auto;padding:24px 16px}section{padding:clamp(16px,4vw,28px);background:white;border-radius:22px;border:1px solid #e7e4f4}
a{color:#5a32cc;font-weight:650}h1{font-size:28px;letter-spacing:-1px;margin:16px 0 0}
h2,label{display:block;font-size:16px;font-weight:700;margin:16px 0 5px}
p{font-size:15px;color:#58536e;margin:8px 0 18px}
input,button{width:100%;padding:13px;border:1px solid #c9c3df;border-radius:12px;font:inherit}
button{background:#643ada;color:white;border:0;cursor:pointer;margin-top:18px;font-weight:700}
button:disabled{opacity:.65}small{display:block;color:#5a5670;margin-top:16px}
#msg{color:#9f2946;margin-bottom:0}#msg:empty{display:none}.links{display:flex;gap:16px;flex-wrap:wrap}
</style></head>
<body><main><a href="/?connections">← Connections</a>
<h1>Set up Plaid</h1>
<p>One-time setup for this FINMAP site. Your bank login happens later.</p>
<section><h2>1. Open your Plaid developer account</h2>
<div class="links"><a target="_blank" rel="noreferrer" href="https://dashboard.plaid.com/">Sign in to Plaid ↗</a>
<a target="_blank" rel="noreferrer" href="https://dashboard.plaid.com/signup">Create account ↗</a></div>
<p>Request Trial access for Transactions if eligible. After approval, open <a target="_blank" rel="noreferrer" href="https://dashboard.plaid.com/developers/keys">Production keys ↗</a>.</p>
<h2>2. Authorize this site</h2>
<p>Plaid sign-in alone cannot authorize FINMAP. Paste your two Production values below. Never enter your bank password here.</p>
<form id="keys" autocomplete="off" method="post">
<label for="client">Client ID</label><input id="client" type="password" required maxlength="128" autocomplete="off" spellcheck="false">
<label for="key">Production secret</label><input id="key" type="password" required maxlength="128" autocomplete="off" spellcheck="false">
<small>Your Worker checks these values with Plaid and saves them encrypted in your private database. This check does not link a bank or use a Trial connection.</small>
<button disabled>Verify and save</button><p id="msg" role="status"></p>
</form></section></main>
<script nonce="${nonce}">
const form=document.querySelector("form"), button=form.querySelector("button"), msg=document.querySelector("#msg");
addEventListener("pagehide",()=>form.reset());
form.onsubmit=async(e)=>{
 e.preventDefault();
 if(button.disabled)return;
 button.disabled=true;msg.textContent="Checking with Plaid…";
 try{
 const res=await fetch("/api/configure-plaid",{method:"POST",headers:{"Content-Type":"application/json","X-FINMAP":"local"},credentials:"same-origin",redirect:"error",signal:AbortSignal.timeout(20000),body:JSON.stringify({client:document.querySelector("#client").value.trim(),secret:document.querySelector("#key").value.trim()})});
 const data=await res.json();
 if(res.ok&&data.ok){form.reset();location.replace("/?connections");return}
 msg.textContent=data.error||"Check the values and try again.";
 }catch{msg.textContent="Could not verify. Return to Connections to check setup before retrying."}
 button.disabled=false;
};
button.disabled=false;
</script></body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      },
    },
  );
}
