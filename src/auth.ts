// Sign-in with the school's Microsoft account, without any secret to renew: the browser comes back with an
// id_token (response_mode=form_post), whose signature, issuer (the school's tenant), audience, time and nonce
// are checked here. The page keeps only HMAC(secret, sub); `sub` is already different for every app.
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify, type JsonWebKey } from "node:crypto";

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

export function hmac(secret: string, value: string) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

/** The stored subject of an EduPage sender: case and spacing of the name do not matter. */
export function edupageSubject(secret: string, sender: string) {
  return hmac(secret, `edupage:${sender.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase()}`);
}

function sameText(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** `payload.signature`, readable back only with the same secret and before `exp` (seconds). */
export function seal(secret: string, data: Record<string, unknown>, ttlSeconds: number) {
  const body = b64url(JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  return `${body}.${hmac(secret, body)}`;
}

export function unseal(secret: string, token: string | undefined) {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig || !sameText(sig, hmac(secret, body))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString()) as Record<string, unknown>;
    return typeof data.exp === "number" && data.exp > Date.now() / 1000 ? data : null;
  } catch {
    return null;
  }
}

export const newNonce = () => randomBytes(16).toString("base64url");

export function authorizeUrl(o: { loginBase: string; tenant: string; clientId: string; redirectUri: string; nonce: string; state: string }) {
  const q = new URLSearchParams({
    client_id: o.clientId,
    response_type: "id_token",
    response_mode: "form_post",
    redirect_uri: o.redirectUri,
    scope: "openid",
    nonce: o.nonce,
    state: o.state,
    prompt: "select_account",
  });
  return `${o.loginBase}/${o.tenant}/oauth2/v2.0/authorize?${q}`;
}

type Jwk = JsonWebKey & { kid?: string };
export type KeySource = (kid: string) => Promise<Jwk | undefined>;

/** Microsoft's signing keys for the tenant: kept a day, fetched again (at most once a minute) for an unknown kid. */
export function tenantKeys(loginBase: string, tenant: string): KeySource {
  let keys: Jwk[] = [];
  let at = 0;
  return async (kid) => {
    const stale = Date.now() - at > 86_400_000;
    if ((stale || !keys.some((k) => k.kid === kid)) && Date.now() - at > 60_000) {
      const res = await fetch(`${loginBase}/${tenant}/discovery/v2.0/keys`, { signal: AbortSignal.timeout(10_000) });
      if (res.ok) {
        keys = ((await res.json()) as { keys: Jwk[] }).keys;
        at = Date.now();
      }
    }
    return keys.find((k) => k.kid === kid);
  };
}

export type IdCheck = { loginBase: string; tenant: string; clientId: string; nonce: string; keys: KeySource; now?: number };

/** The token's `sub` when it is a valid sign-in to this app in the school's tenant, else the reason it is not. */
export async function checkIdToken(token: string, c: IdCheck): Promise<{ sub: string } | { error: string }> {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return { error: "token nemá tri časti" };
  let header: { alg?: string; kid?: string }, claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(h, "base64url").toString());
    claims = JSON.parse(Buffer.from(p, "base64url").toString());
  } catch {
    return { error: "token sa nedá prečítať" };
  }
  if (header.alg !== "RS256" || !header.kid) return { error: "nečakaný podpis" };
  const jwk = await c.keys(header.kid);
  if (!jwk) return { error: "neznámy kľúč" };
  const ok = verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"));
  if (!ok) return { error: "zlý podpis" };
  const now = (c.now ?? Date.now()) / 1000;
  if (claims.iss !== `${c.loginBase}/${c.tenant}/v2.0`) return { error: "účet nie je zo školy" };
  if (claims.tid !== undefined && claims.tid !== c.tenant) return { error: "účet nie je zo školy" };
  if (claims.aud !== c.clientId) return { error: "token pre inú appku" };
  if (typeof claims.exp !== "number" || claims.exp < now - 60) return { error: "token vypršal" };
  if (typeof claims.nbf === "number" && claims.nbf > now + 60) return { error: "token ešte neplatí" };
  if (typeof claims.nonce !== "string" || !sameText(claims.nonce, c.nonce)) return { error: "prihlásenie nepatrí tomuto oknu" };
  if (typeof claims.sub !== "string" || !claims.sub) return { error: "token bez používateľa" };
  return { sub: claims.sub };
}
