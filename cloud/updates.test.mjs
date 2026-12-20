import { test } from "node:test";
import assert from "node:assert/strict";
import { canReload, newRelease } from "./updates.js";

test("Refresh waits until editing, linking, sign-in and all other activity finish", () => {
  assert.equal(canReload({}), true);
  for (const key of [
    "hidden",
    "saving",
    "dialog",
    "auth",
    "pairing",
    "bankBusy",
    "linking",
    "typing",
    "recent",
  ])
    assert.equal(canReload({ [key]: true }), false, key);
});
test("Only a different valid FINMAP build triggers a refresh, including a rollback", () => {
  const current = "1.1.0-0123456789ab";
  for (const release of [
    null,
    {},
    { release: current, app: "FINMAP" },
    { app: "FINMAP", release: "bad" },
    { app: "OTHER", release: "1.2.0-123456789abc" },
  ])
    assert.equal(newRelease(current, release), false);
  for (const release of [
    "1.1.0-0123456789ac",
    "1.2.0-123456789abc",
    "1.0.0-123456789abc",
  ])
    assert.equal(newRelease(current, { app: "FINMAP", release }), true);
});
