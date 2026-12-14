// For the page's owner, run where the server runs, with its environment:
//   node src/admin.ts pripoj <prezývka> <trieda> <meno>   links a TypeGG name to <meno> without the code steps
//   node src/admin.ts vstup <meno>                        prints a one-hour sign-in link for <meno>
//   node src/admin.ts potvrd <kód> <meno>                 a code from the EduPage way counts as sent, when the student
//                                                         could not message the recipient (EduPage lets only some
//                                                         people write to someone from another class)
//   node src/admin.ts zoznam                              players and their classes
// <meno> is only a label (e.g. karchi); what is stored is its HMAC, like every other subject.
import { hmac, seal } from "./auth.ts";
import { refreshPlayer } from "./board.ts";
import { loadConfig } from "./config.ts";
import { allPlayers, markSent, openDb, playerOf, unlink } from "./db.ts";
import { fetchProfile } from "./typegg.ts";

const cfg = loadConfig();
const db = openDb(cfg.db);
const [cmd, ...args] = process.argv.slice(2);
const subjectOf = (name: string) => hmac(cfg.secret, `admin:${name}`);
const link = (name: string) => `${cfg.publicUrl}/vstup?t=${encodeURIComponent(seal(cfg.secret, { purpose: "vstup", s: subjectOf(name) }, 3600))}`;

if (cmd === "pripoj" && args.length === 3) {
  const [nick, cls, name] = args as [string, string, string];
  if (!cfg.classes.includes(cls)) throw new Error(`trieda musí byť jedna z: ${cfg.classes.join(", ")}`);
  const profile = await fetchProfile(cfg.typegg, nick);
  if (!profile) throw new Error(`na TypeGG nie je ${nick}`);
  const subject = subjectOf(name);
  const owner = db.prepare("SELECT subject FROM players WHERE user_id = ?").get(profile.userId) as { subject: string } | undefined;
  if (owner && owner.subject !== subject) throw new Error(`${profile.username} už má overenú niekto iný`);
  unlink(db, subject);
  db.prepare("INSERT INTO players (subject, user_id, username, class, verified_at) VALUES (?, ?, ?, ?, ?)").run(subject, profile.userId, profile.username, cls, Date.now());
  await refreshPlayer(db, cfg.typegg, playerOf(db, subject)!);
  console.log(`${profile.username} (${cls}) je v rebríčku\nprihlásenie na hodinu: ${link(name)}`);
} else if (cmd === "potvrd" && args.length === 2) {
  const code = args[0]!.trim().toUpperCase();
  const name = args[1]!;
  const p = db.prepare("SELECT username, class FROM pending WHERE code = ?").get(code) as { username: string; class: string } | undefined;
  if (!markSent(db, code, subjectOf(name))) throw new Error(`${code} nečaká na EduPage správu (neexistuje, vypršal alebo je z prihlásenia Microsoftom)`);
  console.log(`${code} (${p!.username}, ${p!.class}) potvrdený: keď má kód na profile TypeGG, stlačí Overiť\nprihlásenie neskôr: node src/admin.ts vstup ${name}`);
} else if (cmd === "vstup" && args.length === 1) {
  console.log(link(args[0]!));
} else if (cmd === "zoznam") {
  for (const p of allPlayers(db)) console.log(`${p.username}\t${p.class}\t${new Date(p.verified_at).toISOString().slice(0, 10)}`);
} else {
  console.error("použitie: node src/admin.ts pripoj <prezývka> <trieda> <meno> | potvrd <kód> <meno> | vstup <meno> | zoznam");
  process.exit(2);
}
