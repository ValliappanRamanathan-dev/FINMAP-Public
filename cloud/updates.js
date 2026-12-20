// This module only reads public deployment metadata. Never store a draft or
// anything from an authenticated response in the update cache.
export function canReload(s) {
  return !(
    s.hidden ||
    s.saving ||
    s.dialog ||
    s.auth ||
    s.pairing ||
    s.bankBusy ||
    s.linking ||
    s.typing ||
    s.recent
  );
}

export function newRelease(current, next) {
  return (
    !!next &&
    next.app === "FINMAP" &&
    /^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{12}$/.test(next.release) &&
    current !== next.release
  );
}

export function watchRelease(current, safe) {
  let checking = false,
    retry,
    stopped = false;
  const marker = "finmap-refresh-at";
  function recentlyReloaded() {
    try {
      const age = Date.now() - Number(sessionStorage.getItem(marker));
      return age >= 0 && age < 60000;
    } catch {
      return false;
    }
  }
  async function check() {
    if (document.hidden || checking || stopped || recentlyReloaded()) return;
    clearTimeout(retry);
    checking = true;
    try {
      const options = {
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      };
      const response = await fetch("/version.json", options);
      if (!response.ok) return;
      const next = await response.json();
      if (!newRelease(current, next)) return;
      // An edit, passkey dialog or Plaid handoff may last several minutes.
      // Defer the update and revalidate the release when the app is idle.
      if (!safe()) {
        retry = setTimeout(check, 30000);
        return;
      }
      const home = await fetch("/", options);
      if (
        !home.ok ||
        !(await home.text()).includes('data-release="' + next.release + '"')
      )
        return;
      if (!safe()) {
        retry = setTimeout(check, 30000);
        return;
      }
      try {
        sessionStorage.setItem(marker, String(Date.now()));
      } catch {}
      stopped = true;
      location.reload();
    } catch {
      // Offline or interrupted. Leave this page intact until the next check.
    } finally {
      checking = false;
    }
  }
  document.addEventListener("visibilitychange", check);
  window.addEventListener("online", check);
  window.addEventListener("focus", check);
  window.addEventListener("pageshow", check);
  setInterval(check, 5 * 60000);
}
