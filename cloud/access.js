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
  own = payload.value.rows;
  edits = payload.value.overrides;
  demo = false;
  testing = false;
  month =
    own
      .map((r) => r.date.slice(0, 7))
      .sort()
      .pop() || now;
  await bankAction("status", null, true);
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
  lastActivity = Date.now();
}
window.finmapCloud = {
  overrides: () => ({ ...edits }),
  async save(rows, overrides = edits) {
    if (saving) throw Error("Another save is in progress. Try again.");
    saving = true;
    try {
      const saved = await api("save", { rev, rows, overrides });
      rev = saved.rev;
      edits = overrides;
    } finally {
      saving = false;
    }
  },
  async lock() {
    locking = true;
    root.classList.add("locked");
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
    dialog: dialog.open,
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
