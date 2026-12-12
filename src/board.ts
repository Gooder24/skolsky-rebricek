// The board: verified players' races from TypeGG, refreshed on a timer, summed per period and class.
// CPM is TypeGG's WPM × 5, as TypeGG counts a word as five characters.
import type { Db, Player } from "./db.ts";
import { allPlayers } from "./db.ts";
import { fetchProfile, fetchRacesSince, type Profile } from "./typegg.ts";

export const PERIODS = { tyzden: { label: "Tento týždeň", days: 7 }, mesiac: { label: "Posledných 30 dní", days: 30 }, celkovo: { label: "Celkovo", days: 0 } } as const;
export type PeriodId = keyof typeof PERIODS;
export const SORTS = { best: "Najlepšie CPM", avg: "Priemerné CPM", races: "Počet pretekov", accuracy: "Presnosť" } as const;
export type SortId = keyof typeof SORTS;

export type Row = { username: string; class: string; best: number; avg: number; races: number; accuracy: number; pp: number | null; avatar: string | null };

/** Fetch one player's profile and the races since the newest one already stored. */
export async function refreshPlayer(db: Db, api: string, p: Player) {
  const profile = await fetchProfile(api, p.user_id);
  if (!profile) return;
  db.prepare("UPDATE players SET username = ?, profile = ?, profile_at = ? WHERE subject = ?").run(profile.username, JSON.stringify(profile), Date.now(), p.subject);
  const last = db.prepare("SELECT MAX(ts) AS ts FROM races WHERE user_id = ?").get(p.user_id) as { ts: number | null };
  const since = new Date(last.ts ?? 0).toISOString();
  const races = await fetchRacesSince(api, p.user_id, since);
  // Only while the player is still linked: an unlink during the fetch must not bring the races back.
  const add = db.prepare(`INSERT OR IGNORE INTO races (race_id, user_id, ts, wpm, accuracy, pp)
    SELECT ?, user_id, ?, ?, ?, ? FROM players WHERE user_id = ?`);
  for (const r of races) add.run(r.raceId, Date.parse(r.timestamp), r.wpm, r.accuracy, r.pp ?? 0, p.user_id);
}

/** Every player once, one after another, so TypeGG sees a few requests a minute at most. */
export async function refreshAll(db: Db, api: string, pause = 1500) {
  for (const p of allPlayers(db)) {
    try {
      await refreshPlayer(db, api, p);
    } catch (e) {
      console.error(`refresh ${p.username}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, pause));
  }
}

export function board(db: Db, o: { period: PeriodId; sort: SortId; cls?: string; now?: number }) {
  const days = PERIODS[o.period].days;
  const from = days ? (o.now ?? Date.now()) - days * 86_400_000 : 0;
  const rows = db.prepare(`
    SELECT p.username, p.class, p.profile,
      COALESCE(MAX(r.wpm), 0) * 5 AS best, COALESCE(AVG(r.wpm), 0) * 5 AS avg,
      COUNT(r.race_id) AS races, COALESCE(AVG(r.accuracy), 0) AS accuracy
    FROM players p LEFT JOIN races r ON r.user_id = p.user_id AND r.ts >= ?
    WHERE (? = '' OR p.class = ?)
    GROUP BY p.subject
  `).all(from, o.cls ?? "", o.cls ?? "") as { username: string; class: string; profile: string | null; best: number; avg: number; races: number; accuracy: number }[];
  const out: Row[] = rows.map((r) => {
    const profile = r.profile ? (JSON.parse(r.profile) as Profile) : null;
    return { username: r.username, class: r.class, best: r.best, avg: r.avg, races: r.races, accuracy: r.accuracy, pp: profile?.stats?.totalPp ?? null, avatar: profile?.avatarUrl ?? null };
  });
  // Players without a race in the period go last, whatever the order.
  return out.sort((a, b) => Number(b.races > 0) - Number(a.races > 0) || b[o.sort] - a[o.sort] || a.username.localeCompare(b.username));
}
