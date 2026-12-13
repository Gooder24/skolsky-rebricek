// The EduPage way's other half, run every minute on the machine that reads the recipient's EduPage (Karchi's
// asus, through `weft`): finds codes like OATA-7KXP in messages others sent and tells the page who sent each.
// Only the code and the sender's name leave the machine; the page keeps an HMAC of the name.
//   SITE=https://dvoriste.xyz/typegg EDUPAGE_TOKEN=… bun src/edupage-watch.ts
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { promisify } from "node:util";

type Message = { id: string; ts: number; sender: string; me: boolean; text: string };

const SITE = process.env.SITE ?? "https://dvoriste.xyz/typegg";
const TOKEN = process.env.EDUPAGE_TOKEN ?? "";
const STATE = process.env.STATE ?? `${process.env.HOME}/.local/state/skolsky-rebricek/edupage-seen.json`;
const WEFT = process.env.WEFT ?? "weft";
const CODE = /\bOATA-[2-9A-HJ-NP-Z]{4}\b/gi;
const NOT_PEOPLE = new Set(["EduPage", "Administrátor"]);
const DAY = 86_400_000;

/** Codes in the messages, newest page of the chat, that someone other than the reader sent in the last day. */
export function codesIn(messages: Message[], now = Date.now()) {
  const found: { id: string; code: string; sender: string }[] = [];
  for (const m of messages) {
    if (m.me || NOT_PEOPLE.has(m.sender) || now - m.ts > DAY) continue;
    for (const code of new Set((m.text.match(CODE) ?? []).map((c) => c.toUpperCase()))) found.push({ id: `${m.id}:${code}`, code, sender: m.sender });
  }
  return found;
}

async function main() {
  if (!TOKEN) throw new Error("chýba EDUPAGE_TOKEN");
  const { stdout } = await promisify(execFile)(WEFT, ["--json", "read", "EduPage", "-n", "60"], { maxBuffer: 16 << 20 });
  const { messages } = JSON.parse(stdout) as { messages: Message[] };
  let seen: string[] = [];
  try {
    seen = JSON.parse(readFileSync(STATE, "utf8")) as string[];
  } catch {}
  const fresh = codesIn(messages).filter((c) => !seen.includes(c.id));
  for (const c of fresh) {
    const res = await fetch(`${SITE}/api/edupage`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ code: c.code, sender: c.sender }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`stránka vrátila ${res.status} pre ${c.code}`);
    const { matched } = (await res.json()) as { matched: boolean };
    console.log(`${c.code}: ${matched ? "priradený" : "žiadny čakajúci kód"}`);
    seen.push(c.id);
  }
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(seen.slice(-500)));
}

if (import.meta.main) await main();
