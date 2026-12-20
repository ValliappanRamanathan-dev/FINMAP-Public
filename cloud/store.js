import { Buffer } from "node:buffer";
const encode = (data) => Buffer.from(data).toString("base64url");
const decode = (text) => Buffer.from(text, "base64url");
export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export const hash = async (s) =>
  encode(await crypto.subtle.digest("SHA-256", Buffer.from(s)));
export function check(test, message = "Access denied", status = 403) {
  if (!test) throw Object.assign(new Error(message), { status, safe: true });
}
async function key(env) {
  return crypto.subtle.importKey(
    "raw",
    decode(env.DATA_KEY),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(env, id, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: Buffer.from(id) },
    await key(env),
    Buffer.from(JSON.stringify(value)),
  );
  return encode(iv) + "." + encode(cipher);
}
export async function unseal(env, id, s) {
  const [iv, data] = s.split(".");
  const buf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(iv), additionalData: Buffer.from(id) },
    await key(env),
    decode(data),
  );
  return JSON.parse(Buffer.from(buf).toString());
}
export async function read(env, id, fallback = null) {
  const row = await env.DB.prepare("SELECT * FROM records WHERE id=?")
    .bind(id)
    .first();
  return row
    ? { rev: row.revision, value: await unseal(env, id, row.ciphertext) }
    : { rev: 0, value: fallback };
}
export async function write(env, id, rev, value) {
  const ciphertext = await seal(env, id, value);
  check(
    ciphertext.length < 1950000,
    "This ledger is full. Export a backup before adding more rows.",
    413,
  );
  const result = await (
    rev
      ? env.DB.prepare(
          "UPDATE records SET revision=revision+1,ciphertext=? WHERE id=? AND revision=?",
        ).bind(ciphertext, id, rev)
      : env.DB.prepare("INSERT OR IGNORE INTO records VALUES(?,1,?)").bind(
          id,
          ciphertext,
        )
  ).run();
  check(
    result.meta.changes === 1,
    "Data changed on another device. Reload before saving again.",
    409,
  );
  return rev + 1;
}
