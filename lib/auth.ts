import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { listAll, newestPerId, putJson, readJson } from "./store";

// Admin accounts live in the private Blob store: users/<sha256(email)>/<ts>.json (newest wins).
// Sessions are signed cookies (HMAC-SHA256 with AUTH_SECRET).

export type User = { email: string; name: string; salt: string; hash: string; ts: number };
export type Session = { e: string; n: string; exp: number };

export const COOKIE = "ti_adm";
const DAY = 86400;

const secret = () => process.env.AUTH_SECRET || `${process.env.ADMIN_KEY || ""}::ti-admin`;
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
export const emailKey = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32);
export const normEmail = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase().slice(0, 120) : "");
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export function hashPassword(pw: string, salt = randomBytes(16).toString("hex")) {
  return { salt, hash: scryptSync(pw, salt, 64).toString("hex") };
}

export function checkPassword(pw: string, u: User) {
  const a = Buffer.from(scryptSync(pw, u.salt, 64).toString("hex"));
  const b = Buffer.from(u.hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function checkAccessCode(code: unknown) {
  const key = process.env.ADMIN_KEY || "";
  if (!key || typeof code !== "string") return false;
  const a = Buffer.from(code.trim());
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function getUser(email: string): Promise<User | null> {
  const prefix = `users/${emailKey(email)}/`;
  const blobs = await listAll(prefix);
  let best: { ts: number; p: string } | null = null;
  for (const b of blobs) {
    const m = b.pathname.match(/\/(\d+)\.json$/);
    if (m && (!best || Number(m[1]) > best.ts)) best = { ts: Number(m[1]), p: b.pathname };
  }
  return best ? await readJson<User>(best.p) : null;
}

export async function saveUser(u: Omit<User, "ts">): Promise<User> {
  const user: User = { ...u, ts: Date.now() };
  await putJson(`users/${emailKey(u.email)}/${user.ts}.json`, user);
  return user;
}

export async function countUsers(): Promise<number> {
  return newestPerId(await listAll("users/"), "users/").size;
}

export function signSession(u: { email: string; name: string }, days = 14) {
  const p = b64(JSON.stringify({ e: u.email, n: u.name, exp: Math.floor(Date.now() / 1000) + days * DAY } as Session));
  const sig = createHmac("sha256", secret()).update(p).digest("base64url");
  return { token: `${p}.${sig}`, maxAge: days * DAY };
}

export function readSession(req: Request): Session | null {
  const raw = req.headers.get("cookie") || "";
  const m = raw.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  const [p, sig] = decodeURIComponent(m[1]).split(".");
  if (!p || !sig) return null;
  const want = createHmac("sha256", secret()).update(p).digest("base64url");
  if (want.length !== sig.length || !timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try {
    const s = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Session;
    return s.exp > Date.now() / 1000 ? s : null;
  } catch {
    return null;
  }
}

export function sessionCookie(token: string, maxAge: number) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export const unauthorized = () => Response.json({ error: "Please sign in." }, { status: 401 });
