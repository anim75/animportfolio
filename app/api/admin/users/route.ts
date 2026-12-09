import { readSession, unauthorized, type User } from "@/lib/auth";
import { listAll, mapLimit, newestPerId, readJson } from "@/lib/store";

// Admin accounts (no password data): name, email, when created / last changed.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  const blobs = await listAll("users/");
  const latest = newestPerId(blobs, "users/");
  const first = new Map<string, number>();
  for (const b of blobs) {
    const m = b.pathname.match(/^users\/([^/]+)\/(\d+)\.json$/);
    if (m) first.set(m[1], Math.min(first.get(m[1]) ?? Infinity, Number(m[2])));
  }
  const users = (
    await mapLimit([...latest.entries()], 8, async ([id, b]) => {
      const u = await readJson<User>(b.pathname, b);
      return u ? { name: u.name, email: u.email, created: first.get(id) || u.ts, updated: u.ts } : null;
    })
  ).filter(Boolean);
  return Response.json({ users }, { headers: { "cache-control": "no-store" } });
}
