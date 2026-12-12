// TypeGG's public API (api.typegg.io/v1, the one its Eggert bot reads), only the fields the board shows.
export type Profile = {
  userId: string;
  username: string;
  displayName?: string;
  country?: string;
  globalRank?: number;
  countryRank?: number;
  avatarUrl?: string;
  isBanned?: boolean;
  stats?: {
    races?: number;
    totalPp?: number;
    bestWpm?: { value: number } | null;
    nWpm?: number;
    accuracy?: number;
    level?: number;
  };
  hardware?: { keyboard?: string; switches?: string };
};

export type Race = { raceId: string; timestamp: string; wpm: number; accuracy: number; pp: number; completionType?: string };

const HEADERS = { "user-agent": "skolsky-rebricek (school leaderboard)", accept: "application/json" };

async function get(url: string) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`TypeGG ${res.status} for ${new URL(url).pathname}`);
  return res.json() as Promise<unknown>;
}

/** A profile by username (any case) or user id; null when there is no such player. */
export async function fetchProfile(api: string, who: string) {
  return (await get(`${api}/v1/users/${encodeURIComponent(who)}`)) as Profile | null;
}

/** The player's finished races after `since` (ISO time), newest first; TypeGG gives up to 1000 a page. */
export async function fetchRacesSince(api: string, userId: string, since: string) {
  const races: Race[] = [];
  for (let page = 1; page <= 20; page++) {
    const q = new URLSearchParams({ startDate: since, perPage: "1000", page: String(page) });
    const body = (await get(`${api}/v1/users/${encodeURIComponent(userId)}/races?${q}`)) as { totalPages?: number; races?: Race[] } | null;
    races.push(...(body?.races ?? []));
    if (!body || page >= (body.totalPages ?? 1)) break;
  }
  return races.filter((r) => (r.completionType ?? "finished") === "finished");
}

/** Whether the player put the code where only the account's owner can write: display name, keyboard or switches. */
export function hasCode(profile: Profile, code: string) {
  const fields = [profile.displayName, profile.hardware?.keyboard, profile.hardware?.switches];
  return fields.some((f) => typeof f === "string" && f.toUpperCase().includes(code.toUpperCase()));
}
