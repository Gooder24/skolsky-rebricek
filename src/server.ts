// HTTP server: the board for everyone, sign-in with the school's Microsoft account, and linking a TypeGG name.
import { randomInt } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { authorizeUrl, checkIdToken, edupageSubject, hmac, newNonce, seal, tenantKeys, unseal, type KeySource } from "./auth.ts";
import { board, PERIODS, refreshAll, refreshPlayer, SORTS, type PeriodId, type SortId } from "./board.ts";
import { loadConfig, type Config } from "./config.ts";
import { CODE_HOURS, dropExpired, linkPlayer, markSent, mayTake, openDb, ownerOf, pendingOf, playerOf, unlink, type Db, type Via } from "./db.ts";
import { readFileSync } from "node:fs";
import { addPage, boardHero, boardPage, layout, messagePage, minePage } from "./pages.ts";
import { fetchProfile, hasCode } from "./typegg.ts";

const SESSION = "rb_s";
const NONCE = "rb_n";

// The logo of OATA and the Outfit font (SIL OFL, public/OFL-Outfit.txt), served from here so the page loads nothing from elsewhere.
const STATIC: Record<string, { type: string; body: Buffer }> = Object.fromEntries(
  [["oata-logo.png", "image/png"], ["oata-icon-32x32.png", "image/png"], ["oata-icon-192x192.png", "image/png"], ["oata-icon-180x180.png", "image/png"], ["outfit-latin.woff2", "font/woff2"], ["outfit-latin-ext.woff2", "font/woff2"]].map(([name, type]) => [
    name,
    { type, body: readFileSync(new URL(`../public/${name}`, import.meta.url)) },
  ]),
);

function cookies(req: IncomingMessage) {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function readBody(req: IncomingMessage) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 65_536) throw new Error("too large");
  }
  return body;
}
const form = async (req: IncomingMessage) => new URLSearchParams(await readBody(req));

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
  /** A code no other waiting name has, so an EduPage message points at exactly one. */
  const uniqueCode = () => {
    for (;;) {
      const code = newCode();
      if (!db.prepare("SELECT 1 FROM pending WHERE code = ?").get(code)) return code;
    }
  };

  const refresh = async () => {
    dropExpired(db);
    await refreshAll(db, cfg.typegg);
    updated = Date.now();
  };

  // The session is a proven school account ({s}, with m: 1 when Microsoft proved it; no session from before m was kept
  // came from Microsoft, whose sign-in was not on yet) or, on the EduPage way before its
  // message came, a claim ({c}).
  function sessionOf(req: IncomingMessage) {
    return unseal(cfg.secret, cookies(req)[SESSION]);
  }
  function subjectOf(req: IncomingMessage) {
    const s = sessionOf(req);
    return typeof s?.s === "string" ? s.s : null;
  }
  /** Who owns a pending name: the school subject, or `claim:<id>` on the EduPage way. */
  function actorOf(req: IncomingMessage) {
    const s = sessionOf(req);
    if (typeof s?.s === "string") return { id: s.s, claim: false, via: (s.m === 1 ? "microsoft" : s.e === 1 ? "edupage" : "admin") as Via };
    if (typeof s?.c === "string") return { id: `claim:${s.c}`, claim: true, via: "edupage" as Via };
    return null;
  }
  const sessionCookie = (subject: string, via: Via) =>
    cookie(SESSION, seal(cfg.secret, { s: subject, ...(via === "microsoft" ? { m: 1 } : via === "edupage" ? { e: 1 } : {}) }, 30 * 86_400), 30 * 86_400);

  function send(res: ServerResponse, status: number, html: string, headers: Record<string, string | string[]> = {}) {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "same-origin", ...headers });
    res.end(html);
  }
  const page = (req: IncomingMessage, title: string, body: string, hero?: string) =>
    layout({ base: cfg.base, title, school: cfg.schoolName, schoolUrl: cfg.schoolUrl, signedIn: !!subjectOf(req), body, hero });
  const go = (res: ServerResponse, path: string, headers: Record<string, string | string[]> = {}) => {
    res.writeHead(303, { location: `${cfg.base}${path}`, ...headers });
    res.end();
  };
  const mine = (res: ServerResponse, q: { msg?: string; err?: string }) => go(res, `/moj?${new URLSearchParams(q)}`);

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x");
    if (cfg.base && url.pathname !== cfg.base && !url.pathname.startsWith(`${cfg.base}/`)) return send(res, 404, "nenájdené");
    const path = url.pathname.slice(cfg.base.length) || "/";

    const file = req.method === "GET" && path.startsWith("/s/") ? STATIC[path.slice(3)] : undefined;
    if (file) {
      res.writeHead(200, { "content-type": file.type, "cache-control": "public, max-age=604800" });
      return res.end(file.body);
    }

    if (req.method === "GET" && path === "/") {
      const period = (url.searchParams.get("period") ?? "tyzden") as PeriodId;
      const sort = (url.searchParams.get("sort") ?? "best") as SortId;
      const cls = url.searchParams.get("trieda") ?? "";
      const o = { period: period in PERIODS ? period : "tyzden", sort: sort in SORTS ? sort : "best", cls: cfg.classes.includes(cls) ? cls : "" } as const;
      return send(res, 200, page(req, "Rebríček v písaní", boardPage({ base: cfg.base, rows: board(db, o), classes: cfg.classes, updated, ...o }), boardHero({ base: cfg.base, microsoft: !!cfg.clientId, edupage: !!cfg.edupageToken, signedIn: !!subjectOf(req) })));
    }

    if (req.method === "GET" && path === "/pridat") {
      if (subjectOf(req)) return go(res, "/moj");
      return send(res, 200, page(req, "Nie si tu? Zaregistruj sa cez:", addPage({ base: cfg.base, microsoft: !!cfg.clientId, edupage: !!cfg.edupageToken, recipient: cfg.edupageRecipient })));
    }

    if (req.method === "GET" && path === "/edupage") {
      if (!cfg.edupageToken) return go(res, "/pridat");
      if (actorOf(req)) return go(res, "/moj");
      return go(res, "/moj", { "set-cookie": cookie(SESSION, seal(cfg.secret, { c: newNonce() }, 2 * 86_400), 2 * 86_400) });
    }

    // A sign-in link made with `node src/admin.ts vstup`, for someone who cannot use either way (Karchi himself).
    if (req.method === "GET" && path === "/vstup") {
      const t = unseal(cfg.secret, url.searchParams.get("t") ?? "");
      if (t?.purpose !== "vstup" || typeof t.s !== "string") return send(res, 403, page(req, "Prihlásenie", messagePage("Odkaz na prihlásenie neplatí alebo vypršal.", cfg.base)));
      return go(res, "/moj", { "set-cookie": sessionCookie(t.s, "admin") });
    }

    // The EduPage watcher on asus reports a code it found in a message: the code and who sent it, nothing else.
    if (req.method === "POST" && path === "/api/edupage") {
      const auth = req.headers.authorization ?? "";
      if (!cfg.edupageToken || auth !== `Bearer ${cfg.edupageToken}`) return send(res, 403, "zlý token");
      let msg: { code?: unknown; sender?: unknown };
      try {
        msg = JSON.parse(await readBody(req)) as typeof msg;
      } catch {
        return send(res, 400, "zlý JSON");
      }
      if (typeof msg.code !== "string" || typeof msg.sender !== "string" || !msg.sender.trim()) return send(res, 400, "chýba kód alebo odosielateľ");
      // Only a name started on the EduPage way takes it, and only within the code's 24 hours.
      const matched = markSent(db, msg.code, edupageSubject(cfg.secret, msg.sender));
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ matched }));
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
      return go(res, "/moj", { "set-cookie": [sessionCookie(hmac(cfg.secret, `sub:${r.sub}`), "microsoft"), cookie(NONCE, "", 0, "None")] });
    }

    if (req.method === "GET" && path === "/dev-login" && cfg.devLogin) {
      const as = url.searchParams.get("as") ?? "test";
      // Stands in for a Microsoft sign-in.
      return go(res, "/moj", { "set-cookie": sessionCookie(hmac(cfg.secret, `dev:${as}`), "microsoft") });
    }

    const actor = actorOf(req);
    const subject = actor && !actor.claim ? actor.id : null;
    if (path === "/moj" && req.method === "GET") {
      if (!actor) return go(res, "/pridat");
      const q = { msg: url.searchParams.get("msg") ?? undefined, err: url.searchParams.get("err") ?? undefined };
      return send(res, 200, page(req, "Moja prezývka", minePage({ base: cfg.base, classes: cfg.classes, player: subject ? playerOf(db, subject) : undefined, pending: pendingOf(db, actor.id), viaEdupage: actor.claim, recipient: cfg.edupageRecipient, ...q })));
    }

    if (req.method !== "POST") return send(res, 404, page(req, "Nenájdené", messagePage("Táto stránka neexistuje.", cfg.base)));
    // Forms come only from this page: the session cookie is SameSite=Lax, and a foreign Origin is refused too.
    const origin = req.headers.origin;
    if (origin && origin !== new URL(cfg.publicUrl).origin) return send(res, 403, "zlý pôvod");
    if (path === "/odhlasit") return go(res, "/", { "set-cookie": cookie(SESSION, "", 0) });
    if (!actor) return go(res, "/pridat");
    const f = await form(req);

    if (path === "/zacat") {
      const name = (f.get("prezyvka") ?? "").trim();
      const cls = f.get("trieda") ?? "";
      if (!cfg.classes.includes(cls)) return mine(res, { err: "Vyber triedu zo zoznamu." });
      if (!/^[\w.-]{1,40}$/.test(name)) return mine(res, { err: "Prezývka môže mať len písmená, čísla, bodku, pomlčku a podčiarkovník." });
      const profile = await fetchProfile(cfg.typegg, name).catch(() => undefined);
      if (profile === undefined) return mine(res, { err: "TypeGG teraz neodpovedá, skús to o chvíľu." });
      if (!profile) return mine(res, { err: `Na TypeGG nie je hráč ${name}.` });
      // On the EduPage way the owner is known only after the message, so that check waits for Overiť.
      if (!actor.claim && !mayTake(ownerOf(db, profile.userId), actor.id, actor.via)) return mine(res, { err: `${profile.username} už má overenú niekto iný.` });
      db.prepare("INSERT OR REPLACE INTO pending (subject, username, class, code, created) VALUES (?, ?, ?, ?, ?)").run(actor.id, profile.username, cls, uniqueCode(), Date.now());
      return go(res, "/moj");
    }

    if (path === "/overit") {
      const p = pendingOf(db, actor.id);
      if (!p) return go(res, "/moj");
      if (Date.now() - p.created > CODE_HOURS * 3_600_000) {
        db.prepare("DELETE FROM pending WHERE subject = ?").run(actor.id);
        return mine(res, { err: "Kód vypršal, začni odznova." });
      }
      if (actor.claim && !p.school) return mine(res, { err: `EduPage správa s kódom ${p.code} zatiaľ neprišla. Pošli ju používateľovi ${cfg.edupageRecipient} a o minútu skús znova.` });
      // The school account the name will belong to: the signed-in one, or the EduPage sender of the code.
      const ownerSubject = actor.claim ? p.school! : actor.id;
      const profile = await fetchProfile(cfg.typegg, p.username).catch(() => undefined);
      if (profile === undefined) return mine(res, { err: "TypeGG teraz neodpovedá, skús to o chvíľu." });
      if (!profile || !hasCode(profile, p.code)) return mine(res, { err: `Kód ${p.code} na profile ${p.username} zatiaľ nevidíme. Ulož ho do Display name a skús znova.` });
      if (!mayTake(ownerOf(db, profile.userId), ownerSubject, actor.via)) return mine(res, { err: `${profile.username} už má overenú niekto iný.` });
      db.prepare("DELETE FROM pending WHERE subject = ?").run(actor.id);
      // One school account has one name: linking a new one replaces the old one.
      const player = linkPlayer(db, { subject: ownerSubject, userId: profile.userId, username: profile.username, cls: p.class, via: actor.via });
      refreshPlayer(db, cfg.typegg, player).catch((e: Error) => console.error(`first refresh: ${e.message}`));
      const done = `/moj?${new URLSearchParams({ msg: `Hotovo, ${profile.username} je v rebríčku. Výsledky sa doplnia o pár minút.` })}`;
      return go(res, done, actor.claim ? { "set-cookie": sessionCookie(ownerSubject, "edupage") } : {});
    }

    if (path === "/zrusit") {
      db.prepare("DELETE FROM pending WHERE subject = ?").run(actor.id);
      return go(res, "/moj");
    }
    if (!subject) return go(res, "/moj");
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
