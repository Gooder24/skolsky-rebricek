// The whole path a student takes, against a fake TypeGG: sign in, name, code, verify, board, unlink.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { refreshAll, refreshPlayer } from "../src/board.ts";
import { loadConfig } from "../src/config.ts";
import { markSent, openDb } from "../src/db.ts";
import { makeApp } from "../src/server.ts";
import type { Profile, Race } from "../src/typegg.ts";

const DAY = 86_400_000;
const profiles = new Map<string, Profile>([
  ["u1", { userId: "u1", username: "Rychlik", displayName: "", stats: { totalPp: 1200 } }],
  ["u2", { userId: "u2", username: "pomaly", displayName: "", stats: { totalPp: 300 } }],
  ["u3", { userId: "u3", username: "edu_hrac", displayName: "", stats: { totalPp: 10 } }],
]);
const races = new Map<string, Race[]>([
  ["u1", [
    { raceId: "a", timestamp: new Date(Date.now() - DAY).toISOString(), wpm: 80, accuracy: 0.97, pp: 50 },
    { raceId: "b", timestamp: new Date(Date.now() - 2 * DAY).toISOString(), wpm: 60, accuracy: 0.95, pp: 40 },
    { raceId: "c", timestamp: new Date(Date.now() - 20 * DAY).toISOString(), wpm: 120, accuracy: 0.99, pp: 90 },
  ]],
  ["u2", [{ raceId: "d", timestamp: new Date(Date.now() - DAY).toISOString(), wpm: 100, accuracy: 0.9, pp: 70 }]],
]);
const byName = (who: string) => [...profiles.values()].find((p) => p.userId === who || p.username.toLowerCase() === who.toLowerCase());

const fake = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const m = url.pathname.match(/^\/v1\/users\/([^/]+)(\/races)?$/);
  const p = m && byName(decodeURIComponent(m[1] ?? ""));
  if (!p) return res.writeHead(404).end("{}");
  if (!m[2]) return res.end(JSON.stringify(p));
  const since = Date.parse(url.searchParams.get("startDate") ?? "1970-01-01");
  const list = (races.get(p.userId) ?? []).filter((r) => Date.parse(r.timestamp) >= since);
  res.end(JSON.stringify({ page: 1, totalPages: 1, races: list }));
});

let base = "";
let app: ReturnType<typeof makeApp>;
const db = openDb(":memory:");

before(async () => {
  await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { DEV_LOGIN: "1", BASE_PATH: "/typegg", TYPEGG_API: `http://127.0.0.1:${(fake.address() as AddressInfo).port}`, CLASSES: "III.A,III.B", EDUPAGE_TOKEN: "tok", EDUPAGE_RECIPIENT: "Karol Ľupták (III.A)" });
  const cfg = loadConfig();
  app = makeApp(cfg, db, async () => undefined);
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/typegg`;
});
after(() => {
  app.server.close();
  fake.close();
});

/** A browser with its own cookie, following the page's redirects. */
function browser() {
  let jar = "";
  return async (path: string, body?: Record<string, string>) => {
    let url = `${base}${path}`;
    let init: RequestInit = body ? { method: "POST", body: new URLSearchParams(body) } : {};
    for (;;) {
      const res = await fetch(url, { ...init, redirect: "manual", headers: { cookie: jar } });
      const set = res.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c?.endsWith("="));
      if (set.length) jar = set.join("; ");
      const loc = res.headers.get("location");
      if (!loc) return { status: res.status, html: await res.text() };
      url = new URL(loc, url).toString();
      init = {};
    }
  };
}

test("a student links a name only after putting the code on it", async () => {
  const ana = browser();
  assert.match((await ana("/dev-login?as=ana")).html, /Pridaj svoju prezývku/);
  assert.doesNotMatch((await ana("/")).html, /Nie si tu\?/);
  assert.match((await ana("/zacat", { prezyvka: "nikto", trieda: "III.A" })).html, /nie je hráč nikto/);
  const pending = (await ana("/zacat", { prezyvka: "rychlik", trieda: "III.A" })).html;
  const code = pending.match(/OATA-[A-Z0-9]{4}/)?.[0];
  assert.ok(code, "the page shows a code");
  assert.match((await ana("/overit", {})).html, /zatiaľ nevidíme/);
  profiles.get("u1")!.displayName = `Ana ${code}`;
  assert.match((await ana("/overit", {})).html, /Rychlik je v rebríčku/);

  // Someone else cannot take the same TypeGG account.
  const bob = browser();
  await bob("/dev-login?as=bob");
  assert.match((await bob("/zacat", { prezyvka: "Rychlik", trieda: "III.B" })).html, /už má overenú niekto iný/);
});

test("the board counts the period and filters the class", async () => {
  const bob = browser();
  await bob("/dev-login?as=bob");
  const code = (await bob("/zacat", { prezyvka: "pomaly", trieda: "III.B" })).html.match(/OATA-[A-Z0-9]{4}/)?.[0];
  profiles.get("u2")!.hardware = { keyboard: `${code}` };
  await bob("/overit", {});
  await refreshAll(db, process.env.TYPEGG_API!, 0);

  const week = (await bob("/?period=tyzden&sort=best")).html;
  // This week: pomaly 100 WPM = 500 CPM beats Rychlik's 80 WPM = 400 CPM (its 120 WPM race is 20 days old).
  assert.ok(week.indexOf("pomaly") < week.indexOf("Rychlik"), "pomaly first this week");
  assert.match(week, /400/);
  const month = (await bob("/?period=mesiac&sort=best")).html;
  assert.ok(month.indexOf("Rychlik") < month.indexOf("pomaly"), "Rychlik first in 30 days (600 CPM)");
  assert.match(month, /600/);
  const onlyA = (await bob("/?period=mesiac&trieda=III.A")).html;
  assert.ok(onlyA.includes("Rychlik") && !onlyA.includes("pomaly"), "class filter");
});

test("unlinking removes the name and its races", async () => {
  const ana = browser();
  await ana("/dev-login?as=ana");
  assert.match((await ana("/odpojit", {})).html, /odpojená/);
  assert.ok(!(await ana("/?period=celkovo")).html.includes("Rychlik"));
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM races WHERE user_id = 'u1'").get() as { n: number }).n, 0);
});

test("races fetched after an unlink are not stored", async () => {
  const cara = browser();
  await cara("/dev-login?as=cara");
  const code = (await cara("/zacat", { prezyvka: "Rychlik", trieda: "III.A" })).html.match(/OATA-[A-Z0-9]{4}/)?.[0];
  profiles.get("u1")!.displayName = `${code}`;
  await cara("/overit", {});
  const player = db.prepare("SELECT * FROM players WHERE user_id = 'u1'").get() as Parameters<typeof refreshPlayer>[2];
  await cara("/odpojit", {});
  await refreshPlayer(db, process.env.TYPEGG_API!, player);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM races WHERE user_id = 'u1'").get() as { n: number }).n, 0);
});

test("the EduPage way needs both the message and the code on the profile", async () => {
  const dana = browser();
  assert.match((await dana("/")).html, /Nie si tu\? Zaregistruj sa cez:<\/span><a class="btn add" href="[^"]*\/edupage">EduPage<\/a>/);
  assert.match((await dana("/pridat")).html, /Zaregistrovať sa cez EduPage/);
  assert.match((await dana("/edupage")).html, /Pridaj svoju prezývku/);
  const html = (await dana("/zacat", { prezyvka: "edu_hrac", trieda: "III.B" })).html;
  const code = html.match(/OATA-[A-Z0-9]{4}/)?.[0]!;
  assert.match(html, /Karol Ľupták \(III\.A\)/);
  assert.match((await dana("/overit", {})).html, /EduPage správa s kódom OATA-.{4} zatiaľ neprišla/);

  const report = (token: string, body: unknown) =>
    fetch(`${base}/api/edupage`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  assert.equal((await report("zly", { code, sender: "Dana Nová" })).status, 403);
  assert.deepEqual(await (await report("tok", { code: "OATA-ZZZZ", sender: "Dana Nová" })).json(), { matched: false });
  assert.deepEqual(await (await report("tok", { code: code.toLowerCase(), sender: "Dana Nová" })).json(), { matched: true });
  assert.match((await dana("/moj")).html, /EduPage správa s kódom prišla/);

  assert.match((await dana("/overit", {})).html, /zatiaľ nevidíme/);
  profiles.get("u3")!.displayName = code;
  const done = (await dana("/overit", {})).html;
  assert.match(done, /edu_hrac je v rebríčku/);
  assert.match(done, /Zmeniť triedu/, "signed in as the EduPage sender afterwards");
  assert.match((await dana("/")).html, /Moja prezývka/);
});

test("a code reported for a Microsoft-signed name does nothing", async () => {
  const eva = browser();
  await eva("/dev-login?as=eva");
  const code = (await eva("/zacat", { prezyvka: "Rychlik", trieda: "III.A" })).html.match(/OATA-[A-Z0-9]{4}/)?.[0];
  assert.ok(code, "eva got a code");
  const res = await fetch(`${base}/api/edupage`, { method: "POST", headers: { authorization: "Bearer tok" }, body: JSON.stringify({ code, sender: "Niekto" }) });
  assert.deepEqual(await res.json(), { matched: false });
});

test("a code the owner confirms by hand counts as sent, only on the EduPage way", async () => {
  profiles.set("u4", { userId: "u4", username: "bez_spravy", displayName: "", stats: { totalPp: 5 } });
  const fero = browser();
  await fero("/edupage");
  const code = (await fero("/zacat", { prezyvka: "bez_spravy", trieda: "III.B" })).html.match(/OATA-[A-Z0-9]{4}/)?.[0]!;
  assert.equal(markSent(db, "OATA-ZZZZ", "admin"), false);
  assert.equal(markSent(db, code, "admin", Date.now() + 25 * 3_600_000), false, "an expired code is not confirmed");
  assert.equal(markSent(db, ` ${code.toLowerCase()} `, "admin:fero"), true);
  assert.match((await fero("/moj")).html, /EduPage správa s kódom prišla/);
  profiles.get("u4")!.displayName = code;
  assert.match((await fero("/overit", {})).html, /bez_spravy je v rebríčku/);
  assert.equal((db.prepare("SELECT subject FROM players WHERE user_id = 'u4'").get() as { subject: string }).subject, "admin:fero");

  profiles.set("u5", { userId: "u5", username: "gita_ms", displayName: "", stats: { totalPp: 5 } });
  const gita = browser();
  await gita("/dev-login?as=gita");
  const msCode = (await gita("/zacat", { prezyvka: "gita_ms", trieda: "III.A" })).html.match(/OATA-[A-Z0-9]{4}/)?.[0]!;
  assert.equal(markSent(db, msCode, "admin"), false, "a Microsoft-signed name needs no message");
});

test("a form from another site is refused", async () => {
  const res = await fetch(`${base}/odpojit`, { method: "POST", headers: { origin: "https://evil.example" } });
  assert.equal(res.status, 403);
});
