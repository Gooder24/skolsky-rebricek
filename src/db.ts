// One SQLite file: verified players, codes waiting to be found on TypeGG, and the races the board counts.
// No names or e-mails: a player is known only by an HMAC of the subject Microsoft gives this app.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

export function openDb(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      subject TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL,
      class TEXT NOT NULL,
      verified_at INTEGER NOT NULL,
      profile TEXT,
      profile_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS pending (
      subject TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      class TEXT NOT NULL,
      code TEXT NOT NULL,
      created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS races (
      race_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      ts INTEGER NOT NULL,
      wpm REAL NOT NULL,
      accuracy REAL NOT NULL,
      pp REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS races_user_ts ON races (user_id, ts);
  `);
  // school: for a name started without signing in, the HMAC of the EduPage sender who sent its code.
  const cols = db.prepare("PRAGMA table_info(pending)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "school")) db.exec("ALTER TABLE pending ADD COLUMN school TEXT");
  return db;
}

export type Player = { subject: string; user_id: string; username: string; class: string; verified_at: number; profile: string | null; profile_at: number | null };
export type Pending = { subject: string; username: string; class: string; code: string; created: number; school: string | null };

export function playerOf(db: Db, subject: string) {
  return db.prepare("SELECT * FROM players WHERE subject = ?").get(subject) as Player | undefined;
}

export function pendingOf(db: Db, subject: string) {
  return db.prepare("SELECT * FROM pending WHERE subject = ?").get(subject) as Pending | undefined;
}

export function allPlayers(db: Db) {
  return db.prepare("SELECT * FROM players").all() as Player[];
}

/** How long a code waits to be put on the profile (and, on the EduPage way, to be sent). */
export const CODE_HOURS = 24;

/**
 * Marks the code of a name started on the EduPage way as sent by `school`, the owner it will belong to.
 * A code for a Microsoft-signed name or an expired one is left alone. Returns whether a code was marked.
 */
export function markSent(db: Db, code: string, school: string, now = Date.now()) {
  return db.prepare("UPDATE pending SET school = ? WHERE code = ? AND subject LIKE 'claim:%' AND created > ?")
    .run(school, code.trim().toUpperCase(), now - CODE_HOURS * 3_600_000).changes > 0;
}

/** Unlinking forgets the player and their races. */
export function unlink(db: Db, subject: string) {
  const p = playerOf(db, subject);
  if (p) db.prepare("DELETE FROM races WHERE user_id = ?").run(p.user_id);
  db.prepare("DELETE FROM players WHERE subject = ?").run(subject);
  db.prepare("DELETE FROM pending WHERE subject = ?").run(subject);
}
