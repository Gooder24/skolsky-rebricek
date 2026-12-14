// Server-rendered HTML: the board, and „Moja prezývka“ where a signed-in student links a TypeGG account.
import { PERIODS, SORTS, type PeriodId, type Row, type SortId } from "./board.ts";
import type { Pending, Player } from "./db.ts";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number, digits = 0) => n.toLocaleString("sk-SK", { minimumFractionDigits: digits, maximumFractionDigits: digits });

// The look of oata.sk, the school's own site: white page, Outfit, the orange logo, a black footer and the four
// colour bars of OATA, which also mark the year of a class. From TypeGG only the numbers: CPM in a monospace face.
const CSS = `
@font-face{font-family:Outfit;font-weight:100 900;font-display:swap;src:url(%BASE%/s/outfit-latin-ext.woff2) format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1E00-1E9F,U+20A0-20C0,U+A720-A7FF}
@font-face{font-family:Outfit;font-weight:100 900;font-display:swap;src:url(%BASE%/s/outfit-latin.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212}
:root{--ink:#151515;--dim:#5c5c5c;--line:#e4e4e4;--soft:#f5f5f5;--orange:#f8af03;--pink:#c2185b;
--y1:#fff100;--y2:#ff0095;--y3:#00a7ff;--y4:#00eec2;--ok:#1a7f45;--okbg:#eaf6ee;--bad:#b42318;--badbg:#fdecea;color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--ink);font:17px/1.55 Outfit,system-ui,sans-serif;display:flex;flex-direction:column;min-height:100vh}
a{color:var(--pink);text-underline-offset:3px}
:focus-visible{outline:3px solid var(--y3);outline-offset:2px}
.wrap{width:100%;max-width:1080px;margin:0 auto;padding:0 20px}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-top:24px;padding-bottom:24px}
.top img{display:block;width:132px;height:auto}
main{flex:1}
.hero{display:flex;justify-content:space-between;align-items:flex-end;gap:32px;padding:24px 0 32px}
.kicker{margin:0;color:var(--pink);font-weight:500}
h1{margin:4px 0 8px;font-size:clamp(36px,6vw,64px);line-height:1.02;font-weight:700;letter-spacing:-.01em}
.hero p.lead{margin:0;max-width:560px;color:var(--dim)}
.join{display:flex;flex-wrap:wrap;align-items:center;gap:10px 12px;margin-top:20px;font-weight:600}
.bars{display:grid;justify-items:end;gap:6px;flex:none}
.bars i{display:block;height:22px}
.bars i:nth-child(1){width:128px;background:var(--y1)}.bars i:nth-child(2){width:116px;background:var(--y2)}
.bars i:nth-child(3){width:100px;background:var(--y3)}.bars i:nth-child(4){width:132px;background:var(--y4)}
.btn{display:inline-block;border:2px solid var(--ink);border-radius:999px;padding:9px 20px;font:inherit;font-size:16px;font-weight:600;cursor:pointer;text-decoration:none;background:var(--ink);color:#fff}
.btn:hover{background:#333;border-color:#333}
.btn.add{background:var(--orange);border-color:var(--orange);color:var(--ink)}
.btn.add:hover{background:#e9a300;border-color:#e9a300}
.btn.ghost{background:#fff;color:var(--ink)}
.btn.ghost:hover{background:var(--soft)}
.btn.danger{background:#fff;color:var(--bad);border-color:var(--bad)}
form.filters{display:flex;gap:16px;flex-wrap:wrap;align-items:end;margin-bottom:16px}
label{display:grid;gap:4px;font-size:14px;color:var(--dim)}
select,input{font:inherit;font-size:16px;color:var(--ink);background:#fff;border:2px solid var(--line);border-radius:8px;padding:8px 10px;min-width:160px}
select:hover,input:hover{border-color:#bdbdbd}
.tabs{display:flex;gap:6px;flex-wrap:wrap}
.tabs a{padding:8px 16px;border-radius:999px;border:2px solid var(--line);text-decoration:none;color:var(--ink);font-weight:600;font-size:15px}
.tabs a:hover{border-color:var(--ink)}
.tabs a[aria-current]{background:var(--ink);border-color:var(--ink);color:#fff}
.table{overflow-x:auto;border-top:3px solid var(--ink)}
table{border-collapse:collapse;width:100%}
th,td{padding:12px;text-align:right;white-space:nowrap;border-bottom:1px solid var(--line)}
th{font-size:14px;color:var(--dim);font-weight:500}
th:nth-child(-n+3),td:nth-child(-n+3){text-align:left}
td.rank{width:1%;font-weight:700;font-size:18px}
td.who span{display:flex;align-items:center;gap:12px}
td.who img{width:32px;height:32px;border-radius:50%;background:var(--soft)}
td.who a{color:var(--ink);font-weight:600;text-decoration:none}
td.who a:hover{color:var(--pink);text-decoration:underline}
.num{font-family:ui-monospace,"SF Mono","Cascadia Mono","DejaVu Sans Mono",monospace;font-variant-numeric:tabular-nums;font-size:15px}
td.cpm{font-size:20px;font-weight:700}
.cls{display:inline-block;padding-left:10px;border-left:6px solid var(--ink);font-weight:500}
.cls.y1{border-color:var(--y1)}.cls.y2{border-color:var(--y2)}.cls.y3{border-color:var(--y3)}.cls.y4{border-color:var(--y4)}
tr.idle td{color:var(--dim)}
tr.idle td.who a{color:var(--dim);font-weight:500}
.empty{padding:40px 0;color:var(--dim)}
.card{border:2px solid var(--line);border-radius:12px;padding:24px;margin-bottom:20px;max-width:760px}
.card h2{margin:0 0 8px;font-size:24px;font-weight:600;line-height:1.2}
.choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px;max-width:760px}
.choices .card{margin:0}
.code{display:inline-block;font-family:ui-monospace,"SF Mono","Cascadia Mono","DejaVu Sans Mono",monospace;font-size:32px;font-weight:700;letter-spacing:.06em;background:var(--soft);border-left:6px solid var(--orange);padding:8px 20px;margin:4px 0 12px}
.msg{border-radius:8px;padding:12px 16px;margin-bottom:20px;max-width:760px;background:var(--okbg);color:var(--ok)}
.msg.err{background:var(--badbg);color:var(--bad)}
ol{padding-left:22px}
li{margin-bottom:6px}
.row{display:flex;gap:12px;flex-wrap:wrap;align-items:end}
.note{color:var(--dim);font-size:15px}
footer{background:var(--ink);color:#fff;margin-top:64px;padding:40px 0;font-size:15px}
footer .wrap{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap}
footer p{margin:0 0 4px}
footer a{color:#fff}
@media (max-width:640px){.bars{display:none}.x,td.who img{display:none}
table{table-layout:fixed}th{white-space:normal;vertical-align:bottom}th:nth-child(1){width:36px}th:nth-child(3){width:92px}th:nth-child(n+4){width:80px}
td.who span{min-width:0}td.who a{min-width:0;overflow:hidden;text-overflow:ellipsis}.top{padding-top:16px;padding-bottom:16px}.hero{padding:8px 0 24px}th,td{padding:10px 6px}.card{padding:18px}}
`;

/** The year a class belongs to (I.–IV.) picks one of the four OATA colours; teachers stay black. */
function classTag(cls: string) {
  const year = ["I", "II", "III", "IV"].indexOf(cls.split(".")[0] ?? "") + 1;
  return `<span class="cls${year ? ` y${year}` : ""}">${esc(cls)}</span>`;
}

export function layout(o: { base: string; title: string; school: string; schoolUrl: string; signedIn: boolean; body: string; hero?: string }) {
  return `<!doctype html><html lang="sk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(o.title)} – ${esc(o.school)}</title><link rel="icon" href="${o.base}/s/oata-icon-32x32.png" sizes="32x32"><link rel="icon" href="${o.base}/s/oata-icon-192x192.png" sizes="192x192"><link rel="apple-touch-icon" href="${o.base}/s/oata-icon-180x180.png"><style>${CSS.replaceAll("%BASE%", o.base)}</style></head>
<body><div class="wrap top"><a href="${esc(o.schoolUrl)}"><img src="${o.base}/s/oata-logo.png" alt="${esc(o.school)}" width="132" height="30"></a>
${o.signedIn ? `<a class="btn ghost" href="${o.base}/moj">Moja prezývka</a>` : `<a class="btn add" href="${o.base}/pridat">Zaregistrovať sa</a>`}</div>
<main class="wrap">${o.hero ?? `<div class="hero"><div><p class="kicker"><a href="${o.base}/">Rebríček v písaní na klávesnici</a></p><h1>${esc(o.title)}</h1></div></div>`}${o.body}</main>
<footer><div class="wrap"><div><p><b>${esc(o.school)}</b></p><p>Rebríček žiakov a učiteľov z <a href="https://sk.typegg.io">TypeGG</a></p></div>
<div><p><a href="${esc(o.schoolUrl)}">${esc(o.schoolUrl.replace(/^https?:\/\//, ""))}</a></p><p><a href="https://github.com/Gooder24/skolsky-rebricek">Zdrojový kód</a></p></div></div></footer></body></html>`;
}

/** The ways to sign up, as buttons; Microsoft only once the app is registered in the school tenant. */
function joinButtons(o: { base: string; microsoft: boolean; edupage: boolean }) {
  return [o.edupage ? `<a class="btn add" href="${o.base}/edupage">EduPage</a>` : "", o.microsoft ? `<a class="btn add" href="${o.base}/prihlasit">Školský Microsoft účet</a>` : ""].join("");
}

/** The board's own heading, with the colour bars of OATA beside it and, for a visitor, the ways to sign up. */
export function boardHero(o: { base: string; microsoft: boolean; edupage: boolean; signedIn: boolean }) {
  const join = !o.signedIn && (o.microsoft || o.edupage) ? `<div class="join"><span>Nie si tu? Zaregistruj sa cez:</span>${joinButtons(o)}</div>` : "";
  return `<div class="hero"><div><p class="kicker">Rebríček v písaní na klávesnici</p><h1>Kto píše najrýchlejšie?</h1>
<p class="lead">Výsledky našich žiakov a učiteľov z TypeGG, v znakoch za minútu.</p>${join}</div><div class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div>`;
}

export function boardPage(o: { base: string; rows: Row[]; classes: string[]; period: PeriodId; sort: SortId; cls: string; updated: number | null }) {
  const q = (p: Partial<{ period: string; sort: string; trieda: string }>) => {
    const s = new URLSearchParams({ period: o.period, sort: o.sort, trieda: o.cls, ...p });
    if (!s.get("trieda")) s.delete("trieda");
    return `${o.base}/?${s}`;
  };
  const tabs = (Object.keys(PERIODS) as PeriodId[]).map((p) => `<a href="${q({ period: p })}"${p === o.period ? ' aria-current="page"' : ""}>${PERIODS[p].label}</a>`).join("");
  // On a phone only the column the board is sorted by stays beside the name and class; the others are marked x.
  const x = (sort: SortId) => (sort === o.sort ? "" : " x");
  const option = (value: string, label: string, sel: string) => `<option value="${esc(value)}"${value === sel ? " selected" : ""}>${esc(label)}</option>`;
  const rows = o.rows.map((r, i) => `<tr${r.races ? "" : ' class="idle"'}>
<td class="rank num">${r.races ? i + 1 : "–"}</td>
<td class="who"><span>${r.avatar ? `<img src="${esc(r.avatar)}" alt="" loading="lazy">` : `<img alt="">`}<a href="https://typegg.io/user/${encodeURIComponent(r.username)}" rel="noopener" title="${esc(r.username)}">${esc(r.username)}</a></span></td>
<td>${classTag(r.class)}</td>
<td class="cpm num${x("best")}">${r.races ? fmt(r.best) : "–"}</td><td class="num${x("avg")}">${r.races ? fmt(r.avg) : "–"}</td>
<td class="num${x("accuracy")}">${r.races ? `${fmt(r.accuracy * 100, 1)} %` : "–"}</td><td class="num${x("races")}">${fmt(r.races)}</td><td class="num x">${r.pp === null ? "–" : fmt(r.pp)}</td></tr>`).join("");
  return `<form class="filters" method="get" action="${o.base}/">
<div class="tabs" role="navigation" aria-label="Obdobie">${tabs}</div><input type="hidden" name="period" value="${o.period}">
<label>Trieda<select name="trieda" onchange="this.form.submit()">${option("", "Všetky triedy", o.cls)}${o.classes.map((c) => option(c, c, o.cls)).join("")}</select></label>
<label>Zoradiť podľa<select name="sort" onchange="this.form.submit()">${(Object.keys(SORTS) as SortId[]).map((s) => option(s, SORTS[s], o.sort)).join("")}</select></label>
<noscript><button class="btn">Zobraziť</button></noscript></form>
<div class="table">${o.rows.length ? `<table><thead><tr><th>#</th><th>Hráč</th><th>Trieda</th><th class="${x("best").trim()}">Najlepšie CPM</th><th class="${x("avg").trim()}">Priemer CPM</th><th class="${x("accuracy").trim()}">Presnosť</th><th class="${x("races").trim()}">Preteky</th><th class="x">pp spolu</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">Zatiaľ tu nikto nie je. Pridaj svoju prezývku ako prvý.</p>`}</div>
<p class="note">CPM sú znaky za minútu (WPM z TypeGG × 5). Údaje sa ťahajú z TypeGG každých pár minút${o.updated ? `, naposledy ${new Date(o.updated).toLocaleString("sk-SK", { timeZone: "Europe/Bratislava" })}` : ""}. Turnaje sa hrajú priamo na <a href="https://sk.typegg.io">sk.typegg.io</a>.</p>`;
}

/** How to prove one is from the school: the Microsoft account, or the code sent on EduPage. */
export function addPage(o: { base: string; microsoft: boolean; edupage: boolean; recipient: string }) {
  const ms = o.microsoft
    ? `<div class="card"><h2>Školský Microsoft účet</h2><p class="note">Prihlásiš sa účtom meno.priezvisko@oata.onmicrosoft.com. Najrýchlejšie.</p><a class="btn add" href="${o.base}/prihlasit">Prihlásiť sa</a></div>`
    : "";
  const ep = o.edupage
    ? `<div class="card"><h2>EduPage</h2><p class="note">Bez prihlasovania: kód, ktorý dostaneš, pošleš správou na EduPage používateľovi ${esc(o.recipient)}.</p><a class="btn${o.microsoft ? " ghost" : " add"}" href="${o.base}/edupage">Zaregistrovať sa cez EduPage</a></div>`
    : "";
  return `${ms || ep ? `<div class="choices">${ms}${ep}</div>` : `<div class="card"><h2>Registrácia je zatiaľ vypnutá.</h2></div>`}
<p class="note">Potom si ešte overíš, že prezývka na TypeGG je tvoja. O tebe si nepamätáme meno ani e-mail.</p>`;
}

export function minePage(o: { base: string; classes: string[]; player?: Player; pending?: Pending; viaEdupage?: boolean; recipient?: string; msg?: string; err?: string }) {
  const msg = o.err ? `<div class="msg err">${esc(o.err)}</div>` : o.msg ? `<div class="msg">${esc(o.msg)}</div>` : "";
  const classSelect = (sel: string) => `<label>Trieda<select name="trieda" required>${o.classes.map((c) => `<option${c === sel ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></label>`;
  const out = `<form method="post" action="${o.base}/odhlasit"><button class="btn ghost">Odhlásiť sa</button></form>`;
  if (o.player) {
    return `${msg}<div class="card"><h2>Tvoja prezývka: <a href="https://typegg.io/user/${encodeURIComponent(o.player.username)}">${esc(o.player.username)}</a></h2>
<p class="note">Je overená a ukazuje sa v rebríčku. Kód z Display name si už môžeš na TypeGG zmazať.</p>
<form class="row" method="post" action="${o.base}/trieda">${classSelect(o.player.class)}<button class="btn ghost">Zmeniť triedu</button></form></div>
<div class="card"><h2>Odpojiť</h2><p class="note">Prezývka zmizne z rebríčka a zabudneme jej výsledky. Neskôr ju môžeš pridať znova.</p>
<form method="post" action="${o.base}/odpojit"><button class="btn danger">Odpojiť prezývku</button></form></div>${out}`;
  }
  if (o.pending) {
    return `${msg}<div class="card"><h2>Over, že ${esc(o.pending.username)} je tvoj účet</h2>
<ol><li>Prihlás sa na TypeGG, otvor <a href="https://typegg.io/user/${encodeURIComponent(o.pending.username)}">svoj profil</a> a pri jeho úprave daj tento kód do <b>Display name</b> alebo do poľa <b>Keyboard</b> (môžeš ho pridať k tomu, čo tam už máš):</li></ol>
<div class="code">${esc(o.pending.code)}</div>
${o.viaEdupage ? `<ol start="2"><li>Ten istý kód pošli správou na EduPage používateľovi <b>${esc(o.recipient ?? "")}</b>. Do správy stačí napísať len kód.</li>
<li>Ulož profil na TypeGG a stlač Overiť. Potom si kód môžeš z profilu zmazať.</li></ol>
<p class="note">${o.pending.school ? "✓ EduPage správa s kódom prišla." : "EduPage správa s kódom zatiaľ neprišla (kontrolujeme ich každú minútu)."}</p>`
  : `<ol start="2"><li>Ulož profil a stlač Overiť. Potom si kód môžeš zmazať.</li></ol>`}
<form class="row" method="post" action="${o.base}/overit"><button class="btn">Overiť</button></form>
<p class="note">Kód platí 24 hodín. Pomýlil si sa v prezývke?</p><form method="post" action="${o.base}/zrusit"><button class="btn ghost">Začať odznova</button></form></div>${out}`;
  }
  return `${msg}<div class="card"><h2>Pridaj svoju prezývku z TypeGG</h2>
<p class="note">Nový aj starý účet na TypeGG. Ešte ho nemáš? Založ si ho na <a href="https://sk.typegg.io">sk.typegg.io</a> súkromným účtom.</p>
<form class="row" method="post" action="${o.base}/zacat"><label>Prezývka na TypeGG<input name="prezyvka" required maxlength="40" autocomplete="off"></label>${classSelect(o.classes[0] ?? "")}<button class="btn">Pokračovať</button></form></div>
<p class="note">O tebe si nepamätáme meno ani e-mail, len odtlačok školského účtu${o.viaEdupage ? " alebo EduPage odosielateľa" : ""}, k tomu prezývku a triedu.</p>${out}`;
}

export function messagePage(text: string, base: string) {
  return `<div class="card"><h2>${esc(text)}</h2><p><a href="${base}/">Späť na rebríček</a></p></div>`;
}
