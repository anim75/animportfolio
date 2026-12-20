import { readSession, unauthorized } from "@/lib/auth";
import { analyseStoredCv, gatewayToken } from "@/lib/analyze";
import { mapLimit } from "@/lib/store";
import { loadIndex } from "@/lib/cvindex";

// AI-read CVs that have no analysis yet (or the given ids). Processes a small batch per call;
// the admin panel keeps calling until `remaining` is 0.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!readSession(req)) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const want: string[] | null = Array.isArray(body?.ids) ? body.ids.filter((x: unknown) => typeof x === "string").slice(0, 200) : null;
  const limit = Math.min(8, Math.max(1, Number(body?.limit) || 5));

  const { cvs } = await loadIndex();
  const all = cvs.map((c) => ({ id: c.id, file: c.file, ai: c.ai }));
  const queue = all.filter((x) => (want ? want.includes(x.id) : !x.ai));
  const batch = queue.slice(0, limit);
  const token = gatewayToken(req);

  const results = await mapLimit(batch, limit, async ({ id, file }) => {
    try {
      const a = await analyseStoredCv(id, file || "cv.pdf", token);
      return { id, ok: true as const, ai: a };
    } catch (e) {
      return { id, ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  });

  return Response.json({
    done: results.filter((r) => r.ok),
    failed: results.filter((r) => !r.ok),
    remaining: Math.max(0, queue.length - batch.length),
    total: all.length,
  });
}
