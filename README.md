# FINMAP Built using CODEX

A single-owner finance app for iPhone and desktop. Track income, spending, transfers and bills in your own Cloudflare account. Review CSV and text-based PDF statements before saving. US bank sync through Plaid is optional.

**[Download the latest FINMAP Setup for Windows or Mac](https://github.com/ValliappanRamanathan-dev/FINMAP-Public/releases/latest/download/FINMAP-Setup.html)** · [Preview screenshots](#sample-data-preview-in-finmap) · [Installation help](onboarding/HELP.txt)

Open **FINMAP-Setup.html** in your desktop browser. The wizard guides you through Cloudflare setup, iPhone passkey sign-in and optional Plaid setup in **Connections**. This link always downloads the [latest published installer](https://github.com/ValliappanRamanathan-dev/FINMAP-Public/releases/latest). GitHub’s **Code → Download ZIP** is for developers who want the source code.

<a id="preview-finmap"></a>

## Sample data Preview in FINMAP

Explore the iPhone and desktop layouts with sample data. Select a screenshot to see it at full size.

<p align="center">
  <a href="docs/screenshots/Trialoverview.png"><img src="docs/screenshots/Trialoverview.png" width="24%" alt="Overview — Monthly income, expenses, savings and a six-month cash flow chart"></a>
  <a href="docs/screenshots/activity.png"><img src="docs/screenshots/activity.png" width="24%" alt="Transactions — Searchable transactions with categories and amounts"></a>
  <a href="docs/screenshots/bills.png"><img src="docs/screenshots/bills.png" width="24%" alt="Bills — Monthly housing, utilities and subscription payments"></a>
  <a href="docs/screenshots/review.png"><img src="docs/screenshots/review.png" width="24%" alt="Statement review — Review and categorize imported transactions before saving"></a>
</p>

[Overview](docs/screenshots/Trialoverview.png) · [Transactions](docs/screenshots/activity.png) · [Bills](docs/screenshots/bills.png) · [Statement review](docs/screenshots/review.png)

[![FINMAP desktop dashboard with cash flow, spending by category and recent transactions](docs/screenshots/desktop.png)](docs/screenshots/desktop.png)

## Start here

1. Save the HTML file and open it in your desktop browser. Already using FINMAP? Choose the existing site option and use your exact site address. A Cloudflare or Plaid login alone does not mean you have a site.
2. For a new site, follow the wizard to create or sign in to Cloudflare. Choose Workers Free, set a workers.dev subdomain and enable two-factor authentication. Install Node.js 24 with npm. The wizard extracts an installation kit for your computer.
3. Review the installation scripts. Extract the ZIP and run the Mac or Windows launcher. Confirm your Cloudflare account before typing CREATE. Save the one-time setup code privately and secure the installation folder and encrypted key backup. Keep the laptop on until installation finishes.
4. Scan the address QR code on your iPhone. In Safari, use Share → Add to Home Screen, then open FINMAP and enroll your passkey using the setup code. Keep your address bookmarked. Cloudflare runs the site while your computer is off.
5. Start with statements or follow the wizard to request Plaid Transactions access. Plaid decides eligibility. Use **Connections → Set up Plaid** on your own FINMAP site. Sign in or register with Plaid. Copy your Production Client ID and secret once into FINMAP and choose **Verify and save**. Existing configured sites skip this step. Then choose **Connect a bank → Continue to Plaid**. Check your plan before connecting. [Plaid Trial](https://support.plaid.com/hc/en-us/articles/39994173227159-What-is-the-Plaid-Trial-plan) counts ten lifetime connections, including duplicates and removed connections. One connection can contain several accounts.

Review imported amounts and avoid overlapping imports. Cloudflare and Plaid have separate limits and terms. This project does not enroll you in a paid plan.

### Two QR codes

The setup wizard’s code opens your site on iPhone. A QR after choosing Unlock on a computer lets your phone sign in on that computer. For a stalled connection, enable Bluetooth on both devices, hold them nearby and scan a fresh code. To sign in on iPhone, open your FINMAP address in Safari.

### Plaid setup and updates

This feature needs the 1.2 Worker. The setup form is served directly by your own Worker after authentication. It verifies the two values with Plaid and encrypts them in your D1 database using the existing Worker key. Existing Worker secrets take precedence. Never share your credentials. The bank authorization screen belongs to Plaid or your bank. If the automatic return is interrupted, open Connections and select Check connection before trying a new link.

For an older public installation, retain your configured folder and secure a backup. From a trusted copy of the 1.2 release, replace only the cloud, docs and vendor directories, index.html, icons, manifest and package files in the original installation folder. Keep wrangler.toml, the same Worker URL, DB binding, secrets and recovery files. Verify the account and run `npm ci`, `npm run build` and `npx wrangler deploy --keep-vars`. Do not rerun new-site setup.

## Who controls what?

| Component | Owner | What it does |
| --- | --- | --- |
| Public GitHub Pages site | Publisher | Distributes the interface code and setup instructions. No FINMAP sign-in here. |
| Cloudflare Worker | You | Serves the app at your address, checks your passkey and runs the API and optional bank sync. |
| Cloudflare D1 | You | Holds encrypted ledger and bank records, passkey registration and session metadata. Your Worker holds the encryption key. |
| iPhone | You | Opens your own site and authenticates with a passkey. |

**Only install if you trust the publisher.** Your Worker requests a public code bundle without forwarding your cookies or ledger. The interface runs on your own site and can read and modify information available to your signed-in session. The publisher can change this code. Cloudflare hosts the backend and can process decrypted data. This app has no independent security audit.

## Updates

GitHub Pages builds the interface from `main` in `/docs`. Each successful build gets a release ID from the commit. Your Worker checks the bundle format and uses its packaged interface if the feed is unavailable. FINMAP checks on resume and every five minutes while open. Refresh waits for an idle app. Allow time for publishing and caching.

On iPhone, open **Files → Cloud storage** to see the interface and release ID. On desktop, open **Statements**. When using the shared interface, the last twelve characters identify the published Git commit. A device can temporarily show the previous version while caching or editing. Opening the setup wizard again does not install updates.

To disable shared updates, set `SHARED_UPDATES` to `off` in your Worker settings and local wrangler.toml, then reopen your site. This uses your packaged copy. Existing owners control backend upgrades, passkey code and database migrations. Standalone installations keep their existing update method. Never run new-site setup over an existing installation.

Keep secrets, backups, statements, exports and your configured folder private. Do not put financial or personal information in public issues. See [installation help](onboarding/HELP.txt) for recovery precautions.

## Automatic installer releases

Each push to `main` starts the [installer workflow](https://github.com/ValliappanRamanathan-dev/FINMAP-Public/actions/workflows/installer.yml). GitHub Actions runs the tests, builds the generic wizard, checks its contents and tests a clean extraction. Only a passing build for the current branch tip can publish. The permanent download link serves the last successful release while a new one builds or if a check fails.

Open **Setup help** in the file to see the version and the first twelve characters of its source commit. Each release includes a SHA-256 checksum. Download the file again to get a newer copy. Previously downloaded HTML files stay unchanged.

Maintainers can rerun the workflow on `main` from Actions. The publish job uses GitHub’s temporary repository token. No Cloudflare or Plaid credentials are required. Keep the filename `FINMAP-Setup.html` and update package.json, package-lock.json and docs/_config.yml together when changing the version.

## Local development

Use Node.js 24 and Python 3. Run `npm ci`, `npm test`, then `npm run build`. Run `npm run wizard` to create the generic HTML file in onboarding/dist. Build only from clean source. Run `python3 onboarding/verify-release.py` to check the embedded installation kit. No Cloudflare or Plaid account is needed for these tests.
