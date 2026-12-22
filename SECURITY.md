# How FINMAP protects your information

**Your Cloudflare account runs your copy of FINMAP.** The public repository contains software and example images. It gives the publisher, visitors and AI tools no built-in login to your site. A public URL is easy to discover. Protection comes from sign-in, server checks and who can deploy code.

## Where does my information go?

| Information | Where it goes | Who can use it |
| --- | --- | --- |
| Uploaded statements | Your browser reads the original file. Selected transactions go to your Worker when saved. | Your device and the app you install |
| Ledger, balances, pending activity, statement entries, planning preferences and scheduled events, bank tokens and saved Plaid settings | Your Worker encrypts these before saving them to your D1 database. Some installations use Worker secrets for Plaid instead. | Your Worker can decrypt them for you and for bank sync |
| Sign-in | Your authenticator manages the private passkey. D1 stores the public registration and session hashes. | The site verifies your passkey for its own address |
| Bank authorization | You approve it with Plaid and your bank. Your Worker contacts Plaid for transactions. | Your bank and Plaid process the information needed for this service |
| Updates | Your Worker can ask GitHub for public release details. It sends no account identifier, cookies, installed version, credentials or transactions. | GitHub sees normal network metadata. Visiting GitHub directly also exposes normal browser information. |

Cloudflare hosts the site and processes decrypted data. This is server-side encryption. It does **not** hide data from the running Worker, a compromised device, or someone who controls deployment. D1 also stores operational information such as record identifiers and timestamps. Do not give anyone access to your Cloudflare account, installation folder or deployment tokens.

## What stops a stranger?

- The first passkey needs a random setup code. After registration the site expects the original passkey. Never send someone that code or scan a sign-in request you did not start.
- The Worker checks the site address, sign-in and session before serving financial records. The browser uses a secure, HTTP-only session cookie. FINMAP attempts to lock after 15 minutes of inactivity. Server sessions expire after 12 hours. On a shared device, use Lock and confirm it worked while online.
- The app restricts scripts and browser data requests to your site. The Worker uses AES-256-GCM encryption with a key kept separately in Worker secrets. Bank access tokens are never included in normal dashboard responses.
- The publisher has no master password, central ledger, analytics account or remote support login. Public source helps people inspect the code. It cannot rule out defects, malicious releases or attacks that interrupt service.

## Before you install or update

1. Turn on two-factor authentication for Cloudflare, GitHub if used, your email and Plaid. Keep recovery codes offline. Protect devices with a screen lock and use a trusted computer.
2. Use [official releases](https://github.com/ValliappanRamanathan-dev/FINMAP-Public/releases). Avoid installers from messages, forks and advertisements. Compare the complete SHA-256 value with the release before opening the HTML.
   - Mac Terminal in Downloads — `shasum -a 256 FINMAP-Setup.html`
   - Windows PowerShell in Downloads — `Get-FileHash .\FINMAP-Setup.html -Algorithm SHA256`
3. A matching checksum detects a changed download. It does not prove the code is safe. Review changes or ask someone you trust. The installer uses npm and Cloudflare Wrangler with deployment permissions. A malicious installer or deployment could access data. Never turn off operating system protections to run it.
4. In version 2, software checks are manual by default. Optional daily checks run on opening the app. Only a version label is used. The app never runs code from the release response. Your phone refreshes from **your own site** after deployment. Owners using a separate deployment pipeline must secure that pipeline too.
5. For older sites, set SHARED_UPDATES to off in Cloudflare and in your local configuration, then upgrade using the latest wizard. Close old tabs. Version 2 removes the remote interface loader. Never use an old installer for a new site.
6. Save the setup code separately from .owner-backup.json. Keep exports encrypted outside the app. CSV exports contain plain text and cannot restore passkeys or bank connections.

## If something looks wrong

- Unexpected setup request or a different address? Stop. Check the original address in Cloudflare. Never create a replacement database or key as a troubleshooting step.
- Unexpected code change? Restrict Cloudflare access, review account members, tokens and deployments, and return to a reviewed, compatible release. Check the original database binding before reopening. Rolling back Worker code does not restore D1. Restoring D1 can erase recent transactions or restore old sessions. Get help before doing it.
- Exposed credential? Revoke or rotate it at the provider, update your own private settings, and review activity. Never replace DATA_KEY without a migration and a tested recovery plan. Contact your bank promptly for suspicious activity.
- To report a problem, use [private security reporting](https://github.com/ValliappanRamanathan-dev/FINMAP-Public/security/advisories/new) when available. Never put sensitive details in a public issue. Use synthetic examples and redact screenshots, logs, URLs, codes, bank details and tokens.

## For maintainers

Require strong authentication. Limit write access. Review changes to installer scripts, workflow files, dependencies and Worker code. Keep the public release pipeline separate from personal deployments. Give it no Cloudflare or Plaid secrets. Keep independent backups. Test with artificial data. Obtain an independent security assessment before relying on this project for sensitive use. No independent audit or guarantee of security is provided.
