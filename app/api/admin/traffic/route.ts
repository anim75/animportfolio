import { readSession, unauthorized } from "@/lib/auth";
import { listAll, mapLimit, readJson } from "@/lib/store";
import { pendingViews, type View } from "@/lib/traffic";

// Raw page views for the admin Traffic page: ?days=7 (max 31)
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  const days = Math.min(31, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 7));
  const since = Date.now() - days * 86400000;
  const blobs = (await listAll("traffic/")).filter((b) => {
    const m = b.pathname.match(/^traffic\/(\d+)-/);
    return m && Number(m[1]) >= since - 3600000;
  });
  const parts = await mapLimit(blobs, 16, (b) => readJson<View[]>(b.pathname, b));
  const views = parts.flatMap((p) => p || []).concat(pendingViews()).filter((v) => v[0] >= since);
  views.sort((a, b) => a[0] - b[0]);
  return Response.json({ views, days, since }, { headers: { "cache-control": "no-store" } });
}
