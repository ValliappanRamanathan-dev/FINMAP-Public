import { canReload, watchRelease } from "./updates.js";
import {
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
const root = document.documentElement;
let code = new URLSearchParams(location.hash.slice(1)).get("setup");
const destination = new URLSearchParams(location.search).get("connections");
if (location.hash || location.search)
  history.replaceState(null, "", location.pathname);
let authBusy = true,
  locking = false,
  rev = 0,
  edits = {},
  saving = false,
  lastActivity = Date.now();
const panel = document.createElement("div");
panel.id = "entry";
document.body.append(panel);
function gate(setup = false, message = "") {
  panel.innerHTML = `<section><img src="touch.png" width="75" height="75" alt=""><h1>FINMAP</h1><h2>${setup ? "Set up your passkey" : "Your personal finances"}</h2><p>${setup ? "Use the one-time code from your computer to create your private passkey." : "Unlock with your passkey to see your accounts and transactions."}</p>${setup ? '<input id="setup" type="password" autocomplete="off" placeholder="One-time setup code" aria-label="One-time setup code">' : ""}<button class="primary" id="unlock">${icon("fingerprint")}${setup ? "Create passkey" : "Unlock FINMAP"}</button><p id="authNote" role="status"></p><small>FINMAP v${root.dataset.release} · Encrypted storage</small></section>`;
  if (setup && code) $("#setup").value = code;
  $("#authNote").textContent = message;
  lucide.createIcons();
  $("#unlock").onclick = async () => {
    const button = $("#unlock");
    button.disabled = true;
    authBusy = true;
    try {
      const challenge = await api("options", {
        code: $("#setup")?.value.trim(),
      });
      if (challenge.setup) return gate(true);
      const response = await (
        challenge.register ? startRegistration : startAuthentication
      )({ optionsJSON: challenge.options });
      await api("verify", { ticket: challenge.ticket, response });
      code = null;
      await load();
    } catch (e) {
      $("#authNote").textContent =
        e.name === "NotAllowedError"
          ? "Passkey prompt closed. Try again."
          : e.message;
      button.disabled = false;
    } finally {
      authBusy = false;
    }
  };
}
async function load() {
  const payload = await api("load");
  rev = payload.rev;
  loadCategories(payload.value.custom);
  own = payload.value.rows.map((r) =>
    cardPayment(r) && ["Other", "Income", "Bills"].includes(r.cat)
      ? { ...r, cat: "Transfers" }
      : r,
  );
  await weeklyReview.identify(own);
  edits = payload.value.overrides;
  demo = false;
  testing = false;
  month =
    own
      .map((r) => r.date.slice(0, 7))
      .sort()
      .pop() || now;
  await Promise.all([
    bankAction("status", null, true),
    insights.load(),
    spendingTools.load(),
    weeklyReview.load(),
  ]);
  if (bankRows.length)
    month =
      data()
        .map((r) => r.date.slice(0, 7))
        .sort()
        .pop() || now;
  go(destination !== null ? "Connections" : "Overview");
  if (destination === "return" && bank?.linking) await bankAction("finish");
  panel.replaceChildren();
  root.classList.remove("locked");
  try {
    const last = JSON.parse(
      localStorage.getItem("finmap-last-check") || "null",
    );
    if (window.finmapCloud.auto) {
      if (
        last?.current !== root.dataset.release ||
        Date.now() - last.at >= 86400000
      )
        window.finmapCloud.checkRelease();
      else if (
        last.version !== root.dataset.release &&
        /^\d+\.\d+\.\d+-[a-f0-9]{12}$/.test(last.version)
      )
        window.finmapCloud.notice =
          "Latest published version · v" + last.version;
    }
  } catch {}
  lastActivity = Date.now();
}
window.finmapCloud = {
  get auto() {
    return localStorage.getItem("finmap-release-check") === "yes";
  },
  set auto(enabled) {
    if (enabled) {
      localStorage.setItem("finmap-release-check", "yes");
      this.checkRelease();
    } else {
      localStorage.removeItem("finmap-release-check");
      localStorage.removeItem("finmap-last-check");
    }
  },
  notice: "",
  async checkRelease() {
    if (this.checking) return;
    this.checking = true;
    const show = (message) => {
      this.notice = message;
      const note = $("#release-note");
      if (note) note.textContent = message;
    };
    show("Checking GitHub…");
    try {
      const { version } = await api("release");
      const current = root.dataset.release;
      const available =
        version !== current &&
        version
          .split("-")[0]
          .localeCompare(current.split("-")[0], "en", { numeric: true }) >= 0;
      const msg = available
        ? "Release v" +
          version +
          " is available. Open Menu → Files → Software updates on iPhone or Statements on desktop."
        : "No newer release found.";
      show(msg);
      if (this.auto)
        localStorage.setItem(
          "finmap-last-check",
          JSON.stringify({ current, at: Date.now(), version }),
        );
      if (
        available &&
        !$("#release-note") &&
        !document.querySelector("#release-banner")
      ) {
        const banner = document.createElement("button");
        banner.id = "release-banner";
        banner.className = "link";
        banner.textContent = "Review FINMAP v" + version;
        banner.onclick = () => {
          banner.remove();
          go("Statements");
        };
        document.querySelector("main").prepend(banner);
      }
    } catch {
      show("Could not check GitHub. You can still use FINMAP.");
    } finally {
      this.checking = false;
    }
  },

  overrides: () => ({ ...edits }),
  async save(rows, overrides = edits, custom = customCategories) {
    if (saving) throw Error("Another save is in progress. Try again.");
    saving = true;
    try {
      const saved = await api("save", {
        rev,
        rows,
        overrides,
        custom,
        rowIds: true,
      });
      rev = saved.rev;
      edits = overrides;
    } finally {
      saving = false;
    }
  },
  async lock() {
    locking = true;
    root.classList.add("locked");
    document.querySelector("#category-panel")?.close();
    dialog.close();
    gate(false, "Locked");
    try {
      await api("logout");
      location.replace(location.pathname);
    } catch {
      gate(
        false,
        "Could not reach the server. Reconnect to finish locking this session.",
      );
      $("#unlock").textContent = "Retry lock";
      $("#unlock").onclick = () => window.finmapCloud.lock();
    }
  },
};
for (const event of ["pointerdown", "keydown", "touchstart"])
  addEventListener(event, () => (lastActivity = Date.now()), { passive: true });
function checkTimeout() {
  if (
    !root.classList.contains("locked") &&
    Date.now() - lastActivity > 15 * 60000
  )
    window.finmapCloud.lock();
}
setInterval(checkTimeout, 30000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkTimeout();
});
addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
async function boot() {
  const session = await api("session");
  if (session.active) return load();
  const info = await api("options");
  gate(!!info.setup);
}
boot()
  .catch((e) => gate(false, e.message))
  .finally(() => {
    authBusy = false;
  });
watchRelease(root.dataset.release, () =>
  canReload({
    hidden: document.hidden,
    saving,
    dialog: !!document.querySelector("dialog[open]"),
    auth: authBusy || locking,
    pairing: !!code || !!$("#setup"),
    bankBusy: busy,
    linking: !!bank?.linking || !!hosted,
    typing: document.activeElement?.matches(
      "input,select,textarea,[contenteditable]",
    ),
    recent: Date.now() - lastActivity < 5000,
  }),
);
