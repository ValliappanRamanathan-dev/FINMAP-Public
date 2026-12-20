import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { Buffer } from "node:buffer";
import { hash, random, seal, unseal, check } from "./store.js";
const cookieName = "__Host-finmap";
const lifetime = 12 * 3600;
export const cookies = (value, seconds = lifetime) => ({
  "Set-Cookie":
    cookieName +
    "=" +
    value +
    "; HttpOnly; Secure; Path=/; SameSite=Strict; Max-Age=" +
    seconds,
});
export async function getSession(request, env) {
  const id = request.headers
    .get("cookie")
    ?.split(/; */)
    .find((x) => x.startsWith(cookieName + "="))
    ?.split("=")[1];
  if (!id) return null;
  const digest = await hash(id);
  return (
    await env.DB.prepare(
      "SELECT digest FROM sessions WHERE digest=? AND expires>?",
    )
      .bind(digest, Date.now())
      .first()
  )?.digest;
}
export async function auth(env, path, body, reply) {
  const row = await env.DB.prepare(
    "SELECT credential FROM owner WHERE id=1",
  ).first();
  const owner = row && JSON.parse(row.credential);
  const rpID = new URL(env.SITE).hostname;
  if (path === "options") {
    if (!owner) {
      if (!body.code) return reply({ setup: true });
      check(
        env.SETUP_HASH && (await hash(body.code)) === env.SETUP_HASH,
        "Check the setup code on your computer.",
      );
    }
    const options = owner
      ? await generateAuthenticationOptions({
          rpID,
          userVerification: "required",
          allowCredentials: [{ id: owner.id }],
        })
      : await generateRegistrationOptions({
          rpName: "FINMAP",
          rpID,
          userName: "FINMAP owner",
          attestationType: "none",
          supportedAlgorithmIDs: [-7, -257],
          authenticatorSelection: {
            residentKey: "required",
            userVerification: "required",
          },
        });
    const ticket = await seal(env, "challenge", {
      challenge: options.challenge,
      created: Date.now(),
      owner: owner?.id || null,
    });
    return reply({ options, ticket, register: !owner });
  }
  let t;
  try {
    t = await unseal(env, "challenge", body.ticket);
  } catch {
    check(false);
  }
  check(
    t.owner === (owner?.id || null) && Date.now() - t.created < 180000,
    "Sign-in expired. Try again.",
  );
  const params = {
    response: body.response,
    expectedOrigin: env.SITE,
    expectedRPID: rpID,
    expectedChallenge: t.challenge,
    requireUserVerification: true,
  };
  let result;
  try {
    result = owner
      ? await verifyAuthenticationResponse({
          ...params,
          credential: {
            ...owner,
            publicKey: Buffer.from(owner.publicKey, "base64url"),
          },
        })
      : await verifyRegistrationResponse(params);
  } catch {
    check(false, "Passkey verification failed.");
  }
  check(result.verified);
  if (!owner) {
    const { id, publicKey, counter } = result.registrationInfo.credential;
    const inserted = await env.DB.prepare(
      "INSERT OR IGNORE INTO owner VALUES(1,?)",
    )
      .bind(
        JSON.stringify({
          id,
          publicKey: Buffer.from(publicKey).toString("base64url"),
          counter,
        }),
      )
      .run();
    check(inserted.meta.changes === 1);
  } else {
    check(body.response.id === owner.id);
    const counter = result.authenticationInfo.newCounter;
    if (counter > owner.counter)
      await env.DB.prepare(
        "UPDATE owner SET credential=? WHERE id=1 AND credential=?",
      )
        .bind(JSON.stringify({ ...owner, counter }), row.credential)
        .run();
  }
  const session = random();
  const saved = await env.DB.prepare(
    "INSERT OR IGNORE INTO sessions VALUES(?,?,?)",
  )
    .bind(await hash(session), t.challenge, Date.now() + 1000 * lifetime)
    .run();
  check(saved.meta.changes === 1);
  return reply({ ok: true }, 200, cookies(session));
}
