// HTTP server: the board for everyone, sign-in with the school's Microsoft account, and linking a TypeGG name.
import { randomInt } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { authorizeUrl, checkIdToken, hmac, newNonce, seal, tenantKeys, unseal, type KeySource } from "./auth.ts";
import { board, PERIODS, refreshAll, refreshPlayer, SORTS, type PeriodId, type SortId } from "./board.ts";
import { loadConfig, type Config } from "./config.ts";
import { openDb, pendingOf, playerOf, unlink, type Db } from "./db.ts";
import { boardPage, layout, messagePage, minePage } from "./pages.ts";
import { fetchProfile, hasCode } from "./typegg.ts";

const SESSION = "rb_s";
const NONCE = "rb_n";
const CODE_HOURS = 24;

function cookies(req: IncomingMessage) {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function form(req: IncomingMessage) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 65_536) throw new Error("too large");
  }
  return new URLSearchParams(body);
}

/** A readable code without 0/O and 1/I, e.g. OATA-7KXP. */
function newCode() {
  const abc = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return `OATA-${Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("")}`;
}

export function makeApp(cfg: Config, db: Db, keys: KeySource) {
  const secure = cfg.publicUrl.startsWith("https://");
  const cookiePath = cfg.base || "/";
  const cookie = (name: string, value: string, maxAge: number, sameSite = "Lax") =>
    `${name}=${encodeURIComponent(value)}; Path=${cookiePath}; Max-Age=${maxAge}; HttpOnly; SameSite=${sameSite}${secure || sameSite === "None" ? "; Secure" : ""}`;
  let updated: number | null = null;

  const refresh = async () => {
    await refreshAll(db, cfg.typegg);
    updated = Date.now();
  };

  function subjectOf(req: IncomingMessage) {
    const s = unseal(cfg.secret, cookies(req)[SESSION]);
    return typeof s?.s === "string" ? s.s : null;
  }

  function send(res: ServerResponse, status: number, html: string, headers: Record<string, string | string[]> = {}) {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "same-origin", ...headers });
    res.end(html);
  }
  const page = (req: IncomingMessage, title: string, body: string) =>
    layout({ base: cfg.base, title, school: cfg.schoolName, signedIn: !!subjectOf(req), body });
  const go = (res: ServerResponse, path: string, headers: Record<string, string | string[]> = {}) => {
    res.writeHead(303, { location: `${cfg.base}${path}`, ...headers });
    res.end();
  };
  const mine = (res: ServerResponse, q: { msg?: string; err?: string }) => go(res, `/moj?${new URLSearchParams(q)}`);

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x");
    if (cfg.base && !url.pathname.startsWith(cfg.base)) return send(res, 404, "nenájdené");
    const path = url.pathname.slice(cfg.base.length) || "/";

    if (req.method === "GET" && path === "/") {
      const period = (url.searchParams.get("period") ?? "tyzden") as PeriodId;
      const sort = (url.searchParams.get("sort") ?? "best") as SortId;
      const cls = url.searchParams.get("trieda") ?? "";
      const o = { period: period in PERIODS ? period : "tyzden", sort: sort in SORTS ? sort : "best", cls: cfg.classes.includes(cls) ? cls : "" } as const;
      return send(res, 200, page(req, "Rebríček TypeGG", boardPage({ base: cfg.base, rows: board(db, o), classes: cfg.classes, updated, ...o })));
    }

    if (req.method === "GET" && path === "/prihlasit") {
      if (!cfg.clientId) return send(res, 503, page(req, "Prihlásenie", messagePage("Prihlásenie ešte nie je zapnuté.", cfg.base)));
      const nonce = newNonce();
      const state = seal(cfg.secret, { n: nonce }, 600);
      const to = authorizeUrl({ loginBase: cfg.loginBase, tenant: cfg.tenant, clientId: cfg.clientId, redirectUri: `${cfg.publicUrl}/auth`, nonce, state });
      // Microsoft posts back from its own site, so this cookie must be SameSite=None to come along.
      res.writeHead(302, { location: to, "set-cookie": cookie(NONCE, nonce, 600, "None") });
      return res.end();
    }

    if (req.method === "POST" && path === "/auth") {
      const f = await form(req);
      const state = unseal(cfg.secret, f.get("state") ?? "");
      const nonce = cookies(req)[NONCE];
      if (f.get("error")) return send(res, 400, page(req, "Prihlásenie", messagePage(`Prihlásenie zlyhalo: ${f.get("error_description") ?? f.get("error")}`, cfg.base)));
      if (!state || !nonce || state.n !== nonce) return send(res, 400, page(req, "Prihlásenie", messagePage("Prihlásenie vypršalo, skús to znova.", cfg.base)));
      const r = await checkIdToken(f.get("id_token") ?? "", { loginBase: cfg.loginBase, tenant: cfg.tenant, clientId: cfg.clientId, nonce, keys });
      if ("error" in r) return send(res, 403, page(req, "Prihlásenie", messagePage(`Prihlásiť sa dá len školským účtom (${r.error}).`, cfg.base)));
      return go(res, "/moj", { "set-cookie": [cookie(SESSION, seal(cfg.secret, { s: hmac(cfg.secret, `sub:${r.sub}`) }, 30 * 86_400), 30 * 86_400), cookie(NONCE, "", 0, "None")] });
    }

    if (req.method === "GET" && path === "/dev-login" && cfg.devLogin) {
      const as = url.searchParams.get("as") ?? "test";
      return go(res, "/moj", { "set-cookie": cookie(SESSION, seal(cfg.secret, { s: hmac(cfg.secret, `dev:${as}`) }, 86_400), 86_400) });
    }

    const subject = subjectOf(req);
    if (path === "/moj" && req.method === "GET") {
      if (!subject) return go(res, "/prihlasit");
      return send(res, 200, page(req, "Moja prezývka", minePage({ base: cfg.base, classes: cfg.classes, player: playerOf(db, subject), pending: pendingOf(db, subject), msg: url.searchParams.get("msg") ?? undefined, err: url.searchParams.get("err") ?? undefined })));
    }

    if (req.method !== "POST") return send(res, 404, page(req, "Nenájdené", messagePage("Táto stránka neexistuje.", cfg.base)));
    // Forms come only from this page: the session cookie is SameSite=Lax, and a foreign Origin is refused too.
    const origin = req.headers.origin;
    if (origin && origin !== new URL(cfg.publicUrl).origin) return send(res, 403, "zlý pôvod");
    if (path === "/odhlasit") return go(res, "/", { "set-cookie": cookie(SESSION, "", 0) });
    if (!subject) return go(res, "/prihlasit");
    const f = await form(req);

    if (path === "/zacat") {
      const name = (f.get("prezyvka") ?? "").trim();
      const cls = f.get("trieda") ?? "";
      if (!cfg.classes.includes(cls)) return mine(res, { err: "Vyber triedu zo zoznamu." });
      if (!/^[\w.-]{1,40}$/.test(name)) return mine(res, { err: "Prezývka môže mať len písmená, čísla, bodku, pomlčku a podčiarkovník." });
      const profile = await fetchProfile(cfg.typegg, name).catch(() => undefined);
      if (profile === undefined) return mine(res, { err: "TypeGG teraz neodpovedá, skús to o chvíľu." });
      if (!profile) return mine(res, { err: `Na TypeGG nie je hráč ${name}.` });
      const owner = db.prepare("SELECT subject FROM players WHERE user_id = ?").get(profile.userId) as { subject: string } | undefined;
      if (owner && owner.subject !== subject) return mine(res, { err: `${profile.username} už má overenú niekto iný.` });
      db.prepare("INSERT OR REPLACE INTO pending (subject, username, class, code, created) VALUES (?, ?, ?, ?, ?)").run(subject, profile.username, cls, newCode(), Date.now());
      return go(res, "/moj");
    }

    if (path === "/overit") {
      const p = pendingOf(db, subject);
      if (!p) return go(res, "/moj");
      if (Date.now() - p.created > CODE_HOURS * 3_600_000) {
        db.prepare("DELETE FROM pending WHERE subject = ?").run(subject);
        return mine(res, { err: "Kód vypršal, začni odznova." });
      }
      const profile = await fetchProfile(cfg.typegg, p.username).catch(() => undefined);
      if (profile === undefined) return mine(res, { err: "TypeGG teraz neodpovedá, skús to o chvíľu." });
      if (!profile || !hasCode(profile, p.code)) return mine(res, { err: `Kód ${p.code} na profile ${p.username} zatiaľ nevidíme. Ulož ho do Display name a skús znova.` });
      const owner = db.prepare("SELECT subject FROM players WHERE user_id = ?").get(profile.userId) as { subject: string } | undefined;
      if (owner && owner.subject !== subject) return mine(res, { err: `${profile.username} už má overenú niekto iný.` });
      // One school account has one name: linking a new one replaces the old one.
      unlink(db, subject);
      db.prepare("INSERT INTO players (subject, user_id, username, class, verified_at) VALUES (?, ?, ?, ?, ?)").run(subject, profile.userId, profile.username, p.class, Date.now());
      const player = playerOf(db, subject);
      if (player) refreshPlayer(db, cfg.typegg, player).catch((e: Error) => console.error(`first refresh: ${e.message}`));
      return mine(res, { msg: `Hotovo, ${profile.username} je v rebríčku. Výsledky sa doplnia o pár minút.` });
    }

    if (path === "/zrusit") {
      db.prepare("DELETE FROM pending WHERE subject = ?").run(subject);
      return go(res, "/moj");
    }
    if (path === "/trieda") {
      const cls = f.get("trieda") ?? "";
      if (!cfg.classes.includes(cls)) return mine(res, { err: "Vyber triedu zo zoznamu." });
      db.prepare("UPDATE players SET class = ? WHERE subject = ?").run(cls, subject);
      return mine(res, { msg: "Trieda zmenená." });
    }
    if (path === "/odpojit") {
      unlink(db, subject);
      return mine(res, { msg: "Prezývka je odpojená." });
    }
    return send(res, 404, page(req, "Nenájdené", messagePage("Táto stránka neexistuje.", cfg.base)));
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e: Error) => {
      console.error(e);
      if (!res.headersSent) send(res, 500, "chyba");
    });
  });
  return { server, refresh };
}

if (import.meta.main) {
  const cfg = loadConfig();
  if (cfg.devLogin && cfg.publicUrl.startsWith("https://")) throw new Error("DEV_LOGIN je len na skúšanie u seba, nie na verejnom serveri");
  const db = openDb(cfg.db);
  const { server, refresh } = makeApp(cfg, db, tenantKeys(cfg.loginBase, cfg.tenant));
  server.listen(cfg.port, cfg.host, () => console.log(`rebríček na http://${cfg.host}:${cfg.port}${cfg.base}/`));
  const loop = () => refresh().catch((e: Error) => console.error(e.message));
  loop();
  setInterval(loop, cfg.refreshMinutes * 60_000);
}
