import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { checkIdToken, seal, unseal } from "../src/auth.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1" };
const LOGIN = "https://login.example";
const TENANT = "tenant-1";
const now = 1_800_000_000;

function token(claims: Record<string, unknown>, key = privateKey, kid = "k1") {
  const h = Buffer.from(JSON.stringify({ alg: "RS256", kid })).toString("base64url");
  const p = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${h}.${p}.${sign("RSA-SHA256", Buffer.from(`${h}.${p}`), key).toString("base64url")}`;
}
const good = { iss: `${LOGIN}/${TENANT}/v2.0`, tid: TENANT, aud: "app", exp: now + 600, nbf: now - 10, nonce: "n1", sub: "abc" };
const check = (t: string) => checkIdToken(t, { loginBase: LOGIN, tenant: TENANT, clientId: "app", nonce: "n1", keys: async (kid) => (kid === "k1" ? jwk : undefined), now: now * 1000 });

test("a sign-in from the school's tenant gives its sub", async () => {
  assert.deepEqual(await check(token(good)), { sub: "abc" });
});

test("everything else is refused", async () => {
  for (const [why, t] of [
    ["other tenant", token({ ...good, iss: `${LOGIN}/other/v2.0`, tid: "other" })],
    ["other app", token({ ...good, aud: "else" })],
    ["expired", token({ ...good, exp: now - 3600 })],
    ["other nonce", token({ ...good, nonce: "n2" })],
    ["forged signature", token(good, other.privateKey)],
    ["unknown key", token(good, privateKey, "k9")],
    ["garbage", "a.b"],
  ] as const) {
    assert.ok("error" in (await check(t)), why);
  }
});

test("sealed values come back only unchanged and in time", () => {
  const s = seal("secret", { s: "x" }, 60);
  assert.equal(unseal("secret", s)?.s, "x");
  assert.equal(unseal("other", s), null);
  assert.equal(unseal("secret", s.replace(/^./, "A")), null);
  assert.equal(unseal("secret", seal("secret", { s: "x" }, -1)), null);
});
