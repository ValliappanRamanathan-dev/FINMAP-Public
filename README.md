# FINMAP

**[Read the security and privacy guide](SECURITY.md)** · [Update an existing site](#updates)

A single-owner finance app for iPhone and desktop. Track income, spending, transfers and bills in your own Cloudflare account. Review CSV and text-based PDF statements before saving. US bank sync through Plaid is optional.

**[Download the latest FINMAP Setup for Windows or Mac](https://github.com/ValliappanRamanathan-dev/FINMAP-Public/releases/latest/download/FINMAP-Setup.html)** · [Preview screenshots](#sample-data-preview-in-finmap) · [Installation help](onboarding/HELP.txt)

Open **FINMAP-Setup.html** in your desktop browser. The wizard guides you through Cloudflare setup, iPhone passkey sign-in and optional Plaid setup in **Connections**. This link always downloads the [latest published installer](https://github.com/ValliappanRamanathan-dev/FINMAP-Public/releases/latest). GitHub’s **Code → Download ZIP** is for developers who want the source code.

## Balances, payoff and recurring scenarios

**Accounts → Account balance history** plots daily observed USD balances for linked checking, savings and credit cards. Choose an individual account or tracked cash less card balances. Each successful existing balance sync supplies at most one closing observation per account per UTC date. A cached observation may be available immediately. Missing days appear as gaps. Charts offer 7, 14, 30 and 90 days, quarter to date, one year, three years and all available history.

**Accounts → Compare debt payments** estimates interest and payoff time for a fixed balance, APR and monthly payment, with an optional extra monthly payment. **Insights → Cash plan → Recurring what if** compares baseline cash with saving or spending a fixed amount weekly, every two weeks or monthly. Save a scenario to reopen it on your own site.

Tap underlined expense totals on Home, Insights, weekly reviews, budgets or account cards to see the purchases, refunds, dates, accounts and categories included. In **Insights → Trends**, change the chart range or tap an individual bar. These tools use existing transaction and cached balance access.

## Weekly spending review

Open **Home → Weekly spending review** or **Insights → Review**. Compare net posted spending with the same number of days one week earlier. The budget closest to its weekly target appears first. Expand category activity to review purchases and refunds, or preview another purchase.

Subscription changes compare the two latest posted charges in each detected subscription stream. The yearly difference assumes the new price repeats at the observed frequency. Review the dates and account before treating a change as permanent.

Add up to four spending tags from the review or **Activity**. Weekly tag totals include the full purchase in each assigned tag. **Items to check** includes recent uncategorized or large purchases, subscription increases and low reported cash balances. Set your own thresholds, mark items reviewed, or restore them. Notes and review preferences stay encrypted in your installation. All four features use existing posted data.

## Weekly budgets and statement checks

In **Insights → Budgets**, choose a category and monthly limit. Each seven-day period starting on the first of the month shares the remaining budget according to its length. Posted spending and refunds update this week’s allowance. Home and Budgets show in-app alerts near or over the weekly target.

Use **What if I spend this?** to preview a cash or card purchase against the category and 30-day cash plan. **Insights → Trends** compares monthly net spending, credits, purchase counts and average purchase amounts across 3, 6 or 12 months. The current month compares the same days in each period.

Open **Accounts → Check statement** for a linked card or **Menu → Files → Check statement** for an imported credit card ledger. Choose one activity source and enter opening and closing balances and cycle dates. Review the difference and save the cycle to recheck it later. Saved settings are encrypted in your own database. Calculations use existing posted USD activity.

## Find your way around FINMAP

On iPhone, the bottom bar has **Home**, **Insights**, **Accounts**, **Activity** and **Menu**. Open **Menu** for **Bills**, **Moves** (transfers), **Files** (statements, exports and updates) or **Connections**. On a laptop these pages are in the sidebar.

Tap **ⓘ** beside a figure to see the calculation for the selected period. Home shows the monthly ledger. Insights uses posted activity through today. Under **Insights → Cash plan**, choose 7, 30 or 90 days. Safe to spend sets aside planned costs and reserves and excludes future pay. Projected cash includes expected pay and dated cash movements. Both estimates depend on complete balances and bills.

<a id="preview-finmap"></a>

## Sample data Preview in FINMAP

Explore the iPhone and desktop layouts with sample data. Select a screenshot to see it at full size.

<p align="center">
  <a href="docs/screenshots/balance-history.png"><img src="docs/screenshots/balance-history.png" width="24%" alt="Observed bank and card balances over time"></a>
  <a href="docs/screenshots/debt-payoff.png"><img src="docs/screenshots/debt-payoff.png" width="24%" alt="Payoff month and interest for two monthly payment amounts"></a>
  <a href="docs/screenshots/recurring-scenario.png"><img src="docs/screenshots/recurring-scenario.png" width="24%" alt="Baseline cash compared with spending less every week"></a>
  <a href="docs/screenshots/expense-breakdown.png"><img src="docs/screenshots/expense-breakdown.png" width="24%" alt="Monthly expenses reconciled to purchases and a refund"></a>
</p>

[Expense chart on iPhone](docs/screenshots/expense-history.png) · [Weekly review](docs/screenshots/weekly-review.png) · [Subscription changes](docs/screenshots/subscription-changes.png) · [Home](docs/screenshots/overview.png)

[![Desktop expense chart with selectable range and monthly comparisons](docs/screenshots/expense-history-desktop.png)](docs/screenshots/expense-history-desktop.png)

## Start here

1. Save the HTML file and open it in your desktop browser. Already using FINMAP? Choose the existing site option and use your exact site address. A Cloudflare or Plaid login alone does not mean you have a site.
2. For a new site, follow the wizard to create or sign in to Cloudflare. Choose Workers Free, set a workers.dev subdomain and enable two-factor authentication. Install Node.js 24 with npm. The wizard extracts an installation kit for your computer.
3. Review the installation scripts. Extract the ZIP and run the Mac or Windows launcher. Confirm your Cloudflare account before typing CREATE. Save the one-time setup code privately and secure the installation folder and encrypted key backup. Keep the laptop on until installation finishes.
4. Scan the address QR code on your iPhone. In Safari, use Share → Add to Home Screen, then open FINMAP and enroll your passkey using the setup code. Keep your address bookmarked. Cloudflare runs the site while your computer is off.
5. Start with statements or follow the wizard to request Plaid Transactions access. Plaid decides eligibility. Use **Connections → Set up Plaid** on your own FINMAP site. Sign in or register with Plaid. Copy your Production Client ID and secret once into FINMAP and choose **Verify and save**. Existing configured sites skip this step. Then choose **Connect a bank → Continue to Plaid**. Check your plan before connecting. [Plaid Trial](https://support.plaid.com/hc/en-us/articles/39994173227159-What-is-the-Plaid-Trial-plan) counts ten lifetime connections, including duplicates and removed connections. One connection can contain several accounts.

Review imported amounts and avoid overlapping imports. Cloudflare and Plaid have separate limits and terms. This project does not enroll you in a paid plan.

### Insights

Open **Insights** in the Cloudflare app. Calculations run on your device using existing posted activity. There are no additional Plaid products or analytics services.

- **Spending** compares the selected month with up to three earlier months with activity. For the current month it uses matching days. Review possible duplicate charges before making corrections. Select a money flow category to see its transactions. Surplus and shortfall balance the chart. Net credits appear on the source side.
- **Recurring** estimates subscriptions, bills and price changes from recent similar transactions on the same account. Two monthly bills or three regular weekly, fortnightly or monthly payments can qualify. Ignore a false match to remove it from projections. This does not cancel a subscription.
- **Cash plan** estimates safe-to-spend over 7, 30 or 90 days. Review linked cash or enter an override for this session, set a savings reserve and add dated one-time plans. Savings, planned events and ignored matches are saved separately in encrypted storage. Expected income only enters the forecast. Upcoming card charges are reserved but do not leave the bank until a payment is scheduled. Use Accounts to set actual card due dates and remaining balances.
- Select a calendar day for projected closing cash and events. These estimates can miss infrequent expenses and pending items. Check for duplicate plans, incomplete imports and stale balances. Confirm payments directly with the issuer.
- **Last successful bank refresh** shows Plaid’s transaction update in local time for each institution, separately from the FINMAP sync. Missing timestamps are labeled unavailable.

### Accounts & Balances

[Preview the dashboard with sample data](docs/screenshots/accounts.png)

Open **Accounts → Sync now**. No reconnection is necessary. The dashboard shows linked USD accounts. Current outstanding is the cached balance on a card. Posted spending covers a month or your selected statement period. Pending items are separate. A dash means the bank has not provided that value.

- **Bills to pay** also appears in Bills. If your card has no statement information, select **Set bill**. Enter the exact statement dates, balance, due date and amount still to pay. Update that amount yourself after payments. Zero means paid. Saving a statement replaces the last manual cycle. It does not initiate a payment or create an expense. Verify payment details with the issuer.
- **Card billing cycle** uses dates you enter or consecutive bank statement closing dates when available. A partial import can omit earlier charges. Posted activity includes payments for reference. Spending excludes transfers. Internal moves and identifiable card payments go to **Moves** (Transfers on desktop), even if both entries have negative amounts. Check ambiguous descriptions and change the category to Transfers on both sides if necessary.
- **Sync status** shows when Plaid last refreshed transactions and when FINMAP retrieved them. During initial import FINMAP checks again while open, backing off to five minutes. Scheduled sync continues every six hours. History complete means Plaid finished the requested pull, usually up to 90 days for a new link. It does not guarantee every transaction is available. Pending items depend on the institution.
- FINMAP uses [cached balances](https://plaid.com/docs/api/accounts/), existing Transactions access and Item status. It does not force paid refreshes or add products. It requests [Liabilities](https://plaid.com/docs/liabilities/) details only for existing subscriptions. Other connections use manual bills. [Review Plaid billing](https://plaid.com/docs/account/billing/) before switching plans.

### Choose your categories

[Preview the category editor on iPhone](docs/screenshots/categories.png)

In **Home → Spending by category** or **Activity** (Transactions on desktop), select **Categories → New category**. Enter a name, choose Expense, Bill or Income, pick an icon and color, then save. You can also choose **＋ New category** in the category list while reviewing a statement or editing a manual or bank transaction.

- Bills appear in spending and the Bills view. Income adds to earnings. Keep using Transfers for internal moves and credit card payments.
- Each installation includes 24 categories. You can add up to 100 of your own. Choose from 54 icons and 10 colors. Your choices are saved with your encrypted ledger on your own Cloudflare site. A CSV export contains names only.
- Select one of your categories to edit it. Once assigned, its name and type are locked to preserve your reports. You can change its icon and color. Reassign its transactions before deleting it.
- New automatic suggestions may change the display of bank transactions without manual overrides. Manual bank overrides take priority. Recognized card payments in old generic statement categories can move to Transfers.

### Two QR codes

The setup wizard’s code opens your site on iPhone. A QR after choosing Unlock on a computer lets your phone sign in on that computer. For a stalled connection, enable Bluetooth on both devices, hold them nearby and scan a fresh code. To sign in on iPhone, open your FINMAP address in Safari.

### Plaid setup and updates

Plaid setup requires Worker 1.2 or later. The setup form is served directly by your own Worker after authentication. It verifies the two values with Plaid and encrypts them in your D1 database using the existing Worker key. Existing Worker secrets take precedence. Never share your credentials. The bank authorization screen belongs to Plaid or your bank. If the automatic return is interrupted, open Connections and select Check connection before trying a new link.

## Who controls what?

| Component | Owner | Purpose |
| --- | --- | --- |
| GitHub Releases and Pages | Publisher | Setup package, version information and instructions |
| Cloudflare Worker | You | Installed interface, passkey verification, API and optional bank sync |
| Cloudflare D1 | You | Encrypted ledger and bank records, public passkey registration and session metadata |
| iPhone | You | Opens your site and uses your passkey |

## Updates

**Choose Update existing FINMAP in the latest setup.** Use existing site simply opens your site. New site is for first-time setup only.

1. Finish edits, check your passkey and keep your original folder and backups. For versions before 2.0, turn off SHARED_UPDATES in Cloudflare and your local wrangler.toml. Close older tabs. Older Workers fall back to their packaged interface when the old feed is unavailable. Upgrade to remove the loader permanently.
2. [Verify the download](SECURITY.md#before-you-install-or-update). Extract the update ZIP into a fresh folder on Mac or Windows. Install Node.js 24 with npm. Launch **Update on Mac.command** or **Update on Windows.cmd**.
3. Sign in to your own Cloudflare account. Verify your exact site and database, then type the UPDATE phrase shown. No GitHub account, new setup code or bank reconnection is required.
4. Keep the new folder private. The updater records the previous Worker version and a time-limited D1 recovery bookmark in .owner-recovery.json. It deploys the packaged interface and backend together, then checks the bindings and live version. This release runs no database migration. Standard single-site installations only. If checks fail, use **Repair & recovery** and [installation help](onboarding/HELP.txt).
5. Reopen the existing iPhone icon. Check Menu → Files → Software updates (Statements on desktop), transactions and Connections. FINMAP checks your own installed version on return and every five minutes while visible. It waits during edits or bank linking. On that screen you can check GitHub manually or opt into a daily check on launch. Declining an update keeps the installed version. External providers can change requirements.

The public project cannot deploy into your account. If you connected a separate Git deployment service, review its permissions and branches. Read [how security works](SECURITY.md) before trusting any software with financial information.

## Automatic installer releases

Each push to `main` starts the [installer workflow](https://github.com/ValliappanRamanathan-dev/FINMAP-Public/actions/workflows/installer.yml). GitHub Actions runs the tests, builds the generic wizard, checks its contents and tests a clean extraction. Only a passing build for the current branch tip can publish. The permanent download link serves the last successful release while a new one builds or if a check fails.

Open **Setup help** in the file to see the version and the first twelve characters of its source commit. Each release includes a SHA-256 checksum. Download the file again to get a newer copy. Previously downloaded HTML files stay unchanged.

Maintainers can rerun the workflow on `main` from Actions. The publish job uses GitHub’s temporary repository token. No Cloudflare or Plaid credentials are required. Keep the filename `FINMAP-Setup.html` and update package.json, package-lock.json and docs/_config.yml together when changing the version.

## Local development

Use Node.js 24 and Python 3. Run `npm ci`, `npm test`, then `npm run build`. Run `npm run wizard` to create the generic HTML file in onboarding/dist. Build only from clean source. Run `python3 onboarding/verify-release.py` to check the embedded installation kit. No Cloudflare or Plaid account is needed for these tests.
