// Everything a school changes lives in the environment, so the code stays the same for every school.
import { randomBytes } from "node:crypto";

function env(name: string, fallback?: string) {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`missing ${name}`);
  return value;
}

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig() {
  const base = env("BASE_PATH", "").replace(/\/$/, "");
  return {
    port: Number(env("PORT", "8097")),
    host: env("HOST", "127.0.0.1"),
    /** Public address of the page, e.g. https://dvoriste.xyz/typegg (the redirect URI is this + /auth). */
    publicUrl: env("PUBLIC_URL", `http://127.0.0.1:${env("PORT", "8097")}${base}`).replace(/\/$/, ""),
    base,
    db: env("DB", "data/rebricek.sqlite"),
    /** HMAC key for sessions and stored subjects; a fresh one logs everyone out but changes nothing else. */
    secret: env("SECRET", process.env.DEV_LOGIN ? randomBytes(32).toString("hex") : undefined),
    schoolName: env("SCHOOL_NAME", "Obchodná akadémia sv. Tomáša Akvinského"),
    /** The school's own site, linked from the logo and the footer. */
    schoolUrl: env("SCHOOL_URL", "https://oata.sk"),
    /** Microsoft Entra tenant of the school (its id) and the app registered in it. */
    tenant: env("MS_TENANT", "c6799d47-b413-4787-9d2d-c359406b2c53"),
    clientId: env("MS_CLIENT_ID", ""),
    loginBase: env("MS_LOGIN", "https://login.microsoftonline.com"),
    typegg: env("TYPEGG_API", "https://api.typegg.io"),
    /** Classes a student can pick, comma separated. */
    classes: env("CLASSES", "I.A,I.B,II.A,II.B,III.A,III.B,IV.A,IV.B,Učitelia").split(",").map((c) => c.trim()).filter(Boolean),
    /** Shared with the EduPage watcher on asus; empty turns the EduPage way off. */
    edupageToken: env("EDUPAGE_TOKEN", ""),
    /** Whom students send their code to on EduPage. */
    edupageRecipient: env("EDUPAGE_RECIPIENT", "Karol Ľupták (III.A)"),
    refreshMinutes: Number(env("REFRESH_MINUTES", "15")),
    /** Local testing only: /dev-login?as=NAME signs in without Microsoft. Never set on a public server. */
    devLogin: process.env.DEV_LOGIN === "1",
  };
}
