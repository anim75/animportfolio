import { after } from "next/server";
import { readSession, unauthorized } from "@/lib/auth";
import { listAll, mapLimit, readJson } from "@/lib/store";
import { compactTraffic, flushViews, pendingViews, type View } from "@/lib/traffic";

// Stored page views for the admin Traffic page: ?days=7 (max 400)
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  const days = Math.min(400, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 7));
  const since = Date.now() - days * 86400000;
  const all = await listAll("traffic/");
  const blobs = all.filter((b) => {
    const m = b.pathname.match(/^traffic\/(\d+)-/);
    return m && Number(m[1]) >= since - 86400000;
  });
  const parts = await mapLimit(blobs, 16, async (b) => [b.pathname, (await readJson<View[]>(b.pathname, b)) || []] as const);
  const byFile = new Map<string, View[]>(parts);
  const views = parts.flatMap(([, v]) => v).concat(pendingViews()).filter((v) => v[0] >= since);
  views.sort((a, b) => a[0] - b[0]);
  let first = Infinity;
  for (const b of all) {
    const m = b.pathname.match(/^traffic\/(\d+)-/);
    if (m) first = Math.min(first, Number(m[1]));
  }
  after(async () => {
    try {
      await flushViews();
      await compactTraffic(blobs, byFile);
    } catch {
      /* best effort */
    }
  });
  return Response.json({ views, days, since, storedSince: Number.isFinite(first) ? first : null, files: all.length }, { headers: { "cache-control": "no-store" } });
}
